import { sum, clamp } from "./data.js";
import { toUV, fromUV, whiteXYZ, whiteAt } from "./color.js";
const cross = (a, b, p) =>
  (b.u - a.u) * (p.v - a.v) - (b.v - a.v) * (p.u - a.u);
function hull(points) {
  const sorted = points.sort((a, b) => a.u - b.u || a.v - b.v);
  const half = (ps) => {
    const h = [];
    for (const p of ps) {
      while (h.length >= 2 && cross(h.at(-2), h.at(-1), p) <= 1e-14) h.pop();
      h.push(p);
    }
    return h;
  };
  if (sorted.length < 2) return sorted;
  return [
    ...half(sorted).slice(0, -1),
    ...half(sorted.toReversed()).slice(0, -1),
  ];
}
export function reachable(ch, flux) {
  const wanted = clamp(flux, 0, sum(ch.map((c) => c.cap))),
    vertices = [];
  const n = ch.length;
  if (wanted === 0) return { poly: [], wanted };
  // Vertices of the channel-current box intersected with a constant-lumen plane.
  for (let free = 0; free < n; free++)
    for (let mask = 0; mask < 2 ** (n - 1); mask++) {
      let bit = 0;
      const w = ch.map((c, i) =>
        i === free ? 0 : ((mask >> bit++) & 1) * c.cap,
      );
      w[free] = wanted - sum(w);
      if (w[free] < -1e-7 || w[free] > ch[free].cap + 1e-7) continue;
      w[free] = clamp(w[free], 0, ch[free].cap);
      let X = 0,
        Z = 0;
      ch.forEach((c, i) => {
        const v = whiteXYZ(c.point);
        X += v[0] * w[i];
        Z += v[2] * w[i];
      });
      let d = X + 15 * wanted + 3 * Z;
      vertices.push({ u: (4 * X) / d, v: (6 * wanted) / d, d, w });
    }
  return { poly: hull(vertices), wanted };
}
export function solve(ch, flux, t, r, region = reachable(ch, flux)) {
  const target = toUV(whiteAt(t, r)),
    q = { u: target[0], v: target[1] },
    h = region.poly;
  if (!h.length)
    return {
      duties: ch.map(() => 0),
      error: null,
      xy: null,
      shortfall: Math.max(0, flux - region.wanted),
    };
  let picks = [h[0]],
    weights = [1],
    best = Infinity;
  for (let i = 1; i < h.length - 1; i++) {
    let a = h[0],
      b = h[i],
      c = h[i + 1],
      den = cross(a, b, c);
    if (Math.abs(den) < 1e-14) continue;
    let z = [cross(b, c, q) / den, cross(c, a, q) / den, cross(a, b, q) / den];
    if (z.every((w) => w >= -1e-10)) {
      picks = [a, b, c];
      weights = z;
      best = 0;
      break;
    }
  }
  if (best !== 0)
    for (let i = 0; i < h.length; i++) {
      const a = h[i],
        b = h[(i + 1) % h.length],
        du = b.u - a.u,
        dv = b.v - a.v,
        k = clamp(
          ((q.u - a.u) * du + (q.v - a.v) * dv) / (du * du + dv * dv || 1),
          0,
          1,
        ),
        e = Math.hypot(a.u + du * k - q.u, a.v + dv * k - q.v);
      if (e < best) {
        best = e;
        picks = [a, b];
        weights = [1 - k, k];
      }
    }
  const inv = sum(weights.map((w, i) => w / picks[i].d));
  const duties = ch.map((c, j) =>
    clamp(
      sum(weights.map((w, i) => (w * picks[i].w[j]) / picks[i].d)) /
        (inv * c.cap || 1),
      0,
      1,
    ),
  );
  return {
    duties,
    error: best,
    xy: fromUV([
      sum(picks.map((p, i) => weights[i] * p.u)),
      sum(picks.map((p, i) => weights[i] * p.v)),
    ]),
    shortfall: Math.max(0, flux - region.wanted),
  };
}
export function binOptions(ch, g) {
  return ch.map((c, i) => [
    { name: "Nominal", point: c.point, cap: c.cap },
    ...(g.channels[i].bins || []).map((b) => ({
      name: b.name,
      point: b.xy,
      cap: (c.cap * (b.lumens || g.channels[i].lumens)) / g.channels[i].lumens,
    })),
  ]);
}
export function rankBins(ch, g, flux, t, r, scenarios = false) {
  if (scenarios && g.binScenarios?.length) {
    const rows = g.binScenarios.map((scenario) => {
      const channels = ch.map((c, i) => ({
        ...c,
        point: scenario.bins[i].xy,
        cap:
          (c.cap * (scenario.bins[i].lumens || g.channels[i].lumens)) /
          g.channels[i].lumens,
      }));
      return {
        ...solve(channels, flux, t, r),
        scenario,
        names: [scenario.name],
      };
    });
    rows.sort((a, b) => a.shortfall - b.shortfall || a.error - b.error);
    return { count: rows.length, rows };
  }
  const opts = binOptions(ch, g),
    count = opts.reduce((s, a) => s * a.length, 1);
  if (count > 8192) return { count, rows: [] };
  const rows = [];
  function visit(indices) {
    if (indices.length === ch.length) {
      let selected = indices.map((n, i) => opts[i][n]);
      const result = solve(selected, flux, t, r);
      rows.push({ ...result, indices, names: selected.map((x) => x.name) });
      return;
    }
    for (let i = 0; i < opts[indices.length].length; i++)
      visit([...indices, i]);
  }
  visit([]);
  rows.sort((a, b) => a.shortfall - b.shortfall || a.error - b.error);
  return { count, rows };
}

