import type { StyleSpecification } from 'maplibre-gl';
import { sharedDemSource } from './demTileSampler';

export function buildAspectMapStyle(isMobileGpu = false): StyleSpecification {
  const contourUrl = sharedDemSource.contourProtocolUrl({
    multiplier: 1,
    overzoom: 1,
    thresholds: {
      10: [100, 500],
      11: [50, 250],
      12: [25, 100],
      13: [20, 100],
      14: [10, 50],
    },
    elevationKey: 'ele',
    levelKey: 'level',
    contourLayer: 'contours',
    extent: 4096,
    buffer: 1,
  });

  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    projection: {
      type: 'globe',
    },
    sky: {
      'sky-color': '#0B1016',
      'horizon-color': '#1C2532',
      'fog-color': '#121820',
      'sky-horizon-blend': 0.55,
      'horizon-fog-blend': 0.75,
      'fog-ground-blend': 0.85,
      'atmosphere-blend': 0.35,
    },
    sources: {
      openfreemap: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
        attribution: '© OpenStreetMap · OpenFreeMap · AWS Terrain Tiles',
      },
      'terrarium-dem': {
        type: 'raster-dem',
        tiles: [sharedDemSource.sharedDemProtocolUrl],
        tileSize: 256,
        maxzoom: isMobileGpu ? 13 : 14,
        encoding: 'terrarium',
      },
      'terrarium-hillshade-dem': {
        type: 'raster-dem',
        tiles: [sharedDemSource.sharedDemProtocolUrl],
        tileSize: 256,
        maxzoom: isMobileGpu ? 13 : 14,
        encoding: 'terrarium',
      },
      'terrarium-contours': {
        type: 'vector',
        tiles: [contourUrl],
        maxzoom: isMobileGpu ? 13 : 14,
      },
      'terrain-slope-overlay': {
        type: 'raster',
        tiles: ['aspect-slope://{z}/{x}/{y}'],
        tileSize: 256,
        maxzoom: isMobileGpu ? 13 : 14,
      },
      'terrain-aspect-overlay': {
        type: 'raster',
        tiles: ['aspect-aspect://{z}/{x}/{y}'],
        tileSize: 256,
        maxzoom: isMobileGpu ? 13 : 14,
      },
      'massif-ring': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
      'sector-wedge': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
      'active-route': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
      'route-endpoints': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
      'mountain-waypoints': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
      'summit-pins': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
    },
    terrain: {
      source: 'terrarium-dem',
      exaggeration: isMobileGpu ? 1.15 : 1.25,
    },
    layers: [
      {
        id: 'canvas-base',
        type: 'background',
        paint: {
          'background-color': '#0B1016',
        },
      },
      {
        id: 'water-bodies',
        type: 'fill',
        source: 'openfreemap',
        'source-layer': 'water',
        paint: {
          'fill-color': '#10151C',
          'fill-opacity': 0.85,
        },
      },
      {
        id: 'waterways',
        type: 'line',
        source: 'openfreemap',
        'source-layer': 'waterway',
        minzoom: 9,
        paint: {
          'line-color': '#19222C',
          'line-width': 0.8,
        },
      },
      {
        id: 'alpine-hillshade',
        type: 'hillshade',
        source: 'terrarium-hillshade-dem',
        paint: {
          'hillshade-illumination-direction': 315,
          'hillshade-illumination-anchor': 'map',
          'hillshade-exaggeration': isMobileGpu ? 0.78 : 0.86,
          'hillshade-shadow-color': '#1A2028',
          'hillshade-highlight-color': '#CBD5E1',
          'hillshade-accent-color': '#4A5568',
        },
      },
      {
        id: 'slope-overlay-layer',
        type: 'raster',
        source: 'terrain-slope-overlay',
        layout: {
          visibility: 'none',
        },
        paint: {
          'raster-opacity': 0.82,
          'raster-resampling': 'linear',
        },
      },
      {
        id: 'aspect-overlay-layer',
        type: 'raster',
        source: 'terrain-aspect-overlay',
        layout: {
          visibility: 'none',
        },
        paint: {
          'raster-opacity': 0.78,
          'raster-resampling': 'linear',
        },
      },
      {
        id: 'contours-minor',
        type: 'line',
        source: 'terrarium-contours',
        'source-layer': 'contours',
        minzoom: 10,
        filter: ['==', ['get', 'level'], 0],
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.06)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 14, 0.85],
        },
      },
      {
        id: 'contours-major',
        type: 'line',
        source: 'terrarium-contours',
        'source-layer': 'contours',
        minzoom: 9,
        filter: ['>', ['get', 'level'], 0],
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.14)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 14, 1.3],
        },
      },
      {
        id: 'contours-labels',
        type: 'symbol',
        source: 'terrarium-contours',
        'source-layer': 'contours',
        minzoom: 11,
        filter: ['>', ['get', 'level'], 0],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['concat', ['to-string', ['get', 'ele']], 'm'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 10,
          'symbol-spacing': 320,
        },
        paint: {
          'text-color': 'rgba(203, 213, 225, 0.55)',
          'text-halo-color': '#1A2028',
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'admin-boundaries',
        type: 'line',
        source: 'openfreemap',
        'source-layer': 'boundary',
        filter: ['<=', ['get', 'admin_level'], 4],
        paint: {
          'line-color': '#252A30',
          'line-width': 0.8,
          'line-dasharray': [3, 3],
        },
      },
      {
        id: 'peak-labels',
        type: 'symbol',
        source: 'openfreemap',
        'source-layer': 'mountain_peak',
        minzoom: 10,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-offset': [0, 0.6],
          'text-anchor': 'top',
        },
        paint: {
          'text-color': '#8A949E',
          'text-halo-color': '#0B0D0F',
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'place-labels',
        type: 'symbol',
        source: 'openfreemap',
        'source-layer': 'place',
        minzoom: 6,
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village']]],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10, 12, 12],
        },
        paint: {
          'text-color': '#6D7782',
          'text-halo-color': '#0B0D0F',
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'massif-ring-fill',
        type: 'fill',
        source: 'massif-ring',
        paint: {
          'fill-color': 'rgba(10, 132, 255, 0.05)',
        },
      },
      {
        id: 'massif-ring-line',
        type: 'line',
        source: 'massif-ring',
        paint: {
          'line-color': 'rgba(10, 132, 255, 0.36)',
          'line-width': 1.2,
          'line-dasharray': [4, 4],
        },
      },
      {
        id: 'sector-wedge-fill',
        type: 'fill',
        source: 'sector-wedge',
        paint: {
          'fill-color': 'rgba(10, 132, 255, 0.16)',
        },
      },
      {
        id: 'sector-wedge-line',
        type: 'line',
        source: 'sector-wedge',
        paint: {
          'line-color': 'rgba(10, 132, 255, 0.65)',
          'line-width': 1.4,
        },
      },
      {
        id: 'active-route-casing',
        type: 'line',
        source: 'active-route',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': 'rgba(10, 132, 255, 0.28)',
          'line-width': 8,
        },
      },
      {
        id: 'active-route-line',
        type: 'line',
        source: 'active-route',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#0A84FF',
          'line-width': 3.2,
        },
      },
      {
        id: 'active-route-hit-layer',
        type: 'line',
        source: 'active-route',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-width': 28,
          'line-opacity': 0,
        },
      },
      {
        id: 'route-endpoints-circle',
        type: 'circle',
        source: 'route-endpoints',
        paint: {
          'circle-radius': ['match', ['get', 'kind'], 'scrub', 7, 5.5],
          'circle-color': [
            'match',
            ['get', 'kind'],
            'start', '#FFFFFF',
            'finish', '#0A84FF',
            '#0A84FF',
          ],
          'circle-stroke-width': 2,
          'circle-stroke-color': [
            'match',
            ['get', 'kind'],
            'start', '#0A84FF',
            '#FFFFFF',
          ],
        },
      },
      {
        id: 'waypoint-circle',
        type: 'circle',
        source: 'mountain-waypoints',
        paint: {
          'circle-radius': ['match', ['get', 'kind'], 'summit', 6.5, 5.5],
          'circle-color': [
            'match',
            ['get', 'kind'],
            'base_camp', '#34D399',
            'high_camp', '#FBBF24',
            'hut', '#38BDF8',
            'col', '#A78BFA',
            '#0A84FF',
          ],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#0B1016',
        },
      },
      {
        id: 'waypoint-label',
        type: 'symbol',
        source: 'mountain-waypoints',
        minzoom: 10.5,
        layout: {
          'text-field': ['concat', ['get', 'badge'], ' · ', ['get', 'name'], '\n', ['get', 'eleLabel']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 10,
          'text-anchor': 'bottom',
          'text-offset': [0, -0.9],
          'text-allow-overlap': false,
          'text-padding': 4,
        },
        paint: {
          'text-color': '#F5F7FA',
          'text-halo-color': 'rgba(11, 16, 22, 0.94)',
          'text-halo-width': 2,
        },
      },
      {
        id: 'summit-pin-dot',
        type: 'circle',
        source: 'summit-pins',
        paint: {
          'circle-pitch-alignment': 'viewport',
          'circle-radius': ['match', ['get', 'kind'], 'summit', 6, 5],
          'circle-color': [
            'match',
            ['get', 'active'],
            1, '#0A84FF',
            '#8E8E93',
          ],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'summit-pin-label',
        type: 'symbol',
        source: 'summit-pins',
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-line-height': 1.25,
          'text-anchor': 'bottom',
          'text-offset': [0, -1.25],
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: {
          'text-color': '#FFFFFF',
          'text-halo-color': 'rgba(18, 22, 28, 0.92)',
          'text-halo-width': 2.5,
        },
      },
    ],
  };
}