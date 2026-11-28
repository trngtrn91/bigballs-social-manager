"use client";

import { useEffect, useRef } from "react";
import { TechBracketBox } from "@/components/ui/TechBracketBox";

export interface HudCallout {
  label: string;
  value: string;
  accent?: "cyan" | "violet" | "default";
}

interface QuantumMatrixCanvasProps {
  callouts?: HudCallout[];
}

interface FilamentNode {
  bx: number;
  by: number;
  bz: number;
  freqX: number;
  freqY: number;
  freqZ: number;
  amp: number;
  phase: number;
}

interface Filament {
  nodes: FilamentNode[];
  hueBase: number;
  hueSpan: number;
  sat: number;
  light: number;
  width: number;
  alpha: number;
  radialNorm: number;
  layer: "core" | "mid" | "outer";
}

const DEFAULT_CALLOUTS: HudCallout[] = [
  { label: "ROTATION MATRIX", value: "DETERMINISTIC", accent: "cyan" },
  { label: "COURT MATRIX", value: "6 COURTS", accent: "default" },
  { label: "TARGET QUOTA", value: "9 MATCHES", accent: "violet" },
  { label: "SYNC STATE", value: "ACTIVE", accent: "cyan" },
];

// Deterministic PRNG so the 3D ribbon cube looks cohesive across renders & SSR hydration
function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildFilaments(count: number): Filament[] {
  const rand = createRng(20261127);
  const filaments: Filament[] = [];

  for (let i = 0; i < count; i++) {
    const u = rand();
    // Bias distribution across inner core, mid shell, and outer cube faces/edges
    const layer: Filament["layer"] =
      u < 0.24 ? "core" : u < 0.62 ? "mid" : "outer";

    const halfExtent =
      layer === "core"
        ? 0.42 + rand() * 0.28
        : layer === "mid"
          ? 0.65 + rand() * 0.25
          : 0.85 + rand() * 0.18;

    // Anchor point in normalized cube space [-1, 1]^3
    let ax = (rand() * 2 - 1) * halfExtent;
    let ay = (rand() * 2 - 1) * halfExtent;
    let az = (rand() * 2 - 1) * halfExtent;

    // Push outer layer toward faces/edges so the cubic silhouette reads crisply
    if (layer === "outer") {
      const axis = Math.floor(rand() * 3);
      const sign = rand() < 0.5 ? -1 : 1;
      const faceDepth = 0.72 + rand() * 0.28;
      if (axis === 0) ax = sign * faceDepth;
      else if (axis === 1) ay = sign * faceDepth;
      else az = sign * faceDepth;
    }

    const nodeCount = 8 + Math.floor(rand() * 3); // 8..10 points per calligraphic ribbon
    const nodes: FilamentNode[] = [];
    const rx = 0.12 + rand() * 0.14;
    const ry = 0.12 + rand() * 0.14;
    const rz = 0.12 + rand() * 0.14;
    const loopTwist = (rand() * 2 - 1) * Math.PI * 1.9;
    const basePhase = rand() * Math.PI * 2;

    for (let k = 0; k < nodeCount; k++) {
      const frac = k / (nodeCount - 1);
      const angle = basePhase + frac * Math.PI * 2.35 + loopTwist * frac;
      const lobe = Math.sin(frac * Math.PI * 1.6 + basePhase);

      const bx = Math.max(-0.98, Math.min(0.98, ax + Math.cos(angle) * rx + lobe * 0.05));
      const by = Math.max(-0.98, Math.min(0.98, ay + Math.sin(angle * 1.25) * ry));
      const bz = Math.max(-0.98, Math.min(0.98, az + Math.sin(angle * 0.85 + 1.1) * rz));

      nodes.push({
        bx,
        by,
        bz,
        freqX: 0.7 + rand() * 0.9,
        freqY: 0.7 + rand() * 0.9,
        freqZ: 0.6 + rand() * 0.9,
        amp: 0.028 + rand() * 0.032,
        phase: basePhase + k * 0.48,
      });
    }

    const radialNorm = Math.min(1, Math.hypot(ax, ay, az) / 1.55);

    // Palette matching the reference: luminous cyan core, electric blue mid, vivid violet/magenta outer curls
    let hueBase = 190;
    let sat = 92;
    let light = 50;
    let width = 1.45;
    let alpha = 0.78;

    if (layer === "core") {
      hueBase = 186 + rand() * 14; // cyan-aqua
      sat = 96;
      light = 52 + rand() * 10;
      width = 1.65 + rand() * 0.8;
      alpha = 0.72 + rand() * 0.22;
    } else if (layer === "mid") {
      hueBase = rand() < 0.55 ? 194 + rand() * 26 : 242 + rand() * 34; // electric sky -> indigo/violet
      sat = 90;
      light = 52 + rand() * 8;
      width = 1.3 + rand() * 0.75;
      alpha = 0.62 + rand() * 0.24;
    } else {
      const roll = rand();
      if (roll < 0.34) {
        hueBase = 188 + rand() * 14; // crisp outer cyan highlights
        sat = 95;
        light = 49;
      } else if (roll < 0.7) {
        hueBase = 262 + rand() * 24; // electric violet
        sat = 88;
        light = 54;
      } else {
        hueBase = 288 + rand() * 24; // magenta-orchid
        sat = 86;
        light = 55;
      }
      width = 1.15 + rand() * 0.8;
      alpha = 0.58 + rand() * 0.28;
    }

    filaments.push({
      nodes,
      hueBase,
      hueSpan: 12 + rand() * 16,
      sat,
      light,
      width,
      alpha,
      radialNorm,
      layer,
    });
  }

  return filaments;
}

