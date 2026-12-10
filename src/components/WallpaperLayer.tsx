import type { CSSProperties } from 'react';
import { useStudio } from '../store';

/**
 * The wallpaper layer under the whole app. The image gets the user's chosen
 * effect (SVG displacement for the glass looks, plain CSS blur for gaussian)
 * and every content pane picks up `--wall-card-blur` / `--wall-card-alpha`
 * through the `has-wall` class on #app, so text stays readable.
 */
export function WallpaperLayer() {
  const { wall, wallImg } = useStudio();
  const on = wall.enabled && !!wallImg;
  const s = wall.strength / 100;

  // Displacement params per effect; scale is in viewport px, so 0..~90 keeps
  // the distortion visible without shredding the image at max strength.
  const fx = (() => {
    switch (wall.effect) {
      case 'corrugate': return { type: 'turbulence' as const, freq: '0.004 0.09', oct: 2, seed: 7, scale: s * 32, css: '' };
      case 'ripple': return { type: 'turbulence' as const, freq: '0.006 0.013', oct: 2, seed: 3, scale: s * 90, css: '' };
      case 'lens': return { type: 'fractalNoise' as const, freq: '0.012', oct: 3, seed: 11, scale: s * 26, css: 'saturate(1.18) contrast(1.06)' };
      default: return null;
    }
  })();

  const cssFilter = wall.effect === 'gauss'
    ? `blur(${(2 + s * 18).toFixed(1)}px)`
    : fx ? `url(#wall-fx) ${fx.css}` : 'none';

  return (
    <>
      {fx && (
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
          <filter id="wall-fx" x="-8%" y="-8%" width="116%" height="116%">
            <feTurbulence type={fx.type} baseFrequency={fx.freq} numOctaves={fx.oct} seed={fx.seed} result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale={fx.scale}
              xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
      <div className="wallpaper" aria-hidden="true">
        {on && <img src={wallImg as string} style={{ filter: cssFilter } as CSSProperties} alt="" />}
      </div>
    </>
  );
}
