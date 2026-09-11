"use client";

import { useEffect, useRef, useState } from "react";
import SoundControl from "./SoundControl";
import styles from "./RainAnimation.module.css";
import { useUISFXPlayer } from "@/lib/useUISFXPlayer";

type Drop = {
  x: number;
  y: number;
  age: number;
  duration: number;
  maxSize: number;
};

type Splash = {
  x: number;
  y: number;
  age: number;
  duration: number;
};

type FieldKey = "density" | "fallSpeed" | "dropSize";

const initialValues: Record<FieldKey, number> = {
  density: 3,
  fallSpeed: 1,
  dropSize: 7,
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
  { key: "dropSize", label: "Drop size", min: 3, max: 14, step: 1, unit: "px" },
];

function formatValue(unit: (typeof fields)[number]["unit"], value: number) {
  if (unit === "ratio") return `${value.toFixed(1)}x`;
  if (unit === "px") return `${value}px`;
  return `${value}`;
}

// Drops scatter around the drag point within this radius, so rain reads as
// a shower over the cursor rather than a single line of impacts.
const SPAWN_SCATTER_RADIUS = 70;
const MAX_DROPS = 260;
const MAX_SPLASHES = 60;
const SPLASH_DURATION = 0.45;
const MAX_DT = 0.05;

function clamp01(x: number) {
  return Math.min(1, Math.max(0, x));
}

export default function RainAnimation() {
  const [values, setValues] = useState(initialValues);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const spotlightRef = useRef<HTMLDivElement>(null);
  const dropsRef = useRef<Drop[]>([]);
  const splashesRef = useRef<Splash[]>([]);
  const sizeRef = useRef({ width: 0, height: 0 });
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const pointerDownRef = useRef(false);
  const spawnAccumulatorRef = useRef(0);
  const spotlightOpacityRef = useRef(0);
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
      const dragging = !reduced && pointerDownRef.current && !!pointer;

      // A soft spotlight follows the drag point, reading as the rain cloud
      // hanging directly overhead.
      const spotlight = spotlightRef.current;
      if (spotlight) {
        const target = dragging ? 1 : 0;
        spotlightOpacityRef.current +=
          (target - spotlightOpacityRef.current) * dt * 6;
        spotlight.style.opacity = spotlightOpacityRef.current.toFixed(3);
        if (pointer) {
          spotlight.style.transform = `translate(${pointer.x}px, ${pointer.y}px)`;
        }
      }

      // Spawn drops scattered around the drag point while pressed.
      if (dragging && pointer) {
        spawnAccumulatorRef.current += dt * v.density * 14;
        while (spawnAccumulatorRef.current >= 1) {
          spawnAccumulatorRef.current -= 1;
          if (dropsRef.current.length < MAX_DROPS) {
            const angle = Math.random() * Math.PI * 2;
            const radius = Math.random() * SPAWN_SCATTER_RADIUS;
            dropsRef.current.push({
              x: pointer.x + Math.cos(angle) * radius,
              y: pointer.y + Math.sin(angle) * radius,
              age: 0,
              duration: (0.5 + Math.random() * 0.4) / v.fallSpeed,
              maxSize: v.dropSize * (0.6 + Math.random() * 0.6),
            });
          }
        }
      } else {
        spawnAccumulatorRef.current = 0;
      }

      const hdrOn = hdrSupportedRef.current;

      // Each drop grows in place (accelerating, like it's approaching from
      // directly overhead) instead of moving laterally, then hands off to a
      // splash ring at full size — the top-down "falling toward you" read.
      dropsRef.current = dropsRef.current.filter((drop) => {
        if (!reduced) {
          drop.age += dt;
        }
        const t = clamp01(drop.age / drop.duration);
        if (t >= 1) {
          if (splashesRef.current.length < MAX_SPLASHES) {
            splashesRef.current.push({
              x: drop.x,
              y: drop.y,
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

        const eased = t * t;
        const size = Math.max(0.4, drop.maxSize * eased);
        const alpha = clamp01(t * 1.4);

        const core = hdrOn
          ? `color(display-p3 1 1 1 / ${alpha.toFixed(2)})`
          : `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
        const gradient = ctx!.createRadialGradient(
          drop.x,
          drop.y,
          0,
          drop.x,
          drop.y,
          size,
        );
        gradient.addColorStop(0, core);
        gradient.addColorStop(
          1,
          hdrOn ? "color(display-p3 1 1 1 / 0)" : "rgba(255,255,255,0)",
        );

        if (hdrOn && t > 0.4) {
          ctx!.shadowColor = `color(display-p3 1 1 1 / ${(alpha * 0.5).toFixed(2)})`;
          ctx!.shadowBlur = 6 * eased;
        } else {
          ctx!.shadowBlur = 0;
        }

        ctx!.beginPath();
        ctx!.fillStyle = gradient;
        ctx!.arc(drop.x, drop.y, size, 0, Math.PI * 2);
        ctx!.fill();

        return true;
      });
      ctx!.shadowBlur = 0;

      splashesRef.current = splashesRef.current.filter((splash) => {
        splash.age += dt;
        const t = clamp01(splash.age / splash.duration);
        if (t >= 1) return false;

        const radius = 3 + t * 22;
        const alpha = (1 - t) * 0.55;
        ctx!.beginPath();
        ctx!.arc(splash.x, splash.y, radius, 0, Math.PI * 2);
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
        Seen from directly above — press and drag to hold a rain cloud over
        the glass. Drops grow as they fall toward you and ripple where they
        land.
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
        <div className={styles.spotlight} ref={spotlightRef} aria-hidden="true" />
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
