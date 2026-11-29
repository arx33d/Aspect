import { UnitPrefs } from './types';

export function cToF(tempC: number): number {
  return (tempC * 9) / 5 + 32;
}

export function mToFt(meters: number): number {
  return meters * 3.28084;
}

export function kphToMph(kph: number): number {
  return kph * 0.621371;
}

export function formatWindValue(kph: number, unit: UnitPrefs['wind']): number {
  return Math.round(unit === 'mph' ? kphToMph(kph) : kph);
}

export function windUnitLabel(unit: UnitPrefs['wind']): string {
  return unit === 'mph' ? 'mph' : 'km/h';
}

export function formatTemp(tempC: number, unit: UnitPrefs['temp']): string {
  const val = unit === 'F' ? cToF(tempC) : tempC;
  const rounded = Math.round(val);
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  return `${safe}°${unit}`;
}

export function formatTempNumber(tempC: number, unit: UnitPrefs['temp']): string {
  const val = unit === 'F' ? cToF(tempC) : tempC;
  const rounded = Math.round(val);
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  return `${safe}°`;
}

export function formatElevation(meters: number, unit: UnitPrefs['elev']): string {
  const val = unit === 'ft' ? mToFt(meters) : meters;
  return `${Math.round(val).toLocaleString('en-US')}${unit}`;
}

export function formatCoord(value: number, posLabel: string, negLabel: string): string {
  const dir = value >= 0 ? posLabel : negLabel;
  return `${Math.abs(value).toFixed(4)}°${dir}`;
}

export function formatVisibility(meters: number, windUnit: UnitPrefs['wind']): string {
  const km = meters / 1000;
  if (windUnit === 'mph') {
    return `${(km * 0.621371).toFixed(1)} mi`;
  }
  return `${km.toFixed(1)} km`;
}

export function formatSnowDepth(cm: number, elevUnit: UnitPrefs['elev']): string {
  if (elevUnit === 'ft') {
    return `${Math.round(cm / 2.54)} in`;
  }
  return `${Math.round(cm)} cm`;
}

export function formatSnowfall(cm: number, elevUnit: UnitPrefs['elev']): string {
  if (elevUnit === 'ft') {
    return `${(cm / 2.54).toFixed(1)} in`;
  }
  return `${cm.toFixed(1)} cm`;
}

export function formatPrecip(mm: number, elevUnit: UnitPrefs['elev']): string {
  if (elevUnit === 'ft') {
    return `${(mm / 25.4).toFixed(2)} in`;
  }
  return `${mm.toFixed(1)} mm`;
}
