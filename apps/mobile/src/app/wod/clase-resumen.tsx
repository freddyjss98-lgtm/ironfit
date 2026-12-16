import { todayInEcuador } from '@ironfit/shared/date';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Card, SectionLabel } from '@/components/card';
import { Screen } from '@/components/screen';
import {
  ageOn,
  fmtClock,
  fmtDuration,
  maxHeartRate,
  MIN_SPLIT,
  restSeconds,
  retime,
  shortTitle,
  validStarts,
  zoneSeconds,
  type WodSession,
} from '@/features/clase/clase';
import { ClassStats, HeartChart, sectionColor, SplitBar, SplitList, ZoneBars } from '@/features/clase/parts';
import { useClassSessions, useDeleteClass, useSaveClass } from '@/features/clase/use-clase';
import { canReadHealth, healthForSession } from '@/features/clase/watch-class';
import { useAuth } from '@/lib/auth';
import { fmtWeekdayLong } from '@/lib/dates';
import { alertQueued, isLocalId } from '@/lib/offline/outbox';
import { colors, fonts, radius, space } from '@/theme';

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-EC', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Guayaquil' });

export default function ClassSummaryScreen() {
  const { date, id } = useLocalSearchParams<{ date?: string; id?: string }>();
  const day = date ?? todayInEcuador();
  const { member, session } = useAuth();
  const memberId = member!.id;
  const router = useRouter();
  const sessions = useClassSessions(memberId, day);
  const [picked, setPicked] = useState<string | null>(id ?? null);

  if (sessions.isPending) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} />
      </Screen>
    );
  }
  const list = sessions.data ?? [];
  const s = list.find((x) => x.external_id === picked) ?? list[0];
  if (!s) {
    return (
      <Screen>
        <Card>
          <Text style={styles.text}>No hay clases cronometradas este día.</Text>
        </Card>
        <Button label="Volver" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={styles.date}>{fmtWeekdayLong(day)}</Text>
      {list.length > 1 && (
        <View style={styles.tabs}>
          {list.map((x) => (
            <Pressable
              key={x.external_id}
              onPress={() => setPicked(x.external_id)}
              style={[styles.tab, x.external_id === s.external_id && styles.tabOn]}
              accessibilityRole="tab"
              accessibilityState={{ selected: x.external_id === s.external_id }}>
              <Text style={[styles.tabText, x.external_id === s.external_id && styles.tabTextOn]}>{clock(x.started_at)}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Summary key={s.external_id} s={s} memberId={memberId} userId={session!.user.id} birthday={member!.birthday} />
    </Screen>
  );
}

function Summary({ s, memberId, userId, birthday }: { s: WodSession; memberId: string; userId: string; birthday: string | null }) {
  const router = useRouter();
  const save = useSaveClass(memberId, userId);
  const remove = useDeleteClass(memberId);
  const [looking, setLooking] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const rest = restSeconds(s.splits);
  const tried = useRef(false);

  const canLook = Platform.OS === 'ios' && canReadHealth && s.source === 'phone' && s.hr_source !== 'watch';

  const lookInHealth = async (silent: boolean) => {
    setLooking(true);
    try {
      const found = await healthForSession(s);
      if (!found) {
        setNotFound(true);
        if (!silent) {
          Alert.alert(
            'Sin pulso en Salud',
            'No encontramos pulso de la hora de tu clase. Abre la app de tu reloj para que sincronice con Salud y vuelve a intentar. Si te lo pide, permite que Iron Fit lea la frecuencia cardíaca.'
          );
        }
        return;
      }
      const { id: _id, ...rest } = s;
      await save.mutateAsync({ ...rest, ...found });
      setNotFound(false);
    } catch (e) {
      if (!silent) Alert.alert('No se pudo', e instanceof Error ? e.message : 'Inténtalo de nuevo.');
    } finally {
      setLooking(false);
    }
  };

  // Recién terminada, se busca una vez sola (sin avisos si no hay nada).
  useEffect(() => {
    if (!canLook || s.hr_source || tried.current) return;
    tried.current = true;
    void lookInHealth(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canLook, s.hr_source]);

  const max = maxHeartRate(ageOn(birthday, s.workout_date), s.max_hr);
  const series = s.hr_series ?? [];
  const hasSeries = series.some((v) => v != null);

  const askDelete = () =>
    Alert.alert('Borrar esta clase', 'Se borran sus tiempos y su pulso. Tu resultado del WOD no se toca.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () =>
          remove.mutate(s, {
            onSuccess: () => router.back(),
            onError: (e) => Alert.alert('No se pudo', e.message),
          }),
      },
    ]);

  return (
    <>
      <Card style={styles.card}>
        <SectionLabel right={s.source === 'watch' ? 'Apple Watch' : s.hr_source === 'health' ? 'Celular + Salud' : 'Celular'}>
          Tu clase
        </SectionLabel>
        <ClassStats s={s} />
        <SplitBar splits={s.splits} height={14} />
        <SplitList splits={s.splits} />
        {rest >= 60 && <Text style={styles.small}>Descanso entre secciones: {fmtDuration(rest)}</Text>}
        {isLocalId(s.id) && <Text style={styles.small}>⏳ Sin enviar: se guarda cuando vuelva la señal.</Text>}
      </Card>

      {editing && <RetimeCard s={s} memberId={memberId} userId={userId} onDone={() => setEditing(false)} />}

      {hasSeries ? (
        <Card style={styles.card}>
          <SectionLabel right={`máx. estimado ${max}`}>Pulso</SectionLabel>
          <HeartChart series={series} max={max} splits={s.splits} />
          <ZoneBars seconds={zoneSeconds(series, max)} />
          <Text style={styles.small}>
            Zonas según tu edad{birthday ? '' : ' (no tenemos tu fecha de nacimiento: usamos 190)'}. Las rayas marcan el cambio de
            sección.
          </Text>
        </Card>
      ) : canLook ? (
        <Card style={styles.card}>
          <SectionLabel>Pulso</SectionLabel>
          <Text style={styles.text}>
            {notFound
              ? 'Todavía no hay pulso en Salud de la hora de tu clase. Abre la app de tu reloj (Cubitt, Garmin…) para que sincronice y vuelve a intentar.'
              : '¿Entrenaste con reloj? Buscamos tu pulso en la app Salud y lo repartimos por sección.'}
          </Text>
          <Button label="Buscar mi pulso en Salud" variant="secondary" onPress={() => void lookInHealth(false)} loading={looking} />
        </Card>
      ) : null}

      <Button label="Compartir" onPress={() => router.push({ pathname: '/wod/compartir', params: { date: s.workout_date } })} />
      <Button label="Anotar mi resultado" variant="secondary" onPress={() => router.push({ pathname: '/wod/registrar', params: { date: s.workout_date } })} />
      <Text style={styles.small}>
        Empezó a las {clock(s.started_at)} · {fmtClock(s.duration_seconds)} sin pausas
      </Text>
      {!editing && s.splits.length > 1 && <Button label="Corregir tiempos" variant="ghost" onPress={() => setEditing(true)} />}
      <Button label="Borrar esta clase" variant="ghost" onPress={askDelete} loading={remove.isPending} />
    </>
  );
}

const STEPS = [
  { label: '−1′', d: -60 },
  { label: '−10″', d: -10 },
  { label: '+10″', d: 10 },
  { label: '+1′', d: 60 },
];

/**
 * Para arreglar un toque de más: se mueve el momento en que empezó cada
 * sección. El pulso se vuelve a repartir solo.
 */
function RetimeCard({ s, memberId, userId, onDone }: { s: WodSession; memberId: string; userId: string; onDone: () => void }) {
  const save = useSaveClass(memberId, userId);
  const [starts, setStarts] = useState(() => s.splits.map((x) => x.from));
  const end = s.splits[s.splits.length - 1].to;
  const valid = validStarts(s.splits, starts);
  const preview = valid ? retime(s, starts).splits : s.splits;

  const move = (i: number, d: number) => {
    const next = [...starts];
    const min = (i === 1 ? s.splits[0].from : next[i - 1]) + MIN_SPLIT;
    const max = (i === starts.length - 1 ? end : next[i + 1]) - MIN_SPLIT;
    next[i] = Math.min(max, Math.max(min, next[i] + d));
    setStarts(next);
  };

  const store = async () => {
    const { id: _id, ...rest } = s;
    try {
      const r = await save.mutateAsync({ ...rest, ...retime(s, starts) });
      if (r.queued) alertQueued();
      onDone();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : 'Inténtalo de nuevo.');
    }
  };

  return (
    <Card style={styles.card}>
      <SectionLabel>Corregir tiempos</SectionLabel>
      <Text style={styles.text}>
        Mueve cuándo empezó cada sección. Quedan seguidas: el descanso se suma a la sección anterior.
      </Text>
      {s.splits.slice(1).map((x, k) => {
        const i = k + 1;
        return (
          <View key={i} style={styles.retimeRow}>
            <View style={styles.retimeHead}>
              <View style={[styles.dot, { backgroundColor: sectionColor(i) }]} />
              <Text style={styles.retimeTitle} numberOfLines={1}>
                {shortTitle(x.title)}
              </Text>
              <Text style={styles.retimeAt}>empieza a los {fmtClock(starts[i] - s.splits[0].from)}</Text>
            </View>
            <View style={styles.steps}>
              {STEPS.map((st) => (
                <Pressable
                  key={st.label}
                  onPress={() => move(i, st.d)}
                  style={({ pressed }) => [styles.step, pressed && { opacity: 0.7 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`${shortTitle(x.title)} ${st.label}`}>
                  <Text style={styles.stepText}>{st.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
      <SplitBar splits={preview} height={12} />
      <SplitList splits={preview} />
      <View style={styles.row}>
        <View style={styles.flex}>
          <Button label="Cancelar" variant="secondary" onPress={onDone} />
        </View>
        <View style={styles.flex}>
          <Button label="Guardar" onPress={() => void store()} loading={save.isPending} disabled={!valid} />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: space.md },
  dot: { width: 10, height: 10, borderRadius: 5 },
  retimeRow: { gap: space.sm, paddingVertical: space.xs },
  retimeHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  retimeTitle: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.fg },
  retimeAt: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.fgDim, fontVariant: ['tabular-nums'] },
  steps: { flexDirection: 'row', gap: space.sm },
  step: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line2,
  },
  stepText: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.fg },
  date: { fontFamily: fonts.condSemi, fontSize: 13, letterSpacing: 2, textTransform: 'uppercase', color: colors.fgDim },
  card: { gap: space.md },
  text: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.fgDim },
  small: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.fgMute, textAlign: 'center' },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tab: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line2 },
  tabOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.fgDim },
  tabTextOn: { color: '#fff' },
});
