import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';

import { Button } from '@/components/button';
import { Logo } from '@/components/logo';
import { Notice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { Body, Title } from '@/components/text';
import { TextField } from '@/components/text-field';
import { GYM_WHATSAPP } from '@/lib/config';
import { supabase } from '@/lib/supabase';

// "¿Olvidaste tu contraseña?": Supabase manda un correo con el enlace
// /app/clave?t=… (plantilla Recovery). Si el correo no llega, el gimnasio puede
// mandar el mismo enlace por WhatsApp desde la ficha del socio.
export default function ForgotPasswordScreen() {
  const params = useLocalSearchParams<{ email?: string }>();
  const router = useRouter();
  const [email, setEmail] = useState(params.email ?? '');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    const clean = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(clean)) {
      setError('Escribe el correo con el que entras a la app.');
      return;
    }
    setLoading(true);
    setError(null);
    const { error: sendError } = await supabase.auth.resetPasswordForEmail(clean);
    setLoading(false);
    if (sendError) {
      setError(
        /rate limit|seconds/i.test(sendError.message)
          ? 'Ya pediste un enlace hace poco. Espera unos minutos o pídeselo al gimnasio por WhatsApp.'
          : /network|fetch/i.test(sendError.message)
            ? 'No hay conexión. Revisa tu internet e inténtalo de nuevo.'
            : 'No pudimos mandarte el correo. Pídele el enlace al gimnasio por WhatsApp.'
      );
      return;
    }
    setSent(true);
  }

  function askGym() {
    const clean = email.trim();
    const msg =
      'Hola, no puedo entrar a la app de Iron Fit. ¿Me mandan un enlace para crear una contraseña nueva?' +
      (clean ? ` Mi correo es ${clean}` : '');
    void Linking.openURL(`https://wa.me/${GYM_WHATSAPP}?text=${encodeURIComponent(msg)}`);
  }

  function back() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  if (sent) {
    return (
      <Screen centered>
        <Logo />
        <Title>Revisa tu correo</Title>
        <Body dim>
          {`Si ${email.trim()} tiene cuenta en Iron Fit, te llegó un enlace para crear tu contraseña nueva. Tócalo desde este teléfono. Si no lo ves, busca en Spam o Promociones.`}
        </Body>
        <Button label="Volver a entrar" onPress={back} />
        <Button label="No me llega: pedirlo por WhatsApp" variant="ghost" onPress={askGym} />
      </Screen>
    );
  }

  return (
    <Screen centered>
      <Logo />
      <Title>¿Olvidaste tu contraseña?</Title>
      <Body dim>Escribe tu correo y te mandamos un enlace para crear una nueva.</Body>

      {error && <Notice message={error} />}

      <TextField
        label="Correo electrónico"
        value={email}
        onChangeText={setEmail}
        placeholder="tu@correo.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={submit}
      />

      <Button label="Mandar enlace" onPress={submit} loading={loading} />
      <Button label="Pedírselo al gimnasio por WhatsApp" variant="secondary" onPress={askGym} />
      <Button label="Volver" variant="ghost" onPress={back} />
    </Screen>
  );
}
