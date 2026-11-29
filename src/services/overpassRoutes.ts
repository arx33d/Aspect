import { haversineKm } from '../core/terrain';
import { buildStitchedRoutes, OsmWaySegment } from '../core/trailGraph';
import {
  HikingRoute,
  RouteProfilePoint,
  TelemetrySnapshot,
  TerrainSample,
} from '../core/types';

const GLOBAL_OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];

const ALPINE_OVERPASS_ENDPOINT = 'https://overpass.osm.ch/api/interpreter';

function isAlpineRegion(lat: number, lon: number): boolean {
  return lat >= 45.3 && lat <= 48.0 && lon >= 5.5 && lon <= 10.8;
}

const ENDPOINT_TIMEOUT_MS = 9000;
const MIRROR_COOLDOWN_MS = 60000;

const mirrorCooldowns = new Map<string, number>();
const routeCache = new Map<string, HikingRoute[]>();
const peakSnapCache = new Map<string, SnappedPeak | null>();

interface OverpassGeomPt {
  lat: number;
  lon: number;
}

interface OverpassMember {
  type: string;
  role?: string;
  geometry?: OverpassGeomPt[];
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: OverpassGeomPt[];
  members?: OverpassMember[];
}

interface OverpassResponse {
  elements?: OverpassElement[];
  remark?: string;
}

async function queryOverpass(
  query: string,
  signal?: AbortSignal,
  preferAlpineMirror = false
): Promise<OverpassResponse> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  const endpoints = preferAlpineMirror
    ? [ALPINE_OVERPASS_ENDPOINT, ...GLOBAL_OVERPASS_ENDPOINTS]
    : GLOBAL_OVERPASS_ENDPOINTS;

  const now = Date.now();
  const healthyMirrors = endpoints.filter(
    (url) => (mirrorCooldowns.get(url) ?? 0) <= now
  );
  const mirrorsToTry = healthyMirrors.length > 0 ? healthyMirrors : endpoints;

  let lastError: unknown = new Error('All Overpass mirrors unavailable');

  for (const endpoint of mirrorsToTry) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), ENDPOINT_TIMEOUT_MS);
    const onParentAbort = () => timeoutController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: timeoutController.signal,
      });

      if (res.status === 429 || res.status === 502 || res.status === 504) {
        mirrorCooldowns.set(endpoint, Date.now() + MIRROR_COOLDOWN_MS);
        lastError = new Error(`Overpass HTTP ${res.status} from ${endpoint}`);
        continue;
      }

      if (!res.ok) {
        lastError = new Error(`Overpass HTTP ${res.status}`);
        continue;
      }

      const json = (await res.json()) as OverpassResponse;
      if (json.remark && (!json.elements || json.elements.length === 0)) {
        mirrorCooldowns.set(endpoint, Date.now() + 30000);
        lastError = new Error(`Overpass remark: ${json.remark}`);
        continue;
      }

      return json;
    } catch (err) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      mirrorCooldowns.set(endpoint, Date.now() + 30000);
      lastError = err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw lastError;
}

export interface SnappedPeak {
  name: string;
  lat: number;
  lon: number;
  subtitle: string;
}

/**
 * Snap an arbitrary mountain tap to the nearest named OSM summit within 5 km.
 */
