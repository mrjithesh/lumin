"use client";

import { useEffect, useRef, useState } from "react";
import SoundControl from "./SoundControl";
import styles from "./RainAnimation.module.css";
import { useUISFXPlayer } from "@/lib/useUISFXPlayer";

type Drop = {
  x: number;
  y: number;
  vy: number;
  length: number;
  width: number;
  alpha: number;
};

type Splash = {
  x: number;
  age: number;
  duration: number;
};

type FieldKey = "density" | "fallSpeed" | "dropLength";

const initialValues: Record<FieldKey, number> = {
  density: 3,
  fallSpeed: 1,
  dropLength: 28,
};

const fields: {
  key: FieldKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: "count" | "ratio" | "px";
}[] = [
  { key: "density", label: "Density", min: 1, max: 8, step: 1, unit: "count" },
  { key: "fallSpeed", label: "Fall speed", min: 0.5, max: 3, step: 0.1, unit: "ratio" },
  { key: "dropLength", label: "Drop length", min: 12, max: 60, step: 2, unit: "px" },
];

function formatValue(unit: (typeof fields)[number]["unit"], value: number) {
  if (unit === "ratio") return `${value.toFixed(1)}x`;
  if (unit === "px") return `${value}px`;
  return `${value}`;
}

const DRAG_ZONE_FRACTION = 0.18;
const MAX_DROPS = 240;
const MAX_SPLASHES = 60;
const SPLASH_DURATION = 0.4;
const MAX_DT = 0.05;

function clamp01(x: number) {
  return Math.min(1, Math.max(0, x));
}

