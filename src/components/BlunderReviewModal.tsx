import React from "react";
import { BookOpen, RefreshCw, X } from "lucide-react";
import { pvUciToSan } from "../lib/chessUtils";
import {
  translateTermination,
  type Language,
  type Translations,
} from "../lib/i18n";
import type { BlunderRecord, GameRecord } from "../types/chess";

interface BlunderReviewModalProps {
  record: GameRecord;
  lang: Language;
  t: Translations;
  onInspectBlunder: (blunder: BlunderRecord) => void;
  onOpenCoachTab: () => void;
  onNewGame: () => void;
  onClose: () => void;
}

export const BlunderReviewModal: React.FC<BlunderReviewModalProps> = ({
  record,
  lang,
  t,
  onInspectBlunder,
  onOpenCoachTab,
  onNewGame,
  onClose,
}) => {
  const resultTitle =
    record.result === "win"
      ? t.resultWin
      : record.result === "loss"
      ? t.resultLoss
      : t.resultDraw;

  const deltaClass =
    record.eloDelta > 0
      ? "delta-pos"
      : record.eloDelta < 0
      ? "delta-neg"
      : "delta-zero";

  const deltaText =
    record.eloDelta > 0 ? `+${record.eloDelta}` : `${record.eloDelta}`;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div
              style={{
                fontFamily: "var(--font-serif)",
                fontWeight: 700,
                fontSize: 18,
                color: "var(--brass-light)",
              }}
            >
              {resultTitle} — {translateTermination(record.termination, lang)}
            </div>
            <div
              style={{
                fontSize: 12.5,
                color: "var(--text-secondary)",
                marginTop: 2,
              }}
            >
              {t.nextOpponentMatch(record.eloAfter)}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-sm"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div className="stat-grid">
            <div className="stat-box">
              <div className="stat-value">
                {record.eloAfter}{" "}
                <span className={deltaClass} style={{ fontSize: 13 }}>
                  ({deltaText})
                </span>
              </div>
              <div className="stat-label">{t.rating}</div>
            </div>
            <div className="stat-box">
              <div className="stat-value">
                {Math.round(record.playerAccuracy)}%
              </div>
              <div className="stat-label">{t.accuracyLabel}</div>
            </div>
            <div className="stat-box">
              <div className="stat-value">
                {record.blundersCount + record.mistakesCount}
              </div>
              <div className="stat-label">{t.mistakesLabel}</div>
            </div>
          </div>

          <div>
            <div className="card-title">{t.keyMomentsTitle}</div>

            {record.blunders.length === 0 ? (
              <div
                className="card"
                style={{
                  textAlign: "center",
                  color: "var(--brass-light)",
                  fontSize: 13,
                }}
              >
                {t.cleanGameNote}
              </div>
            ) : (
              <div className="blunder-list">
                {record.blunders.map((b) => {
                  const bestSan = b.bestMoveUci
                    ? pvUciToSan(b.fenBefore, [b.bestMoveUci], 1)[0] ??
                      b.bestMoveUci
                    : "—";
                  return (
                    <button
                      key={b.ply}
                      type="button"
                      className="blunder-item"
                      onClick={() => {
                        onInspectBlunder(b);
                        onClose();
                      }}
                    >
                      <div className="blunder-top">
                        <span
                          style={{
                            fontWeight: 700,
                            fontFamily: "var(--font-mono)",
                          }}
                        >
                          {b.moveNumber}
                          {b.moverColor === "black" ? "…" : "."} {b.moveSan}
                        </span>
                        <span className="mark-blunder">??</span>
                      </div>
                      <div className="blunder-sub">
                        {t.coachSectionInstead}:{" "}
                        <strong style={{ color: "var(--brass-light)" }}>
                          {bestSan}
                        </strong>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn"
            onClick={() => {
              onOpenCoachTab();
              onClose();
            }}
          >
            <BookOpen size={14} />
            <span>{t.studyLessons}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onNewGame}
          >
            <RefreshCw size={14} />
            <span>{t.playAgain}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
