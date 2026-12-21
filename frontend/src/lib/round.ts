import type { PatientContext } from "./api";
import type { Med } from "./medications";
import { persisted } from "./persist";

/**
 * The nurse's medicine round (ADR-028): several patients, each with their checked medicines, when
 * each medicine is due and when it was marked as given. Patients are numbered; names and bed
 * numbers are never asked for (rule 5). Kept in this browser tab only and gone when it closes.
 */
export const TIMES = ["morning", "noon", "evening", "night"] as const;
export type Time = (typeof TIMES)[number];

export interface RoundPatient {
  id: string;
  number: number;
  meds: Med[];
  context: PatientContext;
  times: Record<string, Time[]>; // medicine id -> when it is due
  given: Record<string, string>; // "medicine|time|date" -> ISO time it was marked
}
interface Round {
  patients: RoundPatient[];
  /** The patient opened in the check screen: saving updates them instead of adding a new one. */
  editing: string | null;
  last: number;
}
const EMPTY: Round = { patients: [], editing: null, last: 0 };
export const MAX_PATIENTS = 12;

const store = persisted<Round>("session", "prescriptrace.round.v1", EMPTY);
export const useRound = store.use;
export const clearRound = (): void => store.set(EMPTY);
export const stopEditing = (): void => {
  if (store.get().editing) store.set({ ...store.get(), editing: null });
};
export const startEditing = (id: string): void => store.set({ ...store.get(), editing: id });

/** Add the checked list as a new patient, or update the one being edited (their times and "given"
 *  marks stay for medicines that are still on the list). Null when the round is full. */
export function putPatient(meds: Med[], context: PatientContext): number | null {
  const round = store.get();
  const kept = meds.map((m) => ({ ...m, candidates: [] }));
  const current = round.patients.find((p) => p.id === round.editing);
  if (current) {
    store.set({
      ...round,
      editing: null,
      patients: round.patients.map((p) => (p.id === current.id ? { ...p, meds: kept, context } : p)),
    });
    return current.number;
  }
  if (round.patients.length >= MAX_PATIENTS) return null;
  const number = round.last + 1; // never reused, so a removed patient's number is not mixed up
  store.set({
    editing: null,
    last: number,
    patients: [...round.patients, { id: `p${number}`, number, meds: kept, context, times: {}, given: {} }],
  });
  return number;
}

const patch = (id: string, change: (p: RoundPatient) => Partial<RoundPatient>): void =>
  store.set({
    ...store.get(),
    patients: store.get().patients.map((p) => (p.id === id ? { ...p, ...change(p) } : p)),
  });

export const removePatient = (id: string): void =>
  store.set({ ...store.get(), patients: store.get().patients.filter((p) => p.id !== id), editing: null });

export const toggleTime = (id: string, med: string, time: Time): void =>
  patch(id, (p) => {
    const now = p.times[med] ?? [];
    return { times: { ...p.times, [med]: TIMES.filter((t) => (t === time ? !now.includes(t) : now.includes(t))) } };
  });

/** The day a round belongs to: a night round after midnight still counts for the evening before. */
export function roundDay(now = new Date()): string {
  const d = new Date(now);
  if (d.getHours() < 5) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
export function timeOfDay(now = new Date()): Time {
  const h = now.getHours();
  return h >= 5 && h < 11 ? "morning" : h >= 11 && h < 16 ? "noon" : h >= 16 && h < 20 ? "evening" : "night";
}
const givenKey = (med: string, time: Time, day: string) => `${med}|${time}|${day}`;
export const givenAt = (p: RoundPatient, med: string, time: Time, day = roundDay()): string | undefined =>
  p.given[givenKey(med, time, day)];

export const setGiven = (id: string, med: string, time: Time, on: boolean, now = new Date()): void =>
  patch(id, (p) => {
    const given = { ...p.given };
    if (on) given[givenKey(med, time, roundDay(now))] = now.toISOString();
    else delete given[givenKey(med, time, roundDay(now))];
    return { given };
  });

export const dueNow = (p: RoundPatient, time: Time): Med[] => p.meds.filter((m) => p.times[m.id]?.includes(time));
