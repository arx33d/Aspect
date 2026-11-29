import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { AuthModal } from './components/AuthModal';
import { SearchPill } from './components/SearchPill';
import { TelemetryDrawer } from './components/TelemetryDrawer';
import { WeatherStationModal } from './components/WeatherStationModal';
import { auth } from './firebase';
import { reverseGeocodeLocation } from './core/geocoding';
import { getSectorBearing, offsetLatLon } from './core/terrain';
import type {
  HikingRoute,
  MountainSector,
  MountainWaypoint,
  RouteProfilePoint,
  SearchResult,
  SectorSample,
  SelectedMountain,
  TerrainOverlayMode,
  UnitPrefs,
} from './core/types';
import {
  getCachedForecast,
  getCachedRoutes,
  getCachedSector,
  setCachedForecast,
  setCachedRoutes,
  setCachedSector,
} from './core/offlineCache';
import { parseUrlState, syncUrlState } from './core/urlState';
import { sampleTerrainAt } from './map/demTileSampler';
import { CameraTarget, TerrainMap } from './map/TerrainMap';
import { fetchOpenMeteoForecast, FullWeatherForecast } from './services/openMeteo';
import {
  fetchHikingRoutesNearPeak,
  fetchMountainWaypoints,
  sampleRouteProfile,
  snapToNearestPeak,
} from './services/overpassRoutes';
import {
  getPeakSaveId,
  getRouteSaveId,
  loadSavedItems,
  removePeakItem,
  removeRouteItem,
  savePeakItem,
  saveRouteItem,
  type SavedPeak,
  type SavedRoute,
} from './services/cloudSaves';

const INITIAL_PEAK = {
  name: 'Mont Blanc',
  subtitle: 'Alps · France / Italy',
  lat: 45.8326,
  lon: 6.8652,
  zoom: 12.5,
  pitch: 60,
  bearing: -28,
};

const SECTOR_FLANK_RADIUS_M = 850;
const ALL_SECTORS: readonly MountainSector[] = ['SUMMIT', 'N', 'E', 'S', 'W'];

function syncSampleWithForecast(
  sample: SectorSample,
  data: FullWeatherForecast
): SectorSample {
  const cur = data.hourly[data.currentIndex];
  if (!cur) return sample;
  return {
    ...sample,
    telemetry: {
      ...sample.telemetry,
      actualTempC: cur.tempC,
      trueFeelTempC: cur.apparentTempC,
      freezingLevelM: cur.freezingLevelM,
      pressureHpa: cur.surfacePressureHpa,
      dewPointC: cur.dewPointC,
      relativeHumidityPct: cur.relativeHumidityPct,
      windKph: cur.windKph,
      gustKph: cur.gustKph,
      windDirDeg: cur.windDirDeg,
      uvIndex: cur.uvIndex,
      precipProbPct: cur.precipProbPct,
      directIrradianceWm2: cur.directRadiationWm2,
      diffuseIrradianceWm2: cur.diffuseRadiationWm2,
    },
  };
}

