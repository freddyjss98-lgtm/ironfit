import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';

import { colors, fonts, radius, space } from '@/theme';

/** Segundos de cuenta regresiva antes de arrancar (para dejar el celular y prepararse). */
const COUNTDOWN = 10;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Cronómetro para las partes "por tiempo" de Mi WOD: 10 s de cuenta regresiva,
 * corre hasta que se toca Parar y devuelve los segundos (sin contar las
 * pausas). Se mide con la hora del celular, así que sigue bien aunque se
 * apague la pantalla un rato.
 */
export function Stopwatch({ label, onStop, onCancel }: { label: string; onStop: (seconds: number) => void; onCancel: () => void }) {
  useKeepAwake();
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  // Pausa: cuándo empezó la actual y cuánto sumaron las anteriores (ms).
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [pausedMs, setPausedMs] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  const elapsed = ((pausedAt ?? now) - startedAt - pausedMs) / 1000;
  const counting = elapsed < COUNTDOWN;
  // Se queda en 0 al terminar la cuenta: si siguiera bajando (-1, -2…) el
  // efecto de abajo volvía a correr cada segundo y vibraba sin parar.
  const left = Math.max(0, Math.ceil(COUNTDOWN - elapsed));
  const seconds = Math.max(0, Math.floor(elapsed - COUNTDOWN));

  // Vibra solo en los últimos 3 segundos de la cuenta regresiva (3, 2, 1);
  // mientras cuenta el tiempo, nada.
  useEffect(() => {
    if (counting && left <= 3) Vibration.vibrate(80);
  }, [counting, left]);

  function togglePause() {
    const t = Date.now();
    if (pausedAt === null) {
      setPausedAt(t);
    } else {
      setPausedMs((ms) => ms + (t - pausedAt));
      setPausedAt(null);
      setNow(t);
    }
  }

  return (
    <Modal visible animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.screen}>
        <Text style={styles.label} numberOfLines={2}>
          {label}
        </Text>
        <Text style={styles.phase}>{counting ? 'Prepárate' : pausedAt !== null ? 'En pausa' : '¡Dale!'}</Text>
        <Text
          style={[styles.time, counting && styles.countdown, pausedAt !== null && styles.paused]}
          accessibilityLiveRegion="polite">
          {counting ? left : mmss(seconds)}
        </Text>

        <View style={styles.actions}>
          {!counting && (
            <Pressable
              onPress={togglePause}
              style={({ pressed }) => [styles.pause, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityLabel={pausedAt !== null ? 'Seguir contando' : 'Pausar el cronómetro'}>
              <Text style={styles.pauseText}>{pausedAt !== null ? 'Seguir' : 'Pausar'}</Text>
            </Pressable>
          )}
          {!counting && (
            <Pressable
              onPress={() => onStop(Math.max(1, seconds))}
              style={({ pressed }) => [styles.stop, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityLabel="Parar y anotar el tiempo">
              <Text style={styles.stopText}>Parar</Text>
            </Pressable>
          )}
          <Pressable onPress={onCancel} style={styles.cancel} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.cancelText}>Cancelar</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** Botón chico que abre el cronómetro, al lado del campo de tiempo. */
export function StopwatchButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.open} accessibilityRole="button" accessibilityLabel="Cronometrar">
      <Text style={styles.openText}>⏱ Cronómetro</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md },
  label: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.accent, textAlign: 'center' },
  phase: { fontFamily: fonts.condSemi, fontSize: 14, letterSpacing: 2, textTransform: 'uppercase', color: colors.fgMute },
  time: { fontFamily: fonts.display, fontSize: 96, lineHeight: 110, color: colors.fg, fontVariant: ['tabular-nums'] },
  countdown: { color: colors.accent },
  paused: { color: colors.fgDim },
  actions: { alignSelf: 'stretch', gap: space.md, marginTop: space.xl },
  stop: { backgroundColor: colors.accent, borderRadius: radius.md, paddingVertical: space.xl, alignItems: 'center' },
  stopText: { fontFamily: fonts.display, fontSize: 28, color: '#fff', textTransform: 'uppercase' },
  pause: { borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingVertical: space.lg, alignItems: 'center' },
  pauseText: { fontFamily: fonts.display, fontSize: 22, color: colors.fg, textTransform: 'uppercase' },
  cancel: { alignItems: 'center', paddingVertical: space.md },
  cancelText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.fgDim },
  open: { alignSelf: 'flex-start', borderWidth: 1, borderColor: colors.line2, borderRadius: 999, paddingHorizontal: space.md, paddingVertical: 6 },
  openText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.fgDim },
});
