import { PressureLevelInput } from '../core/weather';

export interface HourlyWeatherPoint {
  time: string;
  isDay: boolean;
  weatherCode: number;
  tempC: number;
  apparentTempC: number;
  dewPointC: number;
  relativeHumidityPct: number;
  precipProbPct: number;
  precipMm: number;
  rainMm: number;
  snowfallCm: number;
  snowDepthM: number;
  pressureMslHpa: number;
  surfacePressureHpa: number;
  cloudCoverPct: number;
  cloudLowPct: number;
  cloudMidPct: number;
  cloudHighPct: number;
  visibilityM: number;
  windKph: number;
  gustKph: number;
  windDirDeg: number;
  uvIndex: number;
  directRadiationWm2: number;
  diffuseRadiationWm2: number;
  freezingLevelM: number;
  capeJkg: number;
  pressureLevels: PressureLevelInput[];
}

export interface DailyWeatherPoint {
  date: string;
  dayLabel: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  apparentMaxC: number;
  apparentMinC: number;
  sunrise: string;
  sunset: string;
  uvIndexMax: number;
  precipSumMm: number;
  snowfallSumCm: number;
  precipProbMaxPct: number;
  windMaxKph: number;
  gustMaxKph: number;
  dominantWindDirDeg: number;
  hourly3h: HourlyWeatherPoint[];
}

export interface FullWeatherForecast {
  elevationUsedM: number;
  timezone: string;
  currentIndex: number;
  hourly: HourlyWeatherPoint[];
  daily: DailyWeatherPoint[];
}

const forecastCache = new Map<string, FullWeatherForecast>();

const HOURLY_VARS = [
  'temperature_2m',
  'apparent_temperature',
  'dew_point_2m',
  'relative_humidity_2m',
  'precipitation_probability',
  'precipitation',
  'rain',
  'snowfall',
  'snow_depth',
  'weather_code',
  'pressure_msl',
  'surface_pressure',
  'cloud_cover',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'visibility',
  'wind_speed_10m',
  'wind_gusts_10m',
  'wind_direction_10m',
  'uv_index',
  'direct_radiation',
  'diffuse_radiation',
  'freezing_level_height',
  'cape',
  'is_day',
  'temperature_850hPa',
  'temperature_700hPa',
  'temperature_600hPa',
  'temperature_500hPa',
  'wind_speed_850hPa',
  'wind_speed_700hPa',
  'wind_speed_600hPa',
  'wind_speed_500hPa',
  'wind_direction_850hPa',
  'wind_direction_700hPa',
  'wind_direction_600hPa',
  'wind_direction_500hPa',
  'geopotential_height_850hPa',
  'geopotential_height_700hPa',
  'geopotential_height_600hPa',
  'geopotential_height_500hPa',
].join(',');

const DAILY_VARS = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'apparent_temperature_max',
  'apparent_temperature_min',
  'sunrise',
  'sunset',
  'uv_index_max',
  'precipitation_sum',
  'snowfall_sum',
  'precipitation_probability_max',
  'wind_speed_10m_max',
  'wind_gusts_10m_max',
  'wind_direction_10m_dominant',
].join(',');

