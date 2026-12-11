import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';

import { AutoCheckIn } from '@/features/checkin/auto-check-in';
import { NoticeListener } from '@/features/notices/notice-listener';
import { PushPrompt } from '@/features/notices/push-prompt';
import { WatchLink } from '@/features/watch/watch-link';
import { useAuth } from '@/lib/auth';
import { WarmCache } from '@/lib/offline/warm-cache';
import { colors, fonts } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

function TabIcon({ name, color, size }: { name: IconName; color: ColorValue; size: number }) {
  return <Ionicons name={name} color={color} size={size} />;
}

// Como la barra del portal web (PortalShell), con Deportes y Comunidad en vez
// de Perfil: el perfil se abre desde el avatar del inicio.
export default function TabsLayout() {
  const { member, session } = useAuth();

  return (
    <>
      {/* Deja guardados los datos de todas las pantallas para usarlas sin internet. */}
      <WarmCache />
      {/* Conecta el Apple Watch con esta cuenta (solo iOS). */}
      <WatchLink />
      {/* Registra la entrada sola al abrir la app en el gimnasio. */}
      {member && <AutoCheckIn memberId={member.id} />}
      {/* Avisos: registra el teléfono y abre la pantalla del que se toque. */}
      {session && <NoticeListener userId={session.user.id} />}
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
      <PushPrompt />
    </>
  );
}
