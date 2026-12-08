"use client";
import { useMemo, useState, useEffect, useRef } from "react";
import { macAdamSteps } from "../lib/gamut";
import Plot, { download } from "./Plot";
import { NumberBox, Select } from "./Controls";
import { waves, sum } from "../lib/data";
import {
  spectrumSpec,
  chromaSpec,
  barSpec,
  spectralBandsSpec,
  driverRows,
  packagePeak,
  packageAvg,
  ellipseBins,
  palette,
  receptors,
} from "../lib/views";
import {
  responses,
  cri,
  cct,
  radiometric,
  whiteAt,
  toUV,
  deltaUVPrime,
} from "../lib/color";
import { solve, reachable, rankBins, maxFluxAt } from "../lib/solver";
import {
  simulatedCycle,
  waveStats,
  spectralPeaks,
  svm,
  threshold,
  ieee1789Status,
} from "../lib/flicker";
const fmt = (n, d = 1) =>
  Number.isFinite(n)
    ? n.toLocaleString("en-US", {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      })
    : "—";
const scoreColors = [
  "#dc8698",
  "#dfb264",
  "#aeba60",
  "#68c795",
  "#4db49e",
  "#5bb7d8",
  "#8a8bd7",
  "#ca8dd5",
  "#f05c5b",
  "#f7c549",
  "#66b774",
  "#6695d9",
  "#e4af94",
  "#91ae65",
  "#d7a583",
];
export function Metrics({ items }) {
  return (
    <div className="metrics panel">
      {items.map(([label, text, unit]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>
            {text}
            <em>{unit}</em>
          </strong>
        </div>
      ))}
    </div>
  );
}
function Table({ title, sub, head, rows }) {
  return (
    <section className="panel table-wrap">
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function useRendition(s) {
  const [res, setRes] = useState(null);
  const worker = useRef(null),
    seq = useRef(0);
  useEffect(() => {
    worker.current = new Worker("/rendition-worker.js", { type: "module" });
    worker.current.onmessage = (e) => {
      if (e.data.id === seq.current) setRes(e.data);
    };
    return () => worker.current.terminate();
  }, []);
  useEffect(() => {
    seq.current++;
    setRes(null);
    if (s) worker.current.postMessage({ spd: s, id: seq.current });
  }, [s]);
  return res;
}
export default function Analysis({
  tab,
  g,
  s,
  drive,
  ch,
  base,
  m,
  r,
  dark,
  overlay,
  model,
  applyBins,
  comparison,
  capture,
  setCapture,
  packageLimit,
  electric,
  sol,
}) {
  const [space, setSpace] = useState("xy"),
    [domain, setDomain] = useState("Full gamut"),
    [steps, setSteps] = useState(3),
    [extra, setExtra] = useState("CRI samples");
  const available = m.complete && Math.abs(m.duv) < 0.05,
    spd = available ? m.s : null;
  const tm = useRendition(spd),
    cr = useMemo(() => cri(spd, m.t, r), [spd, m.t, r]);
  const visual = useMemo(
    () => responses(m.complete ? m.s : null, r, s.lux),
    [m, r, s.lux],
  );
  const rad = useMemo(
    () => radiometric(m.complete ? m.s : null, m.total),
    [m.complete, m.s, m.total],
  );
  const ledW = useMemo(
    () => sum((electric || driverRows(g, s, drive)).map((c) => c.w)),
    [electric, g, s, drive],
  );
  const targetXY = useMemo(
    () => (s.mode === "Auto" ? whiteAt(s.target, r) : null),
    [s.mode, s.target, r],
  );
  const reachPoly = useMemo(
    () => (s.flux > 0 ? reachable(ch, s.flux).poly : []),
    [ch, s.flux],
  );
  const measure = [
    ["Luminous flux", fmt(m.total, 0), "lm"],
    ["CCT", fmt(m.t, 0), "K"],
    ["Duv", fmt(m.duv, 4)],
    ["MacAdam steps (est.)", fmt(macAdamSteps(m.xy, targetXY, r.ellipses), 2)],
    ["CRI Ra / R9", fmt(cr?.ra) + " / " + fmt(cr?.scores?.[8], 0)],
    ["TM-30 Rf / Rg", fmt(tm?.rf, 0) + " / " + fmt(tm?.rg, 0)],
  ];
  const radiometry = [
    ["Radiant flux", fmt(rad?.radiantW, 2), "W"],
    ["Optical LER", fmt(rad?.ler, 0), "lm/W"],
    [
      "System efficacy",
      ledW > 0 ? fmt(m.total / (ledW / s.efficiency), 0) : "—",
      "lm/W",
    ],
    ["Peak λ", fmt(rad?.peakNm, 0), "nm"],
    ["Blue (400–490)", fmt(rad?.blueFraction, 1), "%"],
  ];
  const reportNote = !m.complete
    ? "Rendition needs a calibrated SPD covering 380–780 nm for every active bin."
    : !available
      ? "Rendition unavailable at this chromaticity."
      : tm?.error
        ? "TM-30 unavailable for this spectrum."
        : null;
  const criNote =
    cr?.dc > 0.0054
      ? "CRI is outside its reference chromaticity tolerance (Δuv > 0.0054). Treat the values as exploratory."
      : null;
  const compact = chromaSpec(g, ch, m, r, space, true, false, 0, { targetXY });
  if (tab === "Target CCT")
    return (
      <Targets {...{ g, s, ch, base, r, dark, model, applyBins, m, measure }} />
    );
  if (tab === "Driver")
    return (
      <Driver {...{ g, s, drive, ch, m, r, dark, packageLimit, electric }} />
    );
  if (tab === "Flicker")
    return <Flicker {...{ g, s, drive, ch, dark, capture, setCapture }} />;
  if (tab === "Visual response") {
    let peaks = m.s ? Math.max(...m.s) : 0;
    let series = receptors.flatMap((n, i) =>
      overlay[i]
        ? [
            {
              name: n,
              color: palette[i],
              data: waves.map((w, j) => [w, r.alpha[i][j]]),
            },
          ]
        : [],
    );
    if (peaks)
      series.push({
        name: "Mixed SPD",
        color: "ink",
        dash: "4 4",
        data: waves.map((w, j) => [w, m.s[j] / peaks]),
      });
    return (
      <>
        <Plot
          title="Photoreceptor sensitivity"
          subtitle="Peak-normalized sensitivity and fixture spectrum"
          dark={dark}
          spec={{
            series,
            xDomain: [380, 780],
            yDomain: [0, 1],
            xUnit: "nm",
            xLabel: "Wavelength (nm)",
          }}
        />
        <Metrics
          items={[
            ["Melanopic DER", fmt(visual?.der[4], 3)],
            ["Melanopic EDI", fmt(visual?.edi[4]), "lx"],
            ["M/P ratio", fmt(visual?.mp, 3)],
            ["Melanopic ratio", fmt(visual?.legacy, 3)],
            ["Scotopic / photopic", fmt(visual?.sp, 3)],
          ]}
        />
        {!m.complete && (
          <p className="notice">
            Photoreceptor metrics need a calibrated SPD covering 380–780 nm for
            every active bin.
          </p>
        )}
        <Plot
          small
          title="α-opic equivalent daylight illuminance"
          subtitle={
            "Equivalent D65 illuminance at " +
            fmt(s.lux, 0) +
            " lx photopic input"
          }
          dark={dark}
          spec={{
            series: visual
              ? [
                  {
                    name: "α-opic EDI",
                    color: palette[0],
                    type: "bar",
                    colors: palette,
                    legend: false,
                    data: visual.edi.map((v, i) => [i + 1, v]),
                  },
                  {
                    name: "Photopic input",
                    color: "ink",
                    dash: "4 4",
                    data: [
                      [0.5, s.lux],
                      [5.5, s.lux],
                    ],
                  },
                ]
              : [],
            xDomain: [0.4, 5.6],
            yDomain: [
              0,
              Math.max(s.lux, ...(visual?.edi || [0])) * 1.15 || 100,
            ],
            xTicks: [1, 2, 3, 4, 5],
            xTickLabels: receptors,
            height: 150,
            xLabel: "Photoreceptor · EDI (lx)",
            empty: "Full visible SPD required",
          }}
        />
        <Table
          title="α-opic response"
          sub={
            "CIE S 026 · D65 reference · " +
            s.lux +
            " lx entered at the eye. Legacy melanopic ratio = 1.218 × M/P."
          }
          head={[
            "Receptor",
            "Daylight efficacy ratio",
            "Equivalent daylight illuminance",
            "α-opic irradiance",
          ]}
          rows={receptors.map((n, i) => [
            n,
            fmt(visual?.der[i], 3),
            fmt(visual?.edi[i]) + " lx",
            fmt(visual?.irradiance[i], 1) + " mW/m²",
          ])}
        />
      </>
    );
  }
  if (tab === "Color & bins")
    return (
      <>
        <Plot
          title="White-point gamut"
          subtitle="Emitter gamut, Planckian locus and published bin tolerances"
          dark={dark}
          spec={chromaSpec(
            g,
            ch,
            m,
            r,
            space,
            false,
            domain === "Full gamut",
            steps,
            { targetXY, reachablePoly: reachPoly },
          )}
          action={
            <>
              <select
                aria-label="Gamut extent"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              >
                <option>Fixture detail</option>
                <option>Full gamut</option>
              </select>
              <select
                aria-label="MacAdam ellipses"
                value={steps}
                onChange={(e) => setSteps(Number(e.target.value))}
              >
                {[0, 1, 3, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n ? n + "-step reference" : "MacAdam off"}
                  </option>
                ))}
              </select>
              <select
                aria-label="Chromaticity space"
                value={space}
                onChange={(e) => setSpace(e.target.value)}
              >
                <option>xy</option>
                <option>u′v′</option>
              </select>
            </>
          }
        />
        <Metrics items={measure} />
        <Metrics items={radiometry} />
        <Table
          title="Emitter bins"
          sub="Bin coordinates use the selected profile. Rendering scores require bin-specific spectra."
          head={[
            "Channel",
            "Selection",
            "CIE x",
            "CIE y",
            "CIE u′ / v′",
            "Ellipse a / b",
            "Angle",
          ]}
          rows={g.channels.map((c, i) => {
            const uv = toUV(ch[i].point);
            return [
              c.name,
              ch[i].bin?.name || "SPD / nominal",
              fmt(ch[i].point[0], 4),
              fmt(ch[i].point[1], 4),
              uv ? fmt(uv[0], 4) + " / " + fmt(1.5 * uv[1], 4) : "—",
              c.ellipse
                ? fmt(c.ellipse.a, 4) + " / " + fmt(c.ellipse.b, 4)
                : "—",
              c.ellipse ? c.ellipse.angle + "°" : "—",
            ];
          })}
        />
      </>
    );
  let spec = spectrumSpec(g, ch, m);
  if (comparison?.s) {
    let peak = Math.max(...comparison.s);
    spec.series.push({
      name: comparison.name,
      color: "#a887f0",
      dash: "6 3",
      data: waves.map((w, i) => [w, comparison.s[i] / (peak || 1)]),
    });
  }
  let bar =
    extra === "CRI samples"
      ? barSpec("CRI test sample", cr?.scores || [], scoreColors)
      : extra === "Spectral bands"
        ? spectralBandsSpec(rad?.bands)
        : extra === "Meter report"
          ? barSpec("Instrument R index", [], scoreColors)
          : barSpec("TM-30 hue bin", tm?.hue || [], scoreColors);
  const reported = g.channels.filter(
    (c) => Object.keys(c.reportedScores || {}).length,
  );
  if (extra === "Meter report") {
    const ids = Array.from({ length: 16 }, (_, i) => i + 1);
    bar = {
      series: reported.map((c) => ({
        name: c.name,
        color: c.color,
        type: "dot",
        data: ids
          .filter((i) => Number.isFinite(c.reportedScores["R" + i]))
          .map((i) => [i, c.reportedScores["R" + i]]),
      })),
      xDomain: [0.5, 16.5],
      xTicks: ids,
      height: 140,
      xLabel: "Reported per-channel sample index",
    };
  }
  return (
    <>
      <Plot
        title="Spectral power distribution"
        subtitle="Relative radiant power · peak-normalized mix"
        spec={spec}
        dark={dark}
        action={
          m.s && (
            <button
              title="Export the modeled spectral radiant flux per nanometer"
              onClick={() =>
                download(
                  "mixed-spectrum.csv",
                  [
                    "Wavelength (nm),Modeled radiant flux (W/nm)",
                    ...waves.map((w, i) => w + "," + m.s[i]),
                  ].join("\n"),
                  "text/csv",
                )
              }
            >
              SPD CSV
            </button>
          )
        }
      />
      <Metrics items={measure} />
      <Metrics items={radiometry} />
      {g.recipes?.[s.recipe] && (
        <Table
          title="Datasheet reference"
          sub={
            g.recipes[s.recipe].name +
            " · " +
            (g.recipes[s.recipe].referenceNote ||
              "Published values at the listed operating point.")
          }
          head={["Source", "Flux (lm)", "CIE x / y", "Ra", "Rf", "Rg"]}
          rows={[
            [
              "Published",
              fmt(g.recipes[s.recipe].flux),
              g.recipes[s.recipe].xy?.join(" / "),
              fmt(g.recipes[s.recipe].ra),
              fmt(g.recipes[s.recipe].rf),
              fmt(g.recipes[s.recipe].rg),
            ],
            [
              "Active mix",
              fmt(m.total),
              m.xy?.map((x) => fmt(x, 4)).join(" / "),
              fmt(cr?.ra),
              fmt(tm?.rf),
              fmt(tm?.rg),
            ],
          ]}
        />
      )}{" "}
      {(reportNote || criNote) && (
        <p className="notice">{reportNote || criNote}</p>
      )}
      <div className="twocol">
        <Plot
          small
          title="Chromaticity"
          subtitle={
            space === "xy"
              ? "CIE 1931 xy · white-point detail"
              : "CIE 1976 u′v′ · white-point detail"
          }
          dark={dark}
          spec={compact}
        />
        <Plot
          small
          title={
            extra === "Spectral bands" ? "Spectral energy" : "Color rendering"
          }
          subtitle={
            extra === "CRI samples"
              ? "CIE R1–R14 + JIS R15"
              : extra === "Spectral bands"
                ? "Share of radiant power across visible bands"
                : extra === "Meter report"
                  ? "Imported instrument values · individual channels"
                  : "Local fidelity by hue angle"
          }
          dark={dark}
          spec={bar}
          action={
            <select
              value={extra}
              aria-label="Rendering chart"
              onChange={(e) => setExtra(e.target.value)}
            >
              <option>CRI samples</option>
              <option>TM-30</option>
              <option>Spectral bands</option>
              {reported.length > 0 && <option>Meter report</option>}
            </select>
          }
        />
      </div>
      {extra === "TM-30" && tm?.hue && (
        <>
          <div className="twocol">
            <Plot
              small
              title="Color vector graphic"
              subtitle="TM-30 relative hue and chroma shifts, 16 hue bins"
              dark={dark}
              spec={{
                series: [false, true].map((test) => ({
                  name: test ? "Test spectrum" : "Reference",
                  color: test ? "#4089ff" : "ink",
                  dash: test ? "" : "4 4",
                  data: Array.from({ length: 17 }, (_, j) => {
                    const i = j % 16,
                      t = ((i + 0.5) * 2 * Math.PI) / 16,
                      cos = Math.cos(t),
                      sin = Math.sin(t);
                    if (!test) return [cos, sin];
                    const rr = 1 + tm.chroma[i],
                      hs = tm.shift[i];
                    return [rr * cos - hs * sin, rr * sin + hs * cos];
                  }),
                })),
                xDomain: [-1.45, 1.45],
                yDomain: [-1.45, 1.45],
                equalScale: true,
                hoverMode: "nearest",
                height: 240,
                xLabel: "CAM02-UCS normalized a′ · b′",
              }}
            />
            <Plot
              small
              title="Local chroma shift"
              subtitle="TM-30 Rcs,hj · percent saturation shift per hue bin"
              dark={dark}
              spec={{
                series: [
                  {
                    name: "Chroma shift (%)",
                    color: "#4089ff",
                    type: "bar",
                    colors: scoreColors,
                    legend: false,
                    data: tm.chroma.map((v, i) => [i + 1, v * 100]),
                  },
                ],
                xDomain: [0.4, 16.6],
                yDomain: [
                  Math.min(-20, ...tm.chroma.map((v) => v * 100)) - 2,
                  Math.max(20, ...tm.chroma.map((v) => v * 100)) + 2,
                ],
                xTicks: Array.from({ length: 16 }, (_, i) => i + 1),
                height: 240,
                xLabel: "TM-30 hue bin · % chroma shift",
              }}
            />
          </div>
          <Table
            title="TM-30 local measures"
            head={["Hue bin", "Fidelity", "Chroma shift", "Hue shift"]}
            rows={tm.hue.map((v, i) => [
              i + 1,
              fmt(v),
              fmt(tm.chroma[i] * 100) + "%",
              fmt((tm.shift[i] * 180) / Math.PI) + "°",
            ])}
          />
        </>
      )}
    </>
  );
}
function Targets({ g, s, ch, base, r, dark, model, applyBins, m, measure }) {
  const eg = useMemo(
    () =>
      model === "Ellipse boundaries"
        ? {
            ...g,
            channels: g.channels.map((c) => ({
              ...c,
              bins: [...(c.bins || []), ...ellipseBins(c)],
            })),
          }
        : g,
    [g, model],
  );
  const ranking = useMemo(
    () =>
      rankBins(base, eg, s.flux, s.target, r, model === "Package scenarios"),
    [base, eg, s.flux, s.target, r, model],
  );
  const [shown, setShown] = useState(8),
    [applied, setApplied] = useState("");
  useEffect(() => {
    setShown(8);
    setApplied("");
  }, [g.id, model]);
  let picked = ranking.rows.slice(0, 4);
  const curves = useMemo(
    () =>
      picked.map((v, i) => {
        const cs = base.map((c, j) => {
          const b =
            v.scenario?.bins[j] || eg.channels[j].bins?.[v.indices?.[j] - 1];
          return {
            ...c,
            point: b?.xy || c.point,
            cap:
              (c.cap * (b?.lumens || eg.channels[j].lumens)) /
              eg.channels[j].lumens,
          };
        });
        let region = reachable(cs, s.flux);
        return {
          name: i === 0 ? "Closest at target" : v.names.join(" / "),
          color: ["#4d96ff", "#ad83ea", "#37b69e", "#e9a452"][i],
          data: Array.from({ length: 36 }, (_, j) => {
            let t = Math.round(
                (s.rangeMin || 1600) +
                  (((s.rangeMax || 12000) - (s.rangeMin || 1600)) * j) / 35,
              ),
              sol = solve(cs, s.flux, t, r, region);
            return [t, sol.xy ? cct(sol.xy, r).duv : 0];
          }),
        };
      }),
    [ranking, base, eg, r, s.flux, s.rangeMin, s.rangeMax],
  );
  const sweepTemps = useMemo(() => {
    const lo = s.rangeMin || 1600,
      hi = s.rangeMax || 12000;
    return Array.from({ length: 36 }, (_, j) =>
      Math.round(lo + ((hi - lo) * j) / 35),
    );
  }, [s.rangeMin, s.rangeMax]);
  const envelope = useMemo(
    () => sweepTemps.map((t) => [t, maxFluxAt(ch, t, r)]),
    [ch, sweepTemps, r],
  );
  const dutyCurves = useMemo(() => {
    const region = reachable(ch, s.flux);
    const solved = sweepTemps.map((t) => solve(ch, s.flux, t, r, region));
    return g.channels.map((c, ci) => ({
      name: c.name,
      color: c.color,
      data: sweepTemps.map((t, j) => [t, (solved[j].duties[ci] || 0) * 100]),
    }));
  }, [g.channels, ch, s.flux, sweepTemps, r]);
  const targetErrUVP = deltaUVPrime(m.xy, whiteAt(s.target, r));
  return (
    <>
      <Plot
        title="Blackbody tracking"
        subtitle={
          "Achieved signed Duv at each requested temperature · " +
          fmt(s.flux, 0) +
          " lm target"
        }
        dark={dark}
        spec={{
          series: [
            ...curves,
            {
              name: "Blackbody",
              color: "ink",
              dash: "4 4",
              data: [
                [s.rangeMin || 1600, 0],
                [s.rangeMax || 12000, 0],
              ],
            },
          ],
          xLabel: "Requested color temperature (K)",
          xUnit: "K",
          yDecimals: 4,
        }}
      />
      <Metrics
        items={[
          ["Requested", fmt(s.target, 0), "K"],
          ["Achieved", fmt(m.t, 0), "K"],
          ["Signed Duv", fmt(m.duv, 5)],
          ["Δu′v′ to target", fmt(targetErrUVP, 4)],
          ["Delivered", fmt(m.total, 0), "lm"],
        ]}
      />
      <div className="twocol">
        <Plot
          small
          title="Max reachable flux"
          subtitle="Maximum on-locus output across CCT at current drive limits"
          dark={dark}
          spec={{
            series: [
              {
                name: "Max on-locus flux",
                color: "#43c9a0",
                area: true,
                data: envelope,
              },
              {
                name: "Target flux",
                color: "ink",
                dash: "4 4",
                data: [
                  [s.rangeMin || 1600, s.flux],
                  [s.rangeMax || 12000, s.flux],
                ],
              },
              {
                name: "Active point",
                color: "#f59e0b",
                type: "dot",
                data: [[s.target, m.total]],
              },
            ],
            yDomain: [
              0,
              Math.max(s.flux, m.total, ...envelope.map((p) => p[1])) * 1.15 ||
                100,
            ],
            xLabel: "Color temperature (K) · lm",
            xUnit: "K",
            height: 165,
          }}
        />
        <Plot
          small
          title="Channel dimming curves"
          subtitle={
            "Solved output duty across CCT at " + fmt(s.flux, 0) + " lm"
          }
          dark={dark}
          spec={{
            series: dutyCurves,
            yDomain: [0, 100],
            yTicks: [0, 25, 50, 75, 100],
            xLabel: "Requested CCT (K) · duty (%)",
            xUnit: "K",
            height: 165,
          }}
        />
      </div>
      <Table
        title="Ranked bin combinations"
        sub={
          model === "Package scenarios"
            ? g.scenarioNote
            : "Ranked by unmet flux, then distance to the requested blackbody point in CIE 1960 uv. Boundary samples are tolerance scenarios."
        }
        head={[
          "Rank",
          "Channel bins",
          "Δuv to target",
          "Flux shortfall",
          "PWM / level",
          "",
        ]}
        rows={ranking.rows.slice(0, shown).map((v, i) => [
          i + 1,
          v.names.join(" / "),
          fmt(v.error, 5),
          fmt(v.shortfall, 0) + " lm",
          v.duties.map((d) => fmt(d * 100, 1) + "%").join(" · "),
          <button
            key={i}
            onClick={() => {
              applyBins(v, eg);
              setApplied(String(i));
            }}
          >
            {applied === String(i) ? "Applied" : "Apply"}
          </button>,
        ])}
      />
      {ranking.count > 8192 ? (
        <p className="notice">
          Narrow the candidate list to 8,192 combinations or fewer.
        </p>
      ) : (
        shown < ranking.rows.length && (
          <button onClick={() => setShown(shown + 32)}>
            Show more combinations
          </button>
        )
      )}
    </>
  );
}
function Driver({ g, s, drive, ch, m, r, dark, packageLimit, electric }) {
  const rows = electric || driverRows(g, s, drive),
    w = sum(rows.map((c) => c.w)),
    supplyW = w / s.efficiency,
    driverLossW = Math.max(0, supplyW - w),
    peak = packagePeak(rows, drive, s),
    avgPkg = packageAvg(rows, drive, s),
    limit = packageLimit,
    spare = Math.min(...rows.map((c) => c.spare));
  const hasThermal =
    Boolean(g.packagePowerCurve) ||
    g.channels.some((c) => c.fluxTempCoefficient || c.vfTempCoefficient);
  const thermalSweep = useMemo(() => {
    if (!hasThermal) return null;
    const temps = [25, 35, 45, 55, 65, 75, 85, 95, 105];
    const fluxData = [];
    const powerData = [];
    for (const temp of temps) {
      const st = { ...s, temperature: temp };
      const rws = driverRows(g, st, drive);
      const totalFlux = sum(
        g.channels.map((c, i) => {
          const d = drive[i],
            clamped = c.tempRange
              ? Math.max(c.tempRange[0], Math.min(c.tempRange[1], temp))
              : temp,
            dt = clamped - (c.temp ?? g.temperature ?? 25),
            baseDt =
              (c.tempRange
                ? Math.max(
                    c.tempRange[0],
                    Math.min(c.tempRange[1], s.temperature),
                  )
                : s.temperature) - (c.temp ?? g.temperature ?? 25),
            curScale = Math.max(0, 1 + baseDt * (c.fluxTempCoefficient || 0)),
            newScale = Math.max(0, 1 + dt * (c.fluxTempCoefficient || 0));
          return curScale > 0 ? (ch[i].cap * d.duty * newScale) / curScale : 0;
        }),
      );
      fluxData.push([temp, totalFlux]);
      powerData.push([temp, sum(rws.map((x) => x.w))]);
    }
    return { fluxData, powerData };
  }, [hasThermal, g, s, drive, ch]);
  return (
    <>
      <Plot
        title="Driver voltage requirements"
        subtitle="Typical LED string voltage and maximum bin voltage including driver reserve"
        dark={dark}
        spec={{
          series: [
            {
              name: "Typical string",
              color: "#528ff4",
              type: "bar",
              colors: rows.map((c) => c.color),
              data: rows.map((v, i) => [i + 1, v.volts]),
            },
            {
              name: "Required supply",
              color: "ink",
              type: "dot",
              data: rows.map((v, i) => [i + 1, v.max + s.headroom]),
            },
            {
              name: "Available supply",
              color: "#a879de",
              dash: "4 4",
              data: [
                [0.5, s.supply],
                [rows.length + 0.5, s.supply],
              ],
            },
          ],
          xDomain: [0.5, rows.length + 0.5],
          xTicks: rows.map((_, i) => i + 1),
          xTickLabels: rows.map((v) =>
            v.name.length > 14 ? v.name.slice(0, 13) + "…" : v.name,
          ),
          yDomain: [
            0,
            Math.max(s.supply, ...rows.map((v) => v.max + s.headroom)) * 1.15,
          ],
          xLabel: "Driver output · volts",
        }}
      />
      <Metrics
        items={[
          ["LED power", fmt(w, 2), "W"],
          ["Supply power", fmt(supplyW, 2), "W"],
          ["Driver loss", fmt(driverLossW, 2), "W"],
          ["LED efficacy", w > 0 ? fmt(m.total / w, 0) : "—", "lm/W"],
          ["Spare headroom", fmt(spare, 2), "V"],
        ]}
      />
      {spare < 0 && (
        <p className="notice">
          Outside driver compliance. Simulated optical output assumes the
          requested current is available.
        </p>
      )}
      {g.packageLimitW && (
        <p className={peak > limit ? "notice" : "footnote"}>
          Simultaneous peak LED load {fmt(peak, 2)} W · average package load{" "}
          {fmt(avgPkg, 2)} W · published package limit {fmt(limit, 2)} W per
          package.{" "}
          {peak > limit
            ? "Check package count, phase and thermal limits before applying."
            : ""}
        </p>
      )}
      <div className="twocol">
        <Plot
          small
          title="Power breakdown"
          subtitle="Average electrical dissipation by channel and driver stage"
          dark={dark}
          spec={{
            series: [
              {
                name: "Power (W)",
                color: "#528ff4",
                type: "bar",
                colors: [...rows.map((c) => c.color), "#8392ae"],
                legend: false,
                data: [
                  ...rows.map((v, i) => [i + 1, v.w]),
                  [rows.length + 1, driverLossW],
                ],
              },
            ],
            xDomain: [0.4, rows.length + 1.6],
            xTicks: [...rows.map((_, i) => i + 1), rows.length + 1],
            xTickLabels: [
              ...rows.map((v) =>
                v.name.length > 10 ? v.name.slice(0, 9) + "…" : v.name,
              ),
              "Driver",
            ],
            yDomain: [
              0,
              Math.max(0.1, driverLossW, ...rows.map((v) => v.w)) * 1.15,
            ],
            height: 155,
            xLabel: "Stage · watts (W)",
          }}
        />
        {thermalSweep ? (
          <Plot
            small
            title="Thermal flux sensitivity"
            subtitle="Modeled luminous output vs junction / board temperature"
            dark={dark}
            spec={{
              series: [
                {
                  name: "Luminous flux (lm)",
                  color: "#ff914d",
                  area: true,
                  data: thermalSweep.fluxData,
                },
                {
                  name: "Active temperature",
                  color: "ink",
                  type: "dot",
                  data: [[s.temperature, m.total]],
                },
              ],
              xDomain: [25, 105],
              yDomain: [
                0,
                Math.max(10, ...thermalSweep.fluxData.map((p) => p[1])) * 1.15,
              ],
              xLabel: "Temperature (°C) · lm",
              xUnit: "°C",
              height: 155,
            }}
          />
        ) : (
          <Plot
            small
            title="Channel luminous share"
            subtitle="Delivered flux per channel at active drive"
            dark={dark}
            spec={{
              series: [
                {
                  name: "Flux (lm)",
                  color: "#43c9a0",
                  type: "bar",
                  colors: rows.map((c) => c.color),
                  legend: false,
                  data: rows.map((_, i) => [i + 1, m.fluxes[i]]),
                },
              ],
              xDomain: [0.4, rows.length + 0.6],
              xTicks: rows.map((_, i) => i + 1),
              xTickLabels: rows.map((v) =>
                v.name.length > 10 ? v.name.slice(0, 9) + "…" : v.name,
              ),
              yDomain: [0, Math.max(1, ...m.fluxes) * 1.15],
              height: 155,
              xLabel: "Channel · lumens (lm)",
            }}
          />
        )}
      </div>
      <Table
        title="Output setpoints"
        sub="¹ Maximum per output assumes balanced parallel strings and each emitter’s stated current rating. Current and temperature scaling use profile curves or a linear flux estimate. Vf uses the test point, current curve and thermal coefficient where available."
        head={[
          "Channel",
          "Wiring",
          "Set current",
          "Profile max¹",
          "Average",
          "Duty / level",
          "String Vf range",
          "LED power",
        ]}
        rows={rows.map((v, i) => [
          v.name,
          v.wiring,
          fmt(s.modulation === "PWM" ? v.peak : v.avg, 1) + " mA",
          fmt(g.channels[i].maxMa * drive[i].parallel, 0) + " mA",
          fmt(v.avg, 1) + " mA",
          fmt(v.duty * 100, 1) + "%",
          fmt(v.min, 2) + "–" + fmt(v.max, 2) + " V",
          fmt(v.w, 2) + " W",
        ])}
      />
    </>
  );
}
function Flicker({ g, s, drive, ch, dark, capture, setCapture }) {
  const cycle = useMemo(
    () =>
      simulatedCycle(
        ch,
        drive,
        s,
        Math.max(1024, 2 ** Math.ceil(Math.log2(4000 / s.freq))),
      ),
    [ch, drive, s],
  );
  const values = useMemo(
    () => capture?.values || cycle.map((row) => sum(row.slice(1))),
    [capture, cycle],
  );
  const fs = capture?.fs || values.length * s.freq;
  const st = useMemo(() => waveStats(values), [values]),
    peaks = useMemo(
      () =>
        spectralPeaks(
          capture
            ? values.slice(
                0,
                Math.min(values.length, Math.max(4096, Math.ceil(fs * 2))),
              )
            : values,
          fs,
          !capture,
        ),
      [values, fs, capture],
    );
  const duration = values.length / fs,
    hasSvm = !capture || (fs >= 4000 && duration >= 1);
  const freq = capture ? peaks.toSorted((a, b) => b.amp - a.amp)[0]?.f : s.freq;
  const [meter, setMeter] = useState(null),
    worker = useRef(null);
  useEffect(() => {
    setMeter(null);
    return () => worker.current?.terminate();
  }, [cycle, capture]);
  const calc = () => {
    setMeter("Calculating…");
    worker.current = new Worker(
      new URL("../lib/temporal.worker.js", import.meta.url),
    );
    worker.current.onmessage = (e) => {
      setMeter(e.data.error || fmt(e.data.result, 3));
      worker.current.terminate();
    };
    worker.current.onerror = () => setMeter("Calculation unavailable");
    worker.current.postMessage({ capture, cycle, freq: s.freq });
  };
  const windowN = capture
      ? Math.min(values.length, Math.ceil(fs * (freq ? 3 / freq : 0.05)))
      : 2 * cycle.length,
    skip = Math.max(1, Math.floor(windowN / 2000)),
    points = Array.from(
      { length: Math.ceil(windowN / skip) },
      (_, i) => i * skip,
    );
  const series = [
    {
      name: "Combined output",
      color: "ink",
      data: points.map((i) => [(i * 1000) / fs, values[i % values.length]]),
    },
    ...(!capture
      ? g.channels.map((c, j) => ({
          name: c.name,
          color: c.color,
          data: points.map((i) => [
            (i * 1000) / fs,
            cycle[i % cycle.length][j + 1],
          ]),
        }))
      : []),
  ];
  return (
    <>
      <Plot
        title="Temporal light output"
        subtitle={
          capture
            ? "Imported optical capture · linear detector units"
            : "Simulated photopic flux · lumens"
        }
        dark={dark}
        action={
          capture && (
            <button onClick={() => setCapture(null)}>Use simulation</button>
          )
        }
        spec={{
          series,
          xLabel: "Time (ms)",
          xUnit: "ms",
          yDomain: [0, st.high * 1.1 || 1],
        }}
      />
      <Metrics
        items={[
          ["Modulation", fmt(st.mod, 1), "%"],
          ["Flicker index", fmt(st.index, 3)],
          [capture ? "Strongest freq" : "Carrier", fmt(freq, 1), "Hz"],
          ["SVM estimate", hasSvm && st.mean > 0 ? fmt(svm(peaks), 3) : "—"],
          ["IEEE 1789", ieee1789Status(freq, st.mod) || "—"],
        ]}
      />
      <div className="twocol">
        <Plot
          small
          title="Harmonic spectrum"
          subtitle="Peak amplitude relative to DC (%) and CIE TN 006 SVM threshold"
          dark={dark}
          spec={{
            series: [
              {
                name: "Harmonic (%)",
                color: "#5b90ef",
                type: "bar",
                data: peaks.slice(0, 24).map((p) => [p.f, 100 * p.amp]),
              },
              ...(peaks.length
                ? [
                    {
                      name: "SVM threshold T(f)",
                      color: "#efa74d",
                      dash: "4 3",
                      weight: 1.5,
                      data: Array.from({ length: 40 }, (_, i) => {
                        const maxF = Math.min(
                            2000,
                            Math.max(200, peaks.slice(0, 24).at(-1)?.f || 2000),
                          ),
                          f = 40 + ((maxF - 40) * i) / 39;
                        return [f, Math.min(200, 100 * threshold(f))];
                      }),
                    },
                  ]
                : []),
            ],
            yDomain: [
              0,
              Math.max(10, ...peaks.slice(0, 24).map((p) => 100 * p.amp)) * 1.1,
            ],
            xLabel: "Frequency (Hz)",
            xUnit: "Hz",
            height: 155,
            empty: "Steady output · no AC components",
          }}
        />
        <section className="panel info">
          <h2>Flickermeter</h2>
          <p>
            {capture
              ? "PstLM needs a nonnegative, uniformly sampled capture ≥180 s at ≥2 kHz."
              : "Evaluate 180 seconds of the stationary simulated waveform."}
          </p>
          <button
            onClick={calc}
            disabled={
              meter === "Calculating…" ||
              (!!capture && (duration < 180 || fs < 2000))
            }
          >
            Calculate PstLM
          </button>
          <strong>{meter || "—"}</strong>
          <small>Engineering estimate · IEC light flickermeter model</small>
        </section>
      </div>
      <Plot
        small
        title="IEEE 1789 modulation guide"
        subtitle="Single-frequency screening reference · multi-frequency signals require spectral interpretation"
        dark={dark}
        spec={{
          series: [
            {
              name: "Low risk",
              color: "#efa74d",
              data: [
                [1, 0.025],
                [89.9, 2.2475],
                [90, 7.2],
                [1250, 100],
                [Math.max(3200, freq || 0), 100],
              ],
            },
            {
              name: "No observable effect",
              color: "#53bd91",
              data: [
                [1, 0.01],
                [89.9, 0.899],
                [90, 2.9997],
                [3000, 100],
                [Math.max(3200, freq || 0), 100],
              ],
            },
            {
              name: "Operating point",
              color: "ink",
              type: "dot",
              data: freq && st.mod !== null ? [[freq, st.mod]] : [],
            },
          ],
          xDomain: [0, Math.max(3200, freq || 0)],
          yDomain: [0, 100],
          height: 130,
          xLabel: "Frequency (Hz) · modulation (%)",
          xUnit: "Hz",
        }}
      />
    </>
  );
}
