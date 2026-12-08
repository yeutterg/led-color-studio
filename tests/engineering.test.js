import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import init, { Illuminant } from "../public/runtime/colorimetry.js";
import {
  waves,
  readSpectrum,
  validateGroup,
  grid,
  initialSettings,
  demoGroup,
  instrumentScores,
} from "../lib/data.js";
import {
  referenceTables,
  responses,
  blackbody,
  cri,
  xyz,
  xyOf,
  cct,
  channelData,
  mix,
  whiteAt,
  whiteXYZ,
  toUV,
  radiometric,
  deltaUVPrime,
  ALPHA_D65_K,
} from "../lib/color.js";
import { solve, rankBins, closerFlux, solveBlackbody, maxFluxAt } from "../lib/solver.js";
import { driverRows, packagePeak, packageAvg } from "../lib/views.js";
import {
  readWave,
  simulatedCycle,
  waveStats,
  spectralPeaks,
  svm,
  threshold,
  pstMeter,
  ieee1789Status,
} from "../lib/flicker.js";
const ref = referenceTables(
  JSON.parse(
    readFileSync(new URL("../public/runtime/reference.json", import.meta.url)),
  ),
);
const close = (a, b, tol = 1e-8) =>
  assert.ok(Math.abs(a - b) <= tol, `Expected ${a} within ${tol} of ${b}`);

test("uneven spectral grids and instrument exports use wavelength coordinates", () => {
  const p = readSpectrum(
    "Model\tInstrument\nR16\t79.4\n390nm\t0\n400 nm\t10\n421nm\t0",
  );
  const a = grid(p);
  close(a[20], 10);
  close(a[15], 5);
  close(a[0], 0);
  assert.equal(instrumentScores("R16\t79.4").R16, 79.4);
});
test("Planckian reference and D65 receptor normalization", () => {
  const spd = blackbody(3000),
    measured = cct(xyOf(xyz(spd, ref)), ref);
  close(measured.t, 3000, 0.02);
  close(measured.duv, 0, 0.000001);
  const color = cri(spd, 3000, ref);
  assert.equal(color.scores.length, 15);
  for (const n of color.scores) close(n, 100, 1e-8);
  const daylight = ref.day[0].map(
    (v, i) => v - 0.2946 * ref.day[1][i] - 0.689 * ref.day[2][i],
  );
  const a = responses(daylight, ref, 200);
  for (const v of a.der) close(v, 1, 0.001);
  for (const v of a.edi) close(v, 200, 0.2);
  close(a.legacy, 1.218 * a.mp);
});
test("TM-30 worker engine returns near-reference scores and 16 hue bins", async () => {
  await init({
    module_or_path: readFileSync(
      new URL("../public/runtime/colorimetry_bg.wasm", import.meta.url),
    ),
  });
  const light = new Illuminant(new Float64Array(blackbody(3000))),
    c = light.cfi();
  try {
    close(c.colorFidelityIndex(), 100, 0.01);
    close(c.colorGamutIndex(), 100, 0.01);
    assert.equal(c.localColorFidelityIndices().length, 16);
  } finally {
    c.free();
    light.free();
  }
});
test("bounded flux solver reproduces the target and saturates infeasible output", () => {
  const wp = whiteAt(4100, ref),
    ch = [
      [0.05, -0.02],
      [-0.04, -0.025],
      [0.005, 0.055],
    ].map(([a, b]) => ({ cap: 80, point: [wp[0] + a, wp[1] + b] }));
  const sol = solve(ch, 90, 4100, ref);
  close(sol.error, 0);
  assert.ok(sol.duties.every((d) => d >= 0 && d <= 1));
  const m = mix(ch, sol.duties, ref);
  close(m.total, 90);
  m.xy.forEach((v, i) => close(v, wp[i]));
  const saturated = solve(ch, 300, 4100, ref);
  close(saturated.shortfall, 60);
  saturated.duties.forEach((d) => close(d, 1));
  assert.deepEqual(solve(ch, 0, 4100, ref).duties, [0, 0, 0]);
});
test("xy-only bin suppresses rendition; a bin with its own spectrum enables it", () => {
  const g = demoGroup(),
    s = initialSettings(g),
    c = g.channels[0];
  s.drive.forEach((d, i) => (d.duty = i ? 0 : 1));
  const nominal = channelData(g, s, ref);
  c.bins = [
    { name: "Offset", xy: [0.5, 0.4] },
    { name: "Measured", xy: nominal[0].point, spd: c.spd },
  ];
  for (const [bin, complete] of [
    [1, false],
    [2, true],
  ]) {
    s.drive[0].bin = bin;
    const cs = channelData(g, s, ref);
    assert.equal(
      mix(
        cs,
        s.drive.map((d) => d.duty),
        ref,
      ).complete,
      complete,
    );
  }
  const ranking = rankBins(nominal, g, 100, 4000, ref);
  assert.equal(ranking.count, 3);
  assert.ok(
    ranking.rows.every((v, i, a) => !i || a[i - 1].error <= v.error + 1e-10),
  );
  s.drive[0].boundary = { name: "Boundary", xy: [0.48, 0.41] };
  assert.deepEqual(channelData(g, s, ref)[0].point, [0.48, 0.41]);
  assert.throws(
    () =>
      validateGroup({
        ...g,
        channels: [
          {
            ...c,
            spd: [
              [900, 1],
              [1000, 2],
            ],
          },
        ],
      }),
    /visible/,
  );
});
test("parallel current, voltage headroom and per-package load follow topology", () => {
  const g = demoGroup(),
    s = initialSettings(g);
  s.drive.forEach((d) => {
    d.ma = 80;
    d.series = 3;
    d.parallel = 2;
    d.duty = 0.25;
  });
  const a = driverRows(g, s, s.drive);
  close(a[0].peak, 160);
  close(a[0].avg, 40);
  close(a[0].volts, 8.7);
  close(a[0].spare, s.supply - s.headroom - 9.3);
  close(packagePeak(a, s.drive, s), 3 * 2.9 * 0.08);
  s.modulation = "Analog";
  close(
    packagePeak(driverRows(g, s, s.drive), s.drive, s),
    3 * 2.9 * 0.08 * 0.25,
  );
});
test("offset PWM cancels modulation; a half-duty square wave gives index 0.5", () => {
  const ch = [{ cap: 40 }, { cap: 40 }],
    d = [
      { duty: 0.5, phase: 0 },
      { duty: 0.5, phase: 180 },
    ],
    s = { freq: 500, ripple: 0, modulation: "PWM" };
  const cycle = simulatedCycle(ch, d, s);
  const a = waveStats(cycle.map((row) => row[1]));
  close(a.index, 0.5);
  close(a.mod, 100);
  close(waveStats(cycle.map((row) => row[1] + row[2])).mod, 0);
  assert.throws(() => readWave("0,1\n1,2"), /8 samples/);
});
test("frequency weighting and flickermeter instantaneous scaling", () => {
  const fs = 4096,
    f = 256,
    n = 4096,
    signal = Array.from(
      { length: n },
      (_, i) => 1 + threshold(f) * Math.sin((2 * Math.PI * f * i) / fs),
    );
  close(svm(spectralPeaks(signal, fs, true)), 1, 1e-5);
  const result = pstMeter(
    (i) => 1 + 0.00315 * Math.sin((2 * Math.PI * 8.8 * i) / 4000),
    4000,
    720000,
  );
  close(result.peak, 1, 0.003);
  assert.ok(result.pst > 0.7 && result.pst < 0.72);
});

