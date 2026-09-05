"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SoundControl from "./SoundControl";
import styles from "./HDRLuminanceControls.module.css";
import { clamp01, grayFill, hdrBoxShadow } from "@/lib/hdrGlow";
import { useUISFXPlayer } from "@/lib/useUISFXPlayer";

type FieldKey =
  | "p3r"
  | "p3g"
  | "p3b"
  | "glowOpacity"
  | "glowInner"
  | "glowMid"
  | "glowOuter"
  | "dotSize"
  | "containerSize"
  | "containerRadius";

type FieldConfig = {
  key: FieldKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: "ratio" | "px";
};

type FieldGroup = {
  legend: string;
  fullWidth?: boolean;
  fields: FieldConfig[];
};

const initialValues: Record<FieldKey, number> = {
  p3r: 1,
  p3g: 1,
  p3b: 1,
  glowOpacity: 0.6,
  glowInner: 4,
  glowMid: 12,
  glowOuter: 24,
  dotSize: 14,
  containerSize: 96,
  containerRadius: 12,
};

const groups: FieldGroup[] = [
  {
    legend: "P3 Channels",
    fields: [
      { key: "p3r", label: "Red", min: 0, max: 1.5, step: 0.01, unit: "ratio" },
      { key: "p3g", label: "Green", min: 0, max: 1.5, step: 0.01, unit: "ratio" },
      { key: "p3b", label: "Blue", min: 0, max: 1.5, step: 0.01, unit: "ratio" },
      { key: "glowOpacity", label: "Glow α", min: 0, max: 1, step: 0.01, unit: "ratio" },
    ],
  },
  {
    legend: "Glow Spread",
    fields: [
      { key: "glowInner", label: "Inner", min: 0, max: 20, step: 0.5, unit: "px" },
      { key: "glowMid", label: "Mid", min: 0, max: 40, step: 1, unit: "px" },
      { key: "glowOuter", label: "Outer", min: 0, max: 80, step: 1, unit: "px" },
    ],
  },
  {
    legend: "Geometry",
    fullWidth: true,
    fields: [
      { key: "dotSize", label: "Dot size", min: 2, max: 32, step: 1, unit: "px" },
      { key: "containerSize", label: "Spacing", min: 32, max: 200, step: 2, unit: "px" },
      { key: "containerRadius", label: "Stage radius", min: 0, max: 50, step: 1, unit: "px" },
    ],
  },
];

function formatValue(unit: FieldConfig["unit"], value: number) {
  return unit === "ratio" ? value.toFixed(2) : `${value}px`;
}

function buildCss(v: Record<FieldKey, number>) {
  const r = v.p3r.toFixed(2);
  const g = v.p3g.toFixed(2);
  const b = v.p3b.toFixed(2);
  const o = v.glowOpacity.toFixed(2);
  const midOpacity = (v.glowOpacity * 0.5).toFixed(2);
  const outerOpacity = (v.glowOpacity * 0.15).toFixed(2);
  const innerSpread = (v.glowInner * 0.25).toFixed(1);
  const midSpread = (v.glowMid * 0.33).toFixed(1);
  const outerSpread = (v.glowOuter * 0.33).toFixed(1);

  return `.dot { width: ${v.dotSize}px; height: ${v.dotSize}px; border-radius: 50%; background: #fff; }
@media (dynamic-range: high) {
  .dot {
    background: color(display-p3 ${r} ${g} ${b});
    box-shadow:
      0 0 ${v.glowInner}px ${innerSpread}px color(display-p3 ${r} ${g} ${b} / ${o}),
      0 0 ${v.glowMid}px ${midSpread}px color(display-p3 ${r} ${g} ${b} / ${midOpacity}),
      0 0 ${v.glowOuter}px ${outerSpread}px color(display-p3 ${r} ${g} ${b} / ${outerOpacity});
  }
}`;
}

// Pyramid layout: rows of 1, 2, 3, 4 nodes (top to bottom), each node
// positioned in spacing-units relative to the pyramid's own center.
const PYRAMID_ROWS = [1, 2, 3, 4];
const PYRAMID = PYRAMID_ROWS.flatMap((count, row) =>
  Array.from({ length: count }, (_, i) => ({
    ux: i - (count - 1) / 2,
    uy: row,
  })),
);
const ROW_HEIGHT_RATIO = 0.88;

const INFLUENCE_RADIUS = 150;
const EASE = 0.08;
const BASELINE_BRIGHTNESS = 0.16;
const ACTIVATE_T = 0.55;
const DEACTIVATE_T = 0.4;

