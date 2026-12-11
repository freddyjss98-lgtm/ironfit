import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { LiveMetrics } from '@/features/gps/live-metrics';
import { RouteMap } from '@/features/gps/route-map';
import { Splits } from '@/features/gps/splits';
import { useWatchRun } from '@/features/watch/watch-run';
import { useAuth } from '@/lib/auth';
import { colors, fonts, space } from '@/theme';

/** Lo que puede tardar el reloj en abrir la app y empezar. */
const START_MS = 20_000;

const STATUS: Record<string, string> = {
  paused: 'EN PAUSA',
  finishing: 'TERMINANDO',
  finished: 'TERMINADA',
};

// La carrera que se está grabando con el Apple Watch, en vivo. El reloj es
// quien graba: aquí solo se mira (pausar y terminar se hace en el reloj).
export default function WatchRunScreen() {
  const { starting: asked } = useLocalSearchParams<{ starting?: string }>();
  const { member } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const focused = useIsFocused();
  const { run, reachable } = useWatchRun(focused);
  const { height } = useWindowDimensions();
  const [now, setNow] = useState(() => Date.now());
  const [seen, setSeen] = useState(false);
  const [starting, setStarting] = useState(asked === '1');

  const live = run && run.status !== 'idle' ? run : null;
  if (live && !seen) setSeen(true);

  useEffect(() => {
    if (live?.status !== 'running') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live?.status]);

  useEffect(() => {
    if (!starting) return;
    const id = setTimeout(() => setStarting(false), START_MS);
    return () => clearTimeout(id);
  }, [starting]);

  // Terminó en el reloj: que aparezca en la lista al volver.
  const ended = seen && run?.status === 'idle';
  const memberId = member!.id;
  useEffect(() => {
    if (ended) queryClient.invalidateQueries({ queryKey: ['activities', memberId] });
  }, [ended, memberId, queryClient]);

  if (!live) {
    return (
      <Screen>
        <Card style={styles.card}>
          {ended ? (
            <Text style={styles.text}>Listo. Si la guardaste, ya está en tus actividades.</Text>
          ) : run && !starting ? (
            <Text style={styles.text}>Tu reloj no está grabando. Abre Iron Fit en el reloj y toca Correr.</Text>
          ) : (
            <>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.text}>{starting ? 'Abriendo Iron Fit en tu reloj…' : 'Esperando a tu reloj… Tenlo puesto y cerca del iPhone.'}</Text>
            </>
          )}
        </Card>
        <Button label={ended ? 'Ver mis actividades' : 'Volver'} variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  // El reloj contesta cada pocos segundos: entre medio, el tiempo sigue aquí.
  const seconds = live.elapsed + (live.status === 'running' ? Math.max(0, now - live.receivedAt) / 1000 : 0);

  return (
    <Screen>
      <LiveMetrics
        sport={live.sport}
        seconds={seconds}
        meters={live.meters}
        pace={live.pace ?? null}
        elevation={live.elevation}
        heartRate={live.hr}
        status={STATUS[live.status]}
      />
      {live.points.length > 0 ? (
        <RouteMap points={live.points} height={Math.max(260, Math.round(height * 0.4))} follow />
      ) : (
        <View style={styles.waiting}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.dim}>
            {live.status === 'countdown' ? 'Empezando en tu reloj…' : 'El reloj está buscando señal GPS…'}
          </Text>
        </View>
      )}
      <Text style={styles.dim}>
        {!reachable
          ? 'Sin conexión con el reloj. La carrera se sigue grabando ahí.'
          : live.status === 'finished'
            ? 'Toca Guardar en tu reloj.'
            : 'Pausa y termina desde tu reloj.'}
      </Text>
      <Splits splits={live.splits} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md, alignItems: 'center' },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.fg, textAlign: 'center' },
  waiting: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxl },
  dim: { fontFamily: fonts.body, fontSize: 13, color: colors.fgDim, textAlign: 'center' },
});
