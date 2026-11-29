import { haversineKm } from '../core/terrain';
import { buildStitchedRoutes, type OsmWaySegment } from '../core/trailGraph';
import type {
  HikingRoute,
  RouteProfilePoint,
  TelemetrySnapshot,
  TerrainSample,
} from '../core/types';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const WAYMARKED_BASES = [
  { base: 'https://hiking.waymarkedtrails.org/api/v1', kind: 'hiking' as const },
  { base: 'https://slopes.waymarkedtrails.org/api/v1', kind: 'alpine' as const },
];

const SEARCH_RADIUS_M = 8500;
const ENDPOINT_TIMEOUT_MS = 10000;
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
  ref?: number;
  role?: string;
  geometry?: OverpassGeomPt[];
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
  geometry?: OverpassGeomPt[];
  members?: OverpassMember[];
}

interface OverpassResponse {
  elements?: OverpassElement[];
  remark?: string;
}

interface WaymarkedListEntry {
  type: string;
  id: number;
  name?: string;
  ref?: string;
  group?: string;
}

interface WaymarkedListResponse {
  results?: WaymarkedListEntry[];
}

async function queryOverpass(
  query: string,
  signal?: AbortSignal
): Promise<OverpassResponse> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  const now = Date.now();
  const healthyMirrors = OVERPASS_ENDPOINTS.filter(
    (url) => (mirrorCooldowns.get(url) ?? 0) <= now
  );
  const mirrorsToTry = healthyMirrors.length > 0 ? healthyMirrors : OVERPASS_ENDPOINTS;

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

      if (res.status === 429 || res.status === 502 || res.status === 504 || res.status === 406) {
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
    const data = await queryOverpass(query, signal);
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

function formatDifficulty(tags?: Record<string, string>, fallbackKind?: 'hiking' | 'alpine'): string {
  const sac = tags?.sac_scale;
  if (sac && SAC_LABELS[sac]) return SAC_LABELS[sac];
  const route = tags?.route;
  if (route === 'mountaineering' || route === 'alpine' || route === 'climbing') {
    return 'Alpine Route';
  }
  if (route === 'ski' || tags?.['piste:type'] === 'skitour') {
    return 'Ski Mountaineering';
  }
  if (tags?.highway === 'via_ferrata') return 'Via Ferrata';
  if (tags?.['climbing:route']) return 'Climbing Route';
  if (route === 'hiking' || route === 'foot') return 'Hiking Route';
  if (fallbackKind === 'alpine') return 'Alpine / Ski Route';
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
  return `${cardinal} Approach`;
}

/**
 * Chain multi-segment polylines end-to-end, flipping reversed ways so elevation profiles stay continuous.
 */
function stitchSegments(segments: Array<Array<[number, number]>>): Array<[number, number]> {
  if (segments.length === 0) return [];
  const stitched: Array<[number, number]> = [...segments[0]];
  const used = new Set<number>([0]);

  while (used.size < segments.length) {
    const tail = stitched[stitched.length - 1];
    const head = stitched[0];
    let bestIdx = -1;
    let bestDist = Infinity;
    let reverse = false;
    let prepend = false;

    for (let i = 0; i < segments.length; i++) {
      if (used.has(i)) continue;
      const seg = segments[i];
      const dTailStart = haversineKm(tail, seg[0]);
      const dTailEnd = haversineKm(tail, seg[seg.length - 1]);
      const dHeadEnd = haversineKm(head, seg[seg.length - 1]);
      const dHeadStart = haversineKm(head, seg[0]);

      if (dTailStart < bestDist) {
        bestDist = dTailStart;
        bestIdx = i;
        reverse = false;
        prepend = false;
      }
      if (dTailEnd < bestDist) {
        bestDist = dTailEnd;
        bestIdx = i;
        reverse = true;
        prepend = false;
      }
      if (dHeadEnd < bestDist) {
        bestDist = dHeadEnd;
        bestIdx = i;
        reverse = false;
        prepend = true;
      }
      if (dHeadStart < bestDist) {
        bestDist = dHeadStart;
        bestIdx = i;
        reverse = true;
        prepend = true;
      }
    }

    if (bestIdx === -1 || bestDist > 2.0) break;
    used.add(bestIdx);
    const nextSeg = reverse ? [...segments[bestIdx]].reverse() : segments[bestIdx];
    if (prepend) {
      stitched.unshift(...nextSeg.slice(0, -1));
    } else {
      stitched.push(...nextSeg.slice(1));
    }
  }

  return stitched;
}

function stitchRelationCoords(members?: OverpassMember[]): Array<[number, number]> {
  if (!members || members.length === 0) return [];
  const segments: Array<Array<[number, number]>> = [];
  for (const m of members) {
    if (m.type === 'way' && m.geometry && m.geometry.length >= 2) {
      segments.push(m.geometry.map((pt) => [pt.lon, pt.lat]));
    }
  }
  return stitchSegments(segments);
}

function computePathLengthKm(coords: readonly [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i - 1], coords[i]);
  }
  return total;
}

