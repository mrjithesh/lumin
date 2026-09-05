"use client";

import { useEffect, useRef } from "react";
import SoundControl from "./SoundControl";
import styles from "./LavaLamp.module.css";
import { clamp01, grayFill, hdrBoxShadow, lerp } from "@/lib/hdrGlow";
import { useUISFXPlayer } from "@/lib/useUISFXPlayer";

type BlobState = "idle" | "rising" | "cooling" | "sinking";

type Blob = {
  x: number;
  y: number;
  baseX: number;
  restY: number;
  topY: number;
  size: number;
  temp: number;
  state: BlobState;
  wobblePhase: number;
  wobbleSpeed: number;
  wobbleAmp: number;
  heatRate: number;
  riseSpeed: number;
  sinkSpeed: number;
  coolDuration: number;
  coolElapsed: number;
};

const BLOB_COUNT = 7;
const HEAT_ZONE_FRACTION = 0.24;
const MAX_DT = 0.05;

// Fixed HDR glow recipe for the blobs — the P3 luminance look shared with
// the other tabs, just baked in here instead of exposed as sliders.
const GLOW_OPACITY = 0.6;
const GLOW_INNER = 10;
const GLOW_MID = 24;
const GLOW_OUTER = 48;
const GLOW_P3 = { r: 1, g: 1, b: 1 };

function createBlobs(width: number, height: number): Blob[] {
  return Array.from({ length: BLOB_COUNT }, (_, i) => {
    const size = width * (0.28 + Math.random() * 0.2);
    const restY = height - size * (0.35 + Math.random() * 0.2);
    return {
      x: width / 2,
      y: restY,
      baseX: width * (0.25 + Math.random() * 0.5),
      restY,
      topY: size * (0.35 + Math.random() * 0.2),
      size,
      temp: 0,
      state: "idle",
      wobblePhase: (i / BLOB_COUNT) * Math.PI * 2,
      wobbleSpeed: 0.4 + Math.random() * 0.4,
      wobbleAmp: width * (0.06 + Math.random() * 0.06),
      heatRate: 0.35 + Math.random() * 0.25,
      riseSpeed: height * (0.16 + Math.random() * 0.08),
      sinkSpeed: height * (0.1 + Math.random() * 0.05),
      coolDuration: 2.5 + Math.random() * 2,
      coolElapsed: 0,
    };
  });
}

