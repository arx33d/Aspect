export interface LatLon {
  lat: number;
  lon: number;
}

export type CardinalAspect = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export type MountainSector = 'SUMMIT' | 'N' | 'E' | 'S' | 'W';

export type TerrainOverlayMode = 'standard' | 'slope' | 'aspect';

export interface TerrainSample {
  elevationM: number;
  slopeDeg: number;
  aspectDeg: number;
  aspectCardinal: CardinalAspect;
}

export interface TelemetrySnapshot {
  actualTempC: number;
  trueFeelTempC: number;
  freezingLevelM: number;
  lapseRateCPerKm: number;
  pressureHpa: number;
  dewPointC: number;
  relativeHumidityPct: number;
  windKph: number;
  gustKph: number;
  windDirDeg: number;
  windChillDeltaC: number;
  directIrradianceWm2: number;
  diffuseIrradianceWm2: number;
  solarExposureFactor: number;
  solarExposureLabel: 'DIRECT SUN' | 'GLANCING' | 'SHADED';
  uvIndex: number;
  precipProbPct: number;
  snowLiquidRatio: number;
  precip24hMm: number;
  snow24hCm: number;
  source: 'M1_SIMULATED';
}

export interface SelectedMountain {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  summitElevationM: number;
}

export interface SectorSample {
  sector: MountainSector;
  lat: number;
  lon: number;
  terrain: TerrainSample;
  telemetry: TelemetrySnapshot;
}

export type WaypointKind = 'base_camp' | 'high_camp' | 'hut' | 'col' | 'summit';

export interface MountainWaypoint {
  id: string;
  name: string;
  kind: WaypointKind;
  badge: string;
  lat: number;
  lon: number;
  elevationM: number;
}

export interface HikingRoute {
  id: string;
  name: string;
  trailhead: string;
  coordinates: Array<[number, number]>; // [lon, lat]
  distanceKm: number;
  elevationGainM: number;
  difficulty: string;
  sacScale?: string;
  osmTags?: Record<string, string>;
}

export interface RouteProfilePoint {
  index: number;
  distanceKm: number;
  lat: number;
  lon: number;
  elevationM: number;
  actualTempC: number;
  trueFeelTempC: number;
  windKph: number;
  slopeDeg: number;
  terrain: TerrainSample;
  telemetry: TelemetrySnapshot;
}

export interface UnitPrefs {
  temp: 'C' | 'F';
  elev: 'm' | 'ft';
  wind: 'kmh' | 'mph';
}

export interface SearchResult {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  osmKey?: string;
  osmValue?: string;
  isCoordinate?: boolean;
}
