import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choice } from '@/components/choice';
import { Screen } from '@/components/screen';
import { currentPace, summarize } from '@/features/gps/geo';
import { LiveMetrics } from '@/features/gps/live-metrics';
import {
  clearRecording,
  elapsedMs,
  finishRecording,
  pauseRecording,
  resumeRecording,
  resumeTrackingIfNeeded,
  startRecording,
} from '@/features/gps/recorder';
import { RouteMap } from '@/features/gps/route-map';
import { useRecording } from '@/features/gps/use-recording';
import { GPS_SPORTS, type Sport } from '@/features/sports/sports';
import { Locked } from '@/features/training/locked';
import { useActiveMembership } from '@/features/training/use-active';
import { startOnWatch, useHasWatch } from '@/features/watch/watch-run';
import { useAuth } from '@/lib/auth';
import { colors, fonts, space } from '@/theme';

// Grabar una actividad con el GPS: elegir deporte → Empezar → Pausar /
// Reanudar → Terminar (pasa a /deportes/guardar). Se puede salir de la
// pantalla o apagarla: la grabación sigue.
export default function RecordScreen() {
  const { member } = useAuth();
  const router = useRouter();
  const active = useActiveMembership(member!.id);
  const { rec, now } = useRecording();
  const { height } = useWindowDimensions();
  const hasWatch = useHasWatch();
  const [sport, setSport] = useState<Sport | ''>('run');
  const [device, setDevice] = useState<'phone' | 'watch'>('phone');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    resumeTrackingIfNeeded();
  }, []);

  useEffect(() => {
    if (rec?.status === 'finished') router.replace('/deportes/guardar');
  }, [rec?.status, router]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert('No se pudo', e instanceof Error ? e.message : 'Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function startWatch(s: Sport) {
    await startOnWatch(s);
    router.replace({ pathname: '/deportes/reloj', params: { starting: '1' } });
  }

  if (active.data === false) {
    return (
      <Screen>
        <Locked what="Grabar actividades con GPS" />
      </Screen>
    );
  }
  if (rec === undefined) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} />
      </Screen>
    );
  }

  if (!rec) {
    const onWatch = hasWatch && device === 'watch';
    return (
      <Screen>
        <Choice<Sport>
          label="¿Qué vas a hacer?"
          value={sport}
          onChange={setSport}
          columns={3}
          options={GPS_SPORTS.map((s) => ({ value: s.key, label: `${s.emoji} ${s.label}` }))}
        />
        {hasWatch && (
          <Choice<'phone' | 'watch'>
            label="¿Con qué grabas?"
            value={device}
            onChange={setDevice}
            options={[
              { value: 'phone', label: '📱 Este celular' },
              { value: 'watch', label: '⌚ Mi Apple Watch' },
            ]}
          />
        )}
        <Card style={styles.tips}>
          <Text style={styles.tip}>📍 Sal a un lugar abierto y espera unos segundos a que el GPS tome señal.</Text>
          <Text style={styles.tip}>
            {onWatch
              ? '⌚ El reloj mide también tu pulso. Pausa y termina desde el reloj; puedes dejar el celular.'
              : '📱 Puedes bloquear el teléfono y guardarlo: la grabación sigue.'}
          </Text>
          <Text style={styles.tip}>🔒 Al compartir, se ocultan los primeros y últimos 200 m de tu ruta.</Text>
        </Card>
        <Button
          label={onWatch ? 'Empezar en el reloj' : 'Empezar'}
          disabled={!sport}
          loading={busy}
          onPress={() => sport && run(() => (onWatch ? startWatch(sport) : startRecording(sport)))}
        />
      </Screen>
    );
  }

  const stats = summarize(rec.points);
  const seconds = elapsedMs(rec, now) / 1000;
  // Ritmo de los últimos 30 s mientras se mueve; si no, el promedio (s/km).
  const live = rec.status === 'recording' ? currentPace(rec.points, now) : null;
  const paceSecs = live ?? (stats.distance_m >= 100 ? seconds / (stats.distance_m / 1000) : null);
  // Con un solo punto todavía no hay línea que dibujar.
  const waiting = rec.points.length < 2;

  function confirmFinish() {
    if (stats.distance_m < 50 && seconds < 60) {
      Alert.alert('Muy corta', 'Todavía no hay suficiente recorrido. ¿Descartar la grabación?', [
        { text: 'Seguir', style: 'cancel' },
        { text: 'Descartar', style: 'destructive', onPress: () => run(clearRecording) },
      ]);
      return;
    }
    run(finishRecording);
  }

  function confirmDiscard() {
    Alert.alert('Descartar actividad', 'Se borra lo grabado. No se puede deshacer.', [
      { text: 'No', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: () => run(clearRecording) },
    ]);
  }

  return (
    <Screen>
      <LiveMetrics
        sport={rec.sport}
        seconds={seconds}
        meters={stats.distance_m}
        pace={paceSecs}
        elevation={stats.elevation_m}
        status={rec.status === 'paused' ? 'EN PAUSA' : null}
      />

      {waiting ? (
        <View style={styles.waiting}>
          {rec.status === 'recording' && <ActivityIndicator color={colors.accent} />}
          <Text style={styles.waitingText}>
            {rec.status === 'paused'
              ? 'En pausa'
              : rec.lastAccuracy != null
                ? `Buscando señal GPS… (±${Math.round(rec.lastAccuracy)} m)`
                : 'Buscando señal GPS…'}
          </Text>
        </View>
      ) : (
        <RouteMap points={rec.points.map((p) => [p.lat, p.lng])} height={Math.max(260, Math.round(height * 0.4))} follow />
      )}

      {rec.status === 'recording' ? (
        <Button label="Pausar" variant="secondary" loading={busy} onPress={() => run(pauseRecording)} />
      ) : (
        <>
          <Button label="Reanudar" loading={busy} onPress={() => run(resumeRecording)} />
          <Button label="Terminar" variant="secondary" disabled={busy} onPress={confirmFinish} />
          <Button label="Descartar" variant="ghost" disabled={busy} onPress={confirmDiscard} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tips: { gap: space.sm },
  tip: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.fgDim },
  waiting: { height: 220, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  waitingText: { fontFamily: fonts.body, fontSize: 13, color: colors.fgDim },
});
