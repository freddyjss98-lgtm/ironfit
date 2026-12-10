// Check-in por ubicación: dónde está el gimnasio y si el socio está ahí.
//
// La base solo dice el punto, el radio y si está abierto (RPC my_checkin_zone);
// la distancia se calcula aquí. La ubicación del socio no sale del teléfono.

import * as Location from 'expo-location';

import { haversine } from '@/features/gps/geo';
import { supabase } from '@/lib/supabase';

export type CheckInZone = {
  /** null: el socio todavía no decide. */
  auto: boolean | null;
  /** Membresía activa. */
  active: boolean;
  /** Horario de clases (desde 30 min antes) y sin feriado. */
  open: boolean;
  /** Cómo se registró la entrada de hoy, si ya hay una. */
  today_source: 'manual' | 'ubicacion' | null;
  lat: number;
  lng: number;
  radius_m: number;
};

export const zoneKey = (memberId: string) => ['checkin-zone', memberId];

export async function fetchZone(): Promise<CheckInZone | null> {
  const { data, error } = await supabase.rpc('my_checkin_zone');
  if (error) throw error;
  return (data as CheckInZone | null) ?? null;
}

/** Con peor precisión que esto no se puede decir si está en el gimnasio. */
const MAX_ACCURACY_M = 100;
/** Margen por el error del GPS (bajo techo se equivoca más). */
const MAX_SLACK_M = 50;
const GPS_TIMEOUT_MS = 15_000;

export function isInside(
  zone: Pick<CheckInZone, 'lat' | 'lng' | 'radius_m'>,
  loc: Pick<Location.LocationObject, 'mocked'> & {
    coords: Pick<Location.LocationObjectCoords, 'latitude' | 'longitude' | 'accuracy'>;
  }
): boolean {
  const accuracy = loc.coords.accuracy ?? Infinity;
  if (loc.mocked || accuracy > MAX_ACCURACY_M) return false;
  const distance = haversine(zone.lat, zone.lng, loc.coords.latitude, loc.coords.longitude);
  return distance <= zone.radius_m + Math.min(accuracy, MAX_SLACK_M);
}

/** Nunca pide el permiso: eso solo pasa cuando el socio prende la opción. */
export async function isAtGym(zone: CheckInZone): Promise<boolean> {
  if (!(await Location.getForegroundPermissionsAsync()).granted) return false;
  if (!(await Location.hasServicesEnabledAsync())) return false;

  const recent = await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: MAX_ACCURACY_M });
  if (recent && isInside(zone, recent)) return true;

  const now = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), GPS_TIMEOUT_MS)),
  ]);
  return !!now && isInside(zone, now);
}

/** Pide la ubicación al prender la opción. */
export async function askLocation(): Promise<void> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) {
    throw new Error('Iron Fit necesita tu ubicación para saber que llegaste. Actívala en los ajustes del teléfono.');
  }
  if (perm.ios?.accuracy === 'reduced' || perm.android?.accuracy === 'coarse') {
    throw new Error('Activa la ubicación precisa de Iron Fit en los ajustes del teléfono.');
  }
}