export function App() {
  const [selectedMountain, setSelectedMountain] = useState<SelectedMountain | null>(null);
  const [activeSector, setActiveSector] = useState<MountainSector>('SUMMIT');
  const [sectorSample, setSectorSample] = useState<SectorSample | null>(null);
  const [routes, setRoutes] = useState<HikingRoute[]>([]);
  const [isLoadingRoutes, setIsLoadingRoutes] = useState(false);
  const [activeRoute, setActiveRoute] = useState<HikingRoute | null>(null);
  const [routeProfile, setRouteProfile] = useState<RouteProfilePoint[]>([]);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [scrubPoint, setScrubPoint] = useState<RouteProfilePoint | null>(null);
  const [waypoints, setWaypoints] = useState<MountainWaypoint[]>([]);
  const [activeWaypointId, setActiveWaypointId] = useState<string | null>(null);

  const [cameraTarget, setCameraTarget] = useState<CameraTarget | null>(null);
  const [units, setUnits] = useState<UnitPrefs>({ temp: 'C', elev: 'm', wind: 'kmh' });
  const [terrainMode, setTerrainMode] = useState<TerrainOverlayMode>('standard');
  const [isOfflineCached, setIsOfflineCached] = useState(false);
  const [isSampling, setIsSampling] = useState(false);
  const [isGlobeView, setIsGlobeView] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const [isDrawerCollapsed, setIsDrawerCollapsed] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const [isTelemetryFullScreen, setIsTelemetryFullScreen] = useState(false);
  const [isWeatherOpen, setIsWeatherOpen] = useState(false);
  const [forecast, setForecast] = useState<FullWeatherForecast | null>(null);
  const [isLoadingForecast, setIsLoadingForecast] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const [closeSettingsSeq, setCloseSettingsSeq] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [savedPeaks, setSavedPeaks] = useState<SavedPeak[]>([]);
  const [savedRoutes, setSavedRoutes] = useState<SavedRoute[]>([]);
  const [cloudSynced, setCloudSynced] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      loadSavedItems(nextUser?.uid ?? null).then(({ peaks, routes, cloudSynced: synced }) => {
        setSavedPeaks(peaks);
        setSavedRoutes(routes);
        setCloudSynced(synced);
      });
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const initialUrlStateRef = useRef(parseUrlState());
  const pendingUrlRouteIdRef = useRef<string | undefined>(initialUrlStateRef.current?.routeId);
  const targetSeqRef = useRef(0);
  const mountainSeqRef = useRef(0);
  const sectorSeqRef = useRef(0);
  const routeAbortRef = useRef<AbortController | null>(null);
  const sectorCacheRef = useRef<Map<MountainSector, SectorSample>>(new Map());

  const nextTarget = useCallback((lat: number, lon: number, mode: CameraTarget['mode']) => {
    targetSeqRef.current += 1;
    setCameraTarget({ id: targetSeqRef.current, lat, lon, mode });
  }, []);

  // Pre-warm all 5 sectors in background so switching Summit | N | E | S | W is 0ms instant
  const prewarmSectors = useCallback(
    (mountain: SelectedMountain, seq: number) => {
      for (const sector of ALL_SECTORS) {
        if (sector === 'SUMMIT') continue;
        const bearing = getSectorBearing(sector)!;
        const target = offsetLatLon(
          mountain.lat,
          mountain.lon,
          bearing,
          SECTOR_FLANK_RADIUS_M
        );
        sampleTerrainAt(target.lat, target.lon)
          .then(({ terrain, telemetry }) => {
            if (seq !== mountainSeqRef.current) return;
            sectorCacheRef.current.set(sector, {
              sector,
              lat: target.lat,
              lon: target.lon,
              terrain,
              telemetry,
            });
          })
          .catch(() => {});
      }
    },
    []
  );

  const loadSectorTelemetry = useCallback(
    async (mountain: SelectedMountain, sector: MountainSector) => {
      // Instant microsecond hit from pre-warmed sector cache
      const cached = sectorCacheRef.current.get(sector);
      if (cached) {
        setSectorSample(cached);
        setIsSampling(false);
        return;
      }

      const seq = ++sectorSeqRef.current;
      setIsSampling(true);
      try {
        const bearing = getSectorBearing(sector);
        const target =
          bearing === null
            ? { lat: mountain.lat, lon: mountain.lon }
            : offsetLatLon(mountain.lat, mountain.lon, bearing, SECTOR_FLANK_RADIUS_M);

        const { terrain, telemetry } = await sampleTerrainAt(target.lat, target.lon);
        if (seq !== sectorSeqRef.current) return;

        const sample: SectorSample = {
          sector,
          lat: target.lat,
          lon: target.lon,
          terrain,
          telemetry,
        };
        sectorCacheRef.current.set(sector, sample);
        setSectorSample(sample);
        setIsOfflineCached(false);
        setCachedSector(mountain.lat, mountain.lon, sector, sample).catch(() => {});

        fetchOpenMeteoForecast(target.lat, target.lon, terrain.elevationM)
          .then((data) => {
            if (seq !== sectorSeqRef.current) return;
            const synced = syncSampleWithForecast(sample, data);
            sectorCacheRef.current.set(sector, synced);
            setSectorSample(synced);
            setForecast(data);
            setCachedSector(mountain.lat, mountain.lon, sector, synced).catch(() => {});
            setCachedForecast(target.lat, target.lon, data).catch(() => {});
          })
          .catch(async () => {
            const cachedForecast = await getCachedForecast(target.lat, target.lon);
            if (cachedForecast && seq === sectorSeqRef.current) {
              const synced = syncSampleWithForecast(sample, cachedForecast);
              sectorCacheRef.current.set(sector, synced);
              setSectorSample(synced);
              setForecast(cachedForecast);
              setIsOfflineCached(true);
            }
          });
      } catch (err) {
        const cachedSector = await getCachedSector(mountain.lat, mountain.lon, sector);
        if (cachedSector && seq === sectorSeqRef.current) {
          sectorCacheRef.current.set(sector, cachedSector);
          setSectorSample(cachedSector);
          setIsOfflineCached(true);
        } else {
          console.error('Failed to sample sector DEM:', err);
        }
      } finally {
        if (seq === sectorSeqRef.current) {
          setIsSampling(false);
        }
      }
    },
    []
  );

  const activateMountain = useCallback(
    async (
      name: string,
      subtitle: string,
      lat: number,
      lon: number,
      flyTo = false,
      openDrawer = !isMobile
    ) => {
      const seq = ++mountainSeqRef.current;
      routeAbortRef.current?.abort();
      const controller = new AbortController();
      routeAbortRef.current = controller;

      // 0ms immediate UI update so click response is instantaneous
      sectorCacheRef.current.clear();
      setActiveSector('SUMMIT');
      setActiveRoute(null);
      setRouteProfile([]);
      setScrubPoint(null);
      setWaypoints([]);
      setActiveWaypointId(null);
      setRoutes([]);
      setIsLoadingRoutes(true);
      if (openDrawer) {
        setIsDrawerCollapsed(false);
      }

      const optimisticMountain: SelectedMountain = {
        id: `peak-${lat.toFixed(4)}-${lon.toFixed(4)}`,
        name,
        subtitle,
        lat,
        lon,
        summitElevationM: 0,
      };
      setSelectedMountain(optimisticMountain);

      if (flyTo) {
        setIsGlobeView(false);
        nextTarget(lat, lon, 'peak');
      }

      try {
        const { terrain, telemetry } = await sampleTerrainAt(lat, lon);
        if (seq !== mountainSeqRef.current) return;

        const mountain: SelectedMountain = {
          ...optimisticMountain,
          summitElevationM: terrain.elevationM,
        };
        const summitSample: SectorSample = {
          sector: 'SUMMIT',
          lat,
          lon,
          terrain,
          telemetry,
        };

        sectorCacheRef.current.set('SUMMIT', summitSample);
        setSelectedMountain(mountain);
        setSectorSample(summitSample);
        setIsOfflineCached(false);
        setCachedSector(lat, lon, 'SUMMIT', summitSample).catch(() => {});
        prewarmSectors(mountain, seq);

        // Fetch live elevation-interpolated Open-Meteo data immediately so 3D pin,
        // Telemetry Drawer, and Full Forecast display identical numbers
        fetchOpenMeteoForecast(lat, lon, terrain.elevationM)
          .then((data) => {
            if (seq !== mountainSeqRef.current) return;
            setForecast(data);
            const synced = syncSampleWithForecast(summitSample, data);
            sectorCacheRef.current.set('SUMMIT', synced);
            setSectorSample((cur) =>
              cur && cur.sector === 'SUMMIT' ? synced : cur
            );
            setCachedSector(lat, lon, 'SUMMIT', synced).catch(() => {});
            setCachedForecast(lat, lon, data).catch(() => {});
          })
          .catch(async () => {
            const cachedForecast = await getCachedForecast(lat, lon);
            if (cachedForecast && seq === mountainSeqRef.current) {
              setForecast(cachedForecast);
              const synced = syncSampleWithForecast(summitSample, cachedForecast);
              sectorCacheRef.current.set('SUMMIT', synced);
              setSectorSample((cur) =>
                cur && cur.sector === 'SUMMIT' ? synced : cur
              );
              setIsOfflineCached(true);
            }
          });

        const [routesOutcome, waypointsOutcome] = await Promise.allSettled([
          fetchHikingRoutesNearPeak(
            lat,
            lon,
            controller.signal,
            name,
            terrain.elevationM,
            async (rLat, rLon) => (await sampleTerrainAt(rLat, rLon)).terrain.elevationM
          ),
          fetchMountainWaypoints(
            lat,
            lon,
            name,
            terrain.elevationM,
            async (wLat, wLon) => (await sampleTerrainAt(wLat, wLon)).terrain.elevationM,
            controller.signal
          ),
        ]);
        if (seq !== mountainSeqRef.current) return;

        if (waypointsOutcome.status === 'fulfilled') {
          setWaypoints(waypointsOutcome.value);
        }

        let fetchedRoutes =
          routesOutcome.status === 'fulfilled' ? routesOutcome.value : [];
        if (fetchedRoutes.length > 0) {
          setCachedRoutes(lat, lon, fetchedRoutes).catch(() => {});
        } else {
          const cachedRoutes = await getCachedRoutes(lat, lon);
          if (cachedRoutes && cachedRoutes.length > 0 && seq === mountainSeqRef.current) {
            fetchedRoutes = cachedRoutes;
            setIsOfflineCached(true);
          }
        }
        setRoutes(fetchedRoutes);

        if (pendingUrlRouteIdRef.current) {
          const targetRouteId = pendingUrlRouteIdRef.current;
          pendingUrlRouteIdRef.current = undefined;
          const match = fetchedRoutes.find((r) => r.id === targetRouteId);
          if (match) {
            setActiveRoute(match);
            sampleRouteProfile(match, sampleTerrainAt, 14)
              .then(({ points, elevationGainM }) => {
                if (seq !== mountainSeqRef.current) return;
                setRouteProfile(points);
                setActiveRoute((prev) =>
                  prev && prev.id === match.id ? { ...prev, elevationGainM } : prev
                );
              })
              .catch(() => {});
          }
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const [cachedSummit, cachedRoutes] = await Promise.all([
            getCachedSector(lat, lon, 'SUMMIT'),
            getCachedRoutes(lat, lon),
          ]);
          if (cachedSummit && seq === mountainSeqRef.current) {
            const mountain: SelectedMountain = {
              ...optimisticMountain,
              summitElevationM: cachedSummit.terrain.elevationM,
            };
            sectorCacheRef.current.set('SUMMIT', cachedSummit);
            setSelectedMountain(mountain);
            setSectorSample(cachedSummit);
            if (cachedRoutes) setRoutes(cachedRoutes);
            setIsOfflineCached(true);
          } else {
            console.error('Failed to activate mountain:', err);
          }
        }
      } finally {
        if (seq === mountainSeqRef.current) {
          setIsLoadingRoutes(false);
        }
      }
    },
    [nextTarget, prewarmSectors, isMobile]
  );

  // Initialize from URL query params (if present) or Mont Blanc once on mount
  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    const urlInit = initialUrlStateRef.current;
    const initLat = urlInit?.lat ?? INITIAL_PEAK.lat;
    const initLon = urlInit?.lon ?? INITIAL_PEAK.lon;
    const initName =
      urlInit?.name ?? (urlInit ? `Peak ${initLat.toFixed(2)}°, ${initLon.toFixed(2)}°` : INITIAL_PEAK.name);
    const initSub = urlInit ? 'Shared Location' : INITIAL_PEAK.subtitle;

    activateMountain(
      initName,
      initSub,
      initLat,
      initLon,
      false,
      !isMobile
    ).then(() => {
      if (urlInit?.sector && urlInit.sector !== 'SUMMIT') {
        setActiveSector(urlInit.sector);
        loadSectorTelemetry(
          {
            id: `peak-${initLat.toFixed(4)}-${initLon.toFixed(4)}`,
            name: initName,
            subtitle: initSub,
            lat: initLat,
            lon: initLon,
            summitElevationM: 0,
          },
          urlInit.sector
        );
      }
    });
    return () => {
      routeAbortRef.current?.abort();
    };
  }, [activateMountain, isMobile, loadSectorTelemetry]);

  // Keep URL query params in sync with active peak, sector, and route
  useEffect(() => {
    if (!selectedMountain) return;
    syncUrlState({
      lat: selectedMountain.lat,
      lon: selectedMountain.lon,
      sector: activeSector,
      routeId: activeRoute?.id ?? null,
      name: selectedMountain.name,
    });
  }, [selectedMountain, activeSector, activeRoute]);

  // Instant 0ms click-to-select: immediately sample DEM & show highlight, snap peak name in background
  const handleMountainTap = useCallback(
    async (lat: number, lon: number) => {
      // On phones, tapping the map while Telemetry is open closes Telemetry without selecting a new point
      if (isMobile && !isDrawerCollapsed) {
        setIsDrawerCollapsed(true);
        return;
      }

      const tapSeq = mountainSeqRef.current + 1;
      const fallbackTitle = `Peak ${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;

      // Start immediate DEM activation at clicked point (0ms UI update; keep drawer collapsed on phone)
      activateMountain(fallbackTitle, 'Sampling terrain...', lat, lon, false, !isMobile);

      // Resolve nearest peak / reverse geocode in parallel without blocking the click
      Promise.all([
        snapToNearestPeak(lat, lon).catch(() => null),
        reverseGeocodeLocation(lat, lon).catch(() => null),
      ]).then(([snapped, reverseName]) => {
        if (mountainSeqRef.current !== tapSeq) return;
        if (snapped) {
          setSelectedMountain((prev) =>
            prev
              ? {
                  ...prev,
                  name: snapped.name,
                  subtitle: snapped.subtitle,
                }
              : prev
          );
        } else if (reverseName) {
          setSelectedMountain((prev) =>
            prev
              ? {
                  ...prev,
                  name: reverseName,
                  subtitle: 'Alpine Sector',
                }
              : prev
          );
        }
      });
    },
    [activateMountain, isMobile, isDrawerCollapsed]
  );

  const handleSelectLocation = useCallback(
    (result: SearchResult) => {
      activateMountain(
        result.name,
        result.subtitle,
        result.lat,
        result.lon,
        true,
        !isMobile
      );
    },
    [activateMountain, isMobile]
  );

  const handleSelectSector = useCallback(
    (sector: MountainSector) => {
      setActiveSector(sector);
      if (selectedMountain) {
        loadSectorTelemetry(selectedMountain, sector);
      }
    },
    [selectedMountain, loadSectorTelemetry]
  );

  const handleSelectRoute = useCallback(async (route: HikingRoute | null) => {
    setScrubPoint(null);
    setActiveRoute(route);
    if (!route) {
      setRouteProfile([]);
      return;
    }

    setIsLoadingProfile(true);
    try {
      const { points, elevationGainM } = await sampleRouteProfile(route, sampleTerrainAt, 14);
      setRouteProfile(points);
      setRoutes((prev) =>
        prev.map((r) => (r.id === route.id ? { ...r, elevationGainM } : r))
      );
      setActiveRoute((prev) =>
        prev && prev.id === route.id ? { ...prev, elevationGainM } : prev
      );
    } catch (err) {
      console.error('Failed to sample route profile:', err);
    } finally {
      setIsLoadingProfile(false);
    }
  }, []);

  const handleSelectWaypoint = useCallback(
    async (wp: MountainWaypoint) => {
      setActiveWaypointId(wp.id);
      setScrubPoint(null);
      setIsGlobeView(false);
      nextTarget(wp.lat, wp.lon, 'waypoint');
      setIsSampling(true);
      try {
        const { terrain, telemetry } = await sampleTerrainAt(wp.lat, wp.lon);
        setSectorSample({
          sector: activeSector,
          lat: wp.lat,
          lon: wp.lon,
          terrain: {
            ...terrain,
            elevationM: wp.elevationM || terrain.elevationM,
          },
          telemetry,
        });
      } catch {
        // Keep existing telemetry if offline
      } finally {
        setIsSampling(false);
      }
    },
    [activeSector, nextTarget]
  );

  const handleGlobalView = useCallback(() => {
    const lat = selectedMountain?.lat ?? INITIAL_PEAK.lat;
    const lon = selectedMountain?.lon ?? INITIAL_PEAK.lon;
    if (isGlobeView) {
      setIsGlobeView(false);
      nextTarget(lat, lon, 'peak');
    } else {
      setIsGlobeView(true);
      if (isMobile) {
        setIsDrawerCollapsed(true);
      }
      nextTarget(lat, lon, 'globe');
    }
  }, [isGlobeView, isMobile, selectedMountain, nextTarget]);

  const handleOpenFullForecast = useCallback(async () => {
    if (!selectedMountain) return;
    setIsWeatherOpen(true);
    setIsLoadingForecast(true);
    setForecastError(null);
    const targetLat = sectorSample?.lat ?? selectedMountain.lat;
    const targetLon = sectorSample?.lon ?? selectedMountain.lon;
    const targetElev =
      sectorSample?.terrain.elevationM ?? selectedMountain.summitElevationM;

    try {
      const data = await fetchOpenMeteoForecast(targetLat, targetLon, targetElev);
      setForecast(data);
      setCachedForecast(targetLat, targetLon, data).catch(() => {});
    } catch (err) {
      const cached = await getCachedForecast(targetLat, targetLon);
      if (cached) {
        setForecast(cached);
        setIsOfflineCached(true);
      } else {
        setForecastError((err as Error).message || 'Failed to load Open-Meteo forecast');
      }
    } finally {
      setIsLoadingForecast(false);
    }
  }, [selectedMountain, sectorSample]);

  const handleShareLink = useCallback(async (): Promise<boolean> => {
    if (!selectedMountain) return false;
    const shareUrl = window.location.href;
    const title = `${selectedMountain.name} · Aspect`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && isMobile) {
      try {
        await navigator.share({ title, url: shareUrl });
        return true;
      } catch {
        // Fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      return true;
    } catch {
      return false;
    }
  }, [selectedMountain, isMobile]);

  const handleZoomChange = useCallback((zoom: number) => {
    setIsGlobeView(zoom < 4.5);
  }, []);

  const isCameraSettlingRef = useRef(false);
  const handleCameraMovingChange = useCallback((isMoving: boolean) => {
    isCameraSettlingRef.current = isMoving;
    // Cancel speculative background Overpass/route fetches while actively panning/flying
    if (isMoving && routeAbortRef.current && !isWeatherOpen) {
      // Only abort if no route is locked yet and user is actively dragging the globe
      if (isGlobeView) {
        routeAbortRef.current.abort();
      }
    }
  }, [isWeatherOpen, isGlobeView]);

  const hideFloatingChrome = isMobile
    ? !isDrawerCollapsed
    : !isDrawerCollapsed && isTelemetryFullScreen;

  const isMapCovered = isWeatherOpen;

  return (
    <main style={{ position: 'relative', width: '100vw', height: '100dvh', minHeight: '100dvh', overflow: 'hidden' }}>
      <TerrainMap
        initialCenter={{
          ...INITIAL_PEAK,
          lat: initialUrlStateRef.current?.lat ?? INITIAL_PEAK.lat,
          lon: initialUrlStateRef.current?.lon ?? INITIAL_PEAK.lon,
        }}
        cameraTarget={cameraTarget}
        selectedMountain={selectedMountain}
        activeSector={activeSector}
        sectorSample={sectorSample}
        activeRoute={activeRoute}
        routeProfile={routeProfile}
        waypoints={waypoints}
        scrubPoint={scrubPoint}
        units={units}
        terrainMode={terrainMode}
        hideControls={hideFloatingChrome}
        isMapCovered={isMapCovered}
        onMountainTap={handleMountainTap}
        onScrubRoutePoint={setScrubPoint}
        onSelectWaypoint={handleSelectWaypoint}
        onZoomChange={handleZoomChange}
        onGlobalView={handleGlobalView}
        onCameraMovingChange={handleCameraMovingChange}
      />

      <SearchPill
        activeLocationName={selectedMountain?.name ?? INITIAL_PEAK.name}
        units={units}
        terrainMode={terrainMode}
        isGlobeView={isGlobeView}
        isMobile={isMobile}
        hideSearchOnMobile={isMobile && !isDrawerCollapsed}
        hideAllChrome={hideFloatingChrome}
        closeSettingsSeq={closeSettingsSeq}
        user={user}
        onSelectLocation={handleSelectLocation}
        onToggleTempUnit={() =>
          setUnits((u) => ({ ...u, temp: u.temp === 'C' ? 'F' : 'C' }))
        }
        onToggleElevUnit={() =>
          setUnits((u) => ({ ...u, elev: u.elev === 'm' ? 'ft' : 'm' }))
        }
        onToggleWindUnit={() =>
          setUnits((u) => ({ ...u, wind: u.wind === 'kmh' ? 'mph' : 'kmh' }))
        }
        onChangeTerrainMode={setTerrainMode}
        onGlobalView={handleGlobalView}
        onOpenAuth={() => {
          setCloseSettingsSeq((s) => s + 1);
          setIsAuthOpen(true);
        }}
      />

      <TelemetryDrawer
        selectedMountain={selectedMountain}
        activeSector={activeSector}
        sectorSample={sectorSample}
        activeRoutePoint={scrubPoint}
        routes={routes}
        isLoadingRoutes={isLoadingRoutes}
        activeRoute={activeRoute}
        routeProfile={routeProfile}
        isLoadingProfile={isLoadingProfile}
        units={units}
        isSampling={isSampling}
        isCollapsed={isDrawerCollapsed}
        isMobile={isMobile}
        isFullScreen={isTelemetryFullScreen}
        isOfflineCached={isOfflineCached}
        waypoints={waypoints}
        activeWaypointId={activeWaypointId}
        onSelectWaypoint={handleSelectWaypoint}
        onShareLink={handleShareLink}
        isPeakSaved={
          selectedMountain
            ? savedPeaks.some((p) => p.id === getPeakSaveId(selectedMountain.lat, selectedMountain.lon))
            : false
        }
        savedRouteIds={
          new Set(
            selectedMountain
              ? routes
                  .filter((r) =>
                    savedRoutes.some(
                      (sr) => sr.id === getRouteSaveId(selectedMountain.lat, selectedMountain.lon, r.id)
                    )
                  )
                  .map((r) => r.id)
              : []
          )
        }
        onToggleSavePeak={async () => {
          if (!selectedMountain) return;
          const uid = user?.uid ?? null;
          const id = getPeakSaveId(selectedMountain.lat, selectedMountain.lon);
          if (savedPeaks.some((p) => p.id === id)) {
            setSavedPeaks((prev) => prev.filter((p) => p.id !== id));
            await removePeakItem(uid, id);
          } else {
            const saved = await savePeakItem(uid, selectedMountain);
            setSavedPeaks((prev) => [saved, ...prev.filter((p) => p.id !== id)]);
          }
        }}
        onToggleSaveRoute={async (route) => {
          if (!selectedMountain) return;
          const uid = user?.uid ?? null;
          const id = getRouteSaveId(selectedMountain.lat, selectedMountain.lon, route.id);
          if (savedRoutes.some((r) => r.id === id)) {
            setSavedRoutes((prev) => prev.filter((r) => r.id !== id));
            await removeRouteItem(uid, id);
          } else {
            const saved = await saveRouteItem(uid, selectedMountain, route);
            setSavedRoutes((prev) => [saved, ...prev.filter((r) => r.id !== id)]);
          }
        }}
        onToggleCollapse={() => {
          setCloseSettingsSeq((s) => s + 1);
          setIsDrawerCollapsed((c) => {
            if (!c) setIsTelemetryFullScreen(false);
            return !c;
          });
        }}
        onToggleFullScreen={() => {
          setCloseSettingsSeq((s) => s + 1);
          setIsTelemetryFullScreen((f) => !f);
        }}
        onSelectSector={(sector) => {
          setCloseSettingsSeq((s) => s + 1);
          handleSelectSector(sector);
        }}
        onSelectRoute={(route) => {
          setCloseSettingsSeq((s) => s + 1);
          handleSelectRoute(route);
        }}
        onScrubRoutePoint={setScrubPoint}
        onOpenFullForecast={() => {
          setCloseSettingsSeq((s) => s + 1);
          handleOpenFullForecast();
        }}
      />

      {selectedMountain && (
        <WeatherStationModal
          isOpen={isWeatherOpen}
          isMobile={isMobile}
          mountain={selectedMountain}
          activeSector={activeSector}
          sectorSample={sectorSample}
          forecast={forecast}
          isLoading={isLoadingForecast}
          errorMsg={forecastError}
          units={units}
          onClose={() => setIsWeatherOpen(false)}
        />
      )}

      <AuthModal
        isOpen={isAuthOpen}
        user={user}
        cloudSynced={cloudSynced}
        savedPeaks={savedPeaks}
        savedRoutes={savedRoutes}
        units={units}
        onSelectSavedPeak={(peak) => {
          activateMountain(peak.name, peak.subtitle, peak.lat, peak.lon, true, true);
        }}
        onRemoveSavedPeak={async (id) => {
          setSavedPeaks((prev) => prev.filter((p) => p.id !== id));
          await removePeakItem(user?.uid ?? null, id);
        }}
        onSelectSavedRoute={(saved) => {
          activateMountain(saved.peakName, 'Saved Route', saved.peakLat, saved.peakLon, true, true);
          handleSelectRoute(saved.route);
        }}
        onRemoveSavedRoute={async (id) => {
          setSavedRoutes((prev) => prev.filter((r) => r.id !== id));
          await removeRouteItem(user?.uid ?? null, id);
        }}
        onToggleTempUnit={() =>
          setUnits((u) => ({ ...u, temp: u.temp === 'C' ? 'F' : 'C' }))
        }
        onToggleElevUnit={() =>
          setUnits((u) => ({ ...u, elev: u.elev === 'm' ? 'ft' : 'm' }))
        }
        onToggleWindUnit={() =>
          setUnits((u) => ({ ...u, wind: u.wind === 'kmh' ? 'mph' : 'kmh' }))
        }
        onClose={() => setIsAuthOpen(false)}
      />
    </main>
  );
}

export default App;
