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
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = Math.max(1, options.length);
  const pad = twoByTwo ? 4 : 3;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      data-testid={testId}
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
      }}
    >
      {/* Single Sliding Elevated Pill Thumb */}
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
          background: 'var(--seg-thumb)',
          boxShadow:
            '0 2px 8px rgba(0, 0, 0, 0.25), inset 0 0.5px 0 rgba(255, 255, 255, 0.18)',
          transform: twoByTwo
            ? `translate3d(${(activeIndex % 2) * 100}%, ${Math.floor(activeIndex / 2) * 100}%, 0)`
            : `translate3d(${activeIndex * 100}%, 0, 0)`,
          transition: 'transform 280ms cubic-bezier(0.32, 0.72, 0, 1)',
          pointerEvents: 'none',
        }}
      />

      {options.map((opt, idx) => {
        const isSelected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => onChange(opt.value)}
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
              color: isSelected ? '#FFFFFF' : '#8E8E93',
              fontFamily: 'var(--font-display)',
              fontSize,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textAlign: 'center',
              transition: 'color 180ms ease',
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
