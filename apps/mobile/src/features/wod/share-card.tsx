// Tarjetas para Instagram. Casi todas son "sin fondo" (estilo Strava): se
// capturan como PNG transparente y se pegan encima de una foto. El recibo es
// la excepción: lleva su propio papel blanco.
//
// - Completo: el WOD del día, cada sección con lo que anotó el socio.
// - Mínimo: el resultado grande.
// - Datos: tiempo, pulso medio y calorías de la clase (como el de Strava).
// - Tiempos: cuánto duró cada sección.
// - Pulso: la curva de la clase por zonas.
// - Recibo: ticket con cada sección, su tiempo y el total.

import { Image } from 'expo-image';
import { forwardRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fmtClock, fmtDuration, shortTitle, zoneSeconds, ZONES, type Split } from '@/features/clase/clase';
import { HeartChart, sectionColor } from '@/features/clase/parts';
import { colors, fonts } from '@/theme';

import { fmtTime } from './score';
import type { PartScore } from './wod-parts';

export type CardDesign = 'full' | 'min' | 'stats' | 'times' | 'pulse' | 'receipt';

/** Estilos que necesitan una clase cronometrada. */
export const NEEDS_CLASS: CardDesign[] = ['stats', 'times', 'pulse', 'receipt'];

export const DESIGNS: { value: CardDesign; label: string }[] = [
  { value: 'full', label: 'Completo' },
  { value: 'min', label: 'Mínimo' },
  { value: 'stats', label: 'Datos' },
  { value: 'times', label: 'Tiempos' },
  { value: 'pulse', label: 'Pulso' },
  { value: 'receipt', label: 'Recibo' },
];

export type CardSection = { title: string; lines: string[]; score: PartScore | null };

/** La clase cronometrada de ese día. */
export type CardClass = {
  seconds: number;
  avgHr: number | null;
  maxHr: number | null;
  kcal: number | null;
  splits: Split[];
  series: (number | null)[] | null;
  /** Pulso máximo estimado, para las zonas. */
  zoneMax: number;
};

export type CardData = {
  dateLabel: string; // "JUE 15 OCT"
  sections: CardSection[];
  records: { name: string; kg: number }[];
  streak: number | null;
  rx: boolean | null;
  /** null: sin clase cronometrada, o el socio prefirió no mostrarla. */
  clase: CardClass | null;
};

// footer-brand.png mide 1077×817 (astas + IRON.FIT + "Confía en el proceso").
const SEAL_RATIO = 1077 / 817;

export function fmtPart(p: PartScore): string {
  switch (p.score_type) {
    case 'time':
      return p.time_seconds != null ? fmtTime(p.time_seconds) : '';
    case 'rounds':
      return `${p.rounds ?? 0}${p.reps ? ` + ${p.reps}` : ''}`;
    case 'load':
      return `${p.load_kg} kg`;
    case 'reps':
      return `${p.reps} reps`;
  }
}

/** La sección cronometrada que corresponde a una del WOD (mismo título). */
export function splitFor(splits: Split[], title: string): Split | null {
  if (!title) return null;
  return splits.find((s) => s.title === title) ?? splits.find((s) => shortTitle(s.title) === shortTitle(title)) ?? null;
}

/** Tamaño del texto según cuánto WOD hay: siempre tiene que caber en una historia. */
function sizes(totalLines: number) {
  if (totalLines > 30) return { line: 10, lh: 13, title: 13, score: 20, seal: 110 };
  if (totalLines > 20) return { line: 11.5, lh: 15, title: 14, score: 22, seal: 125 };
  return { line: 13, lh: 17, title: 15, score: 26, seal: 150 };
}

function Seal({ width }: { width: number }) {
  return <Image source={require('@/assets/images/sello.png')} style={{ width, height: width / SEAL_RATIO }} contentFit="contain" />;
}

