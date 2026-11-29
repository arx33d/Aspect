import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { useSheetGesture } from '../hooks/useSheetGesture';
import { searchLocations } from '../core/geocoding';
import type { SearchResult, TerrainOverlayMode, UnitPrefs } from '../core/types';
import { formatCoord } from '../core/units';
import { SegmentedControl } from './SegmentedControl';

interface SearchPillProps {
  activeLocationName: string;
  units: UnitPrefs;
  terrainMode: TerrainOverlayMode;
  isGlobeView: boolean;
  isMobile: boolean;
  hideSearchOnMobile: boolean;
  hideAllChrome?: boolean;
  closeSettingsSeq?: number;
  user: User | null;
  onSelectLocation: (result: SearchResult) => void;
  onToggleTempUnit: () => void;
  onToggleElevUnit: () => void;
  onToggleWindUnit: () => void;
  onChangeTerrainMode: (mode: TerrainOverlayMode) => void;
  onGlobalView: () => void;
  onOpenAuth: () => void;
}

function SegmentedSwitch({
  leftLabel,
  rightLabel,
  isRightActive,
  onToggle,
  ariaLabel,
  width = 74,
}: {
  leftLabel: string;
  rightLabel: string;
  isRightActive: boolean;
  onToggle: () => void;
  ariaLabel: string;
  width?: number;
}) {
  return (
    <SegmentedControl
      options={[
        { value: 'left', label: leftLabel },
        { value: 'right', label: rightLabel },
      ]}
      value={isRightActive ? 'right' : 'left'}
      onChange={(next) => {
        if ((next === 'right') !== isRightActive) onToggle();
      }}
      ariaLabel={ariaLabel}
      width={width}
      height={30}
      fontSize={11}
    />
  );
}

