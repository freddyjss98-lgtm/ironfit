// El estado de los avisos en el perfil: si falta activarlos, cómo hacerlo.

import { useEffect, useState } from 'react';
import { Alert, AppState, Linking } from 'react-native';

import { Button } from '@/components/button';
import { pushStatus, registerForPush } from '@/lib/push';

type State = 'unknown' | 'on' | 'ask' | 'blocked' | 'failed' | 'none';

async function check(): Promise<State> {
  const status = await pushStatus();
  if (status === 'granted') return (await registerForPush(false)) === 'enabled' ? 'on' : 'failed';
  return status === 'unavailable' ? 'none' : status;
}

export function PushSetting() {
  const [state, setState] = useState<State>('unknown');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const run = () => void check().then(setState);
    run();
    // Al volver de los ajustes del teléfono.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run();
    });
    return () => sub.remove();
  }, []);

  async function activate() {
    setBusy(true);
    const result = await registerForPush(true);
    setBusy(false);
    if (result === 'enabled') setState('on');
    else if (result === 'denied') setState(await check());
    else Alert.alert('No se pudo activar', 'Revisa tu internet e inténtalo de nuevo en un momento.');
  }

  if (state === 'ask' || state === 'failed')
    return <Button label="Activar avisos" variant="secondary" loading={busy} onPress={activate} />;
  if (state === 'blocked')
    return (
      <Button label="Activar avisos en los ajustes" variant="secondary" onPress={() => void Linking.openSettings()} />
    );
  return null;
}
