// Piezas de la clase cronometrada: barras por sección, curva de pulso, zonas y
// la tarjeta "Tu clase" debajo del WOD del día.

import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';

import { Card, SectionLabel } from '@/components/card';
import { useDayWod } from '@/features/wod/use-day-wod';
import { wodSections } from '@/features/wod/wod-parts';
import { colors, fonts, radius, space } from '@/theme';

import { downsample, fmtClock, fmtDuration, SERIES_STEP, shortTitle, zoneOf, ZONES, type Split, type WodSession } from './clase';
import { isResting, restSince, sectionSeconds, usePhoneClass } from './phone-class';
import { useClassSessions } from './use-clase';

/**
 * Las secciones de la clase con sus ejercicios. Los títulos se arman igual que
 * en el reloj (ClassManager.titles): como mucho 12, de 60 letras, "Parte N" si
 * no tienen nombre. Así se encuentran los ejercicios de lo que se cronometra.
 */
export function classSections(plan: Parameters<typeof wodSections>[0]): { title: string; lines: string[] }[] {
  return wodSections(plan)
    .filter((s) => s.title || s.lines.length)
    .slice(0, 12)
    .map((s, i) => ({ title: (s.title || `Parte ${i + 1}`).slice(0, 60), lines: s.lines }));
}

/** Los ejercicios de una sección, debajo del cronómetro (para no salir a la pizarra). */
export function SectionExercises({ date, title, upcoming }: { date: string; title: string; upcoming?: boolean }) {
  const wod = useDayWod(date);
  const lines = classSections(wod.data).find((s) => s.title === title)?.lines ?? [];
  if (lines.length === 0) return null;
  return (
    <Card style={styles.exercises}>
      <SectionLabel>{upcoming ? `Lo que viene · ${shortTitle(title)}` : shortTitle(title)}</SectionLabel>
      {lines.map((line, i) => (
        <Text key={i} style={styles.exercise}>
          {line}
        </Text>
      ))}
    </Card>
  );
}

