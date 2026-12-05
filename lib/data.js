export const waves = Array.from({ length: 401 }, (_, i) => 380 + i);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const sum = (a) => a.reduce((s, v) => s + v, 0);
export function interpolate(rows, x, col = 1) {
  if (!rows?.length || x < rows[0][0] || x > rows.at(-1)[0]) return 0;
  let lo = 0,
    hi = rows.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (rows[m][0] <= x) lo = m;
    else hi = m;
  }
  const a = rows[lo],
    b = rows[hi];
  if (a[0] === b[0]) return a[col];
  return (
    (a[col] || 0) +
    (((b[col] || 0) - (a[col] || 0)) * (x - a[0])) / (b[0] - a[0])
  );
}
export function grid(rows, col = 1) {
  return waves.map((x) => interpolate(rows, x, col));
}
export function spectrumPairs(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 2 || r[0] === "" || r[1] === "")
      continue;
    let w = Number(String(r[0]).replace(/\s*nm$/i, "")),
      p = Number(r[1]);
    if (w >= 200 && w <= 1100 && p >= 0 && Number.isFinite(p)) map.set(w, p);
  }
  const arr = [...map].sort((a, b) => a[0] - b[0]);
  if (arr.length < 2 || !arr.some((r) => r[1] > 0))
    throw Error("Expected at least two wavelength and power samples.");
  return arr;
}
export function readSpectrum(text) {
  return spectrumPairs(
    text.split(/\r?\n/).map((l) =>
      l
        .trim()
        .replace(/(\d)\s+nm\b/i, "$1nm")
        .split(/[;,\s]+/),
    ),
  );
}
export function instrumentScores(text) {
  const scores = {};
  for (const l of text.split(/\r?\n/)) {
    const m = l
      .trim()
      .match(/^R(1[0-6]|[1-9])\s*[,;:\t ]+\s*(-?\d+(?:\.\d+)?)/i);
    if (m) scores["R" + m[1]] = Number(m[2]);
  }
  return scores;
}
export function validateGroup(g) {
  if (
    !g ||
    typeof g.name !== "string" ||
    !g.name.trim() ||
    !Array.isArray(g.channels) ||
    g.channels.length < 1 ||
    g.channels.length > 8
  )
    throw Error("A group needs a name and 1–8 channels.");
  if (
    g.binScenarios &&
    (!Array.isArray(g.binScenarios) ||
      g.binScenarios.some(
        (v) =>
          typeof v.name !== "string" ||
          v.bins?.length !== g.channels.length ||
          v.bins.some((b) => !validXY(b.xy)),
      ))
  )
    throw Error("Invalid package bin scenario");
  const channels = g.channels.map((c, i) => {
    const v = { ...c };
    if (typeof v.name !== "string") throw Error("Missing channel name");
    for (const k of ["lumens", "testMa", "maxMa", "vf", "series", "parallel"])
      if (typeof v[k] !== "number" || !Number.isFinite(v[k]) || v[k] <= 0)
        throw Error("Invalid " + k + " for " + v.name);
    if (
      !Number.isInteger(v.series) ||
      !Number.isInteger(v.parallel) ||
      v.series * v.parallel > 10000
    )
      throw Error("Invalid wiring");
    if (v.spd) {
      v.spd = spectrumPairs(v.spd);
      if (!grid(v.spd).some((x) => x > 0))
        throw Error("No visible spectral power between 380 and 780 nm.");
    }
    if (!v.spd && !validXY(v.xy))
      throw Error("A channel needs an SPD or xy coordinates");
    if (v.xy && !validXY(v.xy)) throw Error("Invalid channel chromaticity");
    if (v.bins && !Array.isArray(v.bins)) throw Error("Invalid bins");
    for (const b of v.bins || []) {
      if (!validXY(b.xy) || typeof b.name !== "string")
        throw Error("Invalid bin");
      if (b.spd) b.spd = spectrumPairs(b.spd);
    }
    for (const k of ["vfMin", "vfMax"])
      if (v[k] != null && !(v[k] > 0 && Number.isFinite(v[k])))
        throw Error("Invalid voltage");
    if (
      v.fluxCurve &&
      (!Array.isArray(v.fluxCurve) ||
        v.fluxCurve.length < 2 ||
        v.fluxCurve.some(
          (p, i) =>
            !Array.isArray(p) ||
            p.length !== 2 ||
            !p.every((n) => Number.isFinite(n) && n >= 0) ||
            (i &&
              (p[0] <= v.fluxCurve[i - 1][0] || p[1] <= v.fluxCurve[i - 1][1])),
        ))
    )
      throw Error("Invalid current / flux curve");
    if (
      v.vfCurve &&
      (!Array.isArray(v.vfCurve) ||
        v.vfCurve.length < 2 ||
        v.vfCurve.some(
          (p, i) =>
            !Array.isArray(p) ||
            p.length !== 2 ||
            !p.every((n) => Number.isFinite(n) && n >= 0) ||
            (i && p[0] <= v.vfCurve[i - 1][0]),
        ))
    )
      throw Error("Invalid current / voltage curve");
    return {
      ...v,
      color: /^#[0-9a-f]{6}$/i.test(v.color)
        ? v.color
        : [
            "#ff914d",
            "#e9b949",
            "#57a5ff",
            "#b893ff",
            "#43c9a0",
            "#e67ca0",
            "#adb2f8",
            "#a5d658",
          ][i],
    };
  });
  return { ...g, id: String(g.id || g.name), channels };
}
export const validXY = (p) =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every(Number.isFinite) &&
  p[0] > 0 &&
  p[1] > 0 &&
  p[0] + p[1] <= 1;
const gauss = (x, m, s) => Math.exp(-0.5 * ((x - m) / s) ** 2);
export function demoGroup() {
  return validateGroup({
    id: "synthetic-lab",
    name: "Reference bench",
    source: "Synthetic spectra · design study",
    channels: [
      ["Amber band", 590, 38, 95, "#ff914d"],
      ["Green band", 530, 34, 130, "#4edb94"],
      ["Blue band", 455, 20, 38, "#5794ff"],
    ].map(([name, peak, width, lumens, color]) => ({
      name,
      lumens,
      color,
      series: 2,
      parallel: 1,
      testMa: 85,
      maxMa: 140,
      vf: 2.9,
      vfMin: 2.7,
      vfMax: 3.1,
      spd: waves
        .filter((_, i) => i % 5 === 0)
        .map((w) => [w, gauss(w, peak, width)]),
      source: "Analytic Gaussian, 5 nm samples",
    })),
  });
}
export function initialSettings(g) {
  return {
    drive: g.channels.map((c) => ({
      duty: 0.6,
      ma: c.testMa,
      phase: 0,
      series: c.series,
      parallel: c.parallel,
      bin: 0,
    })),
    mode: "Manual",
    target: 4000,
    flux: Math.round(
      sum(g.channels.map((c) => c.lumens * c.series * c.parallel)) * 0.55,
    ),
    freq: 800,
    lux: 300,
    supply: g.supply || 24,
    headroom: 1.5,
    efficiency: 0.92,
    modulation: "PWM",
    ripple: 0,
    temperature: g.temperature || 25,
  };
}
