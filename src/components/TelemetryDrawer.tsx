import { ReactNode, useEffect, useRef, useState } from 'react';
import { useSheetGesture } from '../hooks/useSheetGesture';
import {
  classifySlopeSeverity,
  classifySolarSeverity,
  classifyTempSeverity,
  classifyWindSeverity,
  computeExposureIndex,
} from '../core/severity';
import { formatSectorTitle } from '../core/terrain';
import { analyzeRoute, type TerrainClass } from '../core/trailAnalyzer';
import type {
  HikingRoute,
  MountainSector,
  MountainWaypoint,
  RouteProfilePoint,
  SectorSample,
  SelectedMountain,
  UnitPrefs,
} from '../core/types';
import {
  formatElevation,
  formatTemp,
  formatWindValue,
  windUnitLabel,
} from '../core/units';
import { RouteProfileChart } from './RouteProfileChart';
import { SegmentedControl } from './SegmentedControl';
import { MicroSeverityBar } from './TelemetryGauge';

interface TelemetryDrawerProps {
  selectedMountain: SelectedMountain | null;
  activeSector: MountainSector;
  sectorSample: SectorSample | null;
  activeRoutePoint: RouteProfilePoint | null;
  routes: readonly HikingRoute[];
  isLoadingRoutes: boolean;
  activeRoute: HikingRoute | null;
  routeProfile: readonly RouteProfilePoint[];
  isLoadingProfile: boolean;
  units: UnitPrefs;
  isSampling: boolean;
  isCollapsed: boolean;
  isMobile: boolean;
  isFullScreen?: boolean;
  isOfflineCached?: boolean;
  waypoints?: readonly MountainWaypoint[];
  activeWaypointId?: string | null;
  onSelectWaypoint?: (wp: MountainWaypoint) => void;
  isPeakSaved?: boolean;
  savedRouteIds?: ReadonlySet<string>;
  onToggleSavePeak?: () => void;
  onToggleSaveRoute?: (route: HikingRoute) => void;
  onShareLink?: () => Promise<boolean> | void;
  onToggleCollapse: () => void;
  onToggleFullScreen?: () => void;
  onMobileDetentChange?: (detent: 'peek' | 'half' | 'full') => void;
  onSelectSector: (sector: MountainSector) => void;
  onSelectRoute: (route: HikingRoute | null) => void;
  onScrubRoutePoint: (pt: RouteProfilePoint | null) => void;
  onOpenFullForecast: () => void;
}

const SECTORS: ReadonlyArray<{ key: MountainSector; label: string }> = [
  { key: 'SUMMIT', label: 'Summit' },
  { key: 'N', label: 'N' },
  { key: 'E', label: 'E' },
  { key: 'S', label: 'S' },
  { key: 'W', label: 'W' },
];

function InsetFoldout({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div
      style={{
        borderRadius: 18,
        background: 'var(--inset-tile-bg)',
        border: '1px solid var(--inset-tile-border)',
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '12px 15px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <span
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 12,
            fontWeight: 600,
            color: '#F5F7FA',
            letterSpacing: '-0.01em',
          }}
        >
          {title}
        </span>
        <span className={`aspect-chevron${open ? ' is-open' : ''}`} aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
            <path
              d="M4 6L8 10L12 6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>
      <div className={`aspect-accordion-grid${open ? ' is-open' : ''}`}>
        <div className="aspect-accordion-inner">
          <div
            style={{
              padding: '12px 15px 14px 15px',
              borderTop: '1px solid var(--border-divider)',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '12px 14px',
            }}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

function SubMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="hud-label" style={{ fontSize: 9, marginBottom: 4 }}>
        {label}
      </div>
      <div
        className="tabular-nums"
        style={{ fontSize: 13, fontWeight: 500, color: '#F5F7FA' }}
      >
        {value}
      </div>
    </div>
  );
}

function compactTempStatus(tempC: number): string {
  if (tempC < -25) return 'EXTREME';
  if (tempC <= 0) return 'SUB-ZERO';
  if (tempC <= 22) return 'MILD';
  return 'HEAT';
}

function compactWindStatus(windKph: number, gustKph: number): string {
  const ref = Math.max(windKph, gustKph);
  if (ref >= 75) return 'GALE';
  if (ref >= 45) return 'STRONG';
  if (ref >= 20) return 'BREEZY';
  return 'CALM';
}

function compactSlopeStatus(slopeDeg: number): string {
  if (slopeDeg >= 45) return 'NO-FALL';
  if (slopeDeg >= 30) return 'AVALANCHE';
  if (slopeDeg >= 25) return 'MODERATE';
  return 'LOW';
}

function compactExposureStatus(score: number): string {
  if (score >= 80) return 'EXTREME';
  if (score >= 60) return 'SEVERE';
  if (score >= 40) return 'HARSH';
  if (score >= 20) return 'CHILLY';
  return 'BENIGN';
}

