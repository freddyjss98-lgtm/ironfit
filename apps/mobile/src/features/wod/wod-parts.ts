// Partes del WOD del día y lectura permisiva de lo que escribe el socio.
//
// Desde el panel, el coach arma el día en secciones con nombre y marca en
// cuáles se anota resultado (daily_workouts.sections). Los días guardados
// antes no las tienen: ahí las secciones se adivinan del HTML (títulos en
// color o negrita, o líneas como "Calentamiento", "Fase 1", "FINALIZADOR").

import { parseSections, type WodSectionData } from '@ironfit/shared/wod';

import { htmlToSegments, type TextSegment } from '@/lib/html';

import type { ScoreType } from './score';

export type PartScore = {
  label: string;
  score_type: ScoreType;
  time_seconds: number | null;
  rounds: number | null;
  reps: number | null;
  load_kg: number | null;
};

/** La planificación de un día tal como viene de la base. */
export type DayPlan = { content: string | null; sections: WodSectionData[] | null };

/** Fila de daily_workouts (leída con "*", tenga o no la columna sections). */
export function toDayPlan(row: { content?: unknown; sections?: unknown } | null | undefined): DayPlan | null {
  if (!row) return null;
  const content = typeof row.content === 'string' && row.content.trim() ? row.content : null;
  const sections = parseSections(row.sections);
  return content || sections ? { content, sections } : null;
}

const SKIP = /calentamiento|warm.?up|movilidad|activaci[oó]n|estiramiento|enfriamiento|cool.?down/i;

export type WodSection = {
  /** Título del coach ("B. Fase 1"); vacío si el WOD no tiene títulos. */
  title: string;
  /** Lo que hay debajo: esquema y ejercicios ("4 rondas:", "600 m carrera"). */
  lines: string[];
  /** Lo mismo con su formato (negritas y colores del coach), para mostrarlo. */
  segments: TextSegment[];
  /** Calentamiento, enfriamiento…: se muestra pero no se puntúa. */
  warmup: boolean;
};

const toLines = (segments: TextSegment[]) =>
  segments
    .map((x) => x.text)
    .join('')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

// Títulos escritos sin formato. Solo líneas cortas que no son ejercicios
// (no empiezan con viñeta ni número: "4 rondas:", "1. Box jump").
const PLAIN_TITLE =
  /^(calentamiento|warm.?up|movilidad|activaci[oó]n|fase\s*\d+|parte\s*\d+|bloque\s*\d+|fuerza|strength|t[eé]cnica|skill|wod\b|metcon|pda\b|finalizador|finisher|enfriamiento|cool.?down|estiramiento|accesorios|core\b)/i;

function isPlainTitle(raw: string): boolean {
  if (raw.length > 50 || /^[-•*→\d]/.test(raw)) return false;
  if (PLAIN_TITLE.test(raw)) return true;
  // EN MAYÚSCULAS y corta ("LA BESTIA", "FINALIZADOR – EMOM 6 MINUTOS").
  const letters = raw.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  return letters.length >= 4 && letters === letters.toUpperCase() && raw.length <= 40;
}

/** Secciones adivinadas del HTML (días guardados antes de las secciones). */
function guessSections(html: string): WodSection[] {
  // Reparte los segmentos en líneas, recordando si la línea tiene estilo.
  type Line = { text: string; styled: boolean; segs: TextSegment[] };
  const lines: Line[] = [{ text: '', styled: false, segs: [] }];
  for (const s of htmlToSegments(html)) {
    s.text.split('\n').forEach((piece, i) => {
      if (i > 0) lines.push({ text: '', styled: false, segs: [] });
      const line = lines[lines.length - 1];
      line.text += piece;
      if (piece) line.segs.push({ ...s, text: piece });
      if (piece.trim() && (s.bold || s.color)) line.styled = true;
    });
  }

  const sections: { title: string[]; segs: TextSegment[] }[] = [];
  let inTitle = false;
  for (const l of lines) {
    const raw = l.text.trim();
    if (!raw) continue;
    const styledTitle = l.styled && !/^[-•*→]/.test(raw);
    if (styledTitle || isPlainTitle(raw)) {
      const text = raw.replace(/[\s:]+$/, '');
      // "A. ...", "B) ...", "Parte 2" o un título sin formato abren sección; un
      // título con estilo seguido de otro la completa ("B. Fase 1 :" + "6 Rondas").
      if (!inTitle || !styledTitle || /^([A-Z][.)]|parte\s*\d)/i.test(text)) sections.push({ title: [], segs: [] });
      sections[sections.length - 1].title.push(text);
      inTitle = true;
    } else {
      if (!sections.length) sections.push({ title: [], segs: [] }); // WOD sin títulos
      const sec = sections[sections.length - 1];
      if (sec.segs.length) sec.segs.push({ text: '\n', bold: false, color: null });
      sec.segs.push(...l.segs);
      inTitle = false;
    }
  }
  return sections.map((s) => {
    const title = s.title.join(' · ').replace(/\s+/g, ' ');
    return { title, lines: toLines(s.segs), segments: s.segs, warmup: SKIP.test(title) };
  });
}

