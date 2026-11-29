import { describe, expect, it } from 'vitest';
import {
  azimuthToCardinal,
  buildMassifRingCoords,
  buildSectorWedgeCoords,
  computeSlopeAndAspect,
  decodeTerrariumElevation,
  estimateMilestone1Telemetry,
  formatSectorTitle,
  formatTerrainFaceSubtitle,
  groundResolutionMeters,
  haversineKm,
  latLonToTilePixel,
  offsetLatLon,
} from '../terrain';
import { cToF, formatElevation, formatTemp, formatWindValue, kphToMph, mToFt } from '../units';
import { normalizePhotonFeatures, parseDirectCoordinates } from '../geocoding';

describe('Terrarium DEM decoding', () => {
  it('decodes sea level (0m) accurately', () => {
    expect(decodeTerrariumElevation(128, 0, 0)).toBe(0);
  });

  it('decodes high alpine peak (~4808m) accurately', () => {
    expect(decodeTerrariumElevation(146, 200, 0)).toBeCloseTo(4808, 3);
  });

  it('decodes sub-sea level (-86m) accurately', () => {
    expect(decodeTerrariumElevation(127, 170, 0)).toBeCloseTo(-86, 3);
  });
});

describe('Tile projection & resolution', () => {
  it('projects Mont Blanc into valid z12 tile and pixel bounds', () => {
    const res = latLonToTilePixel(45.8326, 6.8652, 12);
    expect(res.tileX).toBeGreaterThanOrEqual(0);
    expect(res.tileY).toBeGreaterThanOrEqual(0);
    expect(res.pixelX).toBeGreaterThanOrEqual(0);
    expect(res.pixelX).toBeLessThan(256);
    expect(res.pixelY).toBeGreaterThanOrEqual(0);
    expect(res.pixelY).toBeLessThan(256);
  });

  it('computes realistic ground resolution at mid-latitudes', () => {
    const res = groundResolutionMeters(45, 12);
    expect(res).toBeGreaterThan(25);
    expect(res).toBeLessThan(30);
  });
});

describe('Horn 3x3 slope & aspect math', () => {
  it('returns 0 slope on flat terrain', () => {
    const flat = [1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500];
    const result = computeSlopeAndAspect(flat, 30);
    expect(result.slopeDeg).toBe(0);
    expect(result.aspectCardinal).toBe('N');
  });

  it('identifies a 45-degree North-facing slope', () => {
    const northFacing = [
      1000, 1000, 1000,
      1030, 1030, 1030,
      1060, 1060, 1060,
    ];
    const result = computeSlopeAndAspect(northFacing, 30);
    expect(result.slopeDeg).toBeCloseTo(45, 1);
    expect(result.aspectDeg).toBeCloseTo(0, 1);
    expect(result.aspectCardinal).toBe('N');
  });

  it('identifies East, South, and West facing slopes accurately', () => {
    const eastFacing = [
      1060, 1030, 1000,
      1060, 1030, 1000,
      1060, 1030, 1000,
    ];
    const southFacing = [
      1060, 1060, 1060,
      1030, 1030, 1030,
      1000, 1000, 1000,
    ];
    const westFacing = [
      1000, 1030, 1060,
      1000, 1030, 1060,
      1000, 1030, 1060,
    ];

    expect(computeSlopeAndAspect(eastFacing, 30).aspectCardinal).toBe('E');
    expect(computeSlopeAndAspect(eastFacing, 30).aspectDeg).toBeCloseTo(90, 1);

    expect(computeSlopeAndAspect(southFacing, 30).aspectCardinal).toBe('S');
    expect(computeSlopeAndAspect(southFacing, 30).aspectDeg).toBeCloseTo(180, 1);

    expect(computeSlopeAndAspect(westFacing, 30).aspectCardinal).toBe('W');
    expect(computeSlopeAndAspect(westFacing, 30).aspectDeg).toBeCloseTo(270, 1);
  });

  it('maps boundary azimuths cleanly to 8 cardinals', () => {
    expect(azimuthToCardinal(355)).toBe('N');
    expect(azimuthToCardinal(45)).toBe('NE');
    expect(azimuthToCardinal(225)).toBe('SW');
    expect(azimuthToCardinal(315)).toBe('NW');
  });
});

