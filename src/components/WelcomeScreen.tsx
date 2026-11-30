import React from "react";
import { Globe, Play, Settings } from "lucide-react";
import {
  LANGUAGE_OPTIONS,
  type Language,
  type Translations,
} from "../lib/i18n";

interface WelcomeScreenProps {
  currentElo: number;
  hasActiveGame: boolean;
  lang: Language;
  t: Translations;
  onChangeLang: (lang: Language) => void;
  onPlay: () => void;
  onResume: () => void;
  onOpenSettings: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  currentElo,
  hasActiveGame,
  lang,
  t,
  onChangeLang,
  onPlay,
  onResume,
  onOpenSettings,
}) => {
  return (
    <div className="screen-shell screen-enter">
      <div className="floating-corner-tools">
        <div className="lang-select-wrap" title={t.languageLabel}>
          <Globe size={13} />
          <select
            className="lang-select"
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

        <button
          type="button"
          className="btn btn-icon"
          onClick={onOpenSettings}
          title={t.settings}
        >
          <Settings size={15} />
        </button>
      </div>

      <div className="welcome-center">
        <div className="welcome-crest">♔</div>
        <h1 className="welcome-title">{t.appName}</h1>

        <div className="welcome-rating-pill">
          <span>{t.rating}</span>
          <strong>{currentElo}</strong>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn-hero-play"
            onClick={onPlay}
          >
            <Play size={18} fill="currentColor" />
            <span>{t.play}</span>
          </button>

          {hasActiveGame && (
            <button
              type="button"
              className="btn btn-subtle-wide"
              onClick={onResume}
            >
              {t.resumeGame}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
