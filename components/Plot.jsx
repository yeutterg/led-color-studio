"use client";
import { useEffect, useRef, useState } from "react";
import { Code2, Download, Check, Braces, ImageDown } from "lucide-react";
import { renderChart } from "../public/chart.js";
export function download(name, contents, type = "application/json") {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export default function Plot({
  title,
  subtitle,
  spec,
  dark,
  small = false,
  action,
}) {
  const ref = useRef(null),
    menuRef = useRef(null),
    [copied, setCopied] = useState(""),
    [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target))
        setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  useEffect(() => {
    if (!ref.current) return;
    const element = ref.current;
    const paint = () => renderChart(element, { ...spec, title }, dark);
    paint();
    const ob = new ResizeObserver(paint);
    ob.observe(element);
    return () => ob.disconnect();
  }, [spec, title, dark]);
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  function svgText() {
    const clone = ref.current.cloneNode(true);
    const box = ref.current.viewBox.baseVal;
    clone.setAttribute("width", box.width);
    clone.setAttribute("height", box.height);
    return new XMLSerializer().serializeToString(clone);
  }
  async function png() {
    setOpen(false);
    const img = new Image(),
      url = URL.createObjectURL(
        new Blob([svgText()], { type: "image/svg+xml" }),
      );
    try {
      img.src = url;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width * 2;
      canvas.height = img.height * 2;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = dark ? "#151518" : "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob) download(slug + ".png", blob, "image/png");
      }, "image/png");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  async function copy(embed = false) {
    try {
      const source = await (await fetch("/chart.js")).text();
      let script =
        source +
        '\n// In a module script, load the chart JSON exported separately.\nconst spec = await (await fetch("./' +
        slug +
        '.json")).json();\nconst svg = document.querySelector("svg");\nrenderChart(svg, spec, ' +
        dark +
        ");\n";
      if (embed === true)
        script =
          source +
          "\nconst spec = " +
          JSON.stringify({ ...spec, title }) +
          ';\nrenderChart(document.querySelector("svg"), spec, ' +
          dark +
          ");\n";
      await navigator.clipboard.writeText(script);
      setOpen(false);
      setCopied("Copied");
    } catch {
      setCopied("Clipboard unavailable");
    }
    setTimeout(() => setCopied(""), 2000);
  }
  return (
    <section className={"panel plot " + (small ? "small" : "")}>
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <div className="actions" ref={menuRef}>
          {action}
          {!small && (
            <button
              onClick={copy}
              title="Copy standalone JavaScript; export the data separately"
            >
              {copied ? <Check size={14} /> : <Code2 size={14} />}{" "}
              {copied || "Copy JS"}
            </button>
          )}
          <button
            aria-label={"Export " + title}
            onClick={() => setOpen(!open)}
            className="icon"
          >
            <Download size={15} />
          </button>
          {open && (
            <div className="menu">
              <button
                onClick={() => {
                  download(slug + ".json", JSON.stringify({ ...spec, title }));
                  setOpen(false);
                }}
              >
                <Braces size={14} />
                Chart data
              </button>
              <button
                onClick={() => {
                  download(slug + ".svg", svgText(), "image/svg+xml");
                  setOpen(false);
                }}
              >
                <ImageDown size={14} />
                SVG
              </button>
              <button onClick={png}>
                <ImageDown size={14} />
                PNG
              </button>
              <button
                onClick={() => {
                  setOpen(false);
                  setTimeout(() => window.print(), 50);
                }}
              >
                Print / PDF
              </button>
              <button onClick={() => copy(false)}>
                <Code2 size={14} />
                Copy JS
              </button>
              <button onClick={() => copy(true)}>
                <Code2 size={14} />
                Copy JS with data
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="legend">
        {spec.series
          .filter((s) => s.legend !== false)
          .map((s, i) => (
            <span key={i}>
              <i
                style={{
                  background: s.color === "ink" ? "var(--fg)" : s.color,
                }}
              />
              {s.name}
            </span>
          ))}
      </div>
      <svg className="chart" ref={ref} style={{ height: spec.height || 245 }} />
      <div className="axis">{spec.xLabel}</div>
    </section>
  );
}
