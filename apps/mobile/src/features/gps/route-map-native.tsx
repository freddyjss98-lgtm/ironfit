// El mapa nativo. Se carga aparte (lazy) desde route-map.tsx.

import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, space } from '@/theme';

import type { LatLng } from './geo';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const FOLLOW_ZOOM = 16;

function boundsOf(points: LatLng[]): [number, number, number, number] {
  let w = 180, s = 90, e = -180, n = -90;
  for (const [lat, lng] of points) {
    w = Math.min(w, lng);
    e = Math.max(e, lng);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  // Un recorrido muy corto no debe acercarse hasta el suelo (~100 m mínimo).
  const padLat = Math.max(0, 0.001 - (n - s)) / 2;
  const padLng = Math.max(0, 0.001 - (e - w)) / 2;
  return [w - padLng, s - padLat, e + padLng, n + padLat];
}

const endPoint = (p: LatLng, kind: 'start' | 'end') => ({
  type: 'Feature' as const,
  properties: { kind },
  geometry: { type: 'Point' as const, coordinates: [p[1], p[0]] },
});

type Props = { points: LatLng[]; follow: boolean; onFail: () => void };

export default function NativeMap({ points, follow, onFail }: Props) {
  // Mientras graba: se deja de seguir si el socio mueve el mapa.
  const [following, setFollowing] = useState(true);
  const first = points[0];
  const last = points[points.length - 1];

  const line = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features:
        points.length < 2
          ? []
          : [
              {
                type: 'Feature' as const,
                properties: {},
                geometry: { type: 'LineString' as const, coordinates: points.map(([lat, lng]) => [lng, lat]) },
              },
            ],
    }),
    [points]
  );
  const ends = useMemo(
    () => ({ type: 'FeatureCollection' as const, features: [endPoint(first, 'start'), endPoint(last, 'end')] }),
    [first, last]
  );
  // Solo el encuadre inicial: después el socio mueve el mapa como quiera.
  const [initial] = useState(() =>
    follow
      ? { center: [last[1], last[0]] as [number, number], zoom: FOLLOW_ZOOM }
      : { bounds: boundsOf(points), padding: { top: 32, right: 32, bottom: 32, left: 32 } }
  );
  const stop =
    follow && following
      ? { center: [last[1], last[0]] as [number, number], zoom: FOLLOW_ZOOM, duration: 800, easing: 'ease' as const }
      : {};

  return (
    <>
      <Map
        style={styles.map}
        mapStyle={STYLE_URL}
        logo={false}
        compass={false}
        touchRotate={false}
        touchPitch={false}
        onDidFailLoadingMap={onFail}
        onRegionWillChange={(e) => {
          if (follow && e.nativeEvent.userInteraction) setFollowing(false);
        }}>
        <Camera initialViewState={initial} maxZoom={18} {...stop} />
        <GeoJSONSource id="ruta" data={line}>
          <Layer
            id="ruta-linea"
            type="line"
            paint={{ 'line-color': colors.accent, 'line-width': 5 }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </GeoJSONSource>
        <GeoJSONSource id="extremos" data={ends}>
          <Layer
            id="extremos-punto"
            type="circle"
            paint={{
              'circle-radius': 7,
              'circle-color': ['match', ['get', 'kind'], 'start', '#ffffff', colors.accent],
              'circle-stroke-width': 2,
              'circle-stroke-color': ['match', ['get', 'kind'], 'start', colors.accent, '#ffffff'],
            }}
          />
        </GeoJSONSource>
      </Map>
      {follow && !following && (
        <Pressable
          accessibilityRole="button"
          onPress={() => setFollowing(true)}
          style={({ pressed }) => [styles.center, pressed && { opacity: 0.7 }]}>
          <Text style={styles.centerText}>Centrar</Text>
        </Pressable>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1 },
  center: {
    position: 'absolute',
    right: space.sm,
    top: space.sm,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: 20,
    backgroundColor: 'rgba(10,10,10,0.85)',
    borderWidth: 1,
    borderColor: colors.accent,
  },
  centerText: { fontFamily: fonts.cond, fontSize: 15, letterSpacing: 1, color: colors.accent },
});