/** "1 h 22 min · ♥ 142 · 657 kcal". */
function StatsLine({ c }: { c: CardClass }) {
  return (
    <Text style={styles.statsLine}>
      ⏱ {fmtDuration(c.seconds)}
      {c.avgHr != null ? `  ·  ♥ ${c.avgHr}` : ''}
      {c.kcal != null ? `  ·  ${c.kcal} kcal` : ''}
    </Text>
  );
}

export const ShareCard = forwardRef<View, { data: CardData; design: CardDesign }>(function ShareCard({ data, design }, ref) {
  const c = data.clase;
  // Sin clase, los estilos que la necesitan muestran el completo.
  const d: CardDesign = !c && NEEDS_CLASS.includes(design) ? 'full' : design;

  return (
    // collapsable={false}: en Android la vista debe existir de verdad para capturarla.
    <View ref={ref} collapsable={false} style={d === 'receipt' ? styles.receiptOuter : styles.card}>
      {d === 'full' && <Full data={data} />}
      {d === 'min' && <Min data={data} />}
      {d === 'stats' && c && <Stats data={data} c={c} />}
      {d === 'times' && c && <Times data={data} c={c} />}
      {d === 'pulse' && c && <Pulse data={data} c={c} />}
      {d === 'receipt' && c && <Receipt data={data} c={c} />}
    </View>
  );
});

function Footer({ data, scored }: { data: CardData; scored: boolean }) {
  const rx = data.rx != null && scored;
  const streak = data.streak != null && data.streak > 0;
  if (!rx && !streak) return null;
  return (
    <View style={styles.footer}>
      {rx && <Text style={styles.tag}>{data.rx ? 'RX' : 'ESCALADO'}</Text>}
      {streak && <Text style={styles.streak}>🔥 {data.streak} días de racha</Text>}
    </View>
  );
}

function Full({ data }: { data: CardData }) {
  const scored = data.sections.filter((s) => s.score);
  const total = data.sections.reduce((n, s) => n + s.lines.length + 1, 0) + data.records.length + (data.clase ? 1 : 0);
  const z = sizes(total);
  return (
    <>
      <Seal width={z.seal} />
      <Text style={styles.date}>WOD · {data.dateLabel}</Text>
      <View style={styles.sections}>
        {data.sections.map((s, i) => {
          const split = data.clase ? splitFor(data.clase.splits, s.title) : null;
          return (
            <View key={i} style={styles.section}>
              {(s.title || s.score) && (
                <View style={styles.titleRow}>
                  <Text style={[styles.title, { fontSize: z.title }]} numberOfLines={2}>
                    {s.title}
                    {split ? <Text style={styles.titleTime}>{`  ${fmtClock(split.seconds)}`}</Text> : null}
                  </Text>
                  {s.score && <Text style={[styles.score, { fontSize: z.score }]}>{fmtPart(s.score)}</Text>}
                </View>
              )}
              {s.lines.map((l, j) => (
                <Text key={j} style={[styles.line, { fontSize: z.line, lineHeight: z.lh }]}>
                  {l}
                </Text>
              ))}
            </View>
          );
        })}
        {data.records.map((r) => (
          <View key={r.name} style={styles.titleRow}>
            <Text style={[styles.title, { fontSize: z.title }]}>{r.name} · récord</Text>
            <Text style={[styles.score, { fontSize: z.score }]}>{r.kg} kg ★</Text>
          </View>
        ))}
        {data.sections.length === 0 && data.records.length === 0 && <Text style={styles.done}>WOD COMPLETADO ✓</Text>}
      </View>
      {data.clase && <StatsLine c={data.clase} />}
      <Footer data={data} scored={scored.length > 0} />
    </>
  );
}

function Min({ data }: { data: CardData }) {
  const scored = data.sections.filter((s) => s.score);
  const main = scored[0]?.score ?? null;
  return (
    <>
      <Seal width={130} />
      <Text style={styles.date}>WOD · {data.dateLabel}</Text>
      <View style={styles.minBody}>
        {main ? (
          <>
            <Text style={styles.bigScore}>{fmtPart(main)}</Text>
            <Text style={styles.minLabel} numberOfLines={2}>
              {scored[0].title}
            </Text>
          </>
        ) : (
          <Text style={styles.done}>WOD COMPLETADO ✓</Text>
        )}
      </View>
      {data.clase && <StatsLine c={data.clase} />}
      <Footer data={data} scored={scored.length > 0} />
    </>
  );
}