function minDistanceToSummitKm(
  coords: readonly [number, number][],
  summitLon: number,
  summitLat: number
): number {
  let minKm = Infinity;
  for (const pt of coords) {
    const d = haversineKm(pt, [summitLon, summitLat]);
    if (d < minKm) minKm = d;
  }
  return minKm;
}

/**
 * Convert WGS84 lon/lat to EPSG:3857 meters for Waymarked Trails `by_area` bbox.
 */
function lonLatToMercator(lon: number, lat: number): { x: number; y: number } {
  const R = 6378137;
  const clampedLat = Math.max(-85, Math.min(85, lat));
  const x = (lon * Math.PI * R) / 180;
  const y = Math.log(Math.tan(Math.PI / 4 + (clampedLat * Math.PI) / 360)) * R;
  return { x, y };
}

function extractGeoJsonLines(geojson: unknown): Array<Array<[number, number]>> {
  if (!geojson || typeof geojson !== 'object') return [];
  const obj = geojson as {
    type?: string;
    coordinates?: unknown;
    geometry?: unknown;
    features?: Array<{ geometry?: unknown }>;
  };

  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    return obj.features.flatMap((f) => extractGeoJsonLines(f.geometry));
  }
  if (obj.type === 'Feature' && obj.geometry) {
    return extractGeoJsonLines(obj.geometry);
  }
  if (obj.type === 'LineString' && Array.isArray(obj.coordinates)) {
    const line = (obj.coordinates as number[][]).map(
      (c) => [c[0], c[1]] as [number, number]
    );
    return line.length >= 2 ? [line] : [];
  }
  if (obj.type === 'MultiLineString' && Array.isArray(obj.coordinates)) {
    return (obj.coordinates as number[][][])
      .map((seg) => seg.map((c) => [c[0], c[1]] as [number, number]))
      .filter((seg) => seg.length >= 2);
  }
  return [];
}

async function fetchRelationGeometryCoords(
  base: string,
  relationId: number,
  signal?: AbortSignal
): Promise<Array<[number, number]>> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 7000);
  const onAbort = () => timeout.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    // 1. Try Waymarked Trails GeoJSON endpoint
    const wmRes = await fetch(
      `${base}/details/relation/${relationId}/geometry/geojson`,
      { signal: timeout.signal }
    ).catch(() => null);

    if (wmRes && wmRes.ok) {
      const json = await wmRes.json();
      const lines = extractGeoJsonLines(json);
      const stitched = stitchSegments(lines);
      if (stitched.length >= 2) return stitched;
    }

    // 2. Fallback to OSM 0.6 Relation Full JSON (CORS-enabled)
    const osmRes = await fetch(
      `https://api.openstreetmap.org/api/0.6/relation/${relationId}/full.json`,
      { signal: timeout.signal }
    ).catch(() => null);

    if (osmRes && osmRes.ok) {
      const osmJson = (await osmRes.json()) as OverpassResponse;
      const nodeMap = new Map<number, [number, number]>();
      const wayMap = new Map<number, Array<[number, number]>>();
      let relationEl: OverpassElement | undefined;

      for (const el of osmJson.elements ?? []) {
        if (el.type === 'node' && typeof lonLatValid(el) === 'boolean' && lonLatValid(el)) {
          nodeMap.set(el.id, [el.lon!, el.lat!]);
        } else if (el.type === 'way' && el.nodes) {
          const pts: Array<[number, number]> = [];
          for (const nid of el.nodes) {
            const pt = nodeMap.get(nid);
            if (pt) pts.push(pt);
          }
          if (pts.length >= 2) wayMap.set(el.id, pts);
        } else if (el.type === 'relation' && el.id === relationId) {
          relationEl = el;
        }
      }

      const segments: Array<Array<[number, number]>> = [];
      if (relationEl?.members) {
        for (const m of relationEl.members) {
          if (m.type === 'way' && m.ref) {
            const seg = wayMap.get(m.ref);
            if (seg) segments.push(seg);
          }
        }
      } else {
        for (const seg of wayMap.values()) segments.push(seg);
      }

      return stitchSegments(segments);
    }

    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function lonLatValid(el: OverpassElement): boolean {
  return typeof el.lat === 'number' && typeof el.lon === 'number';
}

