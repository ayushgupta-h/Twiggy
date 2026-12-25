"use client";

export function Sparkle({
  className = "",
  color = "var(--red)",
  size = 34,
  delay = 0,
}: {
  className?: string;
  color?: string;
  size?: number;
  delay?: number;
}) {
  return (
    <svg
      className={`sparkle pointer-events-none ${className}`}
      style={{ animationDelay: `${delay}s` }}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M20 1 C21.8 11.5 24.5 15.6 39 20 C24.5 24.4 21.8 28.5 20 39 C18.2 28.5 15.5 24.4 1 20 C15.5 15.6 18.2 11.5 20 1 Z"
        fill={color}
      />
    </svg>
  );
}
