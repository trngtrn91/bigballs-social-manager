"use client";

import { useEffect, useRef } from "react";
import { TechBracketBox } from "@/components/ui/TechBracketBox";

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hue: number;
  size: number;
  phase: number;
}

export function QuantumMatrixCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);

    const COUNT = 1800;
    const particles: Particle[] = Array.from({ length: COUNT }, (_, i) => {
      const theta = (i * 2.399963) % (Math.PI * 2);
      const phi = Math.acos(1 - (2 * (i + 0.5)) / COUNT);
      const r = 40 + ((i * 73) % 190);
      return {
        x: r * Math.sin(phi) * Math.cos(theta),
        y: r * Math.sin(phi) * Math.sin(theta) * 0.85,
        z: r * Math.cos(phi),
        vx: 0,
        vy: 0,
        vz: 0,
        hue: r < 95 ? 185 : r < 145 ? 225 : 275 + ((i * 19) % 55),
        size: r < 90 ? 1.5 : 1.1,
        phase: (i * 0.017) % (Math.PI * 2),
      };
    });

    let t = 0;

    const frame = () => {
      t += 0.008;

      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(7, 9, 15, 0.24)";
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.52;
      const cy = height * 0.52;

      // Radial core backlight
      const glow = ctx.createRadialGradient(
        cx,
        cy,
        8,
        cx,
        cy,
        Math.min(width, height) * 0.48,
      );
      glow.addColorStop(0, "rgba(180, 252, 255, 0.16)");
      glow.addColorStop(0.28, "rgba(6, 182, 212, 0.10)");
      glow.addColorStop(0.65, "rgba(124, 58, 237, 0.05)");
      glow.addColorStop(1, "rgba(7, 9, 15, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      ctx.globalCompositeOperation = "lighter";

      const cosY = Math.cos(t * 0.45);
      const sinY = Math.sin(t * 0.45);
      const cosX = Math.cos(0.32 + Math.sin(t * 0.3) * 0.15);
      const sinX = Math.sin(0.32 + Math.sin(t * 0.3) * 0.15);

      for (let i = 0; i < COUNT; i++) {
        const p = particles[i];
        const swirl =
          Math.sin(p.y * 0.025 + t * 1.4 + p.phase) * 0.55 +
          Math.cos(p.z * 0.022 - t) * 0.45;
        const px = p.x + swirl * 14;
        const py = p.y + Math.cos(p.x * 0.024 + t + p.phase) * 14;
        const pz = p.z + Math.sin(p.x * 0.02 - t * 1.2) * 14;

        const rx = px * cosY - pz * sinY;
        const rz1 = px * sinY + pz * cosY;
        const ry = py * cosX - rz1 * sinX;
        const rz = py * sinX + rz1 * cosX;

        const perspective = 440 / (440 + rz + 120);
        const sx = cx + rx * perspective;
        const sy = cy + ry * perspective;

        const prevAngle = t - 0.035;
        const tx =
          sx - (rx * 0.015 + Math.sin(p.phase + prevAngle * 2) * 7) * perspective;
        const ty =
          sy - (ry * 0.015 + Math.cos(p.phase + prevAngle * 2) * 7) * perspective;

        const dist = Math.hypot(rx, ry);
        const alpha = Math.max(0.12, Math.min(0.85, perspective * 0.9 - dist * 0.0012));

        if (dist < 62) {
          ctx.strokeStyle = `rgba(210, 255, 255, ${alpha})`;
        } else if (dist < 130) {
          ctx.strokeStyle = `hsla(${p.hue}, 95%, 62%, ${alpha})`;
        } else {
          ctx.strokeStyle = `hsla(${p.hue}, 90%, 58%, ${alpha * 0.78})`;
        }

        ctx.lineWidth = p.size * perspective;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }

      animId = requestAnimationFrame(frame);
    };

    ctx.fillStyle = "#07090f";
    ctx.fillRect(0, 0, width, height);
    animId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#07090f]">
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* SVG 1px HUD Leader Lines */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <polyline
          points="22,28 31,28 42,40"
          fill="none"
          stroke="rgba(34,211,238,0.45)"
          strokeWidth="0.18"
        />
        <circle cx="42" cy="40" r="0.55" fill="#22d3ee" />

        <polyline
          points="77,20 67,20 56,36"
          fill="none"
          stroke="rgba(34,211,238,0.45)"
          strokeWidth="0.18"
        />
        <circle cx="56" cy="36" r="0.55" fill="#22d3ee" />

        <polyline
          points="23,74 36,74 47,60"
          fill="none"
          stroke="rgba(34,211,238,0.45)"
          strokeWidth="0.18"
        />
        <circle cx="47" cy="60" r="0.55" fill="#22d3ee" />

        <polyline
          points="78,81 66,81 58,64"
          fill="none"
          stroke="rgba(34,211,238,0.45)"
          strokeWidth="0.18"
        />
        <circle cx="58" cy="64" r="0.55" fill="#22d3ee" />
      </svg>

      {/* Floating [ ] HUD Telemetry Labels */}
      <TechBracketBox
        variant="dark"
        className="absolute top-[22%] left-[6%] px-3 py-2"
      >
        <div className="font-mono-tech text-[9px] tracking-[0.16em] text-slate-400 uppercase">
          ROTATION MATRIX
        </div>
        <div className="font-mono-tech mt-0.5 text-xs font-semibold text-cyan-300">
          DETERMINISTIC
        </div>
      </TechBracketBox>

      <TechBracketBox
        variant="dark"
        className="absolute top-[14%] right-[7%] px-3 py-2"
      >
        <div className="font-mono-tech text-[9px] tracking-[0.16em] text-slate-400 uppercase">
          TARGET QUOTA
        </div>
        <div className="font-mono-tech mt-0.5 text-xs font-semibold text-white">
          9 MATCHES / PLAYER
        </div>
      </TechBracketBox>

      <TechBracketBox
        variant="dark"
        className="absolute bottom-[20%] left-[7%] px-3 py-2"
      >
        <div className="font-mono-tech text-[9px] tracking-[0.16em] text-slate-400 uppercase">
          LEDGER CURRENCY
        </div>
        <div className="font-mono-tech mt-0.5 text-xs font-semibold text-white">
          VND // LOCAL PG16
        </div>
      </TechBracketBox>

      <TechBracketBox
        variant="dark"
        className="absolute right-[7%] bottom-[13%] px-3 py-2"
      >
        <div className="font-mono-tech text-[9px] tracking-[0.16em] text-slate-400 uppercase">
          HOST SYNC STATE
        </div>
        <div className="font-mono-tech mt-0.5 text-xs font-semibold text-cyan-300">
          STABLE [ACTIVE]
        </div>
      </TechBracketBox>
    </div>
  );
}
