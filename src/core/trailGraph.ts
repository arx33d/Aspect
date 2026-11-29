import { haversineKm } from './terrain';
import { HikingRoute } from './types';

export interface OsmWaySegment {
  id: number;
  name?: string;
  sacScale?: string;
  coords: Array<[number, number]>; // [lon, lat]
}

interface GraphEdge {
  to: number;
  distKm: number;
  name?: string;
  sacScale?: string;
  coords: Array<[number, number]>; // oriented from -> to
}

const SAC_LABELS: Record<string, string> = {
  hiking: 'T1 · Hiking',
  mountain_hiking: 'T2 · Mountain',
  demanding_mountain_hiking: 'T3 · Demanding',
  alpine_hiking: 'T4 · Alpine',
  demanding_alpine_hiking: 'T5 · Challenging',
  difficult_alpine_hiking: 'T6 · Difficult',
};

function cardinalFromBearing(lonA: number, latA: number, lonB: number, latB: number): string {
  const angle = ((Math.atan2(lonA - lonB, latA - latB) * 180) / Math.PI + 360) % 360;
  const dirs = ['North', 'NE', 'East', 'SE', 'South', 'SW', 'West', 'NW'];
  return dirs[Math.round(angle / 45) % 8];
}

/**
 * Snap coordinates within ~15m using a quantized spatial grid (~0.00014 deg)
 * and build a connected trail graph for Dijkstra Trailhead -> Summit stitching.
 */
