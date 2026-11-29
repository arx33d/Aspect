import { useEffect, useState } from 'react';
import { RouteProfilePoint, UnitPrefs } from '../core/types';
import { formatElevation, formatTemp, formatWindValue, windUnitLabel } from '../core/units';

interface RouteProfileChartProps {
  routeName: string;
  points: readonly RouteProfilePoint[];
  isLoading: boolean;
  units: UnitPrefs;
  onScrubPoint: (point: RouteProfilePoint | null) => void;
  onCloseRoute: () => void;
}

export function RouteProfileChart({
  routeName,
  points,
  isLoading,
  units,
  onScrubPoint,
  onCloseRoute,
}: RouteProfileChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [lockedIdx, setLockedIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
    setLockedIdx(null);
  }, [routeName, points]);

  const width = 290;
  const height = 84;
  const padX = 8;
  const padY = 10;

  if (isLoading) {
    return (
      <div
        className="aspect-fade-in"
        style={{
          padding: '12px 14px',
          borderRadius: 16,
          background: 'rgba(10, 132, 255, 0.08)',
          border: '1px solid rgba(10, 132, 255, 0.35)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#F5F7FA' }}>{routeName}</span>
          <span className="tabular-nums" style={{ fontSize: 10, color: '#0A84FF' }}>
            Sampling DEM...
          </span>
        </div>
      </div>
    );
  }

  if (points.length < 2) return null;

  const elevs = points.map((p) => p.elevationM);
  const minE = Math.min(...elevs);
  const maxE = Math.max(...elevs);
  const spanE = Math.max(10, maxE - minE);
  const totalKm = Math.max(0.1, points[points.length - 1].distanceKm);

  const coords = points.map((pt) => {
    const x = padX + (pt.distanceKm / totalKm) * (width - padX * 2);
    const y = height - padY - ((pt.elevationM - minE) / spanE) * (height - padY * 2);
    return { x, y, pt };
  });

  const resolvedIdx =
    lockedIdx !== null ? lockedIdx : hoverIdx !== null ? hoverIdx : coords.length - 1;
  const activePt = coords[Math.min(resolvedIdx, coords.length - 1)];
  const isLocked = lockedIdx !== null;

  const findNearestIdx = (e: React.MouseEvent<SVGSVGElement>): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    let nearest = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const d = Math.abs(coords[i].x - relX);
      if (d < bestDist) {
        bestDist = d;
        nearest = i;
      }
    }
    return nearest;
  };

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (isLocked) return;
    const nearest = findNearestIdx(e);
    setHoverIdx(nearest);
    onScrubPoint(coords[nearest].pt);
  };

  const handlePointerLeave = () => {
    setHoverIdx(null);
    if (!isLocked) {
      onScrubPoint(null);
    }
  };

  const handleChartClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const nearest = findNearestIdx(e);
    if (lockedIdx === nearest) {
      setLockedIdx(null);
      setHoverIdx(nearest);
      onScrubPoint(coords[nearest].pt);
    } else {
      setLockedIdx(nearest);
      onScrubPoint(coords[nearest].pt);
    }
  };

  const polylineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaStr = `${coords[0].x.toFixed(1)},${height - padY} ${polylineStr} ${coords[coords.length - 1].x.toFixed(1)},${height - padY}`;

  return (
    <div
      data-testid="route-profile-chart"
      className="aspect-fade-in"
      style={{
        padding: '12px 14px',
        borderRadius: 16,
        background: 'rgba(10, 132, 255, 0.08)',
        border: '1px solid rgba(10, 132, 255, 0.42)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          marginBottom: 8,
        }}
      >
        <span
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: '#F5F7FA',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {routeName}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {isLocked && (
            <button
              type="button"
              data-testid="route-unlock-btn"
              onClick={() => {
                setLockedIdx(null);
                onScrubPoint(null);
              }}
              style={{
                background: 'rgba(10, 132, 255, 0.22)',
                border: '1px solid rgba(10, 132, 255, 0.65)',
                borderRadius: 9999,
                color: '#0A84FF',
                cursor: 'pointer',
                fontSize: 9,
                fontWeight: 600,
                padding: '2px 7px',
              }}
            >
              LOCKED · Unlock
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setLockedIdx(null);
              onScrubPoint(null);
              onCloseRoute();
            }}
            style={{
              background: 'rgba(255, 255, 255, 0.08)',
              border: 'none',
              borderRadius: 9999,
              color: '#8A949E',
              cursor: 'pointer',
              fontSize: 10,
              padding: '2px 8px',
            }}
          >
            Hide
          </button>
        </div>
      </div>

      {/* Live Scrub / Lock Readout */}
      <div
        className="tabular-nums"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10,
          color: '#8A949E',
          marginBottom: 6,
        }}
      >
        <span>
          <strong style={{ color: '#F5F7FA' }}>{activePt.pt.distanceKm.toFixed(1)} km</strong> ·{' '}
          {formatElevation(activePt.pt.elevationM, units.elev)}
        </span>
        <span>
          <strong style={{ color: '#F5F7FA' }}>
            {formatTemp(activePt.pt.trueFeelTempC, units.temp)}
          </strong>{' '}
          · {formatWindValue(activePt.pt.windKph, units.wind)} {windUnitLabel(units.wind)}
        </span>
      </div>

      <svg
        data-testid="route-profile-svg"
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        onClick={handleChartClick}
        style={{ cursor: 'crosshair', display: 'block', touchAction: 'pan-y' }}
      >
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="rgba(255, 255, 255, 0.1)"
          strokeWidth="1"
        />
        <polygon points={areaStr} fill="rgba(10, 132, 255, 0.14)" />
        <polyline
          fill="none"
          stroke="#0A84FF"
          strokeWidth="1.8"
          strokeLinejoin="round"
          points={polylineStr}
        />

        {/* Scrub / Lock Cursor */}
        <line
          x1={activePt.x}
          y1={padY}
          x2={activePt.x}
          y2={height - padY}
          stroke={isLocked ? '#0A84FF' : 'rgba(245, 247, 250, 0.45)'}
          strokeWidth={isLocked ? '1.4' : '1'}
          strokeDasharray={isLocked ? undefined : '2 2'}
        />
        <circle
          cx={activePt.x}
          cy={activePt.y}
          r={isLocked ? 4.2 : 3.5}
          fill="#0A84FF"
          stroke="#F5F7FA"
          strokeWidth="1.5"
        />
      </svg>

      <div
        className="tabular-nums"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 9,
          color: '#5C6570',
          marginTop: 2,
        }}
      >
        <span>Trailhead · {formatElevation(minE, units.elev)}</span>
        <span>{isLocked ? 'Click point to unlock' : 'Hover to scrub · Click to lock'}</span>
        <span>{formatElevation(maxE, units.elev)}</span>
      </div>
    </div>
  );
}
