/** Render a portable, responsive SVG chart. Each series contains [x,y] pairs. */
export function renderChart(svg, spec, dark = false) {
  const NS = "http://www.w3.org/2000/svg";
  const ink = dark ? "#f4f4f5" : "#18181b",
    muted = dark ? "#b3b3bd" : "#5a5b64",
    grid = dark ? "#33343b" : "#e1e2e7",
    bg = dark ? "#151518" : "#fff";
  const add = (tag, attrs = {}, parent = svg) => {
    const el = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    parent.appendChild(el);
    return el;
  };
  const text = (x, y, value, attrs = {}, parent = svg) => {
    let e = add(
      "text",
      {
        x,
        y,
        fill: muted,
        "font-size": 11,
        "font-family": "ui-monospace, monospace",
        ...attrs,
      },
      parent,
    );
    e.textContent = value;
    return e;
  };
  svg.replaceChildren();
  const width = Math.max(280, svg.clientWidth || 760),
    height = spec.height || 245;
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  svg.setAttribute("xmlns", NS);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", spec.title || "Analysis chart");
  svg.style.background = bg;
  const pad = { l: (spec.yDecimals ?? 0) >= 4 ? 62 : 52, r: 16, t: 14, b: 33 },
    w = width - pad.l - pad.r,
    h = height - pad.t - pad.b;
  const all = spec.series
    .flatMap((s) => s.data)
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!all.length) {
    text(
      width / 2,
      height / 2,
      spec.empty || "No samples at this operating point",
      { "text-anchor": "middle" },
    );
    return;
  }
  function extent(j) {
    let a = Infinity,
      b = -Infinity;
    for (const p of all) {
      a = Math.min(a, p[j]);
      b = Math.max(b, p[j]);
    }
    return [a, b];
  }
  const xd = [...(spec.xDomain || extent(0))],
    yd = [...(spec.yDomain || extent(1))];
  if (spec.equalScale) {
    const scale = Math.max((xd[1] - xd[0]) / w, (yd[1] - yd[0]) / h);
    const xc = (xd[0] + xd[1]) / 2,
      yc = (yd[0] + yd[1]) / 2;
    xd[0] = xc - (w * scale) / 2;
    xd[1] = xc + (w * scale) / 2;
    yd[0] = yc - (h * scale) / 2;
    yd[1] = yc + (h * scale) / 2;
  }
  const xx = (x) => pad.l + ((x - xd[0]) / (xd[1] - xd[0] || 1)) * w,
    yy = (y) => pad.t + h - ((y - yd[0]) / (yd[1] - yd[0] || 1)) * h;
  const fmt = (v, p) =>
    Math.abs(v) < 1e-12
      ? "0"
      : p != null
        ? v.toFixed(p)
        : Number(v.toPrecision(4)).toLocaleString("en-US", {
            maximumFractionDigits: 4,
          });
  const uid = "c" + Math.random().toString(36).slice(2, 10),
    defs = add("defs");
  const clip = add("clipPath", { id: uid + "clip" }, defs);
  add("rect", { x: pad.l, y: pad.t - 3, width: w, height: h + 6 }, clip);
  function grad(key, stops, vertical) {
    let e = add(
      "linearGradient",
      {
        id: uid + key,
        x1: "0%",
        x2: vertical ? "0%" : "100%",
        y1: "0%",
        y2: vertical ? "100%" : "0%",
      },
      defs,
    );
    stops.forEach(([offset, color, opacity]) =>
      add(
        "stop",
        { offset, "stop-color": color, "stop-opacity": opacity ?? 1 },
        e,
      ),
    );
    return "url(#" + uid + key + ")";
  }
  const counts = width < 500 ? 4 : 7;
  function ticks(d, n) {
    const raw = (d[1] - d[0]) / n;
    if (!(raw > 0)) return [d[0]];
    const p = 10 ** Math.floor(Math.log10(raw)),
      r = raw / p,
      step = (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * p;
    return Array.from(
      {
        length: Math.floor(
          (d[1] - Math.ceil(d[0] / step) * step) / step + 1.00001,
        ),
      },
      (_, i) => (Math.ceil(d[0] / step) + i) * step,
    );
  }
  for (const y of spec.yTicks || ticks(yd, 4)) {
    const sy = yy(y);
    add("line", {
      x1: pad.l,
      x2: width - pad.r,
      y1: sy,
      y2: sy,
      stroke: grid,
      "stroke-dasharray": "3 5",
    });
    text(pad.l - 9, sy + 4, fmt(y, spec.yDecimals), { "text-anchor": "end" });
  }
  const xTicks = spec.xTicks || ticks(xd, counts);
  xTicks.forEach((x, idx) =>
    text(
      xx(x),
      height - 10,
      spec.xTickLabels?.[idx] ?? fmt(x, spec.xDecimals),
      { "text-anchor": "middle" },
    ),
  );
  const layer = add("g", { "clip-path": "url(#" + uid + "clip)" });
  spec.series.forEach((s, i) => {
    const data = s.data.filter((p) => p.every(Number.isFinite)),
      c = s.color === "ink" ? ink : s.color || ink;
    if (!data.length) return;
    const path = data
      .map(
        ([x, y], j) =>
          (j ? "L" : "M") + xx(x).toFixed(2) + " " + yy(y).toFixed(2),
      )
      .join(" ");
    if (s.area) {
      let fill =
        s.area === "spectrum"
          ? grad(
              "rainbow",
              [
                [0, "#7749df"],
                [0.16, "#5642ff"],
                [0.22, "#2487ff"],
                [0.31, "#00d9e9"],
                [0.4, "#22dc69"],
                [0.49, "#a9ea32"],
                [0.57, "#ffdb32"],
                [0.66, "#ff8b3a"],
                [0.77, "#f6414b"],
                [1, "#ad2c55"],
              ],
              false,
            )
          : grad(
              "a" + i,
              [
                [0, c, 0.35],
                [1, c, 0.02],
              ],
              true,
            );
      const area =
        path +
        " L" +
        xx(data.at(-1)[0]) +
        " " +
        yy(yd[0]) +
        " L" +
        xx(data[0][0]) +
        " " +
        yy(yd[0]) +
        "Z";
      add("path", { d: area, fill }, layer);
      if (s.area === "spectrum")
        add(
          "path",
          {
            d: area,
            fill: grad(
              "fade",
              [
                [0, bg, 0.06],
                [0.55, bg, 0.15],
                [1, bg, 0.76],
              ],
              true,
            ),
          },
          layer,
        );
    }
    if (s.type === "bar") {
      const bw = Math.max(2, Math.min(30, (w / (data.length + 1)) * 0.58));
      data.forEach(([x, y], k) =>
        add(
          "rect",
          {
            x: xx(x) - bw / 2,
            y: Math.min(yy(0), yy(y)),
            width: bw,
            height: Math.max(0.5, Math.abs(yy(y) - yy(0))),
            rx: 2.5,
            fill: s.colors?.[k] || c,
          },
          layer,
        ),
      );
    } else if (s.type === "dot")
      data.forEach(([x, y]) =>
        add(
          "circle",
          {
            cx: xx(x),
            cy: yy(y),
            r: 4.5,
            fill: c,
            stroke: bg,
            "stroke-width": 1.6,
          },
          layer,
        ),
      );
    else
      add(
        "path",
        {
          d: path,
          fill: s.fill || "none",
          stroke: c,
          "stroke-width": s.weight || 2,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "stroke-dasharray": s.dash || "none",
        },
        layer,
      );
  });
  const overlay = add("g", { "pointer-events": "none" });
  function inspect(ev) {
    overlay.replaceChildren();
    const box = svg.getBoundingClientRect(),
      px = ((ev.clientX - box.left) * width) / box.width,
      py = ((ev.clientY - box.top) * height) / box.height;
    if (px < pad.l || px > width - pad.r || py < pad.t || py > pad.t + h)
      return;
    const hoverable = spec.series.filter(
      (s) => s.hover !== false && s.data.length,
    );
    if (!hoverable.length) return;
    if (spec.hoverMode === "nearest") {
      let best = null,
        bestDist = Infinity;
      for (const s of hoverable) {
        for (const p of s.data) {
          if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
          const d = Math.hypot(xx(p[0]) - px, yy(p[1]) - py);
          if (d < bestDist) {
            bestDist = d;
            best = { s, p };
          }
        }
      }
      if (!best || bestDist > 48) return;
      const cx = xx(best.p[0]),
        cy = yy(best.p[1]),
        c = best.s.color === "ink" ? ink : best.s.color;
      add(
        "circle",
        {
          cx,
          cy,
          r: 7.5,
          fill: "none",
          stroke: c,
          "stroke-width": 1.6,
          "stroke-dasharray": "2 2",
        },
        overlay,
      );
      const tw = Math.min(220, w - 10),
        tx = Math.max(3, Math.min(cx + 12, width - tw - 6)),
        ty = Math.max(pad.t + 4, Math.min(cy - 22, pad.t + h - 48));
      add(
        "rect",
        {
          x: tx,
          y: ty,
          width: tw,
          height: 44,
          rx: 7,
          fill: bg,
          stroke: grid,
        },
        overlay,
      );
      add(
        "rect",
        { x: tx + 10, y: ty + 11, width: 7, height: 7, rx: 2, fill: c },
        overlay,
      );
      text(
        tx + 22,
        ty + 18,
        best.s.name.length > 22 ? best.s.name.slice(0, 21) + "…" : best.s.name,
        { fill: ink, "font-weight": 650 },
        overlay,
      );
      text(
        tx + 10,
        ty + 34,
        fmt(best.p[0], 4) + ", " + fmt(best.p[1], 4),
        {},
        overlay,
      );
      return;
    }
    const target = xd[0] + ((px - pad.l) / w) * (xd[1] - xd[0]);
    const items = hoverable.slice(0, 8).map((s) => ({
      s,
      p: s.data.reduce((a, b) =>
        Math.abs(b[0] - target) < Math.abs(a[0] - target) ? b : a,
      ),
    }));
    const x = xx(items[0].p[0]);
    add(
      "line",
      {
        x1: x,
        x2: x,
        y1: pad.t,
        y2: pad.t + h,
        stroke: muted,
        "stroke-dasharray": "3 4",
      },
      overlay,
    );
    const tw = Math.min(238, w - 10),
      tx = Math.max(3, Math.min(x + 12, width - tw - 6)),
      ty = pad.t + 8;
    add(
      "rect",
      {
        x: tx,
        y: ty,
        width: tw,
        height: 32 + items.length * 19,
        rx: 7,
        fill: bg,
        stroke: grid,
      },
      overlay,
    );
    const tickIdx = spec.xTickLabels
      ? xTicks.findIndex((t) => Math.abs(t - items[0].p[0]) < 1e-6)
      : -1;
    const header =
      tickIdx >= 0
        ? spec.xTickLabels[tickIdx]
        : fmt(items[0].p[0]) + (spec.xUnit ? " " + spec.xUnit : "");
    text(tx + 10, ty + 18, header, { fill: ink, "font-weight": 650 }, overlay);
    items.forEach(({ s, p }, i) => {
      let y = ty + 38 + i * 19,
        c = s.color === "ink" ? ink : s.color;
      add(
        "rect",
        { x: tx + 10, y: y - 8, width: 7, height: 7, rx: 2, fill: c },
        overlay,
      );
      text(
        tx + 23,
        y,
        s.name.length > 18 ? s.name.slice(0, 17) + "…" : s.name,
        {},
        overlay,
      );
      text(
        tx + tw - 9,
        y,
        fmt(p[1]),
        { fill: ink, "text-anchor": "end" },
        overlay,
      );
    });
  }
  svg.onpointermove = inspect;
  svg.onpointerleave = () => overlay.replaceChildren();
}
