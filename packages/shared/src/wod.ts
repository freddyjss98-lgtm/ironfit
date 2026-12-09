// WOD por secciones: lo comparten el panel (que lo guarda) y la app (que lo
// muestra, lo puntúa y lo comparte). TypeScript puro: sin DOM ni React.

export type WodSectionData = {
  /** Nombre que le pone el coach: "Calentamiento", "Fase 1", "PDA 'La Bestia'". */
  title: string;
  /** Texto con formato del editor del panel. */
  html: string;
  /** El atleta anota su resultado aquí (no en calentamiento ni enfriamiento). */
  scored: boolean;
};

/** Nombres rápidos del panel; el coach también escribe el suyo. */
export const SECTION_PRESETS = ['Calentamiento', 'Fuerza', 'WOD', 'Finalizador', 'Enfriamiento'] as const;

export const MAX_SECTIONS = 12;
export const MAX_TITLE = 80;

const UNSCORED = /calentamiento|warm.?up|movilidad|activaci[oó]n|estiramiento|enfriamiento|cool.?down/i;

/** Si una sección lleva resultado por defecto, según su nombre. */
export function defaultScored(title: string): boolean {
  return !UNSCORED.test(title);
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** Texto visible de un HTML (para saber si una sección está vacía). */
export function htmlText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&[a-z#0-9]+;/gi, 'x')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * La planificación en un solo HTML, como la guardaba el editor antes: cada
 * título en naranja y negrita y debajo su texto. La leen el portal web y las
 * versiones de la app que aún no conocen las secciones (y como el título va
 * con estilo, también lo reconocen como sección).
 */
export function sectionsToHtml(sections: WodSectionData[]): string {
  return sections
    .map((s) => {
      const title = s.title.trim();
      const head = title ? `<div><b><font color="#e84b1f">${escapeHtml(title)}</font></b></div>` : '';
      return `${head}${s.html.trim()}`;
    })
    .join('<div><br></div>');
}

/** Lo que viene de la base (jsonb) → secciones válidas, o null si no hay. */
export function parseSections(raw: unknown): WodSectionData[] | null {
  if (!Array.isArray(raw)) return null;
  const out: WodSectionData[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const title = typeof o.title === 'string' ? o.title.trim().slice(0, MAX_TITLE) : '';
    const html = typeof o.html === 'string' ? o.html : '';
    if (!title && !htmlText(html)) continue;
    out.push({ title, html, scored: typeof o.scored === 'boolean' ? o.scored : defaultScored(title) });
  }
  return out.length ? out.slice(0, MAX_SECTIONS) : null;
}
