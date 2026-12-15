import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Notice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { decodePolyline } from '@/features/gps/geo';
import { RouteMap } from '@/features/gps/route-map';
import { Splits } from '@/features/gps/splits';
import { activityName, fmtClock, fmtDistance, fmtPace, sportEmoji } from '@/features/sports/sports';
import { useActivities, useDeleteActivity } from '@/features/sports/use-activities';
import { useAuth } from '@/lib/auth';
import { ecuadorDateOf, fmtShort } from '@/lib/dates';
import { colors, fonts, space } from '@/theme';

// Una actividad guardada: mapa, datos y tiempos por kilómetro.
export default function ActivityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { member } = useAuth();
  const router = useRouter();
  const activities = useActivities(member!.id);
  const del = useDeleteActivity(member!.id);

  if (activities.isPending) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} />
      </Screen>
    );
  }
  const a = activities.data?.find((x) => x.id === id);
  if (!a) {
    return (
      <Screen>
        <Notice message="No encontramos esa actividad." />
      </Screen>
    );
  }

  const route = a.route_polyline ? decodePolyline(a.route_polyline) : [];
  const pace = fmtPace(a.sport, a.duration_seconds, a.distance_m);
  const stats = [
    { label: 'Tiempo', value: fmtClock(a.duration_seconds) },
    a.distance_m ? { label: 'Distancia', value: fmtDistance(a.distance_m, a.sport) ?? '' } : null,
    pace ? { label: a.sport === 'bike' ? 'Velocidad' : 'Ritmo', value: pace } : null,
    a.elevation_m ? { label: 'Desnivel', value: `${a.elevation_m} m` } : null,
    a.avg_hr ? { label: 'Pulso medio', value: `${a.avg_hr}` } : null,
    a.max_hr ? { label: 'Pulso máx.', value: `${a.max_hr}` } : null,
    a.calories ? { label: a.calories_estimated ? 'kcal (est.)' : 'kcal', value: `${a.calories}` } : null,
  ].filter((s): s is { label: string; value: string } => !!s);

  function remove(activityId: string) {
    Alert.alert('Borrar actividad', 'También se quita de la comunidad. No se puede deshacer.', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () =>
          del.mutate(activityId, {
            onSuccess: () => router.back(),
            onError: (e) => Alert.alert('No se pudo borrar', e.message),
          }),
      },
    ]);
  }

  return (
    <Screen>
      <Text style={styles.sport}>
        {sportEmoji(a.sport)} {activityName(a)} · {fmtShort(ecuadorDateOf(a.started_at))}
        {a.external_id?.startsWith('watch:') ? ' · ⌚' : ''}
        {a.source === 'health' ? ` · ${a.source_name ?? 'Salud'}` : ''}
      </Text>
      {route.length > 1 && <RouteMap points={route} height={320} />}
      <Card style={styles.stats}>
        {stats.map((s) => (
          <View key={s.label} style={styles.stat}>
            <Text style={styles.value}>{s.value}</Text>
            <Text style={styles.unit}>{s.label}</Text>
          </View>
        ))}
      </Card>
      {a.km_splits?.length ? (
        <Card>
          <Splits splits={a.km_splits} />
        </Card>
      ) : null}
      {a.notes ? <Text style={styles.notes}>{a.notes}</Text> : null}
      {route.length > 1 && <Text style={styles.hint}>Por tu privacidad, los primeros y últimos 200 m no se dibujan.</Text>}
      <Button label="Compartir" onPress={() => router.push({ pathname: '/deportes/compartir', params: { id: a.id } })} />
      <Button label="Borrar" variant="ghost" loading={del.isPending} onPress={() => remove(a.id)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  sport: { fontFamily: fonts.cond, fontSize: 16, letterSpacing: 2, textTransform: 'uppercase', color: colors.accent },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg },
  stat: { width: '33.33%', alignItems: 'center' },
  value: { fontFamily: fonts.display, fontSize: 20, lineHeight: 26, color: colors.fg },
  unit: { fontFamily: fonts.condSemi, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', color: colors.fgMute },
  notes: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.fg },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.fgMute, textAlign: 'center' },
});
