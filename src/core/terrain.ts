import { CardinalAspect, LatLon, MountainSector, TelemetrySnapshot } from './types';
import { computeTrueFeelTempC } from './weather';

const EARTH_CIRCUMFERENCE_M = 40075016.686;
const MAX_MERCATOR_LAT = 85.05112878;
const CARDINALS: readonly CardinalAspect[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/**
 * Decode an AWS Terrarium RGB pixel into elevation in meters.
 * Spec: elevation = (R * 256 + G + B / 256) - 32768
 */
export function decodeTerrariumElevation(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

export interface TilePixelCoord {
  tileX: number;
  tileY: number;
  pixelX: number;
  pixelY: number;
}

/**
 * Project WGS84 lat/lon to Slippy Map tile coordinates and pixel offsets.
 */
export function latLonToTilePixel(
  lat: number,
  lon: number,
  zoom: number,
  tileSize = 256
): TilePixelCoord {
  const n = 2 ** zoom;
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const wrappedLon = ((((lon + 180) % 360) + 360) % 360) - 180;

  const xFloat = ((wrappedLon + 180) / 360) * n;
  const latRad = (clampedLat * Math.PI) / 180;
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const tileX = ((Math.floor(xFloat) % n) + n) % n;
  const tileY = Math.max(0, Math.min(n - 1, Math.floor(yFloat)));

  const pixelX = Math.max(
    0,
    Math.min(tileSize - 1, Math.floor((xFloat - Math.floor(xFloat)) * tileSize))
  );
  const pixelY = Math.max(
    0,
    Math.min(tileSize - 1, Math.floor((yFloat - Math.floor(yFloat)) * tileSize))
  );

  return { tileX, tileY, pixelX, pixelY };
}

/**
 * Compute Web Mercator ground resolution (meters per pixel) at a given latitude and zoom.
 */
export function groundResolutionMeters(lat: number, zoom: number, tileSize = 256): number {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  return (
    (EARTH_CIRCUMFERENCE_M * Math.cos((clampedLat * Math.PI) / 180)) /
    (tileSize * 2 ** zoom)
  );
}

/**
 * Convert a compass azimuth in degrees [0, 360) to an 8-point cardinal aspect.
 */
export function azimuthToCardinal(aspectDeg: number): CardinalAspect {
  const normalized = ((aspectDeg % 360) + 360) % 360;
  return CARDINALS[Math.round(normalized / 45) % 8];
}

const FULL_CARDINAL_NAMES: Record<CardinalAspect, string> = {
  N: 'NORTH',
  NE: 'NE',
  E: 'EAST',
  SE: 'SE',
  S: 'SOUTH',
  SW: 'SW',
  W: 'WEST',
  NW: 'NW',
};

/**
 * Format a dynamic terrain face subtitle from DEM slope and aspect.
 */
export function formatTerrainFaceSubtitle(
  slopeDeg: number,
  aspectCardinal: CardinalAspect
): string {
  const deg = Math.round(slopeDeg);
  if (slopeDeg < 8) {
    return `VALLEY FLOOR · ${deg}°`;
  }
  if (slopeDeg >= 30) {
    return `${FULL_CARDINAL_NAMES[aspectCardinal]} FACE · ${deg}°`;
  }
  return `${aspectCardinal} RIDGE / FLANK · ${deg}°`;
}

const EARTH_RADIUS_M = 6371000;

/**
 * Compute destination lat/lon from a start point, compass bearing (deg), and distance (m).
 */
export function offsetLatLon(
  lat: number,
  lon: number,
  bearingDeg: number,
  distanceMeters: number
): LatLon {
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const brng = (bearingDeg * Math.PI) / 180;
  const angDist = distanceMeters / EARTH_RADIUS_M;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angDist) +
      Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
      Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: (lat2 * 180) / Math.PI,
    lon: (lon2 * 180) / Math.PI,
  };
}

/**
 * Compute Haversine distance in kilometers between two [lon, lat] pairs.
 */
export function haversineKm(a: [number, number], b: [number, number]): number {
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const rLat1 = (lat1 * Math.PI) / 180;
  const rLat2 = (lat2 * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) ** 2;
  return (2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))) / 1000;
}

/**
 * Build a GeoJSON Polygon ring around a mountain summit.
 */
