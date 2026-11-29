import type { HikingRoute, RouteProfilePoint } from './types';

export type TerrainClass =
  | 'flat_walk'
  | 'mountain_trail'
  | 'scramble_ridge'
  | 'via_ferrata'
  | 'glacier_snow'
  | 'technical_climb'
  | 'ice_mixed';

export type HazardLevel = 'Low' | 'Moderate' | 'High' | 'Severe';

export interface SegmentClassification {
  index: number;
  startKm: number;
  endKm: number;
  terrainClass: TerrainClass;
  label: string;
  shortLabel: string;
  color: string;
  officialGrade: string;
  isDemEstimate: boolean;
  slopeDeg: number;
}

export interface TerrainBreakdownSlice {
  terrainClass: TerrainClass;
  label: string;
  shortLabel: string;
  color: string;
  pct: number;
  distanceKm: number;
}

export interface TrailAnalysis {
  primaryTerrain: TerrainClass;
  primaryLabel: string;
  primaryColor: string;
  officialRating: string;
  isDemEstimate: boolean;
  hazardLevel: HazardLevel;
  hazards: string[];
  breakdown: TerrainBreakdownSlice[];
  segments: SegmentClassification[];
}

const TERRAIN_META: Record<
  TerrainClass,
  { label: string; shortLabel: string; color: string }
> = {
  flat_walk: { label: 'Flat / Easy Walk', shortLabel: 'Easy Walk', color: '#34D399' },
  mountain_trail: { label: 'Mountain Trail', shortLabel: 'Trail', color: '#0A84FF' },
  scramble_ridge: {
    label: 'Scramble / Exposed Ridge',
    shortLabel: 'Scramble',
    color: '#F59E0B',
  },
  via_ferrata: { label: 'Via Ferrata', shortLabel: 'Via Ferrata', color: '#FB923C' },
  glacier_snow: { label: 'Glacier / Snowfield', shortLabel: 'Glacier', color: '#38BDF8' },
  technical_climb: {
    label: 'Technical Rock / Alpine Climb',
    shortLabel: 'Climb',
    color: '#EF4444',
  },
  ice_mixed: { label: 'Ice / Mixed Climb', shortLabel: 'Ice / Mixed', color: '#A855F7' },
};

const SAC_SHORT: Record<string, string> = {
  strolling: 'SAC T1',
  hiking: 'SAC T1',
  mountain_hiking: 'SAC T2',
  demanding_mountain_hiking: 'SAC T3',
  alpine_hiking: 'SAC T4',
  demanding_alpine_hiking: 'SAC T5',
  difficult_alpine_hiking: 'SAC T6',
};

export function extractOfficialOsmGrade(
  tags?: Record<string, string>,
  fallbackSac?: string
): string | null {
  const ice = tags?.['climbing:grade:ice'];
  if (ice) return `Ice ${ice}`;
  const mixed = tags?.['climbing:grade:mixed'];
  if (mixed) return `Mixed ${mixed}`;
  const vf = tags?.['via_ferrata_scale'];
  if (vf) return `VF ${vf}`;
  const french = tags?.['climbing:grade:french'];
  if (french) return `French ${french}`;
  const uiaa = tags?.['climbing:grade:uiaa'];
  if (uiaa) return `UIAA ${uiaa}`;
  const yds = tags?.['climbing:grade:yds_class'];
  if (yds) return `YDS ${yds}`;

  const sac = tags?.sac_scale || fallbackSac;
  if (sac && SAC_SHORT[sac]) return SAC_SHORT[sac];
  return null;
}

function classifySegmentTerrain(
  tags: Record<string, string> | undefined,
  sacScale: string | undefined,
  slopeDeg: number,
  elevationM: number,
  freezingLevelM?: number
): { terrainClass: TerrainClass; officialGrade: string; isDemEstimate: boolean } {
  const official = extractOfficialOsmGrade(tags, sacScale);
  const sac = tags?.sac_scale || sacScale;
  const surface = tags?.surface?.toLowerCase() ?? '';
  const isGlacierOrSnow =
    Boolean(tags?.glacier) ||
    tags?.['piste:type'] === 'skitour' ||
    tags?.route === 'ski' ||
    surface.includes('ice') ||
    surface.includes('snow') ||
    surface.includes('glacier');

  if (tags?.['climbing:ice'] || tags?.['climbing:grade:ice'] || tags?.['climbing:grade:mixed']) {
    return {
      terrainClass: 'ice_mixed',
      officialGrade: official ?? 'DEM Slope Class',
      isDemEstimate: !official,
    };
  }

  if (tags?.highway === 'via_ferrata' || tags?.['via_ferrata_scale']) {
    return {
      terrainClass: 'via_ferrata',
      officialGrade: official ?? 'Via Ferrata',
      isDemEstimate: !official,
    };
  }

  if (
    sac === 'demanding_alpine_hiking' ||
    sac === 'difficult_alpine_hiking' ||
    tags?.['climbing:grade:uiaa'] ||
    tags?.['climbing:grade:french'] ||
    tags?.['climbing:grade:yds_class'] ||
    tags?.['climbing:route']
  ) {
    return {
      terrainClass: 'technical_climb',
      officialGrade: official ?? `DEM Slope Class · ${Math.round(slopeDeg)}°`,
      isDemEstimate: !official,
    };
  }

  if (
    isGlacierOrSnow ||
    (freezingLevelM !== undefined && elevationM >= freezingLevelM + 550 && slopeDeg < 34)
  ) {
    return {
      terrainClass: 'glacier_snow',
      officialGrade: official ?? `DEM Slope Class · ${Math.round(slopeDeg)}°`,
      isDemEstimate: !official,
    };
  }

  if (
    sac === 'demanding_mountain_hiking' ||
    sac === 'alpine_hiking' ||
    slopeDeg >= 25 ||
    ((surface.includes('scree') || surface.includes('rock')) && slopeDeg >= 20)
  ) {
    return {
      terrainClass: 'scramble_ridge',
      officialGrade: official ?? `DEM Slope Class · ${Math.round(slopeDeg)}°`,
      isDemEstimate: !official,
    };
  }

  if (sac === 'mountain_hiking' || slopeDeg >= 12) {
    return {
      terrainClass: 'mountain_trail',
      officialGrade: official ?? `DEM Slope Class · ${Math.round(slopeDeg)}°`,
      isDemEstimate: !official,
    };
  }

  return {
    terrainClass: 'flat_walk',
    officialGrade: official ?? `DEM Slope Class · ${Math.round(slopeDeg)}°`,
    isDemEstimate: !official,
  };
}

