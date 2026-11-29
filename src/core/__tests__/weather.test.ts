import { describe, expect, it } from 'vitest';
import {
  formatElevation,
  formatPrecip,
  formatSnowDepth,
  formatSnowfall,
  formatTemp,
  formatVisibility,
  formatWindValue,
  windUnitLabel,
} from '../units';
import {
  buildAltitudeLadder,
  classifyWindRelativeToFace,
  computeBarometricTrend,
  computeTrueFeelTempC,
  describeWmoCode,
  interpolateAtElevation,
  PressureLevelInput,
} from '../weather';

const SAMPLE_LEVELS: PressureLevelInput[] = [
  { pressureHpa: 850, geopotentialHeightM: 1450, tempC: 2.0, windKph: 20, windDirDeg: 250 },
  { pressureHpa: 700, geopotentialHeightM: 3000, tempC: -8.0, windKph: 38, windDirDeg: 265 },
  { pressureHpa: 600, geopotentialHeightM: 4200, tempC: -17.0, windKph: 52, windDirDeg: 270 },
  { pressureHpa: 500, geopotentialHeightM: 5570, tempC: -28.0, windKph: 70, windDirDeg: 275 },
];

describe('Pressure-level interpolation & above-500hPa extrapolation', () => {
  it('interpolates between pressure levels at Mont Blanc (4,808m) without falling back', () => {
    const res = interpolateAtElevation(SAMPLE_LEVELS, 4808, 999, 999, 0);
    expect(Number.isFinite(res.tempC)).toBe(true);
    expect(res.tempC).toBeLessThan(-17);
    expect(res.tempC).toBeGreaterThan(-28);
    expect(res.windKph).toBeGreaterThan(52);
    expect(res.windKph).toBeLessThan(70);
  });

  it('extrapolates safely above 500hPa for Mount Everest (8,848m) using upper-level lapse rate', () => {
    // 600hPa (4200m, -17C) to 500hPa (5570m, -28C) => lapse = 11 / 1.37 = 8.03 C/km
    const res = interpolateAtElevation(SAMPLE_LEVELS, 8848, 0, 0, 0);
    expect(Number.isFinite(res.tempC)).toBe(true);
    expect(Number.isFinite(res.windKph)).toBe(true);
    expect(res.tempC).toBeLessThan(-50);
    expect(res.windKph).toBeGreaterThan(70);
  });

  it('extrapolates safely below 850hPa (1,200m) without NaN', () => {
    const res = interpolateAtElevation(SAMPLE_LEVELS, 1200, 0, 0, 0);
    expect(Number.isFinite(res.tempC)).toBe(true);
    expect(res.tempC).toBeGreaterThan(2.0);
    expect(res.windKph).toBeLessThanOrEqual(20);
  });

  it('builds a 3-tier altitude ladder using pressure levels and freezing level', () => {
    const ladder = buildAltitudeLadder(4808, -22, 55, 270, 1400, SAMPLE_LEVELS);
    expect(ladder).toHaveLength(3);
    expect(ladder[0].label).toBe('Summit');
    expect(ladder[0].precipPhase).toBe('Snow');
    expect(ladder[2].elevationM).toBeLessThan(ladder[1].elevationM);
  });
});

describe('TrueFeel wind chill & aspect solar offset', () => {
  it('applies NWS wind chill when temp <= 10C and wind > 4.8 km/h and blends gusts', () => {
    const calm = computeTrueFeelTempC({
      tempC: -10,
      windKph: 3,
      gustKph: 3,
      directRadiationWm2: 0,
      slopeDeg: 0,
      aspectDeg: 0,
      lat: 45,
    });
    const windy = computeTrueFeelTempC({
      tempC: -10,
      windKph: 40,
      gustKph: 70,
      directRadiationWm2: 0,
      slopeDeg: 0,
      aspectDeg: 0,
      lat: 45,
    });
    expect(calm).toBeCloseTo(-10, 1);
    expect(windy).toBeLessThan(-20);
  });

  it('makes a sunny South face measurably warmer than a shaded North face in Northern Hemisphere', () => {
    const southFace = computeTrueFeelTempC({
      tempC: -8,
      windKph: 25,
      gustKph: 35,
      directRadiationWm2: 720,
      slopeDeg: 35,
      aspectDeg: 180,
      lat: 45.8,
    });
    const northFace = computeTrueFeelTempC({
      tempC: -8,
      windKph: 25,
      gustKph: 35,
      directRadiationWm2: 720,
      slopeDeg: 35,
      aspectDeg: 0,
      lat: 45.8,
    });
    expect(southFace - northFace).toBeGreaterThan(3);
  });
});

describe('WMO mapping, wind/barometer helpers, and Weather Station unit conversions', () => {
  it('maps WMO codes to monochrome line glyphs and alpine labels', () => {
    expect(describeWmoCode(0, true)).toEqual({ label: 'Clear', glyph: 'sun' });
    expect(describeWmoCode(0, false)).toEqual({ label: 'Clear', glyph: 'moon' });
    expect(describeWmoCode(48)).toEqual({ label: 'Rime Fog', glyph: 'fog' });
    expect(describeWmoCode(75)).toEqual({ label: 'Heavy Snow', glyph: 'snow' });
    expect(describeWmoCode(95)).toEqual({ label: 'Convective Squall', glyph: 'storm' });
  });

  it('classifies wind relative to mountain face aspect and barometric trends', () => {
    expect(classifyWindRelativeToFace(270, 275)).toBe('Headwind (Windward)');
    expect(classifyWindRelativeToFace(270, 90)).toBe('Leeward (Sheltered)');
    expect(classifyWindRelativeToFace(270, 180)).toBe('Crosswind');
    expect(computeBarometricTrend([1010, 1011, 1012, 1014], 3)).toBe('Rising');
    expect(computeBarometricTrend([1015, 1014, 1013, 1012], 3)).toBe('Falling');
    expect(computeBarometricTrend([1012, 1012, 1012.3, 1012.5], 3)).toBe('Steady');
  });

  it('converts temperature, elevation, wind, visibility, snow depth, and precip cleanly', () => {
    expect(formatTemp(0, 'C')).toBe('0°C');
    expect(formatTemp(0, 'F')).toBe('32°F');
    expect(formatElevation(3000, 'm')).toBe('3,000m');
    expect(formatElevation(3000, 'ft')).toBe('9,843ft');
    expect(formatWindValue(100, 'mph')).toBe(62);
    expect(windUnitLabel('mph')).toBe('mph');
    expect(formatVisibility(10000, 'kmh')).toBe('10.0 km');
    expect(formatVisibility(10000, 'mph')).toBe('6.2 mi');
    expect(formatSnowDepth(254, 'm')).toBe('254 cm');
    expect(formatSnowDepth(254, 'ft')).toBe('100 in');
    expect(formatSnowfall(25.4, 'ft')).toBe('10.0 in');
    expect(formatPrecip(25.4, 'ft')).toBe('1.00 in');
  });
});
