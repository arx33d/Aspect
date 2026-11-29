import { haversineKm } from '../core/terrain';
import { buildStitchedRoutes, type OsmWaySegment } from '../core/trailGraph';
import type {
  HikingRoute,
  MountainWaypoint,
  RouteProfilePoint,
  TelemetrySnapshot,
  TerrainSample,
  WaypointKind,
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
const waypointCache = new Map<string, MountainWaypoint[]>();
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
  center?: OverpassGeomPt;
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

async function fetchRelationGeometryCoords(
  _base: string,
  relationId: number,
  signal?: AbortSignal
): Promise<{ coords: Array<[number, number]>; tags?: Record<string, string> }> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 12000);
  const onAbort = () => timeout.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    // Fetch full relation ways + nodes directly from OSM 0.6 API (CORS-enabled)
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
        if (el.type === 'node' && lonLatValid(el)) {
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

      return { coords: stitchSegments(segments), tags: relationEl?.tags };
    }

    return { coords: [] };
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
    .sort((a, b) => {
      // Prefer local/regional routes and alpine/ski routes over continental INT trails
      const score = (x: typeof a) =>
        (x.kind === 'alpine' ? 0 : 1) + (x.group === 'INT' ? 3 : x.group === 'NAT' ? 2 : 0);
      return score(a) - score(b);
    })
    .slice(0, 8);

  if (candidates.length === 0) return [];

  const resolved = await Promise.all(
    candidates.map(async (item): Promise<HikingRoute | null> => {
      const { coords: rawCoords, tags } = await fetchRelationGeometryCoords(
        item.base,
        item.id,
        signal
      );
      if (rawCoords.length < 2) return null;

      const clipped = clipCoordsNearSummit(rawCoords, summitLon, summitLat, 16);
      const coords = orientTrailheadToSummit(clipped, summitLon, summitLat);
      const distanceKm = computePathLengthKm(coords);
      if (distanceKm < 0.4) return null;

      const minDistKm = minDistanceToSummitKm(coords, summitLon, summitLat);
      if (minDistKm > 12) return null;

      return {
        id: `wm-${item.id}`,
        name: item.name!.trim(),
        trailhead: deriveApproachLabel(coords[0], summitLon, summitLat),
        coordinates: coords,
        distanceKm: Number(distanceKm.toFixed(1)),
        elevationGainM: Math.round(distanceKm * 185),
        difficulty: formatDifficulty(tags, item.kind),
        sacScale: tags?.sac_scale,
        osmTags: tags,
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

function isSightseeingOrValleyLoop(route: HikingRoute, summitName?: string): boolean {
  const tags = route.osmTags;
  if (
    tags?.route === 'fitness_trail' ||
    tags?.information === 'board' ||
    tags?.tourism === 'viewpoint'
  ) {
    return true;
  }
  const nameLower = route.name.toLowerCase();
  const matchesPeak =
    Boolean(summitName) && nameLower.includes(summitName!.toLowerCase());
  if (matchesPeak) return false;
  return /\b(fitness|nature trail|discovery|sentier d'interprétation|sentier botanique|observation|panoramique|promenade|balade)\b/i.test(
    route.name
  );
}

function closestCoordToSummit(
  coords: readonly [number, number][],
  summitLon: number,
  summitLat: number
): [number, number] | null {
  let best: [number, number] | null = null;
  let bestDist = Infinity;
  for (const pt of coords) {
    const d = haversineKm(pt, [summitLon, summitLat]);
    if (d < bestDist) {
      bestDist = d;
      best = pt;
    }
  }
  return best;
}

/**
 * Strict Real-Data Route Engine:
 * 1. Broadened 8.5 km OSM Overpass query + Waymarked Trails (hiking & slopes) in parallel
 * 2. Multi-segment way chaining & client-side Dijkstra trailhead -> summit stitching
 * 3. Hard-filters valley/observation loops & ranks true summit routes first
 * 4. Zero synthetic/DEM fallbacks — returns [] if no real trails exist
 */
export async function fetchHikingRoutesNearPeak(
  summitLat: number,
  summitLon: number,
  signal?: AbortSignal,
  summitName?: string,
  summitElevationM?: number,
  sampleElevFn?: (lat: number, lon: number) => Promise<number>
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
        osmTags: el.tags,
      });
    }
  }

  candidateRoutes.push(...waymarkedRoutes);

  // Filter out sightseeing/observation loops, distant valley circuits, and low-elevation walks
  const normSummitName = summitName?.trim().toLowerCase();
  const filteredPreElev = candidateRoutes.filter((route) => {
    if (isSightseeingOrValleyLoop(route, summitName)) return false;

    const minDistKm = minDistanceToSummitKm(route.coordinates, summitLon, summitLat);
    const nameMentionsPeak =
      Boolean(normSummitName) &&
      normSummitName!.length >= 3 &&
      route.name.toLowerCase().includes(normSummitName!);

    // Hard-filter: > 600m from summit (unless route name explicitly contains peak name)
    if (minDistKm > 0.6 && !nameMentionsPeak) return false;

    // Deprioritize/exclude long multi-day valley circuits (> 35 km) unless crossing summit
    if (route.distanceKm > 35 && minDistKm > 0.6) return false;

    return true;
  });

  // Evaluate max elevation reached on each candidate route via DEM
  const scoredRoutes = await Promise.all(
    filteredPreElev.map(async (route) => {
      const minDistKm = minDistanceToSummitKm(route.coordinates, summitLon, summitLat);
      let maxElevM = 0;

      if (sampleElevFn && route.coordinates.length > 0) {
        const closest = closestCoordToSummit(route.coordinates, summitLon, summitLat);
        const start = route.coordinates[0];
        const mid = route.coordinates[Math.floor(route.coordinates.length / 2)];
        const end = route.coordinates[route.coordinates.length - 1];
        const pts = [closest, start, mid, end].filter(
          (p): p is [number, number] => p !== null
        );
        const elevs = await Promise.all(
          pts.map((p) => sampleElevFn(p[1], p[0]).catch(() => 0))
        );
        maxElevM = Math.max(0, ...elevs);
      }

      return { route, minDistKm, maxElevM };
    })
  );

  // Hard-filter out routes whose highest point is > 400m below summitElevationM
  const summitQualified = scoredRoutes.filter((item) => {
    if (
      summitElevationM &&
      summitElevationM > 0 &&
      item.maxElevM > 0 &&
      item.maxElevM < summitElevationM - 400
    ) {
      return false;
    }
    return true;
  });

  // Strict sort: (1) closest min distance to summit, (2) highest max elevation reached
  summitQualified.sort((a, b) => {
    const distDiff = a.minDistKm - b.minDistKm;
    if (Math.abs(distDiff) > 0.05) return distDiff;
    return b.maxElevM - a.maxElevM;
  });

  // Deduplicate by normalized name and overlapping geometry
  const finalRoutes: HikingRoute[] = [];
  const seenNames = new Set<string>();

  for (const { route } of summitQualified) {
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

const CAMP_NAME_RE =
  /(base camp|camp\s*[1-9]|high camp|bivouac|bivacco|refuge|rifugio|hütte|hut)/i;

function classifyWaypoint(
  name: string,
  tags?: Record<string, string>
): { kind: WaypointKind; badge: string } | null {
  const lower = name.toLowerCase();
  if (tags?.tourism === 'alpine_hut' || tags?.tourism === 'wilderness_hut' || tags?.amenity === 'shelter') {
    return { kind: 'hut', badge: 'HUT' };
  }
  if (/refuge|rifugio|hütte|hut|bivouac|bivacco/.test(lower)) {
    return { kind: 'hut', badge: 'HUT' };
  }
  if (/base\s*camp/.test(lower)) {
    return { kind: 'base_camp', badge: 'BC' };
  }
  if (/camp\s*[1-9]|high\s*camp/.test(lower) || tags?.backcountry === 'yes') {
    return { kind: 'high_camp', badge: 'CAMP' };
  }
  if (tags?.tourism === 'camp_site') {
    return { kind: 'base_camp', badge: 'BC' };
  }
  if (tags?.mountain_pass === 'yes') {
    return { kind: 'col', badge: 'COL' };
  }
  return null;
}

/**
 * Query real OpenStreetMap camps, bivouacs, alpine huts, shelters, and cols within 8.5 km.
 * Returns [] if no real OSM staging points exist (never fabricates fake camps).
 */
export async function fetchMountainWaypoints(
  summitLat: number,
  summitLon: number,
  summitName: string,
  summitElevationM: number,
  sampleElevFn: (lat: number, lon: number) => Promise<number>,
  signal?: AbortSignal
): Promise<MountainWaypoint[]> {
  const cacheKey = `${summitLat.toFixed(3)},${summitLon.toFixed(3)}`;
  const cached = waypointCache.get(cacheKey);
  if (cached) return cached;

  const latStr = summitLat.toFixed(5);
  const lonStr = summitLon.toFixed(5);
  const query = `[out:json][timeout:10];(node["tourism"~"^(camp_site|alpine_hut|wilderness_hut)$"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});way["tourism"~"^(camp_site|alpine_hut|wilderness_hut)$"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});node["backcountry"="yes"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});node["amenity"="shelter"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});node["mountain_pass"="yes"]["name"](around:${SEARCH_RADIUS_M},${latStr},${lonStr});node["name"~"(base camp|camp [1-9]|high camp|bivouac|bivacco|refuge|rifugio|hütte|hut)",i](around:${SEARCH_RADIUS_M},${latStr},${lonStr}););out center;`;

  let elements: OverpassElement[] = [];
  try {
    const data = await queryOverpass(query, signal);
    elements = data.elements ?? [];
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return [];
  }

  const rawPoints: Array<{
    id: string;
    name: string;
    kind: WaypointKind;
    badge: string;
    lat: number;
    lon: number;
    tagEle?: number;
  }> = [];

  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;

    const name = el.tags?.name?.trim() || (el.tags?.tourism === 'camp_site' ? 'Camp Site' : el.tags?.amenity === 'shelter' ? 'Alpine Shelter' : '');
    if (!name) continue;

    const classified = classifyWaypoint(name, el.tags);
    if (!classified && !CAMP_NAME_RE.test(name)) continue;
    if (!classified) continue;

    const parsedEle = el.tags?.ele ? Number(el.tags.ele) : NaN;
    rawPoints.push({
      id: `wp-${el.type}-${el.id}`,
      name,
      kind: classified.kind,
      badge: classified.badge,
      lat,
      lon,
      tagEle: Number.isFinite(parsedEle) ? Math.round(parsedEle) : undefined,
    });
  }

  if (rawPoints.length === 0) {
    waypointCache.set(cacheKey, []);
    return [];
  }

  // Deduplicate by normalized name or < 120m proximity
  const deduped: typeof rawPoints = [];
  const seenNames = new Set<string>();
  for (const pt of rawPoints) {
    const norm = pt.name.toLowerCase();
    if (seenNames.has(norm)) continue;
    if (deduped.some((d) => haversineKm([d.lon, d.lat], [pt.lon, pt.lat]) < 0.12)) {
      continue;
    }
    seenNames.add(norm);
    deduped.push(pt);
    if (deduped.length >= 14) break;
  }

  const resolved: MountainWaypoint[] = await Promise.all(
    deduped.map(async (pt) => {
      let elevationM = pt.tagEle;
      if (elevationM === undefined) {
        try {
          elevationM = Math.round(await sampleElevFn(pt.lat, pt.lon));
        } catch {
          elevationM = Math.round(summitElevationM * 0.7);
        }
      }
      return {
        id: pt.id,
        name: pt.name,
        kind: pt.kind,
        badge: pt.badge,
        lat: pt.lat,
        lon: pt.lon,
        elevationM,
      };
    })
  );

  // Sort chronologically by elevation from lowest Base Camp up to Summit
  resolved.sort((a, b) => a.elevationM - b.elevationM);

  // Assign sequential C1..C4 badges to high_camp entries
  let campNum = 1;
  for (const wp of resolved) {
    if (wp.kind === 'high_camp') {
      wp.badge = `C${Math.min(4, campNum++)}`;
    }
  }

  // Append Summit as final stage
  resolved.push({
    id: `wp-summit-${summitLat.toFixed(4)}-${summitLon.toFixed(4)}`,
    name: summitName,
    kind: 'summit',
    badge: 'SUMMIT',
    lat: summitLat,
    lon: summitLon,
    elevationM: Math.round(summitElevationM),
  });

  waypointCache.set(cacheKey, resolved);
  return resolved;
}
