/**
 * Generates an 11-step palette (50…950) from one brand hex color and writes it
 * to CSS variables consumed by tailwind.config.js. Lighter shades mix toward
 * white, darker ones toward a deep slate, which keeps text contrast readable
 * for almost any color a campus picks.
 */
const DEFAULT_BRAND = "#4f46e5";

const MIX = {
  50: ["#ffffff", 0.94],
  100: ["#ffffff", 0.87],
  200: ["#ffffff", 0.74],
  300: ["#ffffff", 0.56],
  400: ["#ffffff", 0.3],
  500: ["#ffffff", 0.12],
  600: [null, 0],
  700: ["#0b1020", 0.16],
  800: ["#0b1020", 0.32],
  900: ["#0b1020", 0.48],
  950: ["#0b1020", 0.64],
};

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a, b, amount) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * amount));
}

export function paletteFromHex(hex) {
  const base = hexToRgb(hex) || hexToRgb(DEFAULT_BRAND);
  return Object.fromEntries(
    Object.entries(MIX).map(([shade, [target, amount]]) => [
      shade,
      target ? mix(base, hexToRgb(target), amount) : base,
    ])
  );
}

export function applyBrand(hex) {
  const palette = paletteFromHex(hex);
  const root = document.documentElement;
  for (const [shade, rgb] of Object.entries(palette)) {
    root.style.setProperty(`--brand-${shade}`, rgb.join(" "));
  }
  root.style.setProperty("--brand-hex", hex || DEFAULT_BRAND);
}

export { DEFAULT_BRAND };
