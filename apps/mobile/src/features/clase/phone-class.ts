// La clase que se está cronometrando en el celular (sin Apple Watch). Se guarda
// en el teléfono a cada paso: si la app se cierra a mitad de clase, al volver
// sigue donde iba. Los tiempos salen de fechas, no de sumar segundos, así que
// no se desfasan con la pantalla apagada.
//
// Entre sección y sección se descansa: "Siguiente" cierra la sección y deja la
// próxima esperando hasta que el socio toque "Empezar" (cuando lo diga el
// coach). Ese rato no cuenta en ninguna sección. Un toque de más se arregla con
// "Volver" (backSection). La misma cuenta vive en el reloj
// (targets/watch/Class/ClassTrack.swift): si se cambia una, cambiar la otra.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import type { Split } from './clase';

export type PhoneSection = {
  title: string;
  /** ms en que empezó (null: todavía no llega). */
  start: number | null;
  end: number | null;
  /** ms en pausa dentro de esta sección. */
  paused: number;
};

export type PhoneClass = {
  id: string;
  userId: string;
  memberId: string;
  date: string;
  startedAt: number;
  sections: PhoneSection[];
  /** Sección actual; si todavía no empezó (start null), se está descansando antes de ella. */
  index: number;
  /** ms en que se pausó (null: corriendo). */
  pausedAt: number | null;
};

const KEY = 'ironfit:phone-class';

let current: PhoneClass | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function set(next: PhoneClass | null) {
  current = next;
  emit();
  void (next ? AsyncStorage.setItem(KEY, JSON.stringify(next)) : AsyncStorage.removeItem(KEY)).catch(() => {});
}

/** Se llama al abrir la app: recupera una clase que quedó a medias. */
export async function loadPhoneClass(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw && !current) {
      current = JSON.parse(raw) as PhoneClass;
      emit();
    }
  } catch {}
}

export function usePhoneClass(): PhoneClass | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      void loadPhoneClass();
      return () => listeners.delete(l);
    },
    () => current
  );
}

export function startPhoneClass(v: { userId: string; memberId: string; date: string; titles: string[] }): PhoneClass {
  const now = Date.now();
  const titles = v.titles.length ? v.titles : ['Clase'];
  const c: PhoneClass = {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    userId: v.userId,
    memberId: v.memberId,
    date: v.date,
    startedAt: now,
    // Nada corre hasta que toque "Empezar": se espera al coach.
    sections: titles.map((title) => ({ title, start: null, end: null, paused: 0 })),
    index: 0,
    pausedAt: null,
  };
  set(c);
  return c;
}

/** Se está descansando: la sección actual todavía no empieza. */
export const isResting = (c: PhoneClass) => c.sections[c.index].start == null;

/** Hay alguna sección con tiempo (se puede terminar y guardar). */
export const hasStarted = (c: PhoneClass) => c.sections.some((s) => s.start != null);

/** Desde cuándo se descansa: el final de la sección anterior, o el inicio de la clase. */
export function restSince(c: PhoneClass): number {
  return c.sections[c.index - 1]?.end ?? c.startedAt;
}

/** "Empezar": arranca la sección que se estaba esperando. */
export function startSection() {
  if (!current || !isResting(current)) return;
  const now = Date.now();
  const sections = current.sections.map((s, i) => (i === current!.index ? { ...s, start: now } : s));
  set({ ...current, sections, pausedAt: null });
}

/** "Siguiente": cierra la sección actual y se pasa a descansar antes de la próxima. */
export function nextSection() {
  if (!current || isResting(current) || current.index >= current.sections.length - 1) return;
  const now = Date.now();
  const sections = current.sections.map((s, i) => (i === current!.index ? closeSection(s, now, current!.pausedAt) : s));
  set({ ...current, sections, index: current.index + 1, pausedAt: null });
}

/**
 * "Volver": deshace un toque de más.
 * - Descansando: la sección anterior se reabre y el descanso cuenta en ella,
 *   como si nunca se hubiera cerrado.
 * - Con una sección corriendo: esa sección se junta con la anterior (su tiempo
 *   y el descanso de en medio pasan a la anterior).
 */
export function backSection() {
  if (!current || current.index === 0) return;
  const c = current;
  const i = c.index;
  const cur = c.sections[i];
  const sections = c.sections.map((s, j) => {
    if (j === i - 1) return { ...s, end: null, paused: s.paused + (cur.start != null ? cur.paused : 0) };
    if (j === i) return { ...s, start: null, end: null, paused: 0 };
    return s;
  });
  // Si estaba en pausa, la pausa sigue (ahora en la sección anterior).
  set({ ...c, sections, index: i - 1, pausedAt: cur.start != null ? c.pausedAt : null });
}

export function pausePhoneClass() {
  if (!current || current.pausedAt || isResting(current)) return;
  set({ ...current, pausedAt: Date.now() });
}

export function resumePhoneClass() {
  if (!current?.pausedAt) return;
  const extra = Date.now() - current.pausedAt;
  const sections = current.sections.map((s, i) => (i === current!.index ? { ...s, paused: s.paused + extra } : s));
  set({ ...current, sections, pausedAt: null });
}

export function discardPhoneClass() {
  set(null);
}

function closeSection(s: PhoneSection, now: number, pausedAt: number | null): PhoneSection {
  // Si se cierra estando en pausa, la pausa no cuenta.
  const paused = s.paused + (pausedAt ? now - pausedAt : 0);
  return { ...s, end: now, paused };
}

/** Segundos que lleva (o duró) una sección, sin pausas. */
export function sectionSeconds(s: PhoneSection, now: number, pausedAt: number | null): number {
  if (s.start == null) return 0;
  const end = s.end ?? now;
  const paused = s.paused + (s.end == null && pausedAt ? now - pausedAt : 0);
  return Math.max(0, (end - s.start - paused) / 1000);
}

/**
 * Termina la clase: devuelve las secciones hechas (las que no llegó, fuera).
 * null si no empezó ninguna (no hay nada que guardar).
 */
export function finishPhoneClass(): { c: PhoneClass; splits: Split[]; endedAt: number } | null {
  if (!current) return null;
  const now = Date.now();
  const c = current;
  const done = c.sections
    .map((s, i) => (i === c.index && s.start != null ? closeSection(s, now, c.pausedAt) : s))
    .filter((s) => s.start != null);
  if (done.length === 0) {
    set(null);
    return null;
  }
  const splits: Split[] = done.map((s) => ({
    title: s.title,
    from: Math.round((s.start! - c.startedAt) / 1000),
    to: Math.round(((s.end ?? now) - c.startedAt) / 1000),
    seconds: Math.round(sectionSeconds(s, now, null)),
    avg_hr: null,
    max_hr: null,
    kcal: null,
  }));
  set(null);
  return { c, splits, endedAt: now };
}
