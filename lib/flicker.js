import FFT from "fft.js";
import { sum, clamp } from "./data.js";
const tau = 2 * Math.PI;
const frac = (x) => x - Math.floor(x);
export function waveAt(t, c, d, s) {
  const ripple = 1 + s.ripple * 0.01 * Math.sin(tau * s.freq * t);
  return (
    c.cap *
    ripple *
    (s.modulation === "PWM"
      ? frac(t * s.freq - d.phase / 360 + 1e-10) < d.duty
        ? 1
        : 0
      : d.duty)
  );
}
export function simulatedCycle(ch, drive, s, n = 1024) {
  return Array.from({ length: n }, (_, i) => {
    let t = i / (n * s.freq);
    return [t, ...ch.map((c, j) => waveAt(t, c, drive[j], s))];
  });
}
export function waveStats(values) {
  let low = Infinity,
    high = -Infinity;
  for (const v of values) {
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  const mean = sum(values) / values.length;
  return {
    low,
    high,
    mean,
    mod: high + low > 0 ? (100 * (high - low)) / (high + low) : null,
    index:
      mean > 0
        ? sum(values.map((v) => Math.max(v - mean, 0))) / (values.length * mean)
        : null,
  };
}
export const threshold = (f) =>
  1 / (1 + Math.exp(-0.00518 * (f - 306.6))) + 20 * Math.exp(-f / 10);
export function spectralPeaks(values, fs, periodic = false) {
  const n = values.length,
    N = 2 ** Math.ceil(Math.log2(n * (periodic ? 1 : 2)));
  if (N > 8388608) throw Error("Select a shorter analysis window");
  const fft = new FFT(N),
    input = new Float64Array(N),
    out = new Float64Array(N * 2);
  let dc = sum(values) / n,
    weight = 0;
  for (let i = 0; i < n; i++) {
    let w = periodic ? 1 : 0.5 - 0.5 * Math.cos((tau * i) / (n - 1));
    input[i] = w * (values[i] - dc);
    weight += w;
  }
  fft.realTransform(out, input);
  let mags = Array.from(
    { length: N / 2 },
    (_, k) => (2 * Math.hypot(out[k * 2], out[k * 2 + 1])) / (dc * weight || 1),
  );
  const peaks = [];
  if (periodic && N === n) {
    // Exact single-period DFT: every bin k is a discrete harmonic k*freq with no window sidelobes.
    for (let k = 1; k < N / 2; k++)
      if (mags[k] > 1e-6) peaks.push({ f: (k * fs) / N, amp: mags[k] });
    const nyq = Math.hypot(out[N], out[N + 1]) / (dc * weight || 1);
    if (nyq > 1e-6) peaks.push({ f: fs / 2, amp: nyq });
  } else {
    for (let k = 1; k < mags.length - 1; k++)
      if (mags[k] > 1e-6 && mags[k] >= mags[k - 1] && mags[k] > mags[k + 1])
        peaks.push({ f: (k * fs) / N, amp: mags[k] });
  }
  return peaks;
}
export function ieee1789Status(freq, mod) {
  if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(mod)) return null;
  if (mod <= 0.01) return "NOEL";
  const noelLimit = freq < 90 ? 0.01 * freq : freq < 3000 ? 0.0333 * freq : 100;
  if (mod <= noelLimit) return "NOEL";
  const lowRiskLimit =
    freq < 90 ? 0.025 * freq : freq < 1250 ? 0.08 * freq : 100;
  if (mod <= lowRiskLimit) return "Low risk";
  return "High risk";
}
export const svm = (peaks) =>
  Math.pow(
    sum(
      peaks
        .filter((p) => p.f > 0 && p.f <= 2000)
        .map((p) => (p.amp / threshold(p.f)) ** 3.7),
    ),
    1 / 3.7,
  );
