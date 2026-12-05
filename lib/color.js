import { grid, waves, sum, clamp } from "./data.js";
import { opticalGain } from "./calibration.js";
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
export function referenceTables(raw) {
  const cols = (a, n) => Array.from({ length: n }, (_, i) => grid(a, i + 1));
  const r = {
    cmf: cols(raw.cmf, 3),
    alpha: cols(raw.alpha, 5),
    legacy: grid(raw.legacy),
    tcs: [...cols(raw.tcs, 14), grid(raw.r15)],
    day: cols(raw.daylight, 3),
  };
  // Tabulate the actual Planckian locus, uniformly spaced in reciprocal temperature.
  r.locus = Array.from({ length: 620 }, (_, i) => {
    const m = 25 + i * 2,
      t = 1e6 / m;
    return { t, uv: toUV(xyOf(xyz(blackbody(t), r))) };
  });
  return r;
}
export const xyz = (s, r) => r.cmf.map((v) => dot(v, s));
export const xyOf = (a) => {
  const t = sum(a);
  return t > 0 ? [a[0] / t, a[1] / t] : null;
};
export const toUV = (p) =>
  p
    ? [
        (4 * p[0]) / (-2 * p[0] + 12 * p[1] + 3),
        (6 * p[1]) / (-2 * p[0] + 12 * p[1] + 3),
      ]
    : null;
export const fromUV = ([u, v]) => [
  (3 * u) / (2 * u - 8 * v + 4),
  (2 * v) / (2 * u - 8 * v + 4),
];
export const whiteXYZ = ([x, y]) => [x / y, 1, (1 - x - y) / y];
export const blackbody = (t) =>
  waves.map(
    (w) =>
      ((560 / w) ** 5 * Math.expm1(14387768.77 / (560 * t))) /
      Math.expm1(14387768.77 / (w * t)),
  );
