// Lo que ve en la app quien es del equipo del gimnasio (admin o coach): usa
// todo sin membresía y tiene a mano el panel, que vive en la web.

import { Linking, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Card, SectionLabel } from '@/components/card';
import { WEB_URL } from '@/lib/config';
import { colors, fonts, space } from '@/theme';

export function staffLabel(role: string): string {
  return role === 'coach' ? 'Coach' : 'Administrador';
}

/** Abre el panel en el navegador del teléfono, donde la sesión queda guardada. */
export function openPanel(path = ''): void {
  Linking.openURL(`${WEB_URL}/admin${path}`).catch(() => {});
}

/** En el inicio, en lugar de la tarjeta de membresía. */
export function StaffCard({ role }: { role: string }) {
  return (
    <Card style={styles.card}>
      <View>
        <SectionLabel>Equipo Iron Fit</SectionLabel>
        <Text style={styles.title}>{staffLabel(role)}</Text>
        <Text style={styles.text}>Tienes acceso a todo, sin membresía.</Text>
      </View>
      <Button label="Abrir el panel" variant="secondary" onPress={() => openPanel()} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.lg },
  title: { fontFamily: fonts.bodySemi, fontSize: 18, color: colors.fg, marginTop: 2 },
  text: { fontFamily: fonts.body, fontSize: 14, color: colors.fgDim, marginTop: space.xs },
});
