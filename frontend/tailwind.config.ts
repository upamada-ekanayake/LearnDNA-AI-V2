import type { Config } from "tailwindcss";

/**
 * LearnDNA AI design tokens.
 * - `blue` is remapped to the brand indigo so every existing `blue-*` class follows the brand.
 * - `violet` is the second brand accent.
 * - `success`, `uncertain` and `gap` are semantic: they always pair with text or an icon, never colour alone.
 * Text pairs used in the app (all >= 4.5:1): indigo-700 on white 8.0, success-700 on success-50 6.4,
 * uncertain-800 on uncertain-50 7.4, gap-700 on gap-50 6.1.
 */
const indigo = {
  50: "#eef2ff",
  100: "#e0e7ff",
  200: "#c7d2fe",
  300: "#a5b4fc",
  400: "#818cf8",
  500: "#6366f1",
  600: "#4f46e5",
  700: "#4338ca",
  800: "#3730a3",
  900: "#312e81",
  950: "#1e1b4b",
};

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        blue: indigo,
        brand: indigo,
        violet: {
          50: "#f5f3ff",
          100: "#ede9fe",
          200: "#ddd6fe",
          300: "#c4b5fd",
          400: "#a78bfa",
          500: "#8b5cf6",
          600: "#7c3aed",
          700: "#6d28d9",
          800: "#5b21b6",
          900: "#4c1d95",
        },
        canvas: "#f6f7fb",
        ink: { DEFAULT: "#0f172a", soft: "#334155", muted: "#475569" },
        success: { 50: "#ecfdf5", 100: "#d1fae5", 300: "#6ee7b7", 700: "#047857", 800: "#065f46" },
        uncertain: { 50: "#fffbeb", 100: "#fef3c7", 300: "#fcd34d", 700: "#b45309", 800: "#92400e" },
        gap: { 50: "#fff1f2", 100: "#ffe4e6", 300: "#fda4af", 700: "#be123c", 800: "#9f1239" },
      },
      borderRadius: { xl: "0.875rem", "2xl": "1.125rem" },
      boxShadow: {
        card: "0 1px 2px rgb(15 23 42 / 0.05), 0 1px 3px rgb(15 23 42 / 0.06)",
        raised: "0 4px 12px rgb(30 27 75 / 0.08), 0 2px 4px rgb(30 27 75 / 0.05)",
        overlay: "0 20px 40px rgb(15 23 42 / 0.18)",
      },
      fontSize: {
        display: ["clamp(2rem, 5vw, 3.5rem)", { lineHeight: "1.05", letterSpacing: "-0.03em", fontWeight: "800" }],
        title: ["clamp(1.5rem, 3vw, 2rem)", { lineHeight: "1.2", letterSpacing: "-0.02em", fontWeight: "700" }],
      },
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "pop-in": { from: { opacity: "0", transform: "translateY(8px) scale(0.98)" }, to: { opacity: "1", transform: "none" } },
      },
      animation: {
        "fade-in": "fade-in 150ms ease-out both",
        "pop-in": "pop-in 180ms ease-out both",
      },
    },
  },
  plugins: [],
};

export default config;