function clipCoordsNearSummit(
  coords: Array<[number, number]>,
  summitLon: number,
  summitLat: number,
  maxRadiusKm = 14
): Array<[number, number]> {
  const inside = coords.filter(
    (pt) => haversineKm(pt, [summitLon, summitLat]) <= maxRadiusKm
  );
  return inside.length >= 2 ? inside : coords;
}

async function fetchWaymarkedRoutesNearPeak(
  summitLat: number,
  summitLon: number,
  signal?: AbortSignal
): Promise<HikingRoute[]> {
  const center = lonLatToMercator(summitLon, summitLat);
  const padM = SEARCH_RADIUS_M / Math.max(0.25, Math.cos((summitLat * Math.PI) / 180));
  const bbox = `${Math.round(center.x - padM)},${Math.round(center.y - padM)},${Math.round(
    center.x + padM
  )},${Math.round(center.y + padM)}`;

  const listResults = await Promise.all(
    WAYMARKED_BASES.map(async ({ base, kind }) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const onAbort = () => controller.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const res = await fetch(`${base}/list/by_area?bbox=${bbox}&limit=14`, {
          signal: controller.signal,
        });
        if (!res.ok) return [];
        const json = (await res.json()) as WaymarkedListResponse;
        return (json.results ?? [])
          .filter((r) => r.type === 'relation' && r.name)
          .map((r) => ({ ...r, base, kind }));
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    })
  );

  const seenIds = new Set<number>();
  const candidates = listResults
    .flat()
    .filter((item) => {
      if (seenIds.has(item.id)) return false;
      seenIds.add(item.id);
      return true;
    })
    .slice(0, 6);

  if (candidates.length === 0) return [];

  const resolved = await Promise.all(
    candidates.map(async (item): Promise<HikingRoute | null> => {
      const rawCoords = await fetchRelationGeometryCoords(item.base, item.id, signal);
      if (rawCoords.length < 2) return null;

      const clipped = clipCoordsNearSummit(rawCoords, summitLon, summitLat, 14);
      const coords = orientTrailheadToSummit(clipped, summitLon, summitLat);
      const distanceKm = computePathLengthKm(coords);
      if (distanceKm < 0.4) return null;

      const minDistKm = minDistanceToSummitKm(coords, summitLon, summitLat);
      if (minDistKm > 8.5) return null;

      return {
        id: `wm-${item.id}`,
        name: item.name!.trim(),
        trailhead: deriveApproachLabel(coords[0], summitLon, summitLat),
        coordinates: coords,
        distanceKm: Number(distanceKm.toFixed(1)),
        elevationGainM: Math.round(distanceKm * 185),
        difficulty: formatDifficulty(undefined, item.kind),
      };
    })
  );

  return resolved.filter((r): r is HikingRoute => r !== null);
}

function isOverlappingGeometry(a: HikingRoute, b: HikingRoute): boolean {
  if (a.coordinates.length < 2 || b.coordinates.length < 2) return false;
  const aStart = a.coordinates[0];
  const aMid = a.coordinates[Math.floor(a.coordinates.length / 2)];
  const aEnd = a.coordinates[a.coordinates.length - 1];
  const bStart = b.coordinates[0];
  const bMid = b.coordinates[Math.floor(b.coordinates.length / 2)];
  const bEnd = b.coordinates[b.coordinates.length - 1];

  return (
    haversineKm(aStart, bStart) < 0.35 &&
    haversineKm(aMid, bMid) < 0.35 &&
    haversineKm(aEnd, bEnd) < 0.35
  );
}

