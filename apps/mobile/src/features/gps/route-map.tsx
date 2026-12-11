// El recorrido sobre un mapa de calles (OpenFreeMap con MapLibre, gratis y sin
// clave). Si el mapa no carga (sin internet, o en Expo Go, que no trae el
// módulo nativo) se ve la línea sin fondo, como antes.

import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, radius } from '@/theme';

import type { LatLng } from './geo';
import { RouteSvg } from './route-svg';

const NativeMap = lazy(() => import('./route-map-native'));

/** Tras un fallo de carga se vuelve a intentar (pudo volver la señal). */
const RETRY_MS = 30_000;

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

type Props = {
  points: LatLng[];
  height: number;
  /** Sigue el último punto (mientras se graba); si no, encuadra todo el recorrido. */
  follow?: boolean;
};

export function RouteMap({ points, height, follow = false }: Props) {
  const [width, setWidth] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!failed) return;
    const id = setTimeout(() => setFailed(false), RETRY_MS);
    return () => clearTimeout(id);
  }, [failed]);

  const line = width > 0 ? <RouteSvg points={points} width={width} height={height} /> : null;

  return (
    <View style={[styles.box, { height }]} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {failed || points.length === 0 ? (
        line
      ) : (
        <Boundary fallback={line}>
          <Suspense fallback={line}>
            <NativeMap points={points} follow={follow} onFail={() => setFailed(true)} />
          </Suspense>
        </Boundary>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignSelf: 'stretch',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
});
