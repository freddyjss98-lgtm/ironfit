import { todayInEcuador } from '@ironfit/shared/date';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { fmtClock, shortTitle } from '@/features/clase/clase';
import { classSections, sectionColor, SectionExercises } from '@/features/clase/parts';
import {
  backSection,
  discardPhoneClass,
  finishPhoneClass,
  hasStarted,
  isResting,
  nextSection,
  pausePhoneClass,
  restSince,
  resumePhoneClass,
  sectionSeconds,
  startPhoneClass,
  startSection,
  usePhoneClass,
  type PhoneClass,
} from '@/features/clase/phone-class';
import { classInput, classKeys, useSaveClass } from '@/features/clase/use-clase';
import { canReadHealth, canStartOnWatch, startClassOnWatch, useWatchClass, type LiveClass } from '@/features/clase/watch-class';
import { useHasWatch } from '@/features/watch/watch-run';
import { useDayWod } from '@/features/wod/use-day-wod';
import { useAuth } from '@/lib/auth';
import { alertQueued } from '@/lib/offline/outbox';
import { colors, fonts, radius, space } from '@/theme';

// "Empezar clase": se toma el tiempo de cada sección del WOD del día. Con
// Apple Watch, el reloj cronometra y mide el pulso (aquí solo se mira); sin
// reloj, el celular lleva los tiempos.
export default function ClassScreen() {
  const { member } = useAuth();
  const memberId = member!.id;
  const focused = useIsFocused();
  const running = usePhoneClass();
  const hasWatch = useHasWatch() && canStartOnWatch;
  const [watchStarting, setWatchStarting] = useState(false);
  const { live, reachable } = useWatchClass(focused && hasWatch);

  const mine = running && running.memberId === memberId ? running : null;
  if (mine) return <PhoneRunning c={mine} />;

  const watchLive = live && live.status !== 'idle' ? live : null;
  if (watchLive || watchStarting) {
    return <WatchRunning live={watchLive} reachable={reachable} starting={watchStarting} onGiveUp={() => setWatchStarting(false)} />;
  }

  return <StartClass hasWatch={hasWatch} onWatchStarted={() => setWatchStarting(true)} />;
}

// ── Antes de empezar ─────────────────────────────────────────────────────────

