import { describe, expect, it } from 'vitest';
import {
  classifySlopeSeverity,
  classifySolarSeverity,
  classifyTempSeverity,
  classifyWindSeverity,
  computeExposureIndex,
} from '../severity';

describe('Calibrated severity thresholds', () => {
  it('scores Denali summit conditions as EXTREME / FROSTBITE RISK', () => {
    const res = computeExposureIndex(5560, -54, 89);
    expect(res.score).toBeGreaterThanOrEqual(80);
    expect(res.label).toBe('EXTREME / FROSTBITE RISK');
  });

  it('scores low-elevation mild conditions as BENIGN', () => {
    const res = computeExposureIndex(600, 12, 10);
    expect(res.score).toBeLessThan(20);
    expect(res.label).toBe('BENIGN');
  });

  it('classifies temperature, wind, slope, and solar zones accurately', () => {
    expect(classifyTempSeverity(-30).label).toBe('EXTREME COLD');
    expect(classifyTempSeverity(-5).label).toBe('SUB-ZERO');
    expect(classifyTempSeverity(14).label).toBe('MILD');
    expect(classifyTempSeverity(28).label).toBe('HEAT STRESS');

    expect(classifyWindSeverity(12, 18).label).toBe('CALM (<20)');
    expect(classifyWindSeverity(30, 40).label).toBe('BREEZY (20–45)');
    expect(classifyWindSeverity(50, 65).label).toBe('STRONG (45–75)');
    expect(classifyWindSeverity(60, 89).label).toBe('GALE / SEVERE (75+)');

    expect(classifySlopeSeverity(18).label).toBe('LOW ANGLE');
    expect(classifySlopeSeverity(36).label).toBe('AVALANCHE TERRAIN 30–45°');
    expect(classifySlopeSeverity(48).label).toBe('EXTREME / NO-FALL');

    expect(classifySolarSeverity(860).label).toBe('INTENSE ALPINE GLARE (750+)');
    expect(classifySolarSeverity(100).label).toBe('SHADED / OVERCAST (<150)');
  });
});