export function whiteAt(t, r) {
  return xyOf(xyz(blackbody(t), r));
}
export function cct(p, r) {
  if (!p) return { t: null, duv: null };
  const u = toUV(p);
  let best = Infinity,
    solution = {};
  for (let i = 1; i < r.locus.length; i++) {
    const a = r.locus[i - 1],
      b = r.locus[i],
      dx = b.uv[0] - a.uv[0],
      dy = b.uv[1] - a.uv[1],
      den = dx * dx + dy * dy;
    const k = clamp(
        ((u[0] - a.uv[0]) * dx + (u[1] - a.uv[1]) * dy) / den,
        0,
        1,
      ),
      ux = u[0] - a.uv[0] - k * dx,
      uy = u[1] - a.uv[1] - k * dy,
      dist = Math.hypot(ux, uy);
    if (dist < best) {
      best = dist;
      solution = {
        t: 1 / ((1 - k) / a.t + k / b.t),
        duv: dist * Math.sign(dx * uy - dy * ux),
      };
    }
  }
  return solution;
}
export function channelData(group, settings, r) {
  return group.channels.map((c, i) => {
    const d = settings.drive[i],
      bin = d.boundary || c.bins?.[d.bin - 1];
    const samples = bin?.spd || c.spd,
      raw = samples ? grid(samples) : null;
    const baseXY = raw ? xyOf(xyz(raw, r)) : c.xy;
    const point = bin?.xy || baseXY,
      wattsPerLumen = raw ? 1 / (683 * dot(raw, r.cmf[1])) : 0;
    const factor = opticalGain(c, d.ma);
    const temperature = c.tempRange
      ? clamp(settings.temperature, ...c.tempRange)
      : settings.temperature;
    const dt = temperature - (c.temp ?? group.temperature ?? 25),
      tempScale = Math.max(0, 1 + dt * (c.fluxTempCoefficient || 0));
    const cap =
      (bin?.lumens ?? c.lumens) * d.series * d.parallel * factor * tempScale;
    return {
      point,
      cap,
      spd: raw?.map((v) => v * wattsPerLumen),
      validSpectrum:
        !!raw &&
        (!bin ||
          !!bin.spd ||
          Math.hypot(bin.xy[0] - baseXY[0], bin.xy[1] - baseXY[1]) < 1e-7) &&
        samples[0][0] <= 380.51 &&
        samples.at(-1)[0] >= 779.49,
      bin,
      flux: cap * d.duty,
    };
  });
}
export function mix(ch, duties, r) {
  const fluxes = ch.map((c, i) => c.cap * duties[i]),
    total = sum(fluxes);
  const X = [0, 0, 0],
    s = waves.map(() => 0);
  let hasSpectrum = total > 0,
    complete = total > 0;
  ch.forEach((c, i) => {
    const xyz = whiteXYZ(c.point);
    for (let j = 0; j < 3; j++) X[j] += xyz[j] * fluxes[i];
    if (fluxes[i] <= 1e-9) return;
    if (!c.spd) hasSpectrum = false;
    if (!c.validSpectrum) complete = false;
    if (c.spd) for (let j = 0; j < s.length; j++) s[j] += c.spd[j] * fluxes[i];
  });
  const xy = xyOf(X);
  return {
    xy,
    ...cct(xy, r),
    total,
    fluxes,
    s: hasSpectrum ? s : null,
    complete,
  };
}
export const ALPHA_D65_K = [0.8173, 1.4558, 1.6289, 1.4497, 1.3262];
export const SPECTRAL_BANDS = [
  { name: "Violet", range: [380, 430], color: "#8c5cf7" },
  { name: "Blue", range: [430, 490], color: "#3d8bfd" },
  { name: "Cyan", range: [490, 520], color: "#19c9d4" },
  { name: "Green", range: [520, 565], color: "#34c77b" },
  { name: "Yellow", range: [565, 590], color: "#e5c53c" },
  { name: "Orange", range: [590, 625], color: "#f58a3d" },
  { name: "Red", range: [625, 700], color: "#ef5252" },
  { name: "Deep red", range: [700, 780], color: "#a82e4c" },
];
export function deltaUVPrime(a, b) {
  if (!a || !b) return null;
  const [u1, v1] = toUV(a),
    [u2, v2] = toUV(b);
  return Math.hypot(u1 - u2, 1.5 * (v1 - v2));
}
export function radiometric(s, totalLumens) {
  if (!s) return null;
  const radiantW = sum(s);
  if (!(radiantW > 0)) return null;
  let peakIdx = 0;
  for (let i = 1; i < s.length; i++) if (s[i] > s[peakIdx]) peakIdx = i;
  let blueW = 0;
  for (let i = 20; i <= 110; i++) blueW += s[i]; // 400–490 nm
  const bands = SPECTRAL_BANDS.map((b) => {
    const start = Math.max(0, b.range[0] - 380),
      end = Math.min(s.length - 1, b.range[1] - 380);
    let w = 0;
    for (let i = start; i < end; i++) w += s[i];
    if (end === s.length - 1) w += s[end];
    return { ...b, w, pct: (100 * w) / radiantW };
  });
  return {
    radiantW,
    ler: totalLumens > 0 ? totalLumens / radiantW : 0,
    peakNm: waves[peakIdx],
    blueFraction: (100 * blueW) / radiantW,
    bands,
  };
}
export function responses(s, r, lux) {
  if (!s) return null;
  const phot = dot(s, r.cmf[1]);
  if (!phot) return null;
  const der = r.alpha.map(
    (a, i) => ((dot(s, a) / phot) * 1000) / 683 / ALPHA_D65_K[i],
  );
  const edi = der.map((v) => v * lux);
  const irradiance = edi.map((v, i) => v * ALPHA_D65_K[i]);
  const mp = dot(s, r.legacy) / phot;
  return {
    der,
    edi,
    irradiance,
    mp,
    legacy: 1.218 * mp,
    sp: (1700 * dot(s, r.alpha[3])) / (683 * phot),
  };
}
function illuminant(t, r) {
  if (t < 5000) return blackbody(t);
  let x =
      t <= 7000
        ? 0.244063 + 99.11 / t + 2.9678e6 / t ** 2 - 4.607e9 / t ** 3
        : 0.23704 + 247.48 / t + 1.9018e6 / t ** 2 - 2.0064e9 / t ** 3,
    y = -3 * x * x + 2.87 * x - 0.275,
    d = 0.0241 + 0.2562 * x - 0.7341 * y;
  let m1 = (-1.3515 - 1.7703 * x + 5.9114 * y) / d,
    m2 = (0.03 - 31.4424 * x + 30.0717 * y) / d;
  return r.day[0].map((v, i) => v + m1 * r.day[1][i] + m2 * r.day[2][i]);
}
export function cri(s, t, r) {
  if (!s || !t) return null;
  const ref = illuminant(t, r);
  const white = [s, ref].map((v) => toUV(xyOf(xyz(v, r))));
  const cd = ([u, v]) => [
    (4 - u - 10 * v) / v,
    (1.708 * v + 0.404 - 1.481 * u) / v,
  ];
  const [cs, ds] = cd(white[0]),
    [cr, dr] = cd(white[1]);
  const ys = [s, ref].map((v) => dot(v, r.cmf[1]));
  const scores = r.tcs.map((refl) => {
    const pts = [s, ref].map((il, i) => {
      const X = xyz(
          il.map((v, k) => v * refl[k]),
          r,
        ),
        Y = (100 * X[1]) / ys[i];
      let [u, v] = toUV(xyOf(X));
      if (i === 0) {
        const [c, d] = cd([u, v]),
          C = (cr * c) / cs,
          D = (dr * d) / ds,
          M = 16.518 + 1.481 * C - D;
        u = (10.872 + 0.404 * C - 4 * D) / M;
        v = 5.52 / M;
      }
      const W = 25 * Math.cbrt(Y) - 17;
      return [13 * W * (u - white[1][0]), 13 * W * (v - white[1][1]), W];
    });
    return 100 - 4.6 * Math.hypot(...pts[0].map((v, i) => v - pts[1][i]));
  });
  const dc = Math.hypot(white[0][0] - white[1][0], white[0][1] - white[1][1]);
  return { scores, ra: sum(scores.slice(0, 8)) / 8, dc };
}
