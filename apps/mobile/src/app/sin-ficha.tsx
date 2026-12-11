import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/button';
import { Logo } from '@/components/logo';
import { Notice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { Body, Title } from '@/components/text';
import { openPanel } from '@/features/staff/staff';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

// Cuenta sin ficha de atleta. Quien es del equipo del gimnasio la crea aquí con
// un botón (sin membresía) y entra; al resto se la crea el gimnasio.
export default function NoMemberScreen() {
  const { session, signOut, retry } = useAuth();
  const userId = session!.user.id;
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const staff = useQuery({
    queryKey: ['is-staff', userId],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle();
      if (error) throw error;
      return !!data;
    },
  });

  async function createRecord() {
    setCreating(true);
    setError(null);
    const { error } = await supabase.rpc('create_my_staff_member');
    setCreating(false);
    if (error) setError(error.message);
    else retry();
  }

  return (
    <Screen centered>
      <Logo />
      <Title center>{staff.data ? 'Entra como atleta' : 'Esta app es para socios'}</Title>
      <Body dim center>
        {staff.data
          ? 'Eres del equipo: crea tu ficha de atleta para usar la app completa, sin membresía.'
          : 'Tu cuenta no tiene ficha de atleta. Acércate a recepción para que la activen.'}
      </Body>
      {error && <Notice message={error} />}
      {staff.data && (
        <>
          <Button label="Crear mi ficha" loading={creating} onPress={createRecord} />
          <Button label="Abrir el panel web" variant="secondary" onPress={() => openPanel()} />
        </>
      )}
      <Button label="Cerrar sesión" variant="ghost" onPress={() => signOut()} />
    </Screen>
  );
}
