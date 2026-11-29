import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { sharedDemSource } from './demTileSampler';
import { buildAspectMapStyle } from './mapStyle';
import { registerTerrainOverlayProtocols } from './terrainOverlayProtocol';
import {
  buildMassifRingCoords,
  buildSectorWedgeCoords,
  formatSectorTitle,
  haversineKm,
} from '../core/terrain';
import type {
  HikingRoute,
  MountainSector,
  MountainWaypoint,
  RouteProfilePoint,
  SectorSample,
  SelectedMountain,
  TerrainOverlayMode,
  UnitPrefs,
} from '../core/types';
import { formatElevation, formatTemp, formatWindValue, windUnitLabel } from '../core/units';

let protocolRegistered = false;
function ensureContourProtocol() {
  if (!protocolRegistered) {
    maplibregl.setWorkerUrl(maplibreWorkerUrl);
    sharedDemSource.setupMaplibre(maplibregl);
    registerTerrainOverlayProtocols(maplibregl);
    protocolRegistered = true;
  }
}

export interface CameraTarget {
  id: number;
  lat: number;
  lon: number;
  mode: 'peak' | 'globe' | 'waypoint';
}

interface TerrainMapProps {
  initialCenter: { lat: number; lon: number; zoom: number; pitch: number; bearing: number };
  cameraTarget: CameraTarget | null;
  selectedMountain: SelectedMountain | null;
  activeSector: MountainSector;
  sectorSample: SectorSample | null;
  activeRoute: HikingRoute | null;
  routeProfile?: readonly RouteProfilePoint[];
  waypoints?: readonly MountainWaypoint[];
  scrubPoint: RouteProfilePoint | null;
  units: UnitPrefs;
  terrainMode?: TerrainOverlayMode;
  hideControls?: boolean;
  isMapCovered?: boolean;
  onMountainTap: (lat: number, lon: number) => void;
  onScrubRoutePoint?: (pt: RouteProfilePoint | null) => void;
  onSelectWaypoint?: (wp: MountainWaypoint) => void;
  onZoomChange?: (zoom: number) => void;
  onGlobalView?: () => void;
  onCameraMovingChange?: (isMoving: boolean) => void;
}