export default function LavaLamp() {
  const glassRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const heatBaseRef = useRef<HTMLDivElement>(null);
  const blobElRefs = useRef<(HTMLDivElement | null)[]>([]);
  const blobsRef = useRef<Blob[]>([]);
  const stageSizeRef = useRef({ width: 0, height: 0 });
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const reducedMotionRef = useRef(false);
  const hdrSupportedRef = useRef(false);
  const heatBaseOpacityRef = useRef(0.35);

  const { playerRef, pack, setPack, enabled, setEnabled } = useUISFXPlayer();

  useEffect(() => {
    const glass = glassRef.current;
    if (!glass) return;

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
      const rect = glass!.getBoundingClientRect();
      stageSizeRef.current = { width: rect.width, height: rect.height };
      blobsRef.current = createBlobs(rect.width, rect.height);
    }
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(glass);

    function handlePointerMove(event: PointerEvent) {
      const rect = glass!.getBoundingClientRect();
      pointerRef.current = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
    }
    function handlePointerLeave() {
      pointerRef.current = null;
    }
    glass.addEventListener("pointermove", handlePointerMove);
    glass.addEventListener("pointerleave", handlePointerLeave);

    // Audio must be unlocked from within a trusted user gesture.
    function handlePointerDown() {
      void playerRef.current?.unlock();
    }
    glass.addEventListener("pointerdown", handlePointerDown, { once: true });

    let frameId: number;
    let lastTime = performance.now();

    function draw(now: number) {
      const dt = Math.min(MAX_DT, (now - lastTime) / 1000);
      lastTime = now;

      const { height } = stageSizeRef.current;
      const reduced = reducedMotionRef.current;
      const pointer = reduced ? null : pointerRef.current;
      const inHeatZone = !!pointer && pointer.y > height * (1 - HEAT_ZONE_FRACTION);

      const heatBase = heatBaseRef.current;
      if (heatBase) {
        const targetOpacity = inHeatZone ? 1 : 0.35;
        heatBaseOpacityRef.current = lerp(
          heatBaseOpacityRef.current,
          targetOpacity,
          dt * 4,
        );
        heatBase.style.opacity = heatBaseOpacityRef.current.toFixed(3);
      }

      blobsRef.current.forEach((blob, index) => {
        if (reduced) {
          blob.x = blob.baseX;
          blob.y = blob.restY;
          blob.temp = 0;
        } else {
          switch (blob.state) {
            case "idle": {
              blob.wobblePhase += dt * blob.wobbleSpeed;
              blob.x = blob.baseX + Math.sin(blob.wobblePhase) * blob.wobbleAmp;
              blob.y = lerp(blob.y, blob.restY, dt * 3);
              if (inHeatZone) {
                blob.temp = Math.min(1, blob.temp + blob.heatRate * dt);
              } else {
                blob.temp = Math.max(0, blob.temp - blob.heatRate * 0.6 * dt);
              }
              if (blob.temp >= 1) {
                blob.state = "rising";
                playerRef.current?.play("start");
              }
              break;
            }
            case "rising": {
              blob.wobblePhase += dt * blob.wobbleSpeed;
              blob.x =
                blob.baseX + Math.sin(blob.wobblePhase) * blob.wobbleAmp * 1.4;
              blob.y -= blob.riseSpeed * dt;
              blob.temp = 1;
              if (blob.y <= blob.topY) {
                blob.y = blob.topY;
                blob.state = "cooling";
                blob.coolElapsed = 0;
              }
              break;
            }
            case "cooling": {
              blob.wobblePhase += dt * blob.wobbleSpeed * 0.6;
              blob.x =
                blob.baseX + Math.sin(blob.wobblePhase) * blob.wobbleAmp * 0.7;
              blob.coolElapsed += dt;
              const coolT = clamp01(blob.coolElapsed / blob.coolDuration);
              blob.temp = 1 - coolT;
              if (coolT >= 1) {
                blob.state = "sinking";
                playerRef.current?.play("complete");
              }
              break;
            }
            case "sinking": {
              blob.wobblePhase += dt * blob.wobbleSpeed;
              blob.x = blob.baseX + Math.sin(blob.wobblePhase) * blob.wobbleAmp;
              blob.y += blob.sinkSpeed * dt;
              blob.temp = 0;
              if (blob.y >= blob.restY) {
                blob.y = blob.restY;
                blob.state = "idle";
              }
              break;
            }
          }
        }

        const el = blobElRefs.current[index];
        if (!el) return;

        el.style.width = `${blob.size}px`;
        el.style.height = `${blob.size}px`;
        el.style.transform = `translate3d(${blob.x - blob.size / 2}px, ${blob.y - blob.size / 2}px, 0)`;

        const fill = grayFill(blob.temp);
        el.style.background = `radial-gradient(circle at 35% 30%, rgba(255,255,255,${(0.2 + 0.15 * blob.temp).toFixed(2)}), transparent 45%), ${fill}`;

        if (hdrSupportedRef.current && blob.temp > 0.02) {
          el.style.boxShadow = hdrBoxShadow(
            blob.temp,
            GLOW_OPACITY,
            GLOW_INNER,
            GLOW_MID,
            GLOW_OUTER,
            GLOW_P3,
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
      glass.removeEventListener("pointermove", handlePointerMove);
      glass.removeEventListener("pointerleave", handlePointerLeave);
      glass.removeEventListener("pointerdown", handlePointerDown);
      motionQuery.removeEventListener("change", handleMotionChange);
    };
  }, [playerRef]);

  return (
    <div className={styles.panel}>
      <h2 className={styles.title}>Lava</h2>
      <p className={styles.subtitle}>
        Hold the pointer near the bottom of the glass to warm the lava — it
        rises, cools at the top for a few seconds, then sinks back down.
      </p>

      <div className={styles.toolbar}>
        <SoundControl
          enabled={enabled}
          onEnabledChange={setEnabled}
          pack={pack}
          onPackChange={setPack}
        />
      </div>

      <svg className={styles.gooDefs} aria-hidden="true">
        <filter id="lava-goo">
          <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -12"
            result="goo"
          />
          <feBlend in="SourceGraphic" in2="goo" />
        </filter>
      </svg>

      <div className={styles.stage}>
        <div className={styles.glass} ref={glassRef}>
          <div className={styles.heatBase} ref={heatBaseRef} aria-hidden="true" />
          <div className={styles.field} ref={fieldRef} aria-hidden="true">
            {Array.from({ length: BLOB_COUNT }, (_, index) => (
              <div
                key={index}
                className={styles.blob}
                ref={(el) => {
                  blobElRefs.current[index] = el;
                }}
              />
            ))}
          </div>
          <div className={styles.glassHighlight} aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
