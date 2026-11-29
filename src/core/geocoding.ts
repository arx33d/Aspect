import { LatLon, SearchResult } from './types';

interface PhotonFeature {
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    country?: string;
    state?: string;
    county?: string;
    ele?: string | number;
  };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

const COORD_REGEX =
  /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

/**
 * Parse direct decimal coordinate input like "45.8326, 6.8652" or "63.0692 -151.0070".
 */
export function parseDirectCoordinates(query: string): LatLon | null {
  const match = COORD_REGEX.exec(query);
  if (!match) return null;

  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -85 || lat > 85 || lon < -180 || lon > 180) return null;

  return { lat, lon };
}

const MOUNTAIN_VALUES = new Set(['peak', 'volcano', 'ridge', 'saddle', 'mountain_pass', 'glacier', 'alpine_hut']);

export function normalizePhotonFeatures(features: readonly PhotonFeature[]): SearchResult[] {
  const mapped: Array<SearchResult & { score: number }> = [];

  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const coords = f.geometry?.coordinates;
    const props = f.properties;
    if (!coords || coords.length < 2 || !props?.name) continue;

    const [lon, lat] = coords;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const parts: string[] = [];
    if (props.osm_value && MOUNTAIN_VALUES.has(props.osm_value)) {
      parts.push(props.osm_value.replace('_', ' ').toUpperCase());
    }
    if (props.state) parts.push(props.state);
    if (props.country) parts.push(props.country);

    let score = 0;
    if (props.osm_key === 'natural' && MOUNTAIN_VALUES.has(props.osm_value ?? '')) {
      score += 10;
    } else if (props.osm_key === 'natural') {
      score += 4;
    }

    mapped.push({
      id: `photon-${props.osm_id ?? 'n'}-${i}-${lat.toFixed(4)}-${lon.toFixed(4)}`,
      name: props.name,
      subtitle: parts.join(' · ') || `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
      lat,
      lon,
      osmKey: props.osm_key,
      osmValue: props.osm_value,
      score,
    });
  }

  mapped.sort((a, b) => b.score - a.score);
  return mapped.slice(0, 6).map(({ score: _score, ...rest }) => rest);
}

/**
 * Search global peaks, passes, and locations via Photon geocoding API.
 */
export async function searchLocations(
  query: string,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const direct = parseDirectCoordinates(trimmed);
  if (direct) {
    return [
      {
        id: `coord-${direct.lat.toFixed(4)}-${direct.lon.toFixed(4)}`,
        name: `${direct.lat.toFixed(4)}°, ${direct.lon.toFixed(4)}°`,
        subtitle: 'DIRECT COORDINATES',
        lat: direct.lat,
        lon: direct.lon,
        isCoordinate: true,
      },
    ];
  }

  if (trimmed.length < 2) return [];

  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=10&lang=en`;
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Photon geocoding failed (${response.status})`);
  }

  const data = (await response.json()) as PhotonResponse;
  return normalizePhotonFeatures(data.features ?? []);
}

/**
 * Reverse geocode a clicked lat/lon to the nearest peak or geographic feature via Photon.
 */
export async function reverseGeocodeLocation(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<string | null> {
  const url = `https://photon.komoot.io/reverse?lon=${encodeURIComponent(lon.toFixed(5))}&lat=${encodeURIComponent(lat.toFixed(5))}&lang=en`;
  const response = await fetch(url, { signal });
  if (!response.ok) return null;

  const data = (await response.json()) as PhotonResponse;
  const results = normalizePhotonFeatures(data.features ?? []);
  return results[0]?.name ?? null;
}