/**
 * El WOD dividido en secciones: las que guardó el coach o, en días viejos,
 * las adivinadas del HTML.
 */
export function wodSections(plan: DayPlan | null | undefined): WodSection[] {
  if (!plan) return [];
  if (plan.sections?.length) {
    return plan.sections.map((s) => {
      const segments = htmlToSegments(s.html);
      return { title: s.title, lines: toLines(segments), segments, warmup: !s.scored };
    });
  }
  return plan.content ? guessSections(plan.content) : [];
}

/** Títulos de las partes puntuables del WOD, en orden. */
export function detectParts(plan: DayPlan | null | undefined): string[] {
  return wodSections(plan)
    .filter((s) => s.title && !s.warmup)
    .map((s) => s.title)
    .slice(0, 6);
}

/** Primera línea de una parte ("4 rondas:", "AMRAP 10'"): ayuda a adivinar el formato. */
export function partScheme(plan: DayPlan | null | undefined, title: string): string {
  return wodSections(plan).find((s) => s.title === title)?.lines[0]?.replace(/[\s:]+$/, '') ?? '';
}

/** Formato más probable según el título (y el esquema) que puso el coach. */
export function guessType(label: string): ScoreType {
  if (/amrap/i.test(label)) return 'rounds';
  if (/\b\d*\s*rm\b|\b\d+\s*x\s*\d+\b|fuerza|carga|peso|\bkg\b|heavy|max(imo)?\b/i.test(label)) return 'load';
  if (/max\s*reps|reps?\s*max|m[aá]ximo de rep/i.test(label)) return 'reps';
  return 'time'; // For Time, "6 Rondas", chipper…
}

const toNum = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/**
 * Lo que escribió el socio → número. Permisivo: "2410", "24:10", "24.10" y
 * "24" (minutos) son tiempo; "7+12", "7 12" o "7" son rondas.
 * Devuelve null si está vacío o no se entiende.
 */
export function parseScore(type: ScoreType, raw: string): Omit<PartScore, 'label' | 'score_type'> | null {
  const s = raw.trim();
  if (!s) return null;
  const none = { time_seconds: null, rounds: null, reps: null, load_kg: null };

  if (type === 'time') {
    let min: number, sec: number;
    const sep = s.match(/^(\d{1,3})\s*[:.,'´\s]\s*(\d{1,2})$/);
    if (sep) [min, sec] = [Number(sep[1]), Number(sep[2])];
    else if (/^\d{3,4}$/.test(s)) [min, sec] = [Number(s.slice(0, -2)), Number(s.slice(-2))];
    else if (/^\d{1,2}$/.test(s)) [min, sec] = [Number(s), 0];
    else return null;
    if (sec >= 60) return null;
    const total = min * 60 + sec;
    return total > 0 && total < 6 * 3600 ? { ...none, time_seconds: total } : null;
  }
  if (type === 'rounds') {
    const m = s.match(/^(\d{1,3})(?:\s*[+\s]\s*(\d{1,4}))?$/);
    return m ? { ...none, rounds: Number(m[1]), reps: m[2] ? Number(m[2]) : null } : null;
  }
  if (type === 'load') {
    const n = toNum(s.replace(/\s*kg$/i, ''));
    return n && n > 0 && n < 1000 ? { ...none, load_kg: Math.round(n * 100) / 100 } : null;
  }
  const n = toNum(s);
  return n != null && n >= 0 && Number.isInteger(n) ? { ...none, reps: n } : null;
}

/** Al revés: el número guardado → texto del campo, para editar. */
export function scoreToInput(p: PartScore): string {
  if (p.score_type === 'time' && p.time_seconds != null)
    return `${Math.floor(p.time_seconds / 60)}:${String(p.time_seconds % 60).padStart(2, '0')}`;
  if (p.score_type === 'rounds' && p.rounds != null) return p.reps ? `${p.rounds}+${p.reps}` : String(p.rounds);
  if (p.score_type === 'load' && p.load_kg != null) return String(p.load_kg);
  if (p.score_type === 'reps' && p.reps != null) return String(p.reps);
  return '';
}
