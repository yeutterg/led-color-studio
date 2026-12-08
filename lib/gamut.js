import { sum } from "./data.js";
import { fromUV, toUV } from "./color.js";

function outline(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (p) => {
    const h = [];
    for (const v of p) {
      while (h.length >= 2) {
        let a = h.at(-2),
          b = h.at(-1);
        if ((b[0] - a[0]) * (v[1] - a[1]) > (b[1] - a[1]) * (v[0] - a[0]))
          break;
        h.pop();
      }
      h.push(v);
    }
    return h;
  };
  return sorted.length < 3
    ? sorted
    : [...half(sorted).slice(0, -1), ...half(sorted.toReversed()).slice(0, -1)];
}
function ellipse(e, scale, convert) {
  const a = (e.angle * Math.PI) / 180;
  return Array.from({ length: 65 }, (_, i) => {
    const t = (i * Math.PI) / 32,
      dx = e.a * scale * Math.cos(t),
      dy = e.b * scale * Math.sin(t);
    return convert([
      e.x + dx * Math.cos(a) - dy * Math.sin(a),
      e.y + dx * Math.sin(a) + dy * Math.cos(a),
    ]);
  });
}

export function chromaSpec(
  g,
  ch,
  m,
  r,
  space = "xy",
  compact = false,
  full = false,
  steps = 0,
  opts = {},
) {
  const convert =
    space === "xy"
      ? (p) => p
      : (p) => {
          const [u, v] = toUV(p);
          return [u, 1.5 * v];
        };
  const points = ch.map((c) => c.point),
    corners = outline(points),
    series = [];
  if (full) {
    const edge = [];
    for (let i = 0; i < 401; i += 2) {
      const xyz = r.cmf.map((c) => c[i]),
        norm = sum(xyz);
      if (norm > 0) edge.push(convert([xyz[0] / norm, xyz[1] / norm]));
    }
    series.push({
      name: "Spectral locus",
      color: "#8392ae",
      fill: "#8695af12",
      data: [...edge, edge[0]],
      hover: false,
      weight: 1.2,
    });
  }
  if (steps > 0)
    for (const [i, e] of (r.ellipses || []).entries())
      series.push({
        name: steps + "-step MacAdam reference (1942)",
        color: "#b48de5",
        legend: i === 0,
        hover: false,
        weight: 1,
        data: ellipse(e, steps, convert),
      });
  series.push(
    {
      name: "Mixing gamut",
      color: "#4db9a9",
      fill: "#24c59916",
      hover: false,
      data: [...corners, corners[0]].map(convert),
    },
    ...(opts.reachablePoly?.length >= 2
      ? [
          {
            name: "Reachable at target flux",
            color: "#e9a452",
            fill: "#e9a45214",
            dash: "4 3",
            weight: 1.6,
            hover: false,
            legend: !compact,
            data: [...opts.reachablePoly, opts.reachablePoly[0]].map((p) =>
              convert(fromUV([p.u, p.v])),
            ),
          },
        ]
      : []),
    {
      name: "Blackbody",
      color: "ink",
      data: r.locus
        .filter((_, i) => i % 3 === 0)
        .map((p) => convert(fromUV(p.uv))),
      dash: "4 4",
      weight: 1.3,
      hover: false,
    },
  );
  for (const [i, c] of g.channels.entries()) {
    if (c.ellipse)
      series.push({
        name: c.name + " tolerance",
        color: c.color,
        data: ellipse(c.ellipse, 1, convert),
        legend: false,
        weight: 1.3,
        hover: false,
      });
    if (c.ellipse3)
      series.push({
        name: "Published 3-step bin",
        color: c.color,
        data: ellipse(c.ellipse3, 1, convert),
        legend: i === g.channels.findIndex((channel) => channel.ellipse3),
        dash: "3 2",
        weight: 2,
        hover: false,
      });
    series.push({
      name: c.name,
      color: c.color,
      data: [convert(ch[i].point)],
      type: "dot",
      legend: !compact,
    });
  }
  if (opts.targetXY)
    series.push({
      name: "Target CCT",
      color: "#f59e0b",
      data: [convert(opts.targetXY)],
      type: "dot",
    });
  if (m.xy)
    series.push({
      name: "Mixed point",
      color: "ink",
      data: [convert(m.xy)],
      type: "dot",
    });
  const pp = [
      ...points,
      ...(m.xy ? [m.xy] : []),
      ...(opts.targetXY ? [opts.targetXY] : []),
    ].map(convert),
    extent = (j) => [
      Math.min(...pp.map((p) => p[j])) - 0.035,
      Math.max(...pp.map((p) => p[j])) + 0.035,
    ];
  return {
    series,
    xDomain: full ? [0, space === "xy" ? 0.8 : 0.65] : extent(0),
    yDomain: full ? [0, space === "xy" ? 0.9 : 0.65] : extent(1),
    equalScale: !compact,
    hoverMode: "nearest",
    xLabel: space === "xy" ? "CIE 1931 x · y" : "CIE 1976 u′ · v′",
    height: compact ? 140 : 350,
    yDecimals: 2,
    xDecimals: 2,
  };
}

// Translate the nearest historical reference ellipse to the requested white point.
export function macAdamSteps(point, target, ellipses) {
  if (!point || !target || !ellipses?.length) return null;
  const [x, y] = target;
  const distance = (e) => Math.hypot(e.x - x, e.y - y);
  const e = ellipses.reduce((nearest, candidate) =>
    distance(candidate) < distance(nearest) ? candidate : nearest,
  );
  const angle = (e.angle * Math.PI) / 180;
  const dx = point[0] - x;
  const dy = point[1] - y;
  return Math.hypot(
    (dx * Math.cos(angle) + dy * Math.sin(angle)) / e.a,
    (-dx * Math.sin(angle) + dy * Math.cos(angle)) / e.b,
  );
}
