"use client";
import { useMemo, useState } from "react";
import Plot from "./Plot";
import { initialSettings, sum, waves } from "../lib/data";
import { channelData, cri, mix } from "../lib/color";

const colors = ["#559df4", "#ef9e42"];
const fmt = (n) => (Number.isFinite(n) ? n.toFixed(1) : "—");

function compare(groups, refs) {
  return groups
    .flatMap((group) => group.moduleComparisons || [])
    .flatMap((row) => {
      const curves = row.curves.flatMap((curve) => {
        const group = groups.find(({ id }) => id === curve.group);
        if (!group || curve.currents.length !== group.channels.length)
          return [];
        const settings = initialSettings(group);
        settings.temperature = curve.temperature;
        settings.drive.forEach((d, i) => {
          d.ma = curve.currents[i];
        });
        const spectrum = mix(
          channelData(group, settings, refs),
          curve.currents.map((ma) => +(ma > 0)),
          refs,
        );
        if (!spectrum.s || !spectrum.total) return [];
        const power = spectrum.s;
        const peak = Math.max(...power);
        const band = power.slice(40, 301);
        const mean = sum(band) / band.length;
        const variation =
          Math.sqrt(sum(band.map((v) => (v - mean) ** 2)) / band.length) / mean;
        const cyan = sum(power.slice(100, 121)) / (21 * peak);
        const flux = curve.flux ?? spectrum.total;
        const score = cri(power, spectrum.t, refs);
        return [
          {
            ...curve,
            power,
            peak,
            flux,
            scale: flux / spectrum.total,
            variation,
            cyan,
            cct: spectrum.t,
            ra: score?.ra,
          },
        ];
      });
      return curves.length === 2 ? [{ ...row, curves }] : [];
    });
}

export default function ModuleComparison({ groups, refs, dark }) {
  const [absolute, setAbsolute] = useState(false);
  const rows = useMemo(() => compare(groups, refs), [groups, refs]);
  if (!rows.length)
    return (
      <p className="notice">
        Load a group with module comparison presets to compare two designs at
        matched nominal CCTs.
      </p>
    );
  return (
    <div className="results">
      <label className="notice">
        <input
          type="checkbox"
          checked={absolute}
          onChange={(event) => setAbsolute(event.target.checked)}
        />{" "}
        Show estimated module output in W/nm
      </label>
      <p className="note">
        Peak-normalized curves expose differences in shape. Spectral variation
        is the standard deviation divided by mean power from 420–680 nm. Cyan
        fill is mean power from 480–500 nm as a percentage of peak. Both
        describe the spectrum directly. Ra measures color rendering.
      </p>
      {rows.map(({ label, note, curves }) => (
        <section className="results" key={label}>
          <Plot
            title={label + " spectral comparison"}
            subtitle={
              absolute
                ? "Estimated radiant output per nanometer"
                : "Each spectrum normalized to its own peak"
            }
            dark={dark}
            spec={{
              series: curves.map((curve, i) => ({
                name: curve.label,
                color: colors[i],
                data: waves.map((w, j) => [
                  w,
                  curve.power[j] * (absolute ? curve.scale : 1 / curve.peak),
                ]),
              })),
              xDomain: [380, 780],
              yDomain: absolute
                ? [0, Math.max(...curves.map((c) => c.peak * c.scale)) * 1.05]
                : [0, 1.05],
              xUnit: "nm",
              xLabel: "Wavelength (nm)",
            }}
          />
          <div className="panel table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Output</th>
                  <th>Modeled CCT</th>
                  <th>Spectral variation</th>
                  <th>Cyan fill</th>
                  <th>Modeled Ra</th>
                </tr>
              </thead>
              <tbody>
                {curves.map((curve) => (
                  <tr key={curve.label}>
                    <td>{curve.label}</td>
                    <td>{Math.round(curve.flux).toLocaleString()} lm</td>
                    <td>{Math.round(curve.cct)} K</td>
                    <td>{fmt(100 * curve.variation)}%</td>
                    <td>{fmt(100 * curve.cyan)}%</td>
                    <td>{fmt(curve.ra)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>{note}</p>
          </div>
        </section>
      ))}
    </div>
  );
}
