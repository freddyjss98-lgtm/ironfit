// Notificaciones push (Expo). El token se registra en el backend
// (POST /api/app/push-token), que lo guarda en push_tokens; el servidor avisa
// de renovaciones aprobadas/rechazadas y de membresías por vencer.
//
// Necesita un build de desarrollo o de tienda vinculado a un proyecto EAS
// (extra.eas.projectId). En Expo Go o sin projectId no hace nada: el resto de
// la app funciona igual.

import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from './api';

let currentToken: string | null = null;

/**
 * Permiso de avisos: 'ask' se puede pedir, 'blocked' ya dijo que no (solo se
 * cambia en los ajustes del teléfono), 'unavailable' no es un teléfono real.
 */
export type PushStatus = 'granted' | 'ask' | 'blocked' | 'unavailable';

export async function pushStatus(): Promise<PushStatus> {
  try {
    if (!Device.isDevice || !projectId()) return 'unavailable';
    const p = await Notifications.getPermissionsAsync();
    if (p.status === 'granted') return 'granted';
    return p.canAskAgain ? 'ask' : 'blocked';
  } catch {
    return 'unavailable';
  }
}

/** Al volver a la app: registra el teléfono si ya hay permiso y faltaba hacerlo. */
export async function refreshPushToken(): Promise<void> {
  if (!currentToken) await registerForPush(false);
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    // Aviso de llegada al gimnasio con la app abierta: la entrada se registra
    // sola (features/checkin), no hace falta mostrarlo.
    const show = notification.request.content.data?.screen !== 'llegue';
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

export type PushResult = 'enabled' | 'denied' | 'unavailable';

function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/**
 * Registra el teléfono para recibir avisos.
 * @param ask true para pedir el permiso si aún no se dio;
 *            false solo registra si el permiso ya está concedido (al abrir la app).
 */
export async function registerForPush(ask: boolean): Promise<PushResult> {
  try {
    if (!Device.isDevice || !projectId()) return 'unavailable';

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Avisos del gimnasio',
        importance: Notifications.AndroidImportance.DEFAULT,
        lightColor: '#e84b1f',
      });
    }

    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return 'denied';

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
    await api('/api/app/push-token', {
      method: 'POST',
      body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
    });
    currentToken = token;
    return 'enabled';
  } catch (err) {
    console.warn('[push] no se pudo registrar', err);
    return 'unavailable';
  }
}

export async function pushPermissionGranted(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).status === 'granted';
  } catch {
    return false;
  }
}

/** Al cerrar sesión: este teléfono deja de recibir avisos de esa cuenta. */
export async function unregisterPush(): Promise<void> {
  if (!currentToken) return;
  try {
    await api('/api/app/push-token', { method: 'DELETE', body: { token: currentToken } });
  } catch {
    // Si falla, el servidor lo limpia cuando Expo responda DeviceNotRegistered.
  }
  currentToken = null;
}