test("lower flux recovers a warm mix when the warm channel saturates", () => {
  const target = 2200;
  const channels = [
    { cap: 25, point: whiteAt(target, ref) },
    { cap: 100, point: whiteAt(5000, ref) },
  ];
  const bright = solve(channels, 80, target, ref);
  const flux = closerFlux(channels, 80, target, ref, bright.error);
  assert.ok(flux >= 25 && flux < 80);
  assert.ok(solve(channels, flux, target, ref).error <= 0.001);
  close(maxFluxAt(channels, target, ref, 1e-4), 25, 0.1);
  close(maxFluxAt(channels, 5000, ref, 1e-4), 100, 0.2);
});

test("periodic narrow-duty PWM preserves all harmonics and matches analytical SVM", () => {
  const ch = [{ cap: 100 }],
    d = [{ duty: 0.1, phase: 0 }],
    s = { freq: 200, ripple: 0, modulation: "PWM" };
  const cycle = simulatedCycle(ch, d, s, 1024);
  const vals = cycle.map((r) => r[1]);
  const peaks = spectralPeaks(vals, 1024 * 200, true);
  // First 9 harmonics (200..1800 Hz) must all be present
  const freqs = peaks.slice(0, 9).map((p) => p.f);
  assert.deepEqual(freqs, [200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800]);
  const analytical = [];
  for (let n = 1; n <= 10; n++) {
    const amp = Math.abs((2 * Math.sin(Math.PI * n * 0.1)) / (Math.PI * n * 0.1));
    if (amp > 1e-6) analytical.push({ f: n * 200, amp });
  }
  close(svm(peaks), svm(analytical), 0.01);
});

test("IEEE 1789 risk classification, radiometric bands, α-opic irradiance, and packageAvg", () => {
  assert.equal(ieee1789Status(100, 2), "NOEL");
  assert.equal(ieee1789Status(100, 5), "Low risk");
  assert.equal(ieee1789Status(100, 20), "High risk");
  assert.equal(ieee1789Status(3500, 100), "NOEL");
  assert.equal(ieee1789Status(1500, 100), "Low risk");

  const g = demoGroup(),
    s = initialSettings(g),
    ch = channelData(g, s, ref),
    m = mix(
      ch,
      s.drive.map((d) => d.duty),
      ref,
    );
  const rad = radiometric(m.s, m.total);
  assert.ok(rad.radiantW > 0);
  close(rad.ler, m.total / rad.radiantW, 1e-6);
  close(
    rad.bands.reduce((a, b) => a + b.pct, 0),
    100,
    1e-6,
  );
  assert.ok(rad.blueFraction >= 0 && rad.blueFraction <= 100);
  close(deltaUVPrime(m.xy, m.xy), 0, 1e-12);

  const daylight = ref.day[0].map(
    (v, i) => v - 0.2946 * ref.day[1][i] - 0.689 * ref.day[2][i],
  );
  const resp = responses(daylight, ref, 100);
  resp.irradiance.forEach((v, i) => close(v, 100 * ALPHA_D65_K[i], 0.2));

  const rows = driverRows(g, s, s.drive);
  close(
    packageAvg(rows, s.drive, s),
    rows.reduce((a, r, i) => a + r.packageW * s.drive[i].duty, 0),
    1e-9,
  );
});

test("automatic mixing preserves the blackbody match before brightness", () => {
  const target = 2200;
  const channels = [
    { cap: 25, point: whiteAt(target, ref) },
    { cap: 100, point: whiteAt(5000, ref) },
  ];
  const match = solveBlackbody(channels, 80, target, ref);
  assert.ok(match.colorLimited);
  assert.ok(match.error < 0.0000011);
  assert.ok(Math.abs(match.shortfall - 55) < 0.01);
  assert.equal(initialSettings(demoGroup()).mode, "Auto");
});