export function buildMassifRingCoords(
  lat: number,
  lon: number,
  radiusMeters = 1800,
  steps = 48
): Array<[number, number]> {
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 360;
    const pt = offsetLatLon(lat, lon, bearing, radiusMeters);
    ring.push([pt.lon, pt.lat]);
  }
  return ring;
}

/**
 * Build a directional wedge GeoJSON Polygon for N/E/S/W faces, or a tight crown for SUMMIT.
 */
export function buildSectorWedgeCoords(
  lat: number,
  lon: number,
  sector: MountainSector,
  outerRadiusM = 2300
): Array<[number, number]> {
  if (sector === 'SUMMIT') {
    return buildMassifRingCoords(lat, lon, 420, 32);
  }

  const centerBearingMap: Record<Exclude<MountainSector, 'SUMMIT'>, number> = {
    N: 0,
    E: 90,
    S: 180,
    W: 270,
  };
  const center = centerBearingMap[sector];
  const startAngle = center - 42;
  const endAngle = center + 42;
  const steps = 20;

  const coords: Array<[number, number]> = [[lon, lat]];
  for (let i = 0; i <= steps; i++) {
    const angle = startAngle + ((endAngle - startAngle) * i) / steps;
    const pt = offsetLatLon(lat, lon, angle, outerRadiusM);
    coords.push([pt.lon, pt.lat]);
  }
  coords.push([lon, lat]);
  return coords;
}

export function getSectorBearing(sector: MountainSector): number | null {
  switch (sector) {
    case 'N':
      return 0;
    case 'E':
      return 90;
    case 'S':
      return 180;
    case 'W':
      return 270;
    default:
      return null;
  }
}

export function formatSectorTitle(sector: MountainSector): string {
  switch (sector) {
    case 'SUMMIT':
      return 'Summit';
    case 'N':
      return 'North Face';
    case 'E':
      return 'East Face';
    case 'S':
      return 'South Face';
    case 'W':
      return 'West Face';
  }
}

/**
 * Compute local slope angle (degrees) and downhill aspect (degrees & cardinal)
 * from a row-major 3x3 North-up elevation grid in meters using Horn's method.
 *
 * Grid layout:
 * [0: NW, 1: N, 2: NE,
 *  3: W,  4: C, 5: E,
 *  6: SW, 7: S, 8: SE]
 */
export function computeSlopeAndAspect(
  grid3x3: readonly number[],
  cellSizeMeters: number
): { slopeDeg: number; aspectDeg: number; aspectCardinal: CardinalAspect } {
  if (grid3x3.length !== 9) {
    throw new Error(`Expected 9 elevation samples for 3x3 Horn grid, got ${grid3x3.length}`);
  }
  if (cellSizeMeters <= 0) {
    throw new Error(`cellSizeMeters must be positive, got ${cellSizeMeters}`);
  }

  const [z0, z1, z2, z3, , z5, z6, z7, z8] = grid3x3;

  const dzdx = (z2 + 2 * z5 + z8 - (z0 + 2 * z3 + z6)) / (8 * cellSizeMeters);
  const dzdy = (z6 + 2 * z7 + z8 - (z0 + 2 * z1 + z2)) / (8 * cellSizeMeters);

  const gradientMag = Math.hypot(dzdx, dzdy);
  if (gradientMag < 1e-9) {
    return { slopeDeg: 0, aspectDeg: 0, aspectCardinal: 'N' };
  }

  const slopeDeg = (Math.atan(gradientMag) * 180) / Math.PI;
  const rawAspectDeg = (Math.atan2(-dzdx, dzdy) * 180) / Math.PI;
  const aspectDeg = ((rawAspectDeg % 360) + 360) % 360;

  return {
    slopeDeg,
    aspectDeg,
    aspectCardinal: azimuthToCardinal(aspectDeg),
  };
}

/**
 * Deterministic Milestone 1 atmospheric, wind, radiation, and snowpack model.
 * Replaced by live Open-Meteo / HRDPS telemetry in Milestone 2.
 */