describe('Milestone 1 telemetry synthesis', () => {
  it('computes barometric pressure, freezing level, irradiance, and snowpack', () => {
    const tel = estimateMilestone1Telemetry(3842, 35, 180, 45.8326);
    expect(tel.pressureHpa).toBeLessThan(700);
    expect(tel.pressureHpa).toBeGreaterThan(580);
    expect(tel.freezingLevelM).toBeGreaterThan(1000);
    expect(tel.directIrradianceWm2).toBeGreaterThan(400);
    expect(tel.snowLiquidRatio).toBeGreaterThan(0);
    expect(tel.gustKph).toBeGreaterThan(tel.windKph);
  });
});

describe('Units & geocoding helpers', () => {
  it('converts temperature, elevation, and wind speed units cleanly', () => {
    expect(cToF(0)).toBe(32);
    expect(cToF(-10)).toBe(14);
    expect(mToFt(1000)).toBeCloseTo(3280.84, 2);
    expect(kphToMph(100)).toBeCloseTo(62.137, 2);
    expect(formatWindValue(100, 'mph')).toBe(62);
    expect(formatTemp(-0.2, 'C')).toBe('0°C');
    expect(formatElevation(4808, 'm')).toBe('4,808m');
  });

  it('formats dynamic terrain face subtitles from slope and aspect', () => {
    expect(formatTerrainFaceSubtitle(38, 'N')).toBe('NORTH FACE · 38°');
    expect(formatTerrainFaceSubtitle(26, 'SE')).toBe('SE RIDGE / FLANK · 26°');
    expect(formatTerrainFaceSubtitle(4, 'W')).toBe('VALLEY FLOOR · 4°');
  });

  it('computes sector offsets, massif rings, and directional wedges accurately', () => {
    const northPt = offsetLatLon(45.8326, 6.8652, 0, 1000);
    expect(northPt.lat).toBeGreaterThan(45.8326);
    expect(northPt.lon).toBeCloseTo(6.8652, 3);
    expect(haversineKm([6.8652, 45.8326], [northPt.lon, northPt.lat])).toBeCloseTo(1.0, 2);

    const ring = buildMassifRingCoords(45.8326, 6.8652, 1600, 16);
    expect(ring.length).toBe(17);
    expect(ring[0][0]).toBeCloseTo(ring[ring.length - 1][0], 5);

    const wedge = buildSectorWedgeCoords(45.8326, 6.8652, 'N', 2000);
    expect(wedge[0]).toEqual([6.8652, 45.8326]);
    expect(wedge[wedge.length - 1]).toEqual([6.8652, 45.8326]);

    expect(formatSectorTitle('SUMMIT')).toBe('Summit');
    expect(formatSectorTitle('N')).toBe('North Face');
  });

  it('parses direct decimal coordinates and rejects out-of-range inputs', () => {
    expect(parseDirectCoordinates('45.8326, 6.8652')).toEqual({ lat: 45.8326, lon: 6.8652 });
    expect(parseDirectCoordinates('63.0692 -151.0070')).toEqual({ lat: 63.0692, lon: -151.007 });
    expect(parseDirectCoordinates('Mont Blanc')).toBeNull();
    expect(parseDirectCoordinates('95.0, 10.0')).toBeNull();
  });

  it('prioritizes natural peaks in Photon results', () => {
    const results = normalizePhotonFeatures([
      {
        geometry: { coordinates: [6.8, 45.9] },
        properties: { osm_id: 1, osm_key: 'place', osm_value: 'town', name: 'Mont Blanc Town', country: 'France' },
      },
      {
        geometry: { coordinates: [6.8652, 45.8326] },
        properties: { osm_id: 2, osm_key: 'natural', osm_value: 'peak', name: 'Mont Blanc', country: 'France' },
      },
    ]);
    expect(results[0].name).toBe('Mont Blanc');
    expect(results[0].subtitle).toContain('PEAK');
  });
});
