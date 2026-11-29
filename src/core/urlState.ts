import type { MountainSector } from './types';

export interface ParsedUrlState {
  lat: number;
  lon: number;
  sector?: MountainSector;
  routeId?: string;
  name?: string;
}

const VALID_SECTORS: ReadonlySet<string> = new Set(['SUMMIT', 'N', 'E', 'S', 'W']);

export function parseUrlState(): ParsedUrlState | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const latRaw = params.get('lat');
  const lonRaw = params.get('lon');
  if (!latRaw || !lonRaw) return null;

  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }

  const sectorRaw = params.get('sector')?.toUpperCase();
  const sector =
    sectorRaw && VALID_SECTORS.has(sectorRaw)
      ? (sectorRaw as MountainSector)
      : undefined;

  const routeId = params.get('route') || undefined;
  const name = params.get('name') || undefined;

  return { lat, lon, sector, routeId, name };
}

export function syncUrlState(params: {
  lat: number;
  lon: number;
  sector: MountainSector;
  routeId?: string | null;
  name: string;
}): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.set('lat', params.lat.toFixed(4));
  url.searchParams.set('lon', params.lon.toFixed(4));
  url.searchParams.set('sector', params.sector);
  url.searchParams.set('name', params.name);
  if (params.routeId) {
    url.searchParams.set('route', params.routeId);
  } else {
    url.searchParams.delete('route');
  }

  const next = `${url.pathname}?${url.searchParams.toString()}${url.hash}`;
  window.history.replaceState(null, '', next);
}
