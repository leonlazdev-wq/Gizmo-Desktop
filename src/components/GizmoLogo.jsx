import React, { useId } from "react";

/**
 * Custom Gizmo Desktop brand monogram: dark Slate squircle with luminous
 * Gizmo Cyan cyber-aperture "G" monogram and neural-spark node.
 *
 * @param {object} props
 * @param {number} [props.size=28] - Width/height in pixels.
 * @param {string} [props.className=""] - Extra CSS classes for layout/spacing.
 * @param {boolean} [props.glow=false] - Enables soft outer cyan ambient glow.
 */
export function GizmoLogo({ size = 28, className = "", glow = false }) {
  const uid = useId().replace(/:/g, "");
  const bgId = `gz-bg-${uid}`;
  const glowTopId = `gz-glow-top-${uid}`;
  const rimId = `gz-rim-${uid}`;
  const gGradId = `gz-g-${uid}`;
  const nodeId = `gz-node-${uid}`;
  const clipId = `gz-clip-${uid}`;
  const shadowId = `gz-shadow-${uid}`;

  const gPath =
    "M 355.27 160.14 " +
    "A 138 138 0 1 0 391.90 232.00 " +
    "L 266 232 " +
    "C 259.4 232 254 237.4 254 244 " +
    "L 254 274 " +
    "C 254 280.6 259.4 286 266 286 " +
    "L 332.32 286.00 " +
    "A 82 82 0 1 1 314.99 199.04 " +
    "Z";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center select-none ${className}`}
      style={{
        width: size,
        height: size,
        filter: glow
          ? "drop-shadow(0 0 14px rgba(34, 211, 238, 0.36)) drop-shadow(0 4px 10px rgba(2, 6, 15, 0.5))"
          : undefined,
      }}
      aria-label="Gizmo Desktop"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        width={size}
        height={size}
        role="img"
        aria-hidden="true"
        className="block h-full w-full"
      >
        <defs>
          <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#171e2b" />
            <stop offset="50%" stopColor="#0d1118" />
            <stop offset="100%" stopColor="#080b10" />
          </linearGradient>
          <radialGradient id={glowTopId} cx="68%" cy="24%" r="62%">
            <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.32" />
            <stop offset="48%" stopColor="#0891b2" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#06b6d4" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={rimId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#a5f3fc" stopOpacity="0.62" />
            <stop offset="30%" stopColor="#22d3ee" stopOpacity="0.24" />
            <stop offset="68%" stopColor="#334155" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.48" />
          </linearGradient>
          <linearGradient id={gGradId} x1="0.12" y1="0.04" x2="0.9" y2="0.96">
            <stop offset="0%" stopColor="#cffafe" />
            <stop offset="24%" stopColor="#22d3ee" />
            <stop offset="64%" stopColor="#06b6d4" />
            <stop offset="100%" stopColor="#0e7490" />
          </linearGradient>
          <linearGradient id={nodeId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="48%" stopColor="#67e8f9" />
            <stop offset="100%" stopColor="#06b6d4" />
          </linearGradient>
          <clipPath id={clipId}>
            <path d={gPath} />
          </clipPath>
          <filter id={shadowId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="12" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect x="28" y="28" width="456" height="456" rx="108" fill={`url(#${bgId})`} />
        <rect x="28" y="28" width="456" height="456" rx="108" fill={`url(#${glowTopId})`} />
        <circle
          cx="256"
          cy="256"
          r="182"
          fill="none"
          stroke="#22d3ee"
          strokeOpacity="0.16"
          strokeWidth="2.5"
          strokeDasharray="16 14 5 14"
        />
        <rect
          x="28"
          y="28"
          width="456"
          height="456"
          rx="108"
          fill="none"
          stroke={`url(#${rimId})`}
          strokeWidth="6"
        />

        {glow ? (
          <path d={gPath} fill="#06b6d4" opacity="0.34" filter={`url(#${shadowId})`} />
        ) : null}

        <path d={gPath} fill={`url(#${gGradId})`} />

        <g clipPath={`url(#${clipId})`}>
          <path
            d="M 333.78 163.31 A 121 121 0 0 0 139.69 222.65"
            fill="none"
            stroke="#ecfeff"
            strokeOpacity="0.48"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <line
            x1="264"
            y1="236"
            x2="394"
            y2="236"
            stroke="#ecfeff"
            strokeOpacity="0.52"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </g>

        <path
          d="M 366 177 Q 366 196 385 196 Q 366 196 366 215 Q 366 196 347 196 Q 366 196 366 177 Z"
          fill={`url(#${nodeId})`}
        />
      </svg>
    </span>
  );
}

export default GizmoLogo;
