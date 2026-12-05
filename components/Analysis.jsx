"use client";
import { useMemo, useState, useEffect, useRef } from "react";
import Plot, { download } from "./Plot";
import { NumberBox, Select } from "./Controls";
import { waves, sum } from "../lib/data";
import {
  spectrumSpec,
  chromaSpec,
  barSpec,
  driverRows,
  packagePeak,
  ellipseBins,
  palette,
  receptors,
} from "../lib/views";
import { responses, cri, cct } from "../lib/color";
import { solve, reachable, rankBins } from "../lib/solver";
import { simulatedCycle, waveStats, spectralPeaks, svm } from "../lib/flicker";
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
}) {
  const [space, setSpace] = useState("xy"),
    [domain, setDomain] = useState("Fixture detail"),
    [steps, setSteps] = useState(0),
    [extra, setExtra] = useState("CRI samples");
  const available = m.complete && Math.abs(m.duv) < 0.05,
    spd = available ? m.s : null;
  const tm = useRendition(spd),
    cr = useMemo(() => cri(spd, m.t, r), [spd, m.t, r]);
  const visual = useMemo(
    () => responses(m.complete ? m.s : null, r, s.lux),
    [m, r, s.lux],
  );
  const measure = [
    ["Luminous flux", fmt(m.total, 0), "lm"],
    ["CCT", fmt(m.t, 0), "K"],
    ["Duv", fmt(m.duv, 4)],
    ["CRI Ra", fmt(cr?.ra)],
    ["TM-30 Rf / Rg", fmt(tm?.rf, 0) + " / " + fmt(tm?.rg, 0)],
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
  const compact = chromaSpec(g, ch, m, r, space, true);
  if (tab === "Target CCT")
    return (
      <Targets {...{ g, s, ch, base, r, dark, model, applyBins, m, measure }} />
    );
  if (tab === "Driver")
    return <Driver {...{ g, s, drive, dark, packageLimit }} />;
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
          ]}
          rows={receptors.map((n, i) => [
            n,
            fmt(visual?.der[i], 3),
            fmt(visual?.edi[i]) + " lx",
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
          subtitle="Emitter gamut, profile tolerances and Planckian locus · MacAdam scale applies to the 1942 reference ellipses"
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
                    {n ? n + "× MacAdam" : "MacAdam off"}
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
        <Table
          title="Emitter bins"
          sub="Bin coordinates use the selected profile. Rendering scores require bin-specific spectra."
          head={[
            "Channel",
            "Selection",
            "CIE x",
            "CIE y",
            "Ellipse a / b",
            "Angle",
          ]}
          rows={g.channels.map((c, i) => [
            c.name,
            ch[i].bin?.name || "SPD / nominal",
            fmt(ch[i].point[0], 4),
            fmt(ch[i].point[1], 4),
            c.ellipse ? fmt(c.ellipse.a, 4) + " / " + fmt(c.ellipse.b, 4) : "—",
            c.ellipse ? c.ellipse.angle + "°" : "—",
          ])}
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
          subtitle="CIE 1931 xy · white-point detail"
          dark={dark}
          spec={compact}
        />
        <Plot
          small
          title="Color rendering"
          subtitle={
            extra === "CRI samples"
              ? "CIE R1–R14 + JIS R15"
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
              {reported.length > 0 && <option>Meter report</option>}
            </select>
          }
        />
      </div>
      {extra === "TM-30" && tm?.hue && (
        <>
          <Plot
            small
            title="Color vector graphic"
            subtitle="Relative hue and chroma shifts, 16 hue bins"
            dark={dark}
            spec={{
              series: [false, true].map((test) => ({
                name: test ? "Test spectrum" : "Reference",
                color: test ? "#4089ff" : "ink",
                dash: test ? "" : "4 4",
                data: Array.from({ length: 17 }, (_, j) => {
                  let i = j % 16,
                    t =
                      ((i + 0.5) * 2 * Math.PI) / 16 + (test ? tm.shift[i] : 0),
                    rr = test ? 1 + tm.chroma[i] : 1;
                  return [rr * Math.cos(t), rr * Math.sin(t)];
                }),
              })),
              xDomain: [-1.5, 1.5],
              yDomain: [-1.5, 1.5],
              equalScale: true,
              height: 260,
            }}
          />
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
          ["Delivered", fmt(m.total, 0), "lm"],
          ["Combinations", fmt(ranking.count, 0)],
        ]}
      />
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
function Driver({ g, s, drive, dark, packageLimit }) {
  let rows = driverRows(g, s, drive),
    w = sum(rows.map((c) => c.w)),
    peak = packagePeak(rows, drive, s),
    limit = packageLimit,
    spare = Math.min(...rows.map((c) => c.spare));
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
          ["Supply power", fmt(w / s.efficiency, 2), "W"],
          ["Available supply", fmt(s.supply, 1), "V"],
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
          Simultaneous peak LED load {fmt(peak, 2)} W · published package limit{" "}
          {fmt(limit, 2)} W per package.{" "}
          {peak > limit
            ? "Check package count, phase and thermal limits before applying."
            : ""}
        </p>
      )}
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
          ["Mean output", fmt(st.mean, 1), capture ? "a.u." : "lm"],
          ["Modulation", fmt(st.mod, 1), "%"],
          ["Flicker index", fmt(st.index, 3)],
          [capture ? "Strongest frequency" : "Carrier", fmt(freq, 1), "Hz"],
          ["SVM estimate", hasSvm && st.mean > 0 ? fmt(svm(peaks), 3) : "—"],
        ]}
      />
      <div className="twocol">
        <Plot
          small
          title="Harmonic spectrum"
          subtitle="Peak amplitude relative to DC"
          dark={dark}
          spec={{
            series: [
              {
                name: "Modulation",
                color: "#5b90ef",
                type: "bar",
                data: peaks.slice(0, 24).map((p) => [p.f, 100 * p.amp]),
              },
            ],
            yDomain: [
              0,
              Math.max(1, ...peaks.slice(0, 24).map((p) => 100 * p.amp)),
            ],
            xLabel: "Frequency (Hz)",
            height: 150,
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
          height: 120,
          xLabel: "Frequency (Hz) · modulation (%)",
        }}
      />
    </>
  );
}
