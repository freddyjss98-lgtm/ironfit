// ¿Puede usar las herramientas? Las usa quien tiene membresía activa hoy o es
// del equipo del gimnasio (admin o coach). La base también lo exige por RLS;
// esto es solo para mostrar la pantalla correcta en vez de un error.

import { todayInEcuador } from '@ironfit/shared/date';
import { useQuery } from '@tanstack/react-query';

import { supabase } from '@/lib/supabase';

export type AppAccess = {
  access: boolean;
  /** Rol en el gimnasio ('admin', 'coach'…); null si es socio. */
  role: string | null;
};

async function fetchAccess(memberId: string): Promise<AppAccess> {
  const { data, error } = await supabase.rpc('my_app_access');
  if (!error) {
    const a = data as Partial<AppAccess> | null;
    return { access: a?.access === true, role: a?.role ?? null };
  }
  // PGRST202: la base todavía no tiene la función. Solo membresía.
  if (error.code !== 'PGRST202') throw error;

  const old = await supabase
    .from('memberships')
    .select('id')
    .eq('member_id', memberId)
    .eq('status', 'active')
    .gte('end_date', todayInEcuador())
    .limit(1)
    .maybeSingle();
  if (old.error) throw old.error;
  return { access: !!old.data, role: null };
}

function accessQuery(memberId: string) {
  return { queryKey: ['app-access', memberId], queryFn: () => fetchAccess(memberId) };
}

export function useActiveMembership(memberId: string) {
  return useQuery({ ...accessQuery(memberId), select: (a) => a.access });
}

/** Rol en el gimnasio, o null si es socio (o aún no se sabe). */
export function useStaffRole(memberId: string): string | null {
  return useQuery({ ...accessQuery(memberId), select: (a) => a.role }).data ?? null;
}
