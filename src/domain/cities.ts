export type SupportedCity =
  | "Bengaluru"
  | "Chennai"
  | "Delhi"
  | "Hyderabad"
  | "Mumbai"
  | "Pune";

export interface CityInfo {
  name: SupportedCity;
  lat: number;
  lng: number;
  defaultAddress: string;
}

/**
 * Centroids computed from the verified Step 0 coordinate ranges in
 * data/twiggy_genie_v1/restaurants.json (20 restaurants per city).
 */
export const CITIES: Record<SupportedCity, CityInfo> = {
  Bengaluru: {
    name: "Bengaluru",
    lat: 12.9715,
    lng: 77.5877,
    defaultAddress: "MG Road, Indiranagar, Bengaluru 560038",
  },
  Chennai: {
    name: "Chennai",
    lat: 13.0813,
    lng: 80.2822,
    defaultAddress: "T. Nagar, Chennai 600017",
  },
  Delhi: {
    name: "Delhi",
    lat: 28.6182,
    lng: 77.2077,
    defaultAddress: "Connaught Place, New Delhi 110001",
  },
  Hyderabad: {
    name: "Hyderabad",
    lat: 17.3915,
    lng: 78.487,
    defaultAddress: "Banjara Hills, Hyderabad 500034",
  },
  Mumbai: {
    name: "Mumbai",
    lat: 19.0707,
    lng: 72.8796,
    defaultAddress: "Bandra West, Mumbai 400050",
  },
  Pune: {
    name: "Pune",
    lat: 18.5212,
    lng: 73.8662,
    defaultAddress: "Koregaon Park, Pune 411001",
  },
};

export const SUPPORTED_CITIES: readonly SupportedCity[] = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
];

const CITY_ALIASES: Record<string, SupportedCity> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  chennai: "Chennai",
  madras: "Chennai",
  maa: "Chennai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  ncr: "Delhi",
  del: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  bom: "Mumbai",
  pune: "Pune",
  poona: "Pune",
  pnq: "Pune",
};

export function normalizeCity(raw?: string | null): SupportedCity | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return CITY_ALIASES[key] ?? null;
}

export function getCityInfo(city: string): CityInfo {
  const normalized = normalizeCity(city);
  return CITIES[normalized ?? "Bengaluru"];
}
