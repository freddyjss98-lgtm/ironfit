// Los números grandes mientras se graba (con el celular o con el reloj).

import { StyleSheet, Text, View } from 'react-native';

import { fmtClock, sportEmoji, sportLabel } from '@/features/sports/sports';
import { colors, fonts } from '@/theme';

type Props = {
  sport: string;
  seconds: number;
  meters: number;
  /** s/km. */
  pace: number | null;
  elevation: number;
  /** Solo con el reloj. */
  heartRate?: number | null;
  /** "EN PAUSA", "TERMINADA"… */
  status?: string | null;
};

export function LiveMetrics({ sport, seconds, meters, pace, elevation, heartRate, status }: Props) {
  const bike = sport === 'bike';
  const metrics = [
    // Hacia abajo: no mostrar "1.00" antes de completar el kilómetro.
    { value: (Math.floor(meters / 10) / 100).toFixed(2), unit: 'km' },
    { value: !pace ? '—' : bike ? (3600 / pace).toFixed(1) : fmtClock(pace), unit: bike ? 'km/h' : 'ritmo /km' },
    heartRate ? { value: `${heartRate}`, unit: '❤️ pulso' } : { value: `${Math.round(elevation)}`, unit: 'm desnivel' },
  ];
  return (
    <>
      <Text style={styles.sport}>
        {sportEmoji(sport)} {sportLabel(sport)}
        {status ? ` · ${status}` : ''}
      </Text>
      <View style={styles.center}>
        <Text style={styles.clock}>{fmtClock(seconds)}</Text>
        <Text style={styles.unit}>Tiempo</Text>
      </View>
      <View style={styles.row}>
        {metrics.map((m) => (
          <View key={m.unit} style={styles.metric}>
            <Text style={styles.value}>{m.value}</Text>
            <Text style={styles.unit}>{m.unit}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  sport: {
    fontFamily: fonts.cond,
    fontSize: 16,
    letterSpacing: 2,
    textTransform: 'uppercase',
    color: colors.accent,
    textAlign: 'center',
  },
  center: { alignItems: 'center' },
  clock: { fontFamily: fonts.display, fontSize: 72, lineHeight: 80, color: colors.fg },
  row: { flexDirection: 'row' },
  metric: { flex: 1, alignItems: 'center' },
  value: { fontFamily: fonts.display, fontSize: 32, lineHeight: 38, color: colors.fg },
  unit: { fontFamily: fonts.condSemi, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', color: colors.fgMute },
});