export function TelemetryDrawer({
  selectedMountain,
  activeSector,
  sectorSample,
  activeRoutePoint,
  routes,
  isLoadingRoutes,
  activeRoute,
  routeProfile,
  isLoadingProfile,
  units,
  isSampling,
  isCollapsed,
  isMobile,
  isFullScreen = false,
  isOfflineCached = false,
  waypoints = [],
  activeWaypointId = null,
  onSelectWaypoint,
  isPeakSaved = false,
  savedRouteIds,
  onToggleSavePeak,
  onToggleSaveRoute,
  onShareLink,
  onToggleCollapse,
  onToggleFullScreen,
  onMobileDetentChange,
  onSelectSector,
  onSelectRoute,
  onScrubRoutePoint,
  onOpenFullForecast,
}: TelemetryDrawerProps) {
  const [linkCopied, setLinkCopied] = useState(false);
  const [hoveredBreakdown, setHoveredBreakdown] = useState<TerrainClass | null>(null);
  const activeTerrain = activeRoutePoint?.terrain ?? sectorSample?.terrain ?? null;
  const activeTelemetry = activeRoutePoint?.telemetry ?? sectorSample?.telemetry ?? null;
  const trailAnalysis =
    activeRoute && routeProfile.length >= 2
      ? analyzeRoute(activeRoute, routeProfile, activeTelemetry?.freezingLevelM)
      : null;

  const exposure =
    activeTerrain && activeTelemetry
      ? computeExposureIndex(
        activeTerrain.elevationM,
        activeTelemetry.trueFeelTempC,
        activeTelemetry.gustKph
      )
      : null;
  const tempSev = activeTelemetry
    ? classifyTempSeverity(activeTelemetry.trueFeelTempC)
    : null;
  const windSev = activeTelemetry
    ? classifyWindSeverity(activeTelemetry.windKph, activeTelemetry.gustKph)
    : null;
  const slopeSev = activeTerrain
    ? classifySlopeSeverity(activeTerrain.slopeDeg)
    : null;
  const solarSev = activeTelemetry
    ? classifySolarSeverity(activeTelemetry.directIrradianceWm2)
    : null;

  const [mobileDetent, setMobileDetent] = useState<'peek' | 'half' | 'full'>('half');
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isCollapsed && isMobile) {
      setMobileDetent('half');
    }
  }, [isCollapsed, isMobile]);

  useEffect(() => {
    onMobileDetentChange?.(mobileDetent);
  }, [mobileDetent, onMobileDetentChange]);

  const [viewportH, setViewportH] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 844
  );

  useEffect(() => {
    let raf: number | null = null;
    const onResize = () => {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = null;
        setViewportH(window.innerHeight);
      });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      if (raf !== null) cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const topSafeOffset = 54;
  const fullH = Math.max(320, viewportH - topSafeOffset - 12);
  const peekH = 132;
  const halfH = Math.round(fullH * 0.56);
  const currentMobileBaseH =
    mobileDetent === 'peek' ? peekH : mobileDetent === 'full' ? fullH : halfH;
  const baseTranslateY = fullH - currentMobileBaseH;
  const mobileMaxSpan = Math.max(1, fullH - 80);
  const mobileProgress = isCollapsed
    ? 0
    : Math.max(0, Math.min(1, 1 - baseTranslateY / mobileMaxSpan));
  const backdropProgress = isMobile
    ? mobileProgress
    : !isCollapsed && isFullScreen
      ? 1
      : 0;
  const backdropBlurPx = (backdropProgress * 18).toFixed(1);

  const getMobileDetentTransform = (detent: 'peek' | 'half' | 'full', collapsed: boolean) => {
    if (collapsed) return 'translate3d(0, calc(100% + 48px), 0)';
    if (detent === 'peek') return `translate3d(0, ${fullH - peekH}px, 0)`;
    if (detent === 'half') return `translate3d(0, ${fullH - halfH}px, 0)`;
    return 'translate3d(0, 0px, 0)';
  };

  useEffect(() => {
    if (!isMobile || !sheetRef.current) return;
    sheetRef.current.style.transition =
      'transform 380ms cubic-bezier(0.32, 0.72, 0, 1), opacity 280ms ease';
    sheetRef.current.style.transform = getMobileDetentTransform(mobileDetent, isCollapsed);
  }, [isMobile, mobileDetent, isCollapsed, fullH, halfH]);

  const mobileGesture = useSheetGesture({
    axis: 'y',
    enabled: isMobile && !isCollapsed,
    minOffset: -baseTranslateY,
    maxOffset: currentMobileBaseH - 64,
    rubberBandFactor: 0.28,
    scrollContainerRef: scrollBodyRef,
    allowScrollHandoff: mobileDetent === 'full',
    targetRef: sheetRef,
    onDragFrame: (el, offset) => {
      const y = Math.max(-36, Math.min(fullH - 64, baseTranslateY + offset));
      el.style.transform = `translate3d(0, ${y}px, 0)`;
      if (backdropRef.current) {
        const p = Math.max(0, Math.min(1, 1 - y / mobileMaxSpan));
        const blur = (p * 18).toFixed(1);
        backdropRef.current.style.transition = 'none';
        backdropRef.current.style.opacity = String(p);
        backdropRef.current.style.backdropFilter = `blur(${blur}px)`;
        (backdropRef.current.style as unknown as Record<string, string>).webkitBackdropFilter = `blur(${blur}px)`;
      }
    },
    onDragRelease: (el) => {
      el.style.transition = 'transform 380ms cubic-bezier(0.32, 0.72, 0, 1), opacity 280ms ease';
      if (backdropRef.current) {
        backdropRef.current.style.transition = '';
      }
    },
    onDragEnd: ({ offset, velocity }) => {
      const projectedH = currentMobileBaseH - offset - velocity * 180;
      if (projectedH < peekH - 42 || (mobileDetent === 'peek' && velocity > 0.55)) {
        if (sheetRef.current) {
          sheetRef.current.style.transform = getMobileDetentTransform(mobileDetent, true);
        }
        onToggleCollapse();
        return;
      }
      const candidates: Array<{ key: 'peek' | 'half' | 'full'; h: number }> = [
        { key: 'peek', h: peekH },
        { key: 'half', h: halfH },
        { key: 'full', h: fullH },
      ];
      let best = candidates[0];
      for (const c of candidates) {
        if (Math.abs(projectedH - c.h) < Math.abs(projectedH - best.h)) {
          best = c;
        }
      }
      if (sheetRef.current) {
        sheetRef.current.style.transform = getMobileDetentTransform(best.key, false);
      }
      setMobileDetent(best.key);
    },
  });

  const desktopGesture = useSheetGesture({
    axis: 'x',
    enabled: !isMobile && !isCollapsed,
    minOffset: isFullScreen ? 0 : -240,
    maxOffset: 380,
    rubberBandFactor: 0.28,
    targetRef: sheetRef,
    onDragFrame: (el, offset) => {
      el.style.transform = `translate3d(${offset}px, 0, 0) scale(1)`;
      el.style.opacity = String(Math.max(0.45, 1 - Math.max(0, offset) / 420));
    },
    onDragRelease: (el) => {
      el.style.transform = 'translate3d(0, 0, 0) scale(1)';
      el.style.opacity = '1';
    },
    onDragEnd: ({ offset, velocity }) => {
      if (!isFullScreen && (offset < -100 || velocity < -0.45)) {
        onToggleFullScreen?.();
        return;
      }
      if (offset > 95 || velocity > 0.45) {
        if (isFullScreen) {
          onToggleFullScreen?.();
        } else {
          onToggleCollapse();
        }
      }
    },
  });

  // Group routes by trailhead
  const groupedRoutes = new Map<string, HikingRoute[]>();
  for (const r of routes) {
    const existing = groupedRoutes.get(r.trailhead) ?? [];
    existing.push(r);
    groupedRoutes.set(r.trailhead, existing);
  }

  const headerTitle = selectedMountain?.name ?? 'Select a Mountain';
  const headerSub = activeRoutePoint
    ? `Trail ${activeRoutePoint.distanceKm.toFixed(1)} km · ${formatElevation(activeRoutePoint.elevationM, units.elev)} · ${Math.round(activeRoutePoint.slopeDeg)}° ${activeRoutePoint.terrain.aspectCardinal}`
    : sectorSample
      ? `${formatSectorTitle(activeSector)} · ${formatElevation(sectorSample.terrain.elevationM, units.elev)} · ${Math.round(sectorSample.terrain.slopeDeg)}° ${sectorSample.terrain.aspectCardinal}`
      : selectedMountain
        ? selectedMountain.subtitle
        : 'Tap any peak on the 3D terrain';

  return (
    <>
      {/* Collapsed Floating Glass Pill (Cross-fades with Sheet) */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label="Expand Mountain Telemetry Sheet"
        aria-hidden={!isCollapsed}
        tabIndex={isCollapsed ? 0 : -1}
        className="liquid-glass aspect-glass-btn"
        style={{
          position: 'fixed',
          top: isMobile ? 'auto' : 76,
          bottom: isMobile ? 20 : 'auto',
          right: 16,
          zIndex: 25,
          height: 40,
          padding: '0 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          borderRadius: 9999,
          color: '#F5F7FA',
          cursor: 'pointer',
          opacity: isCollapsed ? 1 : 0,
          transform: isCollapsed
            ? 'translate3d(0, 0, 0) scale(1)'
            : isMobile
              ? 'translate3d(0, 12px, 0) scale(0.95)'
              : 'translate3d(12px, 0, 0) scale(0.92)',
          pointerEvents: isCollapsed ? 'auto' : 'none',
          transition:
            'transform 380ms cubic-bezier(0.32, 0.72, 0, 1), opacity 240ms ease, border-color var(--dur-snappy) var(--ease-spring-snappy)',
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          style={{ color: '#8A949E', flexShrink: 0 }}
        >
          <path
            d="M8 2L14 5.5L8 9L2 5.5L8 2Z"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path
            d="M2 8.5L8 12L14 8.5"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M2 11.5L8 15L14 11.5"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span style={{ fontSize: 12, fontWeight: 600 }}>Telemetry</span>
      </button>

      {/* Progressive Backdrop Blur Scrim (increases smoothly as Telemetry slides open) */}
      <div
        ref={backdropRef}
        data-testid="telemetry-backdrop-blur"
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 31,
          pointerEvents: 'none',
          background: 'rgba(6, 10, 16, 0.28)',
          backdropFilter: `blur(${backdropBlurPx}px)`,
          WebkitBackdropFilter: `blur(${backdropBlurPx}px)`,
          opacity: backdropProgress,
          transition:
            'opacity 280ms var(--ease-spring-sheet), backdrop-filter 280ms var(--ease-spring-sheet)',
        }}
      />

      {/* Floating iOS 27 Liquid Glass Telemetry Sheet */}
      <aside
        ref={sheetRef}
        aria-label="Mountain Telemetry Sheet"
        data-testid="telemetry-sheet"
        data-detent={isMobile ? mobileDetent : isFullScreen ? 'fullscreen' : 'desktop'}
        className="liquid-glass-sheet"
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          top: isMobile
            ? 'calc(env(safe-area-inset-top, 12px) + 8px)'
            : isFullScreen
              ? 12
              : 76,
          left: isMobile || isFullScreen ? 12 : 'auto',
          right: isMobile || isFullScreen ? 12 : 16,
          bottom: isMobile || isFullScreen ? 12 : 16,
          width: isMobile || isFullScreen ? 'auto' : 356,
          height: 'auto',
          maxWidth: isMobile || isFullScreen ? 'none' : 'calc(100vw - 32px)',
          zIndex: 35,
          borderRadius: 28,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          willChange: 'transform, opacity',
          transform: isMobile
            ? getMobileDetentTransform(mobileDetent, isCollapsed)
            : isCollapsed
              ? 'translate3d(calc(100% + 24px), 0, 0)'
              : 'translate3d(0, 0, 0)',
          opacity: isCollapsed ? 0 : 1,
          pointerEvents: isCollapsed ? 'none' : 'auto',
          transition: isMobile
            ? 'transform 380ms cubic-bezier(0.32, 0.72, 0, 1), opacity 280ms ease'
            : 'transform 360ms cubic-bezier(0.32, 0.72, 0, 1), opacity 300ms ease',
        }}
      >
        {/* Desktop Left-Edge Drag Zone */}
        {!isMobile && (
          <div
            data-drag-handle="true"
            {...desktopGesture.bindHeader}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              bottom: 0,
              width: 14,
              zIndex: 30,
              cursor: 'grab',
              touchAction: 'none',
            }}
          />
        )}

        {/* Fixed Header (Drag Target on Mobile & Desktop) */}
        <div
          data-testid="telemetry-sheet-header"
          {...(isMobile ? mobileGesture.bindHeader : desktopGesture.bindHeader)}
          style={{
            padding: isMobile ? '8px 18px 12px 18px' : '16px 18px 14px 18px',
            borderBottom:
              isMobile && mobileDetent === 'peek'
                ? 'none'
                : '1px solid var(--border-divider)',
            flexShrink: 0,
            touchAction: 'none',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            cursor: 'grab',
          }}
        >
          {/* Functional Mobile-Only Grabber Pill */}
          {isMobile && (
            <div
              data-testid="mobile-sheet-grabber"
              data-drag-handle="true"
              onClick={() =>
                setMobileDetent((d) =>
                  d === 'peek' ? 'half' : d === 'half' ? 'full' : 'half'
                )
              }
              style={{
                width: '100%',
                padding: '2px 0 8px 0',
                display: 'flex',
                justifyContent: 'center',
                cursor: 'grab',
                touchAction: 'none',
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 4,
                  borderRadius: 9999,
                  background: 'rgba(255, 255, 255, 0.28)',
                }}
              />
            </div>
          )}
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div
                className="hud-heading"
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  lineHeight: 1.2,
                }}
              >
                {headerTitle}
              </div>
              <div
                className="tabular-nums"
                style={{
                  fontSize: 11,
                  color: '#8A949E',
                  marginTop: 4,
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span>
                  {headerSub}
                  {isSampling ? ' · Sampling...' : ''}
                </span>
                {isOfflineCached && (
                  <span
                    data-testid="offline-cache-badge"
                    style={{
                      fontSize: 9,
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: 9999,
                      background: 'rgba(251, 191, 36, 0.16)',
                      border: '0.5px solid rgba(251, 191, 36, 0.45)',
                      color: '#FBBF24',
                    }}
                  >
                    Offline Cache
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {selectedMountain && onShareLink && (
                <button
                  type="button"
                  data-testid="share-peak-btn"
                  className="aspect-glass-btn"
                  onClick={async () => {
                    const copied = await onShareLink();
                    if (copied !== false) {
                      setLinkCopied(true);
                      window.setTimeout(() => setLinkCopied(false), 1800);
                    }
                  }}
                  aria-label={linkCopied ? 'Link Copied' : 'Share peak link'}
                  title={linkCopied ? 'Link Copied' : 'Share peak & route link'}
                  style={{
                    height: 26,
                    minWidth: 26,
                    padding: linkCopied ? '0 8px' : 0,
                    borderRadius: 9999,
                    background: linkCopied ? 'rgba(52, 211, 153, 0.18)' : 'rgba(255, 255, 255, 0.08)',
                    border: linkCopied
                      ? '0.5px solid rgba(52, 211, 153, 0.5)'
                      : '0.5px solid rgba(255, 255, 255, 0.10)',
                    color: linkCopied ? '#34D399' : '#8E8E93',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                    fontSize: 10,
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                >
                  {linkCopied ? (
                    <span>Link Copied</span>
                  ) : (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M8 2.5V10.5M8 2.5L5.2 5.3M8 2.5L10.8 5.3"
                        stroke="currentColor"
                        strokeWidth="1.35"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M3.5 9.5V12.5C3.5 13.0523 3.94772 13.5 4.5 13.5H11.5C12.0523 13.5 12.5 13.0523 12.5 12.5V9.5"
                        stroke="currentColor"
                        strokeWidth="1.35"
                        strokeLinecap="round"
                      />
                    </svg>
                  )}
                </button>
              )}
              {selectedMountain && onToggleSavePeak && (
                <button
                  type="button"
                  data-testid="save-peak-btn"
                  className="aspect-glass-btn"
                  onClick={onToggleSavePeak}
                  aria-label={isPeakSaved ? 'Remove saved peak' : 'Save peak'}
                  title={isPeakSaved ? 'Saved to Peaks' : 'Save peak'}
                  style={{
                    width: 26,
                    height: 26,
                    padding: 0,
                    borderRadius: 9999,
                    background: isPeakSaved ? 'var(--accent-blue-dim)' : 'rgba(255, 255, 255, 0.08)',
                    border: isPeakSaved
                      ? '0.5px solid rgba(10, 132, 255, 0.55)'
                      : '0.5px solid rgba(255, 255, 255, 0.10)',
                    color: isPeakSaved ? '#0A84FF' : '#8E8E93',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M4 2.75C4 2.33579 4.33579 2 4.75 2H11.25C11.6642 2 12 2.33579 12 2.75V13.75L8 11.1L4 13.75V2.75Z"
                      fill={isPeakSaved ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              )}
              {!isMobile && onToggleFullScreen && (
                <button
                  type="button"
                  data-testid="toggle-fullscreen-telemetry"
                  className="aspect-glass-btn"
                  onClick={onToggleFullScreen}
                  aria-label={isFullScreen ? 'Exit full-screen telemetry' : 'Expand full-screen telemetry'}
                  title={isFullScreen ? 'Side drawer' : 'Full-screen telemetry'}
                  style={{
                    width: 26,
                    height: 26,
                    padding: 0,
                    borderRadius: 9999,
                    background: isFullScreen ? 'var(--accent-blue-dim)' : 'rgba(255, 255, 255, 0.08)',
                    border: isFullScreen
                      ? '0.5px solid rgba(10, 132, 255, 0.5)'
                      : '0.5px solid rgba(255, 255, 255, 0.10)',
                    color: isFullScreen ? '#0A84FF' : '#8E8E93',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    {isFullScreen ? (
                      <path
                        d="M6 2.5V6H2.5M10 13.5V10H13.5M10 2.5V6H13.5M6 13.5V10H2.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : (
                      <path
                        d="M2.5 6V2.5H6M13.5 10V13.5H10M10 2.5H13.5V6M6 13.5H2.5V10"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </svg>
                </button>
              )}

              <button
                type="button"
                className="aspect-glass-btn"
                onClick={onToggleCollapse}
                aria-label="Collapse Mountain Telemetry Sheet"
                title="Collapse sheet"
                style={{
                  width: 26,
                  height: 26,
                  padding: 0,
                  borderRadius: 9999,
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  color: '#8A949E',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M6.2 4.2L10 8L6.2 11.8"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>

          {/* Compact Peek Summary (Mobile Peek Detent Only) */}
          {isMobile && mobileDetent === 'peek' && activeTelemetry && (
            <div
              className="tabular-nums"
              style={{
                marginTop: 8,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                fontSize: 12,
                color: '#F5F7FA',
              }}
            >
              <span>TrueFeel {formatTemp(activeTelemetry.trueFeelTempC, units.temp)}</span>
              <span style={{ color: '#5C6570' }}>·</span>
              <span style={{ color: '#8A949E' }}>
                Wind {formatWindValue(activeTelemetry.windKph, units.wind)}{' '}
                {windUnitLabel(units.wind)}
              </span>
            </div>
          )}

          {/* Native UISegmentedControl: Summit | N | E | S | W */}
          {selectedMountain && !(isMobile && mobileDetent === 'peek') && (
            <>
              <div style={{ marginTop: 12 }}>
                <SegmentedControl
                  options={SECTORS.map((s) => ({ value: s.key, label: s.label }))}
                  value={activeSector}
                  onChange={onSelectSector}
                  ariaLabel="Mountain Sector Selector"
                  height={32}
                  fontSize={12}
                />
              </div>

              <button
                type="button"
                data-testid="open-full-forecast"
                className="aspect-glass-btn"
                onClick={onOpenFullForecast}
                style={{
                  marginTop: 10,
                  width: '100%',
                  height: 36,
                  borderRadius: 9999,
                  background: '#0A84FF',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-display)',
                  fontSize: 13,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <span>Full Forecast</span>
                <span aria-hidden="true" style={{ fontSize: 13, lineHeight: 1 }}>
                  ↗
                </span>
              </button>
            </>
          )}
        </div>

        {/* Dedicated Scrollable Body (with Scroll-to-Drag Handoff at scrollTop === 0) */}
        <div
          ref={scrollBodyRef}
          data-testid="telemetry-scroll-body"
          {...(isMobile ? mobileGesture.bindScrollHandoff : {})}
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            touchAction: 'pan-y',
            WebkitOverflowScrolling: 'touch',
            padding: isMobile || isFullScreen ? '16px 20px 20px 20px' : '14px 16px 18px 16px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {activeTerrain &&
              activeTelemetry &&
              exposure &&
              tempSev &&
              windSev &&
              slopeSev &&
              solarSev && (
                <div
                  key={`${selectedMountain?.id ?? 'none'}-${activeSector}`}
                  className="aspect-fade-in"
                  style={{
                    borderRadius: 16,
                    background: 'var(--inset-tile-bg)',
                    border: '0.5px solid var(--inset-tile-border)',
                    overflow: 'hidden',
                  }}
                >
                  {/* Exposure Header Row */}
                  <div
                    style={{
                      padding: '12px 15px',
                      borderBottom: '0.5px solid var(--border-divider)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                        <span className="hud-label" style={{ fontSize: 11 }}>
                          Exposure
                        </span>
                        <span
                          className="tabular-nums"
                          style={{ fontSize: 14, fontWeight: 600, color: '#FFFFFF' }}
                        >
                          {exposure.score}/100
                        </span>
                      </div>
                      <span
                        className="tabular-nums"
                        style={{ fontSize: 10, fontWeight: 600, color: exposure.color }}
                      >
                        {compactExposureStatus(exposure.score)}
                      </span>
                    </div>
                    <MicroSeverityBar
                      value={exposure.score}
                      min={0}
                      max={100}
                      color={exposure.color}
                    />
                  </div>

                  {/* 2x2 De-Boxed iOS Grouped Core Telemetry Grid (0.5px Hairlines) */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
                    {/* TrueFeel */}
                    <div
                      style={{
                        padding: '14px 15px',
                        borderRight: '0.5px solid var(--border-divider)',
                        borderBottom: '0.5px solid var(--border-divider)',
                      }}
                    >
                      <div className="hud-label" style={{ fontSize: 11, marginBottom: 6 }}>
                        TrueFeel
                      </div>
                      <div
                        className="tabular-nums"
                        style={{
                          fontSize: 22,
                          fontWeight: 600,
                          color: '#FFFFFF',
                          lineHeight: 1.05,
                        }}
                      >
                        {formatTemp(activeTelemetry.trueFeelTempC, units.temp)}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'baseline',
                          justifyContent: 'space-between',
                          marginTop: 7,
                          marginBottom: 8,
                        }}
                      >
                        <span className="tabular-nums" style={{ fontSize: 11, color: '#8E8E93' }}>
                          Actual {formatTemp(activeTelemetry.actualTempC, units.temp)}
                        </span>
                        <span
                          className="tabular-nums"
                          style={{ fontSize: 10, fontWeight: 600, color: tempSev.color }}
                        >
                          {compactTempStatus(activeTelemetry.trueFeelTempC)}
                        </span>
                      </div>
                      <MicroSeverityBar
                        value={Math.abs(Math.min(0, activeTelemetry.trueFeelTempC))}
                        min={0}
                        max={50}
                        color={tempSev.color}
                      />
                    </div>

                    {/* Wind / Gusts */}
                    <div
                      style={{
                        padding: '14px 15px',
                        borderBottom: '0.5px solid var(--border-divider)',
                      }}
                    >
                      <div className="hud-label" style={{ fontSize: 11, marginBottom: 6 }}>
                        Wind / Gusts
                      </div>
                      <div
                        className="tabular-nums"
                        style={{
                          fontSize: 20,
                          fontWeight: 600,
                          color: '#FFFFFF',
                          lineHeight: 1.05,
                        }}
                      >
                        {formatWindValue(activeTelemetry.windKph, units.wind)}
                        <span style={{ color: '#636366', fontWeight: 400 }}> / </span>
                        {formatWindValue(activeTelemetry.gustKph, units.wind)}
                        <span style={{ fontSize: 11, color: '#8E8E93', marginLeft: 3 }}>
                          {windUnitLabel(units.wind)}
                        </span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginTop: 7,
                          marginBottom: 8,
                        }}
                      >
                        <span
                          className="tabular-nums"
                          style={{
                            fontSize: 11,
                            color: '#8E8E93',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <svg
                            width="10"
                            height="10"
                            viewBox="0 0 12 12"
                            fill="none"
                            aria-hidden="true"
                            style={{
                              transform: `rotate(${activeTelemetry.windDirDeg}deg)`,
                            }}
                          >
                            <path
                              d="M6 1.5V10.5M6 1.5L3.5 4M6 1.5L8.5 4"
                              stroke="#8E8E93"
                              strokeWidth="1.3"
                              strokeLinecap="square"
                            />
                          </svg>
                          {activeTelemetry.windDirDeg}°
                        </span>
                        <span
                          className="tabular-nums"
                          style={{ fontSize: 10, fontWeight: 600, color: windSev.color }}
                        >
                          {compactWindStatus(
                            activeTelemetry.windKph,
                            activeTelemetry.gustKph
                          )}
                        </span>
                      </div>
                      <MicroSeverityBar
                        value={activeTelemetry.gustKph}
                        min={0}
                        max={120}
                        color={windSev.color}
                      />
                    </div>

                    {/* Slope / Aspect */}
                    <div
                      style={{
                        padding: '14px 15px',
                        borderRight: '0.5px solid var(--border-divider)',
                      }}
                    >
                      <div className="hud-label" style={{ fontSize: 11, marginBottom: 6 }}>
                        Slope / Aspect
                      </div>
                      <div
                        className="tabular-nums"
                        style={{
                          fontSize: 20,
                          fontWeight: 600,
                          color: '#FFFFFF',
                          lineHeight: 1.05,
                        }}
                      >
                        {Math.round(activeTerrain.slopeDeg)}°
                        <span style={{ fontSize: 13, color: '#8E8E93', marginLeft: 5 }}>
                          {activeTerrain.aspectCardinal}
                        </span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'baseline',
                          justifyContent: 'space-between',
                          marginTop: 7,
                          marginBottom: 8,
                        }}
                      >
                        <span className="tabular-nums" style={{ fontSize: 11, color: '#8E8E93' }}>
                          Az {Math.round(activeTerrain.aspectDeg)}°
                        </span>
                        <span
                          className="tabular-nums"
                          style={{ fontSize: 10, fontWeight: 600, color: slopeSev.color }}
                        >
                          {compactSlopeStatus(activeTerrain.slopeDeg)}
                        </span>
                      </div>
                      <MicroSeverityBar
                        value={activeTerrain.slopeDeg}
                        min={0}
                        max={60}
                        color={slopeSev.color}
                      />
                    </div>

                    {/* Freezing Level */}
                    <div style={{ padding: '14px 15px' }}>
                      <div className="hud-label" style={{ fontSize: 11, marginBottom: 6 }}>
                        Freezing Level
                      </div>
                      <div
                        className="tabular-nums"
                        style={{
                          fontSize: 20,
                          fontWeight: 600,
                          color: '#FFFFFF',
                          lineHeight: 1.05,
                        }}
                      >
                        {formatElevation(activeTelemetry.freezingLevelM, units.elev)}
                      </div>
                      <div
                        className="tabular-nums"
                        style={{ fontSize: 11, color: '#8E8E93', marginTop: 7 }}
                      >
                        {formatTemp(0, units.temp)} Isotherm
                      </div>
                    </div>
                  </div>
                </div>
              )}

            {/* Stages & Camps Progression Strip (Real OSM Waypoints Only) */}
            {selectedMountain && waypoints.length > 0 && (
              <div
                data-testid="stages-camps-strip"
                style={{
                  padding: '12px 14px',
                  borderRadius: 18,
                  background: 'var(--inset-tile-bg)',
                  border: '1px solid var(--inset-tile-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#F5F7FA',
                      letterSpacing: '-0.01em',
                    }}
                  >
                    Stages &amp; Camps
                  </span>
                  <span className="tabular-nums" style={{ fontSize: 10, color: '#8A949E' }}>
                    {waypoints.length} points
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    overflowX: 'auto',
                    touchAction: 'pan-x',
                    WebkitOverflowScrolling: 'touch',
                    paddingBottom: 2,
                  }}
                >
                  {waypoints.map((wp, idx) => {
                    const isActiveWp = activeWaypointId === wp.id;
                    const badgeColor =
                      wp.kind === 'base_camp'
                        ? '#34D399'
                        : wp.kind === 'high_camp'
                          ? '#FBBF24'
                          : wp.kind === 'hut'
                            ? '#38BDF8'
                            : wp.kind === 'col'
                              ? '#A78BFA'
                              : '#0A84FF';
                    return (
                      <div
                        key={wp.id}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
                      >
                        <button
                          type="button"
                          className="aspect-row-btn"
                          onClick={() => onSelectWaypoint?.(wp)}
                          style={{
                            padding: '7px 10px',
                            borderRadius: 12,
                            background: isActiveWp
                              ? 'rgba(10, 132, 255, 0.16)'
                              : 'rgba(255, 255, 255, 0.04)',
                            border: isActiveWp
                              ? '0.5px solid rgba(10, 132, 255, 0.65)'
                              : '0.5px solid rgba(255, 255, 255, 0.08)',
                            cursor: 'pointer',
                            textAlign: 'left',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 2,
                            minWidth: 96,
                            maxWidth: 148,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span
                              style={{
                                fontSize: 8,
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: 9999,
                                background: `${badgeColor}24`,
                                color: badgeColor,
                                border: `0.5px solid ${badgeColor}66`,
                                flexShrink: 0,
                              }}
                            >
                              {wp.badge}
                            </span>
                            <span
                              className="tabular-nums"
                              style={{ fontSize: 10, color: '#CBD5E1', fontWeight: 600 }}
                            >
                              {formatElevation(wp.elevationM, units.elev)}
                            </span>
                          </div>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              color: '#F5F7FA',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {wp.name}
                          </span>
                        </button>
                        {idx < waypoints.length - 1 && (
                          <span style={{ fontSize: 10, color: '#5C6570', userSelect: 'none' }}>
                            →
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Hiking & Ascent Routes ("Ways Up") */}
            {selectedMountain && (
              <div
                style={{
                  padding: '14px 15px',
                  borderRadius: 18,
                  background: 'var(--inset-tile-bg)',
                  border: '1px solid var(--inset-tile-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#F5F7FA',
                      letterSpacing: '-0.01em',
                    }}
                  >
                    Ways Up
                  </span>
                  <span className="tabular-nums" style={{ fontSize: 10, color: '#8A949E' }}>
                    {isLoadingRoutes ? 'Querying OSM...' : `${routes.length} routes`}
                  </span>
                </div>

                {activeRoute && (
                  <>
                    <RouteProfileChart
                      routeName={activeRoute.name}
                      points={routeProfile}
                      segments={trailAnalysis?.segments}
                      waypoints={waypoints}
                      activeScrubPoint={activeRoutePoint}
                      isLoading={isLoadingProfile}
                      units={units}
                      onScrubPoint={onScrubRoutePoint}
                      onCloseRoute={() => onSelectRoute(null)}
                    />

                    {trailAnalysis && (
                      <div
                        data-testid="trail-analysis-card"
                        className="aspect-fade-in"
                        style={{
                          padding: '11px 12px',
                          borderRadius: 14,
                          background: 'rgba(255, 255, 255, 0.04)',
                          border: '0.5px solid rgba(255, 255, 255, 0.1)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 9,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: '3px 8px',
                              borderRadius: 9999,
                              background: `${trailAnalysis.primaryColor}22`,
                              border: `0.5px solid ${trailAnalysis.primaryColor}66`,
                              color: trailAnalysis.primaryColor,
                            }}
                          >
                            {trailAnalysis.primaryLabel}
                          </span>
                          <span
                            className="tabular-nums"
                            style={{
                              fontSize: 10,
                              fontWeight: 600,
                              padding: '3px 8px',
                              borderRadius: 9999,
                              background: 'rgba(255, 255, 255, 0.08)',
                              border: '0.5px solid rgba(255, 255, 255, 0.14)',
                              color: '#F5F7FA',
                            }}
                          >
                            {trailAnalysis.officialRating}
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: '3px 8px',
                              borderRadius: 9999,
                              background:
                                trailAnalysis.hazardLevel === 'Severe'
                                  ? 'rgba(239, 68, 68, 0.18)'
                                  : trailAnalysis.hazardLevel === 'High'
                                    ? 'rgba(249, 115, 22, 0.18)'
                                    : trailAnalysis.hazardLevel === 'Moderate'
                                      ? 'rgba(251, 191, 36, 0.18)'
                                      : 'rgba(52, 211, 153, 0.18)',
                              border:
                                trailAnalysis.hazardLevel === 'Severe'
                                  ? '0.5px solid rgba(239, 68, 68, 0.5)'
                                  : trailAnalysis.hazardLevel === 'High'
                                    ? '0.5px solid rgba(249, 115, 22, 0.5)'
                                    : trailAnalysis.hazardLevel === 'Moderate'
                                      ? '0.5px solid rgba(251, 191, 36, 0.5)'
                                      : '0.5px solid rgba(52, 211, 153, 0.5)',
                              color:
                                trailAnalysis.hazardLevel === 'Severe'
                                  ? '#F87171'
                                  : trailAnalysis.hazardLevel === 'High'
                                    ? '#FB923C'
                                    : trailAnalysis.hazardLevel === 'Moderate'
                                      ? '#FBBF24'
                                      : '#34D399',
                            }}
                          >
                            {trailAnalysis.hazardLevel} Danger
                          </span>
                        </div>

                        {/* Proportional Horizontal Composition Bar */}
                        <div>
                          <div
                            style={{
                              display: 'flex',
                              height: 8,
                              borderRadius: 9999,
                              overflow: 'hidden',
                              gap: 1.5,
                              background: 'rgba(255, 255, 255, 0.06)',
                            }}
                          >
                            {trailAnalysis.breakdown.map((slice) => (
                              <button
                                key={slice.terrainClass}
                                type="button"
                                aria-label={`${slice.label}: ${slice.pct}%`}
                                onMouseEnter={() => setHoveredBreakdown(slice.terrainClass)}
                                onMouseLeave={() => setHoveredBreakdown(null)}
                                onClick={() =>
                                  setHoveredBreakdown((cur) =>
                                    cur === slice.terrainClass ? null : slice.terrainClass
                                  )
                                }
                                style={{
                                  flexGrow: slice.pct,
                                  flexBasis: 0,
                                  minWidth: 8,
                                  border: 'none',
                                  padding: 0,
                                  cursor: 'pointer',
                                  background: slice.color,
                                  opacity:
                                    hoveredBreakdown && hoveredBreakdown !== slice.terrainClass
                                      ? 0.45
                                      : 1,
                                }}
                              />
                            ))}
                          </div>
                          <div
                            className="tabular-nums"
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: '4px 10px',
                              marginTop: 6,
                              fontSize: 10,
                              color: '#8A949E',
                            }}
                          >
                            {trailAnalysis.breakdown.map((slice) => (
                              <span
                                key={slice.terrainClass}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  color:
                                    hoveredBreakdown === slice.terrainClass ? '#FFFFFF' : '#8A949E',
                                  fontWeight: hoveredBreakdown === slice.terrainClass ? 600 : 400,
                                }}
                              >
                                <span
                                  style={{
                                    width: 6,
                                    height: 6,
                                    borderRadius: 9999,
                                    background: slice.color,
                                  }}
                                />
                                {slice.pct}% {slice.shortLabel}
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* Key Hazards & Gear Tags */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {trailAnalysis.hazards.map((hz) => (
                            <span
                              key={hz}
                              style={{
                                fontSize: 9,
                                color: '#CBD5E1',
                                padding: '2px 7px',
                                borderRadius: 8,
                                background: 'rgba(255, 255, 255, 0.05)',
                                border: '0.5px solid rgba(255, 255, 255, 0.09)',
                              }}
                            >
                              {hz}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {isLoadingRoutes ? (
                  <div style={{ fontSize: 11, color: '#8A949E', padding: '4px 0' }}>
                    Scanning OpenStreetMap trails within 8 km...
                  </div>
                ) : routes.length === 0 ? (
                  <div style={{ fontSize: 11, color: '#8A949E', padding: '4px 0' }}>
                    No mapped OSM trails
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {Array.from(groupedRoutes.entries()).map(([trailhead, group]) => (
                      <div key={trailhead} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div className="hud-label" style={{ fontSize: 9, color: '#8A949E' }}>
                          {trailhead}
                        </div>
                        {group.map((route) => {
                          const isSelected = activeRoute?.id === route.id;
                          const isSaved = savedRouteIds?.has(route.id) ?? false;
                          return (
                            <div
                              key={route.id}
                              style={{
                                display: 'flex',
                                alignItems: 'stretch',
                                gap: 6,
                              }}
                            >
                            <button
                              type="button"
                              className="aspect-row-btn"
                              onClick={() => onSelectRoute(isSelected ? null : route)}
                              style={{
                                flex: 1,
                                minWidth: 0,
                                textAlign: 'left',
                                padding: '8px 10px',
                                borderRadius: 12,
                                background: isSelected
                                  ? 'rgba(10, 132, 255, 0.14)'
                                  : 'rgba(255, 255, 255, 0.04)',
                                border: isSelected
                                  ? '0.5px solid rgba(10, 132, 255, 0.65)'
                                  : '0.5px solid rgba(255, 255, 255, 0.08)',
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 3,
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: 12,
                                    fontWeight: 600,
                                    color: isSelected ? '#0A84FF' : '#FFFFFF',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {route.name}
                                </span>
                                <span
                                  className="tabular-nums"
                                  style={{
                                    fontSize: 9,
                                    color: '#8A949E',
                                    flexShrink: 0,
                                  }}
                                >
                                  {route.difficulty}
                                </span>
                              </div>
                              <div
                                className="tabular-nums"
                                style={{ fontSize: 10, color: '#8A949E' }}
                              >
                                {route.distanceKm.toFixed(1)} km · +
                                {formatElevation(route.elevationGainM, units.elev)}
                              </div>
                            </button>
                            {onToggleSaveRoute && (
                              <button
                                type="button"
                                className="aspect-glass-btn"
                                onClick={() => onToggleSaveRoute(route)}
                                aria-label={isSaved ? 'Remove saved route' : 'Save route'}
                                title={isSaved ? 'Saved route' : 'Save route'}
                                style={{
                                  width: 34,
                                  borderRadius: 12,
                                  background: isSaved
                                    ? 'var(--accent-blue-dim)'
                                    : 'rgba(255, 255, 255, 0.04)',
                                  border: isSaved
                                    ? '0.5px solid rgba(10, 132, 255, 0.55)'
                                    : '0.5px solid rgba(255, 255, 255, 0.08)',
                                  color: isSaved ? '#0A84FF' : '#8A949E',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                  padding: 0,
                                }}
                              >
                                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                  <path
                                    d="M4 2.75C4 2.33579 4.33579 2 4.75 2H11.25C11.6642 2 12 2.33579 12 2.75V13.75L8 11.1L4 13.75V2.75Z"
                                    fill={isSaved ? 'currentColor' : 'none'}
                                    stroke="currentColor"
                                    strokeWidth="1.35"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </button>
                            )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Secondary Foldouts */}
            {activeTelemetry && solarSev && (
              <>
                <InsetFoldout title="Atmospheric Profile">
                  <SubMetric
                    label="PRESSURE"
                    value={`${activeTelemetry.pressureHpa} hPa`}
                  />
                  <SubMetric
                    label="LAPSE RATE"
                    value={`${activeTelemetry.lapseRateCPerKm.toFixed(1)}°C / km`}
                  />
                  <SubMetric
                    label="DEW POINT"
                    value={formatTemp(activeTelemetry.dewPointC, units.temp)}
                  />
                  <SubMetric
                    label="REL. HUMIDITY"
                    value={`${activeTelemetry.relativeHumidityPct}%`}
                  />
                </InsetFoldout>

                <InsetFoldout title="Solar & Radiation">
                  <SubMetric
                    label="DIRECT"
                    value={`${activeTelemetry.directIrradianceWm2} W/m²`}
                  />
                  <SubMetric
                    label="DIFFUSE"
                    value={`${activeTelemetry.diffuseIrradianceWm2} W/m²`}
                  />
                  <SubMetric
                    label="EXPOSURE"
                    value={`${activeTelemetry.solarExposureLabel} (${Math.round(activeTelemetry.solarExposureFactor * 100)}%)`}
                  />
                  <SubMetric
                    label="UV INDEX"
                    value={`${activeTelemetry.uvIndex.toFixed(1)} · ${solarSev.label.split(' ')[0]}`}
                  />
                </InsetFoldout>

                <InsetFoldout title="Precip & Snowpack (M1)">
                  <SubMetric
                    label="PRECIP PROB"
                    value={`${activeTelemetry.precipProbPct}%`}
                  />
                  <SubMetric
                    label="SNOW : LIQUID"
                    value={
                      activeTelemetry.snowLiquidRatio > 0
                        ? `${activeTelemetry.snowLiquidRatio}:1`
                        : 'Rain'
                    }
                  />
                  <SubMetric
                    label="24H SNOW EST."
                    value={`${activeTelemetry.snow24hCm} cm`}
                  />
                  <SubMetric
                    label="24H LIQUID"
                    value={`${activeTelemetry.precip24hMm} mm`}
                  />
                </InsetFoldout>
              </>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}