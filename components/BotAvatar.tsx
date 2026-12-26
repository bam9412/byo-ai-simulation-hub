"use client";

import type { SpotDef } from "../lib/roster";

function armorColor(spot: Pick<SpotDef, "base" | "armor">): string {
  if (spot.armor) return spot.armor;
  return spot.base === "red" ? "#c2443a" : "#3871d1";
}

function visorColor(spot: Pick<SpotDef, "slug" | "base">): string {
  if (spot.slug === "sol") return "#9ce0f5";
  if (spot.slug === "rhee") return "#a3eed4";
  if (spot.slug === "orin") return "#f5c6c0";
  if (spot.slug === "nova") return "#1f1b16";
  if (spot.slug === "vance") return "#f0ca6c";
  return spot.base === "red" ? "#1e1a18" : "#151f2e";
}

/** Crisp original SVG badge avatar per bot with reserved square dimensions. */
export default function BotAvatar({
  spot,
  size = 36,
  speaking = false,
}: {
  spot: Pick<SpotDef, "slug" | "name" | "base" | "armor" | "accent" | "lead" | "vehicle">;
  size?: number;
  speaking?: boolean;
}) {
  const fill = armorColor(spot);
  const visor = visorColor(spot);
  const rim = spot.base === "red" ? "#e15a4a" : "#4c86e8";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      style={{
        display: "block",
        flex: "0 0 auto",
        borderRadius: 10,
        background: "#1c1815",
        border: `1.5px solid ${speaking ? "#f0b85b" : rim}`,
      }}
    >
      <circle cx="20" cy="20" r="18" fill={spot.base === "red" ? "rgba(225,90,74,0.14)" : "rgba(76,134,232,0.14)"} />
      {spot.vehicle === "tank" ? (
        <g>
          <rect x="7" y="24" width="26" height="7" rx="3" fill="#2b2d2f" />
          <rect x="10" y="18" width="20" height="8" rx="2" fill={fill} />
          <rect x="12" y="21" width="16" height="2" rx="1" fill={spot.accent} />
          <rect x="14" y="11" width="12" height="8" rx="2" fill={fill} />
          <rect x="24" y="13" width="10" height="3" rx="1" fill="#2b2d2f" />
        </g>
      ) : (
        <g>
          <path d="M10 35 C10 27, 30 27, 30 35 Z" fill={fill} />
          <rect x="12" y="10" width="16" height="15" rx="5" fill={fill} />
          {spot.lead && <rect x="16" y="7.5" width="8" height="3" rx="1.5" fill="#e6c56a" />}
          <rect x="14" y="15" width="12" height="5" rx="2" fill={visor} />
          <rect x="15.5" y="16" width="4" height="1.4" rx="0.7" fill="rgba(255,255,255,0.45)" />
          <rect x="15" y="28" width="10" height="2.6" rx="1" fill={spot.accent} opacity="0.9" />
        </g>
      )}
    </svg>
  );
}
