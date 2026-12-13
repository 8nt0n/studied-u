// Outline cog for the settings gear (8 teeth), as an SVG path in a 48x48 box. Shared copy (Home, Calendar, ...).
// Generated instead of hand-written so the teeth stay symmetric.

function point(cx: number, cy: number, r: number, angle: number): string {
  return `${(cx + r * Math.cos(angle)).toFixed(2)} ${(cy + r * Math.sin(angle)).toFixed(2)}`;
}

export function gearPath(cx = 24, cy = 23, outer = 14, root = 10.6, teeth = 8): string {
  const step = (Math.PI * 2) / teeth;
  const tipHalf = step * 0.17;
  const baseHalf = step * 0.25;
  const parts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = -Math.PI / 2 + i * step;
    parts.push(
      `${i === 0 ? "M" : "L"}${point(cx, cy, root, a - baseHalf)}`,
      `L${point(cx, cy, outer, a - tipHalf)}`,
      `L${point(cx, cy, outer, a + tipHalf)}`,
      `L${point(cx, cy, root, a + baseHalf)}`,
      `A${root} ${root} 0 0 1 ${point(cx, cy, root, a + step - baseHalf)}`,
    );
  }
  return `${parts.join(" ")} Z`;
}