export function buildStitchedRoutes(
  ways: readonly OsmWaySegment[],
  summitLat: number,
  summitLon: number,
  maxRoutes = 8
): HikingRoute[] {
  if (ways.length === 0) return [];

  const SNAP_DEG = 0.00015; // ~15m
  const nodeMap = new Map<string, number>();
  const nodeCoords: Array<[number, number]> = [];
  const adj: GraphEdge[][] = [];

  const getOrCreateNode = (coord: [number, number]): number => {
    const qLon = Math.round(coord[0] / SNAP_DEG);
    const qLat = Math.round(coord[1] / SNAP_DEG);
    const key = `${qLon}:${qLat}`;
    const existing = nodeMap.get(key);
    if (existing !== undefined) return existing;

    const id = nodeCoords.length;
    nodeMap.set(key, id);
    nodeCoords.push(coord);
    adj.push([]);
    return id;
  };

  for (const way of ways) {
    if (way.coords.length < 2) continue;
    // Add edges between consecutive snapped nodes along the way (or sub-segments)
    let prevNode = getOrCreateNode(way.coords[0]);
    let segCoords: Array<[number, number]> = [way.coords[0]];

    for (let i = 1; i < way.coords.length; i++) {
      const pt = way.coords[i];
      segCoords.push(pt);
      const qLon = Math.round(pt[0] / SNAP_DEG);
      const qLat = Math.round(pt[1] / SNAP_DEG);
      const isExistingJunction = nodeMap.has(`${qLon}:${qLat}`);
      const isLast = i === way.coords.length - 1;

      if (isExistingJunction || isLast) {
        const nextNode = getOrCreateNode(pt);
        if (nextNode !== prevNode) {
          let distKm = 0;
          for (let k = 1; k < segCoords.length; k++) {
            distKm += haversineKm(segCoords[k - 1], segCoords[k]);
          }
          if (distKm > 0.005) {
            adj[prevNode].push({
              to: nextNode,
              distKm,
              name: way.name,
              sacScale: way.sacScale,
              coords: segCoords,
            });
            adj[nextNode].push({
              to: prevNode,
              distKm,
              name: way.name,
              sacScale: way.sacScale,
              coords: [...segCoords].reverse(),
            });
          }
        }
        prevNode = nextNode;
        segCoords = [pt];
      }
    }
  }

  if (nodeCoords.length === 0) return [];

  // 1. Find Summit Node (closest trail node within 650m of summit)
  let summitNode = -1;
  let bestSummitDist = 0.65; // km
  for (let i = 0; i < nodeCoords.length; i++) {
    if (adj[i].length === 0) continue;
    const d = haversineKm(nodeCoords[i], [summitLon, summitLat]);
    if (d < bestSummitDist) {
      bestSummitDist = d;
      summitNode = i;
    }
  }
  if (summitNode === -1) return [];

  // 2. Single-source Dijkstra from Summit Node outward to all reachable nodes
  const dist = new Float64Array(nodeCoords.length).fill(Infinity);
  const prevNodeArr = new Int32Array(nodeCoords.length).fill(-1);
  const prevEdgeArr: Array<GraphEdge | null> = new Array(nodeCoords.length).fill(null);
  const visited = new Uint8Array(nodeCoords.length);

  dist[summitNode] = 0;
  // Simple binary-heap-free priority queue (graph has < 4000 nodes)
  const queue: number[] = [summitNode];

  while (queue.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (dist[queue[i]] < dist[queue[minIdx]]) minIdx = i;
    }
    const u = queue[minIdx];
    queue[minIdx] = queue[queue.length - 1];
    queue.pop();

    if (visited[u]) continue;
    visited[u] = 1;

    for (const edge of adj[u]) {
      const v = edge.to;
      if (visited[v]) continue;
      const alt = dist[u] + edge.distKm;
      if (alt < dist[v]) {
        dist[v] = alt;
        prevNodeArr[v] = u;
        prevEdgeArr[v] = edge;
        queue.push(v);
      }
    }
  }

  // 3. Pick up to maxRoutes distinct Trailhead / Base Entry Nodes across 8 compass octants
  const octantBest = new Map<number, { node: number; score: number }>();

  for (let i = 0; i < nodeCoords.length; i++) {
    if (!Number.isFinite(dist[i]) || i === summitNode) continue;
    const dKm = dist[i];
    if (dKm < 0.5 || dKm > 16) continue;

    const pt = nodeCoords[i];
    const angle =
      ((Math.atan2(pt[0] - summitLon, pt[1] - summitLat) * 180) / Math.PI + 360) % 360;
    const octant = Math.floor(angle / 45) % 8; // 8 compass octants

    // Prefer endpoints (degree 1) at ~2-7km distance
    const isEndpointBonus = adj[i].length === 1 ? 2.5 : 0;
    const idealDistScore = 4 - Math.abs(dKm - 3.8);
    const score = isEndpointBonus + idealDistScore;

    const existing = octantBest.get(octant);
    if (!existing || score > existing.score) {
      octantBest.set(octant, { node: i, score });
    }
  }

  const candidates = Array.from(octantBest.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, maxRoutes);

  const routes: HikingRoute[] = [];
  const usedNames = new Set<string>();

  for (const cand of candidates) {
    // Reconstruct path from cand -> summitNode
    const stitchedCoords: Array<[number, number]> = [];
    const nameCounts = new Map<string, number>();
    let highestSac: string | undefined;

    let curr = cand.node;
    while (curr !== -1 && curr !== summitNode) {
      const edgeFromSummit = prevEdgeArr[curr];
      const nextTowardSummit = prevNodeArr[curr];
      if (!edgeFromSummit || nextTowardSummit === -1) break;

      // edgeFromSummit is oriented nextTowardSummit -> curr; reverse it for curr -> nextTowardSummit
      const seg = [...edgeFromSummit.coords].reverse();
      if (stitchedCoords.length === 0) {
        stitchedCoords.push(...seg);
      } else {
        stitchedCoords.push(...seg.slice(1));
      }

      if (edgeFromSummit.name) {
        nameCounts.set(
          edgeFromSummit.name,
          (nameCounts.get(edgeFromSummit.name) ?? 0) + edgeFromSummit.distKm
        );
      }
      if (edgeFromSummit.sacScale) {
        highestSac = edgeFromSummit.sacScale;
      }

      curr = nextTowardSummit;
    }

    if (stitchedCoords.length < 2) continue;

    // Pick dominant trail name
    let bestName = '';
    let bestNameDist = -1;
    for (const [nm, d] of nameCounts.entries()) {
      if (d > bestNameDist) {
        bestNameDist = d;
        bestName = nm;
      }
    }

    const startPt = stitchedCoords[0];
    const cardinal = cardinalFromBearing(startPt[0], startPt[1], summitLon, summitLat);
    let finalName = bestName || `${cardinal} Summit Ascent`;
    if (usedNames.has(finalName.toLowerCase())) {
      finalName = `${finalName} (${cardinal})`;
    }
    usedNames.add(finalName.toLowerCase());

    const distanceKm = Number(dist[cand.node].toFixed(1));
    const difficulty =
      highestSac && SAC_LABELS[highestSac] ? SAC_LABELS[highestSac] : 'Summit Trail';

    routes.push({
      id: `stitched-${cand.node}-${summitNode}`,
      name: finalName,
      trailhead: `${cardinal} Trailhead`,
      coordinates: stitchedCoords,
      distanceKm,
      elevationGainM: Math.round(distanceKm * 170),
      difficulty,
      sacScale: highestSac,
    });
  }

  return routes;
}
