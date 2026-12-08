"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Bookmark,
  BookmarkPlus,
  ChevronDown,
  CircleDot,
  FolderOpen,
  Layers3,
  LibraryBig,
  Moon,
  ScanLine,
  SlidersHorizontal,
  Sun,
  Target,
  Waypoints,
  Zap,
  X,
} from "lucide-react";
import Analysis from "./Analysis";
import ModuleComparison from "./ModuleComparison";
import { Dialog, Library, Sidebar, Numeric } from "./Controls";
import {
  clamp,
  demoGroup,
  initialSettings,
  sum,
  validateGroup,
} from "../lib/data";
import { referenceTables, channelData, mix, cct } from "../lib/color";
import { solveBlackbody } from "../lib/solver";
import { driverRows, packagePeak } from "../lib/views";
import { readWave } from "../lib/flicker";
const tabs = [
  ["Spectral mixer", SlidersHorizontal],
  ["Compare modules", Activity],
  ["Target CCT", Target],
  ["Color & bins", Waypoints],
  ["Visual response", ScanLine],
  ["Driver", Zap],
  ["Flicker", Activity],
];
const key = "led-color-studio.v1";
function readLocal() {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}
function restored(g, input) {
  const defaults = initialSettings(g);
  if (!input || input.drive?.length !== g.channels.length) return defaults;
  const s = { ...defaults };
  for (const k of [
    "target",
    "flux",
    "freq",
    "lux",
    "supply",
    "headroom",
    "efficiency",
    "ripple",
    "temperature",
  ])
    if (Number.isFinite(input[k])) s[k] = input[k];
  s.recipe =
    Number.isInteger(input.recipe) && g.recipes?.[input.recipe]
      ? input.recipe
      : null;
  s.target = clamp(s.target, 800, 40000);
  s.freq = clamp(s.freq, 1, 24000);
  s.flux = Math.max(0, s.flux);
  s.lux = Math.max(0, s.lux);
  s.efficiency = clamp(s.efficiency, 0.01, 1);
  s.ripple = clamp(s.ripple, 0, 100);
  s.mode = input.mode === "Manual" ? "Manual" : "Auto";
  s.modulation = input.modulation === "Analog" ? "Analog" : "PWM";
  s.drive = s.drive.map((d, i) => {
    let v = input.drive[i] || {},
      c = g.channels[i];
    for (const [k, min, max] of [
      ["duty", 0, 1],
      ["ma", 0.1, c.maxMa],
      ["phase", 0, 359],
      ["series", 1, 128],
      ["parallel", 1, 128],
      ["bin", 0, c.bins?.length || 0],
    ])
      if (Number.isFinite(v[k]))
        d[k] = clamp(
          ["series", "parallel", "bin"].includes(k) ? Math.round(v[k]) : v[k],
          min,
          max,
        );
    if (
      v.boundary?.xy?.length === 2 &&
      v.boundary.xy.every(Number.isFinite) &&
      v.boundary.xy.every((x) => x > 0) &&
      sum(v.boundary.xy) <= 1
    )
      d.boundary = v.boundary;
    return d;
  });
  return s;
}
export default function Studio() {
  const [data, setData] = useState(null),
    [failure, setFailure] = useState("");
  useEffect(() => {
    let live = true;
    async function boot() {
      const saved = readLocal(),
        res = await fetch("/runtime/reference.json");
      if (!res.ok)
        throw Error("Run npm install to prepare the observer tables.");
      const refs = referenceTables(await res.json());
      const ellipses = await fetch("/runtime/ellipses.json");
      refs.ellipses = await ellipses.json();
      const req = await fetch("/api/groups", { cache: "no-store" });
      if (!req.ok)
        throw Error(
          "Open Studio using localhost or 127.0.0.1 to read the local emitter library.",
        );
      const local = await req.json(),
        groups = [],
        issues = [...(local.errors || [])];
      for (const obj of [
        ...local.groups,
        demoGroup(),
        ...(saved.imports || []),
      ]) {
        try {
          const v = validateGroup(obj);
          if (!groups.some((g) => g.id === v.id)) groups.push(v);
        } catch (e) {
          issues.push(e.message);
        }
      }
      if (live) setData({ refs, groups, saved, issues });
    }
    boot().catch((e) => live && setFailure(e.message));
    return () => {
      live = false;
    };
  }, []);
  return data ? (
    <Workbench data={data} />
  ) : (
    <main className="boot">
      <div className="mark">∿</div>
      <h1>LED Color Studio</h1>
      <p>{failure || "Opening the local emitter library…"}</p>
      {failure && <button onClick={() => location.reload()}>Retry</button>}
    </main>
  );
}
function Workbench({ data }) {
  const [groups, setGroups] = useState(data.groups),
    [id, setId] = useState(
      data.groups.find((v) => v.id === data.saved.id)?.id || data.groups[0].id,
    );
  const [configs, setConfigs] = useState(data.saved.configs || {}),
    [imports, setImports] = useState(data.saved.imports || []),
    [shots, setShots] = useState(data.saved.shots || []);
  const [dark, setDark] = useState(data.saved.dark !== false),
    [tab, setTab] = useState(tabs[0][0]),
    [dialog, setDialog] = useState(""),
    [msg, setMsg] = useState(data.issues.join(" · ")),
    [compare, setCompare] = useState(""),
    [shotName, setShotName] = useState(""),
    [capture, setCapture] = useState(null),
    [model, setModel] = useState(
      data.groups.find((v) => v.id === id)?.binScenarios?.length
        ? "Package scenarios"
        : "Listed centers",
    ),
    [overlay, setOverlay] = useState([true, true, true, true, true]);
  const waveFile = useRef(null);
  const g = groups.find((v) => v.id === id) || groups[0],
    r = data.refs;
  const raw = useMemo(() => restored(g, configs[g.id]), [configs, g]);
  const ch = useMemo(() => channelData(g, raw, r), [g, raw, r]),
    base = useMemo(
      () =>
        channelData(
          g,
          {
            ...raw,
            drive: raw.drive.map((d) => ({ ...d, bin: 0, boundary: null })),
          },
          r,
        ),
      [g, raw, r],
    );
  const range = useMemo(() => {
    const white = ch.map((c) => cct(c.point, r)),
      refs = (g.recipes || []).map((p) => p.target);
    if (white.every((c) => Math.abs(c.duv) < 0.025))
      refs.push(...white.map((c) => c.t));
    if (refs.length < 2) return [1500, 12000];
    return [
      Math.max(800, Math.floor(Math.min(...refs) / 100) * 100),
      Math.min(
        40000,
        Math.max(
          Math.ceil(Math.max(...refs) / 100) * 100,
          Math.floor(Math.min(...refs) / 100) * 100 + 100,
        ),
      ),
    ];
  }, [g, ch, r]);
  const s = useMemo(
    () => ({
      ...raw,
      target: clamp(raw.target, ...range),
      rangeMin: range[0],
      rangeMax: range[1],
    }),
    [raw, range],
  );
  const fluxMax = useMemo(() => {
    const capacity = sum(ch.map((channel) => channel.cap));
    if (tab !== "Compare modules")
      return Math.ceil(Math.max(capacity, s.flux, 1));
    const designs =
      groups.find((group) => group.liveModuleComparison)
        ?.liveModuleComparison || [];
    const capacities = designs.flatMap(({ group: id, temperature, drives }) => {
      const group = groups.find((candidate) => candidate.id === id);
      if (!group || drives.length !== group.channels.length) return [];
      const settings = initialSettings(group);
      settings.temperature = temperature;
      settings.drive = settings.drive.map((drive, index) => ({
        ...drive,
        ...drives[index],
      }));
      return [
        sum(channelData(group, settings, r).map((channel) => channel.cap)),
      ];
    });
    return Math.ceil(Math.max(s.flux, capacity, ...capacities, 1));
  }, [tab, ch, s.flux, groups, r]);
  const auto = s.mode === "Auto",
    sol = useMemo(
      () => (auto ? solveBlackbody(ch, s.flux, s.target, r) : null),
      [auto, ch, s.flux, s.target, r],
    );
  const drive = useMemo(
      () => s.drive.map((d, i) => ({ ...d, duty: sol?.duties[i] ?? d.duty })),
      [s.drive, sol],
    ),
    m = useMemo(
      () =>
        mix(
          ch,
          drive.map((d) => d.duty),
          r,
        ),
      [ch, drive, r],
    );
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ configs, id, dark, imports, shots }),
      );
    } catch {
      setMsg(
        "Browser storage is full. Save your project from the emitter library.",
      );
    }
  }, [configs, id, dark, imports, shots]);
  function update(change) {
    const clearRecipe =
      !("recipe" in change) &&
      ["drive", "target", "flux", "mode", "temperature", "modulation"].some(
        (k) => k in change,
      );
    setConfigs((prev) => ({
      ...prev,
      [g.id]: { ...s, ...change, ...(clearRecipe ? { recipe: null } : {}) },
    }));
  }
  function channel(i, change, manual = false) {
    update({
      mode: manual ? "Manual" : s.mode,
      drive: (manual ? drive : s.drive).map((d, j) =>
        i === j
          ? { ...d, ...change, ...("bin" in change ? { boundary: null } : {}) }
          : d,
      ),
    });
  }
  function setGroup(next) {
    setModel(
      groups.find((x) => x.id === next)?.binScenarios?.length
        ? "Package scenarios"
        : "Listed centers",
    );
    setId(next);
    setCapture(null);
    setCompare("");
  }
  function install(group, settings) {
    let copy = { ...group, id: crypto.randomUUID() };
    setImports((prev) => [...prev, copy]);
    setGroups((prev) => [...prev, copy]);
    setConfigs((prev) => ({ ...prev, [copy.id]: restored(copy, settings) }));
    setGroup(copy.id);
  }
  function setPreset(i) {
    const p = g.recipes[i];
    update({
      mode: "Manual",
      modulation: "Analog",
      recipe: i,
      temperature: p.temperature || s.temperature,
      target: p.target,
      flux: p.flux,
      drive: drive.map((d, j) => ({
        ...d,
        ma:
          p.ma[j] > 0
            ? clamp(p.ma[j], 0.1, g.channels[j].maxMa)
            : g.channels[j].testMa,
        duty: p.ma[j] > 0 ? 1 : 0,
        bin: 0,
        boundary: null,
      })),
    });
    setMsg(
      "Loaded " +
        p.name +
        " · datasheet reference " +
        p.flux +
        " lm" +
        (p.xy ? " at xy (" + p.xy.join(", ") + ")" : ""),
    );
  }
  function applyBins(v, eg) {
    update({
      mode: "Auto",
      drive: drive.map((d, i) => {
        if (v.scenario)
          return {
            ...d,
            duty: v.duties[i],
            bin: 0,
            boundary: v.scenario.bins[i],
          };
        let index = v.indices[i],
          boundary =
            index > (g.channels[i].bins?.length || 0)
              ? eg.channels[i].bins[index - 1]
              : null;
        return { ...d, duty: v.duties[i], bin: boundary ? 0 : index, boundary };
      }),
    });
  }
  const electric = driverRows(g, s, drive),
    headroom = Math.min(...electric.map((c) => c.spare)),
    peak = packagePeak(electric, drive, s),
    limits = g.packagePowerCurve;
  let packageLimit = g.packageLimitW;
  if (limits?.length === 2) {
    const [[t1, w1], [t2, w2]] = limits;
    packageLimit =
      w1 + (w2 - w1) * clamp((s.temperature - t1) / (t2 - t1), 0, 1);
  }
  const snapshot = shots.find((v) => v.id === compare),
    same = shots.filter((v) => v.group === id);
  function save() {
    const name = shotName.trim() || "Mix " + (same.length + 1);
    setShots((prev) => [
      ...prev,
      { id: crypto.randomUUID(), group: id, name, s: m.s, settings: s },
    ]);
    setDialog("");
    setMsg("Saved snapshot · " + name);
  }
  return (
    <div className="studio" data-theme={dark ? "dark" : "light"}>
      <header>
        <div className="shell mast">
          <div className="brand">
            <div className="mark">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M3 16h3l3-10 3 13 3-10 2 5h4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h1>LED Color Studio</h1>
          </div>
          <div className="mast-tools">
            <button
              className="theme icon"
              aria-label={dark ? "Use light mode" : "Use dark mode"}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button onClick={() => setDialog("library")}>
              <LibraryBig size={15} />
              Library
            </button>
            <button
              className="primary"
              onClick={() => {
                setShotName("Mix " + (same.length + 1));
                setDialog("save");
              }}
            >
              <BookmarkPlus size={15} />
              Save snapshot
            </button>
          </div>
        </div>
      </header>
      <main className="shell workspace">
        <div className="project">
          <div>
            <div className="overline">
              <span className="status-dot" />
              LOCAL WORKSPACE
            </div>
            <div className="project-picker">
              <select
                aria-label="Emitter group"
                value={g.id}
                onChange={(e) => setGroup(e.target.value)}
              >
                {groups.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={18} />
            </div>
            <p>{g.source || "Local emitter group"}</p>
          </div>
          {same.length > 0 && (
            <div className="compare">
              <Layers3 size={15} />
              <select
                value={compare}
                aria-label="Compare snapshot"
                onChange={(e) => setCompare(e.target.value)}
              >
                <option value="">Compare snapshot</option>
                {same.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              {compare && (
                <button
                  className="bare"
                  title="Delete selected snapshot"
                  aria-label="Delete snapshot"
                  onClick={() => {
                    setShots((prev) => prev.filter((v) => v.id !== compare));
                    setCompare("");
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          )}
        </div>
        <nav aria-label="Analysis views">
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              aria-current={tab === name ? "page" : undefined}
              onClick={() => setTab(name)}
            >
              <Icon size={15} />
              {name}
            </button>
          ))}
        </nav>
        <section
          className="target panel"
          aria-label="Live CCT and flux controls"
        >
          <div className="target-title">
            <small>Target CCT</small>
            <label>
              <Numeric
                label="Target CCT kelvin"
                value={s.target}
                min={range[0]}
                max={range[1]}
                onChange={(v) => {
                  if (v !== s.target)
                    update({ target: Math.round(v), mode: "Auto" });
                }}
              />{" "}
              <em>K</em>
            </label>
          </div>
          <div className="temperature">
            <input
              aria-label="Target CCT slider"
              type="range"
              min={range[0]}
              max={range[1]}
              step={1}
              value={s.target}
              onChange={(e) =>
                update({ target: Number(e.target.value), mode: "Auto" })
              }
            />
            <div>
              <span>{range[0].toLocaleString()} K</span>
              <span>{range[1].toLocaleString()} K</span>
            </div>
          </div>
          {tab !== "Compare modules" && (
            <div className="mode">
              <small>Mix mode</small>
              <div className="seg">
                {["Manual", "Auto"].map((v) => (
                  <button
                    key={v}
                    aria-pressed={s.mode === v}
                    onClick={() => update({ mode: v, drive })}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flux-control">
            <label className="flux">
              <small>Target flux</small>
              <div>
                <input
                  aria-label="Target flux"
                  type="number"
                  min={0}
                  step="any"
                  value={s.flux}
                  onChange={(e) => {
                    if (e.target.value !== "")
                      update({
                        flux: Math.max(0, Number(e.target.value)),
                        mode: "Auto",
                      });
                  }}
                />
                <em>lm</em>
              </div>
            </label>
            <div className="temperature flux-slider">
              <input
                aria-label="Target lumens slider"
                type="range"
                min={0}
                max={fluxMax}
                step="any"
                value={s.flux}
                onChange={(e) =>
                  update({
                    flux: Math.round(Number(e.target.value)),
                    mode: "Auto",
                  })
                }
              />
              <div>
                <span>0 lm</span>
                <span>{fluxMax.toLocaleString()} lm</span>
              </div>
            </div>
          </div>
        </section>
        {msg && (
          <div className="notice dismiss" role="status">
            {msg}
            <button
              className="bare"
              aria-label="Dismiss"
              onClick={() => setMsg("")}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {tab !== "Compare modules" && auto && sol.error > 0.001 && (
          <div className="notice dismiss" role="status">
            <span>
              Requested {s.target.toLocaleString()} K. Achieved{" "}
              {Math.round(m.t).toLocaleString()} K at{" "}
              {Math.round(m.total).toLocaleString()} lm. Distance to target in
              CIE 1960 uv is {sol.error.toFixed(4)}.
            </span>
          </div>
        )}
        {tab !== "Compare modules" && auto && sol.shortfall > 0.1 && (
          <p className="notice">
            {sol.colorLimited
              ? "Blackbody priority reduced output to"
              : "Available output is"}{" "}
            {Math.round(m.total)} lm. Requested flux is {s.flux} lm.
          </p>
        )}
        {tab !== "Compare modules" && packageLimit && peak > packageLimit && (
          <div className="notice dismiss">
            Package peak load {peak.toFixed(2)} W exceeds the{" "}
            {packageLimit.toFixed(2)} W rating at this setting.
            <button
              onClick={() =>
                update({
                  drive: drive.map((d) => ({
                    ...d,
                    ma: Math.max(
                      0.1,
                      Math.floor(((d.ma * packageLimit) / peak) * 10) / 10,
                    ),
                  })),
                })
              }
            >
              Reduce current
            </button>
          </div>
        )}
        {headroom < 0 && tab !== "Driver" && tab !== "Compare modules" && (
          <p className="notice">
            Requested drive needs {(-headroom).toFixed(1)} V more supply
            headroom. See Driver for each output.
          </p>
        )}
        {tab === "Compare modules" ? (
          <ModuleComparison
            groups={groups}
            refs={r}
            dark={dark}
            target={s.target}
            flux={s.flux}
          />
        ) : (
          <div className="bench">
            <Sidebar
              group={g}
              settings={s}
              {...{
                drive,
                tab,
                update,
                channel,
                auto,
                model,
                setModel,
                overlay,
                setOverlay,
              }}
              onLibrary={() => setDialog("library")}
              onWave={() => waveFile.current.click()}
              onPreset={setPreset}
            />
            <div className="results">
              <Analysis
                {...{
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
                  capture,
                  setCapture,
                  packageLimit,
                  electric,
                  sol,
                }}
                comparison={snapshot}
              />
            </div>
          </div>
        )}
        <footer>
          <span>
            <CircleDot size={12} /> Local simulation
          </span>
          <span>380–780 nm · 1 nm analysis grid</span>
        </footer>
      </main>
      <input
        type="file"
        ref={waveFile}
        accept=".csv,.tsv,.txt"
        hidden
        onChange={async (e) => {
          try {
            const f = e.target.files[0];
            if (f) setCapture(readWave(await f.text()));
          } catch (x) {
            setMsg(x.message);
          }
          e.target.value = "";
        }}
      />
      {dialog === "library" && (
        <Library
          groups={groups}
          active={g}
          settings={s}
          onSelect={setGroup}
          onImport={install}
          onClose={() => setDialog("")}
          onError={(e) => {
            setMsg(e);
            setDialog("");
          }}
        />
      )}
      {dialog === "save" && (
        <Dialog title="Save snapshot" onClose={() => setDialog("")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <label className="form-stack">
              Snapshot name
              <input
                value={shotName}
                onChange={(e) => setShotName(e.target.value)}
                required
              />
            </label>
            <div className="dialog-tools">
              <button className="primary">
                <Bookmark size={15} />
                Save snapshot
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