/**
 * Strict Real-Data Route Engine:
 * 1. Broadened 8.5 km OSM Overpass query + Waymarked Trails (hiking & slopes) in parallel
 * 2. Multi-segment way chaining & client-side Dijkstra trailhead -> summit stitching
 * 3. Deduplication & summit-proximity ranking
 * 4. Zero synthetic/DEM fallbacks — returns [] if no real trails exist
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

  const query = `[out:json][timeout:14];(relation["route"~"^(hiking|foot|mountaineering|alpine|climbing|ski|piste)$"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});relation["piste:type"="skitour"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});way["highway"~"^(path|footway|track|via_ferrata)$"]["name"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});way["highway"~"^(path|footway|track|via_ferrata)$"]["sac_scale"~"^(mountain_hiking|demanding_mountain_hiking|alpine_hiking|demanding_alpine_hiking|difficult_alpine_hiking)$"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});way["climbing:route"](around:${SEARCH_RADIUS_M},${latStr},${lonStr}););out geom;`;

  const [overpassOutcome, waymarkedOutcome] = await Promise.allSettled([
    queryOverpass(query, signal),
    fetchWaymarkedRoutesNearPeak(summitLat, summitLon, signal),
  ]);

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const elements =
    overpassOutcome.status === 'fulfilled'
      ? overpassOutcome.value.elements ?? []
      : [];
  const waymarkedRoutes =
    waymarkedOutcome.status === 'fulfilled' ? waymarkedOutcome.value : [];

  const candidateRoutes: HikingRoute[] = [];

  if (elements.length > 0) {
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
    candidateRoutes.push(...stitched);

    for (const el of elements) {
      if (el.type !== 'relation') continue;
      const name = el.tags?.name?.trim();
      if (!name) continue;

      const rawCoords = stitchRelationCoords(el.members);
      if (rawCoords.length < 2) continue;

      const clipped = clipCoordsNearSummit(rawCoords, summitLon, summitLat, 14);
      const minDistKm = minDistanceToSummitKm(clipped, summitLon, summitLat);
      if (minDistKm > 6.5) continue;

      const coords = orientTrailheadToSummit(clipped, summitLon, summitLat);
      const distanceKm = computePathLengthKm(coords);
      if (distanceKm < 0.4) continue;

      const trailhead =
        el.tags?.from?.trim() ||
        el.tags?.via?.trim() ||
        deriveApproachLabel(coords[0], summitLon, summitLat);

      candidateRoutes.push({
        id: `relation-${el.id}`,
        name,
        trailhead,
        coordinates: coords,
        distanceKm: Number(distanceKm.toFixed(1)),
        elevationGainM: Math.round(distanceKm * 185),
        difficulty: formatDifficulty(el.tags),
        sacScale: el.tags?.sac_scale,
      });
    }
  }

  candidateRoutes.push(...waymarkedRoutes);

  // Rank by summit proximity (closest pass to summit first)
  candidateRoutes.sort((a, b) => {
    const distA = minDistanceToSummitKm(a.coordinates, summitLon, summitLat);
    const distB = minDistanceToSummitKm(b.coordinates, summitLon, summitLat);
    return distA - distB;
  });

  // Deduplicate by normalized name and overlapping geometry
  const finalRoutes: HikingRoute[] = [];
  const seenNames = new Set<string>();

  for (const route of candidateRoutes) {
    const normName = route.name.toLowerCase().trim();
    if (seenNames.has(normName)) continue;
    if (finalRoutes.some((existing) => isOverlappingGeometry(existing, route))) continue;

    seenNames.add(normName);
    finalRoutes.push(route);
    if (finalRoutes.length >= 12) break;
  }

  // Only cache when at least one real data source succeeded
  if (
    overpassOutcome.status === 'fulfilled' ||
    waymarkedOutcome.status === 'fulfilled'
  ) {
    routeCache.set(cacheKey, finalRoutes);
  }

  return finalRoutes;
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
