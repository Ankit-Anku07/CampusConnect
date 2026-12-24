/** @type {import('tailwindcss').Config} */

// Campus white-labelling: the "indigo" palette used across the UI (and the
// "brand" alias) resolves to CSS variables. src/theme.js rewrites those
// variables from each campus's brand color at runtime, so every screen is
// re-themed without touching component classes.
const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const themed = Object.fromEntries(shades.map((s) => [s, `rgb(var(--brand-${s}) / <alpha-value>)`]));

export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Plus Jakarta Sans", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        indigo: themed,
        brand: themed,
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgb(15 23 42 / 0.04)",
        soft: "0 10px 30px -12px rgb(15 23 42 / 0.12)",
        glow: "0 12px 32px -10px rgb(var(--brand-600) / 0.45)",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: 0, transform: "translateY(6px)" },
          to: { opacity: 1, transform: "translateY(0)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.35s cubic-bezier(0.16, 1, 0.3, 1) both",
      },
    },
  },
  plugins: [],
};
