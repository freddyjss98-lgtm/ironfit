import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { Logo } from '@/components/logo';
import { Notice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { Body, Eyebrow, Title } from '@/components/text';
import { useAuth } from '@/lib/auth';

// A dónde llegan /app/entrar y /app/registro (los enlaces que manda el gimnasio
// por WhatsApp). Sin sesión pasa directo a entrar o registrarse. Con otra
// cuenta abierta antes se quedaba en el inicio de esa cuenta sin decir nada:
// ahora pregunta con cuál seguir.
export default function AccessLinkScreen() {
  const { a } = useLocalSearchParams<{ a?: string }>();
  const { status, session, member, signOut } = useAuth();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const register = a === 'registro';
  const target = register ? '/register' : '/login';

  if (status === 'signedOut') return <Redirect href={target} />;

  const email = session?.user.email ?? '';
  const name = member?.full_name?.trim() || email || 'otra cuenta';
  const firstName = member?.full_name?.trim().split(/\s+/)[0] || name;

  async function switchAccount() {
    setLeaving(true);
    setError(null);
    try {
      // Al quedar sin sesión, esta misma pantalla pasa a entrar o registrarse.
      await signOut();
    } catch {
      setError('No se pudo cerrar la sesión. Inténtalo de nuevo.');
      setLeaving(false);
    }
  }

  return (
    <Screen centered>
      <Logo />
      <Eyebrow>Enlace de Iron Fit</Eyebrow>
      <Title>{register ? 'Crear otra cuenta' : 'Entrar con otra cuenta'}</Title>
      <Body>
        En este teléfono estás con la cuenta de {name}
        {email && email !== name ? ` (${email})` : ''}.
      </Body>
      <Body dim>
        {register
          ? 'Este enlace es para crear una cuenta nueva. Para hacerlo, primero se cierra la sesión actual.'
          : 'Este enlace es para entrar con el correo y la contraseña que te mandó el gimnasio. Para hacerlo, primero se cierra la sesión actual.'}
      </Body>

      {error && <Notice message={error} />}

      <Button
        label={register ? 'Cerrar sesión y crear cuenta' : 'Cerrar sesión y entrar'}
        onPress={switchAccount}
        loading={leaving}
      />
      <Button label={`Seguir como ${firstName}`} variant="ghost" onPress={() => router.replace('/')} disabled={leaving} />
    </Screen>
  );
}
