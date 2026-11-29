import { useRef, useState } from 'react';
import { useSheetGesture } from '../hooks/useSheetGesture';
import { SegmentedControl } from './SegmentedControl';
import { formatSectorTitle } from '../core/terrain';
import { analyzeBestSummitWindows, type SummitWindow } from '../core/summitWindow';
import type { MountainSector, SectorSample, SelectedMountain, UnitPrefs } from '../core/types';
import {
  formatElevation,
  formatPrecip,
  formatSnowDepth,
  formatSnowfall,
  formatTemp,
  formatVisibility,
  formatWindValue,
  windUnitLabel,
} from '../core/units';
import {
  buildAltitudeLadder,
  classifyWindRelativeToFace,
  computeBarometricTrend,
  describeWmoCode,
} from '../core/weather';
import { FullWeatherForecast, HourlyWeatherPoint } from '../services/openMeteo';
import { WeatherGlyph } from './WeatherGlyph';

interface WeatherStationModalProps {
  isOpen: boolean;
  isMobile: boolean;
  mountain: SelectedMountain;
  activeSector: MountainSector;
  sectorSample: SectorSample | null;
  forecast: FullWeatherForecast | null;
  isLoading: boolean;
  errorMsg: string | null;
  units: UnitPrefs;
  onClose: () => void;
}

type TrendTab = 'TEMP' | 'WIND' | 'PRECIP' | 'FREEZE';

const TREND_TABS: ReadonlyArray<{ key: TrendTab; label: string }> = [
  { key: 'TEMP', label: 'Temp & TrueFeel' },
  { key: 'WIND', label: 'Wind & Gusts' },
  { key: 'PRECIP', label: 'Precip & Snow' },
  { key: 'FREEZE', label: 'Freezing Level' },
];

function formatHourLabel(isoTime: string): string {
  const hh = Number(isoTime.slice(11, 13));
  if (Number.isNaN(hh)) return isoTime;
  if (hh === 0) return '12a';
  if (hh === 12) return '12p';
  return hh > 12 ? `${hh - 12}p` : `${hh}a`;
}

function formatClockTime(isoTime: string): string {
  return isoTime.slice(11, 16);
}

function InteractiveTrendChart({
  hours,
  tab,
  units,
  selectedHourIdx,
  onSelectHour,
}: {
  hours: readonly HourlyWeatherPoint[];
  tab: TrendTab;
  units: UnitPrefs;
  selectedHourIdx: number;
  onSelectHour: (idx: number) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (hours.length < 2) return null;

  const width = 760;
  const height = 148;
  const padX = 18;
  const padY = 18;

  const getPrimary = (p: HourlyWeatherPoint) => {
    switch (tab) {
      case 'TEMP':
        return p.tempC;
      case 'WIND':
        return p.windKph;
      case 'PRECIP':
        return p.precipProbPct;
      case 'FREEZE':
        return p.freezingLevelM;
    }
  };

  const getSecondary = (p: HourlyWeatherPoint) => {
    switch (tab) {
      case 'TEMP':
        return p.apparentTempC;
      case 'WIND':
        return p.gustKph;
      case 'PRECIP':
        return p.snowfallCm * 10; // scaled for visual overlay
      case 'FREEZE':
        return p.freezingLevelM;
    }
  };

  const allVals = hours.flatMap((p) =>
    tab === 'FREEZE' ? [getPrimary(p)] : [getPrimary(p), getSecondary(p)]
  );
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = Math.max(1, maxVal - minVal);

  const toX = (i: number) => padX + (i / (hours.length - 1)) * (width - padX * 2);
  const toY = (v: number) => height - padY - ((v - minVal) / span) * (height - padY * 2);

  const primaryPts = hours.map((p, i) => `${toX(i).toFixed(1)},${toY(getPrimary(p)).toFixed(1)}`).join(' ');
  const secondaryPts = hours.map((p, i) => `${toX(i).toFixed(1)},${toY(getSecondary(p)).toFixed(1)}`).join(' ');

  const activeIdx = Math.max(0, Math.min(hours.length - 1, hoverIdx ?? selectedHourIdx));
  const activePt = hours[activeIdx];
  const cx = toX(activeIdx);
  const cy = toY(getPrimary(activePt));

  const indexFromPointer = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const raw = Math.round(((relX - padX) / (width - padX * 2)) * (hours.length - 1));
    return Math.max(0, Math.min(hours.length - 1, raw));
  };

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    setHoverIdx(indexFromPointer(e));
  };

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    onSelectHour(indexFromPointer(e));
  };

  return (
    <div style={{ marginTop: 14 }}>
      <div
        className="tabular-nums"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: '#8A949E',
          marginBottom: 8,
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <span>
          <strong style={{ color: '#F5F7FA' }}>
            {activePt.time.slice(5, 10)} · {formatHourLabel(activePt.time)}
          </strong>
        </span>
        {tab === 'TEMP' && (
          <span>
            Actual <strong style={{ color: '#F5F7FA' }}>{formatTemp(activePt.tempC, units.temp)}</strong> ·
            TrueFeel <strong style={{ color: '#0A84FF' }}>{formatTemp(activePt.apparentTempC, units.temp)}</strong>
          </span>
        )}
        {tab === 'WIND' && (
          <span>
            Sustained <strong style={{ color: '#F5F7FA' }}>{formatWindValue(activePt.windKph, units.wind)} {windUnitLabel(units.wind)}</strong> ·
            Gusts <strong style={{ color: '#0A84FF' }}>{formatWindValue(activePt.gustKph, units.wind)} {windUnitLabel(units.wind)}</strong>
          </span>
        )}
        {tab === 'PRECIP' && (
          <span>
            Prob <strong style={{ color: '#F5F7FA' }}>{Math.round(activePt.precipProbPct)}%</strong> ·
            Snow <strong style={{ color: '#0A84FF' }}>{formatSnowfall(activePt.snowfallCm, units.elev)}</strong> · Rain {formatPrecip(activePt.rainMm, units.elev)}
          </span>
        )}
        {tab === 'FREEZE' && (
          <span>
            {formatTemp(0, units.temp)} Isotherm <strong style={{ color: '#F5F7FA' }}>{formatElevation(activePt.freezingLevelM, units.elev)}</strong>
          </span>
        )}
      </div>

      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMove}
        onMouseLeave={() => setHoverIdx(null)}
        onClick={handleClick}
        style={{ display: 'block', cursor: 'crosshair', touchAction: 'pan-y' }}
      >
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="rgba(255, 255, 255, 0.08)"
          strokeWidth="1"
        />
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="rgba(255, 255, 255, 0.05)"
          strokeDasharray="3 4"
          strokeWidth="1"
        />

        {tab !== 'FREEZE' && (
          <polyline
            fill="none"
            stroke="#0A84FF"
            strokeWidth="1.6"
            strokeDasharray={tab === 'WIND' ? '4 3' : undefined}
            points={secondaryPts}
          />
        )}
        <polyline
          fill="none"
          stroke="#F5F7FA"
          strokeWidth="2"
          strokeLinejoin="round"
          points={primaryPts}
        />

        <line
          x1={cx}
          y1={padY}
          x2={cx}
          y2={height - padY}
          stroke="rgba(255, 255, 255, 0.35)"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
        <circle cx={cx} cy={cy} r={4} fill="#0A84FF" stroke="#F5F7FA" strokeWidth="1.5" />
      </svg>
    </div>
  );
}

