import type { HourlyWeatherPoint } from '../services/openMeteo';

export type SummitWindowStatus = 'Optimal' | 'Marginal' | 'High Exposure';

export interface SummitWindow {
  id: string;
  dayKey: string;
  dayLabel: string;
  timeBlock: string;
  startIndex: number;
  peakGustKph: number;
  maxPrecipProbPct: number;
  avgTempC: number;
  minFreezingLevelM: number;
  status: SummitWindowStatus;
  score: number;
}

function formatDayLabel(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function classifyWindowStatus(
  peakGustKph: number,
  maxPrecipProbPct: number
): SummitWindowStatus {
  if (peakGustKph < 35 && maxPrecipProbPct <= 20) return 'Optimal';
  if (peakGustKph < 55 && maxPrecipProbPct <= 50) return 'Marginal';
  return 'High Exposure';
}

/**
 * Analyze hourly Open-Meteo data and score rolling 6-hour daytime windows (05:00-17:00)
 * based on wind gusts, precipitation probability, and freezing level vs. target elevation.
 * Returns the top 3 cleanest windows (preferring distinct days when available).
 */
export function analyzeBestSummitWindows(
  hourly: readonly HourlyWeatherPoint[],
  targetElevationM: number
): SummitWindow[] {
  if (hourly.length < 6) return [];

  const candidates: SummitWindow[] = [];

  for (let i = 0; i <= hourly.length - 6; i++) {
    const start = hourly[i];
    const end = hourly[i + 5];
    const startHour = Number(start.time.slice(11, 13));
    const endHour = Number(end.time.slice(11, 13));
    const startDay = start.time.slice(0, 10);
    const endDay = end.time.slice(0, 10);

    // Rolling 6-hour daytime window within 05:00-17:00 on the same local day
    if (
      startDay !== endDay ||
      Number.isNaN(startHour) ||
      Number.isNaN(endHour) ||
      startHour < 5 ||
      endHour > 17
    ) {
      continue;
    }

    const slice = hourly.slice(i, i + 6);
    let peakGustKph = 0;
    let maxPrecipProbPct = 0;
    let tempSum = 0;
    let minFreezingLevelM = Infinity;

    for (const pt of slice) {
      if (pt.gustKph > peakGustKph) peakGustKph = pt.gustKph;
      if (pt.precipProbPct > maxPrecipProbPct) maxPrecipProbPct = pt.precipProbPct;
      tempSum += pt.tempC;
      if (pt.freezingLevelM < minFreezingLevelM) minFreezingLevelM = pt.freezingLevelM;
    }

    const avgTempC = tempSum / slice.length;
    const freezeDeficitM = Math.max(0, targetElevationM - minFreezingLevelM);
    const freezePenalty = Math.min(18, freezeDeficitM / 120);
    const gustPenalty = peakGustKph * 1.15;
    const precipPenalty = maxPrecipProbPct * 0.9;
    const score = Math.max(0, 100 - gustPenalty - precipPenalty - freezePenalty);

    const status = classifyWindowStatus(peakGustKph, maxPrecipProbPct);
    const endBlockHour = String(endHour + 1).padStart(2, '0');

    candidates.push({
      id: `${startDay}-${start.time.slice(11, 16)}`,
      dayKey: startDay,
      dayLabel: formatDayLabel(startDay),
      timeBlock: `${start.time.slice(11, 16)}–${endBlockHour}:00`,
      startIndex: i,
      peakGustKph: Math.round(peakGustKph),
      maxPrecipProbPct: Math.round(maxPrecipProbPct),
      avgTempC: Number(avgTempC.toFixed(1)),
      minFreezingLevelM: Math.round(minFreezingLevelM),
      status,
      score,
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  // Pick top window per distinct day first, then fill up to 3 if fewer than 3 days
  const picked: SummitWindow[] = [];
  const usedDays = new Set<string>();

  for (const c of candidates) {
    if (!usedDays.has(c.dayKey)) {
      usedDays.add(c.dayKey);
      picked.push(c);
      if (picked.length === 3) break;
    }
  }

  if (picked.length < 3) {
    for (const c of candidates) {
      if (!picked.some((p) => p.id === c.id)) {
        picked.push(c);
        if (picked.length === 3) break;
      }
    }
  }

  return picked;
}
