import { waves, sum } from "./data.js";
import { at, analogCurrent } from "./calibration.js";
import { waveAt } from "./flicker.js";
export const palette = ["#9371ff", "#38cb88", "#ffae56", "#5a97ff", "#20cfc2"];
export const receptors = ["S cone", "M cone", "L cone", "Rods", "Melanopsin"];
const line = (name, color, data, extra = {}) => ({
  name,
  color,
  data,
  ...extra,
});
const pairs = (ys, xs = waves) => ys.map((y, i) => [xs[i], y]);
export function spectrumSpec(g, ch, m) {
  const max = m.s ? Math.max(...m.s) : 1;
  return {
    series: m.s
      ? [
          line("Mixed SPD", "ink", pairs(m.s.map((v) => v / (max || 1))), {
            area: "spectrum",
            weight: 2.6,
          }),
          ...ch.flatMap((c, i) =>
            c.spd
              ? [
                  line(
                    g.channels[i].name,
                    g.channels[i].color,
                    pairs(c.spd.map((v) => (v * m.fluxes[i]) / (max || 1))),
                    { weight: 1.6 },
                  ),
                ]
              : [],
          ),
        ]
      : [],
    xDomain: [380, 780],
    yDomain: [0, 1],
    yTicks: [0, 0.25, 0.5, 0.75, 1],
    xTicks: [380, 430, 480, 530, 580, 630, 680, 730, 780],
    xLabel: "Wavelength (nm)",
    xUnit: "nm",
    empty: m.total
      ? "Spectrum needed for each active channel"
      : "All channels are off",
  };
}
export { chromaSpec } from "./gamut.js";
export function barSpec(name, values, colors, base = 1) {
  let min = Math.min(0, ...values),
    max = Math.max(100, ...values);
  return {
    series: values.length
      ? [
          line(
            name,
            colors[0],
            values.map((v, i) => [base + i, v]),
            { type: "bar", colors, legend: false },
          ),
        ]
      : [],
    xDomain: [base - 0.6, base + Math.max(1, values.length) - 0.4],
    yDomain: [min, max],
    xTicks: values.map((_, i) => base + i),
    height: 140,
    xLabel: name,
    empty: "Full visible SPD required",
  };
}
export function ellipseBins(c) {
  if (!c.ellipse) return [];
  const e = c.ellipse,
    a = (e.angle * Math.PI) / 180;
  return [0, 1, 2, 3].map((i) => {
    let t = (i * Math.PI) / 2,
      dx = e.a * Math.cos(t),
      dy = e.b * Math.sin(t);
    return {
      name: "Boundary " + (i + 1),
      xy: [
        e.x + dx * Math.cos(a) - dy * Math.sin(a),
        e.y + dx * Math.sin(a) + dy * Math.cos(a),
      ],
    };
  });
}
export function driverRows(g, s, drive) {
  return g.channels.map((c, i) => {
    const d = drive[i],
      temp = c.tempRange
        ? Math.max(c.tempRange[0], Math.min(c.tempRange[1], s.temperature))
        : s.temperature,
      dt = temp - (c.temp ?? g.temperature ?? 25),
      delta = dt * (c.vfTempCoefficient || 0),
      isPWM = s.modulation === "PWM",
      actualMa = isPWM ? d.ma : analogCurrent(c, d.ma, d.duty),
      dv = c.vfCurve ? at(c.vfCurve, actualMa) - at(c.vfCurve, c.testMa) : 0,
      vf = Math.max(0, c.vf + delta + dv),
      peak = d.ma * d.parallel,
      avg = isPWM ? peak * d.duty : actualMa * d.parallel,
      min = d.series * Math.max(0, (c.vfMin || c.vf) + delta + dv),
      max = d.series * Math.max(0, (c.vfMax || c.vf) + delta + dv);
    return {
      packageW: (vf * actualMa * (c.diesPerPackage || 1)) / 1000,
      name: c.name,
      wiring: d.series + "S × " + d.parallel + "P",
      volts: vf * d.series,
      min,
      max,
      peak,
      avg,
      w: (avg * vf * d.series) / 1000,
      spare: s.supply - s.headroom - max,
      ma: d.ma,
      duty: d.duty,
      color: c.color,
    };
  });
}
export function packageAvg(rows, drive, s) {
  return sum(
    rows.map((c, i) =>
      s.modulation === "PWM" ? c.packageW * drive[i].duty : c.packageW,
    ),
  );
}
export function spectralBandsSpec(bands) {
  if (!bands?.length)
    return {
      series: [],
      xDomain: [0.4, 8.6],
      yDomain: [0, 100],
      height: 140,
      xLabel: "Spectral band (% radiant power)",
      empty: "Full visible SPD required",
    };
  const max = Math.max(25, ...bands.map((b) => b.pct));
  return {
    series: [
      {
        name: "Radiant share (%)",
        color: bands[0].color,
        type: "bar",
        colors: bands.map((b) => b.color),
        legend: false,
        data: bands.map((b, i) => [i + 1, b.pct]),
      },
    ],
    xDomain: [0.4, bands.length + 0.6],
    yDomain: [0, Math.ceil(max / 5) * 5],
    xTicks: bands.map((_, i) => i + 1),
    xTickLabels: bands.map((b) => b.name),
    height: 140,
    xLabel: "Visible band (% radiant flux)",
  };
}
export function packagePeak(rows, drive, s) {
  if (s.modulation !== "PWM")
    return sum(rows.map((c) => c.packageW)) * (1 + s.ripple / 100);
  const starts = drive.filter((d) => d.duty > 0).map((d) => d.phase / 360);
  return (
    Math.max(
      0,
      ...starts.map((t) =>
        sum(
          rows.map((c, i) =>
            waveAt((t + 1e-8) / s.freq, { cap: c.packageW }, drive[i], {
              ...s,
              ripple: 0,
            }),
          ),
        ),
      ),
    ) *
    (1 + s.ripple / 100)
  );
}
