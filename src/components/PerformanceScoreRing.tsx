import React from 'react';

interface PerformanceScoreRingProps {
  value: number | null;
  size?: number;
  strokeWidth?: number;
  label?: string;
  sublabel?: string;
  accent?: 'green' | 'orange' | 'indigo';
}

export const PerformanceScoreRing: React.FC<PerformanceScoreRingProps> = ({
  value,
  size = 84,
  strokeWidth = 8,
  label,
  sublabel,
  accent = 'green',
}) => {
  const clamped =
    value !== null && Number.isFinite(value)
      ? Math.max(0, Math.min(100, Math.round(value)))
      : null;

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset =
    clamped !== null ? circumference - (clamped / 100) * circumference : circumference;

  const strokeColor =
    clamped === null
      ? 'stroke-[#CBD5CE] dark:stroke-[#2A3F34]'
      : accent === 'indigo'
        ? 'stroke-[#4338CA] dark:stroke-[#818CF8]'
        : accent === 'orange' || clamped < 60
          ? 'stroke-[#F97316] dark:stroke-[#FB923C]'
          : 'stroke-[#0B5D3B] dark:stroke-[#34D399]';

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-[#E3E9E4] dark:stroke-[#24372D]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={`${strokeColor} transition-all duration-500`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight px-1">
        <span className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2] tabular-nums">
          {clamped !== null ? `${clamped}%` : '—'}
        </span>
        {label && (
          <span className="text-[9px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] truncate max-w-full">
            {label}
          </span>
        )}
        {sublabel && (
          <span className="text-[8px] font-medium text-[#5B6B62] dark:text-[#9CB0A5] truncate max-w-full">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
};
