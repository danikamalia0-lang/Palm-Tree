import React, { useEffect, useRef } from 'react';
import type { MaterialItem } from '../types/nexa';
import { clamp, hexToRgb } from '../utils/nexaMath';
import { TEX_SIZE } from '../utils/proceduralTextures';

interface MaterialSphereProps {
  material: MaterialItem;
}

function sampleTex(
  map: MaterialItem['maps']['baseColor'],
  u: number,
  v: number,
): [number, number, number] | null {
  if (!map || !map.data) return null;
  const w = map.width || TEX_SIZE;
  const h = map.height || TEX_SIZE;
  const x = ((Math.floor(u * w) % w) + w) % w;
  const y = ((Math.floor(v * h) % h) + h) % h;
  const i = (y * w + x) * 4;
  return [map.data[i] / 255, map.data[i + 1] / 255, map.data[i + 2] / 255];
}

export const MaterialSphere: React.FC<MaterialSphereProps> = ({ material }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lightRef = useRef({ yaw: 0.65, pitch: 0.55 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const materialRef = useRef(material);
  materialRef.current = material;

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const m = materialRef.current;
    const SP = 172;
    const img = ctx.createImageData(SP, SP);
    const d = img.data;

    const { yaw, pitch } = lightRef.current;
    const lx0 = Math.cos(pitch) * Math.sin(yaw);
    const ly0 = Math.sin(pitch);
    const lz0 = Math.cos(pitch) * Math.cos(yaw);
    const ll = Math.hypot(lx0, ly0, lz0) || 1;
    const lx = lx0 / ll;
    const ly = ly0 / ll;
    const lz = lz0 / ll;

    const bc0 = hexToRgb(m.baseColor).map((v) => v / 255);
    const em0 = hexToRgb(m.emitColor || '#ffd28a').map((v) => v / 255);

    for (let py = 0; py < SP; py++) {
      const ny = 1 - (py / SP) * 2;
      for (let px = 0; px < SP; px++) {
        const nx = (px / SP) * 2 - 1;
        const idx = (py * SP + px) * 4;
        const r2 = nx * nx + ny * ny;
        if (r2 > 0.96) {
          d[idx + 3] = 0;
          continue;
        }
        const nz = Math.sqrt(Math.max(0, 0.96 - r2)) / Math.sqrt(0.96);

        if (m.type === 'Emissive') {
          const k = 0.55 + (m.luminance || 2000) / 3600;
          d[idx] = Math.round(clamp(em0[0] * k, 0, 1) * 255);
          d[idx + 1] = Math.round(clamp(em0[1] * k, 0, 1) * 255);
          d[idx + 2] = Math.round(clamp(em0[2] * k, 0, 1) * 255);
          d[idx + 3] = 255;
          continue;
        }

        const u = 0.5 + Math.atan2(nx, nz) / (Math.PI * 2);
        const v = 0.5 - Math.asin(clamp(ny, -1, 1)) / Math.PI;
        let snx = nx;
        let sny = ny;
        let snz = nz;

        if (m.maps.normal && m.heightMode === 'Normal') {
          const nm = sampleTex(m.maps.normal, u * m.uvW, v * m.uvH);
          if (nm) {
            const str = ((m.heightStrength || 50) / 100) * 0.7;
            snx += (nm[0] * 2 - 1) * str;
            sny += (nm[1] * 2 - 1) * (m.flipY ? -str : str);
          }
        } else if (m.type === 'Water') {
          const w =
            Math.sin(u * 28 * (m.waveScale || 1.2)) *
            Math.cos(v * 28 * (m.waveScale || 1.2)) *
            ((m.waveHeight || 40) / 220);
          snx += w;
          sny += w * 0.7;
        }

        const nl = Math.hypot(snx, sny, snz) || 1;
        snx /= nl;
        sny /= nl;
        snz /= nl;

        let cr = bc0[0];
        let cg = bc0[1];
        let cb = bc0[2];

        if (m.type === 'Glass') {
          const t = hexToRgb(m.glassTint || m.baseColor).map((c) => c / 255);
          cr = t[0];
          cg = t[1];
          cb = t[2];
          if (m.sandMode === 'Patterned' || m.sandMode === 'Uniform') {
            let pat = 1;
            if (m.sandMode === 'Patterned') {
              if (m.sandPattern === 'Horizontal Stripes') pat = Math.sin(v * Math.PI * 10) > 0 ? 1 : 0;
              else if (m.sandPattern === 'Vertical Stripes') pat = Math.sin(u * Math.PI * 10) > 0 ? 1 : 0;
              else if (m.sandPattern === 'Grid') pat = Math.abs((u * 8) % 1) < 0.2 || Math.abs((v * 8) % 1) < 0.2 ? 1 : 0;
              else if (m.sandPattern === 'Dots') pat = Math.hypot(((u * 8) % 1) - 0.5, ((v * 8) % 1) - 0.5) < 0.24 ? 1 : 0;
              else if (m.sandPattern === 'Border') pat = u < 0.28 || u > 0.72 || v < 0.24 || v > 0.76 ? 1 : 0;
              else if (m.sandPattern === 'Leaf') pat = Math.sin(u * 18 + Math.sin(v * 14)) > 0.25 ? 1 : 0;
              if (m.sandInvert) pat = 1 - pat;
            }
            const f = pat * ((m.sandIntensity || 65) / 100) * 0.65;
            cr = cr * (1 - f) + 0.94 * f;
            cg = cg * (1 - f) + 0.96 * f;
            cb = cb * (1 - f) + 0.98 * f;
          }
        } else if (m.maps.baseColor) {
          const s = sampleTex(m.maps.baseColor, u * m.uvW, v * m.uvH);
          if (s) {
            const f = (m.imageFade ?? 100) / 100;
            cr = cr * (1 - f) + s[0] * f;
            cg = cg * (1 - f) + s[1] * f;
            cb = cb * (1 - f) + s[2] * f;
          }
        }

        if (m.maps.ao) {
          const aoSample = sampleTex(m.maps.ao, u * m.uvW, v * m.uvH);
          if (aoSample) {
            const a = 1 - (1 - aoSample[0]) * ((m.aoStrength || 100) / 100);
            cr *= a;
            cg *= a;
            cb *= a;
          }
        }

        const rgh = m.maps.roughness ? sampleTex(m.maps.roughness, u, v)?.[0] ?? m.roughness : m.roughness;
        const met = m.maps.metalness ? sampleTex(m.maps.metalness, u, v)?.[0] ?? m.metalness : m.metalness;
        const ndl = Math.max(0, snx * lx + sny * ly + snz * lz);
        const hx = lx;
        const hy = ly;
        const hz = lz + 1;
        const hl = Math.hypot(hx, hy, hz) || 1;
        const spec =
          Math.pow(Math.max(0, (snx * hx + sny * hy + snz * hz) / hl), Math.max(4, Math.pow(1 - rgh, 2) * 110 + 4)) *
          (0.28 + (1 - rgh) * 0.75);
        const diffK = 1 - met * 0.8;

        let rr = cr * diffK * (0.3 + ndl * 0.82) + (0.04 * (1 - met) + cr * met) * spec * 1.25;
        let gg = cg * diffK * (0.3 + ndl * 0.82) + (0.04 * (1 - met) + cg * met) * spec * 1.25;
        let bb = cb * diffK * (0.3 + ndl * 0.82) + (0.04 * (1 - met) + cb * met) * spec * 1.25;

        if (m.emissiveEnabled && (m.luminance ?? 0) > 0) {
          const eStr = Math.min(0.65, (m.luminance ?? 0) / 4000);
          rr += em0[0] * eStr;
          gg += em0[1] * eStr;
          bb += em0[2] * eStr;
        }

        d[idx] = Math.round(clamp(rr, 0, 1) * 255);
        d[idx + 1] = Math.round(clamp(gg, 0, 1) * 255);
        d[idx + 2] = Math.round(clamp(bb, 0, 1) * 255);
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  useEffect(() => {
    draw();
  }, [material]);

  return (
    <div
      title="Drag to rotate light direction"
      onPointerDown={(e) => {
        dragRef.current = { active: true, x: e.clientX, y: e.clientY };
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        lightRef.current.yaw += (e.clientX - dragRef.current.x) * 0.025;
        lightRef.current.pitch = clamp(
          lightRef.current.pitch - (e.clientY - dragRef.current.y) * 0.018,
          -0.5,
          1.2,
        );
        dragRef.current.x = e.clientX;
        dragRef.current.y = e.clientY;
        draw();
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      className="w-[78px] h-[78px] rounded-full shrink-0 cursor-grab active:cursor-grabbing touch-none"
    >
      <canvas
        ref={canvasRef}
        width={172}
        height={172}
        className="w-[78px] h-[78px] rounded-full block shadow-[0_5px_16px_rgba(24,24,27,0.16)]"
      />
    </div>
  );
};