export function estimateMilestone1Telemetry(
  elevationM: number,
  slopeDeg: number,
  aspectDeg: number,
  lat: number
): TelemetrySnapshot {
  const clampedElev = Math.max(-100, elevationM);
  const lapseRateCPerKm = -6.5;
  const seaLevelTempC = 25.5 - 0.36 * Math.abs(lat);

  // Actual temperature & 0°C freezing level
  const actualTempC = seaLevelTempC + (clampedElev / 1000) * lapseRateCPerKm;
  const freezingLevelM = Math.max(0, Math.round((seaLevelTempC / 6.5) * 1000));

  // ISA barometric pressure (hPa)
  const pressureHpa =
    1013.25 * Math.pow(Math.max(0.1, 1 - 2.25577e-5 * clampedElev), 5.25588);

  // Moisture / humidity profile
  const relativeHumidityPct = Math.round(
    Math.max(25, Math.min(96, 54 + (clampedElev / 1000) * 6.5))
  );
  // Magnus approximation for dew point
  const a = 17.625;
  const b = 243.04;
  const alpha =
    Math.log(relativeHumidityPct / 100) + (a * actualTempC) / (b + actualTempC);
  const dewPointC = (b * alpha) / (a - alpha);

  // Wind & Exposure
  const windKph = Math.max(
    4,
    10 + Math.max(0, clampedElev / 1000) * 8.5 + Math.min(slopeDeg, 60) * 0.14
  );
  const gustKph = windKph * (1.35 + Math.min(slopeDeg, 50) * 0.004);
  const windDirDeg = Math.round(
    (((265 + Math.sin((aspectDeg * Math.PI) / 180) * 15) % 360) + 360) % 360
  );

  const idealSolarAzimuth = lat >= 0 ? 180 : 0;
  const solarAlignment = Math.cos(((aspectDeg - idealSolarAzimuth) * Math.PI) / 180);
  const slopeFactor = Math.min(1, slopeDeg / 35);
  const solarExposureFactor = Math.max(
    0.1,
    Math.min(1, 0.58 + solarAlignment * slopeFactor * 0.42)
  );

  let solarExposureLabel: TelemetrySnapshot['solarExposureLabel'] = 'GLANCING';
  if (slopeDeg < 5 || solarExposureFactor >= 0.72) {
    solarExposureLabel = 'DIRECT SUN';
  } else if (solarExposureFactor <= 0.38) {
    solarExposureLabel = 'SHADED';
  }

  const altitudeSolarBoost = 1 + Math.max(0, clampedElev / 1000) * 0.09;
  const directIrradianceWm2 = Math.round(620 * solarExposureFactor * altitudeSolarBoost);
  const diffuseIrradianceWm2 = Math.round(115 * (1 - 0.15 * solarExposureFactor));

  const trueFeelTempC = computeTrueFeelTempC({
    tempC: actualTempC,
    windKph,
    gustKph,
    directRadiationWm2: directIrradianceWm2,
    slopeDeg,
    aspectDeg,
    lat,
  });
  const windChillDeltaC = trueFeelTempC - actualTempC;
  const uvIndex = Number(
    Math.max(0.5, (4.2 + Math.max(0, clampedElev / 1000) * 0.85) * (0.45 + 0.55 * solarExposureFactor)).toFixed(1)
  );

  // Precipitation & Snowpack (Simulated M1)
  const precipProbPct = Math.round(
    Math.max(10, Math.min(88, 22 + Math.max(0, clampedElev / 1000) * 8.5))
  );
  const precip24hMm = Number(
    (Math.max(0, clampedElev / 1000) * 2.4 + (precipProbPct / 100) * 3.1).toFixed(1)
  );
  const snowLiquidRatio =
    actualTempC <= -10 ? 15 : actualTempC <= -2 ? 12 : actualTempC <= 1 ? 8 : 0;
  const snow24hCm = Number(((precip24hMm * snowLiquidRatio) / 10).toFixed(1));

  return {
    actualTempC,
    trueFeelTempC,
    freezingLevelM,
    lapseRateCPerKm,
    pressureHpa: Math.round(pressureHpa),
    dewPointC,
    relativeHumidityPct,
    windKph,
    gustKph,
    windDirDeg,
    windChillDeltaC,
    directIrradianceWm2,
    diffuseIrradianceWm2,
    solarExposureFactor,
    solarExposureLabel,
    uvIndex,
    precipProbPct,
    snowLiquidRatio,
    precip24hMm,
    snow24hCm,
    source: 'M1_SIMULATED',
  };
}
