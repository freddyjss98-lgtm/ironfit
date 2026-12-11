// Lo que pasa con un aviso cuando llega o se toca. Se monta una vez dentro de
// las pestañas (sesión iniciada).

import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { ARRIVAL_SCREEN } from '@/features/checkin/arrival';
import { refreshPushToken, registerForPush } from '@/lib/push';

import { openNotice } from './open-notice';
import { noticesKey } from './use-notices';

/** Último aviso ya abierto: el hook devuelve el mismo al volver a montarse. */
let opened: string | null = null;

export function NoticeListener({ userId }: { userId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  // Si ya aceptó los avisos, se registra el teléfono en silencio al abrir la
  // app, y al volver de los ajustes si ahí los activó.
  useEffect(() => {
    void registerForPush(false);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshPushToken();
    });
    return () => sub.remove();
  }, [userId]);

  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener(() => {
      queryClient.invalidateQueries({ queryKey: noticesKey(userId) });
    });
    return () => sub.remove();
  }, [queryClient, userId]);

  const tapped = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!tapped) return;
    const { identifier, content } = tapped.notification.request;
    // El aviso de llegada lo atiende el check-in (features/checkin); los que no
    // traen pantalla son los de la propia app (grabación, descanso).
    const screen = content.data?.screen;
    if (typeof screen !== 'string' || screen === ARRIVAL_SCREEN || opened === identifier) return;
    opened = identifier;
    openNotice(router, screen);
  }, [tapped, router]);

  return null;
}
