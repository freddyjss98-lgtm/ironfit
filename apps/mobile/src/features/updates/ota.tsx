// Actualizaciones por aire (EAS Update) sin esperar a que el socio cierre la app.
//
// Por defecto expo-updates solo busca al arrancar la app en frío y aplica lo
// nuevo en el arranque siguiente; en iPhone casi nadie cierra las apps, así que
// podía tardar semanas. Aquí, cada vez que la app vuelve a primer plano se busca
// y se baja en segundo plano; cuando está lista sale una franja "Actualizar" que
// reinicia la app en un segundo. Si no la toca, se aplica en el próximo arranque.

import * as Updates from 'expo-updates';
import { useState } from 'react';
import { AppState, Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, radius, space } from '@/theme';

/** No buscar más seguido que esto (cuota de EAS y batería). */
const CHECK_EVERY_MS = 15 * 60 * 1000;

const enabled = Updates.isEnabled && !__DEV__;
let lastCheck = 0;
let checking = false;

async function checkAndFetch() {
  if (!enabled || checking || Date.now() - lastCheck < CHECK_EVERY_MS) return;
  checking = true;
  lastCheck = Date.now();
  try {
    const check = await Updates.checkForUpdateAsync();
    if (check.isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // Sin internet o el servidor no respondió: se reintenta al volver a la app.
  } finally {
    checking = false;
  }
}

let watching = false;

/** Una vez, desde el layout raíz: buscar al volver a primer plano. */
export function startOtaWatch() {
  if (!enabled || watching) return;
  watching = true;
  // Al arrancar ya busca expo-updates solo; el reloj empieza ahí.
  lastCheck = Date.now();
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void checkAndFetch();
  });
}

/** Franja arriba de cada pantalla cuando hay una actualización bajada. */
export function UpdateBanner() {
  const { isUpdatePending } = Updates.useUpdates();
  // Al reiniciar, la app arranca de cero: este estado no necesita volver a false.
  const [reloading, setReloading] = useState(false);

  if (!enabled || !isUpdatePending) return null;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={reloading}
      onPress={() => {
        setReloading(true);
        Updates.reloadAsync().catch(() => setReloading(false));
      }}
      style={({ pressed }) => [styles.box, pressed && { opacity: 0.8 }]}>
      <Text style={styles.text}>{reloading ? 'Actualizando…' : 'Hay una actualización lista'}</Text>
      {!reloading && <Text style={styles.action}>Actualizar</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    backgroundColor: 'rgba(232,75,31,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(232,75,31,0.4)',
    borderRadius: radius.sm + 2,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm + 2,
  },
  text: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.fg },
  action: { fontFamily: fonts.cond, fontSize: 14, letterSpacing: 1, textTransform: 'uppercase', color: colors.accent },
});
