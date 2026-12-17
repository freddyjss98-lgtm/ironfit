// Check-in por ubicación: registra la entrada sola cuando el socio abre la app
// en el gimnasio, o cuando toca el aviso de llegada (iPhone).

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Alert, AppState, Platform, StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { registerForPush } from '@/lib/push';
import { supabase } from '@/lib/supabase';
import { colors, fonts, space } from '@/theme';

import { ARRIVAL_SCREEN, markArrivalDone, restArrivalToday, syncArrival } from './arrival';
import { askLocation, fetchZone, isAtGym, zoneKey, type CheckInZone } from './zone';

/** Pasada una hora, tocar el aviso ya no prueba que siga en el gimnasio. */
const ARRIVAL_FRESH_MS = 60 * 60 * 1000;

let busy = false;
/** Tocó el aviso de llegada: hasta este momento no hace falta el GPS. */
let arrivedUntil = 0;
/** Último aviso ya atendido (el hook devuelve el mismo al volver a montarse). */
let handledNotice = 0;

async function attempt(queryClient: QueryClient, memberId: string): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const zone = await fetchZone();
    queryClient.setQueryData(zoneKey(memberId), zone);
    await syncArrival(zone).catch(() => {});
    if (!zone?.auto || !zone.active || !zone.open || zone.today_source) return;

    // Se mira dos veces: puede tocar el aviso mientras el GPS busca.
    const arrived = () => Date.now() < arrivedUntil;
    if (!arrived() && !(await isAtGym(zone)) && !arrived()) return;

    const { error } = await supabase.rpc('member_check_in', { p_source: 'ubicacion' });
    if (error) return; // queda el botón "Llegué al gym"
    arrivedUntil = 0;
    queryClient.setQueryData(zoneKey(memberId), { ...zone, today_source: 'ubicacion' } satisfies CheckInZone);
    queryClient.invalidateQueries({ queryKey: ['home', memberId] });
    await restArrivalToday();
  } catch {
    // Sin internet, sin GPS o servidor sin la función: queda el botón.
  } finally {
    busy = false;
  }
}

/** Se monta una vez dentro de las pestañas (sesión iniciada). */
export function AutoCheckIn({ memberId }: { memberId: string }) {
  const queryClient = useQueryClient();

  useEffect(() => {
    const run = () => void attempt(queryClient, memberId);
    run();
    const appSub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run();
    });
    // Llegó con la app abierta: no hace falta que toque nada.
    const noticeSub = Notifications.addNotificationReceivedListener((n) => {
      if (n.request.content.data?.screen !== ARRIVAL_SCREEN) return;
      void markArrivalDone();
      run();
    });
    return () => {
      appSub.remove();
      noticeSub.remove();
    };
  }, [memberId, queryClient]);

  const tapped = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (tapped?.notification.request.content.data?.screen !== ARRIVAL_SCREEN) return;
    const date = tapped.notification.date;
    const at = date < 1e12 ? date * 1000 : date; // segundos o milisegundos
    if (at === handledNotice) return;
    handledNotice = at;
    void markArrivalDone();
    if (Date.now() - at > ARRIVAL_FRESH_MS) return;
    arrivedUntil = Date.now() + 5 * 60 * 1000;
    void attempt(queryClient, memberId);
  }, [tapped, memberId, queryClient]);

  return null;
}

/** La zona y la preferencia del socio. En error (servidor viejo) no se muestra nada. */
export function useCheckInZone(memberId: string) {
  return useQuery({ queryKey: zoneKey(memberId), queryFn: fetchZone, retry: false });
}

function useSetAutoCheckIn(memberId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (on: boolean) => {
      if (on) await askLocation();
      const { error } = await supabase.rpc('set_auto_checkin', { p_on: on });
      if (error) throw new Error(error.message);
      // El aviso al llegar es una notificación; si la niega, el resto funciona.
      if (on && Platform.OS === 'ios') await registerForPush(true);
      return on;
    },
    onSuccess: (on) => {
      queryClient.setQueryData<CheckInZone | null>(zoneKey(memberId), (z) => (z ? { ...z, auto: on } : z));
      void attempt(queryClient, memberId);
    },
    onError: (e: Error) => Alert.alert('No se pudo activar', e.message),
  });
}

const HOW =
  Platform.OS === 'ios'
    ? 'Al abrir Iron Fit en el gym se registra sola, aquí y en tu Apple Watch. También te avisamos al llegar.'
    : 'Al abrir Iron Fit en el gym se registra sola.';
const PRIVACY = 'Usamos tu ubicación solo para eso y no la guardamos.';

/** En el inicio, hasta que el socio elija. */
export function AutoCheckInOffer({ memberId }: { memberId: string }) {
  const zone = useCheckInZone(memberId);
  const set = useSetAutoCheckIn(memberId);
  if (!zone.data || !zone.data.active || zone.data.auto !== null) return null;

  return (
    <Card style={styles.offer}>
      <View>
        <Text style={styles.title}>¿Marcamos tu entrada por ti?</Text>
        <Text style={styles.text}>
          {HOW} {PRIVACY}
        </Text>
      </View>
      <Button label="Activar" loading={set.isPending && set.variables} disabled={set.isPending} onPress={() => set.mutate(true)} />
      <Button label="Ahora no" variant="ghost" disabled={set.isPending} onPress={() => set.mutate(false)} />
    </Card>
  );
}

/** En el perfil. */
export function AutoCheckInSwitch({ memberId }: { memberId: string }) {
  const zone = useCheckInZone(memberId);
  const set = useSetAutoCheckIn(memberId);
  if (!zone.data) return null;

  return (
    <Card style={styles.row}>
      <View style={styles.flex}>
        <Text style={styles.title}>Marcar mi entrada al llegar</Text>
        <Text style={styles.text}>
          {HOW} {PRIVACY}
        </Text>
      </View>
      <Switch
        value={!!zone.data.auto}
        disabled={set.isPending}
        onValueChange={(v) => set.mutate(v)}
        trackColor={{ true: colors.accent, false: colors.line2 }}
        thumbColor="#fff"
        accessibilityLabel="Marcar mi entrada al llegar"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  offer: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1 },
  title: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.fg },
  text: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.fgMute, marginTop: 2 },
});
