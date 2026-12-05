import { mkdir, copyFile, readFile, writeFile, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
const dest = "public/runtime";
await mkdir(dest, { recursive: true });
for (const name of [
  "colorimetry.js",
  "colorimetry_bg.wasm",
  "LICENSE-MIT",
  "LICENSE-APACHE",
]) {
  await copyFile("node_modules/colorimetry/" + name, dest + "/" + name);
}
// Keep reproducible observer and test-sample tables outside source control.
const base =
  "https://raw.githubusercontent.com/ksmet1977/luxpy/9c5daf1873868950534ec29126601a36732e9107/luxpy/";
const paths = {
  cmf: "data/cmfs/ciexyz_1931_2.dat",
  tcs: "data/rfls/CIE_13_3_1995_R14.dat",
  r15: "data/rfls/JIS-Z-8726-R15.dat",
  daylight: "data/spds/S0123_daylight_phase_5nm.csv",
  alpha: "toolboxes/photbiochem/data/S026_Table2_Data_downloaded_04062025.csv",
};
async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok)
    throw Error("Reference data unavailable: " + res.status + " " + url);
  return res.text();
}
if (!existsSync(dest + "/reference.json")) {
  const data = Object.fromEntries(
    await Promise.all(
      Object.entries(paths).map(async ([k, p]) => {
        const rows = (await get(base + p))
          .trim()
          .split(/\r?\n/)
          .map((l) => l.split(",").map(Number))
          .filter((l) => Number.isFinite(l[0]));
        if (rows.length < 70) throw Error("Incomplete reference table " + k);
        return [k, rows];
      }),
    ),
  );
  const source = await get(
    "https://raw.githubusercontent.com/yeutterg/beautiful-photometry/689daedce306989e5521274b4bc821e097e9db88/src/beautiful_photometry/source_illuminants.csv",
  );
  const lines = source.trim().split(/\r?\n/);
  const wave = lines[0].split(",").slice(4).map(Number);
  const cells = lines
    .find((l) => l.startsWith("Melanopic,"))
    .split(",")
    .slice(-wave.length);
  const peak = Math.max(...cells.map(Number));
  data.legacy = wave.flatMap((n, i) =>
    cells[i]?.trim() ? [[n, Number(cells[i]) / peak]] : [],
  );
  await writeFile(dest + "/reference.tmp", JSON.stringify(data));
  await rename(dest + "/reference.tmp", dest + "/reference.json");
}
const colourBase =
  "https://raw.githubusercontent.com/colour-science/colour/4e0015060374ef9001a539d62f68a7f442b94780/";
if (!existsSync(dest + "/ellipses.json")) {
  const raw = await get(
    colourBase + "colour/models/datasets/macadam_ellipses.py",
  );
  const rows = raw
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*\[([\d.,\s]+)\],/))
    .filter(Boolean)
    .map((m) => m[1].split(",").map(Number));
  if (rows.length !== 25 || rows.some((a) => a.length !== 8))
    throw Error("Unexpected discrimination ellipse table");
  await writeFile(dest + "/Colour-LICENSE", await get(colourBase + "LICENSE"));
  await writeFile(
    dest + "/ellipses.json",
    JSON.stringify(
      rows.map(([x, y, , , , a, b, angle]) => ({
        x,
        y,
        a: a / 1000,
        b: b / 1000,
        angle,
      })),
    ),
  );
}
console.log("Offline reference tables and colour engine ready.");
