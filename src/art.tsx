import type { CSSProperties } from 'react';

// Deterministic generative cover art, ported 1:1 from the approved mockup.
function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function rng(seed: number): () => number {
  let h = seed >>> 0;
  return () => {
    h = (h * 1103515245 + 12345) >>> 0;
    return h / 4294967296;
  };
}

export function CoverArt({ name, hue, kind }: { name: string; hue: number; kind: string }) {
  const rnd = rng(hashStr(name));
  const base = `hsl(${hue} 72% 54%)`;
  const deep = `hsl(${hue} 66% 42%)`;
  const light = `hsl(${hue} 62% 74%)`;
  const faint = `hsl(${hue} 55% 86%)`;
  let body: React.ReactNode = null;

  if (kind === 'bars') {
    const hs = [58, 88, 40, 100, 66, 84, 46].map((x) => x * (0.8 + rnd() * 0.4));
    const cols = [faint, light, base, deep, base, light, faint];
    body = hs.map((h, i) => (
      <rect key={i} x={24 + i * 11} y={86 - h} width={7.5} height={h} rx={3.75} fill={cols[i]} />
    ));
  } else if (kind === 'petals') {
    body = Array.from({ length: 10 }, (_, i) => {
      const ang = i * 36 + rnd() * 10;
      const col = i % 3 === 0 ? deep : i % 3 === 1 ? base : light;
      return <ellipse key={i} cx={60} cy={34} rx={6.5} ry={21} fill={col} transform={`rotate(${ang} 60 60)`} />;
    });
  } else if (kind === 'dots') {
    const rings = [[15, 6, 4.5], [27, 10, 5.5], [39, 14, 6.5]] as const;
    body = rings.flatMap(([rad, count, size], ri) =>
      Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2 + ri * 0.5 + rnd() * 0.2;
        const col = (i + ri) % 3 === 0 ? deep : i % 3 === 1 ? base : light;
        return (
          <circle key={`${ri}-${i}`} cx={(60 + Math.cos(a) * rad).toFixed(1)} cy={(60 + Math.sin(a) * rad).toFixed(1)}
            r={(size * (0.75 + rnd() * 0.5)).toFixed(1)} fill={col} />
        );
      }),
    );
  } else if (kind === 'sunburst') {
    body = (
      <>
        {Array.from({ length: 14 }, (_, i) => {
          const a = (i / 14) * Math.PI * 2;
          const r2 = 32 + rnd() * 16;
          const col = i % 4 === 0 ? deep : i % 4 === 1 ? base : faint;
          return (
            <line key={i} x1={(60 + Math.cos(a) * 22).toFixed(1)} y1={(60 + Math.sin(a) * 22).toFixed(1)}
              x2={(60 + Math.cos(a) * r2).toFixed(1)} y2={(60 + Math.sin(a) * r2).toFixed(1)}
              stroke={col} strokeWidth={5} strokeLinecap="round" />
          );
        })}
        <circle cx={60} cy={60} r={9} fill={base} />
      </>
    );
  } else if (kind === 'rings') {
    body = (
      <>
        <circle cx={60} cy={60} r={17} fill="none" stroke={light} strokeWidth={2.5} />
        <circle cx={60} cy={60} r={29} fill="none" stroke={faint} strokeWidth={2.5} />
        <circle cx={60} cy={60} r={41} fill="none" stroke={faint} strokeWidth={2} strokeDasharray="3 7" />
        <circle cx={60} cy={60} r={8.5} fill={base} />
        <circle cx={(60 + 29 * Math.cos(-0.9)).toFixed(1)} cy={(60 + 29 * Math.sin(-0.9)).toFixed(1)} r={5} fill={deep} />
        <circle cx={(60 + 41 * Math.cos(2.4)).toFixed(1)} cy={(60 + 41 * Math.sin(2.4)).toFixed(1)} r={4} fill={base} />
      </>
    );
  } else {
    // zigzag
    const d1 = 'M 14 74 L 30 46 L 46 74 L 62 46 L 78 74 L 94 46';
    const d2 = 'M 14 88 L 30 60 L 46 88 L 62 60 L 78 88 L 94 60';
    body = (
      <>
        <path d={d1} fill="none" stroke={base} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
        <path d={d2} fill="none" stroke={faint} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={94} cy={46} r={6} fill={deep} />
      </>
    );
  }

  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" className="cv-art">
      {body}
    </svg>
  );
}

export function coverTint(hue: number): CSSProperties {
  return { background: `color-mix(in oklab, hsl(${hue} 68% 52%) 10%, var(--card))` };
}