export default function RainAnimation() {
  const [values, setValues] = useState(initialValues);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragZoneRef = useRef<HTMLDivElement>(null);
  const dropsRef = useRef<Drop[]>([]);
  const splashesRef = useRef<Splash[]>([]);
  const sizeRef = useRef({ width: 0, height: 0 });
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const pointerDownRef = useRef(false);
  const spawnAccumulatorRef = useRef(0);
  const dragZoneOpacityRef = useRef(0.12);
  const reducedMotionRef = useRef(false);
  const hdrSupportedRef = useRef(false);
  const valuesRef = useRef(values);

  const { playerRef, pack, setPack, enabled, setEnabled } = useUISFXPlayer();

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext(
      "2d",
      window.matchMedia("(dynamic-range: high)").matches
        ? { colorSpace: "display-p3" }
        : undefined,
    );
    if (!stage || !canvas || !ctx) return;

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
      const dpr = window.devicePixelRatio || 1;
      canvas!.width = rect.width * dpr;
      canvas!.height = rect.height * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      sizeRef.current = { width: rect.width, height: rect.height };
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
    function handlePointerDown(event: PointerEvent) {
      pointerDownRef.current = true;
      handlePointerMove(event);
      void playerRef.current?.unlock();
    }
    function handlePointerUp() {
      pointerDownRef.current = false;
    }
    function handlePointerLeave() {
      pointerRef.current = null;
    }
    stage.addEventListener("pointerdown", handlePointerDown);
    stage.addEventListener("pointermove", handlePointerMove);
    stage.addEventListener("pointerleave", handlePointerLeave);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);

    let frameId: number;
    let lastTime = performance.now();

    function draw(now: number) {
      const dt = Math.min(MAX_DT, (now - lastTime) / 1000);
      lastTime = now;

      const v = valuesRef.current;
      const { width, height } = sizeRef.current;
      ctx!.clearRect(0, 0, width, height);

      const reduced = reducedMotionRef.current;
      const pointer = reduced ? null : pointerRef.current;
      const dragZoneHeight = height * DRAG_ZONE_FRACTION;
      const dragging =
        !reduced &&
        pointerDownRef.current &&
        !!pointer &&
        pointer.y < dragZoneHeight;

      const dragZone = dragZoneRef.current;
      if (dragZone) {
        const target = dragging ? 0.9 : 0.12;
        dragZoneOpacityRef.current +=
          (target - dragZoneOpacityRef.current) * dt * 6;
        dragZone.style.opacity = dragZoneOpacityRef.current.toFixed(3);
      }

      // Spawn new drops while dragging inside the top zone.
      if (dragging && pointer) {
        spawnAccumulatorRef.current += dt * v.density * 14;
        while (spawnAccumulatorRef.current >= 1) {
          spawnAccumulatorRef.current -= 1;
          if (dropsRef.current.length < MAX_DROPS) {
            dropsRef.current.push({
              x: pointer.x + (Math.random() - 0.5) * 24,
              y: pointer.y,
              vy: height * (0.35 + Math.random() * 0.25) * v.fallSpeed,
              length: v.dropLength * (0.7 + Math.random() * 0.6),
              width: 1.2 + Math.random() * 1.2,
              alpha: 0.5 + Math.random() * 0.4,
            });
          }
        }
      } else {
        spawnAccumulatorRef.current = 0;
      }

      const gravity = height * 0.9 * v.fallSpeed;
      const hdrOn = hdrSupportedRef.current;

      dropsRef.current = dropsRef.current.filter((drop) => {
        if (!reduced) {
          drop.vy += gravity * dt;
          drop.y += drop.vy * dt;
        }

        if (drop.y - drop.length > height) {
          if (splashesRef.current.length < MAX_SPLASHES) {
            splashesRef.current.push({
              x: drop.x,
              age: 0,
              duration: SPLASH_DURATION,
            });
            playerRef.current?.play("drop", {
              cooldownMs: 90,
              retrigger: "ignore",
            });
          }
          return false;
        }

        const gradient = ctx!.createLinearGradient(
          drop.x,
          drop.y - drop.length,
          drop.x,
          drop.y,
        );
        const color = hdrOn
          ? `color(display-p3 1 1 1 / ${drop.alpha.toFixed(2)})`
          : `rgba(255, 255, 255, ${drop.alpha.toFixed(2)})`;
        gradient.addColorStop(0, hdrOn ? "color(display-p3 1 1 1 / 0)" : "rgba(255,255,255,0)");
        gradient.addColorStop(1, color);

        ctx!.strokeStyle = gradient;
        ctx!.lineWidth = drop.width;
        ctx!.lineCap = "round";
        if (hdrOn) {
          ctx!.shadowColor = `color(display-p3 1 1 1 / ${(drop.alpha * 0.5).toFixed(2)})`;
          ctx!.shadowBlur = 4;
        } else {
          ctx!.shadowBlur = 0;
        }
        ctx!.beginPath();
        ctx!.moveTo(drop.x, drop.y - drop.length);
        ctx!.lineTo(drop.x, drop.y);
        ctx!.stroke();

        return true;
      });
      ctx!.shadowBlur = 0;

      splashesRef.current = splashesRef.current.filter((splash) => {
        splash.age += dt;
        const t = clamp01(splash.age / splash.duration);
        if (t >= 1) return false;

        const radius = 4 + t * 16;
        const alpha = (1 - t) * 0.5;
        ctx!.beginPath();
        ctx!.ellipse(splash.x, height - 1, radius, radius * 0.32, 0, 0, Math.PI * 2);
        ctx!.strokeStyle = hdrOn
          ? `color(display-p3 1 1 1 / ${alpha.toFixed(2)})`
          : `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
        ctx!.lineWidth = 1.2;
        ctx!.stroke();
        return true;
      });

      frameId = requestAnimationFrame(draw);
    }

    frameId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      stage.removeEventListener("pointerdown", handlePointerDown);
      stage.removeEventListener("pointermove", handlePointerMove);
      stage.removeEventListener("pointerleave", handlePointerLeave);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      motionQuery.removeEventListener("change", handleMotionChange);
    };
  }, [playerRef]);

  function setField(key: FieldKey, raw: string) {
    setValues((prev) => ({ ...prev, [key]: parseFloat(raw) }));
  }

  return (
    <div className={styles.panel}>
      <h2 className={styles.title}>Rain</h2>
      <p className={styles.subtitle}>
        Press and drag across the top of the glass — rain falls from wherever
        you drag and splashes when it hits the bottom.
      </p>

      <div className={styles.toolbar}>
        <SoundControl
          enabled={enabled}
          onEnabledChange={setEnabled}
          pack={pack}
          onPackChange={setPack}
        />
      </div>

      <div className={styles.stage} ref={stageRef}>
        <div className={styles.dragZone} ref={dragZoneRef} aria-hidden="true" />
        <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
      </div>

      <div className={styles.controls}>
        <fieldset className={styles.controlGroup}>
          <legend className={styles.visuallyHidden}>Rain</legend>
          <div className={styles.groupLabel} aria-hidden="true">
            Rain
          </div>
          {fields.map((field) => (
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
      </div>
    </div>
  );
}
