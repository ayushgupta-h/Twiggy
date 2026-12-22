export const EARTH_RADIUS_KM = 6371;
export const URBAN_SPEED_KMH = 22;
export const DISPATCH_BUFFER_MINS = 5;

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface EtaBreakdown {
  distance_km: number;
  prep_minutes: number;
  travel_minutes: number;
  dispatch_buffer_mins: number;
  eta_mins: number;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Deterministic delivery ETA formula:
 *   travel_minutes = ceil((haversine_km / 22 km/h) * 60)
 *   eta_mins = prep_minutes + travel_minutes + 5 min dispatch buffer
 */
export function calculateDeliveryEtaMins(
  prepMinutes: number,
  userLoc: GeoPoint,
  restaurantLoc: GeoPoint,
): EtaBreakdown {
  const rawKm = haversineKm(userLoc.lat, userLoc.lng, restaurantLoc.lat, restaurantLoc.lng);
  const distance_km = Math.round(rawKm * 100) / 100;
  const safePrep = Math.max(0, Math.round(prepMinutes));
  const travel_minutes = rawKm <= 0 ? 0 : Math.ceil((rawKm / URBAN_SPEED_KMH) * 60);
  const eta_mins = safePrep + travel_minutes + DISPATCH_BUFFER_MINS;

  return {
    distance_km,
    prep_minutes: safePrep,
    travel_minutes,
    dispatch_buffer_mins: DISPATCH_BUFFER_MINS,
    eta_mins,
  };
}
