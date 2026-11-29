import type { MountainSector } from './types';

export interface ParsedUrlState {
  lat: number;
  lon: number;
  sector?: MountainSector;
  routeId?: string;
  name?: string;
}

const VALID_SECTORS: ReadonlySet<string> = new Set(['SUMMIT', 'N', 'E', 'S', 'W']);

function sanitizeText(raw: string | null | undefined, maxLen = 100): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>"'&`]/g, '')
    .trim()
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeRouteId(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/[^a-zA-Z0-9._:-]/g, '')
    .slice(0, 100);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function parseUrlState(): ParsedUrlState | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const latRaw = params.get('lat');
  const lonRaw = params.get('lon');
  if (!latRaw || !lonRaw) return null;

  const latParsed = Number(latRaw);
  const lonParsed = Number(lonRaw);
  if (!Number.isFinite(latParsed) || !Number.isFinite(lonParsed)) {
    return null;
  }

  const lat = Math.max(-90, Math.min(90, latParsed));
  const lon = Math.max(-180, Math.min(180, lonParsed));

  const sectorRaw = params.get('sector')?.trim().toUpperCase();
  const sector =
    sectorRaw && VALID_SECTORS.has(sectorRaw)
      ? (sectorRaw as MountainSector)
      : undefined;

  const routeId = sanitizeRouteId(params.get('route'));
  const name = sanitizeText(params.get('name'), 100);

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
  const safeLat = Math.max(-90, Math.min(90, params.lat));
  const safeLon = Math.max(-180, Math.min(180, params.lon));
  const safeName = sanitizeText(params.name, 100) ?? 'Peak';
  const safeRoute = sanitizeRouteId(params.routeId);

  url.searchParams.set('lat', safeLat.toFixed(4));
  url.searchParams.set('lon', safeLon.toFixed(4));
  url.searchParams.set('sector', params.sector);
  url.searchParams.set('name', safeName);
  if (safeRoute) {
    url.searchParams.set('route', safeRoute);
  } else {
    url.searchParams.delete('route');
  }

  const next = `${url.pathname}?${url.searchParams.toString()}${url.hash}`;
  window.history.replaceState(null, '', next);
}
