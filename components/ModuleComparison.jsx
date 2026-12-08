"use client";
import { useMemo, useState } from "react";
import Analysis from "./Analysis";
import Plot from "./Plot";
import { initialSettings, sum, waves } from "../lib/data";
import { channelData, mix } from "../lib/color";
import { solveBlackbody } from "../lib/solver";
import { driverRows, packagePeak } from "../lib/views";

const colors = ["#559df4", "#ef9e42"];

function compare(groups, refs, target, flux) {
  const definition = groups.find(
    (group) => group.liveModuleComparison,
  )?.liveModuleComparison;
  if (!definition) return [];
  return definition.flatMap(
    ({ group: id, label, temperature, supply, drives }) => {
      const g = groups.find((group) => group.id === id);
      if (!g || drives.length !== g.channels.length) return [];
      const s = {
        ...initialSettings(g),
        temperature,
        supply,
        target,
        flux,
        mode: "Auto",
        modulation: "Analog",
      };
      s.drive = s.drive.map((d, i) => ({ ...d, ...drives[i] }));
      const ch = channelData(g, s, refs);
      const sol = solveBlackbody(ch, flux, target, refs);
      const outputs = (scale) => {
        const drive = s.drive.map((d, i) => ({
          ...d,
          duty: sol.duties[i] * scale,
        }));
        return { drive, electric: driverRows(g, s, drive) };
      };
      let { drive, electric } = outputs(1);
      const allowed = ({ drive, electric }) =>
        (!g.packageLimitW ||
          packagePeak(electric, drive, s) <= g.packageLimitW) &&
        electric.every((row, i) => !drive[i].duty || row.spare >= 0);
      const electricalLimited = !allowed({ drive, electric });
      if (electricalLimited) {
        let low = 0;
        let high = 1;
        for (let i = 0; i < 24; i++) {
          const mid = (low + high) / 2;
          if (allowed(outputs(mid))) low = mid;
          else high = mid;
        }
        ({ drive, electric } = outputs(low));
      }
      const m = mix(
        ch,
        drive.map((d) => d.duty),
        refs,
      );
      const peakLoad = g.packageLimitW ? packagePeak(electric, drive, s) : null;
      return [
        {
          label,
          g,
          s,
          ch,
          sol,
          drive,
          m,
          electric,
          peakLoad,
          electricalLimited,
        },
      ];
    },
  );
}

function shape(power) {
  if (!power) return null;
  const peak = Math.max(...power);
  const band = power.slice(40, 301);
  const mean = sum(band) / band.length;
  if (!mean || !peak) return null;
  return {
    variation:
      Math.sqrt(sum(band.map((v) => (v - mean) ** 2)) / band.length) / mean,
    cyan: sum(power.slice(100, 121)) / (21 * peak),
  };
}

export default function ModuleComparison({ groups, refs, dark, target, flux }) {
  const [absolute, setAbsolute] = useState(false);
  const modules = useMemo(
    () => compare(groups, refs, target, flux),
    [groups, refs, target, flux],
  );
  if (modules.length < 2)
    return (
      <p className="notice">
        Load a group with a live module comparison profile.
      </p>
    );

  return (
    <div className="results">
      <p className="notice">
        Both modules prioritize the blackbody target at{" "}
        {target.toLocaleString()} K, up to {flux.toLocaleString()} lm.
      </p>
      <Plot
        title="Module spectral overlay"
        subtitle={
          absolute
            ? "Estimated radiant output per nanometer"
            : "Each spectrum normalized to its own peak"
        }
        dark={dark}
        action={
          <label>
            <input
              type="checkbox"
              checked={absolute}
              onChange={(event) => setAbsolute(event.target.checked)}
            />{" "}
            W/nm
          </label>
        }
        spec={{
          series: modules.flatMap(({ label, m }, i) => {
            if (!m.s) return [];
            const scale = absolute ? 1 : 1 / Math.max(...m.s);
            return [
              {
                name: label,
                color: colors[i % colors.length],
                data: waves.map((w, j) => [w, m.s[j] * scale]),
              },
            ];
          }),
          xDomain: [380, 780],
          xUnit: "nm",
          xLabel: "Wavelength (nm)",
        }}
      />
      <div className="twocol module-results">
        {modules.map(
          ({
            label,
            g,
            s,
            ch,
            sol,
            drive,
            m,
            electric,
            peakLoad,
            electricalLimited,
          }) => {
            const flatness = shape(m.s);
            return (
              <section className="results" key={g.id} aria-label={label}>
                <div className="panel table-wrap">
                  <h2>{label}</h2>
                  <p>
                    {s.temperature} °C model ·{" "}
                    {sol.error == null
                      ? "No light output"
                      : "Distance to target in CIE 1960 uv: " +
                        sol.error.toFixed(4)}
                  </p>
                  {flux - m.total > 0.1 && (
                    <p role="status">
                      {Math.round(flux - m.total)} lm below requested output.{" "}
                      {electricalLimited
                        ? "Output reduced to stay within electrical limits."
                        : sol.colorLimited
                          ? "Output reduced for a closer blackbody match."
                          : ""}
                    </p>
                  )}
                  {peakLoad > g.packageLimitW && (
                    <p role="status">
                      Estimated package load {peakLoad.toFixed(2)} W exceeds the{" "}
                      {g.packageLimitW} W rating.
                    </p>
                  )}
                  {electric.some(
                    (row, i) => drive[i].duty > 0 && row.spare < 0,
                  ) && (
                    <p role="status">
                      One or more active outputs exceed available driver
                      headroom.
                    </p>
                  )}
                  {flatness && (
                    <p>
                      Spectral variation {(100 * flatness.variation).toFixed(1)}
                      % (420–680 nm) · cyan fill{" "}
                      {(100 * flatness.cyan).toFixed(1)}% of peak (480–500 nm)
                    </p>
                  )}
                </div>
                <div className="panel table-wrap">
                  <h2>Driver setpoints</h2>
                  <table>
                    <thead>
                      <tr>
                        <th>Channel</th>
                        <th>Wiring</th>
                        <th>Output current</th>
                        <th>String voltage</th>
                      </tr>
                    </thead>
                    <tbody>
                      {electric.map((row) => (
                        <tr key={row.name}>
                          <td>{row.name}</td>
                          <td>{row.wiring}</td>
                          <td>{row.avg.toFixed(1)} mA</td>
                          <td>{row.volts.toFixed(2)} V</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Analysis
                  tab="Spectral mixer"
                  {...{ g, s, ch, sol, drive, m, electric, dark }}
                  r={refs}
                />
              </section>
            );
          },
        )}
      </div>
    </div>
  );
}
