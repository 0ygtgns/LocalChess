import React, { useState } from "react";
import { ArrowLeft, Play, Settings } from "lucide-react";
import type { Translations } from "../lib/i18n";
import type { PlayerColor } from "../types/chess";

interface MatchSetupScreenProps {
  currentElo: number;
  initialSide: PlayerColor | "random";
  t: Translations;
  onBack: () => void;
  onOpenSettings: () => void;
  onStartMatch: (elo: number, side: PlayerColor | "random") => Promise<void>;
}

export const MatchSetupScreen: React.FC<MatchSetupScreenProps> = ({
  currentElo,
  initialSide,
  t,
  onBack,
  onOpenSettings,
  onStartMatch,
}) => {
  const presetElos = t.eloPresets.map((p) => p.elo);
  const matchesPreset = presetElos.includes(currentElo);

  const [selectedMode, setSelectedMode] = useState<number | "custom">(
    matchesPreset ? currentElo : "custom"
  );
  const [customElo, setCustomElo] = useState<number>(
    Math.max(400, Math.min(3000, currentElo))
  );
  const [side, setSide] = useState<PlayerColor | "random">(initialSide);
  const [starting, setStarting] = useState(false);

  const chosenElo =
    selectedMode === "custom"
      ? Math.max(400, Math.min(3000, Math.round(customElo)))
      : selectedMode;

  const handleStart = async () => {
    setStarting(true);
    try {
      await onStartMatch(chosenElo, side);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="screen-shell screen-enter">
      <div className="setup-topbar">
        <button type="button" className="btn" onClick={onBack}>
          <ArrowLeft size={14} />
          <span>{t.back}</span>
        </button>
        <div className="brand-title" style={{ fontSize: 17 }}>
          {t.appName}
        </div>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onOpenSettings}
          title={t.settings}
        >
          <Settings size={15} />
        </button>
      </div>

      <div className="setup-scroll">
        <div className="setup-container">
          <div className="setup-header">
            <h2 className="setup-title">{t.chooseLevelTitle}</h2>
            <p className="setup-subtitle">{t.chooseLevelSubtitle}</p>
          </div>

          <div className="elo-preset-grid">
            {t.eloPresets.map((preset) => {
              const active = selectedMode === preset.elo;
              const isCurrent = currentElo === preset.elo;
              return (
                <button
                  key={preset.elo}
                  type="button"
                  className={`preset-card ${active ? "selected" : ""}`}
                  onClick={() => setSelectedMode(preset.elo)}
                >
                  <div className="preset-top">
                    <span className="preset-name">{preset.title}</span>
                    <span className="preset-elo">{preset.elo}</span>
                  </div>
                  <p className="preset-desc">{preset.desc}</p>
                  {isCurrent && (
                    <span className="preset-current-tag">{t.currentBadge}</span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              className={`preset-card ${
                selectedMode === "custom" ? "selected" : ""
              }`}
              onClick={() => setSelectedMode("custom")}
            >
              <div className="preset-top">
                <span className="preset-name">{t.customEloTitle}</span>
                <span className="preset-elo">{customElo}</span>
              </div>
              <p className="preset-desc">{t.customEloDesc}</p>
              {!matchesPreset && (
                <span className="preset-current-tag">{t.currentBadge}</span>
              )}
            </button>
          </div>

          {selectedMode === "custom" && (
            <div className="custom-elo-box slide-down">
              <div className="custom-elo-row">
                <span className="field-label">{t.customEloTitle}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input
                    type="number"
                    className="number-input"
                    style={{ width: 84, textAlign: "center" }}
                    min={400}
                    max={3000}
                    step={25}
                    value={customElo}
                    onChange={(e) => setCustomElo(Number(e.target.value))}
                  />
                  <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                    Elo
                  </span>
                </div>
              </div>
              <input
                type="range"
                className="elo-slider"
                min={400}
                max={3000}
                step={25}
                value={Math.max(400, Math.min(3000, customElo))}
                onChange={(e) => setCustomElo(Number(e.target.value))}
              />
              <div className="slider-ticks">
                <span>400</span>
                <span>1000</span>
                <span>1600</span>
                <span>2200</span>
                <span>3000</span>
              </div>
            </div>
          )}

          <div className="setup-color-section">
            <div className="setup-section-label">{t.chooseColorTitle}</div>
            <div className="color-choice-grid">
              <button
                type="button"
                className={`color-card ${side === "white" ? "selected" : ""}`}
                onClick={() => setSide("white")}
              >
                <span className="color-piece">♔</span>
                <span>{t.white}</span>
              </button>
              <button
                type="button"
                className={`color-card ${side === "random" ? "selected" : ""}`}
                onClick={() => setSide("random")}
              >
                <span className="color-piece">♔♚</span>
                <span>{t.random}</span>
              </button>
              <button
                type="button"
                className={`color-card ${side === "black" ? "selected" : ""}`}
                onClick={() => setSide("black")}
              >
                <span className="color-piece">♚</span>
                <span>{t.black}</span>
              </button>
            </div>
          </div>

          <div className="setup-cta-row">
            <button
              type="button"
              className="btn-hero-play"
              disabled={starting}
              onClick={() => void handleStart()}
            >
              <Play size={16} fill="currentColor" />
              <span>
                {t.startMatch} ({chosenElo})
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