export function readWave(text) {
  const pairs = text
    .trim()
    .split(/\r?\n/)
    .map((l) =>
      l
        .trim()
        .split(/[,;\s]+/)
        .map(Number),
    )
    .filter((r) => r.length >= 2 && r.slice(0, 2).every(Number.isFinite));
  if (pairs.length < 8 || pairs.some((r) => r[1] < 0))
    throw Error(
      "Use linear optical samples as seconds, nonnegative signal. At least 8 samples required.",
    );
  const dt = (pairs.at(-1)[0] - pairs[0][0]) / (pairs.length - 1);
  if (
    !(dt > 0) ||
    pairs.some(
      (p, i) => i && Math.abs(p[0] - pairs[i - 1][0] - dt) > dt * 0.025,
    )
  )
    throw Error("Waveform timestamps must be evenly spaced and increasing.");
  return { fs: 1 / dt, values: pairs.map((p) => p[1]) };
}
// Bilinear substitution s = 2fs (1-z^-1)/(1+z^-1).
function polyMul(a, b) {
  const r = Array(a.length + b.length - 1).fill(0);
  a.forEach((v, i) => b.forEach((u, j) => (r[i + j] += u * v)));
  return r;
}
function bilinear(coeff, fs) {
  const order = coeff.length - 1,
    result = Array(order + 1).fill(0);
  coeff.forEach((v, j) => {
    let p = [1];
    for (let k = 0; k < order; k++)
      p = polyMul(p, k < order - j ? [1, -1] : [1, 1]);
    p.forEach((a, i) => (result[i] += a * v * (2 * fs) ** (order - j)));
  });
  return result;
}
function filter(b, a) {
  const den = a[0];
  a = a.map((v) => v / den);
  b = b.map((v) => v / den);
  const z = new Float64Array(a.length - 1);
  return (x) => {
    const y = b[0] * x + z[0];
    for (let i = 0; i < z.length; i++)
      z[i] = (z[i + 1] || 0) + b[i + 1] * x - a[i + 1] * y;
    return y;
  };
}
export function pstMeter(getSample, fs, n) {
  if (fs < 2000 || n / fs < 180)
    throw Error("PstLM needs 180 s or more at ≥2 kHz.");
  let mean = 0;
  for (let i = 0; i < n; i++) mean += getSample(i) / n;
  if (mean <= 0) return null;
  const cut = (f) => 2 * fs * Math.tan((Math.PI * f) / fs);
  const stage = (b, a) => filter(bilinear(b, fs), bilinear(a, fs));
  const hp = stage([1, 0], [1, cut(0.05)]),
    wc = cut(35);
  const lows = [1, 3, 5].map((k) =>
    stage([0, 0, wc ** 2], [1, 2 * Math.sin((k * Math.PI) / 12) * wc, wc ** 2]),
  );
  const eye = stage(
      [0.041661, 44.758, 2715.6, 29839, 0],
      [1, 196.32, 11781, 534820, 3505380],
    ),
    sm = stage([0, cut(1 / (tau * 0.3))], [1, cut(1 / (tau * 0.3))]);
  const skip = Math.round(fs * 20),
    stats = new Float64Array(n - skip);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let x = hp(getSample(i) / mean - 1) * Math.min(1, i / (fs / 10));
    for (const filt of lows) x = filt(x);
    const y = eye(x),
      p = 1101603.155420234 * sm(y * y);
    if (i >= skip) {
      stats[i - skip] = p;
      peak = Math.max(peak, p);
    }
  }
  stats.sort();
  const pc = (a) =>
    sum(
      a.map(
        (k) =>
          stats[
            Math.min(
              stats.length - 1,
              Math.round((1 - k / 100) * (stats.length - 1)),
            )
          ],
      ),
    ) / a.length;
  return {
    pst: Math.sqrt(
      0.0314 * pc([0.1]) +
        0.0525 * pc([0.7, 1, 1.5]) +
        0.0657 * pc([2.2, 3, 4]) +
        0.28 * pc([6, 8, 10, 13, 17]) +
        0.08 * pc([30, 50, 80]),
    ),
    peak,
  };
}
export function periodicPst(cycle, freq) {
  const fs = 4000,
    values = cycle.map((r) => sum(r.slice(1))),
    n = values.length,
    integral = [0];
  for (const x of values) integral.push(integral.at(-1) + x);
  function area(x) {
    let whole = Math.floor(x / n),
      pos = x - whole * n,
      j = Math.min(n - 1, Math.floor(pos));
    return whole * integral[n] + integral[j] + (pos - j) * values[j];
  }
  const step = (n * freq) / fs;
  return pstMeter(
    (i) => (area((i + 1) * step) - area(i * step)) / step,
    fs,
    fs * 180,
  );
}