function StartClass({ hasWatch, onWatchStarted }: { hasWatch: boolean; onWatchStarted: () => void }) {
  const { member, session } = useAuth();
  const today = todayInEcuador();
  const wod = useDayWod(today);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  if (wod.isPending) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} />
      </Screen>
    );
  }

  // Como mucho 12 secciones y 60 letras por título (tope de wod_sessions.splits).
  const titles = classSections(wod.data).map((s) => s.title);
  const chosen = titles.filter((_, i) => !skip.has(i));

  const toggle = (i: number) => {
    const next = new Set(skip);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setSkip(next);
  };

  const startPhone = () =>
    startPhoneClass({ userId: session!.user.id, memberId: member!.id, date: today, titles: chosen.length ? chosen : ['Clase'] });

  const startWatch = async () => {
    setBusy(true);
    try {
      await startClassOnWatch();
      onWatchStarted();
    } catch (e) {
      Alert.alert('No se pudo', e instanceof Error ? e.message : 'Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Text style={styles.lead}>
        Cada sección empieza cuando tocas <Text style={styles.bold}>Empezar</Text>, cuando el coach dé la orden. Al terminarla
        toca <Text style={styles.bold}>Siguiente</Text> y descansa: ese rato no cuenta. Si te equivocas, toca{' '}
        <Text style={styles.bold}>Volver</Text>. Al final ves cuánto duró cada sección{hasWatch ? ', con tu pulso y calorías' : ''}.
      </Text>

      {titles.length > 0 ? (
        <Card style={styles.options}>
          <Text style={styles.optionsTitle}>Secciones de hoy</Text>
          {titles.map((t, i) => (
            <View key={`${i}-${t}`} style={styles.option}>
              <View style={[styles.dot, { backgroundColor: skip.has(i) ? colors.line2 : sectionColor(chosen.indexOf(t)) }]} />
              <Text style={[styles.optionText, skip.has(i) && styles.optionOff]} numberOfLines={1}>
                {shortTitle(t)}
              </Text>
              <Switch
                value={!skip.has(i)}
                onValueChange={() => toggle(i)}
                trackColor={{ true: colors.accent, false: colors.line2 }}
                thumbColor="#fff"
              />
            </View>
          ))}
          <Text style={styles.note}>Apaga las que no vas a hacer.</Text>
        </Card>
      ) : (
        <Card>
          <Text style={styles.optionText}>Hoy no hay planificación publicada: se cronometra la clase completa.</Text>
        </Card>
      )}

      {hasWatch ? (
        <>
          <Button label="Empezar en mi Apple Watch" onPress={startWatch} loading={busy} disabled={busy} />
          <Text style={styles.note}>
            Las secciones las pasas en el reloj. Si quieres saltarte alguna, ábrelo en el reloj desde WOD de hoy.
          </Text>
          <Button label="Solo con el celular" variant="secondary" onPress={startPhone} disabled={busy} />
        </>
      ) : (
        <Button label="Empezar clase" onPress={startPhone} />
      )}

      {!hasWatch && (
        <Text style={styles.note}>
          {Platform.OS === 'ios' && canReadHealth
            ? '¿Usas otro reloj (Cubitt, Garmin, Amazfit…)? Empieza también el entrenamiento en tu reloj: al terminar buscamos tu pulso en la app Salud y lo repartimos por sección.'
            : '¿Tienes reloj? Empieza también el entrenamiento en tu reloj para guardar tu pulso ahí.'}
        </Text>
      )}
    </Screen>
  );
}

// ── Clase en el celular ──────────────────────────────────────────────────────

function PhoneRunning({ c }: { c: PhoneClass }) {
  const router = useRouter();
  const { member, session } = useAuth();
  const save = useSaveClass(member!.id, session!.user.id);
  const [now, setNow] = useState(() => Date.now());
  const resting = isResting(c);

  useEffect(() => {
    if (c.pausedAt) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [c.pausedAt]);

  const section = c.sections[c.index];
  const prev = c.sections[c.index - 1];
  const next = c.sections[c.index + 1];
  // Los títulos se arman aquí, no dentro de los botones: el React Compiler lee
  // lo que usa una función al dibujar (para memorizarla), y en la primera
  // sección `prev` no existe. Con `prev!.title` dentro de askBack la app se
  // cerraba al abrir la clase.
  const title = shortTitle(section.title);
  const prevTitle = prev ? shortTitle(prev.title) : null;
  const total = c.sections.reduce((n, s) => n + sectionSeconds(s, now, c.pausedAt), 0);
  const started = hasStarted(c);

  const finish = async () => {
    const done = finishPhoneClass();
    if (!done) {
      router.back();
      return;
    }
    const input = classInput({
      externalId: `phone:${done.c.id}`,
      source: 'phone',
      date: done.c.date,
      startedAt: done.c.startedAt,
      endedAt: done.endedAt,
      splits: done.splits,
    });
    try {
      const r = await save.mutateAsync(input);
      if (r.queued) alertQueued();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : 'Inténtalo de nuevo.');
    }
    router.replace({ pathname: '/wod/clase-resumen', params: { date: input.workout_date, id: input.external_id } });
  };

  const askFinish = () =>
    Alert.alert(
      'Terminar la clase',
      resting || next ? 'Todavía quedan secciones. ¿Terminar igual?' : '¿Terminaste?',
      [
        { text: 'Seguir', style: 'cancel' },
        { text: 'Terminar', onPress: () => void finish() },
      ]
    );

  const askDiscard = () =>
    Alert.alert('Descartar la clase', 'Se borran los tiempos tomados.', [
      { text: 'Seguir', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: () => discardPhoneClass() },
    ]);

  // Con una sección corriendo, volver junta su tiempo con la anterior: se pregunta.
  const askBack = () => {
    if (prevTitle == null) return;
    Alert.alert(`Volver a ${prevTitle}`, `El tiempo de ${title} se suma a ${prevTitle}, como si no hubieras cambiado.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Volver', onPress: backSection },
    ]);
  };

  return (
    <Screen>
      <View style={styles.progress}>
        {c.sections.map((s, i) => (
          <View
            key={i}
            style={[
              styles.step,
              { backgroundColor: i < c.index || (i === c.index && !resting) ? sectionColor(i) : colors.line2 },
              i === c.index && styles.stepOn,
            ]}
          />
        ))}
      </View>

      {resting ? (
        <>
          <View style={styles.center}>
            <Text style={styles.kicker}>{started ? 'DESCANSO' : 'LISTO PARA EMPEZAR'}</Text>
            <Text style={[styles.bigClock, styles.restClock]}>{fmtClock((now - restSince(c)) / 1000)}</Text>
            <Text style={styles.total}>{started ? `Clase: ${fmtClock(total)}` : 'Espera la orden del coach'}</Text>
          </View>

          <Pressable
            onPress={startSection}
            style={({ pressed }) => [styles.next, { backgroundColor: sectionColor(c.index) }, pressed && { opacity: 0.85 }]}
            accessibilityRole="button">
            <Text style={styles.nextSmall}>
              Sección {c.index + 1} de {c.sections.length}
            </Text>
            <Text style={styles.nextBig} numberOfLines={1}>
              Empezar {shortTitle(section.title)} ▶
            </Text>
          </Pressable>

          {prevTitle != null && <Button label={`↩ Seguir con ${prevTitle}`} variant="secondary" onPress={backSection} />}
          {started && <Button label="Terminar clase" variant="secondary" onPress={askFinish} loading={save.isPending} />}
          <Button label="Descartar" variant="ghost" onPress={askDiscard} />

          <SectionExercises date={c.date} title={section.title} upcoming />
        </>
      ) : (
        <>
          <View style={styles.center}>
            <Text style={styles.kicker}>{c.pausedAt ? 'EN PAUSA' : `SECCIÓN ${c.index + 1} DE ${c.sections.length}`}</Text>
            <Text style={[styles.sectionTitle, { color: sectionColor(c.index) }]} numberOfLines={2}>
              {shortTitle(section.title)}
            </Text>
            <Text style={[styles.bigClock, c.pausedAt != null && styles.restClock]}>
              {fmtClock(sectionSeconds(section, now, c.pausedAt))}
            </Text>
            <Text style={styles.total}>Clase: {fmtClock(total)}</Text>
          </View>

          {next ? (
            <Pressable onPress={nextSection} style={({ pressed }) => [styles.next, pressed && { opacity: 0.85 }]} accessibilityRole="button">
              <Text style={styles.nextSmall}>Terminé {shortTitle(section.title)} → descanso</Text>
              <Text style={styles.nextBig} numberOfLines={1}>
                Siguiente: {shortTitle(next.title)}
              </Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => void finish()} style={({ pressed }) => [styles.next, pressed && { opacity: 0.85 }]} accessibilityRole="button">
              <Text style={styles.nextSmall}>Última sección</Text>
              <Text style={styles.nextBig}>Terminar clase ✓</Text>
            </Pressable>
          )}

          <View style={styles.row}>
            <View style={styles.flex}>
              <Button
                label={c.pausedAt ? 'Seguir' : 'Pausa'}
                variant="secondary"
                onPress={() => (c.pausedAt ? resumePhoneClass() : pausePhoneClass())}
              />
            </View>
            {next && (
              <View style={styles.flex}>
                <Button label="Terminar" variant="secondary" onPress={askFinish} loading={save.isPending} />
              </View>
            )}
          </View>
          {prevTitle != null && <Button label={`↩ Volver a ${prevTitle}`} variant="ghost" onPress={askBack} />}
          <Button label="Descartar" variant="ghost" onPress={askDiscard} />

          <SectionExercises date={c.date} title={section.title} />
        </>
      )}
      <Text style={styles.note}>Puedes bloquear el celular: el tiempo sigue corriendo.</Text>
    </Screen>
  );
}

// ── Clase en el Apple Watch ──────────────────────────────────────────────────

function WatchRunning({
  live,
  reachable,
  starting,
  onGiveUp,
}: {
  live: LiveClass | null;
  reachable: boolean;
  starting: boolean;
  onGiveUp: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { member } = useAuth();
  const memberId = member!.id;
  const [now, setNow] = useState(() => Date.now());
  const [seen, setSeen] = useState(false);
  if (live && !seen) setSeen(true);

  useEffect(() => {
    if (live?.status !== 'running') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live?.status]);

  // Si el reloj no arranca en 25 s, se vuelve a la pantalla de inicio.
  useEffect(() => {
    if (!starting || live) return;
    const id = setTimeout(onGiveUp, 25_000);
    return () => clearTimeout(id);
  }, [starting, live, onGiveUp]);

  // La clase terminó en el reloj: se refresca para que aparezca.
  const ended = seen && !live;
  useEffect(() => {
    if (ended) queryClient.invalidateQueries({ queryKey: classKeys.history(memberId) });
  }, [ended, memberId, queryClient]);

  if (!live) {
    return (
      <Screen>
        <Card style={styles.waitCard}>
          {ended ? (
            <Text style={styles.waitText}>¡Clase terminada! Si la guardaste en el reloj, ya está en tu WOD de hoy.</Text>
          ) : (
            <>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.waitText}>Abriendo Iron Fit en tu reloj…</Text>
            </>
          )}
        </Card>
        <Button
          label={ended ? 'Ver mi clase' : 'Volver'}
          variant="secondary"
          onPress={() => {
            queryClient.invalidateQueries({ queryKey: ['wod-sessions', memberId] });
            if (ended) router.replace({ pathname: '/wod/clase-resumen', params: { date: todayInEcuador() } });
            else router.back();
          }}
        />
      </Screen>
    );
  }

  const running = live.status === 'running' || live.status === 'resting';
  const resting = live.status === 'resting';
  const drift = running ? Math.max(0, now - live.receivedAt) / 1000 : 0;
  return (
    <Screen>
      <View style={styles.progress}>
        {Array.from({ length: live.count }, (_, i) => (
          <View
            key={i}
            style={[
              styles.step,
              { backgroundColor: i < live.index || (i === live.index && !resting) ? sectionColor(i) : colors.line2 },
              i === live.index && styles.stepOn,
            ]}
          />
        ))}
      </View>
      <View style={styles.center}>
        <Text style={styles.kicker}>
          {live.status === 'paused'
            ? 'EN PAUSA'
            : resting
              ? 'DESCANSO · EN TU RELOJ'
              : live.status === 'running'
                ? `SECCIÓN ${live.index + 1} DE ${live.count} · EN TU RELOJ`
                : 'TERMINANDO'}
        </Text>
        <Text style={[styles.sectionTitle, { color: sectionColor(live.index) }]} numberOfLines={2}>
          {resting ? `Sigue: ${shortTitle(live.title)}` : shortTitle(live.title)}
        </Text>
        <Text style={[styles.bigClock, resting && styles.restClock]}>
          {fmtClock((resting ? (live.restElapsed ?? 0) : live.sectionElapsed) + (resting || live.status === 'running' ? drift : 0))}
        </Text>
        <Text style={styles.total}>Clase: {fmtClock(live.elapsed + (resting ? 0 : drift))}</Text>
        <View style={styles.row}>
          {live.hr != null && <Text style={styles.hr}>♥ {live.hr} lpm</Text>}
          {live.kcal != null && <Text style={styles.kcal}>{live.kcal} kcal</Text>}
        </View>
      </View>
      <Text style={styles.note}>
        {!reachable
          ? 'Sin conexión con el reloj. La clase se sigue tomando ahí.'
          : live.status === 'finished'
            ? 'Toca Guardar en tu reloj.'
            : resting
              ? `Toca Empezar en tu reloj cuando diga el coach.`
              : live.next
                ? `Siguiente: ${shortTitle(live.next)}. Pasa de sección desde tu reloj.`
                : 'Última sección. Termina la clase desde tu reloj.'}
      </Text>
      {live.status !== 'finished' && <SectionExercises date={todayInEcuador()} title={live.title} upcoming={resting} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  lead: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.fgDim },
  bold: { fontFamily: fonts.bodySemi, color: colors.fg },
  options: { gap: space.sm },
  optionsTitle: { fontFamily: fonts.condSemi, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase', color: colors.fgMute },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  optionText: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.fg },
  optionOff: { color: colors.fgMute, textDecorationLine: 'line-through' },
  note: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.fgMute, textAlign: 'center' },
  progress: { flexDirection: 'row', gap: 4 },
  step: { flex: 1, height: 6, borderRadius: 3 },
  stepOn: { height: 10, marginTop: -2 },
  center: { alignItems: 'center', gap: space.xs, paddingVertical: space.lg },
  kicker: { fontFamily: fonts.condSemi, fontSize: 13, letterSpacing: 2, color: colors.fgDim },
  sectionTitle: { fontFamily: fonts.display, fontSize: 34, textAlign: 'center', textTransform: 'uppercase' },
  bigClock: { fontFamily: fonts.display, fontSize: 84, lineHeight: 96, color: colors.fg, fontVariant: ['tabular-nums'] },
  restClock: { color: colors.fgDim },
  total: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.fgDim, fontVariant: ['tabular-nums'] },
  next: { backgroundColor: colors.accent, borderRadius: radius.lg, paddingVertical: space.xl, paddingHorizontal: space.lg, alignItems: 'center' },
  nextSmall: { fontFamily: fonts.bodyMedium, fontSize: 13, color: 'rgba(255,255,255,0.85)' },
  nextBig: { fontFamily: fonts.display, fontSize: 26, color: '#fff', textTransform: 'uppercase', marginTop: 2 },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  hr: { fontFamily: fonts.bodySemi, fontSize: 16, color: '#f87171' },
  kcal: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.fgDim },
  waitCard: { gap: space.md, alignItems: 'center' },
  waitText: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.fg, textAlign: 'center' },
});