export function WeatherStationModal({
  isOpen,
  isMobile,
  mountain,
  activeSector,
  sectorSample,
  forecast,
  isLoading,
  errorMsg,
  units,
  onClose,
}: WeatherStationModalProps) {
  const [trendTab, setTrendTab] = useState<TrendTab>('TEMP');
  const [expandedDayDate, setExpandedDayDate] = useState<string | null>(null);
  const [selectedHourIdx, setSelectedHourIdx] = useState(0);
  const modalScrollRef = useRef<HTMLDivElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);

  const dismissGesture = useSheetGesture({
    axis: 'y',
    enabled: isOpen,
    minOffset: 0,
    maxOffset: 600,
    rubberBandFactor: 0.28,
    scrollContainerRef: modalScrollRef,
    allowScrollHandoff: true,
    targetRef: modalRef,
    onDragFrame: (el, offset) => {
      el.style.transform = `translate3d(0, ${offset}px, 0)`;
      el.style.opacity = String(Math.max(0.32, 1 - Math.max(0, offset) / 380));
    },
    onDragRelease: (el) => {
      el.style.transform = 'translate3d(0, 0, 0)';
      el.style.opacity = '1';
    },
    onDragEnd: ({ offset, velocity }) => {
      if (offset > 120 || velocity > 0.5) {
        onClose();
      }
    },
  });

  const curIdx = forecast?.currentIndex ?? 0;
  const curHour = forecast?.hourly[curIdx] ?? null;
  const next48h = forecast ? forecast.hourly.slice(curIdx, curIdx + 48) : [];
  const daily = forecast?.daily ?? [];
  const today = daily[0] ?? null;

  const weekMinC = daily.length > 0 ? Math.min(...daily.map((d) => d.tempMinC)) : -10;
  const weekMaxC = daily.length > 0 ? Math.max(...daily.map((d) => d.tempMaxC)) : 10;
  const weekSpanC = Math.max(1, weekMaxC - weekMinC);

  const activeElevM = sectorSample?.terrain.elevationM ?? mountain.summitElevationM;
  const activeAspectDeg = sectorSample?.terrain.aspectDeg ?? 180;
  const summitWindows = forecast ? analyzeBestSummitWindows(forecast.hourly, activeElevM) : [];

  const handleSelectSummitWindow = (win: SummitWindow) => {
    setExpandedDayDate(win.dayKey);
    if (win.startIndex >= curIdx && win.startIndex < curIdx + 48) {
      setSelectedHourIdx(win.startIndex - curIdx);
    }
    requestAnimationFrame(() => {
      const target = modalScrollRef.current?.querySelector(
        `[data-forecast-day="${win.dayKey}"]`
      ) as HTMLElement | null;
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const ladder = curHour
    ? buildAltitudeLadder(
        activeElevM,
        curHour.tempC,
        curHour.windKph,
        curHour.windDirDeg,
        curHour.freezingLevelM,
        curHour.pressureLevels
      )
    : [];

  const baroTrend = forecast
    ? computeBarometricTrend(
        forecast.hourly.map((h) => h.pressureMslHpa),
        curIdx
      )
    : 'Steady';

  const wmo = curHour ? describeWmoCode(curHour.weatherCode, curHour.isDay) : null;

  // Cloud deck status relative to summit elevation
  const cloudStatus = curHour
    ? curHour.visibilityM < 1200 || (curHour.cloudLowPct > 75 && activeElevM < 2500) || (curHour.cloudMidPct > 80 && activeElevM >= 2500 && activeElevM < 5000)
      ? 'In Cloud Layer'
      : curHour.cloudLowPct > 65 && activeElevM > 2800
      ? 'Above Clouds'
      : 'Clear Air'
    : 'Clear Air';

  const windFaceRelation = curHour
    ? classifyWindRelativeToFace(curHour.windDirDeg, activeAspectDeg)
    : 'Crosswind';

  const cardStyle: React.CSSProperties = {
    borderRadius: isMobile ? 16 : 20,
    background: '#2C2C2E',
    border: '0.5px solid rgba(255, 255, 255, 0.10)',
    padding: isMobile ? 14 : 20,
  };

  return (
    <div
      ref={modalRef}
      data-testid="weather-station-modal"
      role="dialog"
      aria-label="Full Alpine Weather Station"
      aria-hidden={!isOpen}
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      className="liquid-glass-sheet"
      style={{
        position: 'fixed',
        inset: isMobile ? 8 : 16,
        zIndex: 60,
        borderRadius: isMobile ? 24 : 28,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        willChange: 'transform, opacity',
        transform: isOpen
          ? 'translate3d(0, 0, 0)'
          : 'translate3d(0, calc(100% + 24px), 0)',
        opacity: isOpen ? 1 : 0,
        pointerEvents: isOpen ? 'auto' : 'none',
        transition:
          'transform 340ms cubic-bezier(0.32, 0.72, 0, 1), opacity 280ms ease',
      }}
    >
      {/* Fixed Top Bar (Pull Down to Dismiss) */}
      <div
        data-testid="weather-modal-header"
        {...dismissGesture.bindHeader}
        style={{
          padding: isMobile ? '14px 16px' : '18px 20px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.10)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexShrink: 0,
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          cursor: 'grab',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div className="hud-heading" style={{ fontSize: isMobile ? 15 : 18, fontWeight: 700 }}>
            {mountain.name} · {formatSectorTitle(activeSector)}
          </div>
          <div className="tabular-nums" style={{ fontSize: 10, color: '#8A949E', marginTop: 3 }}>
            Open-Meteo best_match · DEM {formatElevation(activeElevM, units.elev)}
            {!isMobile && forecast ? ` · ${forecast.timezone}` : ''}
          </div>
        </div>

        <button
          type="button"
          data-testid="close-weather-station"
          onClick={onClose}
          style={{
            height: 32,
            padding: isMobile ? '0 12px' : '0 14px',
            borderRadius: 9999,
            background: 'rgba(255, 255, 255, 0.10)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            color: '#F5F7FA',
            cursor: 'pointer',
            fontFamily: 'var(--font-display)',
            fontSize: 11,
            fontWeight: 600,
            flexShrink: 0,
          }}
        >
          Back to 3D
        </button>
      </div>

      {/* Symmetric Scrollable Body (with Pull-to-Dismiss Handoff at scrollTop === 0) */}
      <div
        ref={modalScrollRef}
        data-testid="weather-station-scroll"
        {...dismissGesture.bindScrollHandoff}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          touchAction: 'pan-y',
          WebkitOverflowScrolling: 'touch',
          padding: isMobile ? 12 : 20,
        }}
      >
        {isLoading && (
          <div style={{ ...cardStyle, textAlign: 'center', padding: 36 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: '#F5F7FA' }}>
              Fetching 7-day Open-Meteo downscaled forecast...
            </div>
            <div className="tabular-nums" style={{ fontSize: 11, color: '#8A949E', marginTop: 6 }}>
              Upper-air pressure levels · 48h hourly · 7-day alpine outlook
            </div>
          </div>
        )}

        {!isLoading && errorMsg && (
          <div style={cardStyle}>
            <div style={{ fontSize: 14, fontWeight: 600, color: '#F43F5E' }}>
              Weather station unavailable
            </div>
            <div style={{ fontSize: 12, color: '#8A949E', marginTop: 6 }}>{errorMsg}</div>
          </div>
        )}

        {!isLoading && forecast && curHour && wmo && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* 1. Hero Current Conditions */}
            <div
              style={{
                ...cardStyle,
                display: 'flex',
                flexDirection: isMobile ? 'column' : 'row',
                alignItems: isMobile ? 'flex-start' : 'center',
                justifyContent: 'space-between',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
                <div
                  className="tabular-nums"
                  style={{ fontSize: isMobile ? 38 : 48, fontWeight: 600, color: '#F5F7FA', lineHeight: 1 }}
                >
                  {formatTemp(curHour.tempC, units.temp)}
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <WeatherGlyph kind={wmo.glyph} size={20} color="#F5F7FA" />
                    <span style={{ fontSize: 16, fontWeight: 600, color: '#F5F7FA' }}>
                      {wmo.label}
                    </span>
                  </div>
                  <div
                    className="tabular-nums"
                    style={{ fontSize: 12, color: '#8A949E', marginTop: 4 }}
                  >
                    TrueFeel {formatTemp(curHour.apparentTempC, units.temp)}
                    {today
                      ? ` · H ${formatTemp(today.tempMaxC, units.temp)} / L ${formatTemp(today.tempMinC, units.temp)}`
                      : ''}
                  </div>
                </div>
              </div>

              <div
                className="tabular-nums"
                style={{
                  display: 'flex',
                  gap: 20,
                  fontSize: 12,
                  color: '#8A949E',
                }}
              >
                <div>
                  <div className="hud-label" style={{ fontSize: 9 }}>
                    WIND / GUST
                  </div>
                  <div style={{ color: '#F5F7FA', fontWeight: 600, marginTop: 4 }}>
                    {formatWindValue(curHour.windKph, units.wind)} /{' '}
                    {formatWindValue(curHour.gustKph, units.wind)} {windUnitLabel(units.wind)}
                  </div>
                </div>
                <div>
                  <div className="hud-label" style={{ fontSize: 9 }}>
                    FREEZING LEVEL
                  </div>
                  <div style={{ color: '#F5F7FA', fontWeight: 600, marginTop: 4 }}>
                    {formatElevation(curHour.freezingLevelM, units.elev)}
                  </div>
                </div>
              </div>
            </div>

            {/* Best Summit Windows Strip */}
            {summitWindows.length > 0 && (
              <div style={cardStyle} data-testid="summit-windows-strip">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <span className="hud-label" style={{ fontSize: 11, color: '#F5F7FA' }}>
                    Best Summit Windows (05:00–17:00)
                  </span>
                  <span className="tabular-nums" style={{ fontSize: 10, color: '#8A949E' }}>
                    Target {formatElevation(activeElevM, units.elev)}
                  </span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)',
                    gap: 8,
                  }}
                >
                  {summitWindows.map((win) => {
                    const badgeStyle =
                      win.status === 'Optimal'
                        ? {
                            bg: 'rgba(52, 211, 153, 0.16)',
                            border: 'rgba(52, 211, 153, 0.45)',
                            color: '#34D399',
                          }
                        : win.status === 'Marginal'
                          ? {
                              bg: 'rgba(251, 191, 36, 0.16)',
                              border: 'rgba(251, 191, 36, 0.45)',
                              color: '#FBBF24',
                            }
                          : {
                              bg: 'rgba(251, 113, 133, 0.16)',
                              border: 'rgba(251, 113, 133, 0.45)',
                              color: '#FB7185',
                            };
                    return (
                      <button
                        key={win.id}
                        type="button"
                        className="aspect-row-btn"
                        onClick={() => handleSelectSummitWindow(win)}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: 14,
                          background: 'rgba(255, 255, 255, 0.04)',
                          border: '0.5px solid rgba(255, 255, 255, 0.1)',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                          }}
                        >
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#F5F7FA' }}>
                            {win.dayLabel}
                          </span>
                          <span
                            style={{
                              fontSize: 9,
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: 9999,
                              background: badgeStyle.bg,
                              border: `0.5px solid ${badgeStyle.border}`,
                              color: badgeStyle.color,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {win.status}
                          </span>
                        </div>
                        <div
                          className="tabular-nums"
                          style={{ fontSize: 11, color: '#CBD5E1', fontWeight: 600 }}
                        >
                          {win.timeBlock}
                        </div>
                        <div
                          className="tabular-nums"
                          style={{ fontSize: 10, color: '#8A949E' }}
                        >
                          Gust {formatWindValue(win.peakGustKph, units.wind)} {windUnitLabel(units.wind)} · Precip{' '}
                          {win.maxPrecipProbPct}%
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 2. Interactive 48-Hour Forecast Strip + SVG Trend Chart */}
            <div style={cardStyle}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  marginBottom: 14,
                }}
              >
                <span className="hud-label" style={{ fontSize: 11, color: '#F5F7FA' }}>
                  48-Hour Alpine Forecast
                </span>

                {/* Native UISegmentedControl for 48h Chart Tabs */}
                <SegmentedControl
                  options={TREND_TABS.map((t) => ({ value: t.key, label: t.label }))}
                  value={trendTab}
                  onChange={setTrendTab}
                  ariaLabel="48-hour forecast metric tabs"
                  width={isMobile ? '100%' : 420}
                  height={32}
                  fontSize={11}
                  twoByTwo={isMobile}
                  testId="trend-tab-switcher"
                />
              </div>

              {/* Horizontally Scrollable 48h Strip */}
              <div
                data-testid="hourly-48h-strip"
                style={{
                  display: 'flex',
                  gap: 10,
                  overflowX: 'auto',
                  touchAction: 'pan-x',
                  WebkitOverflowScrolling: 'touch',
                  paddingBottom: 8,
                }}
              >
                {next48h.map((pt, idx) => {
                  const ptWmo = describeWmoCode(pt.weatherCode, pt.isDay);
                  const isSelected = idx === selectedHourIdx;
                  return (
                    <button
                      key={pt.time}
                      type="button"
                      data-testid={`hour-card-${idx}`}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedHourIdx(idx)}
                      style={{
                        minWidth: 68,
                        padding: '10px 8px',
                        borderRadius: 14,
                        background: isSelected
                          ? 'rgba(10, 132, 255, 0.18)'
                          : 'rgba(255, 255, 255, 0.04)',
                        border: isSelected
                          ? '0.5px solid rgba(10, 132, 255, 0.65)'
                          : '0.5px solid rgba(255, 255, 255, 0.08)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 6,
                        flexShrink: 0,
                        cursor: 'pointer',
                        transition:
                          'background 180ms ease, border-color 180ms ease, transform 160ms ease',
                      }}
                    >
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: 10,
                          fontWeight: isSelected ? 600 : 400,
                          color: isSelected ? '#0A84FF' : '#8A949E',
                        }}
                      >
                        {idx === 0 ? 'Now' : formatHourLabel(pt.time)}
                      </span>
                      <WeatherGlyph kind={ptWmo.glyph} size={18} />
                      <span
                        className="tabular-nums"
                        style={{ fontSize: 13, fontWeight: 600, color: '#F5F7FA' }}
                      >
                        {formatTemp(pt.tempC, units.temp)}
                      </span>
                      <span className="tabular-nums" style={{ fontSize: 9, color: '#8A949E' }}>
                        G {formatWindValue(pt.gustKph, units.wind)}
                      </span>
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: 9,
                          color: pt.precipProbPct >= 40 ? '#0A84FF' : '#5C6570',
                        }}
                      >
                        {Math.round(pt.precipProbPct)}%
                      </span>
                    </button>
                  );
                })}
              </div>

              <div key={trendTab} className="aspect-tab-enter">
                <InteractiveTrendChart
                  hours={next48h}
                  tab={trendTab}
                  units={units}
                  selectedHourIdx={selectedHourIdx}
                  onSelectHour={setSelectedHourIdx}
                />
              </div>
            </div>

            {/* 3. 7-Day Alpine Outlook (De-boxed Apple Weather Grouped List) */}
            <div style={cardStyle}>
              <div className="hud-label" style={{ fontSize: 11, color: '#FFFFFF', marginBottom: 10 }}>
                7-Day Alpine Outlook
              </div>
              <div
                style={{
                  borderRadius: 14,
                  background: '#1C1C1E',
                  border: '0.5px solid rgba(255, 255, 255, 0.08)',
                  overflow: 'hidden',
                }}
              >
                {daily.map((day, idx) => {
                  const dayWmo = describeWmoCode(day.weatherCode, true);
                  const leftPct = ((day.tempMinC - weekMinC) / weekSpanC) * 100;
                  const widthPct = Math.max(
                    6,
                    ((day.tempMaxC - day.tempMinC) / weekSpanC) * 100
                  );
                  const curDotPct =
                    idx === 0
                      ? Math.max(
                          leftPct,
                          Math.min(
                            leftPct + widthPct,
                            ((curHour.tempC - weekMinC) / weekSpanC) * 100
                          )
                        )
                      : null;
                  const isExpanded = expandedDayDate === day.date;

                  return (
                    <div
                      key={day.date}
                      data-forecast-day={day.date}
                      style={{
                        borderTop: idx > 0 ? '0.5px solid rgba(255, 255, 255, 0.08)' : 'none',
                        overflow: 'hidden',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDayDate(isExpanded ? null : day.date)
                        }
                        style={{
                          width: '100%',
                          padding: isMobile ? '9px 10px' : '10px 14px',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          display: 'grid',
                          gridTemplateColumns: isMobile
                            ? '46px 20px 34px 1fr 34px 14px'
                            : '72px 28px 80px 46px 1fr 46px 16px',
                          alignItems: 'center',
                          gap: isMobile ? 6 : 10,
                          textAlign: 'left',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: isMobile ? 12 : 13, fontWeight: 600, color: '#F5F7FA' }}>
                            {day.dayLabel}
                          </div>
                          {isMobile && (
                            <div className="tabular-nums" style={{ fontSize: 9, color: '#0A84FF' }}>
                              {day.snowfallSumCm >= 0.5
                                ? `+${formatSnowfall(day.snowfallSumCm, units.elev)}`
                                : `${Math.round(day.precipProbMaxPct)}%`}
                            </div>
                          )}
                        </div>
                        <WeatherGlyph kind={dayWmo.glyph} size={17} />
                        {!isMobile && (
                          <span className="tabular-nums" style={{ fontSize: 10, color: '#0A84FF' }}>
                            {day.snowfallSumCm >= 0.5
                              ? `+${formatSnowfall(day.snowfallSumCm, units.elev)}`
                              : day.precipSumMm >= 0.5
                              ? formatPrecip(day.precipSumMm, units.elev)
                              : `${Math.round(day.precipProbMaxPct)}%`}
                          </span>
                        )}
                        <span
                          className="tabular-nums"
                          style={{ fontSize: 12, color: '#8A949E', textAlign: 'right' }}
                        >
                          {formatTemp(day.tempMinC, units.temp)}
                        </span>

                        {/* Proportional Thermal Range Bar */}
                        <div
                          style={{
                            position: 'relative',
                            height: 5,
                            borderRadius: 9999,
                            background: 'rgba(255, 255, 255, 0.08)',
                          }}
                        >
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              bottom: 0,
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                              borderRadius: 9999,
                              background: 'linear-gradient(90deg, #38BDF8, #0A84FF)',
                            }}
                          />
                          {curDotPct !== null && (
                            <div
                              style={{
                                position: 'absolute',
                                top: -2,
                                left: `calc(${curDotPct}% - 4.5px)`,
                                width: 9,
                                height: 9,
                                borderRadius: '50%',
                                background: '#F5F7FA',
                                border: '1.5px solid #0B0D0F',
                              }}
                            />
                          )}
                        </div>

                        <span
                          className="tabular-nums"
                          style={{ fontSize: 12, fontWeight: 600, color: '#F5F7FA' }}
                        >
                          {formatTemp(day.tempMaxC, units.temp)}
                        </span>

                        <span className={`aspect-chevron${isExpanded ? ' is-open' : ''}`} aria-hidden="true">
                          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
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

                      {day.hourly3h.length > 0 && (
                        <div className={`aspect-accordion-grid${isExpanded ? ' is-open' : ''}`}>
                          <div className="aspect-accordion-inner">
                            <div
                              style={{
                                padding: '10px 14px 12px 14px',
                                borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(76px, 1fr))',
                                gap: 8,
                              }}
                            >
                              {day.hourly3h.map((hPt) => {
                                const hw = describeWmoCode(hPt.weatherCode, hPt.isDay);
                                return (
                                  <div
                                    key={hPt.time}
                                    style={{
                                      padding: '7px 8px',
                                      borderRadius: 10,
                                      background: 'rgba(255, 255, 255, 0.03)',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      alignItems: 'center',
                                      gap: 4,
                                    }}
                                  >
                                    <span className="tabular-nums" style={{ fontSize: 9, color: '#8A949E' }}>
                                      {formatHourLabel(hPt.time)}
                                    </span>
                                    <WeatherGlyph kind={hw.glyph} size={14} />
                                    <span className="tabular-nums" style={{ fontSize: 11, fontWeight: 600, color: '#F5F7FA' }}>
                                      {formatTemp(hPt.tempC, units.temp)}
                                    </span>
                                    <span className="tabular-nums" style={{ fontSize: 9, color: '#8A949E' }}>
                                      {formatWindValue(hPt.windKph, units.wind)} {windUnitLabel(units.wind)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4. Bento Grid of 5 Specialized Mountain Modules */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, minmax(0, 1fr))',
                gap: 16,
              }}
            >
              {/* Module 1: Multi-Altitude Thermal & Wind Ladder */}
              <div style={cardStyle}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                  }}
                >
                  <span className="hud-label" style={{ fontSize: 11, color: '#F5F7FA' }}>
                    Multi-Altitude Thermal & Wind Ladder
                  </span>
                  <span className="tabular-nums" style={{ fontSize: 10, color: '#38BDF8' }}>
                    {formatTemp(0, units.temp)} · {formatElevation(curHour.freezingLevelM, units.elev)}
                  </span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {ladder.map((row) => (
                    <div
                      key={row.label}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 14,
                        background: 'rgba(255, 255, 255, 0.04)',
                        display: 'grid',
                        gridTemplateColumns: '1fr auto auto auto',
                        alignItems: 'center',
                        gap: 12,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#F5F7FA' }}>
                          {row.label}
                        </div>
                        <div className="tabular-nums" style={{ fontSize: 10, color: '#8A949E' }}>
                          {formatElevation(row.elevationM, units.elev)}
                        </div>
                      </div>
                      <span
                        className="tabular-nums"
                        style={{ fontSize: 14, fontWeight: 600, color: '#F5F7FA' }}
                      >
                        {formatTemp(row.tempC, units.temp)}
                      </span>
                      <span className="tabular-nums" style={{ fontSize: 11, color: '#8A949E' }}>
                        {formatWindValue(row.windKph, units.wind)} {windUnitLabel(units.wind)}
                      </span>
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          color: row.precipPhase === 'Snow' ? '#38BDF8' : '#8A949E',
                        }}
                      >
                        {row.precipPhase}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Module 2: Cloud Deck & Visibility (Whiteout Risk) */}
              <div style={cardStyle}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                  }}
                >
                  <span className="hud-label" style={{ fontSize: 11, color: '#F5F7FA' }}>
                    Cloud Deck & Visibility
                  </span>
                  <span
                    className="tabular-nums"
                    style={{
                      fontSize: 10,
                      fontWeight: 600,
                      color: cloudStatus === 'In Cloud Layer' ? '#F43F5E' : '#10B981',
                    }}
                  >
                    {cloudStatus}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {[
                    {
                      label: units.elev === 'ft' ? 'High Clouds (>20k ft)' : 'High Clouds (>6 km)',
                      pct: curHour.cloudHighPct,
                    },
                    {
                      label: units.elev === 'ft' ? 'Mid Clouds (6.5k–20k ft)' : 'Mid Clouds (2–6 km)',
                      pct: curHour.cloudMidPct,
                    },
                    {
                      label: units.elev === 'ft' ? 'Low / Valley (<6.5k ft)' : 'Low / Valley (<2 km)',
                      pct: curHour.cloudLowPct,
                    },
                  ].map((tier) => (
                    <div key={tier.label}>
                      <div
                        className="tabular-nums"
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 11,
                          color: '#8A949E',
                          marginBottom: 4,
                        }}
                      >
                        <span>{tier.label}</span>
                        <span style={{ color: '#F5F7FA' }}>{Math.round(tier.pct)}%</span>
                      </div>
                      <div
                        style={{
                          height: 4,
                          borderRadius: 9999,
                          background: 'rgba(255, 255, 255, 0.08)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            width: `${Math.max(3, tier.pct)}%`,
                            background: tier.pct >= 75 ? '#0A84FF' : '#8A949E',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  className="tabular-nums"
                  style={{
                    marginTop: 14,
                    paddingTop: 10,
                    borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    color: '#8A949E',
                  }}
                >
                  <span>Summit Visibility</span>
                  <strong style={{ color: '#F5F7FA' }}>
                    {formatVisibility(curHour.visibilityM, units.wind)}
                  </strong>
                </div>
              </div>

              {/* Module 3: Wind Rose & Gust Vector */}
              <div style={cardStyle}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                  }}
                >
                  <span className="hud-label" style={{ fontSize: 11, color: '#F5F7FA' }}>
                    Wind Rose & Gust Vector
                  </span>
                  <span className="tabular-nums" style={{ fontSize: 10, color: '#0A84FF' }}>
                    {windFaceRelation}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 14 : 20 }}>
                  <svg
                    width={isMobile ? 76 : 96}
                    height={isMobile ? 76 : 96}
                    viewBox="0 0 100 100"
                    aria-hidden="true"
                    style={{ flexShrink: 0 }}
                  >
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      fill="rgba(255,255,255,0.03)"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="1"
                    />
                    <text x="47" y="16" fill="#8A949E" fontSize="9" fontFamily="IBM Plex Mono">
                      N
                    </text>
                    <text x="85" y="53" fill="#8A949E" fontSize="9" fontFamily="IBM Plex Mono">
                      E
                    </text>
                    <text x="47" y="92" fill="#8A949E" fontSize="9" fontFamily="IBM Plex Mono">
                      S
                    </text>
                    <text x="10" y="53" fill="#8A949E" fontSize="9" fontFamily="IBM Plex Mono">
                      W
                    </text>
                    <g transform={`rotate(${curHour.windDirDeg} 50 50)`}>
                      <line
                        x1="50"
                        y1="50"
                        x2="50"
                        y2="18"
                        stroke="#0A84FF"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                      <polygon points="50,12 45,22 55,22" fill="#0A84FF" />
                    </g>
                    <circle cx="50" cy="50" r="3" fill="#F5F7FA" />
                  </svg>

                  <div className="tabular-nums" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div>
                      <div className="hud-label" style={{ fontSize: 9 }}>
                        SUSTAINED / GUSTS
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 600, color: '#F5F7FA', marginTop: 2 }}>
                        {formatWindValue(curHour.windKph, units.wind)} /{' '}
                        {formatWindValue(curHour.gustKph, units.wind)} {windUnitLabel(units.wind)}
                      </div>
                    </div>
                    <div>
                      <div className="hud-label" style={{ fontSize: 9 }}>
                        INCOMING AZIMUTH
                      </div>
                      <div style={{ fontSize: 13, color: '#8A949E', marginTop: 2 }}>
                        {Math.round(curHour.windDirDeg)}° · Face {Math.round(activeAspectDeg)}°
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Module 4: Solar, UV & Daylight Arc */}
              <div style={cardStyle}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                  }}
                >
                  <span className="hud-label" style={{ fontSize: 11, color: '#F5F7FA' }}>
                    Solar, UV & Daylight Arc
                  </span>
                  <span className="tabular-nums" style={{ fontSize: 10, color: '#8A949E' }}>
                    UV {curHour.uvIndex.toFixed(1)} · Peak {today?.uvIndexMax.toFixed(1) ?? '—'}
                  </span>
                </div>

                <svg width="100%" height="58" viewBox="0 0 260 58" aria-hidden="true">
                  <path
                    d="M 16 50 Q 130 -10 244 50"
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.14)"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1="10"
                    y1="50"
                    x2="250"
                    y2="50"
                    stroke="rgba(255, 255, 255, 0.08)"
                    strokeWidth="1"
                  />
                  <circle
                    cx={curHour.isDay ? 130 : 32}
                    cy={curHour.isDay ? 20 : 46}
                    r="5"
                    fill={curHour.isDay ? '#0A84FF' : '#8A949E'}
                  />
                </svg>

                <div
                  className="tabular-nums"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 8,
                    marginTop: 8,
                    fontSize: 11,
                  }}
                >
                  <div>
                    <div className="hud-label" style={{ fontSize: 9 }}>
                      SUNRISE
                    </div>
                    <div style={{ color: '#F5F7FA', fontWeight: 600, marginTop: 2 }}>
                      {today ? formatClockTime(today.sunrise) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="hud-label" style={{ fontSize: 9 }}>
                      SUNSET
                    </div>
                    <div style={{ color: '#F5F7FA', fontWeight: 600, marginTop: 2 }}>
                      {today ? formatClockTime(today.sunset) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="hud-label" style={{ fontSize: 9 }}>
                      RADIATION
                    </div>
                    <div style={{ color: '#F5F7FA', fontWeight: 600, marginTop: 2 }}>
                      {Math.round(curHour.directRadiationWm2 + curHour.diffuseRadiationWm2)} W/m²
                    </div>
                  </div>
                </div>
              </div>

              {/* Module 5: Snowpack, Barometer & Stability */}
              <div
                style={{
                  ...cardStyle,
                  gridColumn: isMobile ? 'span 1' : 'span 2',
                }}
              >
                <div className="hud-label" style={{ fontSize: 11, color: '#F5F7FA', marginBottom: 12 }}>
                  Snowpack, Barometer & Stability
                </div>
                <div
                  className="tabular-nums"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)',
                    gap: 14,
                  }}
                >
                  <div>
                    <div className="hud-label" style={{ fontSize: 9 }}>
                      SNOW DEPTH
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 600, color: '#F5F7FA', marginTop: 4 }}>
                      {formatSnowDepth(curHour.snowDepthM * 100, units.elev)}
                    </div>
                  </div>
                  <div>
                    <div className="hud-label" style={{ fontSize: 9 }}>
                      24H SNOW / RAIN
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 600, color: '#F5F7FA', marginTop: 4 }}>
                      {today ? formatSnowfall(today.snowfallSumCm, units.elev) : '—'}
                    </div>
                    <div style={{ fontSize: 10, color: '#8A949E' }}>
                      {today ? `${formatPrecip(today.precipSumMm, units.elev)} liquid` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="hud-label" style={{ fontSize: 9 }}>
                      SEA-LEVEL BAROMETER
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 600, color: '#F5F7FA', marginTop: 4 }}>
                      {Math.round(curHour.pressureMslHpa)} hPa
                    </div>
                    <div style={{ fontSize: 10, color: '#8A949E' }}>
                      Trend: {baroTrend}
                    </div>
                  </div>
                  <div>
                    <div className="hud-label" style={{ fontSize: 9 }}>
                      CAPE INSTABILITY
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 600, color: '#F5F7FA', marginTop: 4 }}>
                      {Math.round(curHour.capeJkg)} J/kg
                    </div>
                    <div style={{ fontSize: 10, color: '#8A949E' }}>
                      {curHour.capeJkg >= 500 ? 'Convective Risk' : 'Stable Column'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