export default function HDRLuminanceControls() {
  const [values, setValues] = useState(initialValues);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );

  const stageRef = useRef<HTMLDivElement>(null);
  const nodeElRefs = useRef<(HTMLDivElement | null)[]>([]);
  const nodesRef = useRef(
    PYRAMID.map((p) => ({
      ...p,
      brightness: BASELINE_BRIGHTNESS,
      active: false,
    })),
  );
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const stageSizeRef = useRef({ width: 0, height: 0 });
  const valuesRef = useRef(values);
  const reducedMotionRef = useRef(false);
  const hdrSupportedRef = useRef(false);

  const { playerRef, pack, setPack, enabled, setEnabled } = useUISFXPlayer();

  const generatedCss = useMemo(() => buildCss(values), [values]);

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = motionQuery.matches;
    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches;
    };
    motionQuery.addEventListener("change", handleMotionChange);

    hdrSupportedRef.current = window.matchMedia(
      "(dynamic-range: high)",
    ).matches;

    function resize() {
      const rect = stage!.getBoundingClientRect();
      stageSizeRef.current = { width: rect.width, height: rect.height };
    }
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);

    function handlePointerMove(event: PointerEvent) {
      const rect = stage!.getBoundingClientRect();
      pointerRef.current = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
    }
    function handlePointerLeave() {
      pointerRef.current = null;
    }
    stage.addEventListener("pointermove", handlePointerMove);
    stage.addEventListener("pointerleave", handlePointerLeave);

    // Audio must be unlocked from within a trusted user gesture.
    function handlePointerDown() {
      void playerRef.current?.unlock();
    }
    stage.addEventListener("pointerdown", handlePointerDown, { once: true });

    let frameId: number;

    function draw() {
      const { width, height } = stageSizeRef.current;
      const v = valuesRef.current;
      const pointer = reducedMotionRef.current ? null : pointerRef.current;
      const spacing = v.containerSize;
      const rowHeight = spacing * ROW_HEIGHT_RATIO;
      const totalHeight = (PYRAMID_ROWS.length - 1) * rowHeight;
      const originX = width / 2;
      const originY = height / 2 - totalHeight / 2;

      nodesRef.current.forEach((node, index) => {
        const cx = originX + node.ux * spacing;
        const cy = originY + node.uy * rowHeight;

        let target = BASELINE_BRIGHTNESS;
        if (pointer) {
          const dx = cx - pointer.x;
          const dy = cy - pointer.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < INFLUENCE_RADIUS) {
            target =
              BASELINE_BRIGHTNESS +
              (1 - BASELINE_BRIGHTNESS) * (1 - dist / INFLUENCE_RADIUS);
          }
        }
        node.brightness += (target - node.brightness) * EASE;
        const t = clamp01(
          (node.brightness - BASELINE_BRIGHTNESS) / (1 - BASELINE_BRIGHTNESS),
        );

        if (!node.active && t > ACTIVATE_T) {
          node.active = true;
          playerRef.current?.play("hover");
        } else if (node.active && t < DEACTIVATE_T) {
          node.active = false;
        }

        const el = nodeElRefs.current[index];
        if (!el) return;

        el.style.left = `${cx}px`;
        el.style.top = `${cy}px`;
        el.style.width = `${v.dotSize}px`;
        el.style.height = `${v.dotSize}px`;
        el.style.background = grayFill(t);

        if (hdrSupportedRef.current && t > 0.02) {
          el.style.boxShadow = hdrBoxShadow(
            t,
            v.glowOpacity,
            v.glowInner,
            v.glowMid,
            v.glowOuter,
            { r: v.p3r, g: v.p3g, b: v.p3b },
          );
        } else {
          el.style.boxShadow = "none";
        }
      });

      frameId = requestAnimationFrame(draw);
    }

    frameId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      stage.removeEventListener("pointermove", handlePointerMove);
      stage.removeEventListener("pointerleave", handlePointerLeave);
      stage.removeEventListener("pointerdown", handlePointerDown);
      motionQuery.removeEventListener("change", handleMotionChange);
    };
  }, [playerRef]);

  function setField(key: FieldKey, raw: string) {
    setValues((prev) => ({ ...prev, [key]: parseFloat(raw) }));
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(generatedCss);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    } finally {
      setTimeout(() => setCopyState("idle"), 1500);
    }
  }

  return (
    <div className={styles.panel}>
      <h2 className={styles.title}>HDR Luminance Controls</h2>
      <p className={styles.subtitle}>
        Move the pointer across the grid — nearby nodes catch Display P3
        luminance and glow on HDR-capable screens. Tune the channels and
        spread below, then copy the generated CSS.
      </p>

      <div className={styles.toolbar}>
        <SoundControl
          enabled={enabled}
          onEnabledChange={setEnabled}
          pack={pack}
          onPackChange={setPack}
        />
      </div>

      <div
        className={styles.stage}
        style={{ borderRadius: `${values.containerRadius}px` }}
        ref={stageRef}
      >
        {PYRAMID.map((_, index) => (
          <div
            key={index}
            className={styles.node}
            ref={(el) => {
              nodeElRefs.current[index] = el;
            }}
            aria-hidden="true"
          />
        ))}
      </div>

      <div className={styles.controls}>
        {groups.map((group) => (
          <fieldset
            key={group.legend}
            className={`${styles.controlGroup} ${group.fullWidth ? styles.fullWidth : ""}`}
          >
            <legend className={styles.visuallyHidden}>{group.legend}</legend>
            <div className={styles.groupLabel} aria-hidden="true">
              {group.legend}
            </div>
            {group.fields.map((field) => (
              <div className={styles.sliderRow} key={field.key}>
                <label htmlFor={field.key} className={styles.sliderLabel}>
                  {field.label}
                </label>
                <input
                  type="range"
                  className={styles.slider}
                  id={field.key}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={values[field.key]}
                  onChange={(e) => setField(field.key, e.target.value)}
                  aria-describedby={`${field.key}-val`}
                />
                <output
                  htmlFor={field.key}
                  id={`${field.key}-val`}
                  className={styles.sliderValue}
                >
                  {formatValue(field.unit, values[field.key])}
                </output>
              </div>
            ))}
          </fieldset>
        ))}
      </div>

      <section className={styles.output} aria-labelledby="css-output-heading">
        <div className={styles.outputHeader}>
          <h2 id="css-output-heading">Generated CSS</h2>
          <button
            type="button"
            className={styles.copyBtn}
            onClick={handleCopy}
            aria-live="polite"
          >
            {copyState === "copied"
              ? "Copied"
              : copyState === "failed"
                ? "Copy failed"
                : "Copy"}
          </button>
        </div>
        <pre className={styles.codeBlock}>
          <code>{generatedCss}</code>
        </pre>
      </section>
    </div>
  );
}
