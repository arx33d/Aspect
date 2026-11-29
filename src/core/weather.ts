export type WeatherGlyphKind =
  | 'sun'
  | 'moon'
  | 'partly-cloudy'
  | 'cloud'
  | 'fog'
  | 'rain'
  | 'sleet'
  | 'snow'
  | 'storm';

export interface WmoDescription {
  label: string;
  glyph: WeatherGlyphKind;
}

export function describeWmoCode(code: number, isDay = true): WmoDescription {
  if (code === 0) {
    return { label: 'Clear', glyph: isDay ? 'sun' : 'moon' };
  }
  if (code === 1 || code === 2) {
    return { label: 'Partly Cloudy', glyph: 'partly-cloudy' };
  }
  if (code === 3) {
    return { label: 'Overcast', glyph: 'cloud' };
  }
  if (code === 45 || code === 48) {
    return { label: code === 48 ? 'Rime Fog' : 'Fog', glyph: 'fog' };
  }
  if (code === 51 || code === 53 || code === 55) {
    return { label: 'Drizzle', glyph: 'rain' };
  }
  if (code === 56 || code === 57) {
    return { label: 'Freezing Drizzle', glyph: 'sleet' };
  }
  if (code === 61 || code === 63 || code === 65) {
    return { label: code === 65 ? 'Heavy Rain' : 'Rain', glyph: 'rain' };
  }
  if (code === 66 || code === 67) {
    return { label: 'Freezing Rain', glyph: 'sleet' };
  }
  if (code === 71 || code === 73 || code === 75 || code === 77) {
    return { label: code === 75 ? 'Heavy Snow' : 'Snow', glyph: 'snow' };
  }
  if (code === 80 || code === 81 || code === 82) {
    return { label: 'Rain Showers', glyph: 'rain' };
  }
  if (code === 85 || code === 86) {
    return { label: 'Snow Showers', glyph: 'snow' };
  }
  if (code >= 95) {
    return { label: 'Convective Squall', glyph: 'storm' };
  }
  return { label: 'Cloudy', glyph: 'cloud' };
}

export interface PressureLevelInput {
  pressureHpa: number;
  geopotentialHeightM: number;
  tempC: number;
  windKph: number;
  windDirDeg: number;
}

export interface AltitudeLadderRow {
  label: 'Summit' | 'Mid-Mountain' | 'Valley Base';
  elevationM: number;
  tempC: number;
  windKph: number;
  windDirDeg: number;
  precipPhase: 'Snow' | 'Mix' | 'Rain';
}

export function interpolateAtElevation(
  levels: readonly PressureLevelInput[],
  targetElevM: number,
  fallbackTempC: number,
  fallbackWindKph: number,
  fallbackWindDir: number
): { tempC: number; windKph: number; windDirDeg: number } {
  const valid = levels
    .filter(
      (l) =>
        Number.isFinite(l.geopotentialHeightM) &&
        Number.isFinite(l.tempC) &&
        Number.isFinite(l.windKph)
    )
    .sort((a, b) => a.geopotentialHeightM - b.geopotentialHeightM);

  if (valid.length === 0) {
    return { tempC: fallbackTempC, windKph: fallbackWindKph, windDirDeg: fallbackWindDir };
  }

  if (targetElevM <= valid[0].geopotentialHeightM) {
    const bot = valid[0];
    const dKm = (bot.geopotentialHeightM - targetElevM) / 1000;
    let lowerLapseCPerKm = 6.5;
    if (valid.length >= 2) {
      const next = valid[1];
      const spanKm = (next.geopotentialHeightM - bot.geopotentialHeightM) / 1000;
      if (spanKm > 0.2) {
        lowerLapseCPerKm = Math.max(4.0, Math.min(9.8, (bot.tempC - next.tempC) / spanKm));
      }
    }
    return {
      tempC: bot.tempC + dKm * lowerLapseCPerKm,
      windKph: Math.max(4, bot.windKph * (1 - Math.min(0.45, dKm * 0.15))),
      windDirDeg: bot.windDirDeg,
    };
  }

  if (targetElevM >= valid[valid.length - 1].geopotentialHeightM) {
    const top = valid[valid.length - 1];
    const dKm = (targetElevM - top.geopotentialHeightM) / 1000;
    // Extrapolate using the actual upper-level lapse rate (e.g., 600hPa -> 500hPa)
    let upperLapseCPerKm = 6.5;
    let upperWindRatePerKm = 0.12;
    if (valid.length >= 2) {
      const prev = valid[valid.length - 2];
      const spanKm = (top.geopotentialHeightM - prev.geopotentialHeightM) / 1000;
      if (spanKm > 0.2) {
        upperLapseCPerKm = Math.max(4.0, Math.min(9.8, (prev.tempC - top.tempC) / spanKm));
        if (prev.windKph > 1) {
          const rawWindRatio = (top.windKph - prev.windKph) / (prev.windKph * spanKm);
          upperWindRatePerKm = Math.max(0, Math.min(0.25, rawWindRatio));
        }
      }
    }
    return {
      tempC: top.tempC - dKm * upperLapseCPerKm,
      windKph: top.windKph * (1 + Math.min(0.65, dKm * upperWindRatePerKm)),
      windDirDeg: top.windDirDeg,
    };
  }

  for (let i = 1; i < valid.length; i++) {
    const lo = valid[i - 1];
    const hi = valid[i];
    if (targetElevM <= hi.geopotentialHeightM) {
      const span = Math.max(1, hi.geopotentialHeightM - lo.geopotentialHeightM);
      const t = (targetElevM - lo.geopotentialHeightM) / span;
      return {
        tempC: lo.tempC + (hi.tempC - lo.tempC) * t,
        windKph: lo.windKph + (hi.windKph - lo.windKph) * t,
        windDirDeg: Math.round(t < 0.5 ? lo.windDirDeg : hi.windDirDeg),
      };
    }
  }

  return { tempC: fallbackTempC, windKph: fallbackWindKph, windDirDeg: fallbackWindDir };
}

