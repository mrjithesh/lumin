"use client";

import { useEffect, useRef, useState } from "react";
import { createUISFX, type PackName, type UISFXPlayer } from "uisfx";

// Shared across every tab so switching tabs keeps the same pack/on-off
// choice — uisfx persists {pack, volume, enabled} together under this key.
export const SOUND_PREFERENCES_KEY = "lumin-sound";
const DEFAULT_PACK: PackName = "mechanical";

function readPersisted(): { pack: PackName; enabled: boolean } {
  if (typeof window === "undefined") {
    return { pack: DEFAULT_PACK, enabled: true };
  }
  try {
    const raw = window.localStorage.getItem(SOUND_PREFERENCES_KEY);
    if (!raw) return { pack: DEFAULT_PACK, enabled: true };
    const parsed = JSON.parse(raw) as { pack?: PackName; enabled?: boolean };
    return {
      pack: parsed.pack ?? DEFAULT_PACK,
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
    };
  } catch {
    return { pack: DEFAULT_PACK, enabled: true };
  }
}

export function useUISFXPlayer() {
  const playerRef = useRef<UISFXPlayer | null>(null);
  const [pack, setPackState] = useState<PackName>(() => readPersisted().pack);
  const [enabled, setEnabledState] = useState(() => readPersisted().enabled);

  useEffect(() => {
    const initial = readPersisted();
    const player = createUISFX({
      pack: initial.pack,
      enabled: initial.enabled,
      volume: 0.5,
      preferences: { key: SOUND_PREFERENCES_KEY },
    });
    playerRef.current = player;

    return () => {
      void player.destroy();
      playerRef.current = null;
    };
  }, []);

  function setPack(next: PackName) {
    playerRef.current?.setPack(next);
    setPackState(next);
  }

  function setEnabled(next: boolean) {
    playerRef.current?.setEnabled(next);
    setEnabledState(next);
  }

  function unlock() {
    void playerRef.current?.unlock();
  }

  return { playerRef, pack, setPack, enabled, setEnabled, unlock };
}