export async function snapToNearestPeak(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<SnappedPeak | null> {
  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (peakSnapCache.has(cacheKey)) {
    return peakSnapCache.get(cacheKey)!;
  }

  const query = `[out:json][timeout:6];node["natural"~"peak|volcano"]["name"](around:5000,${lat.toFixed(5)},${lon.toFixed(5)});out body 12;`;

  try {
    const data = await queryOverpass(query, signal, isAlpineRegion(lat, lon));
    const nodes = (data.elements ?? []).filter(
      (e) =>
        e.type === 'node' &&
        typeof e.lat === 'number' &&
        typeof e.lon === 'number' &&
        e.tags?.name
    );
    if (nodes.length === 0) {
      peakSnapCache.set(cacheKey, null);
      return null;
    }

    let best = nodes[0];
    let bestScore = Infinity;

    for (const node of nodes) {
      const distKm = haversineKm([lon, lat], [node.lon!, node.lat!]);
      const ele = Number(node.tags?.ele ?? 0);
      // Prefer nearby peaks, slightly favoring prominent summits when equidistant
      const score = distKm - Math.min(ele, 8848) * 0.00015;
      if (score < bestScore) {
        bestScore = score;
        best = node;
      }
    }

    const eleStr = best.tags?.ele
      ? `${Math.round(Number(best.tags.ele)).toLocaleString('en-US')}m`
      : 'Peak';
    const snapped: SnappedPeak = {
      name: best.tags!.name,
      lat: best.lat!,
      lon: best.lon!,
      subtitle: eleStr,
    };

    peakSnapCache.set(cacheKey, snapped);
    return snapped;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return null;
  }
}

const SAC_LABELS: Record<string, string> = {
  hiking: 'T1 · Hiking',
  mountain_hiking: 'T2 · Mountain',
  demanding_mountain_hiking: 'T3 · Demanding',
  alpine_hiking: 'T4 · Alpine',
  demanding_alpine_hiking: 'T5 · Challenging',
  difficult_alpine_hiking: 'T6 · Difficult',
};

function formatDifficulty(tags?: Record<string, string>): string {
  const sac = tags?.sac_scale;
  if (sac && SAC_LABELS[sac]) return SAC_LABELS[sac];
  if (tags?.route === 'hiking' || tags?.route === 'foot') return 'Hiking Route';
  return 'Summit Trail';
}

function orientTrailheadToSummit(
  coords: Array<[number, number]>,
  summitLon: number,
  summitLat: number
): Array<[number, number]> {
  if (coords.length < 2) return coords;
  const startDist = haversineKm(coords[0], [summitLon, summitLat]);
  const endDist = haversineKm(coords[coords.length - 1], [summitLon, summitLat]);
  return startDist < endDist ? [...coords].reverse() : coords;
}

function deriveApproachLabel(
  startCoord: [number, number],
  summitLon: number,
  summitLat: number
): string {
  const dLon = startCoord[0] - summitLon;
  const dLat = startCoord[1] - summitLat;
  const angle = ((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360;
  const dirs = ['North', 'NE', 'East', 'SE', 'South', 'SW', 'West', 'NW'];
  const cardinal = dirs[Math.round(angle / 45) % 8];
  return `${cardinal} Trailhead`;
}

function stitchRelationCoords(members?: OverpassMember[]): Array<[number, number]> {
  if (!members || members.length === 0) return [];
  const segments: Array<Array<[number, number]>> = [];

  for (const m of members) {
    if (m.type === 'way' && m.geometry && m.geometry.length >= 2) {
      segments.push(m.geometry.map((pt) => [pt.lon, pt.lat]));
    }
  }
  if (segments.length === 0) return [];

  // Greedy chain stitching from first segment
  const stitched: Array<[number, number]> = [...segments[0]];
  const used = new Set<number>([0]);

  while (used.size < segments.length) {
    const tail = stitched[stitched.length - 1];
    let bestIdx = -1;
    let bestDist = Infinity;
    let reverse = false;

    for (let i = 0; i < segments.length; i++) {
      if (used.has(i)) continue;
      const seg = segments[i];
      const dStart = haversineKm(tail, seg[0]);
      const dEnd = haversineKm(tail, seg[seg.length - 1]);
      if (dStart < bestDist) {
        bestDist = dStart;
        bestIdx = i;
        reverse = false;
      }
      if (dEnd < bestDist) {
        bestDist = dEnd;
        bestIdx = i;
        reverse = true;
      }
    }

    if (bestIdx === -1 || bestDist > 1.5) break;
    used.add(bestIdx);
    const nextSeg = reverse ? [...segments[bestIdx]].reverse() : segments[bestIdx];
    stitched.push(...nextSeg.slice(1));
  }

  return stitched;
}

function computePathLengthKm(coords: readonly [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i - 1], coords[i]);
  }
  return total;
}

/**
 * Strict Real-Data Route Engine:
 * 1. Focused OSM Overpass query with sequential mirror failover, cooldowns & in-memory cache
 * 2. Client-side trail graph stitching (Dijkstra Trailhead -> Summit within 500m)
 * 3. Zero synthetic/DEM fallbacks — returns [] if no real OSM trails reach the summit
 */
export async function fetchHikingRoutesNearPeak(
  summitLat: number,
  summitLon: number,
  signal?: AbortSignal
): Promise<HikingRoute[]> {
  const cacheKey = `${summitLat.toFixed(3)},${summitLon.toFixed(3)}`;
  const cached = routeCache.get(cacheKey);
  if (cached) return cached;

  const latStr = summitLat.toFixed(5);
  const lonStr = summitLon.toFixed(5);

  const query = `[out:json][timeout:12];(relation["route"~"hiking|foot|mountaineering"](around:6000,${latStr},${lonStr});way["highway"~"path|footway|track|steps"]["access"!~"private|no"](around:4500,${latStr},${lonStr});way["sac_scale"](around:4500,${latStr},${lonStr}););out geom;`;

  let elements: OverpassElement[] = [];
  try {
    const data = await queryOverpass(
      query,
      signal,
      isAlpineRegion(summitLat, summitLon)
    );
    elements = data.elements ?? [];
  } catch (err) {
    if (signal?.aborted) throw err;
    return [];
  }

  const routes: HikingRoute[] = [];
  const seenNames = new Set<string>();

  if (elements.length > 0) {
    // Build trail graph strictly from real OSM ways & relation member ways
    const waySegments: OsmWaySegment[] = [];
    for (const el of elements) {
      if (el.type === 'way' && el.geometry && el.geometry.length >= 2) {
        waySegments.push({
          id: el.id,
          name: el.tags?.name?.trim(),
          sacScale: el.tags?.sac_scale,
          coords: el.geometry.map((pt) => [pt.lon, pt.lat]),
        });
      } else if (el.type === 'relation' && el.members) {
        for (const m of el.members) {
          if (m.type === 'way' && m.geometry && m.geometry.length >= 2) {
            waySegments.push({
              id: el.id,
              name: el.tags?.name?.trim(),
              sacScale: el.tags?.sac_scale,
              coords: m.geometry.map((pt) => [pt.lon, pt.lat]),
            });
          }
        }
      }
    }

    const stitched = buildStitchedRoutes(waySegments, summitLat, summitLon, 8);
    for (const r of stitched) {
      seenNames.add(r.name.toLowerCase());
      routes.push(r);
    }

    // Include named relation routes if they approach within 750m of the summit
    for (const el of elements) {
      if (el.type !== 'relation') continue;
      const name = el.tags?.name?.trim();
      if (!name || seenNames.has(name.toLowerCase())) continue;

      const rawCoords = stitchRelationCoords(el.members);
      if (rawCoords.length < 2) continue;

      const approachesSummit = rawCoords.some(
        (c) => haversineKm(c, [summitLon, summitLat]) <= 0.75
      );
      if (!approachesSummit) continue;

      const coords = orientTrailheadToSummit(rawCoords, summitLon, summitLat);
      const distanceKm = computePathLengthKm(coords);
      if (distanceKm < 0.5) continue;

      seenNames.add(name.toLowerCase());
      const trailhead =
        el.tags?.from?.trim() ||
        el.tags?.via?.trim() ||
        deriveApproachLabel(coords[0], summitLon, summitLat);

      routes.push({
        id: `relation-${el.id}`,
        name,
        trailhead,
        coordinates: coords,
        distanceKm: Number(distanceKm.toFixed(1)),
        elevationGainM: Math.round(distanceKm * 180),
        difficulty: formatDifficulty(el.tags),
        sacScale: el.tags?.sac_scale,
      });

      if (routes.length >= 12) break;
    }
  }

  routeCache.set(cacheKey, routes);
  return routes;
}

/**
 * Sample elevation & weather profile along a HikingRoute from trailhead to summit.
 */
export async function sampleRouteProfile(
  route: HikingRoute,
  sampleFn: (
    lat: number,
    lon: number
  ) => Promise<{ terrain: TerrainSample; telemetry: TelemetrySnapshot }>,
  sampleCount = 14
): Promise<{ points: RouteProfilePoint[]; elevationGainM: number }> {
  const coords = route.coordinates;
  if (coords.length < 2) return { points: [], elevationGainM: 0 };

  const cumDist: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    cumDist.push(cumDist[i - 1] + haversineKm(coords[i - 1], coords[i]));
  }
  const totalKm = Math.max(0.01, cumDist[cumDist.length - 1]);

  const sampleCoords: Array<{ lat: number; lon: number; distanceKm: number }> = [];
  for (let s = 0; s < sampleCount; s++) {
    const targetKm = (s / (sampleCount - 1)) * totalKm;
    let segIdx = 0;
    while (segIdx < cumDist.length - 2 && cumDist[segIdx + 1] < targetKm) {
      segIdx++;
    }
    const segStartKm = cumDist[segIdx];
    const segEndKm = cumDist[segIdx + 1];
    const t =
      segEndKm > segStartKm ? (targetKm - segStartKm) / (segEndKm - segStartKm) : 0;

    const [lonA, latA] = coords[segIdx];
    const [lonB, latB] = coords[segIdx + 1];
    sampleCoords.push({
      lon: lonA + (lonB - lonA) * t,
      lat: latA + (latB - latA) * t,
      distanceKm: Number(targetKm.toFixed(2)),
    });
  }

  const sampled = await Promise.all(
    sampleCoords.map((pt) => sampleFn(pt.lat, pt.lon))
  );

  const points: RouteProfilePoint[] = sampled.map((res, idx) => ({
    index: idx,
    distanceKm: sampleCoords[idx].distanceKm,
    lat: sampleCoords[idx].lat,
    lon: sampleCoords[idx].lon,
    elevationM: res.terrain.elevationM,
    actualTempC: res.telemetry.actualTempC,
    trueFeelTempC: res.telemetry.trueFeelTempC,
    windKph: res.telemetry.windKph,
    slopeDeg: res.terrain.slopeDeg,
    terrain: res.terrain,
    telemetry: res.telemetry,
  }));

  let elevationGainM = 0;
  for (let i = 1; i < points.length; i++) {
    const delta = points[i].elevationM - points[i - 1].elevationM;
    if (delta > 0) elevationGainM += delta;
  }

  return {
    points,
    elevationGainM: Math.round(elevationGainM),
  };
}