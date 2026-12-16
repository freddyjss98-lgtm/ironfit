// A dónde lleva cada aviso al tocarlo (`screen`, que pone el servidor en
// lib/push/expo.ts de la web).

import type { useRouter } from 'expo-router';

import { openPanel } from '@/features/staff/staff';

/** Avisos para el equipo del gimnasio: abren esa sección del panel web. */
const PANEL: Record<string, string> = {
  members: '/miembros',
  renewals: '/renovaciones',
  retos: '/retos',
  recordatorios: '/recordatorios',
};

export function openNotice(router: ReturnType<typeof useRouter>, screen: string | null | undefined): void {
  if (screen && PANEL[screen]) openPanel(PANEL[screen]);
  else if (screen === 'renew') router.navigate('/renovar');
  else if (screen === 'comunidad') router.navigate('/comunidad');
  // "Revisa la planificación de hoy" (5:00): planificación y pizarra.
  else if (screen === 'clases') router.navigate('/clases');
  else router.navigate('/');
}