const CALLOUT_POSITIONS = [
  "top-[9%] left-[5%]",
  "top-[9%] right-[5%]",
  "bottom-[9%] left-[5%]",
  "right-[5%] bottom-[9%]",
] as const;

export function QuantumMatrixCanvas({
  callouts = DEFAULT_CALLOUTS,
}: QuantumMatrixCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let width = 0;
    let height = 0;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    const isCompactOrTouch =
      width < 900 || window.matchMedia("(pointer: coarse)").matches;
    const filaments = buildFilaments(isCompactOrTouch ? 170 : 320);

    // Preallocated projection buffer to minimize per-frame GC
    const projected = filaments.map((f) => ({
      filament: f,
      avgZ: 0,
      pts: f.nodes.map(() => ({ x: 0, y: 0, z: 0 })),
    }));

    // Interactive pointer tilt + drag orbit state
    let targetTiltX = 0;
    let targetTiltY = 0;
    let tiltX = 0;
    let tiltY = 0;
    let dragRotX = 0;
    let dragRotY = 0;
    let isDragging = false;
    let lastPointerX = 0;
    let lastPointerY = 0;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
      targetTiltY = nx * 0.42;
      targetTiltX = -ny * 0.36;

      if (isDragging) {
        const dx = e.clientX - lastPointerX;
        const dy = e.clientY - lastPointerY;
        dragRotY += dx * 0.0075;
        dragRotX += dy * 0.0075;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    };

    const handlePointerUp = () => {
      isDragging = false;
    };

    const handlePointerLeave = () => {
      isDragging = false;
      targetTiltX = 0;
      targetTiltY = 0;
    };

    container.addEventListener("pointermove", handlePointerMove);
    container.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointerup", handlePointerUp);
    container.addEventListener("pointerleave", handlePointerLeave);

    let t = 0;

    const renderFrame = (advanceTime: boolean) => {
      if (advanceTime) {
        t += 0.011;
      }

      tiltX += (targetTiltX - tiltX) * 0.08;
      tiltY += (targetTiltY - tiltY) * 0.08;

      // Crisp white background with an ultra-subtle cool vignette edge
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.51;
      const minDim = Math.min(width, height);
      const cubeScale = minDim * 0.255;
      const focal = minDim * 1.45;

      // Subtle cool studio radial wash + luminous cyan core aura behind the 3D ribbon cube
      const edgeWash = ctx.createRadialGradient(
        cx,
        cy,
        cubeScale * 0.65,
        cx,
        cy,
        Math.max(width, height) * 0.68,
      );
      edgeWash.addColorStop(0, "rgba(255, 255, 255, 0)");
      edgeWash.addColorStop(1, "rgba(241, 245, 249, 0.72)");
      ctx.fillStyle = edgeWash;
      ctx.fillRect(0, 0, width, height);

      const coreAura = ctx.createRadialGradient(
        cx,
        cy,
        4,
        cx,
        cy,
        cubeScale * 1.85,
      );
      coreAura.addColorStop(0, "rgba(34, 211, 238, 0.24)");
      coreAura.addColorStop(0.38, "rgba(56, 189, 248, 0.13)");
      coreAura.addColorStop(0.72, "rgba(124, 58, 237, 0.05)");
      coreAura.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = coreAura;
      ctx.fillRect(0, 0, width, height);

      const angleY = t * 0.28 + tiltY + dragRotY + 0.42;
      const angleX = 0.24 + Math.sin(t * 0.22) * 0.1 + tiltX + dragRotX;
      const angleZ = Math.sin(t * 0.16) * 0.06;

      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);
      const cosZ = Math.cos(angleZ);
      const sinZ = Math.sin(angleZ);

      for (let i = 0; i < projected.length; i++) {
        const item = projected[i];
        const nodes = item.filament.nodes;
        let zSum = 0;

        for (let k = 0; k < nodes.length; k++) {
          const n = nodes[k];
          const lx =
            (n.bx + Math.sin(t * n.freqX + n.phase) * n.amp) * cubeScale;
          const ly =
            (n.by + Math.cos(t * n.freqY + n.phase * 1.1) * n.amp) * cubeScale;
          const lz =
            (n.bz + Math.sin(t * n.freqZ - n.phase * 0.9) * n.amp) * cubeScale;

          // Z-tilt -> Y-yaw -> X-pitch
          const x0 = lx * cosZ - ly * sinZ;
          const y0 = lx * sinZ + ly * cosZ;
          const rx = x0 * cosY - lz * sinY;
          const rz1 = x0 * sinY + lz * cosY;
          const ry = y0 * cosX - rz1 * sinX;
          const rz = y0 * sinX + rz1 * cosX;

          const perspective = focal / Math.max(120, focal + rz + cubeScale * 0.4);
          item.pts[k].x = cx + rx * perspective;
          item.pts[k].y = cy + ry * perspective;
          item.pts[k].z = rz;
          zSum += rz;
        }

        item.avgZ = zSum / nodes.length;
      }

      // Painter's algorithm: far ribbons first (+Z), near ribbons last (-Z)
      projected.sort((a, b) => b.avgZ - a.avgZ);

      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (let i = 0; i < projected.length; i++) {
        const { filament, avgZ, pts } = projected[i];
        const depthNorm = Math.max(
          0,
          Math.min(1, 0.5 - avgZ / Math.max(1, cubeScale * 2.4)),
        );
        const hue = filament.hueBase + Math.sin(t * 0.4 + i * 0.25) * filament.hueSpan;
        const light =
          filament.layer === "core"
            ? Math.min(62, filament.light + depthNorm * 8)
            : Math.max(42, filament.light - depthNorm * 7);
        const alpha = Math.min(
          0.92,
          filament.alpha * (0.48 + depthNorm * 0.65),
        );

        ctx.strokeStyle = `hsla(${hue.toFixed(1)}, ${filament.sat}%, ${light.toFixed(1)}%, ${alpha.toFixed(3)})`;
        ctx.lineWidth = filament.width * (0.72 + depthNorm * 0.58);

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length - 1; k++) {
          const midX = (pts[k].x + pts[k + 1].x) * 0.5;
          const midY = (pts[k].y + pts[k + 1].y) * 0.5;
          ctx.quadraticCurveTo(pts[k].x, pts[k].y, midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }

      // Subtle crisp cyan core glow strands right at the center
      const innerPulse = ctx.createRadialGradient(
        cx,
        cy,
        2,
        cx,
        cy,
        cubeScale * 0.55,
      );
      innerPulse.addColorStop(0, "rgba(165, 243, 252, 0.34)");
      innerPulse.addColorStop(0.55, "rgba(34, 211, 238, 0.10)");
      innerPulse.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = innerPulse;
      ctx.fillRect(cx - cubeScale, cy - cubeScale, cubeScale * 2, cubeScale * 2);

      if (!reducedMotion) {
        animId = requestAnimationFrame(() => renderFrame(true));
      }
    };

    renderFrame(false);

    return () => {
      cancelAnimationFrame(animId);
      observer.disconnect();
      container.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerUp);
      container.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, []);

  const visibleCallouts = callouts.slice(0, 4);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full cursor-grab overflow-hidden bg-white select-none active:cursor-grabbing"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Dotted 1px HUD Leader Lines + Cyan Anchor Dots */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <polyline
          points="15,13 24,22 33,33"
          fill="none"
          stroke="rgba(100,116,139,0.42)"
          strokeWidth="0.16"
          strokeDasharray="0.5 0.6"
        />
        <circle cx="33" cy="33" r="0.5" fill="#22d3ee" />

        <polyline
          points="85,13 76,22 67,33"
          fill="none"
          stroke="rgba(100,116,139,0.42)"
          strokeWidth="0.16"
          strokeDasharray="0.5 0.6"
        />
        <circle cx="67" cy="33" r="0.5" fill="#22d3ee" />

        <polyline
          points="15,87 24,78 33,67"
          fill="none"
          stroke="rgba(100,116,139,0.42)"
          strokeWidth="0.16"
          strokeDasharray="0.5 0.6"
        />
        <circle cx="33" cy="67" r="0.5" fill="#22d3ee" />

        <polyline
          points="85,87 76,78 67,67"
          fill="none"
          stroke="rgba(100,116,139,0.42)"
          strokeWidth="0.16"
          strokeDasharray="0.5 0.6"
        />
        <circle cx="67" cy="67" r="0.5" fill="#22d3ee" />
      </svg>

      {/* Light Bracketed HUD Callout Chips */}
      {visibleCallouts.map((c, idx) => {
        const valueColor =
          c.accent === "cyan"
            ? "text-cyan-600"
            : c.accent === "violet"
              ? "text-violet-600"
              : "text-[#0b0c0f]";

        return (
          <TechBracketBox
            key={`${c.label}-${idx}`}
            variant="light"
            className={`pointer-events-none absolute ${CALLOUT_POSITIONS[idx]} px-2.5 py-1.5`}
          >
            <div className="font-mono-tech flex items-center gap-1.5 text-[9px] tracking-[0.14em] uppercase">
              <span className="text-[#5c6370]">{c.label}:</span>
              <span className={`font-semibold ${valueColor}`}>{c.value}</span>
            </div>
          </TechBracketBox>
        );
      })}
    </div>
  );
}