export function analyzeRoute(
  route: HikingRoute,
  profile: readonly RouteProfilePoint[],
  freezingLevelM?: number
): TrailAnalysis {
  const tags = route.osmTags;
  const officialRouteGrade = extractOfficialOsmGrade(tags, route.sacScale);

  const segments: SegmentClassification[] = [];
  const distanceByClass = new Map<TerrainClass, number>();
  let totalDist = 0;
  let maxSlope = 0;
  let maxElev = 0;

  for (let i = 0; i < profile.length; i++) {
    const pt = profile[i];
    const nextPt = profile[i + 1];
    const segDist = nextPt ? Math.max(0.05, nextPt.distanceKm - pt.distanceKm) : 0.1;
    if (pt.slopeDeg > maxSlope) maxSlope = pt.slopeDeg;
    if (pt.elevationM > maxElev) maxElev = pt.elevationM;

    const { terrainClass, officialGrade, isDemEstimate } = classifySegmentTerrain(
      tags,
      route.sacScale,
      pt.slopeDeg,
      pt.elevationM,
      freezingLevelM
    );

    const meta = TERRAIN_META[terrainClass];
    segments.push({
      index: i,
      startKm: pt.distanceKm,
      endKm: nextPt ? nextPt.distanceKm : pt.distanceKm,
      terrainClass,
      label: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      officialGrade,
      isDemEstimate,
      slopeDeg: pt.slopeDeg,
    });

    if (i < profile.length - 1) {
      totalDist += segDist;
      distanceByClass.set(
        terrainClass,
        (distanceByClass.get(terrainClass) ?? 0) + segDist
      );
    }
  }

  const safeTotal = Math.max(0.1, totalDist);
  const breakdown: TerrainBreakdownSlice[] = Array.from(distanceByClass.entries())
    .map(([terrainClass, dist]) => {
      const meta = TERRAIN_META[terrainClass];
      return {
        terrainClass,
        label: meta.label,
        shortLabel: meta.shortLabel,
        color: meta.color,
        pct: Math.max(1, Math.round((dist / safeTotal) * 100)),
        distanceKm: Number(dist.toFixed(1)),
      };
    })
    .sort((a, b) => b.pct - a.pct);

  const primaryTerrain = breakdown[0]?.terrainClass ?? 'mountain_trail';
  const primaryMeta = TERRAIN_META[primaryTerrain];

  // Objective danger & gear tags strictly derived from classified segments & DEM
  const hazards: string[] = [];
  const hasClimb = distanceByClass.has('technical_climb') || distanceByClass.has('ice_mixed');
  const hasGlacier = distanceByClass.has('glacier_snow');
  const hasScramble = distanceByClass.has('scramble_ridge');
  const hasViaFerrata = distanceByClass.has('via_ferrata');

  if (hasGlacier) {
    hazards.push('Glacier Travel · Crampons/Axe');
  }
  if (hasClimb || hasScramble || maxSlope >= 28) {
    hazards.push('Exposed Ridge · Fall Hazard');
  }
  if (hasViaFerrata) {
    hazards.push('Via Ferrata · Harness & Lanyard');
  }
  if (maxSlope >= 30) {
    hazards.push(`Avalanche Angle ${Math.round(maxSlope)}°`);
  }
  if (
    tags?.surface?.includes('scree') ||
    tags?.surface?.includes('gravel') ||
    tags?.trail_visibility === 'bad' ||
    tags?.trail_visibility === 'horrible'
  ) {
    hazards.push('Loose Scree / Navigation');
  }
  if (freezingLevelM !== undefined && maxElev > freezingLevelM + 300) {
    hazards.push('Sub-Freezing Altitude Exposure');
  }
  if (hazards.length === 0) {
    hazards.push(maxSlope >= 18 ? 'Sustained Alpine Grade' : 'Moderate Mountain Footing');
  }

  let hazardLevel: HazardLevel = 'Low';
  if (hasClimb || maxSlope >= 42) {
    hazardLevel = 'Severe';
  } else if (hasGlacier || maxSlope >= 32 || (hasScramble && maxElev >= 3200)) {
    hazardLevel = 'High';
  } else if (hasScramble || hasViaFerrata || maxSlope >= 22) {
    hazardLevel = 'Moderate';
  }

  const officialRating =
    officialRouteGrade ?? `DEM Slope Class · ${Math.round(maxSlope)}° max`;

  return {
    primaryTerrain,
    primaryLabel: primaryMeta.label,
    primaryColor: primaryMeta.color,
    officialRating,
    isDemEstimate: !officialRouteGrade,
    hazardLevel,
    hazards: hazards.slice(0, 4),
    breakdown,
    segments,
  };
}
