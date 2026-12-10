// Aviso de versión nueva en la tienda, para los cambios que no pueden ir por
// aire (piezas nativas). La versión publicada y la mínima viven en la tabla
// app_release; se cambian desde Supabase al publicar una versión nueva.
//   - instalada < mínima    → pantalla que no se puede cerrar.
//   - instalada < publicada → aviso con "Más tarde" (una vez por versión).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { Linking, Modal, Platform, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Logo } from '@/components/logo';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space } from '@/theme';

type Release = {
  ios_latest: string;
  ios_min: string;
  android_latest: string;
  android_min: string;
  ios_url: string;
  android_url: string;
  message: string | null;
};

/**
 * Versión de la tienda instalada. runtimeVersion usa la política appVersion
 * (app.json), así que es la versión del build ("1.0.0") y no cambia con las
 * actualizaciones por aire. En desarrollo no hay runtime: se usa app.json.
 */
const installed = Updates.runtimeVersion ?? Constants.expoConfig?.version ?? '0.0.0';

/** -1 si a < b, 0 si iguales, 1 si a > b ("1.0.10" > "1.0.9"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

const DISMISS_KEY = 'ironfit:store-update-dismissed';

function useRelease() {
  return useQuery({
    queryKey: ['app-release'],
    // Si la tabla aún no existe o no hay red, no hay aviso (nunca bloquear por error).
    queryFn: async (): Promise<Release | null> => {
      const { data, error } = await supabase.from('app_release').select('*').eq('id', 1).maybeSingle();
      if (error) return null;
      return (data as Release | null) ?? null;
    },
    staleTime: 60 * 60 * 1000,
  });
}

export function StoreVersionPrompt() {
  const release = useRelease();
  const [dismissed, setDismissed] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    AsyncStorage.getItem(DISMISS_KEY)
      .then(setDismissed)
      .catch(() => setDismissed(null));
  }, []);

  const r = release.data;
  if (!r || dismissed === undefined || Platform.OS === 'web') return null;

  const ios = Platform.OS === 'ios';
  const latest = ios ? r.ios_latest : r.android_latest;
  const min = ios ? r.ios_min : r.android_min;
  const url = ios ? r.ios_url : r.android_url;
  const forced = compareVersions(installed, min) < 0;
  const behind = compareVersions(installed, latest) < 0;
  if (!forced && (!behind || dismissed === latest)) return null;

  const store = ios ? 'App Store' : 'Play Store';
  const open = () => Linking.openURL(url).catch(() => {});
  const later = () => {
    setDismissed(latest);
    AsyncStorage.setItem(DISMISS_KEY, latest).catch(() => {});
  };

  return (
    <Modal visible transparent={!forced} animationType="fade" onRequestClose={forced ? () => {} : later}>
      <View style={[styles.backdrop, forced && styles.full]}>
        <View style={styles.card}>
          {forced && <Logo />}
          <Text style={styles.title}>{forced ? 'Actualiza la app para seguir' : 'Hay una versión nueva de Iron Fit'}</Text>
          <Text style={styles.text}>
            {r.message?.trim() ||
              (forced
                ? `Esta versión ya no funciona. Descarga la última desde ${store}: tus datos siguen guardados.`
                : `Ya está disponible la versión ${latest}. Descárgala desde ${store} para tener todo lo nuevo.`)}
          </Text>
          <View style={styles.actions}>
            <Button label={`Abrir ${store}`} onPress={open} />
            {!forced && <Button label="Más tarde" variant="ghost" onPress={later} />}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: space.xl },
  full: { backgroundColor: colors.bg },
  card: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: colors.bg2,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: radius.lg,
    padding: space.xl,
    gap: space.md,
    alignItems: 'center',
  },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, color: colors.fg, textAlign: 'center' },
  text: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.fgDim, textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: space.sm, marginTop: space.sm },
});
