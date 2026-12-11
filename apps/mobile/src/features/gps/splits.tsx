// Tiempos por kilómetro: una barra por km (más larga = más lento).

import { StyleSheet, Text, View } from 'react-native';

import { SectionLabel } from '@/components/card';
import { fmtClock } from '@/features/sports/sports';
import { colors, fonts, space } from '@/theme';

export function Splits({ splits }: { splits: number[] | null | undefined }) {
  if (!splits?.length) return null;
  const slowest = Math.max(...splits);
  const fastest = Math.min(...splits);
  return (
    <View style={styles.box}>
      <SectionLabel>Por kilómetro</SectionLabel>
      {splits.map((secs, i) => (
        <View key={i} style={styles.row}>
          <Text style={styles.km}>{i + 1}</Text>
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${(secs / slowest) * 100}%` }, secs === fastest && styles.best]} />
          </View>
          <Text style={styles.time}>{fmtClock(secs)}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  km: { width: 24, fontFamily: fonts.cond, fontSize: 15, color: colors.fgDim },
  track: { flex: 1, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.06)', overflow: 'hidden' },
  bar: { height: 10, borderRadius: 5, backgroundColor: 'rgba(232,75,31,0.5)' },
  best: { backgroundColor: colors.accent },
  time: { width: 64, textAlign: 'right', fontFamily: fonts.display, fontSize: 16, color: colors.fg },
});
