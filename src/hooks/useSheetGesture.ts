import { useCallback, useEffect, useRef, useState } from 'react';

export interface SheetGestureResult {
  offset: number;
  /** Velocity along the drag axis in px/ms (positive = down or right, negative = up or left). */
  velocity: number;
}

export interface UseSheetGestureOptions {
  axis: 'x' | 'y';
  enabled?: boolean;
  /** Minimum un-damped offset before rubber-band resistance kicks in (default -Infinity). */
  minOffset?: number;
  /** Maximum un-damped offset before rubber-band resistance kicks in (default Infinity). */
  maxOffset?: number;
  /** Damping factor when pulling past minOffset or maxOffset (default 0.28). */
  rubberBandFactor?: number;
  /** Optional scroll container for native scroll-to-drag handoff when scrollTop <= 0. */
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  /** Whether pulling down from scrollTop === 0 on the scroll container can initiate a drag. */
  allowScrollHandoff?: boolean;
  /** Optional target element ref for 60fps direct DOM rAF transform updates (zero React re-renders during drag). */
  targetRef?: React.RefObject<HTMLElement | null>;
  /** Called inside requestAnimationFrame during active dragging when targetRef is provided. */
  onDragFrame?: (el: HTMLElement, offset: number) => void;
  /** Called once on release when targetRef is provided to clear any temporary inline drag styles before React commits. */
  onDragRelease?: (el: HTMLElement) => void;
  onDragEnd: (result: SheetGestureResult) => void;
}

function applyRubberBand(
  raw: number,
  minOffset: number,
  maxOffset: number,
  factor: number
): number {
  if (raw < minOffset) {
    return minOffset + (raw - minOffset) * factor;
  }
  if (raw > maxOffset) {
    return maxOffset + (raw - maxOffset) * factor;
  }
  return raw;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-drag-handle="true"]')) return false;
  return Boolean(target.closest('button, a, input, select, textarea, [role="tab"]'));
}

export function useSheetGesture({
  axis,
  enabled = true,
  minOffset = -Infinity,
  maxOffset = Infinity,
  rubberBandFactor = 0.28,
  scrollContainerRef,
  allowScrollHandoff = true,
  targetRef,
  onDragFrame,
  onDragRelease,
  onDragEnd,
}: UseSheetGestureOptions) {
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);

  const rafIdRef = useRef<number | null>(null);
  const stateRef = useRef({
    pending: false,
    dragging: false,
    fromScroll: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    dragOrigin: 0,
    lastPos: 0,
    lastTime: 0,
    velocity: 0,
    currentOffset: 0,
  });

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const startPending = useCallback(
    (e: React.PointerEvent<HTMLElement>, fromScroll: boolean) => {
      if (!enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (isInteractiveTarget(e.target)) return;
      e.stopPropagation();

      if (fromScroll && allowScrollHandoff) {
        const scroller = scrollContainerRef?.current;
        if (scroller && scroller.scrollTop > 1) return;
      }

      const pos = axis === 'y' ? e.clientY : e.clientX;
      stateRef.current = {
        pending: true,
        dragging: false,
        fromScroll,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        dragOrigin: pos,
        lastPos: pos,
        lastTime: performance.now(),
        velocity: 0,
        currentOffset: 0,
      };

      if (!fromScroll) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic event pointer capture errors
        }
      }
    },
    [enabled, axis, allowScrollHandoff, scrollContainerRef]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const s = stateRef.current;
      if (!s.pending && !s.dragging) return;
      if (e.pointerId !== s.pointerId) return;
      e.stopPropagation();

      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      const primaryDelta = axis === 'y' ? dy : dx;
      const crossDelta = axis === 'y' ? dx : dy;

      if (s.pending) {
        if (Math.abs(crossDelta) > 10 && Math.abs(crossDelta) > Math.abs(primaryDelta)) {
          s.pending = false;
          return;
        }
        if (Math.abs(primaryDelta) < 6) return;

        if (s.fromScroll) {
          const scroller = scrollContainerRef?.current;
          if (!allowScrollHandoff || (scroller && scroller.scrollTop > 1) || primaryDelta <= 0) {
            s.pending = false;
            return;
          }
        }

        s.pending = false;
        s.dragging = true;
        const pos = axis === 'y' ? e.clientY : e.clientX;
        s.dragOrigin = pos;
        s.lastPos = pos;
        s.lastTime = performance.now();
        s.velocity = 0;
        s.currentOffset = 0;

        if (targetRef?.current && onDragFrame) {
          targetRef.current.setAttribute('data-dragging', 'true');
          targetRef.current.style.transition = 'none';
        } else {
          setIsDragging(true);
        }

        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Pointer capture may fail in synthetic test events; safe to ignore
        }
        return;
      }

      const pos = axis === 'y' ? e.clientY : e.clientX;
      const now = performance.now();
      const dt = Math.max(1, now - s.lastTime);
      const instantVelocity = (pos - s.lastPos) / dt;
      s.velocity = s.velocity * 0.4 + instantVelocity * 0.6;
      s.lastPos = pos;
      s.lastTime = now;

      const raw = pos - s.dragOrigin;
      const damped = applyRubberBand(raw, minOffset, maxOffset, rubberBandFactor);
      s.currentOffset = damped;

      if (targetRef?.current && onDragFrame) {
        if (rafIdRef.current === null) {
          rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            if (stateRef.current.dragging && targetRef.current) {
              onDragFrame(targetRef.current, stateRef.current.currentOffset);
            }
          });
        }
      } else {
        setDragOffset(damped);
      }
    },
    [axis, minOffset, maxOffset, rubberBandFactor, scrollContainerRef, allowScrollHandoff, targetRef, onDragFrame]
  );

  const finishGesture = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const s = stateRef.current;
      if (e.pointerId !== s.pointerId && s.pointerId !== -1) return;
      if (s.pending || s.dragging) {
        e.stopPropagation();
      }

      const wasDragging = s.dragging;
      const finalOffset = s.currentOffset;
      const finalVelocity = s.velocity;

      s.pending = false;
      s.dragging = false;
      s.pointerId = -1;
      s.currentOffset = 0;
      s.velocity = 0;

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      if (wasDragging) {
        try {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release errors
        }

        if (targetRef?.current && onDragFrame) {
          targetRef.current.removeAttribute('data-dragging');
          targetRef.current.style.transition = '';
          onDragRelease?.(targetRef.current);
        } else {
          setIsDragging(false);
          setDragOffset(0);
        }

        onDragEnd({ offset: finalOffset, velocity: finalVelocity });
      }
    },
    [targetRef, onDragFrame, onDragRelease, onDragEnd]
  );

  return {
    isDragging,
    dragOffset,
    bindHeader: {
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => startPending(e, false),
      onPointerMove: handlePointerMove,
      onPointerUp: finishGesture,
      onPointerCancel: finishGesture,
    },
    bindScrollHandoff: {
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => startPending(e, true),
      onPointerMove: handlePointerMove,
      onPointerUp: finishGesture,
      onPointerCancel: finishGesture,
    },
  };
}
