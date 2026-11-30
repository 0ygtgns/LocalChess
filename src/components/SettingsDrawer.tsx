import React from "react";
import { RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import {
  LANGUAGE_OPTIONS,
  translateTermination,
  type Language,
  type Translations,
} from "../lib/i18n";
import { chessSound } from "../lib/sound";
import type { GameRecord, PlayerProfile } from "../types/chess";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: PlayerProfile | null;
  lang: Language;
  onChangeLang: (lang: Language) => void;
  volume: number; // 0..100
  muted: boolean;
  onChangeVolume: (vol: number) => void;
  onToggleMuted: () => void;
  movetimeMs: number;
  onChangeMovetimeMs: (ms: number) => void;
  onResetProfile: () => Promise<void>;
  onOpenGameRecord: (record: GameRecord) => void;
  t: Translations;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  profile,
  lang,
  onChangeLang,
  volume,
  muted,
  onChangeVolume,
  onToggleMuted,
  movetimeMs,
  onChangeMovetimeMs,
  onResetProfile,
  onOpenGameRecord,
  t,
}) => {
  if (!open) return null;

  const history = profile?.history ?? [];
  const eloPoints =
    history.length > 0
      ? [history[0].eloBefore, ...history.map((g) => g.eloAfter)]
      : [profile?.playerElo ?? 1400];

  const minPoint = Math.min(...eloPoints) - 25;
  const maxPoint = Math.max(...eloPoints) + 25;
  const span = Math.max(50, maxPoint - minPoint);

  const svgPoints = eloPoints
    .map((val, idx) => {
      const x =
        eloPoints.length === 1
          ? 160
          : 12 + (idx / (eloPoints.length - 1)) * 296;
      const y = 68 - ((val - minPoint) / span) * 52;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h3 className="drawer-title">{t.settings}</h3>
          <button
            type="button"
            className="btn btn-icon btn-sm"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <div className="drawer-body">
          {/* Volume & Language & Speed */}
          <div className="card">
            <div className="field-row" style={{ marginBottom: 8 }}>
              <span className="field-label">{t.volumeLabel}</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    fontSize: 12,
                    color: "var(--text-secondary)",
                    minWidth: 36,
                    textAlign: "right",
                  }}
                >
                  {muted ? t.soundMuted : `${volume}%`}
                </span>
                <button
                  type="button"
                  className="btn btn-icon btn-sm"
                  onClick={onToggleMuted}
                >
                  {muted || volume === 0 ? (
                    <VolumeX size={14} />
                  ) : (
                    <Volume2 size={14} />
                  )}
                </button>
              </div>
            </div>
            <input
              type="range"
              className="elo-slider"
              style={{ marginBottom: 14 }}
              min={0}
              max={100}
              step={5}
              value={muted ? 0 : volume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              onMouseUp={() => chessSound.previewTick()}
              onTouchEnd={() => chessSound.previewTick()}
            />

            <div className="field-row">
              <span className="field-label">{t.languageLabel}</span>
              <select
                className="select-input"
                value={lang}
                onChange={(e) => onChangeLang(e.target.value as Language)}
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-row">
              <span className="field-label">{t.speedLabel}</span>
              <select
                className="select-input"
                value={movetimeMs}
                onChange={(e) => onChangeMovetimeMs(Number(e.target.value))}
              >
                <option value={250}>{t.speedFast}</option>
                <option value={550}>{t.speedNormal}</option>
                <option value={1000}>{t.speedCalm}</option>
                <option value={1500}>{t.speedSlow}</option>
              </select>
            </div>
          </div>

          {/* Rating Progress */}
          <div className="card">
            <div className="card-title">{t.ratingHistoryTitle}</div>

            <div className="stat-grid" style={{ marginBottom: 10 }}>
              <div className="stat-box">
                <div className="stat-value">{profile?.playerElo ?? 1400}</div>
                <div className="stat-label">{t.rating}</div>
              </div>
              <div className="stat-box">
                <div className="stat-value">
                  {profile?.wins ?? 0}/{profile?.draws ?? 0}/
                  {profile?.losses ?? 0}
                </div>
                <div className="stat-label">{t.wdlLabel}</div>
              </div>
              <div className="stat-box">
                <div className="stat-value">{profile?.gamesPlayed ?? 0}</div>
                <div className="stat-label">{t.gamesLabel}</div>
              </div>
            </div>

            <svg
              viewBox="0 0 320 80"
              style={{
                width: "100%",
                height: 74,
                background: "var(--bg-surface)",
                borderRadius: 7,
                border: "1px solid var(--border)",
              }}
            >
              <polyline
                fill="none"
                stroke="var(--brass)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={svgPoints}
              />
              {eloPoints.map((val, idx) => {
                const x =
                  eloPoints.length === 1
                    ? 160
                    : 12 + (idx / (eloPoints.length - 1)) * 296;
                const y = 68 - ((val - minPoint) / span) * 52;
                return (
                  <circle
                    key={idx}
                    cx={x}
                    cy={y}
                    r={eloPoints.length <= 20 ? 3 : 2}
                    fill="var(--brass-light)"
                  />
                );
              })}
            </svg>

            <div style={{ marginTop: 11 }}>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void onResetProfile()}
              >
                <RotateCcw size={13} />
                <span>{t.resetRating}</span>
              </button>
            </div>
          </div>

          {/* Recent Games */}
          <div className="card">
            <div className="card-title">{t.recentGamesTitle}</div>
            {history.length === 0 ? (
              <div className="empty-state" style={{ padding: "8px 0" }}>
                {t.recentGamesEmpty}
              </div>
            ) : (
              [...history]
                .reverse()
                .slice(0, 10)
                .map((g) => (
                  <div
                    key={g.id}
                    className="history-item"
                    onClick={() => {
                      onOpenGameRecord(g);
                      onClose();
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        {g.result === "win"
                          ? t.resultWin
                          : g.result === "loss"
                          ? t.resultLoss
                          : t.resultDraw}{" "}
                        • {g.opponentElo}
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                        {translateTermination(g.termination, lang)}
                      </div>
                    </div>
                    <span
                      className={
                        g.eloDelta > 0
                          ? "delta-pos"
                          : g.eloDelta < 0
                          ? "delta-neg"
                          : "delta-zero"
                      }
                    >
                      {g.eloDelta > 0 ? `+${g.eloDelta}` : g.eloDelta}
                    </span>
                  </div>
                ))
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
