import { describe, expect, it } from 'vitest';
import { buildStitchedRoutes, OsmWaySegment } from '../trailGraph';

describe('Client-side trail graph stitching', () => {
  it('stitches fragmented OSM segments into complete Trailhead -> Summit routes', () => {
    // Summit at (45.0, 6.0); two fragmented trails from South and East
    const ways: OsmWaySegment[] = [
      {
        id: 1,
        name: 'South Valley Path',
        sacScale: 'mountain_hiking',
        coords: [
          [6.0, 44.975],
          [6.0, 44.988],
        ],
      },
      {
        id: 2,
        name: 'Summit Ridge',
        sacScale: 'alpine_hiking',
        coords: [
          [6.0, 44.98805], // within ~5m snap tolerance
          [6.0, 44.999],
        ],
      },
      {
        id: 3,
        name: 'East Approach',
        coords: [
          [6.028, 45.0],
          [6.012, 45.0],
          [6.0, 44.999],
        ],
      },
    ];

    const routes = buildStitchedRoutes(ways, 45.0, 6.0, 4);
    expect(routes.length).toBeGreaterThanOrEqual(2);

    // Every stitched route should terminate near the summit
    for (const r of routes) {
      const end = r.coordinates[r.coordinates.length - 1];
      expect(end[1]).toBeCloseTo(44.999, 2);
      expect(r.distanceKm).toBeGreaterThan(1);
    }
  });
});
