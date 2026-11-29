interface MicroSeverityBarProps {
  value: number;
  min: number;
  max: number;
  color: string;
}

export function MicroSeverityBar({ value, min, max, color }: MicroSeverityBarProps) {
  const pct =
    max <= min ? 0 : Math.max(4, Math.min(100, ((value - min) / (max - min)) * 100));

  return (
    <div
      style={{
        height: 2,
        width: '100%',
        background: '#1E2329',
        overflow: 'hidden',
        borderRadius: 9999,
      }}
    >
      <div
        style={{
          height: '100%',
          width: `${pct}%`,
          background: color,
          transition:
            'width 280ms cubic-bezier(0.22, 1, 0.36, 1), background-color 240ms ease',
        }}
      />
    </div>
  );
}
