import type { GeoCoords } from '../types/genealogy';
import { loadGeocodeCache, saveGeocodeEntry } from './storage';

export function normalizePlaceKey(place: string): string {
  return place
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Curated offline coordinates for common Río de la Plata, South American,
 * and European heritage cities so the map loads instantaneously with zero API calls.
 */
export const PRESET_PLACES: Record<string, GeoCoords> = {
  // Uruguay
  'montevideo': { lat: -34.9011, lng: -56.1645, precision: 'city', source: 'preset' },
  'montevideo, uruguay': { lat: -34.9011, lng: -56.1645, precision: 'city', source: 'preset' },
  'puerto de montevideo': { lat: -34.9025, lng: -56.2122, precision: 'exact', source: 'preset' },
  'puerto de montevideo, uruguay': { lat: -34.9025, lng: -56.2122, precision: 'exact', source: 'preset' },
  'ciudad vieja, montevideo': { lat: -34.9065, lng: -56.2055, precision: 'exact', source: 'preset' },
  'pocitos, montevideo': { lat: -34.9082, lng: -56.1502, precision: 'exact', source: 'preset' },
  'punta carretas, montevideo': { lat: -34.9225, lng: -56.1592, precision: 'exact', source: 'preset' },
  'parque rodo, montevideo': { lat: -34.9138, lng: -56.1665, precision: 'exact', source: 'preset' },
  'barrio cordon, montevideo': { lat: -34.9044, lng: -56.1782, precision: 'exact', source: 'preset' },
  'canelones, uruguay': { lat: -34.5228, lng: -56.2778, precision: 'city', source: 'preset' },
  'san jose de mayo, uruguay': { lat: -34.3375, lng: -56.7136, precision: 'city', source: 'preset' },
  'san jose, uruguay': { lat: -34.3375, lng: -56.7136, precision: 'city', source: 'preset' },
  'colonia del sacramento, uruguay': { lat: -34.4626, lng: -57.84, precision: 'city', source: 'preset' },
  'colonia, uruguay': { lat: -34.4626, lng: -57.84, precision: 'city', source: 'preset' },
  'rosario, colonia, uruguay': { lat: -34.3167, lng: -57.35, precision: 'city', source: 'preset' },
  'carmelo, colonia, uruguay': { lat: -34.0002, lng: -58.284, precision: 'city', source: 'preset' },
  'carmelo, uruguay': { lat: -34.0002, lng: -58.284, precision: 'city', source: 'preset' },
  'maldonado, uruguay': { lat: -34.9, lng: -54.95, precision: 'city', source: 'preset' },
  'punta del este, uruguay': { lat: -34.9667, lng: -54.95, precision: 'city', source: 'preset' },
  'salto, uruguay': { lat: -31.3833, lng: -57.9667, precision: 'city', source: 'preset' },
  'paysandu, uruguay': { lat: -32.3214, lng: -58.0756, precision: 'city', source: 'preset' },
  'mercedes, uruguay': { lat: -33.2524, lng: -58.0305, precision: 'city', source: 'preset' },
  'florida, uruguay': { lat: -34.0956, lng: -56.2142, precision: 'city', source: 'preset' },
  'minas, uruguay': { lat: -34.3759, lng: -55.2377, precision: 'city', source: 'preset' },
  'rocha, uruguay': { lat: -34.4833, lng: -54.3333, precision: 'city', source: 'preset' },
  'melo, uruguay': { lat: -32.3667, lng: -54.1667, precision: 'city', source: 'preset' },
  'tacuarembo, uruguay': { lat: -31.7169, lng: -55.9811, precision: 'city', source: 'preset' },
  'rivera, uruguay': { lat: -30.9053, lng: -55.5508, precision: 'city', source: 'preset' },
  'durazno, uruguay': { lat: -33.3806, lng: -56.5236, precision: 'city', source: 'preset' },
  'trinidad, uruguay': { lat: -33.5165, lng: -56.8996, precision: 'city', source: 'preset' },
  'artigas, uruguay': { lat: -30.4, lng: -56.4667, precision: 'city', source: 'preset' },
  'treinta y tres, uruguay': { lat: -33.2333, lng: -54.3833, precision: 'city', source: 'preset' },
  'fray bentos, uruguay': { lat: -33.1165, lng: -58.3107, precision: 'city', source: 'preset' },
  'uruguay': { lat: -32.5228, lng: -55.7658, precision: 'country', source: 'preset' },

  // Argentina & neighbors
  'buenos aires, argentina': { lat: -34.6037, lng: -58.3816, precision: 'city', source: 'preset' },
  'buenos aires': { lat: -34.6037, lng: -58.3816, precision: 'city', source: 'preset' },
  'la plata, argentina': { lat: -34.9205, lng: -57.9536, precision: 'city', source: 'preset' },
  'rosario, argentina': { lat: -32.9442, lng: -60.6505, precision: 'city', source: 'preset' },
  'cordoba, argentina': { lat: -31.4201, lng: -64.1888, precision: 'city', source: 'preset' },
  'mendoza, argentina': { lat: -32.8895, lng: -68.8458, precision: 'city', source: 'preset' },
  'mar del plata, argentina': { lat: -38.0055, lng: -57.5426, precision: 'city', source: 'preset' },
  'argentina': { lat: -38.4161, lng: -63.6167, precision: 'country', source: 'preset' },
  'porto alegre, brasil': { lat: -30.0346, lng: -51.2177, precision: 'city', source: 'preset' },
  'sao paulo, brasil': { lat: -23.5505, lng: -46.6333, precision: 'city', source: 'preset' },
  'rio de janeiro, brasil': { lat: -22.9068, lng: -43.1729, precision: 'city', source: 'preset' },
  'brasil': { lat: -14.235, lng: -51.9253, precision: 'country', source: 'preset' },
  'santiago, chile': { lat: -33.4489, lng: -70.6693, precision: 'city', source: 'preset' },
  'asuncion, paraguay': { lat: -25.2637, lng: -57.5759, precision: 'city', source: 'preset' },

  // Spain
  'madrid, espana': { lat: 40.4168, lng: -3.7038, precision: 'city', source: 'preset' },
  'barcelona, espana': { lat: 41.3874, lng: 2.1686, precision: 'city', source: 'preset' },
  'vigo, espana': { lat: 42.2406, lng: -8.7207, precision: 'city', source: 'preset' },
  'a coruna, espana': { lat: 43.3623, lng: -8.4115, precision: 'city', source: 'preset' },
  'la coruna, espana': { lat: 43.3623, lng: -8.4115, precision: 'city', source: 'preset' },
  'galicia, espana': { lat: 42.5751, lng: -8.1339, precision: 'region', source: 'preset' },
  'bilbao, espana': { lat: 43.263, lng: -2.935, precision: 'city', source: 'preset' },
  'san sebastian, espana': { lat: 43.3183, lng: -1.9812, precision: 'city', source: 'preset' },
  'sevilla, espana': { lat: 37.3891, lng: -5.9845, precision: 'city', source: 'preset' },
  'cadiz, espana': { lat: 36.5271, lng: -6.2886, precision: 'city', source: 'preset' },
  'las palmas, espana': { lat: 28.1235, lng: -15.4363, precision: 'city', source: 'preset' },
  'tenerife, espana': { lat: 28.4636, lng: -16.2518, precision: 'region', source: 'preset' },
  'islas canarias, espana': { lat: 28.2916, lng: -16.6291, precision: 'region', source: 'preset' },
  'asturias, espana': { lat: 43.3614, lng: -5.8593, precision: 'region', source: 'preset' },
  'espana': { lat: 40.4637, lng: -3.7492, precision: 'country', source: 'preset' },

  // Italy
  'genova, italia': { lat: 44.4056, lng: 8.9463, precision: 'city', source: 'preset' },
  'turin, italia': { lat: 45.0703, lng: 7.6869, precision: 'city', source: 'preset' },
  'milan, italia': { lat: 45.4642, lng: 9.19, precision: 'city', source: 'preset' },
  'roma, italia': { lat: 41.9028, lng: 12.4964, precision: 'city', source: 'preset' },
  'napoles, italia': { lat: 40.8518, lng: 14.2681, precision: 'city', source: 'preset' },
  'venecia, italia': { lat: 45.4408, lng: 12.3155, precision: 'city', source: 'preset' },
  'piamonte, italia': { lat: 45.0522, lng: 7.5154, precision: 'region', source: 'preset' },
  'italia': { lat: 41.8719, lng: 12.5674, precision: 'country', source: 'preset' },

  // France / Basque Country & Portugal
  'bayona, pais vasco frances': { lat: 43.4929, lng: -1.4748, precision: 'city', source: 'preset' },
  'bayona, francia': { lat: 43.4929, lng: -1.4748, precision: 'city', source: 'preset' },
  'bayonne, france': { lat: 43.4929, lng: -1.4748, precision: 'city', source: 'preset' },
  'burdeos, francia': { lat: 44.8378, lng: -0.5792, precision: 'city', source: 'preset' },
  'marsella, francia': { lat: 43.2965, lng: 5.3698, precision: 'city', source: 'preset' },
  'paris, francia': { lat: 48.8566, lng: 2.3522, precision: 'city', source: 'preset' },
  'francia': { lat: 46.2276, lng: 2.2137, precision: 'country', source: 'preset' },
  'lisboa, portugal': { lat: 38.7223, lng: -9.1393, precision: 'city', source: 'preset' },
  'oporto, portugal': { lat: 41.1579, lng: -8.6291, precision: 'city', source: 'preset' },
  'portugal': { lat: 39.3999, lng: -8.2245, precision: 'country', source: 'preset' },
};

/**
 * Resolves coordinates instantaneously using tree placeCache, extra cache,
 * offline presets, and progressive comma-suffix fallback.
 */
export function resolvePlaceInstant(
  place?: string,
  placeCache?: Record<string, GeoCoords>,
  extraCache?: Record<string, GeoCoords>
): GeoCoords | undefined {
  if (!place || !place.trim()) return undefined;
  const raw = place.trim();
  const normalized = normalizePlaceKey(raw);

  if (placeCache?.[raw]) return placeCache[raw];
  if (placeCache?.[normalized]) return placeCache[normalized];
  if (extraCache?.[raw]) return extraCache[raw];
  if (extraCache?.[normalized]) return extraCache[normalized];
  if (PRESET_PLACES[normalized]) return PRESET_PLACES[normalized];

  // Progressive suffix fallback: "Barrio Cordón, Montevideo, Uruguay" -> "montevideo, uruguay" -> "uruguay"
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
  for (let i = 1; i < parts.length; i++) {
    const suffix = normalizePlaceKey(parts.slice(i).join(', '));
    if (placeCache?.[suffix]) return placeCache[suffix];
    if (extraCache?.[suffix]) return extraCache[suffix];
    if (PRESET_PLACES[suffix]) return PRESET_PLACES[suffix];
  }

  // Fallback checking first token only if it's a known major city/port
  if (parts.length > 0) {
    const first = normalizePlaceKey(parts[0]);
    if (PRESET_PLACES[first]) return PRESET_PLACES[first];
  }

  return undefined;
}

// Rate-limited Nominatim queue (respects OpenStreetMap 1 req/sec policy)
let lastRequestAt = 0;
let memoryCacheLoaded = false;
let memoryCache: Record<string, GeoCoords> = {};

async function ensureMemoryCache() {
  if (memoryCacheLoaded) return;
  memoryCache = await loadGeocodeCache();
  memoryCacheLoaded = true;
}

export async function geocodePlaceOnline(place: string): Promise<GeoCoords | null> {
  const normalized = normalizePlaceKey(place);
  if (!normalized) return null;

  await ensureMemoryCache();
  if (memoryCache[normalized]) return memoryCache[normalized];
  if (PRESET_PLACES[normalized]) return PRESET_PLACES[normalized];

  const elapsed = Date.now() - lastRequestAt;
  if (elapsed < 1100) {
    await new Promise((resolve) => setTimeout(resolve, 1100 - elapsed));
  }
  lastRequestAt = Date.now();

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
      place.trim()
    )}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as { lat: string; lon: string }[];
    if (!rows || rows.length === 0) return null;
    const lat = parseFloat(rows[0].lat);
    const lng = parseFloat(rows[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    const coords: GeoCoords = {
      lat,
      lng,
      precision: 'city',
      source: 'geocoded',
    };
    memoryCache[normalized] = coords;
    await saveGeocodeEntry(normalized, coords);
    return coords;
  } catch {
    return null;
  }
}