/** Brightest lower flux within 0.001 uv of the best low-output match. */
export function closerFlux(ch, flux, target, refs, currentError) {
  const caps = ch.map((c) => c.cap).filter((cap) => cap > 0);
  if (!caps.length) return null;
  let low = Math.min(...caps);
  let high = Math.min(flux, sum(caps));
  if (low >= high) return null;
  const tolerance = solve(ch, low, target, refs).error + 0.001;
  if (currentError - tolerance < 0.001) return null;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (solve(ch, mid, target, refs).error <= tolerance) low = mid;
    else high = mid;
  }
  return Math.floor(low * 10) / 10 || low;
}

/** Maximum luminous flux achievable at target CCT within tolerance of the best gamut match. */
export function maxFluxAt(ch, target, refs, tol = 0.001) {
  const caps = ch.map((c) => c.cap).filter((cap) => cap > 0);
  if (!caps.length) return 0;
  const totalCap = sum(caps);
  let low = Math.min(...caps);
  const baseErr = solve(ch, low, target, refs).error;
  if (baseErr > 0.002) return 0;
  const limit = baseErr + tol;
  if (solve(ch, totalCap, target, refs).error <= limit) return totalCap;
  let high = totalCap;
  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2;
    if (solve(ch, mid, target, refs).error <= limit) low = mid;
    else high = mid;
  }
  return low;
}

/** Preserve the closest attainable chromaticity, then maximize flux up to the request. */
export function solveBlackbody(ch, flux, target, refs) {
  const requested = solve(ch, flux, target, refs);
  const capacities = ch.map((channel) => channel.cap).filter((cap) => cap > 0);
  if (!capacities.length || requested.error == null) return requested;
  let low = Math.min(flux, ...capacities);
  let high = flux - requested.shortfall;
  let best = solve(ch, low, target, refs);
  const tolerance = best.error + 0.000001;
  if (requested.error <= tolerance) return requested;
  // The feasible chromaticity region shrinks monotonically as flux increases.
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    const candidate = solve(ch, mid, target, refs);
    if (candidate.error <= tolerance) {
      low = mid;
      best = candidate;
    } else high = mid;
  }
  return { ...best, shortfall: flux - low, colorLimited: true };
}
