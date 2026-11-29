export interface SeverityResult {
  score: number;
  label: string;
  color: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computeExposureIndex(
  elevationM: number,
  trueFeelTempC: number,
  gustKph: number
): SeverityResult {
  const coldPts = clamp((5 - trueFeelTempC) / 45, 0, 1) * 45;
  const windPts = clamp(gustKph / 110, 0, 1) * 35;
  const altPts = clamp(Math.max(0, elevationM - 1500) / 4500, 0, 1) * 20;
  const score = Math.round(clamp(coldPts + windPts + altPts, 0, 100));

  if (score >= 80) {
    return { score, label: 'EXTREME / FROSTBITE RISK', color: '#F43F5E' };
  }
  if (score >= 60) {
    return { score, label: 'SEVERE', color: '#F43F5E' };
  }
  if (score >= 40) {
    return { score, label: 'HARSH', color: '#F59E0B' };
  }
  if (score >= 20) {
    return { score, label: 'CHILLY', color: '#F59E0B' };
  }
  return { score, label: 'BENIGN', color: '#10B981' };
}

export function classifyTempSeverity(tempC: number): { label: string; color: string } {
  if (tempC < -25) return { label: 'EXTREME COLD', color: '#F43F5E' };
  if (tempC <= 0) return { label: 'SUB-ZERO', color: '#F59E0B' };
  if (tempC <= 22) return { label: 'MILD', color: '#10B981' };
  return { label: 'HEAT STRESS', color: '#F59E0B' };
}

export function classifyWindSeverity(
  windKph: number,
  gustKph: number
): { label: string; color: string } {
  const ref = Math.max(windKph, gustKph);
  if (ref >= 75) return { label: 'GALE / SEVERE (75+)', color: '#F43F5E' };
  if (ref >= 45) return { label: 'STRONG (45–75)', color: '#F59E0B' };
  if (ref >= 20) return { label: 'BREEZY (20–45)', color: '#F59E0B' };
  return { label: 'CALM (<20)', color: '#10B981' };
}

export function classifySlopeSeverity(slopeDeg: number): { label: string; color: string } {
  if (slopeDeg >= 45) return { label: 'EXTREME / NO-FALL', color: '#F43F5E' };
  if (slopeDeg >= 30) return { label: 'AVALANCHE TERRAIN 30–45°', color: '#F43F5E' };
  if (slopeDeg >= 25) return { label: 'MODERATE', color: '#F59E0B' };
  return { label: 'LOW ANGLE', color: '#10B981' };
}

export function classifySolarSeverity(irradianceWm2: number): { label: string; color: string } {
  if (irradianceWm2 >= 750) return { label: 'INTENSE ALPINE GLARE (750+)', color: '#F43F5E' };
  if (irradianceWm2 >= 450) return { label: 'STRONG SUN (450–750)', color: '#F59E0B' };
  if (irradianceWm2 >= 150) return { label: 'DIFFUSED (150–450)', color: '#10B981' };
  return { label: 'SHADED / OVERCAST (<150)', color: '#10B981' };
}
