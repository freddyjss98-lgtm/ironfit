import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';

import { Button } from '@/components/button';
import { Logo } from '@/components/logo';
import { Notice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { Body, Eyebrow, Title } from '@/components/text';
import { TextField } from '@/components/text-field';
import { authErrorMessage, useAuth } from '@/lib/auth';
import { DeadLinkError, passwordReset, type ResetUser } from '@/lib/password-link';
import { supabase } from '@/lib/supabase';

// /app/clave?t=… (enlace del panel o del correo "¿Olvidaste tu contraseña?").
// Funciona con cualquier cuenta abierta o sin ninguna: la contraseña se cambia
// sin tocar la sesión del teléfono, y al final se pregunta con qué cuenta seguir.
export default function NewPasswordScreen() {
  const { t } = useLocalSearchParams<{ t?: string }>();
  const { session, member, signOut } = useAuth();
  const router = useRouter();
  const reset = useMemo(() => (t ? passwordReset(t) : null), [t]);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dead, setDead] = useState(!t);
  const [done, setDone] = useState<ResetUser | null>(null);

  async function submit() {
    if (!reset) return;
    if (password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (password !== confirm) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setDone(await reset.setPassword(password));
    } catch (err) {
      if (err instanceof DeadLinkError) setDead(true);
      else setError(authErrorMessage(err instanceof Error ? err.message : 'No se pudo guardar la contraseña.'));
    }
    setLoading(false);
  }

  function goLogin(email: string) {
    router.replace({ pathname: '/login', params: email ? { email } : {} });
  }

  async function finish(user: ResetUser) {
    setLoading(true);
    if (session?.user.id === user.id) {
      // Es la misma cuenta abierta: se recarga para que deje de pedir la
      // contraseña temporal (must_change_password ya está en false).
      await supabase.auth.refreshSession();
      router.replace('/');
      return;
    }
    if (session) {
      try {
        await signOut();
      } catch {
        setError('No se pudo cerrar la sesión. Inténtalo de nuevo.');
        setLoading(false);
        return;
      }
    }
    goLogin(user.email);
  }

  if (dead) {
    return (
      <Screen centered>
        <Logo />
        <Title>Este enlace ya no sirve</Title>
        <Body dim>
          Los enlaces para crear una contraseña sirven una sola vez y vencen pronto. Pide uno nuevo y úsalo apenas te
          llegue.
        </Body>
        <Button label="Pedir un enlace nuevo" onPress={() => router.replace('/olvide')} />
        <Button label="Volver" variant="ghost" onPress={() => router.replace('/')} />
      </Screen>
    );
  }

  if (done) {
    const same = session?.user.id === done.id;
    const other = session && !same ? member?.full_name?.trim() || session.user.email || 'otra cuenta' : null;
    return (
      <Screen centered>
        <Logo />
        <Eyebrow>Listo</Eyebrow>
        <Title>Tu contraseña quedó guardada</Title>
        <Body dim>
          {same
            ? 'Ya puedes seguir usando la app.'
            : `Entra con ${done.email || 'tu correo'} y tu contraseña nueva.`}
        </Body>
        {other && <Body dim>{`En este teléfono estás con la cuenta de ${other}: se cierra para entrar con la tuya.`}</Body>}
        {error && <Notice message={error} />}
        <Button
          label={same ? 'Continuar' : other ? 'Cerrar sesión y entrar' : 'Entrar'}
          onPress={() => finish(done)}
          loading={loading}
        />
        {other && <Button label="Ahora no" variant="ghost" onPress={() => router.replace('/')} disabled={loading} />}
      </Screen>
    );
  }

  return (
    <Screen centered>
      <Logo />
      <Eyebrow>Recuperar acceso</Eyebrow>
      <Title>Crea tu contraseña nueva</Title>
      <Body dim>Escríbela dos veces. Con ella entras a la app y a la web.</Body>

      {error && <Notice message={error} />}

      <TextField
        label="Nueva contraseña"
        value={password}
        onChangeText={setPassword}
        placeholder="Mínimo 6 caracteres"
        password
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <TextField
        label="Repite la contraseña"
        value={confirm}
        onChangeText={setConfirm}
        password
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={submit}
      />

      <Button label="Guardar contraseña" onPress={submit} loading={loading} />
    </Screen>
  );
}
