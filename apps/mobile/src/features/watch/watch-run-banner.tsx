// Aviso en Deportes de que se está corriendo con el Apple Watch.

import { useRouter } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { Pressable, StyleSheet, Text } from 'react-native';

import { fmtClock } from '@/features/sports/sports';
import { colors, fonts, radius, space } from '@/theme';

import { useHasWatch, useWatchRun } from './watch-run';

export function WatchRunBanner() {
  const router = useRouter();
  const focused = useIsFocused();
  const hasWatch = useHasWatch();
  const { run } = useWatchRun(focused && hasWatch, 8000);
  if (!run || run.status === 'idle') return null;

  const text =
    run.status === 'finished'
      ? '⌚ Termina de guardar tu carrera en el reloj'
      : `⌚ ${run.status === 'paused' ? 'En pausa' : 'Grabando'} · ${fmtClock(run.elapsed)} · ${(run.meters / 1000).toFixed(2)} km`;

  return (
    <Pressable
      onPress={() => router.push('/deportes/reloj')}
      accessibilityRole="button"
      style={({ pressed }) => [styles.box, pressed && { opacity: 0.8 }]}>
      <Text style={styles.text}>{text}</Text>
      <Text style={styles.action}>Ver ›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    backgroundColor: 'rgba(232,75,31,0.15)',
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  text: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 14, color: colors.fg },
  action: { fontFamily: fonts.cond, fontSize: 15, letterSpacing: 1, color: colors.accent },
});
