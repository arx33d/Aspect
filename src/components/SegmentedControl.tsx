import { useRef, useState } from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  width?: number | string;
  height?: number;
  fontSize?: number;
  twoByTwo?: boolean;
  testId?: string;
}

function rubberBand(overshoot: number, maxOvershoot = 0.28): number {
  if (overshoot === 0) return 0;
  const sign = Math.sign(overshoot);
  const abs = Math.abs(overshoot);
  return sign * maxOvershoot * (1 - Math.exp(-abs * 2.4));
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  width = '100%',
  height = 32,
  fontSize = 11,
  twoByTwo = false,
  testId,
}: SegmentedControlProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [isPressing, setIsPressing] = useState(false);
  const [dragPos, setDragPos] = useState<number | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    didDrag: boolean;
    rect: DOMRect;
  } | null>(null);

  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = Math.max(1, options.length);
  const pad = twoByTwo ? 4 : 3;

  const computeLinearPos = (clientX: number, rect: DOMRect): number => {
    const innerWidth = Math.max(1, rect.width - pad * 2);
    const segWidth = innerWidth / count;
    const relX = clientX - rect.left - pad;
    const rawIdx = relX / segWidth - 0.5;
    if (rawIdx < 0) return rubberBand(rawIdx);
    if (rawIdx > count - 1) return count - 1 + rubberBand(rawIdx - (count - 1));
    return rawIdx;
  };

  const indexFromPoint = (clientX: number, clientY: number, rect: DOMRect): number => {
    if (twoByTwo) {
      const col = clientX - rect.left < rect.width / 2 ? 0 : 1;
      const row = clientY - rect.top < rect.height / 2 ? 0 : 1;
      return Math.min(count - 1, row * 2 + col);
    }
    const innerWidth = Math.max(1, rect.width - pad * 2);
    const segWidth = innerWidth / count;
    const raw = Math.floor((clientX - rect.left - pad) / segWidth);
    return Math.max(0, Math.min(count - 1, raw));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      didDrag: false,
      rect,
    };
    setIsPressing(true);
    try {
      track.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic event pointer capture errors
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const dx = Math.abs(e.clientX - state.startX);
    const dy = Math.abs(e.clientY - state.startY);
    if (!state.didDrag && dx + dy > 4) {
      state.didDrag = true;
    }
    if (state.didDrag && !twoByTwo) {
      setDragPos(computeLinearPos(e.clientX, state.rect));
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsPressing(false);
    setDragPos(null);

    try {
      trackRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (commit) {
      const targetIdx = indexFromPoint(e.clientX, e.clientY, state.rect);
      const nextOption = options[targetIdx];
      if (nextOption && nextOption.value !== value) {
        onChange(nextOption.value);
      }
    }
  };

  const visualIndex = dragPos !== null ? dragPos : activeIndex;
  const thumbScale = isPressing ? 1.06 : 1;

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      data-testid={testId}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, true)}
      onPointerCancel={(e) => finishPointer(e, false)}
      style={{
        position: 'relative',
        width,
        height: twoByTwo ? 'auto' : height,
        padding: pad,
        borderRadius: twoByTwo ? 14 : 9999,
        background: 'var(--seg-track)',
        display: 'grid',
        gridTemplateColumns: twoByTwo ? 'repeat(2, 1fr)' : `repeat(${count}, 1fr)`,
        alignItems: 'center',
        flexShrink: 0,
        boxSizing: 'border-box',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {/* Single Sliding Elevated Pill Thumb with iOS 26/27 Lift & Specular Highlight */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: pad,
          left: pad,
          width: twoByTwo
            ? `calc((100% - ${pad * 2}px) / 2)`
            : `calc((100% - ${pad * 2}px) / ${count})`,
          height: twoByTwo
            ? `calc((100% - ${pad * 2}px) / 2)`
            : height - pad * 2,
          borderRadius: twoByTwo ? 10 : 9999,
          background: isPressing ? 'rgba(255, 255, 255, 0.22)' : 'var(--seg-thumb)',
          boxShadow: isPressing
            ? '0 4px 14px rgba(0, 0, 0, 0.36), inset 0 0.5px 0 rgba(255, 255, 255, 0.38)'
            : '0 2px 8px rgba(0, 0, 0, 0.25), inset 0 0.5px 0 rgba(255, 255, 255, 0.18)',
          transform: twoByTwo
            ? `translate3d(${(activeIndex % 2) * 100}%, ${Math.floor(activeIndex / 2) * 100}%, 0) scale(${thumbScale})`
            : `translate3d(${visualIndex * 100}%, 0, 0) scale(${thumbScale})`,
          transition:
            dragPos !== null
              ? 'background 140ms ease, box-shadow 140ms ease'
              : 'transform 280ms cubic-bezier(0.32, 0.72, 0, 1), background 160ms ease, box-shadow 160ms ease',
          pointerEvents: 'none',
          willChange: 'transform',
        }}
      />

      {options.map((opt, idx) => {
        const isSelected = opt.value === value;
        const isDragHovered = dragPos !== null && Math.round(dragPos) === idx;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={(e) => {
              // Keyboard activation (Enter/Space) has detail === 0
              if (e.detail === 0) onChange(opt.value);
            }}
            className="tabular-nums"
            data-segment-index={idx}
            data-active-index={activeIndex}
            style={{
              position: 'relative',
              zIndex: 1,
              height: twoByTwo ? 'auto' : height - pad * 2,
              padding: twoByTwo ? '6px 8px' : '0 6px',
              border: 'none',
              borderRadius: twoByTwo ? 10 : 9999,
              background: 'transparent',
              color: isSelected || isDragHovered ? '#FFFFFF' : '#8E8E93',
              fontFamily: 'var(--font-display)',
              fontSize,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textAlign: 'center',
              transition: 'color 160ms ease',
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
