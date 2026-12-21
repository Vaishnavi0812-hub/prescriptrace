import type { Allergy, PatientContext } from "./api";
import type { Med } from "./medications";

/**
 * Share a medicine list as a link (and QR code). The list travels inside the link's #fragment,
 * which browsers never send to a server: nothing is stored anywhere. Patient details (age group,
 * pregnancy, kidney, liver, allergies) are included only when the user ticks the box. No names or
 * IDs exist.
 */

type Row = [text: string, ref: string | null, label: string, ingredients: string[], names: string[], batch: string, existing?: 1];
interface Payload {
  v: 1;
  m: Row[];
  c?: [PatientContext["age_group"], boolean, boolean, boolean, ([string, string[]][] | undefined)?];
  /** Detailed profile (ADR-026): age, sex, pregnancy, breastfeeding, kidney, liver, creatinine,
   *  conditions, "no conditions", "no allergies". */
  p?: Profile;
}

const MAX_MEDS = 30;

interface Profile {
  a: number | null;
  s: PatientContext["sex"];
  pg: PatientContext["pregnancy"];
  bf: boolean | null;
  k: PatientContext["kidney"];
  l: PatientContext["liver"];
  cr: number | null;
  cd: string[];
  nc: boolean;
  na: boolean;
}

const YNU: unknown[] = [null, "no", "yes", "unknown"];
const SEXES: unknown[] = [null, "female", "male", "other"];

/** Strictly checked: any unexpected value rejects the whole link. */
function readProfile(p: unknown): Partial<PatientContext> | null {
  if (typeof p !== "object" || p === null) return null;
  const v = p as Profile;
  const okAge = v.a === null || (Number.isInteger(v.a) && v.a >= 0 && v.a <= 125);
  const okCr = v.cr === null || (typeof v.cr === "number" && v.cr > 0 && v.cr <= 25);
  const okConds = Array.isArray(v.cd) && v.cd.length <= 60 && v.cd.every((c) => typeof c === "string" && /^[a-z0-9_]{1,40}$/.test(c));
  if (
    !okAge || !okCr || !okConds ||
    !SEXES.includes(v.s) ||
    !YNU.includes(v.pg) || !YNU.includes(v.k) || !YNU.includes(v.l) ||
    ![null, true, false].includes(v.bf) || typeof v.nc !== "boolean" || typeof v.na !== "boolean"
  ) {
    return null;
  }
  return {
    age_years: v.a, sex: v.s, pregnancy: v.pg, breastfeeding: v.bf, kidney: v.k, liver: v.l,
    creatinine_mg_dl: v.cr, conditions: v.cd, no_conditions: v.nc, no_allergies: v.na,
  };
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): string {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export function shareUrl(meds: Med[], context: PatientContext | null, origin = window.location.origin): string {
  const payload: Payload = {
    v: 1,
    m: meds
      .filter((m) => m.picked)
      .map((m) => {
        const row: Row = [m.text, m.picked!.ref, m.picked!.label, m.picked!.ingredients, m.picked!.ingredientNames, m.batch.trim()];
        if (m.existing) row[6] = 1;
        return row;
      }),
  };
  if (context) {
    const allergies = (context.allergies ?? []).map((a): [string, string[]] => [a.label, a.ingredients]);
    payload.c = [context.age_group, context.pregnant, context.renal, context.hepatic];
    if (allergies.length) payload.c[4] = allergies;
    payload.p = {
      a: context.age_years ?? null, s: context.sex ?? null, pg: context.pregnancy ?? null,
      bf: context.breastfeeding ?? null, k: context.kidney ?? null, l: context.liver ?? null,
      cr: context.creatinine_mg_dl ?? null, cd: context.conditions ?? [],
      nc: Boolean(context.no_conditions), na: Boolean(context.no_allergies),
    };
  }
  return `${origin}/share#${toBase64Url(JSON.stringify(payload))}`;
}

const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;

/** Decode and validate a shared list; anything unexpected → null (never partly trusted). */
export function readShare(fragment: string): { meds: Med[]; context: PatientContext | null } | null {
  try {
    const data = JSON.parse(fromBase64Url(fragment.replace(/^#/, ""))) as Payload;
    if (data.v !== 1 || !Array.isArray(data.m) || data.m.length === 0 || data.m.length > MAX_MEDS) return null;
    const meds: Med[] = [];
    for (const [i, row] of data.m.entries()) {
      const [text, ref, label, ingredients, names, batch, existing] = row;
      if (!str(text, 200) || !(ref === null || str(ref, 60)) || !str(label, 200) || !str(batch, 60)) return null;
      if (!Array.isArray(ingredients) || ingredients.length === 0 || !ingredients.every((rx) => typeof rx === "string" && /^\d{1,16}$/.test(rx))) return null;
      if (!Array.isArray(names) || !names.every((n) => str(n, 200))) return null;
      if (existing !== undefined && existing !== 1) return null;
      meds.push({ id: `shared${i}`, text, status: "resolved", picked: { ref, label, ingredients, ingredientNames: names },
                  candidates: [], strength: "", batch, ...(existing ? { existing: true } : {}) });
    }
    let context: PatientContext | null = null;
    if (data.c) {
      const [age, pregnant, renal, hepatic, rawAllergies] = data.c;
      if (![null, "child", "adult", "older"].includes(age) || ![pregnant, renal, hepatic].every((b) => typeof b === "boolean")) return null;
      const allergies: Allergy[] = [];
      if (rawAllergies !== undefined) {
        if (!Array.isArray(rawAllergies) || rawAllergies.length > 10) return null;
        for (const entry of rawAllergies) {
          if (!Array.isArray(entry)) return null;
          const [label, ingredients] = entry;
          if (!str(label, 120) || !Array.isArray(ingredients) || ingredients.length === 0) return null;
          if (!ingredients.every((rx) => typeof rx === "string" && /^\d{1,16}$/.test(rx))) return null;
          allergies.push({ label, ingredients });
        }
      }
      context = { age_group: age, pregnant, renal, hepatic, allergies };
      if (data.p !== undefined) {
        const profile = readProfile(data.p);
        if (!profile) return null;
        context = { ...context, ...profile };
      }
    }
    return { meds, context };
  } catch {
    return null;
  }
}
