"use client";

import { ROSTER } from "../lib/roster";

// Flat stand-in when WebGL is missing. Figures use the same percentage anchors as the chips.
export default function CanyonFallback() {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Box outpost, red outpost facing blue outpost, with Vance, Jax, Mira, Orin, Nova, Echo, Rhee, Kael, and Sol" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}>
      <defs>
        <linearGradient id="outpost-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7eadd4" />
          <stop offset="0.55" stopColor="#f6d7b4" />
          <stop offset="1" stopColor="#e7c296" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" fill="url(#outpost-sky)" />
      <polygon points="0,28 8,16 18,24 30,12 44,22 56,14 70,23 82,12 100,26 100,38 0,40" fill="#6e3b32" />
      <polygon points="0,78 12,86 28,80 48,90 68,82 86,91 100,78 100,100 0,100" fill="#8d4b38" />
      <rect x="0" y="38" width="100" height="42" fill="#e0c08a" />
      <path d="M38 46 C 46 52, 54 58, 62 50" fill="none" stroke="#8a6244" strokeWidth="3" />
      <rect x="14" y="20" width="28" height="56" rx="1" fill="#9d342c" />
      <rect x="64" y="34" width="24" height="40" rx="1" fill="#2a5fbf" />
      <text x="28" y="25" textAnchor="middle" fontSize="3.2" fontFamily="system-ui, sans-serif" fill="#fff6ee" fontWeight="700">RED OUTPOST</text>
      <text x="76" y="40" textAnchor="middle" fontSize="3.2" fontFamily="system-ui, sans-serif" fill="#fff6ee" fontWeight="700">BLUE OUTPOST</text>
      <text x="50" y="24" textAnchor="middle" fontSize="4.2" fontFamily="system-ui, sans-serif" fill="#fff6ee" fontWeight="700">OUTPOST HUB</text>
      {ROSTER.map((spot) => {
        const fill = spot.armor || (spot.base === "red" ? "#b33a32" : "#2c5ec4");
        if (spot.vehicle === "tank") {
          return (
            <g key={spot.id} transform={`translate(${spot.fx} ${spot.fy})`} data-bot={spot.slug}>
              <title>{spot.name}</title>
              <ellipse cx="0" cy="4.7" rx="2.7" ry="0.48" fill="#1a1208" opacity="0.35" />
              <rect x="-2.35" y="2.55" width="1.15" height="0.7" rx="0.12" fill="#1a1c1f" />
              <rect x="1.2" y="2.55" width="1.15" height="0.7" rx="0.12" fill="#1a1c1f" />
              <rect x="-2.35" y="1.15" width="1.15" height="0.7" rx="0.12" fill="#1a1c1f" />
              <rect x="1.2" y="1.15" width="1.15" height="0.7" rx="0.12" fill="#1a1c1f" />
              <rect x="-1.45" y="1.05" width="2.9" height="2.15" rx="0.16" fill={fill} />
              <rect x="-1.2" y="1.7" width="2.4" height="0.32" rx="0.04" fill={spot.accent} />
              <rect x="-0.72" y="-0.15" width="1.44" height="1.05" rx="0.12" fill={fill} />
              <rect x="-0.1" y="-1.7" width="0.22" height="1.65" fill="#1a1c1f" />
              <text x="0" y="6.35" textAnchor="middle" fontSize="2.15" fontFamily="system-ui, sans-serif" fontWeight="700" fill="#fff6ee" stroke="#1a1208" strokeWidth="0.32" paintOrder="stroke">{spot.name}</text>
            </g>
          );
        }
        return (
          <g key={spot.id} transform={`translate(${spot.fx} ${spot.fy})`} data-bot={spot.slug}>
            <title>{spot.name}</title>
            <ellipse cx="0" cy="4.55" rx="1.85" ry="0.42" fill="#1a1208" opacity="0.35" />
            <rect x="-0.82" y="2.55" width="0.46" height="1.7" rx="0.14" fill="#2c2624" />
            <rect x="0.36" y="2.55" width="0.46" height="1.7" rx="0.14" fill="#2c2624" />
            <rect x="-1.2" y="0.55" width="2.4" height="2.2" rx="0.3" fill={fill} />
            {spot.armor && <rect x="-0.7" y="1.15" width="1.4" height="0.48" rx="0.06" fill={spot.base === "red" ? "#c4453c" : "#3c78d8"} />}
            <rect x="-0.86" y="-0.55" width="1.72" height="1.2" rx="0.24" fill={fill} />
            <rect x="-0.62" y="-0.18" width="1.24" height="0.32" fill="#14171c" />
            {spot.lead && <rect x="-0.4" y="-0.72" width="0.8" height="0.16" rx="0.04" fill="#e6c56a" />}
            <text x="0" y="6.35" textAnchor="middle" fontSize="2.15" fontFamily="system-ui, sans-serif" fontWeight="700" fill="#fff6ee" stroke="#1a1208" strokeWidth="0.32" paintOrder="stroke">{spot.name}</text>
          </g>
        );
      })}
    </svg>
  );
}