/** Como el sticker de Strava: tres datos uno debajo del otro. */
function Stats({ data, c }: { data: CardData; c: CardClass }) {
  return (
    <View style={styles.statsCol}>
      <StatBlock label="Tiempo" value={fmtDuration(c.seconds)} />
      {c.avgHr != null && <StatBlock label="FC media" value={`${c.avgHr} ppm`} />}
      {c.kcal != null && <StatBlock label="Cal." value={`${c.kcal} kcal`} />}
      <View style={styles.statsSeal}>
        <Seal width={96} />
        <Text style={styles.statsDate}>WOD · {data.dateLabel}</Text>
      </View>
    </View>
  );
}

function StatBlock({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statBlock}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function Times({ data, c }: { data: CardData; c: CardClass }) {
  const longest = Math.max(...c.splits.map((s) => s.seconds), 1);
  return (
    <>
      <Seal width={120} />
      <Text style={styles.date}>WOD · {data.dateLabel}</Text>
      <View style={styles.times}>
        {c.splits.map((s, i) => (
          <View key={i} style={styles.timeRow}>
            <View style={styles.timeHead}>
              <Text style={styles.timeTitle} numberOfLines={1}>
                {shortTitle(s.title)}
              </Text>
              <Text style={styles.timeValue}>{fmtClock(s.seconds)}</Text>
            </View>
            <View style={styles.timeTrack}>
              <View style={[styles.timeFill, { width: `${(s.seconds / longest) * 100}%`, backgroundColor: sectionColor(i) }]} />
            </View>
            {s.avg_hr != null && <Text style={styles.timeHr}>♥ {s.avg_hr} ppm</Text>}
          </View>
        ))}
      </View>
      <StatsLine c={c} />
    </>
  );
}

function Pulse({ data, c }: { data: CardData; c: CardClass }) {
  const series = c.series ?? [];
  const has = series.some((v) => v != null);
  const zones = has ? zoneSeconds(series, c.zoneMax) : null;
  const hard = zones ? Math.round((zones[4] + zones[5]) / 60) : null;
  return (
    <>
      <Seal width={120} />
      <Text style={styles.date}>WOD · {data.dateLabel}</Text>
      {has ? (
        <View style={styles.pulseChart}>
          <HeartChart series={series} max={c.zoneMax} splits={c.splits} height={130} columns={60} />
        </View>
      ) : (
        <Text style={styles.done}>{fmtDuration(c.seconds)}</Text>
      )}
      <View style={styles.pulseStats}>
        {c.avgHr != null && <PulseStat label="FC media" value={`${c.avgHr}`} />}
        {c.maxHr != null && <PulseStat label="FC máx" value={`${c.maxHr}`} />}
        <PulseStat label="Tiempo" value={fmtClock(c.seconds)} />
      </View>
      {hard != null && hard > 0 && <Text style={styles.pulseNote}>🔥 {hard} min en zona 4–5</Text>}
      {has && (
        <View style={styles.legend}>
          {ZONES.map((z) => (
            <View key={z.n} style={[styles.legendDot, { backgroundColor: z.color }]} />
          ))}
        </View>
      )}
    </>
  );
}

function PulseStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.pulseStat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.pulseValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
    </View>
  );
}

