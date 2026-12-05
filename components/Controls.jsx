"use client";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  FolderOpen,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
  FileInput,
  Download,
} from "lucide-react";
import { download } from "./Plot";
import {
  readSpectrum,
  spectrumPairs,
  validateGroup,
  instrumentScores,
} from "../lib/data";
import { analogCurrent } from "../lib/calibration";
export function Numeric({ label, value, min, max, step = 1, onChange }) {
  const [input, setInput] = useState(String(value));
  useEffect(
    () =>
      setInput(String(Number.isFinite(value) ? Number(value.toFixed(4)) : "")),
    [value],
  );
  function commit() {
    if (input.trim() === "" || !Number.isFinite(Number(input))) {
      setInput(String(value));
      return;
    }
    const n = Math.max(
      min ?? -Infinity,
      Math.min(max ?? Infinity, Number(input)),
    );
    setInput(String(n));
    onChange(n);
  }
  return (
    <input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={input}
      onChange={(e) => {
        const v = e.target.value;
        setInput(v);
        if (
          v !== "" &&
          Number.isFinite(Number(v)) &&
          Number(v) >= (min ?? -Infinity) &&
          Number(v) <= (max ?? Infinity)
        )
          onChange(Number(v));
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
export function NumberBox({
  label,
  value,
  min = 0,
  max = 100000,
  step = 1,
  onChange,
  unit,
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <div>
        <Numeric {...{ label, value, min, max, step, onChange }} />
        {unit && <em>{unit}</em>}
      </div>
    </label>
  );
}
export function Select({ label, value, options, onChange }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o, i) => (
          <option key={i} value={Array.isArray(o) ? o[0] : o}>
            {Array.isArray(o) ? o[1] : o}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Dialog({ title, onClose, children }) {
  return (
    <div
      className="backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="panel-head">
          <h2>{title}</h2>
          <button
            className="icon"
            aria-label="Close"
            autoFocus
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function Library({
  groups,
  active,
  onSelect,
  onImport,
  onClose,
  onError,
  settings,
}) {
  const ref = useRef(null),
    [paste, setPaste] = useState(""),
    [name, setName] = useState("Imported spectrum"),
    [add, setAdd] = useState(false),
    [draft, setDraft] = useState(null);
  function imports(text) {
    const val = JSON.parse(text);
    onImport(validateGroup(val.group || val), val.settings);
    onClose();
  }
  function addSpd(spd, n, reportedScores) {
    let c = {
      name: n,
      reportedScores,
      lumens: 100,
      testMa: 100,
      maxMa: 100,
      vf: 3,
      series: 1,
      parallel: 1,
      spd,
      source:
        "Local SPD import · provisional 100 lm and electrical calibration",
    };
    let g = validateGroup({
      id: crypto.randomUUID(),
      name: add ? active.name + " + channel" : n,
      channels: add ? [...active.channels, c] : [c],
      source: "Local import",
    });
    onImport(g);
    onClose();
  }
  return (
    <Dialog title="Emitter library" onClose={onClose}>
      <p className="dialog-note">
        Choose a group or import a local project. Spectra stay on this computer.
      </p>
      <div className="group-list">
        {groups.map((g) => (
          <button
            className={g.id === active.id ? "selected" : ""}
            key={g.id}
            onClick={() => {
              onSelect(g.id);
              onClose();
            }}
          >
            <div>
              <b>{g.name}</b>
              <small>{g.source || "Local profile"}</small>
            </div>
            <span>{g.channels.length} ch</span>
          </button>
        ))}
      </div>
      <div className="dialog-tools">
        <button onClick={() => ref.current.click()}>
          <FolderOpen size={15} />
          Import file
        </button>
        <button
          onClick={() =>
            download(
              "studio-project.json",
              JSON.stringify({ group: active, settings }, null, 2),
            )
          }
        >
          <Download size={15} />
          Save project
        </button>
      </div>
      <input
        ref={ref}
        type="file"
        hidden
        accept=".json,.csv,.tsv,.txt,.xls,.xlsx"
        onChange={async (e) => {
          try {
            const f = e.target.files[0];
            if (!f) return;
            if (f.name.toLowerCase().endsWith(".json")) imports(await f.text());
            else if (f.name.toLowerCase().endsWith(".xlsx")) {
              const read = (await import("read-excel-file")).default;
              addSpd(spectrumPairs(await read(f)), f.name);
            } else {
              const text = await f.text();
              addSpd(readSpectrum(text), f.name, instrumentScores(text));
            }
          } catch (err) {
            onError(err.message);
          }
        }}
      />
      <details
        onToggle={(e) => {
          if (e.currentTarget.open && draft === null)
            setDraft(
              JSON.stringify(
                { ...active, name: active.name + " copy" },
                null,
                2,
              ),
            );
        }}
      >
        <summary>Edit group profile</summary>
        <p className="dialog-note">
          Edit channel calibration, wiring, bins and spectra as JSON. Save a
          local copy to the group picker.
        </p>
        <textarea
          aria-label="Group profile JSON"
          value={draft ?? ""}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          onClick={() => {
            try {
              imports(draft);
            } catch (e) {
              onError(e.message);
            }
          }}
        >
          Save group copy
        </button>
      </details>
      <details>
        <summary>Paste an SPD</summary>
        <label className="form-stack">
          Channel name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <textarea
          aria-label="Wavelength and power CSV"
          placeholder={"Wavelength (nm), relative power\n380, 0.01\n385, 0.02"}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={add}
            onChange={(e) => setAdd(e.target.checked)}
          />
          Append to current group
        </label>
        <button
          onClick={() => {
            try {
              addSpd(readSpectrum(paste), name);
            } catch (e) {
              onError(e.message);
            }
          }}
        >
          <Plus size={14} />
          Import spectrum
        </button>
      </details>
    </Dialog>
  );
}
export function Sidebar({
  group: g,
  settings: s,
  drive,
  tab,
  update,
  channel,
  auto,
  onLibrary,
  onWave,
  onPreset,
  model,
  setModel,
  overlay,
  setOverlay,
}) {
  const [expanded, setExpanded] = useState(-1);
  const pick = (e) => e.target.value;
  return (
    <aside className="rail panel">
      <div className="rail-title">
        <h2>
          {tab === "Target CCT"
            ? "Solved outputs"
            : tab === "Driver"
              ? "Driver outputs"
              : "Channel drive"}
        </h2>
        <span className="badge">{g.channels.length} channels</span>
      </div>
      {g.channels.map((c, i) => {
        const d = drive[i];
        return (
          <section className="channel" key={i}>
            <div className="channel-title">
              <b>
                <i style={{ background: c.color }} />
                {c.name}
              </b>
              <button
                className="bare"
                aria-label={"Configure " + c.name}
                onClick={() => setExpanded(expanded === i ? -1 : i)}
              >
                <SlidersHorizontal size={14} />
              </button>
            </div>
            <div className="channel-sub">
              {c.part || c.source || "Local emitter"}
            </div>
            <div className="channel-drive">
              <span>
                {d.series * d.parallel} ×{" "}
                {(s.modulation === "Analog"
                  ? analogCurrent(c, d.ma, d.duty)
                  : d.ma
                ).toFixed(s.modulation === "Analog" && d.duty < 1 ? 1 : 0)}{" "}
                mA
              </span>
              <strong>{(d.duty * 100).toFixed(auto ? 1 : 0)}%</strong>
            </div>
            <input
              type="range"
              aria-label={c.name + " intensity"}
              min="0"
              max="100"
              step=".1"
              value={d.duty * 100}
              style={{ "--ratio": 100 * d.duty + "%", "--channel": c.color }}
              onChange={(e) =>
                channel(i, { duty: Number(pick(e)) / 100 }, true)
              }
            />
            {(expanded === i || tab === "Driver") && (
              <div className="compact">
                <NumberBox
                  label="Peak per string"
                  value={d.ma}
                  min={0.1}
                  max={c.maxMa}
                  step={0.1}
                  unit="mA"
                  onChange={(v) => channel(i, { ma: v })}
                />
                <NumberBox
                  label="Series"
                  value={d.series}
                  min={1}
                  max={128}
                  onChange={(v) => channel(i, { series: Math.round(v) })}
                />
                <NumberBox
                  label="Parallel strings"
                  value={d.parallel}
                  min={1}
                  max={128}
                  onChange={(v) => channel(i, { parallel: Math.round(v) })}
                />
                <small>{c.source}</small>
              </div>
            )}
            {(tab === "Color & bins" || tab === "Target CCT") && (
              <Select
                label="Bin"
                value={d.boundary ? "boundary" : d.bin}
                options={[
                  ...(d.boundary ? [["boundary", d.boundary.name]] : []),
                  [0, "SPD / nominal"],
                  ...(c.bins || []).map((b, k) => [k + 1, b.name]),
                ]}
                onChange={(v) => channel(i, { bin: Number(v) })}
              />
            )}
            {tab === "Flicker" && (
              <NumberBox
                label="Phase"
                value={d.phase}
                max={359}
                unit="°"
                onChange={(v) => channel(i, { phase: v })}
              />
            )}
          </section>
        );
      })}
      <div className="rail-section">
        <h3>
          {tab === "Visual response"
            ? "Viewing conditions"
            : "Operating conditions"}
        </h3>
        {tab === "Visual response" ? (
          <>
            <NumberBox
              label="At-eye illuminance"
              value={s.lux}
              unit="lx"
              onChange={(v) => update({ lux: v })}
            />
            <p className="note">
              Entered illuminance scales equivalent daylight illuminance (EDI).
            </p>
            {["S cone", "M cone", "L cone", "Rods", "Melanopsin"].map(
              (n, i) => (
                <label className="check" key={n}>
                  <input
                    type="checkbox"
                    checked={overlay[i]}
                    onChange={() =>
                      setOverlay(overlay.map((v, j) => (j === i ? !v : v)))
                    }
                  />
                  {n}
                </label>
              ),
            )}
          </>
        ) : (
          <>
            <Select
              label="Dimming"
              value={s.modulation}
              options={["PWM", "Analog"]}
              onChange={(v) => update({ modulation: v })}
            />
            <NumberBox
              label="Carrier / ripple"
              value={s.freq}
              min={1}
              max={24000}
              unit="Hz"
              onChange={(v) => update({ freq: v })}
            />
            {tab === "Flicker" && (
              <>
                <NumberBox
                  label="Sinusoidal ripple"
                  value={s.ripple}
                  max={100}
                  unit="%"
                  onChange={(v) => update({ ripple: v })}
                />
                <button onClick={onWave}>
                  <FileInput size={14} />
                  Import optical capture
                </button>
              </>
            )}
            {tab === "Driver" && (
              <>
                <NumberBox
                  label="Supply"
                  value={s.supply}
                  min={1}
                  max={600}
                  step={0.1}
                  unit="V"
                  onChange={(v) => update({ supply: v })}
                />
                <NumberBox
                  label="Driver reserve"
                  value={s.headroom}
                  max={100}
                  step={0.1}
                  unit="V"
                  onChange={(v) => update({ headroom: v })}
                />
                <NumberBox
                  label="Efficiency"
                  value={s.efficiency * 100}
                  min={1}
                  max={100}
                  unit="%"
                  onChange={(v) => update({ efficiency: v / 100 })}
                />
              </>
            )}
            {(tab === "Driver" ||
              g.packagePowerCurve ||
              g.channels.some(
                (c) => c.fluxTempCoefficient || c.vfTempCoefficient,
              )) && (
              <NumberBox
                label="Temperature"
                value={s.temperature}
                min={-40}
                max={125}
                unit="°C"
                onChange={(v) => update({ temperature: v })}
              />
            )}
            {tab === "Target CCT" && (
              <Select
                label="Compare bins"
                value={model}
                options={[
                  ...(g.binScenarios?.length ? ["Package scenarios"] : []),
                  "Listed centers",
                  "Ellipse boundaries",
                ]}
                onChange={setModel}
              />
            )}
          </>
        )}
        {g.recipes?.length > 0 && (
          <Select
            label="Reference recipe"
            value={s.recipe ?? ""}
            options={[["", "Choose…"], ...g.recipes.map((v, i) => [i, v.name])]}
            onChange={(v) => {
              if (v !== "") onPreset(Number(v));
            }}
          />
        )}
      </div>
      <div className="rail-bottom">
        <button onClick={onLibrary}>
          <FolderOpen size={15} />
          Emitter groups
        </button>
      </div>
    </aside>
  );
}
