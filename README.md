# LED Color Studio

A local Next.js workbench for mixing LED spectra, exploring bin variation and sizing constant-current outputs. Adjust a channel directly or move the target CCT slider to solve for the closest achievable blackbody chromaticity at a requested luminous flux.

## Run locally

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). For a production build, run `npm run build` followed by `npm start`. Run the numerical reference checks with `npm test`. For the isolated UI smoke test, run `npx playwright install chromium` and `npm run test:ui`.

Installation downloads pinned observer, test-sample and reference-illuminant tables and prepares the local WebAssembly color engine. The workbench runs offline after installation. It binds to the loopback interface and reads group files on demand. The included reference bench generates illustrative spectra from analytic functions.

## The workbench

| View            | Measurements and controls                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spectral mixer  | Channel intensity, composite and component spectra, luminous flux, CCT, signed Duv, CRI samples, TM-30 fidelity, gamut and hue-bin shifts                                                                           |
| Target CCT      | Constrained mixing, achieved white point, luminous shortfall, bin combination ranking and Duv tracking across requested temperatures                                                                                |
| Color & bins    | Fixture detail or full spectral locus in CIE 1931 xy and 1976 u′v′, emitter gamut, profile tolerance ellipses and scalable historical MacAdam ellipses                                                              |
| Visual response | S-, M- and L-cone, rod and melanopsin sensitivities, CIE S 026 daylight efficacy ratios and equivalent daylight illuminances, legacy M/P and melanopic ratios                                                       |
| Driver          | Per-string current, series and parallel wiring, aggregate output current, modeled Vf range, supply headroom, LED power, efficiency and package power checks                                                         |
| Flicker         | PWM or analog dimming, phase and ripple controls, optical capture import, waveform, frequency spectrum, modulation percentage, flicker index, IEEE 1789 reference curves and engineering estimates of SVM and PstLM |

Save a snapshot to overlay its normalized spectrum. Every chart supports portable SVG, PNG and chart JSON. **Copy JS** produces a standalone ES module that loads the exported chart JSON. For a self-contained module, choose **Export → Copy JS with data**. Mount either in a page containing an empty `<svg>` element. **SPD CSV** saves modeled mixed radiant flux per nanometer. Browser print supports PDF.

## Private emitter groups

Select a group using the workspace title or **Library**. The default directory on macOS is `~/Library/Application Support/LED Color Studio/groups/`. On any platform, set `LED_STUDIO_GROUPS` to an absolute directory before starting the server to choose your own location. Keep product PDFs, digitized charts, project exports and measured spectra in a directory outside your checkout.

Studio loads one UTF-8 JSON object per group file. Library imports and snapshots persist in this browser. Use **Save project** for a portable copy including settings. **Edit group profile** creates a local variant. To extract a datasheet in chat, ask for a group JSON with each value’s page, figure, operating conditions and measurement or tracing method in the source fields. Save the resulting JSON in the group directory and refresh Studio.

| Field                                    | Meaning                                                                                                                                                                                                                                                                                  |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Group `id`, `name`, `source`, `channels` | Stable identifier, display name, provenance and one to eight independently driven channels                                                                                                                                                                                               |
| Channel `name`, `spd` or `xy`            | Spectrum as numeric wavelength/power pairs or chromaticity as a two-value array                                                                                                                                                                                                          |
| `lumens`, `testMa`, `maxMa`, `vf`        | Per-emitter test flux, test current and modeled current limit in mA, and nominal forward voltage in volts                                                                                                                                                                                |
| `series`, `parallel`                     | Initial series emitters per string and parallel strings on this driver output                                                                                                                                                                                                            |
| Optional `bins`                          | Array of objects with a name, xy coordinates, and optional bin-specific lumens and spectrum                                                                                                                                                                                              |
| Optional `ellipse`                       | Center x and y, semiaxes a and b in xy units, counterclockwise angle in degrees                                                                                                                                                                                                          |
| Optional calibration                     | `vfMin`, `vfMax`, test temperature `temp`, `vfTempCoefficient` in V/°C and fractional `fluxTempCoefficient` per °C. `tempRange` limits interpolation. `fluxCurve` is a list of current and flux ratios relative to the test point. `vfCurve` accepts current (mA) and voltage (V) pairs. |
| Optional package data                    | `packageLimitW`, optional two-point `packagePowerCurve` with temperature and watts, per-channel `diesPerPackage`, and named `binScenarios` with one representative bin per channel                                                                                                       |

For a working starting profile, open the analytic reference bench and choose **Library → Save project**. The local file loader accepts the group object itself. Library file import also accepts the exported project wrapper.

Two-column CSV, TSV, TXT, XLSX and UPRtek tab-delimited meter exports (including files with an XLS suffix) are supported. The first column contains wavelengths in nm, the second contains nonnegative spectral power. Mixed grids are linearly interpolated onto 380–780 nm at 1 nm for integration. A relative SPD import starts with provisional calibration of 100 lm at 100 mA. Edit the group to enter actual optical and electrical data.

## Reading a result

- The target solver projects the requested Planckian point onto the attainable gamut in CIE 1960 uv at the requested flux, subject to channel output limits. Infeasible targets return the closest achievable point. Increasing the flux can shrink the reachable color range.
- Optical output derives from the supplied test lumens and spectrum. A bin with only xy coordinates changes chromaticity. Its displayed spectral shape uses the nominal emitter profile. Rendition and receptor results require full spectral coverage for every illuminated channel and a compatible spectrum for the selected bin.
- CRI uses CIE R1–R14 and the JIS R15 extension. Ra averages R1–R8. An instrument-reported R16 can be displayed in **Meter report**. The 16 TM-30 bins describe local fidelity, hue and chroma. CIE S 026 EDI uses the at-eye illuminance entered in the visual response view.
- Electrical estimates assume balanced parallel strings. The driver table reports aggregate channel current. A datasheet’s single-color current limit and a package’s simultaneous power limit can both apply. Voltage uses the calibrated test point and supplied current and thermal curves. Analog setpoints invert the available flux curve. Current-to-flux scaling defaults to linear. Spectral shifts with current, temperature and aging require additional measurements.
- Multi-channel PWM simulation assumes a common carrier and user-selected relative phases. Capture CSV uses uniformly spaced seconds and nonnegative linear optical units. SVM uses harmonics through 2 kHz; imported spectra use up to the first two seconds. PstLM processes the supplied capture (at least 180 s at 2 kHz) or 180 s of the stationary simulated waveform. Use calibrated optical measurements for hardware acceptance.
- Listed bin combinations are enumerated up to 8,192 combinations. Ellipse boundary mode samples the four principal-axis endpoints per emitter. Manufacturer-approved package scenarios can be entered explicitly. Samples illustrate tolerance effects, and measured bin SPDs improve the estimate.

## Sources

The renderer and mixer run locally in JavaScript. Observer, alpha-opic, daylight and reflectance tables are prepared from [LuxPy](https://github.com/ksmet1977/luxpy). Legacy melanopic weighting follows [Beautiful Photometry](https://github.com/yeutterg/beautiful-photometry). Historical discrimination ellipses come from [Colour](https://github.com/colour-science/colour). TM-30 measures use [colorimetry](https://github.com/harbik/colorimetry). The temporal views extend the workflows in [Beautiful Flicker](https://github.com/yeutterg/beautiful-flicker).

The SVM and light flickermeter implementations draw on the published MATLAB implementations by Pierre Beeckman and colleagues. Their BSD notices are retained in `THIRD-PARTY/`. The install script keeps the Colour and colorimetry notices with the locally prepared runtime assets.
