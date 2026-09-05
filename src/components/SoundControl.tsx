"use client";

import { PACKS, type PackName } from "uisfx";
import styles from "./SoundControl.module.css";

type SoundControlProps = {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  pack: PackName;
  onPackChange: (pack: PackName) => void;
};

export default function SoundControl({
  enabled,
  onEnabledChange,
  pack,
  onPackChange,
}: SoundControlProps) {
  return (
    <div className={styles.row}>
      <span className={styles.label} id="sound-pack-label">
        Sound
      </span>
      <select
        className={styles.select}
        value={pack}
        disabled={!enabled}
        onChange={(e) => onPackChange(e.target.value as PackName)}
        aria-labelledby="sound-pack-label"
      >
        {PACKS.map((p) => (
          <option key={p.name} value={p.name}>
            {p.label}
          </option>
        ))}
      </select>
      <label className={styles.toggle}>
        <input
          type="checkbox"
          role="switch"
          className={styles.toggleInput}
          checked={enabled}
          onChange={(e) => onEnabledChange(e.target.checked)}
          aria-label="Enable sound"
        />
        <span className={styles.toggleTrack} aria-hidden="true" />
      </label>
    </div>
  );
}
