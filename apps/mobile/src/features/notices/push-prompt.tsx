// Pide activar los avisos al entrar, explicando para qué sirven, antes de la
// ventana del sistema (que solo se puede mostrar una o dos veces: si ahí dice
// que no, ya solo se activan desde los ajustes). "Ahora no" lo vuelve a ofrecer
// en una semana.
//
// Es una capa sobre las pestañas y no un <Modal>: iOS no muestra dos modales a
// la vez y el aviso de versión nueva (features/updates) sí lo es.

import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { pushStatus, registerForPush } from '@/lib/push';
import { colors, fonts, radius, space } from '@/theme';

const SNOOZE_KEY = 'ironfit:push-prompt-snoozed';
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

async function shouldAsk(): Promise<boolean> {
  if ((await pushStatus()) !== 'ask') return false;
  const snoozed = Number(await AsyncStorage.getItem(SNOOZE_KEY).catch(() => null));
  return !snoozed || Date.now() - snoozed > SNOOZE_MS;
}

function snooze() {
  AsyncStorage.setItem(SNOOZE_KEY, String(Date.now())).catch(() => {});
}

export function PushPrompt() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    shouldAsk().then((ask) => {
      if (alive) setVisible(ask);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Android: "atrás" equivale a "Ahora no".
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setVisible(false);
      snooze();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  function close() {
    setVisible(false);
    snooze();
  }

  async function activate() {
    setBusy(true);
    await registerForPush(true);
    setBusy(false);
    close();
  }

  if (!visible) return null;

  return (
    <View style={styles.backdrop} accessibilityViewIsModal>
      <View style={styles.card}>
        <Ionicons name="notifications" size={36} color={colors.accent} />
        <Text style={styles.title}>Activa los avisos</Text>
        <Text style={styles.text}>
          Te avisamos antes de que venza tu membresía, cuando aprobemos tu pago y cuando haya un reto nuevo.
        </Text>
        <View style={styles.actions}>
          <Button label="Activar avisos" loading={busy} onPress={activate} />
          <Button label="Ahora no" variant="ghost" disabled={busy} onPress={close} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    padding: space.xl,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.bg2,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: radius.lg,
    padding: space.xl,
  },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, color: colors.fg, textAlign: 'center' },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.fgDim, textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: space.sm, marginTop: space.sm },
});
