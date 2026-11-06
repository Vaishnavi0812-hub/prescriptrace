import { useRef, useState } from "react";

/**
 * Say a medicine name instead of typing it (Web Speech API: Chrome, Edge, Safari). Recognition is
 * in Indian English (en-IN) whatever the interface language, because medicine names are written in
 * English letters; Hindi or Kannada speech would come back in other scripts and could not be
 * matched. The heard text only fills the search box: nothing is added without a tap.
 *
 * Privacy: browsers usually send the audio to their speech service (e.g. Google, Apple) to turn it
 * into text. The app asks once before the first use.
 */

interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

const Ctor = (globalThis as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }).SpeechRecognition
  ?? (globalThis as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition;
const CONSENT_KEY = "prescriptrace.voiceConsent"; // a device preference, not patient data

export const voiceSupported = (): boolean => Boolean(Ctor);

export function voiceConsented(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === "yes";
  } catch {
    return false;
  }
}

export function giveVoiceConsent(): void {
  try {
    localStorage.setItem(CONSENT_KEY, "yes");
  } catch {
    // asked again next time
  }
}

export function useVoice(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);

  const start = () => {
    if (!Ctor) return;
    setError(null);
    const r = new Ctor();
    r.lang = "en-IN";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const text = e.results[0]?.[0]?.transcript?.trim();
      if (text) onText(text.replace(/\.$/, ""));
    };
    r.onerror = (e) => setError(e.error === "not-allowed" ? "blocked" : "failed");
    r.onend = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };
  const stop = () => rec.current?.stop();
  return { listening, error, start, stop };
}
