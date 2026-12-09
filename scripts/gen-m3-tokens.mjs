// Regenerates the Material Design 3 colour roles used in src/styles.css.
//
// The package ships extensionless ESM imports, so it must be bundled before
// running with plain node:
//
//   npx esbuild scripts/gen-m3-tokens.mjs --bundle --platform=node --format=esm \
//     --outfile=.tmp-gen.mjs && node .tmp-gen.mjs
//
// Usage:
//   node .tmp-gen.mjs roles [seed] [scheme] [role,role,...]
//     seed   ARGB int, default 16738847 (#FF7A1F, the brand orange)
//     scheme content|vibrant|expressive|fidelity   (default content)
//   node .tmp-gen.mjs extra
//     derives the semantic success / warning / info accents in HCT
//
// Only the BRAND roles (primary / secondary / tertiary + their containers) are
// taken from the scheme now. The neutral ramp is deliberately NOT: a scheme
// seeded on orange tints every grey peach, which is what made the whole app
// feel orange. src/styles.css keeps those greys at HCT chroma 0 (Google's
// #FFFFFF / #F8F9FA / #F1F3F4 / #E8EAED / #DEE1E5), with primary at the seed
// hue tone 40 and primary-container at tone 92.
//
//   node .tmp-gen.mjs roles 16738847 content primary,primaryContainer,onPrimary,onPrimaryContainer
import { Hct } from '../node_modules/@material/material-color-utilities/hct/hct.js';
import { SchemeVibrant } from '../node_modules/@material/material-color-utilities/scheme/scheme_vibrant.js';
import { SchemeExpressive } from '../node_modules/@material/material-color-utilities/scheme/scheme_expressive.js';
import { SchemeContent } from '../node_modules/@material/material-color-utilities/scheme/scheme_content.js';
import { SchemeFidelity } from '../node_modules/@material/material-color-utilities/scheme/scheme_fidelity.js';
import { MaterialDynamicColors } from '../node_modules/@material/material-color-utilities/dynamiccolor/material_dynamic_colors.js';

const hex = (h) => '#' + h.toInt().toString(16).padStart(8, '0').slice(2).toUpperCase();
const mode = process.argv[2] || 'roles';

if (mode === 'extra') {
  // success / warning / info accents derived in HCT so they stay on-system
  const mk = (hue, chroma) => (tone) => hex(Hct.from(hue, chroma, tone));
  const out = {};
  for (const [name, hue, chroma] of [['success', 145, 48], ['warning', 75, 56], ['info', 250, 44]]) {
    const f = mk(hue, chroma);
    out[name] = { l40: f(40), l90: f(90), l95: f(95), d80: f(80), d30: f(30), d20: f(20), l10: f(10), l50: f(50) };
  }
  console.log(JSON.stringify(out, null, 1));
} else {
  const CTORS = {
    vibrant: SchemeVibrant,
    expressive: SchemeExpressive,
    content: SchemeContent,
    fidelity: SchemeFidelity,
  };
  const seed = Number(process.argv[3] || 16738847);
  const Ctor = CTORS[process.argv[4] || 'content'];
  const want = process.argv[5] ? process.argv[5].split(',') : null;
  // --chroma=N rebuilds the seed at a lower saturation; the brand orange sits
  // around chroma 80, which reads very loud across a whole UI.
  const chromaFlag = process.argv.find((a) => a.startsWith('--chroma='));
  const src = Hct.fromInt(seed);
  const seedHct = chromaFlag ? Hct.from(src.hue, Number(chromaFlag.split('=')[1]), src.tone) : src;
  const light = new Ctor(seedHct, false, 0.0);
  const dark = new Ctor(seedHct, true, 0.0);
  const out = {};
  for (const [n, r] of Object.entries(MaterialDynamicColors)) {
    if (!r || typeof r.getHct !== 'function') continue;
    if (want && !want.includes(n)) continue;
    try {
      out[n] = { light: hex(r.getHct(light)), dark: hex(r.getHct(dark)) };
    } catch (e) {
      out[n] = { err: String(e) };
    }
  }
  console.log(JSON.stringify(out));
}
