// La clase que se está cronometrando en el celular (sin Apple Watch). Se guarda
// en el teléfono a cada paso: si la app se cierra a mitad de clase, al volver
// sigue donde iba. Los tiempos salen de fechas, no de sumar segundos, así que
// no se desfasan con la pantalla apagada.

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
    sections: titles.map((title, i) => ({ title, start: i === 0 ? now : null, end: null, paused: 0 })),
    index: 0,
    pausedAt: null,
  };
  set(c);
  return c;
}

/** Cierra la sección actual y empieza la siguiente. */
export function nextSection() {
  if (!current || current.index >= current.sections.length - 1) return;
  const now = Date.now();
  const sections = current.sections.map((s, i) =>
    i === current!.index ? closeSection(s, now, current!.pausedAt) : i === current!.index + 1 ? { ...s, start: now } : s
  );
  set({ ...current, sections, index: current.index + 1, pausedAt: null });
}

export function pausePhoneClass() {
  if (!current || current.pausedAt) return;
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

/** Termina la clase: devuelve las secciones hechas (las que no llegó, fuera). */
export function finishPhoneClass(): { c: PhoneClass; splits: Split[]; endedAt: number } | null {
  if (!current) return null;
  const now = Date.now();
  const c = current;
  const done = c.sections.map((s, i) => (i === c.index ? closeSection(s, now, c.pausedAt) : s)).filter((s) => s.start != null);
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
