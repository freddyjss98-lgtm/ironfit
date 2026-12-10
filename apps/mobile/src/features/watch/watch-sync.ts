// Lógica (sin React) de la conexión con el Apple Watch; la usa WatchLink al
// abrir la app y auth.tsx al cerrar sesión. Ver watch-link.tsx.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { api } from '@/lib/api';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/config';

import { IronfitWatch } from '../../../modules/ironfit-watch';

const SENT_KEY = 'watch-link.sent';
/** El enlace vence en 1 hora; mientras el reloj no conteste, no se pide otro antes de esto. */
const RESEND_AFTER_MS = 10 * 60 * 1000;

type Sent = { userId: string; at: number };

export async function syncWatch(userId: string): Promise<void> {
  if (!IronfitWatch) return;
  const state = await IronfitWatch.getState();
  if (!state.supported || !state.activated || !state.paired || !state.installed) return;

  const watch = state.watchContext ?? {};
  if (watch.linkedUserId === userId && !watch.needsLink) return;

  const raw = await AsyncStorage.getItem(SENT_KEY);
  const sent = raw ? (JSON.parse(raw) as Sent) : null;
  // Ya se mandó uno hace poco y el reloj no ha pedido otro después: esperar.
  const askedAfter = !!watch.needsLink && (watch.t ?? 0) * 1000 > (sent?.at ?? 0);
  if (sent && sent.userId === userId && Date.now() - sent.at < RESEND_AFTER_MS && !askedAfter) return;

  const { tokenHash } = await api<{ tokenHash: string }>('/api/app/watch-link', { method: 'POST' });
  await IronfitWatch.updateContext({
    kind: 'link',
    userId,
    tokenHash,
    url: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY,
    t: Date.now(),
  });
  await AsyncStorage.setItem(SENT_KEY, JSON.stringify({ userId, at: Date.now() } satisfies Sent));
}

/** Al cerrar sesión: el reloj también la cierra. */
export async function unlinkWatch(): Promise<void> {
  if (Platform.OS !== 'ios' || !IronfitWatch) return;
  await AsyncStorage.removeItem(SENT_KEY);
  try {
    const state = await IronfitWatch.getState();
    if (state.activated && state.installed) await IronfitWatch.updateContext({ kind: 'logout', t: Date.now() });
  } catch {
    // Sin reloj o sin conexión con él: su sesión ya queda revocada en el servidor.
  }
}
