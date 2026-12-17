// "Llegué al gym": registra la asistencia del día con la RPC member_check_in
// (membresía activa y una vez por día, reglas de la base). Alimenta la meta
// semanal y los logros; a la racha solo suma si el GPS lo ve en el gimnasio
// (o si lo marca recepción), ver packages/shared/src/portal/stats.ts.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { restArrivalToday } from '@/features/checkin/arrival';
import { useCheckInZone } from '@/features/checkin/auto-check-in';
import { fetchZone, isAtGym, zoneKey } from '@/features/checkin/zone';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space } from '@/theme';

type Located = 'gym' | 'away' | 'closed' | 'no-permission';

/** Tocó el botón: aquí sí se puede pedir el permiso de ubicación. */
async function locate(): Promise<Located> {
  try {
    const zone = await fetchZone();
    if (!zone) return 'away';
    // Fuera del horario de clases la base no acepta la entrada por ubicación.
    if (!zone.open) return 'closed';
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return 'no-permission';
    return (await isAtGym(zone)) ? 'gym' : 'away';
  } catch {
    return 'away';
  }
}

export function CheckInCard({ memberId, checkedInToday }: { memberId: string; checkedInToday: boolean }) {
  const queryClient = useQueryClient();
  const zone = useCheckInZone(memberId);
  const checkIn = useMutation({
    mutationFn: async (): Promise<Located> => {
      const located = await locate();
      if (located === 'gym') {
        const { error } = await supabase.rpc('member_check_in', { p_source: 'ubicacion' });
        if (!error) return 'gym';
      }
      const { error } = await supabase.rpc('member_check_in');
      if (error) throw new Error(error.message);
      return located === 'gym' ? 'away' : located;
    },
    onSuccess: (located) => {
      void restArrivalToday();
      queryClient.invalidateQueries({ queryKey: ['home', memberId] });
      queryClient.invalidateQueries({ queryKey: zoneKey(memberId) });
      if (located === 'gym') return;
      Alert.alert(
        'Entrada registrada',
        located === 'no-permission'
          ? 'Para que sume a tu racha, Iron Fit necesita tu ubicación: actívala en los ajustes del teléfono. También puede marcarte recepción.'
          : located === 'closed'
            ? 'Fuera del horario de clases la entrada no suma a tu racha. Si estás entrenando, pide que te marque recepción.'
            : 'No te ubicamos en el gimnasio, así que esta vez no suma a tu racha. Si estás aquí, pide que te marque recepción.'
      );
    },
    onError: (e: Error) => Alert.alert('No se pudo registrar', e.message),
  });

  if (checkedInToday) {
    return (
      <View style={[styles.card, styles.done]}>
        <Text style={styles.doneText}>
          {zone.data?.today_source === 'ubicacion' ? '📍 ¡Llegaste! Suma a tu racha' : '✓ Entrada de hoy registrada'}
        </Text>
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => checkIn.mutate()}
      disabled={checkIn.isPending}
      accessibilityRole="button"
      style={({ pressed }) => [styles.card, styles.cta, pressed && { opacity: 0.85 }]}>
      {checkIn.isPending ? (
        <ActivityIndicator color="#fff" />
      ) : (
        <View style={styles.row}>
          <Text style={styles.emoji}>📍</Text>
          <View style={styles.flex}>
            <Text style={styles.ctaTitle}>Llegué al gym</Text>
            <Text style={styles.ctaText}>Tócalo en el gimnasio y suma a tu racha</Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  card: { borderRadius: radius.lg, padding: space.lg, minHeight: 64, justifyContent: 'center' },
  cta: { backgroundColor: colors.accent },
  emoji: { fontSize: 24 },
  ctaTitle: { fontFamily: fonts.display, fontSize: 20, color: '#fff', textTransform: 'uppercase' },
  ctaText: { fontFamily: fonts.body, fontSize: 13, color: 'rgba(255,255,255,0.85)' },
  done: { backgroundColor: 'rgba(16,185,129,0.10)', borderWidth: 1, borderColor: 'rgba(16,185,129,0.3)', alignItems: 'center' },
  doneText: { fontFamily: fonts.bodySemi, fontSize: 14, color: '#34d399' },
});