/** Ticket de papel: no es transparente. */
function Receipt({ data, c }: { data: CardData; c: CardClass }) {
  const scored = data.sections.filter((s) => s.score);
  return (
    <View style={styles.paper}>
      <Text style={styles.rcBrand}>IRON FIT CLUB</Text>
      <Text style={styles.rcSub}>TICKET DE ENTRENAMIENTO</Text>
      <Text style={styles.rcSub}>{data.dateLabel}</Text>
      <Dashes />
      {c.splits.map((s, i) => {
        const score = scored.find((x) => splitFor([s], x.title))?.score ?? null;
        return (
          <View key={i}>
            <View style={styles.rcRow}>
              <Text style={styles.rcItem} numberOfLines={1}>
                {shortTitle(s.title).toUpperCase()}
              </Text>
              <Dots />
              <Text style={styles.rcValue}>{fmtClock(s.seconds)}</Text>
            </View>
            {score && <Text style={styles.rcExtra}>  RESULTADO: {fmtPart(score)}</Text>}
          </View>
        );
      })}
      <Dashes />
      <View style={styles.rcRow}>
        <Text style={[styles.rcTotal, styles.flex]}>TOTAL</Text>
        <Text style={styles.rcTotal}>{fmtDuration(c.seconds).toUpperCase()}</Text>
      </View>
      {c.avgHr != null && (
        <View style={styles.rcRow}>
          <Text style={[styles.rcItem, styles.flex]}>FC MEDIA</Text>
          <Text style={styles.rcValue}>{c.avgHr} PPM</Text>
        </View>
      )}
      {c.kcal != null && (
        <View style={styles.rcRow}>
          <Text style={[styles.rcItem, styles.flex]}>CALORÍAS</Text>
          <Text style={styles.rcValue}>{c.kcal} KCAL</Text>
        </View>
      )}
      {data.streak != null && data.streak > 0 && (
        <View style={styles.rcRow}>
          <Text style={[styles.rcItem, styles.flex]}>RACHA</Text>
          <Text style={styles.rcValue}>{data.streak} DÍAS</Text>
        </View>
      )}
      <Dashes />
      <Text style={styles.rcThanks}>¡GRACIAS POR ENTRENAR!</Text>
      <Text style={styles.rcSub}>CONFÍA EN EL PROCESO</Text>
      <View style={styles.barcode}>
        {Array.from({ length: 34 }, (_, i) => (
          <View key={i} style={{ width: [1, 2, 1, 3, 1, 2][i % 6], height: 30, backgroundColor: '#111', marginRight: [2, 1, 3, 1, 2][i % 5] }} />
        ))}
      </View>
    </View>
  );
}

/** Línea de guiones (dibujada: el texto con "…" al cortarse se veía raro). */
function Dashes() {
  return (
    <View style={styles.rcDash}>
      {Array.from({ length: 40 }, (_, i) => (
        <View key={i} style={styles.dash} />
      ))}
    </View>
  );
}

