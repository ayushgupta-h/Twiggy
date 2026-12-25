"use client";

/**
 * Flowing sauce band with rounded scallops above and drips below.
 * Uses preserveAspectRatio="none" + explicit pixel heights synchronized with Ticker.
 */
export function SauceBand({ className = "" }: { className?: string }) {
  const scallops = Array.from({ length: 14 }, (_, i) => ({
    cx: 40 + i * 104,
    cy: 36 + ((i * 29) % 3) * 4,
    r: 35 + ((i * 17) % 3) * 2,
  }));
  const drips = Array.from({ length: 12 }, (_, i) => ({
    cx: 60 + i * 118,
    cy: 100 + ((i * 41) % 4) * 6,
    r: 28 + ((i * 13) % 3) * 2,
  }));

  return (
    <div className={`w-full leading-[0] ${className}`} aria-hidden="true">
      <svg
        viewBox="0 0 1440 128"
        preserveAspectRatio="none"
        className="block h-[74px] w-full md:h-[124px]"
      >
        <rect x="0" y="40" width="1440" height="62" fill="var(--red)" />
        {scallops.map((c, i) => (
          <circle key={`t${i}`} cx={c.cx} cy={c.cy} r={c.r} fill="var(--red)" />
        ))}
        {drips.map((c, i) => (
          <circle key={`d${i}`} cx={c.cx} cy={c.cy} r={c.r} fill="var(--red)" />
        ))}
      </svg>
    </div>
  );
}

/** Cream drips hanging from the top over the red Delivering section. */
export function DripTop({ className = "" }: { className?: string }) {
  const drips = Array.from({ length: 15 }, (_, i) => ({
    cx: 48 + i * 96,
    cy: 24 + ((i * 31) % 4) * 6,
    r: 22 + ((i * 19) % 3) * 4,
  }));

  return (
    <div
      className={`w-full leading-[0] bg-[color:var(--red)] ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 1440 84"
        preserveAspectRatio="none"
        className="block h-[56px] w-full md:h-[84px]"
      >
        <rect x="0" y="0" width="1440" height="24" fill="var(--cream)" />
        {drips.map((c, i) => (
          <circle key={i} cx={c.cx} cy={c.cy} r={c.r} fill="var(--cream)" />
        ))}
      </svg>
    </div>
  );
}
