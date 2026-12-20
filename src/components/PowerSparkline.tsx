interface PowerSparklineProps {
  samples: number[];
}

export function PowerSparkline({samples}: PowerSparklineProps) {
  const width = 520;
  const height = 84;
  const padY = 10;

  if (samples.length < 2) {
    return (
      <div className="flex h-[84px] items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] text-xs text-[#64748B]">
        Start simulation to chart active power (last 60 seconds).
      </div>
    );
  }

  const maxVal = Math.max(...samples, 20);
  const minVal = 0;
  const range = Math.max(1, maxVal - minVal);

  const points = samples
    .map((val, idx) => {
      const x = (idx / Math.max(1, samples.length - 1)) * width;
      const y = height - padY - ((val - minVal) / range) * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const areaPoints = `0,${height} ${points} ${width},${height}`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-[#64748B]">
        <span>Simulated active power (last {samples.length}s)</span>
        <span className="font-mono tabular-nums">Peak {maxVal.toFixed(1)} W</span>
      </div>
      <div className="overflow-hidden rounded-lg border border-[#E2E7EB] bg-[#F8FAFB] px-2 pt-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-[72px] w-full"
          preserveAspectRatio="none"
          role="img"
          aria-label={`Active power sparkline peaking at ${maxVal.toFixed(1)} watts`}
        >
          <line x1="0" y1={padY} x2={width} y2={padY} stroke="#E2E7EB" strokeDasharray="3 3" />
          <line x1="0" y1={height / 2} x2={width} y2={height / 2} stroke="#E2E7EB" strokeDasharray="3 3" />
          <polygon points={areaPoints} fill="rgba(15, 118, 110, 0.08)" />
          <polyline
            fill="none"
            stroke="#0F766E"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={points}
          />
        </svg>
      </div>
    </div>
  );
}