export function SearchPill({
  activeLocationName,
  units,
  terrainMode,
  isGlobeView,
  isMobile,
  hideSearchOnMobile,
  hideAllChrome = false,
  closeSettingsSeq = 0,
  user,
  onSelectLocation,
  onToggleTempUnit,
  onToggleElevUnit,
  onToggleWindUnit,
  onChangeTerrainMode,
  onGlobalView,
  onOpenAuth,
}: SearchPillProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastSelectedQueryRef = useRef<string>('');

  const popoverGesture = useSheetGesture({
    axis: 'y',
    enabled: isSettingsOpen,
    minOffset: -140,
    maxOffset: 0,
    rubberBandFactor: 0.28,
    targetRef: popoverRef,
    onDragFrame: (el, offset) => {
      el.style.transform = `translate3d(0, ${offset}px, 0) scale(1)`;
      el.style.opacity = String(Math.max(0.3, 1 + Math.min(0, offset) / 110));
    },
    onDragRelease: (el) => {
      el.style.transform = '';
      el.style.opacity = '';
    },
    onDragEnd: ({ offset, velocity }) => {
      if (offset < -36 || velocity < -0.35) {
        setIsSettingsOpen(false);
      }
    },
  });

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setIsSettingsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setIsSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed === lastSelectedQueryRef.current) {
      setResults([]);
      setIsLoading(false);
      setErrorMsg(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const hits = await searchLocations(trimmed, controller.signal);
        setResults(hits);
        setIsOpen(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setErrorMsg('Search unavailable');
        }
      } finally {
        setIsLoading(false);
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const handleChoose = (item: SearchResult) => {
    lastSelectedQueryRef.current = item.name.trim();
    onSelectLocation(item);
    setIsOpen(false);
    setResults([]);
    setQuery(item.name);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && results.length > 0) {
      e.preventDefault();
      handleChoose(results[0]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  useEffect(() => {
    if (hideAllChrome || closeSettingsSeq > 0) {
      setIsOpen(false);
      setIsSettingsOpen(false);
    }
  }, [hideAllChrome, closeSettingsSeq]);

  return (
    <div
      ref={wrapperRef}
      data-testid="top-hud-bar"
      style={{
        position: 'fixed',
        top: isMobile ? 12 : 16,
        left: isMobile ? 12 : 16,
        right: isMobile ? 12 : 16,
        zIndex: 45,
        display: 'flex',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: isMobile ? 8 : 12,
        pointerEvents: 'none',
        opacity: hideAllChrome ? 0 : 1,
        transform: hideAllChrome ? 'scale(0.96)' : 'scale(1)',
        willChange: 'transform, opacity',
        transition: 'opacity 220ms ease, transform 220ms ease',
      }}
    >
      {/* Left: Floating Liquid Glass Search Capsule (auto-hides on mobile when telemetry sheet is open) */}
      <div
        data-testid="search-capsule-wrapper"
        style={{
          position: 'relative',
          zIndex: 40,
          width: '100%',
          maxWidth: isMobile ? '100%' : 500,
          pointerEvents: hideSearchOnMobile ? 'none' : 'auto',
          maxHeight: hideSearchOnMobile ? 0 : 60,
          opacity: hideSearchOnMobile ? 0 : 1,
          transform: hideSearchOnMobile
            ? 'translateY(-14px) scale(0.95)'
            : 'translateY(0) scale(1)',
          filter: hideSearchOnMobile ? 'blur(6px)' : 'blur(0px)',
          overflow: hideSearchOnMobile ? 'hidden' : 'visible',
          transition:
            'opacity 300ms cubic-bezier(0.22, 1, 0.36, 1), transform 360ms cubic-bezier(0.22, 1, 0.36, 1), max-height 340ms cubic-bezier(0.22, 1, 0.36, 1), filter 260ms ease',
        }}
      >
        <div
          className="liquid-glass"
          style={{
            height: 46,
            display: 'flex',
            alignItems: 'center',
            borderRadius: 9999,
            paddingRight: 8,
          }}
        >
          {/* Aspect Brand Logo (Icon Only) */}
          <div
            aria-label="Aspect"
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '0 12px 0 14px',
              height: '62%',
              borderRight: '1px solid var(--border-divider)',
              flexShrink: 0,
            }}
          >
            <svg
              width="30"
              height="22"
              viewBox="0 0 40 28"
              fill="none"
              aria-hidden="true"
              style={{
                filter: 'drop-shadow(0 1px 4px rgba(10, 132, 255, 0.35))',
              }}
            >
              <defs>
                <linearGradient id="aspect-ribbon-back" x1="4" y1="24" x2="36" y2="11" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#0A84FF" />
                  <stop offset="55%" stopColor="#5AC8FA" />
                  <stop offset="78%" stopColor="#E5F2FF" />
                  <stop offset="100%" stopColor="#0A84FF" />
                </linearGradient>
                <linearGradient id="aspect-ribbon-front" x1="4" y1="24" x2="36" y2="6" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#0A84FF" />
                  <stop offset="34%" stopColor="#FFFFFF" />
                  <stop offset="68%" stopColor="#5AC8FA" />
                  <stop offset="100%" stopColor="#0A84FF" />
                </linearGradient>
              </defs>
              {/* Lower wave & right secondary peak (passes behind) */}
              <path
                d="M 4 23.5 C 9 19.5, 12.2 16.2, 15.4 17.2 C 18.2 18.1, 19.8 19.8, 22.6 17.2 C 24.4 15.5, 25.8 12.2, 27.4 11.8 C 29.0 11.4, 32.0 17.0, 36 23.5"
                stroke="url(#aspect-ribbon-back)"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Subtle crossing shadow so the front ridge weaves cleanly over the back ridge */}
              <path
                d="M 20.5 11.2 C 22.0 13.0, 23.4 14.9, 24.6 16.5 C 25.6 17.8, 26.8 18.9, 28.0 19.8"
                stroke="rgba(16, 20, 26, 0.72)"
                strokeWidth="4.6"
                strokeLinecap="round"
              />
              {/* Main tall peak & sweeping front ridge */}
              <path
                d="M 4 23.5 C 8.5 16.5, 12.8 7.0, 15.4 6.2 C 17.6 5.6, 21.0 11.8, 24.6 16.5 C 28.0 20.8, 32.0 22.4, 36 23.5"
                stroke="url(#aspect-ribbon-front)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          {/* Search Input */}
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              padding: '0 10px 0 12px',
              gap: 8,
              minWidth: 0,
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              style={{ flexShrink: 0 }}
            >
              <circle cx="7" cy="7" r="4.5" stroke="#8A949E" strokeWidth="1.4" />
              <path d="M10.5 10.5L14 14" stroke="#8A949E" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
            <input
              ref={inputRef}
              type="text"
              maxLength={120}
              value={query}
              onChange={(e) => {
                lastSelectedQueryRef.current = '';
                const sanitized = e.target.value.replace(/[\u0000-\u001F\u007F<>]/g, '');
                setQuery(sanitized);
                if (!isOpen) setIsOpen(true);
              }}
              onFocus={() => {
                if (results.length > 0 && query.trim() !== lastSelectedQueryRef.current) {
                  setIsOpen(true);
                }
              }}
              onKeyDown={handleKeyDown}
              placeholder={`Search peak, pass, or coords (${activeLocationName})`}
              aria-label="Search peak, pass, or coordinates"
              style={{
                width: '100%',
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: '#F5F7FA',
                fontFamily: 'var(--font-display)',
                fontSize: 13,
                fontWeight: 500,
                letterSpacing: '-0.01em',
              }}
            />
            {isLoading && (
              <span className="tabular-nums" style={{ fontSize: 10, color: '#8A949E' }}>
                ...
              </span>
            )}
            {query && !isLoading && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                  setIsOpen(false);
                }}
                aria-label="Clear search"
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: 'none',
                  borderRadius: 9999,
                  color: '#8A949E',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 12,
                  width: 22,
                  height: 22,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                ×
              </button>
            )}
          </div>
        </div>

        {/* Liquid Glass Photon Search Dropdown */}
        {isOpen && (results.length > 0 || errorMsg) && (
          <div
            className="liquid-glass"
            style={{
              position: 'absolute',
              top: 54,
              left: 0,
              right: 0,
              zIndex: 50,
              background: 'var(--glass-bg-solid)',
              borderRadius: 22,
              maxHeight: 290,
              overflowY: 'auto',
              padding: '6px 0',
            }}
          >
            {errorMsg ? (
              <div style={{ padding: '10px 16px', fontSize: 12, color: '#F43F5E' }}>
                {errorMsg}
              </div>
            ) : (
              results.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleChoose(item)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '10px 16px',
                    background: 'transparent',
                    border: 'none',
                    borderBottom:
                      idx < results.length - 1 ? '1px solid var(--border-divider)' : 'none',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      className="hud-heading"
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {item.name}
                    </div>
                    <div
                      className="hud-label"
                      style={{
                        marginTop: 3,
                        fontSize: 10,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {item.subtitle}
                    </div>
                  </div>
                  <div
                    className="tabular-nums"
                    style={{
                      fontSize: 11,
                      color: '#8A949E',
                      flexShrink: 0,
                    }}
                  >
                    {formatCoord(item.lat, 'N', 'S')} {formatCoord(item.lon, 'E', 'W')}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Right: Compact 38x38 Circular Settings Button + Liquid Glass Popover & Profile Button */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginLeft: 'auto',
          flexShrink: 0,
          pointerEvents: hideAllChrome ? 'none' : 'auto',
        }}
      >
      <div
        ref={settingsRef}
        style={{
          position: 'relative',
          pointerEvents: hideAllChrome ? 'none' : 'auto',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          data-testid="hud-settings-btn"
          className="liquid-glass aspect-glass-btn"
          onClick={() => setIsSettingsOpen((o) => !o)}
          aria-label="Units and view settings"
          aria-expanded={isSettingsOpen}
          title="Units & View Settings"
          style={{
            width: 38,
            height: 38,
            borderRadius: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: isSettingsOpen ? '#0A84FF' : '#FFFFFF',
            borderColor: isSettingsOpen ? 'rgba(10, 132, 255, 0.55)' : undefined,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M2.5 4.5H13.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="5.5" cy="4.5" r="1.5" fill="rgba(18, 22, 28, 0.9)" stroke="currentColor" strokeWidth="1.35" />
            <path d="M2.5 8H13.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="10.5" cy="8" r="1.5" fill="rgba(18, 22, 28, 0.9)" stroke="currentColor" strokeWidth="1.35" />
            <path d="M2.5 11.5H13.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="6.5" cy="11.5" r="1.5" fill="rgba(18, 22, 28, 0.9)" stroke="currentColor" strokeWidth="1.35" />
          </svg>
        </button>

        <div
          ref={popoverRef}
          data-testid="hud-settings-popover"
          role="dialog"
          aria-label="Units and View Settings"
          aria-hidden={!isSettingsOpen}
          className="liquid-glass"
          {...popoverGesture.bindHeader}
          style={{
            position: 'absolute',
            top: isMobile ? 46 : -4,
            right: isMobile ? 0 : 46,
            width: isMobile ? 244 : 'auto',
            height: isMobile ? 'auto' : 46,
            borderRadius: isMobile ? 20 : 9999,
            padding: isMobile ? 14 : '0 10px',
            background: 'rgba(24, 26, 30, 0.90)',
            backdropFilter: 'blur(32px) saturate(200%)',
            WebkitBackdropFilter: 'blur(32px) saturate(200%)',
            border: '0.5px solid rgba(255, 255, 255, 0.16)',
            boxShadow: 'inset 0 0.5px 0 rgba(255, 255, 255, 0.22), 0 16px 40px rgba(0, 0, 0, 0.48)',
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            alignItems: isMobile ? 'stretch' : 'center',
            gap: isMobile ? 12 : 8,
            zIndex: 60,
            whiteSpace: isMobile ? 'normal' : 'nowrap',
            touchAction: 'none',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            willChange: 'transform, opacity',
            transformOrigin: isMobile ? 'top right' : 'right center',
            opacity: isSettingsOpen ? 1 : 0,
            pointerEvents: isSettingsOpen ? 'auto' : 'none',
            transform: isSettingsOpen
              ? 'translate3d(0, 0, 0) scale(1)'
              : isMobile
              ? 'translate3d(0, -8px, 0) scale(0.90)'
              : 'translate3d(24px, 0, 0) scale(0.90)',
            transition:
              'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
          }}
        >
          {isMobile ? (
            <>
              <div>
                <div className="hud-label" style={{ marginBottom: 8 }}>
                  Units
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <span style={{ fontSize: 12, color: '#F5F7FA', fontWeight: 500 }}>Temperature</span>
                    <SegmentedSwitch
                      leftLabel="°C"
                      rightLabel="°F"
                      isRightActive={units.temp === 'F'}
                      onToggle={onToggleTempUnit}
                      ariaLabel="Toggle temperature unit"
                      width={72}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <span style={{ fontSize: 12, color: '#F5F7FA', fontWeight: 500 }}>Elevation</span>
                    <SegmentedSwitch
                      leftLabel="m"
                      rightLabel="ft"
                      isRightActive={units.elev === 'ft'}
                      onToggle={onToggleElevUnit}
                      ariaLabel="Toggle elevation unit"
                      width={72}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <span style={{ fontSize: 12, color: '#F5F7FA', fontWeight: 500 }}>Wind Speed</span>
                    <SegmentedSwitch
                      leftLabel="km/h"
                      rightLabel="mph"
                      isRightActive={units.wind === 'mph'}
                      onToggle={onToggleWindUnit}
                      ariaLabel="Toggle wind speed unit"
                      width={86}
                    />
                  </div>
                </div>
              </div>

              <div style={{ height: 1, background: 'var(--border-divider)' }} />

              <div>
                <div className="hud-label" style={{ marginBottom: 8 }}>
                  View
                </div>
                <button
                  type="button"
                  className="aspect-glass-btn"
                  onClick={() => {
                    onGlobalView();
                    setIsSettingsOpen(false);
                  }}
                  style={{
                    width: '100%',
                    height: 34,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                    borderRadius: 9999,
                    background: isGlobeView ? 'var(--accent-blue-dim)' : '#2C2C2E',
                    border: isGlobeView
                      ? '0.5px solid rgba(10, 132, 255, 0.55)'
                      : '0.5px solid rgba(255, 255, 255, 0.10)',
                    color: isGlobeView ? '#0A84FF' : '#FFFFFF',
                    cursor: 'pointer',
                    fontFamily: 'var(--font-display)',
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.3" />
                    <ellipse cx="8" cy="8" rx="2.7" ry="6" stroke="currentColor" strokeWidth="1.1" />
                    <path d="M2.2 8H13.8" stroke="currentColor" strokeWidth="1.1" />
                  </svg>
                  <span>Global View</span>
                </button>
              </div>

              <div style={{ height: 1, background: 'var(--border-divider)' }} />

              <div>
                <div className="hud-label" style={{ marginBottom: 8 }}>
                  Terrain Overlay
                </div>
                <SegmentedControl<TerrainOverlayMode>
                  options={[
                    { value: 'standard', label: 'Standard' },
                    { value: 'slope', label: 'Slope' },
                    { value: 'aspect', label: 'Aspect' },
                  ]}
                  value={terrainMode}
                  onChange={onChangeTerrainMode}
                  ariaLabel="Terrain overlay mode"
                  height={30}
                  fontSize={11}
                  testId="terrain-mode-control"
                />
              </div>
            </>
          ) : (
            <>
              <SegmentedSwitch
                leftLabel="°C"
                rightLabel="°F"
                isRightActive={units.temp === 'F'}
                onToggle={onToggleTempUnit}
                ariaLabel="Toggle temperature unit"
                width={68}
              />
              <SegmentedSwitch
                leftLabel="m"
                rightLabel="ft"
                isRightActive={units.elev === 'ft'}
                onToggle={onToggleElevUnit}
                ariaLabel="Toggle elevation unit"
                width={64}
              />
              <SegmentedSwitch
                leftLabel="km/h"
                rightLabel="mph"
                isRightActive={units.wind === 'mph'}
                onToggle={onToggleWindUnit}
                ariaLabel="Toggle wind speed unit"
                width={86}
              />
              <div style={{ width: 1, height: 22, background: 'var(--border-divider)' }} />
              <SegmentedControl<TerrainOverlayMode>
                options={[
                  { value: 'standard', label: 'Standard' },
                  { value: 'slope', label: 'Slope' },
                  { value: 'aspect', label: 'Aspect' },
                ]}
                value={terrainMode}
                onChange={onChangeTerrainMode}
                ariaLabel="Terrain overlay mode"
                width={174}
                height={30}
                fontSize={11}
                testId="terrain-mode-control"
              />
              <div style={{ width: 1, height: 22, background: 'var(--border-divider)' }} />
              <button
                type="button"
                className="aspect-glass-btn"
                onClick={() => {
                  onGlobalView();
                  setIsSettingsOpen(false);
                }}
                style={{
                  height: 30,
                  padding: '0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  borderRadius: 9999,
                  background: isGlobeView ? 'var(--accent-blue-dim)' : 'rgba(255, 255, 255, 0.08)',
                  border: isGlobeView
                    ? '0.5px solid rgba(10, 132, 255, 0.55)'
                    : '0.5px solid rgba(255, 255, 255, 0.12)',
                  color: isGlobeView ? '#0A84FF' : '#FFFFFF',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-display)',
                  fontSize: 11,
                  fontWeight: 600,
                }}
              >
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.3" />
                  <ellipse cx="8" cy="8" rx="2.7" ry="6" stroke="currentColor" strokeWidth="1.1" />
                  <path d="M2.2 8H13.8" stroke="currentColor" strokeWidth="1.1" />
                </svg>
                <span>Global View</span>
              </button>
            </>
          )}
        </div>
      </div>

      <button
        type="button"
        data-testid="hud-auth-btn"
        className="liquid-glass aspect-glass-btn"
        onClick={() => {
          setIsSettingsOpen(false);
          setIsOpen(false);
          onOpenAuth();
        }}
        aria-label={user ? 'Account settings' : 'Sign in with Google'}
        title={user ? user.displayName || user.email || 'Account' : 'Sign In'}
        style={{
          width: 38,
          height: 38,
          borderRadius: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: user ? '#0A84FF' : '#FFFFFF',
          borderColor: user ? 'rgba(10, 132, 255, 0.55)' : undefined,
          cursor: 'pointer',
          padding: 0,
          overflow: 'hidden',
          flexShrink: 0,
          pointerEvents: hideAllChrome ? 'none' : 'auto',
        }}
      >
        {user?.photoURL ? (
          <img
            src={user.photoURL}
            alt={user.displayName ?? 'Profile'}
            referrerPolicy="no-referrer"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              borderRadius: 9999,
              display: 'block',
            }}
          />
        ) : user ? (
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 13,
              fontWeight: 700,
              color: '#FFFFFF',
            }}
          >
            {(user.displayName || user.email || 'A').charAt(0).toUpperCase()}
          </span>
        ) : (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="5.5" r="2.75" stroke="currentColor" strokeWidth="1.35" />
            <path
              d="M3.25 13.25C3.75 10.95 5.65 9.75 8 9.75C10.35 9.75 12.25 10.95 12.75 13.25"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
          </svg>
        )}
      </button>
      </div>
    </div>
  );
}
