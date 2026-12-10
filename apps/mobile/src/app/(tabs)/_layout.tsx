import Ionicons from '@expo/vector-icons/Ionicons';
import * as Notifications from 'expo-notifications';
import { Tabs, useRouter } from 'expo-router';
import { useEffect, type ComponentProps } from 'react';
import type { ColorValue } from 'react-native';

import { AutoCheckIn } from '@/features/checkin/auto-check-in';
import { WatchLink } from '@/features/watch/watch-link';
import { useAuth } from '@/lib/auth';
import { WarmCache } from '@/lib/offline/warm-cache';
import { registerForPush } from '@/lib/push';
import { colors, fonts } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

function TabIcon({ name, color, size }: { name: IconName; color: ColorValue; size: number }) {
  return <Ionicons name={name} color={color} size={size} />;
}

// Como la barra del portal web (PortalShell), con Deportes y Comunidad en vez
// de Perfil: el perfil se abre desde el avatar del inicio.
export default function TabsLayout() {
  const { member } = useAuth();

  // Si el socio ya aceptó las notificaciones, se re-registra el token en
  // silencio (puede haber cambiado). El permiso se pide desde el perfil.
  useEffect(() => {
    registerForPush(false);
  }, []);

  // Tocar el aviso de un reto nuevo abre la Comunidad.
  const router = useRouter();
  const lastPush = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (lastPush?.notification.request.content.data?.screen === 'comunidad') router.navigate('/comunidad');
  }, [lastPush, router]);

  return (
    <>
      {/* Deja guardados los datos de todas las pantallas para usarlas sin internet. */}
      <WarmCache />
      {/* Conecta el Apple Watch con esta cuenta (solo iOS). */}
      <WatchLink />
      {/* Registra la entrada sola al abrir la app en el gimnasio. */}
      {member && <AutoCheckIn memberId={member.id} />}
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bg },
          tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.line },
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.fgMute,
          tabBarLabelStyle: { fontFamily: fonts.condSemi, fontSize: 12, letterSpacing: 0.5 },
        }}>
        <Tabs.Screen
          name="index"
          options={{ title: 'Membresía', tabBarIcon: (p) => <TabIcon name="card-outline" {...p} /> }}
        />
        <Tabs.Screen
          name="progreso"
          options={{ title: 'Progreso', tabBarIcon: (p) => <TabIcon name="stats-chart-outline" {...p} /> }}
        />
        <Tabs.Screen
          name="clases"
          options={{ title: 'Entrenar', tabBarIcon: (p) => <TabIcon name="barbell-outline" {...p} /> }}
        />
        <Tabs.Screen
          name="deportes"
          options={{ title: 'Deportes', tabBarIcon: (p) => <TabIcon name="walk-outline" {...p} /> }}
        />
        <Tabs.Screen
          name="comunidad"
          options={{ title: 'Comunidad', tabBarIcon: (p) => <TabIcon name="people-outline" {...p} /> }}
        />
      </Tabs>
    </>
  );
}
