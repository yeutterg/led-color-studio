export function at(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1],
      [c, d] = points[i];
    if (x <= c) return b + ((d - b) * (x - a)) / (c - a);
  }
  return points.at(-1)[1];
}
export function opticalGain(c, ma) {
  return c.fluxCurve ? at(c.fluxCurve, ma / c.testMa) : ma / c.testMa;
}
export function analogCurrent(c, ma, level) {
  if (!c.fluxCurve || level === 0 || level === 1) return ma * level;
  const value = opticalGain(c, ma) * level;
  return (
    c.testMa *
    at(
      c.fluxCurve.map(([x, y]) => [y, x]),
      value,
    )
  );
}