export function TerrainMap({
  initialCenter,
  cameraTarget,
  selectedMountain,
  activeSector,
  sectorSample,
  activeRoute,
  routeProfile = [],
  waypoints = [],
  scrubPoint,
  units,
  terrainMode = 'standard',
  hideControls = false,
  isMapCovered = false,
  onMountainTap,
  onScrubRoutePoint,
  onSelectWaypoint,
  onZoomChange,
  onGlobalView,
  onCameraMovingChange,
}: TerrainMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleLoadedRef = useRef(false);
  const moveDebounceRef = useRef<number | null>(null);

  const onMountainTapRef = useRef(onMountainTap);
  onMountainTapRef.current = onMountainTap;

  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;

  const onGlobalViewRef = useRef(onGlobalView);
  onGlobalViewRef.current = onGlobalView;

  const onCameraMovingRef = useRef(onCameraMovingChange);
  onCameraMovingRef.current = onCameraMovingChange;

  const terrainModeRef = useRef<TerrainOverlayMode>(terrainMode);
  terrainModeRef.current = terrainMode;

  const activeRouteRef = useRef<HikingRoute | null>(activeRoute);
  activeRouteRef.current = activeRoute;

  const routeProfileRef = useRef<readonly RouteProfilePoint[]>(routeProfile);
  routeProfileRef.current = routeProfile;

  const waypointsRef = useRef<readonly MountainWaypoint[]>(waypoints);
  waypointsRef.current = waypoints;

  const onScrubRoutePointRef = useRef(onScrubRoutePoint);
  onScrubRoutePointRef.current = onScrubRoutePoint;

  const onSelectWaypointRef = useRef(onSelectWaypoint);
  onSelectWaypointRef.current = onSelectWaypoint;


  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    ensureContourProtocol();

    const isMobileGpu =
      typeof window !== 'undefined' &&
      (window.matchMedia('(pointer: coarse)').matches ||
        window.innerWidth <= 768 ||
        window.devicePixelRatio > 2);

    const map = new maplibregl.Map({
      container,
      style: buildAspectMapStyle(isMobileGpu),
      center: [initialCenter.lon, initialCenter.lat],
      zoom: initialCenter.zoom,
      pitch: initialCenter.pitch,
      bearing: initialCenter.bearing,
      maxPitch: 80,
      minZoom: 1.3,
      maxZoom: 16.5,
      maxTileCacheSize: isMobileGpu ? 24 : 40,
      fadeDuration: 0,
      pixelRatio:
        typeof window !== 'undefined'
          ? Math.min(window.devicePixelRatio || 1, isMobileGpu ? 1.5 : 2)
          : 1,
      attributionControl: { compact: true },
    });

    map.addControl(
      new maplibregl.NavigationControl({
        visualizePitch: true,
        showCompass: true,
        showZoom: true,
      }),
      'top-left'
    );

    // Append Global View button directly into the left-side zoom/compass Liquid Glass stack
    const ctrlGroup = container.querySelector('.maplibregl-ctrl-top-left .maplibregl-ctrl-group');
    if (ctrlGroup) {
      const globalBtn = document.createElement('button');
      globalBtn.type = 'button';
      globalBtn.className = 'aspect-global-view-ctrl';
      globalBtn.title = 'Global View';
      globalBtn.setAttribute('aria-label', 'Global View');
      globalBtn.setAttribute('data-testid', 'map-global-view-btn');
      globalBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" style="display:block;margin:auto;"><circle cx="8" cy="8" r="5.6" stroke="currentColor" stroke-width="1.35"/><ellipse cx="8" cy="8" rx="2.5" ry="5.6" stroke="currentColor" stroke-width="1.15"/><path d="M2.6 8H13.4" stroke="currentColor" stroke-width="1.15"/></svg>`;
      globalBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onGlobalViewRef.current?.();
      });
      ctrlGroup.appendChild(globalBtn);
    }

    map.getCanvas().style.cursor = 'pointer';

    map.on('load', () => {
      styleLoadedRef.current = true;
      const mode = terrainModeRef.current;
      if (map.getLayer('slope-overlay-layer')) {
        map.setLayoutProperty('slope-overlay-layer', 'visibility', mode === 'slope' ? 'visible' : 'none');
      }
      if (map.getLayer('aspect-overlay-layer')) {
        map.setLayoutProperty('aspect-overlay-layer', 'visibility', mode === 'aspect' ? 'visible' : 'none');
      }
    });

    const hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'aspect-waypoint-popup',
    });

    const isPointNearRouteScreen = (pt: maplibregl.Point, route: HikingRoute): boolean => {
      const coords = route.coordinates;
      if (coords.length < 2) return false;
      const hitRadiusSq = 14 * 14;
      for (let i = 1; i < coords.length; i++) {
        const a = map.project(coords[i - 1]);
        const b = map.project(coords[i]);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lenSq = dx * dx + dy * dy;
        const t =
          lenSq > 0
            ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq))
            : 0;
        const px = a.x + t * dx;
        const py = a.y + t * dy;
        const distSq = (pt.x - px) ** 2 + (pt.y - py) ** 2;
        if (distSq <= hitRadiusSq) return true;
      }
      return false;
    };

    let routeClickHandled = false;

    const snapClickToProfilePoint = (
      lng: number,
      lat: number
    ): RouteProfilePoint | null => {
      const profile = routeProfileRef.current;
      if (profile.length > 0) {
        let best = profile[0];
        let bestDist = Infinity;
        for (const pt of profile) {
          const d = haversineKm([lng, lat], [pt.lon, pt.lat]);
          if (d < bestDist) {
            bestDist = d;
            best = pt;
          }
        }
        return best;
      }
      const route = activeRouteRef.current;
      if (!route || route.coordinates.length === 0) return null;
      let bestCoord = route.coordinates[0];
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < route.coordinates.length; i++) {
        const d = haversineKm([lng, lat], route.coordinates[i]);
        if (d < bestDist) {
          bestDist = d;
          bestCoord = route.coordinates[i];
          bestIdx = i;
        }
      }
      const fallbackElev = sectorSample?.terrain.elevationM ?? selectedMountain?.summitElevationM ?? 0;
      const fallbackTelem = sectorSample?.telemetry;
      if (!fallbackTelem) return null;
      return {
        index: bestIdx,
        distanceKm: Number(((bestIdx / Math.max(1, route.coordinates.length - 1)) * route.distanceKm).toFixed(2)),
        lat: bestCoord[1],
        lon: bestCoord[0],
        elevationM: fallbackElev,
        actualTempC: fallbackTelem.actualTempC,
        trueFeelTempC: fallbackTelem.trueFeelTempC,
        windKph: fallbackTelem.windKph,
        slopeDeg: sectorSample?.terrain.slopeDeg ?? 18,
        terrain: sectorSample?.terrain ?? {
          elevationM: fallbackElev,
          slopeDeg: 18,
          aspectDeg: 180,
          aspectCardinal: 'S',
        },
        telemetry: fallbackTelem,
      };
    };

    map.on('mousemove', (e: maplibregl.MapMouseEvent) => {
      const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - 14, e.point.y - 14],
        [e.point.x + 14, e.point.y + 14],
      ];

      const wpHits = map.getLayer('waypoint-circle')
        ? map.queryRenderedFeatures(bbox, { layers: ['waypoint-circle'] })
        : [];
      if (wpHits.length > 0) {
        map.getCanvas().style.cursor = 'pointer';
        const props = wpHits[0].properties as { name?: string; eleLabel?: string; badge?: string } | undefined;
        const geom = wpHits[0].geometry as GeoJSON.Point | undefined;
        if (props?.name && geom?.coordinates) {
          const el = document.createElement('div');
          el.style.cssText =
            'font-family:var(--font-display);font-size:11px;font-weight:600;color:#F5F7FA;background:rgba(20,22,26,0.92);padding:4px 8px;border-radius:8px;border:0.5px solid rgba(255,255,255,0.18);';
          el.textContent = `${props.badge ?? ''} · ${props.name} (${props.eleLabel ?? ''})`;
          hoverPopup.setLngLat(geom.coordinates as [number, number]).setDOMContent(el).addTo(map);
        }
        return;
      }

      hoverPopup.remove();

      const routeLayers = ['active-route-hit-layer', 'active-route-line', 'active-route-casing'].filter((id) =>
        Boolean(map.getLayer(id))
      );
      const routeHits =
        activeRouteRef.current && routeLayers.length > 0
          ? map.queryRenderedFeatures(bbox, { layers: routeLayers })
          : [];
      const nearRoute =
        routeHits.length > 0 ||
        (activeRouteRef.current ? isPointNearRouteScreen(e.point, activeRouteRef.current) : false);

      map.getCanvas().style.cursor = nearRoute ? 'pointer' : 'pointer';
    });

    map.on('mouseenter', 'active-route-hit-layer', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'active-route-hit-layer', () => {
      map.getCanvas().style.cursor = 'pointer';
    });

    map.on('click', 'active-route-hit-layer', (e: maplibregl.MapLayerMouseEvent) => {
      routeClickHandled = true;
      window.setTimeout(() => {
        routeClickHandled = false;
      }, 0);
      e.preventDefault();
      e.originalEvent?.stopPropagation();

      const snapped = snapClickToProfilePoint(e.lngLat.lng, e.lngLat.lat);
      if (snapped) {
        onScrubRoutePointRef.current?.(snapped);
        map.easeTo({
          center: [snapped.lon, snapped.lat],
          duration: 380,
          essential: true,
        });
      }
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (routeClickHandled || e.defaultPrevented) return;
      const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - 14, e.point.y - 14],
        [e.point.x + 14, e.point.y + 14],
      ];

      // 1. Intercept clicks on camp / hut / col / summit waypoints
      const wpLayers = ['waypoint-circle', 'waypoint-label'].filter((id) =>
        Boolean(map.getLayer(id))
      );
      if (wpLayers.length > 0) {
        const wpHits = map.queryRenderedFeatures(bbox, { layers: wpLayers });
        if (wpHits.length > 0) {
          const wpId = wpHits[0].properties?.id as string | undefined;
          const match = waypointsRef.current.find((w) => w.id === wpId);
          if (match) {
            e.preventDefault();
            onSelectWaypointRef.current?.(match);
            return;
          }
        }
      }

      // 2. Intercept clicks near active 3D route polyline BEFORE triggering onMountainTap
      if (activeRouteRef.current) {
        const routeLayers = ['active-route-line', 'active-route-casing'].filter((id) =>
          Boolean(map.getLayer(id))
        );
        const routeHits =
          routeLayers.length > 0
            ? map.queryRenderedFeatures(bbox, { layers: routeLayers })
            : [];
        const nearRoute =
          routeHits.length > 0 || isPointNearRouteScreen(e.point, activeRouteRef.current);

        if (nearRoute) {
          e.preventDefault();
          const snapped = snapClickToProfilePoint(e.lngLat.lng, e.lngLat.lat);
          if (snapped) {
            onScrubRoutePointRef.current?.(snapped);
            map.easeTo({
              center: [snapped.lon, snapped.lat],
              duration: 380,
              essential: true,
            });
          }
          return;
        }
      }

      onMountainTapRef.current(e.lngLat.lat, e.lngLat.lng);
    });

    map.on('movestart', () => {
      if (moveDebounceRef.current) {
        window.clearTimeout(moveDebounceRef.current);
        moveDebounceRef.current = null;
      }
      onCameraMovingRef.current?.(true);
    });

    map.on('moveend', () => {
      if (moveDebounceRef.current) window.clearTimeout(moveDebounceRef.current);
      moveDebounceRef.current = window.setTimeout(() => {
        onZoomChangeRef.current?.(map.getZoom());
        onCameraMovingRef.current?.(false);
      }, 150);
    });

    // Single rAF-debounced resize for mobile Safari orientation & address-bar changes
    let resizeRaf: number | null = null;
    const scheduleResize = () => {
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null;
        map.resize();
      });
    };
    const resizeObserver = new ResizeObserver(scheduleResize);
    resizeObserver.observe(container);
    window.addEventListener('orientationchange', scheduleResize);

    mapRef.current = map;

    return () => {
      hoverPopup.remove();
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
      resizeObserver.disconnect();
      window.removeEventListener('orientationchange', scheduleResize);
      if (moveDebounceRef.current) window.clearTimeout(moveDebounceRef.current);
      styleLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);


  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraTarget) return;

    if (cameraTarget.mode === 'globe') {
      map.flyTo({
        center: [cameraTarget.lon, cameraTarget.lat],
        zoom: 2.1,
        pitch: 0,
        bearing: 0,
        duration: 1600,
        essential: true,
      });
    } else if (cameraTarget.mode === 'waypoint') {
      map.flyTo({
        center: [cameraTarget.lon, cameraTarget.lat],
        zoom: 14.0,
        pitch: 60,
        duration: 850,
        essential: true,
      });
    } else {
      map.flyTo({
        center: [cameraTarget.lon, cameraTarget.lat],
        zoom: 12.6,
        pitch: 60,
        bearing: -28,
        duration: 1550,
        essential: true,
      });
    }
  }, [cameraTarget]);

  // Fit bounds when a hiking route is selected

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeRoute || activeRoute.coordinates.length < 2) return;

    const bounds = new maplibregl.LngLatBounds();
    for (const coord of activeRoute.coordinates) {
      bounds.extend(coord);
    }
    map.fitBounds(bounds, {
      padding: { top: 96, bottom: 90, left: 80, right: 410 },
      pitch: 58,
      maxZoom: 14.2,
      duration: 1350,
      essential: true,
    });
  }, [activeRoute]);

  // Sync GeoJSON massif ring, sector wedge, active route, and endpoints

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const syncLayers = () => {
      const ringSrc = map.getSource('massif-ring') as maplibregl.GeoJSONSource | undefined;
      const wedgeSrc = map.getSource('sector-wedge') as maplibregl.GeoJSONSource | undefined;
      const routeSrc = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
      const endSrc = map.getSource('route-endpoints') as maplibregl.GeoJSONSource | undefined;

      if (!ringSrc || !wedgeSrc || !routeSrc || !endSrc) return;

      if (selectedMountain) {
        ringSrc.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Polygon',
                coordinates: [buildMassifRingCoords(selectedMountain.lat, selectedMountain.lon)],
              },
            },
          ],
        });

        wedgeSrc.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { sector: activeSector },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  buildSectorWedgeCoords(
                    selectedMountain.lat,
                    selectedMountain.lon,
                    activeSector
                  ),
                ],
              },
            },
          ],
        });
      } else {
        ringSrc.setData({ type: 'FeatureCollection', features: [] });
        wedgeSrc.setData({ type: 'FeatureCollection', features: [] });
      }

      if (activeRoute && activeRoute.coordinates.length >= 2) {
        routeSrc.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { id: activeRoute.id },
              geometry: {
                type: 'LineString',
                coordinates: activeRoute.coordinates,
              },
            },
          ],
        });

        const start = activeRoute.coordinates[0];
        const end = activeRoute.coordinates[activeRoute.coordinates.length - 1];
        const endpointFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [
          {
            type: 'Feature',
            properties: { kind: 'start' },
            geometry: { type: 'Point', coordinates: start },
          },
          {
            type: 'Feature',
            properties: { kind: 'finish' },
            geometry: { type: 'Point', coordinates: end },
          },
        ];

        if (scrubPoint) {
          endpointFeatures.push({
            type: 'Feature',
            properties: { kind: 'scrub' },
            geometry: { type: 'Point', coordinates: [scrubPoint.lon, scrubPoint.lat] },
          });
        }

        endSrc.setData({ type: 'FeatureCollection', features: endpointFeatures });
      } else {
        routeSrc.setData({ type: 'FeatureCollection', features: [] });
        endSrc.setData({ type: 'FeatureCollection', features: [] });
      }
    };

    if (map.isStyleLoaded()) {
      syncLayers();
    } else {
      map.once('load', syncLayers);
    }
  }, [selectedMountain, activeSector, activeRoute, scrubPoint]);

  // Sync native WebGL GeoJSON summit pin & sector probe (zero DOM Marker LOD jitter)

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const syncPins = () => {
      const pinSrc = map.getSource('summit-pins') as maplibregl.GeoJSONSource | undefined;
      if (!pinSrc) return;

      if (!selectedMountain) {
        pinSrc.setData({ type: 'FeatureCollection', features: [] });
        return;
      }

      const isSummitActive = activeSector === 'SUMMIT';
      const summitElev =
        sectorSample && isSummitActive
          ? sectorSample.terrain.elevationM
          : selectedMountain.summitElevationM;

      const summitLabel =
        sectorSample && isSummitActive
          ? `${selectedMountain.name} · ${formatElevation(summitElev, units.elev)}\nFeel ${formatTemp(sectorSample.telemetry.trueFeelTempC, units.temp)} · ${formatWindValue(sectorSample.telemetry.windKph, units.wind)} ${windUnitLabel(units.wind)}`
          : `${selectedMountain.name} · ${formatElevation(summitElev, units.elev)}`;

      const features: GeoJSON.Feature<GeoJSON.Point>[] = [
        {
          type: 'Feature',
          properties: {
            kind: 'summit',
            active: isSummitActive ? 1 : 0,
            label: summitLabel,
          },
          geometry: {
            type: 'Point',
            coordinates: [selectedMountain.lon, selectedMountain.lat],
          },
        },
      ];

      if (!isSummitActive && sectorSample) {
        features.push({
          type: 'Feature',
          properties: {
            kind: 'sector',
            active: 1,
            label: `${formatSectorTitle(activeSector)} · ${formatElevation(sectorSample.terrain.elevationM, units.elev)}\nFeel ${formatTemp(sectorSample.telemetry.trueFeelTempC, units.temp)} · ${formatWindValue(sectorSample.telemetry.windKph, units.wind)} ${windUnitLabel(units.wind)}`,
          },
          geometry: {
            type: 'Point',
            coordinates: [sectorSample.lon, sectorSample.lat],
          },
        });
      }

      pinSrc.setData({ type: 'FeatureCollection', features });
    };

    if (map.isStyleLoaded()) {
      syncPins();
    } else {
      map.once('load', syncPins);
    }
  }, [selectedMountain, activeSector, sectorSample, units]);

  // Sync Mountain Waypoints (Base Camp, C1-C4, Alpine Huts, Cols, Summit)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const syncWaypoints = () => {
      const src = map.getSource('mountain-waypoints') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData({
        type: 'FeatureCollection',
        features: waypoints.map((wp) => ({
          type: 'Feature',
          properties: {
            id: wp.id,
            name: wp.name,
            kind: wp.kind,
            badge: wp.badge,
            eleLabel: formatElevation(wp.elevationM, units.elev),
          },
          geometry: {
            type: 'Point',
            coordinates: [wp.lon, wp.lat],
          },
        })),
      });
    };

    if (map.isStyleLoaded()) {
      syncWaypoints();
    } else {
      map.once('load', syncWaypoints);
    }
  }, [waypoints, units.elev]);

  // Pause any in-flight camera animation when viewport is 100% covered

  useEffect(() => {
    if (isMapCovered) {
      mapRef.current?.stop();
    }
  }, [isMapCovered]);

  // Toggle 3D Terrain Overlay Mode (Standard | Slope | Aspect)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    if (map.getLayer('slope-overlay-layer')) {
      map.setLayoutProperty(
        'slope-overlay-layer',
        'visibility',
        terrainMode === 'slope' ? 'visible' : 'none'
      );
    }
    if (map.getLayer('aspect-overlay-layer')) {
      map.setLayoutProperty(
        'aspect-overlay-layer',
        'visibility',
        terrainMode === 'aspect' ? 'visible' : 'none'
      );
    }
  }, [terrainMode]);

  // Fade out left-side map controls in Immersive Telemetry Mode

  useEffect(() => {
    const ctrl = containerRef.current?.querySelector('.maplibregl-ctrl-top-left') as HTMLElement | null;
    if (!ctrl) return;
    ctrl.style.transition = 'opacity 220ms ease, transform 220ms ease';
    ctrl.style.willChange = 'transform, opacity';
    ctrl.style.opacity = hideControls ? '0' : '1';
    ctrl.style.pointerEvents = hideControls ? 'none' : 'auto';
    ctrl.style.transform = hideControls ? 'scale(0.96)' : 'scale(1)';
  }, [hideControls]);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100dvh',
        minHeight: '100dvh',
        overflow: 'hidden',
        touchAction: 'none',
        backgroundColor: '#0B0D0F',
        visibility: isMapCovered ? 'hidden' : 'visible',
      }}
    />
  );
}