/**
 * Compute alpine TrueFeel temperature using Environment Canada / NWS wind chill,
 * sustained + gust blending, and aspect-adjusted solar irradiance.
 */
export function computeTrueFeelTempC(params: {
  tempC: number;
  windKph: number;
  gustKph: number;
  directRadiationWm2: number;
  slopeDeg: number;
  aspectDeg: number;
  lat: number;
}): number {
  const { tempC, windKph, gustKph, directRadiationWm2, slopeDeg, aspectDeg, lat } = params;
  const effectiveWindKph = Math.max(windKph, windKph * 0.75 + gustKph * 0.25);

  let feelsLikeC = tempC;
  if (tempC <= 10 && effectiveWindKph > 4.8) {
    const vPow = effectiveWindKph ** 0.16;
    feelsLikeC =
      13.12 + 0.6215 * tempC - 11.37 * vPow + 0.3965 * tempC * vPow;
  }

  const idealSolarAzimuth = lat >= 0 ? 180 : 0;
  const solarAlignment = Math.cos(((aspectDeg - idealSolarAzimuth) * Math.PI) / 180);
  const slopeFactor = Math.min(1, slopeDeg / 35);
  const irradianceScale = Math.max(0, Math.min(1.5, directRadiationWm2 / 600));
  const solarOffsetC = solarAlignment * slopeFactor * irradianceScale * 2.2;

  return feelsLikeC + solarOffsetC;
}

export function buildAltitudeLadder(
  summitElevM: number,
  summitTempC: number,
  summitWindKph: number,
  summitWindDirDeg: number,
  freezingLevelM: number,
  pressureLevels: readonly PressureLevelInput[]
): AltitudeLadderRow[] {
  const valleyElevM = Math.max(100, Math.round(summitElevM * 0.35));
  const midElevM = Math.round((summitElevM + valleyElevM) / 2);

  const mid = interpolateAtElevation(
    pressureLevels,
    midElevM,
    summitTempC + ((summitElevM - midElevM) / 1000) * 6.5,
    summitWindKph * 0.78,
    summitWindDirDeg
  );
  const valley = interpolateAtElevation(
    pressureLevels,
    valleyElevM,
    summitTempC + ((summitElevM - valleyElevM) / 1000) * 6.5,
    summitWindKph * 0.55,
    summitWindDirDeg
  );

  const phaseFor = (elevM: number, tempC: number): 'Snow' | 'Mix' | 'Rain' => {
    if (elevM >= freezingLevelM + 150 || tempC <= 0) return 'Snow';
    if (elevM >= freezingLevelM - 200 || tempC <= 2.5) return 'Mix';
    return 'Rain';
  };

  return [
    {
      label: 'Summit',
      elevationM: Math.round(summitElevM),
      tempC: summitTempC,
      windKph: summitWindKph,
      windDirDeg: summitWindDirDeg,
      precipPhase: phaseFor(summitElevM, summitTempC),
    },
    {
      label: 'Mid-Mountain',
      elevationM: midElevM,
      tempC: mid.tempC,
      windKph: mid.windKph,
      windDirDeg: mid.windDirDeg,
      precipPhase: phaseFor(midElevM, mid.tempC),
    },
    {
      label: 'Valley Base',
      elevationM: valleyElevM,
      tempC: valley.tempC,
      windKph: valley.windKph,
      windDirDeg: valley.windDirDeg,
      precipPhase: phaseFor(valleyElevM, valley.tempC),
    },
  ];
}

export function classifyWindRelativeToFace(
  windDirDeg: number,
  faceAspectDeg: number
): 'Headwind (Windward)' | 'Crosswind' | 'Leeward (Sheltered)' {
  const diff = Math.abs((((windDirDeg - faceAspectDeg) % 360) + 540) % 360 - 180);
  if (diff <= 45) return 'Headwind (Windward)';
  if (diff >= 135) return 'Leeward (Sheltered)';
  return 'Crosswind';
}

export function computeBarometricTrend(
  pressuresHpa: readonly number[],
  currentIdx: number
): 'Rising' | 'Steady' | 'Falling' {
  if (pressuresHpa.length === 0 || currentIdx <= 0) return 'Steady';
  const prevIdx = Math.max(0, currentIdx - 3);
  const delta = pressuresHpa[currentIdx] - pressuresHpa[prevIdx];
  if (delta >= 1.2) return 'Rising';
  if (delta <= -1.2) return 'Falling';
  return 'Steady';
}
