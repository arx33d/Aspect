import mlcontour from 'maplibre-contour';
import {
  computeSlopeAndAspect,
  estimateMilestone1Telemetry,
  groundResolutionMeters,
  latLonToTilePixel,
} from '../core/terrain';
import { TelemetrySnapshot, TerrainSample } from '../core/types';

export const TERRARIUM_TILE_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

export const sharedDemSource = new mlcontour.DemSource({
  url: TERRARIUM_TILE_URL,
  encoding: 'terrarium',
  maxzoom: 15,
  minzoom: 0,
  cacheSize: 128,
  timeoutMs: 12000,
  worker: true,
});

const SAMPLE_ZOOM = 13;
const TILE_SIZE = 256;

interface DemTileLike {
  width: number;
  height: number;
  data: Float32Array;
}

const tilePromiseCache = new Map<string, Promise<DemTileLike>>();

function fetchDemTileCached(z: number, x: number, y: number): Promise<DemTileLike> {
  const n = 2 ** z;
  const wrappedX = ((x % n) + n) % n;
  const clampedY = Math.max(0, Math.min(n - 1, y));
  const key = `${z}/${wrappedX}/${clampedY}`;

  const existing = tilePromiseCache.get(key);
  if (existing) return existing;

  const promise = sharedDemSource.getDemTile(z, wrappedX, clampedY).catch((err) => {
    tilePromiseCache.delete(key);
    throw err;
  });

  if (tilePromiseCache.size > 128) {
    const oldestKey = tilePromiseCache.keys().next().value;
    if (oldestKey) tilePromiseCache.delete(oldestKey);
  }
  tilePromiseCache.set(key, promise);
  return promise;
}

async function readElevationPixel(
  z: number,
  tileX: number,
  tileY: number,
  px: number,
  py: number
): Promise<number> {
  let targetTileX = tileX;
  let targetTileY = tileY;
  let targetPx = px;
  let targetPy = py;

  if (targetPx < 0) {
    targetTileX -= 1;
    targetPx += TILE_SIZE;
  } else if (targetPx >= TILE_SIZE) {
    targetTileX += 1;
    targetPx -= TILE_SIZE;
  }

  if (targetPy < 0) {
    targetTileY -= 1;
    targetPy += TILE_SIZE;
  } else if (targetPy >= TILE_SIZE) {
    targetTileY += 1;
    targetPy -= TILE_SIZE;
  }

  const tile = await fetchDemTileCached(z, targetTileX, targetTileY);
  const clampedX = Math.max(0, Math.min(tile.width - 1, targetPx));
  const clampedY = Math.max(0, Math.min(tile.height - 1, targetPy));
  return tile.data[clampedY * tile.width + clampedX];
}

/**
 * Sample exact DEM elevation and Horn 3x3 slope/aspect at any global lat/lon.
 */
export async function sampleTerrainAt(
  lat: number,
  lon: number,
  zoom = SAMPLE_ZOOM
): Promise<{ terrain: TerrainSample; telemetry: TelemetrySnapshot }> {
  const { tileX, tileY, pixelX, pixelY } = latLonToTilePixel(lat, lon, zoom, TILE_SIZE);

  // Sample row-major 3x3 neighborhood across tile boundaries if needed
  const offsets: Array<[number, number]> = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0],  [0, 0],  [1, 0],
    [-1, 1],  [0, 1],  [1, 1],
  ];

  const grid3x3 = await Promise.all(
    offsets.map(([dx, dy]) =>
      readElevationPixel(zoom, tileX, tileY, pixelX + dx, pixelY + dy)
    )
  );

  const elevationM = grid3x3[4];
  const cellSizeMeters = groundResolutionMeters(lat, zoom, TILE_SIZE);
  const { slopeDeg, aspectDeg, aspectCardinal } = computeSlopeAndAspect(
    grid3x3,
    cellSizeMeters
  );

  const terrain: TerrainSample = {
    elevationM,
    slopeDeg,
    aspectDeg,
    aspectCardinal,
  };

  const telemetry = estimateMilestone1Telemetry(elevationM, slopeDeg, aspectDeg, lat);

  return { terrain, telemetry };
}
