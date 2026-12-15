import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Notice } from '@/components/notice';
import { Screen } from '@/components/screen';
import type { Candidate } from '@/features/sports/health-import';
import { fmtDistance, fmtDuration, fmtPace, sportEmoji } from '@/features/sports/sports';
import {
  canImportHealth,
  useConnectHealth,
  useHealthCandidates,
  useHealthPrefs,
  useImportHealth,
  useResetIgnored,
} from '@/features/sports/use-health-import';
import { useAuth } from '@/lib/auth';
import { ecuadorDateOf, fmtShort } from '@/lib/dates';
import { colors, fonts, space } from '@/theme';

// Traer a Deportes lo que otro reloj guardó en Apple Salud: el socio revisa la
// lista, marca lo que quiere y lo importa de una vez.
export default function ImportHealthScreen() {
  const { member } = useAuth();
  const router = useRouter();
  const prefs = useHealthPrefs();
  const connect = useConnectHealth();
  const on = prefs.data?.on === true;
  const candidates = useHealthCandidates(member!.id, on);
  const run = useImportHealth(member!.id);
  const reset = useResetIgnored();

  // Solo lo que el socio cambió; el resto sigue lo sugerido por classify().
  const [changed, setChanged] = useState<Map<string, boolean>>(new Map());
  const rows = useMemo(() => candidates.data ?? [], [candidates.data]);
  const isOn = (c: Candidate) => changed.get(c.w.id) ?? c.selected;
  const chosen = rows.filter(isOn);

  if (!canImportHealth) {
    return (
      <Screen>
        <Notice tone="ok" message="Para traer entrenamientos de Salud necesitas la última versión de Iron Fit en un iPhone." />
      </Screen>
    );
  }

  if (!prefs.data) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} />
      </Screen>
    );
  }

  if (!on) {
    return (
      <Screen>
        <Text style={styles.title}>Trae tus entrenamientos de Salud</Text>
        <Text style={styles.body}>
          Si usas Garmin, Cubitt, Huawei, Amazfit u otro reloj que guarde en la app Salud del iPhone, Iron Fit puede
          traer esos entrenamientos a Deportes: distancia, tiempo, pulso, calorías y, si la hay, la ruta.
        </Text>
        <Text style={styles.body}>Tú eliges cuáles. Nada se publica en la comunidad.</Text>
        <Text style={styles.small}>
          iOS te va a preguntar qué datos compartir con Iron Fit. Activa Entrenamientos, Rutas de entrenamiento y
          Frecuencia cardíaca.
        </Text>
        <Button label="Conectar con Salud" loading={connect.isPending} onPress={() => connect.mutate()} />
      </Screen>
    );
  }

  function toggle(c: Candidate) {
    setChanged((prev) => new Map(prev).set(c.w.id, !isOn(c)));
  }

  function doImport() {
    const skipped = rows.filter((c) => !isOn(c));
    run.mutate(
      { chosen, skipped },
      {
        onSuccess: (r) => {
          const parts = [`${r.imported} ${r.imported === 1 ? 'entrenamiento importado' : 'entrenamientos importados'}.`];
          if (r.failed) parts.push(`${r.failed} no se pudieron importar; vuelve a intentarlo luego.`);
          if (r.completed.length) parts.push(`🏆 Cumpliste: ${r.completed.join(', ')}.`);
          Alert.alert('Listo', parts.join('\n'), [{ text: 'OK', onPress: () => router.back() }]);
        },
        onError: (e) => Alert.alert('No se pudo importar', e.message),
      }
    );
  }

  const ignoredCount = prefs.data.ignored.length;

  return (
    <Screen onRefresh={() => candidates.refetch()} refreshing={candidates.isRefetching}>
      <Text style={styles.small}>Entrenamientos de los últimos 30 días que tu reloj guardó en Salud.</Text>

      {candidates.isError ? (
        <Notice message="No pudimos leer Salud. Vuelve a intentarlo." />
      ) : candidates.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : rows.length === 0 ? (
        <Card style={styles.empty}>
          <Text style={styles.body}>No hay entrenamientos nuevos para traer.</Text>
          <Text style={styles.small}>
            Si grabaste algo con tu reloj y no aparece: en la app de tu reloj (Garmin Connect, Cubitt, Huawei Health,
            Zepp…) activa que comparta con Salud. Y en Salud → tu foto → Apps → Iron Fit, deja activos Entrenamientos,
            Rutas y Frecuencia cardíaca.
          </Text>
        </Card>
      ) : (
        <>
          <Card style={styles.list}>
            {rows.map((c, i) => (
              <Row key={c.w.id} c={c} first={i === 0} on={isOn(c)} onPress={() => toggle(c)} />
            ))}
          </Card>
          <Text style={styles.small}>
            Fuerza, HIIT y otros del gimnasio vienen sin marcar: tu clase ya cuenta en Clases. Los que dejes sin marcar no
            vuelven a aparecer.
          </Text>
          <Button
            label={chosen.length ? `Importar ${chosen.length}` : 'Marca los que quieres traer'}
            disabled={!chosen.length}
            loading={run.isPending}
            onPress={doImport}
          />
        </>
      )}

      {ignoredCount > 0 && (
        <Button
          label={`Volver a mostrar los que dejé fuera (${ignoredCount})`}
          variant="ghost"
          loading={reset.isPending}
          onPress={() => reset.mutate()}
        />
      )}
    </Screen>
  );
}

function Row({ c, first, on, onPress }: { c: Candidate; first: boolean; on: boolean; onPress: () => void }) {
  const w = c.w;
  const seconds = Math.round(w.duration);
  const meters = w.meters ? Math.round(w.meters) : null;
  const details = [
    fmtDuration(seconds),
    fmtDistance(meters, w.sport),
    fmtPace(w.sport, seconds, meters),
    w.avgHr ? `♥ ${Math.round(w.avgHr)}` : null,
    w.kcal ? `${Math.round(w.kcal)} kcal` : null,
  ].filter(Boolean);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      style={({ pressed }) => [styles.row, !first && styles.rowBorder, pressed && { opacity: 0.7 }]}>
      <View style={[styles.box, on && styles.boxOn]}>{on && <Text style={styles.check}>✓</Text>}</View>
      <Text style={styles.emoji}>{sportEmoji(w.sport)}</Text>
      <View style={styles.flex}>
        <Text style={styles.name}>
          {w.name} · {fmtShort(ecuadorDateOf(new Date(w.start).toISOString()))}
        </Text>
        <Text style={styles.meta}>{details.join(' · ')}</Text>
        <Text style={styles.source}>
          {w.sourceName}
          {c.reason ? ` · ${c.reason}` : ''}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  title: { fontFamily: fonts.display, fontSize: 24, color: colors.fg },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.fg },
  small: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.fgMute },
  empty: { gap: space.sm },
  list: { padding: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  rowBorder: { borderTopWidth: 1, borderTopColor: 'rgba(36,36,36,0.6)' },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.fgMute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  check: { color: '#fff', fontSize: 13, fontFamily: fonts.bodySemi, lineHeight: 16 },
  emoji: { fontSize: 22 },
  name: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.fg },
  meta: { fontFamily: fonts.body, fontSize: 12, color: colors.fgDim },
  source: { fontFamily: fonts.body, fontSize: 12, color: colors.fgMute },
});