/** Un color por sección, en orden. */
export const SECTION_COLORS = ['#e84b1f', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6'];
export const sectionColor = (i: number) => SECTION_COLORS[i % SECTION_COLORS.length];

/** Barra apilada con lo que duró cada sección. */
export function SplitBar({ splits, height = 10 }: { splits: Split[]; height?: number }) {
  const total = splits.reduce((n, s) => n + s.seconds, 0) || 1;
  return (
    <View style={[styles.bar, { height, borderRadius: height / 2 }]}>
      {splits.map((s, i) => (
        <View key={i} style={{ flex: Math.max(s.seconds, total * 0.01) / total, backgroundColor: sectionColor(i) }} />
      ))}
    </View>
  );
}

/** Lista: color · sección · minutos · pulso. */
export function SplitList({ splits }: { splits: Split[] }) {
  return (
    <View style={styles.list}>
      {splits.map((s, i) => (
        <View key={i} style={styles.listRow}>
          <View style={[styles.dot, { backgroundColor: sectionColor(i) }]} />
          <Text style={styles.listTitle} numberOfLines={1}>
            {shortTitle(s.title)}
          </Text>
          {s.avg_hr != null && <Text style={styles.listHr}>♥ {s.avg_hr}</Text>}
          <Text style={styles.listTime}>{fmtClock(s.seconds)}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * Curva de pulso en columnas, cada una del color de su zona, con una raya al
 * empezar cada sección.
 */
export function HeartChart({
  series,
  max,
  splits,
  height = 120,
  columns = 90,
  boundaries = true,
}: {
  series: (number | null)[];
  max: number;
  splits: Split[];
  height?: number;
  columns?: number;
  boundaries?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const cols = downsample(series, columns);
  const values = cols.filter((v): v is number => v != null);
  const lo = Math.max(40, Math.min(...values) - 10);
  const hi = Math.max(...values) + 5;
  const w = width / Math.max(1, cols.length);
  const total = series.length * SERIES_STEP || 1;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
      {width > 0 && values.length > 0 && (
        <Svg width={width} height={height}>
          {cols.map((v, i) => {
            if (v == null) return null;
            const h = Math.max(2, ((v - lo) / (hi - lo || 1)) * (height - 4));
            const zone = zoneOf(v, max);
            return (
              <Rect
                key={i}
                x={i * w + 0.5}
                y={height - h}
                width={Math.max(1, w - 1)}
                height={h}
                rx={Math.min(2, w / 3)}
                fill={zone ? ZONES[zone - 1].color : '#5a5a55'}
              />
            );
          })}
          {boundaries &&
            splits.slice(1).map((s, i) => {
              const x = (s.from / total) * width;
              return <Line key={i} x1={x} x2={x} y1={0} y2={height} stroke="rgba(255,255,255,0.35)" strokeDasharray="3,3" />;
            })}
        </Svg>
      )}
    </View>
  );
}

/** Minutos en cada zona (sin la de "por debajo"). */
export function ZoneBars({ seconds }: { seconds: number[] }) {
  const total = seconds.slice(1).reduce((a, b) => a + b, 0) || 1;
  return (
    <View style={styles.zones}>
      {ZONES.map((z) => {
        const s = seconds[z.n];
        return (
          <View key={z.n} style={styles.zoneRow}>
            <Text style={styles.zoneLabel}>{z.label}</Text>
            <View style={styles.zoneTrack}>
              <View style={[styles.zoneFill, { width: `${(s / total) * 100}%`, backgroundColor: z.color }]} />
            </View>
            <Text style={styles.zoneTime}>{s ? `${Math.round(s / 60)} min` : '—'}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** Tiempo total · pulso medio · calorías. */
export function ClassStats({ s }: { s: Pick<WodSession, 'duration_seconds' | 'avg_hr' | 'max_hr' | 'kcal'> }) {
  return (
    <View style={styles.stats}>
      <Stat label="Tiempo" value={fmtDuration(s.duration_seconds)} />
      {s.avg_hr != null && <Stat label="FC media" value={`${s.avg_hr}`} unit="lpm" />}
      {s.max_hr != null && <Stat label="FC máx" value={`${s.max_hr}`} unit="lpm" />}
      {s.kcal != null && <Stat label="Calorías" value={`${s.kcal}`} unit="kcal" />}
    </View>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>
        {value}
        {unit ? <Text style={styles.statUnit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

/**
 * Debajo del WOD del día: "Empezar clase" (hoy), la clase en curso, o el
 * resumen de la última clase de ese día.
 */
export function ClassDayCard({ memberId, date, isToday }: { memberId: string; date: string; isToday: boolean }) {
  const router = useRouter();
  const sessions = useClassSessions(memberId, date);
  const running = usePhoneClass();
  const [now, setNow] = useState(() => Date.now());
  const mine = running && running.memberId === memberId ? running : null;

  useEffect(() => {
    if (!mine || mine.pausedAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [mine]);

  if (mine) {
    const section = mine.sections[mine.index];
    const resting = isResting(mine);
    return (
      <Pressable onPress={() => router.push('/wod/clase')} style={({ pressed }) => [styles.live, pressed && { opacity: 0.85 }]}>
        <Text style={styles.liveKicker}>
          {resting ? 'CLASE EN DESCANSO' : mine.pausedAt ? 'CLASE EN PAUSA' : 'CLASE EN CURSO'}
        </Text>
        <View style={styles.liveRow}>
          <Text style={styles.liveTitle} numberOfLines={1}>
            {resting ? `Sigue: ${shortTitle(section.title)}` : shortTitle(section.title)}
          </Text>
          <Text style={styles.liveClock}>
            {fmtClock(resting ? (now - restSince(mine)) / 1000 : sectionSeconds(section, now, mine.pausedAt))}
          </Text>
        </View>
        <Text style={styles.liveHint}>
          {resting ? 'Toca para empezar la sección cuando diga el coach' : 'Toca para pasar a la siguiente sección'}
        </Text>
      </Pressable>
    );
  }

  const last = sessions.data?.[0];
  if (last) {
    return (
      <Card style={styles.summary}>
        <Pressable
          onPress={() => router.push({ pathname: '/wod/clase-resumen', params: { date, id: last.external_id } })}
          accessibilityRole="button"
          style={styles.gap}>
          <SectionLabel right={sessions.data!.length > 1 ? `${sessions.data!.length} clases` : 'Ver detalle ›'}>Tu clase</SectionLabel>
          <ClassStats s={last} />
          <SplitBar splits={last.splits} />
          <SplitList splits={last.splits} />
        </Pressable>
      </Card>
    );
  }

  if (!isToday) return null;
  return (
    <Pressable
      onPress={() => router.push('/wod/clase')}
      accessibilityRole="button"
      style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}>
      <Text style={styles.ctaIcon}>⏱</Text>
      <View style={styles.flex}>
        <Text style={styles.ctaTitle}>Empezar clase</Text>
        <Text style={styles.ctaText}>Toma el tiempo de cada sección (y tu pulso si tienes reloj)</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: space.md },
  exercises: { gap: 6 },
  exercise: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.fg },
  bar: { flexDirection: 'row', overflow: 'hidden', backgroundColor: colors.line2 },
  list: { gap: 6 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  listTitle: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.fg },
  listHr: { fontFamily: fonts.body, fontSize: 12, color: '#f87171' },
  listTime: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.fg, minWidth: 56, textAlign: 'right' },
  zones: { gap: 6 },
  zoneRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  zoneLabel: { width: 92, fontFamily: fonts.body, fontSize: 12, color: colors.fgDim },
  zoneTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.line2, overflow: 'hidden' },
  zoneFill: { height: 8, borderRadius: 4 },
  zoneTime: { width: 52, fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.fg, textAlign: 'right' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg },
  stat: { minWidth: 64 },
  statLabel: { fontFamily: fonts.condSemi, fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.fgMute },
  statValue: { fontFamily: fonts.display, fontSize: 22, color: colors.fg },
  statUnit: { fontFamily: fonts.body, fontSize: 12, color: colors.fgDim },
  summary: { gap: space.md, borderColor: 'rgba(232,75,31,0.35)' },
  live: { backgroundColor: 'rgba(232,75,31,0.14)', borderWidth: 1, borderColor: colors.accent, borderRadius: radius.lg, padding: space.lg, gap: 2 },
  liveKicker: { fontFamily: fonts.condSemi, fontSize: 12, letterSpacing: 2, color: colors.accent },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  liveTitle: { flex: 1, fontFamily: fonts.display, fontSize: 24, color: colors.fg, textTransform: 'uppercase' },
  liveClock: { fontFamily: fonts.display, fontSize: 28, color: colors.accent, fontVariant: ['tabular-nums'] },
  liveHint: { fontFamily: fonts.body, fontSize: 12, color: colors.fgDim },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  ctaIcon: { fontSize: 26 },
  ctaTitle: { fontFamily: fonts.display, fontSize: 20, color: colors.fg, textTransform: 'uppercase' },
  ctaText: { fontFamily: fonts.body, fontSize: 13, color: colors.fgDim, marginTop: 2 },
});