/** Puntos guía entre la sección y su tiempo. */
function Dots() {
  return (
    <View style={styles.rcDots}>
      {Array.from({ length: 60 }, (_, i) => (
        <View key={i} style={styles.dot} />
      ))}
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 };
const mono = { fontFamily: fonts.mono, color: '#111' };

const styles = StyleSheet.create({
  card: { width: 340, paddingVertical: 18, paddingHorizontal: 18, alignItems: 'center', backgroundColor: 'transparent', gap: 8 },
  date: { ...shadow, fontFamily: fonts.cond, fontSize: 15, letterSpacing: 3, color: '#fff' },
  sections: { alignSelf: 'stretch', gap: 10, marginTop: 4 },
  section: { gap: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 2 },
  title: { ...shadow, flex: 1, fontFamily: fonts.cond, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.accent },
  titleTime: { fontFamily: fonts.condSemi, color: '#fff' },
  score: { ...shadow, fontFamily: fonts.display, color: '#fff' },
  line: { ...shadow, fontFamily: fonts.bodyMedium, color: '#fff' },
  minBody: { alignItems: 'center', marginTop: 4 },
  bigScore: { ...shadow, fontFamily: fonts.display, fontSize: 72, lineHeight: 80, color: colors.accent },
  minLabel: { ...shadow, fontFamily: fonts.bodySemi, fontSize: 14, color: '#fff', textAlign: 'center' },
  done: { ...shadow, fontFamily: fonts.display, fontSize: 30, color: '#fff', textAlign: 'center', marginTop: 4 },
  footer: { flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 4 },
  tag: { ...shadow, fontFamily: fonts.cond, fontSize: 13, letterSpacing: 2, color: '#fff', borderWidth: 1, borderColor: '#fff', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 },
  streak: { ...shadow, fontFamily: fonts.bodySemi, fontSize: 14, color: '#fff' },
  statsLine: { ...shadow, fontFamily: fonts.bodySemi, fontSize: 15, color: '#fff', marginTop: 4 },
  // Datos
  statsCol: { alignItems: 'center', gap: 14, paddingVertical: 6 },
  statBlock: { alignItems: 'center' },
  statLabel: { ...shadow, fontFamily: fonts.bodyMedium, fontSize: 13, color: '#fff' },
  statValue: { ...shadow, fontFamily: fonts.bodySemi, fontSize: 34, lineHeight: 40, color: '#fff' },
  statsSeal: { alignItems: 'center', gap: 4, marginTop: 6 },
  statsDate: { ...shadow, fontFamily: fonts.cond, fontSize: 13, letterSpacing: 3, color: '#fff' },
  // Tiempos
  times: { alignSelf: 'stretch', gap: 12, marginTop: 6 },
  timeRow: { gap: 4 },
  timeHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  timeTitle: { ...shadow, flex: 1, fontFamily: fonts.cond, fontSize: 17, letterSpacing: 0.5, textTransform: 'uppercase', color: '#fff' },
  timeValue: { ...shadow, fontFamily: fonts.display, fontSize: 24, color: '#fff' },
  timeTrack: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  timeFill: { height: 8, borderRadius: 4 },
  timeHr: { ...shadow, fontFamily: fonts.bodyMedium, fontSize: 12, color: '#fff' },
  // Pulso
  pulseChart: { alignSelf: 'stretch', marginTop: 6 },
  pulseStats: { flexDirection: 'row', alignSelf: 'stretch', marginTop: 4, gap: 8 },
  pulseStat: { flex: 1, alignItems: 'center' },
  pulseValue: { ...shadow, fontFamily: fonts.bodySemi, fontSize: 24, lineHeight: 30, color: '#fff' },
  pulseNote: { ...shadow, fontFamily: fonts.bodySemi, fontSize: 15, color: '#fff' },
  legend: { flexDirection: 'row', gap: 6, marginTop: 2 },
  legendDot: { width: 18, height: 5, borderRadius: 3 },
  // Recibo
  receiptOuter: { width: 340, padding: 14, backgroundColor: 'transparent' },
  paper: { backgroundColor: '#fbfaf6', paddingVertical: 18, paddingHorizontal: 18, borderRadius: 4, gap: 3 },
  rcBrand: { ...mono, fontFamily: fonts.display, fontSize: 28, textAlign: 'center', letterSpacing: 1 },
  rcSub: { ...mono, fontSize: 11, textAlign: 'center', letterSpacing: 1 },
  flex: { flex: 1 },
  rcDash: { flexDirection: 'row', overflow: 'hidden', gap: 4, marginVertical: 8 },
  dash: { width: 6, height: 1.5, backgroundColor: '#888' },
  rcRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  rcItem: { ...mono, fontSize: 12, flexShrink: 1 },
  rcDots: { flex: 1, flexDirection: 'row', overflow: 'hidden', gap: 3, alignSelf: 'flex-end', marginBottom: 4, minWidth: 12 },
  dot: { width: 2, height: 2, borderRadius: 1, backgroundColor: '#aaa' },
  rcValue: { ...mono, fontSize: 12, fontWeight: '700' },
  rcExtra: { ...mono, fontSize: 11, color: '#555' },
  rcTotal: { ...mono, fontSize: 15, fontWeight: '700' },
  rcThanks: { ...mono, fontSize: 12, textAlign: 'center', fontWeight: '700', marginTop: 2 },
  barcode: { flexDirection: 'row', justifyContent: 'center', marginTop: 8 },
});