function numAt(arr: unknown, idx: number, fallback = 0): number {
  if (!Array.isArray(arr)) return fallback;
  const v = arr[idx];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function formatDayLabel(dateStr: string, idx: number): string {
  if (idx === 0) return 'Today';
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString('en-US', { weekday: 'short' });
}

export async function fetchOpenMeteoForecast(
  lat: number,
  lon: number,
  elevationM: number,
  signal?: AbortSignal
): Promise<FullWeatherForecast> {
  const roundedElev = Math.round(elevationM);
  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)},${roundedElev}`;
  const cached = forecastCache.get(cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    elevation: String(roundedElev),
    models: 'best_match',
    forecast_days: '7',
    timezone: 'auto',
    wind_speed_unit: 'kmh',
    hourly: HOURLY_VARS,
    daily: DAILY_VARS,
  });

  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }

  const raw = (await res.json()) as {
    elevation?: number;
    timezone?: string;
    utc_offset_seconds?: number;
    hourly?: Record<string, unknown>;
    daily?: Record<string, unknown>;
  };

  const h = raw.hourly ?? {};
  const times = (Array.isArray(h.time) ? h.time : []) as string[];

  const hourly: HourlyWeatherPoint[] = times.map((time, i) => ({
    time,
    isDay: numAt(h.is_day, i, 1) === 1,
    weatherCode: numAt(h.weather_code, i, 0),
    tempC: numAt(h.temperature_2m, i),
    apparentTempC: numAt(h.apparent_temperature, i),
    dewPointC: numAt(h.dew_point_2m, i),
    relativeHumidityPct: numAt(h.relative_humidity_2m, i, 50),
    precipProbPct: numAt(h.precipitation_probability, i),
    precipMm: numAt(h.precipitation, i),
    rainMm: numAt(h.rain, i),
    snowfallCm: numAt(h.snowfall, i),
    snowDepthM: numAt(h.snow_depth, i),
    pressureMslHpa: numAt(h.pressure_msl, i, 1013),
    surfacePressureHpa: numAt(h.surface_pressure, i, 700),
    cloudCoverPct: numAt(h.cloud_cover, i),
    cloudLowPct: numAt(h.cloud_cover_low, i),
    cloudMidPct: numAt(h.cloud_cover_mid, i),
    cloudHighPct: numAt(h.cloud_cover_high, i),
    visibilityM: numAt(h.visibility, i, 24000),
    windKph: numAt(h.wind_speed_10m, i),
    gustKph: numAt(h.wind_gusts_10m, i),
    windDirDeg: numAt(h.wind_direction_10m, i),
    uvIndex: numAt(h.uv_index, i),
    directRadiationWm2: numAt(h.direct_radiation, i),
    diffuseRadiationWm2: numAt(h.diffuse_radiation, i),
    freezingLevelM: numAt(h.freezing_level_height, i, 1500),
    capeJkg: numAt(h.cape, i),
    pressureLevels: [
      {
        pressureHpa: 850,
        geopotentialHeightM: numAt(h.geopotential_height_850hPa, i, 1450),
        tempC: numAt(h.temperature_850hPa, i),
        windKph: numAt(h.wind_speed_850hPa, i),
        windDirDeg: numAt(h.wind_direction_850hPa, i),
      },
      {
        pressureHpa: 700,
        geopotentialHeightM: numAt(h.geopotential_height_700hPa, i, 3000),
        tempC: numAt(h.temperature_700hPa, i),
        windKph: numAt(h.wind_speed_700hPa, i),
        windDirDeg: numAt(h.wind_direction_700hPa, i),
      },
      {
        pressureHpa: 600,
        geopotentialHeightM: numAt(h.geopotential_height_600hPa, i, 4200),
        tempC: numAt(h.temperature_600hPa, i),
        windKph: numAt(h.wind_speed_600hPa, i),
        windDirDeg: numAt(h.wind_direction_600hPa, i),
      },
      {
        pressureHpa: 500,
        geopotentialHeightM: numAt(h.geopotential_height_500hPa, i, 5570),
        tempC: numAt(h.temperature_500hPa, i),
        windKph: numAt(h.wind_speed_500hPa, i),
        windDirDeg: numAt(h.wind_direction_500hPa, i),
      },
    ],
  }));

  // Determine current hour index in mountain's local timezone
  const offsetSec = raw.utc_offset_seconds ?? 0;
  const localNowIso = new Date(Date.now() + offsetSec * 1000).toISOString().slice(0, 13);
  let currentIndex = hourly.findIndex((pt) => pt.time.startsWith(localNowIso));
  if (currentIndex === -1) currentIndex = 0;

  const d = raw.daily ?? {};
  const dTimes = (Array.isArray(d.time) ? d.time : []) as string[];
  const sunrises = (Array.isArray(d.sunrise) ? d.sunrise : []) as string[];
  const sunsets = (Array.isArray(d.sunset) ? d.sunset : []) as string[];

  const daily: DailyWeatherPoint[] = dTimes.map((date, idx) => {
    const dayHours = hourly.filter((pt) => pt.time.startsWith(date));
    const hourly3h = dayHours.filter((_, hIdx) => hIdx % 3 === 0);
    return {
      date,
      dayLabel: formatDayLabel(date, idx),
      weatherCode: numAt(d.weather_code, idx, 0),
      tempMaxC: numAt(d.temperature_2m_max, idx),
      tempMinC: numAt(d.temperature_2m_min, idx),
      apparentMaxC: numAt(d.apparent_temperature_max, idx),
      apparentMinC: numAt(d.apparent_temperature_min, idx),
      sunrise: sunrises[idx] ?? `${date}T06:30`,
      sunset: sunsets[idx] ?? `${date}T17:30`,
      uvIndexMax: numAt(d.uv_index_max, idx),
      precipSumMm: numAt(d.precipitation_sum, idx),
      snowfallSumCm: numAt(d.snowfall_sum, idx),
      precipProbMaxPct: numAt(d.precipitation_probability_max, idx),
      windMaxKph: numAt(d.wind_speed_10m_max, idx),
      gustMaxKph: numAt(d.wind_gusts_10m_max, idx),
      dominantWindDirDeg: numAt(d.wind_direction_10m_dominant, idx),
      hourly3h,
    };
  });

  const result: FullWeatherForecast = {
    elevationUsedM: raw.elevation ?? roundedElev,
    timezone: raw.timezone ?? 'UTC',
    currentIndex,
    hourly,
    daily,
  };

  forecastCache.set(cacheKey, result);
  return result;
}
