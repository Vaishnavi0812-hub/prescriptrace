import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { searchDrugs, type SearchHit } from "../lib/api";
import { giveVoiceConsent, useVoice, voiceConsented, voiceSupported } from "../lib/voice";
import { offlineSearch } from "../lib/offline/search";
import { isNetworkError, loadKnowledge } from "../lib/offline/store";

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/**
 * "Add medicine" box: accessible combobox with typo-tolerant suggestions. Picking a suggestion
 * adds a confirmed medicine; pressing Enter on free text adds it for recognition (and the user
 * is asked to confirm if it is unclear).
 */
export function DrugSearch({
  onPick,
  onType,
  label,
  typedHint = true,
}: {
  onPick: (hit: SearchHit) => void;
  onType: (text: string) => void;
  label?: string; // defaults to "Add medicine"
  typedHint?: boolean; // false: look-up only (no "Add" button; Enter picks the first suggestion)
}) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const query = useDebounced(text.trim(), 200);
  const inputRef = useRef<HTMLInputElement>(null);
  const [askVoice, setAskVoice] = useState(false);
  const voice = useVoice((heard) => {
    setText(heard);
    setOpen(true);
    setActive(-1);
    inputRef.current?.focus();
  });
  const onMic = () => {
    if (voice.listening) voice.stop();
    else if (voiceConsented()) voice.start();
    else setAskVoice(true);
  };
  const listId = useId();
  const hintId = useId();
  const labelId = useId();

  const { data, isFetching, isError } = useQuery({
    queryKey: ["search", query],
    queryFn: async ({ signal }) => {
      try {
        return await searchDrugs(query, signal);
      } catch (e) {
        const kb = isNetworkError(e) ? await loadKnowledge() : null; // offline: saved names
        if (kb) return { hits: offlineSearch(query, kb) };
        throw e;
      }
    },
    enabled: query.length >= 2,
    networkMode: "always", // offline: answered from the saved pack
    staleTime: 5 * 60_000,
    placeholderData: (previous) => previous,
  });
  const hits = query.length >= 2 ? (data?.hits ?? []) : [];
  const showList = open && query.length >= 2 && (hits.length > 0 || !isFetching);

  const reset = () => {
    setText("");
    setActive(-1);
    setOpen(false);
    inputRef.current?.focus();
  };

  const pick = (hit: SearchHit) => {
    onPick(hit);
    reset();
  };

  const submitTyped = () => {
    const value = text.trim();
    if (value.length >= 2) {
      onType(value);
      reset();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, hits.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = active >= 0 ? hits[active] : undefined;
      if (hit) pick(hit);
      else if (!typedHint && hits[0]) pick(hits[0]);
      else if (typedHint) submitTyped();
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div className="relative">
      <label id={labelId} htmlFor={`${listId}-input`} className="mb-2 block text-lg font-semibold">
        {label ?? t("check.addMedicine")}
      </label>
      <div className="flex gap-2">
        <input
          ref={inputRef}
          id={`${listId}-input`}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-opt-${active}` : undefined}
          aria-describedby={hintId}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
          value={text}
          placeholder={t("check.placeholder")}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          className="min-h-14 w-full rounded-xl border-2 border-border-strong bg-surface px-4 text-lg placeholder:text-muted"
        />
        {voiceSupported() && (
          <button
            type="button"
            onClick={onMic}
            aria-pressed={voice.listening}
            aria-label={voice.listening ? t("voice.stop") : t("voice.start")}
            className={`flex min-h-14 w-14 shrink-0 items-center justify-center rounded-xl border-2 ${
              voice.listening ? "animate-pulse border-sev-contraindicated bg-sev-contraindicated/10 motion-reduce:animate-none" : "border-border-strong bg-surface"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 2a3 3 0 00-3 3v6a3 3 0 006 0V5a3 3 0 00-3-3zM19 11a7 7 0 01-14 0M12 18v4" />
            </svg>
          </button>
        )}
        {typedHint && (
          <button
            type="button"
            onClick={submitTyped}
            disabled={text.trim().length < 2}
            className="min-h-14 shrink-0 rounded-xl bg-primary px-4 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
          >
            {t("check.add")}
          </button>
        )}
      </div>
      {askVoice && (
        <div role="dialog" aria-label={t("voice.consentTitle")} className="mt-2 space-y-2 rounded-xl border border-sand bg-surface p-3 text-sm">
          <p>{t("voice.consent")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { giveVoiceConsent(); setAskVoice(false); voice.start(); }}
                    className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white">{t("voice.allow")}</button>
            <button type="button" onClick={() => setAskVoice(false)} className="min-h-11 rounded-lg border border-border-strong px-4">{t("saved.cancel")}</button>
          </div>
        </div>
      )}
      {voice.listening && <p className="mt-1 text-sm font-medium" role="status">{t("voice.listening")}</p>}
      {voice.error && <p className="mt-1 text-sm text-sev-major-ink" role="alert">{t(`voice.error.${voice.error}`)}</p>}
      <p id={hintId} className="mt-1 text-sm text-muted">
        {typedHint ? t("check.addMedicineHint") : t("medicine.searchHint")}
      </p>

      {showList && (
        <div
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          className="absolute z-10 mt-1 max-h-80 w-full overflow-auto rounded-xl border border-sand bg-surface shadow-lg"
        >
          {hits.map((hit, i) => (
            <div
              key={hit.ref}
              id={`${listId}-opt-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(hit)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  pick(hit);
                }
              }}
              className={`flex min-h-12 cursor-pointer flex-col justify-center px-4 py-2 ${
                i === active ? "bg-primary/10" : "hover:bg-cream"
              }`}
            >
              <span className="font-medium">
                {hit.label}
                <span className="ml-2 text-xs font-normal text-muted">{t(`kind.${hit.kind}`, hit.kind)}</span>
              </span>
              <span className="text-sm text-muted">
                {t("check.contains", { names: hit.ingredient_names.join(", ") })}
              </span>
            </div>
          ))}
          {!hits.length && !isError && (
            <p className="px-4 py-3 text-sm text-muted">{t("check.noMatches")}</p>
          )}
          {isError && <p className="px-4 py-3 text-sm text-muted">{t("check.searchOffline")}</p>}
        </div>
      )}
    </div>
  );
}
