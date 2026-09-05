// Shared "HDR luminance" rendering: every interactive dot/blob across the
// prototypes dims to a neutral gray at rest and brightens toward white,
// gaining a Display P3 glow on HDR-capable screens as it activates.

export const IDLE_GRAY = 84;

export function clamp01(x: number) {
  return Math.min(1, Math.max(0, x));
}

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function grayFill(t: number, idleGray: number = IDLE_GRAY) {
  const gray = Math.round(lerp(idleGray, 255, t));
  return `rgb(${gray}, ${gray}, ${gray})`;
}

export type P3Channels = { r: number; g: number; b: number };

export function hdrBoxShadow(
  t: number,
  glowOpacity: number,
  glowInner: number,
  glowMid: number,
  glowOuter: number,
  p3: P3Channels,
) {
  const r = p3.r.toFixed(2);
  const g = p3.g.toFixed(2);
  const b = p3.b.toFixed(2);
  const o = glowOpacity * t;
  const midO = o * 0.5;
  const outerO = o * 0.15;
  const innerSpread = (glowInner * 0.25).toFixed(1);
  const midSpread = (glowMid * 0.33).toFixed(1);
  const outerSpread = (glowOuter * 0.33).toFixed(1);
  return [
    `0 0 ${glowInner}px ${innerSpread}px color(display-p3 ${r} ${g} ${b} / ${o.toFixed(3)})`,
    `0 0 ${glowMid}px ${midSpread}px color(display-p3 ${r} ${g} ${b} / ${midO.toFixed(3)})`,
    `0 0 ${glowOuter}px ${outerSpread}px color(display-p3 ${r} ${g} ${b} / ${outerO.toFixed(3)})`,
  ].join(", ");
}
