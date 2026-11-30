import React, { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buildCoachLesson } from "../lib/coach";
import type { Language, Translations } from "../lib/i18n";
import type { AnalyzerStatus, MoveAnalysisRecord } from "../types/chess";

export type LessonPreviewMode = "before" | "played" | "best";

interface CoachLessonPanelProps {
  allAnalyses: MoveAnalysisRecord[];
  playerMistakes: MoveAnalysisRecord[];
  activeRecord: MoveAnalysisRecord | null;
  previewMode: LessonPreviewMode;
  analyzerStatus: AnalyzerStatus | null;
  lang: Language;
  t: Translations;
  onSelectRecord: (record: MoveAnalysisRecord, mode?: LessonPreviewMode) => void;
  onChangePreviewMode: (mode: LessonPreviewMode) => void;
}

export const CoachLessonPanel: React.FC<CoachLessonPanelProps> = ({
  allAnalyses,
  playerMistakes,
  activeRecord,
  previewMode,
  analyzerStatus,
  lang,
  t,
  onSelectRecord,
  onChangePreviewMode,
}) => {
  const busy = analyzerStatus?.busy ?? false;

  const currentMistakeIndex = useMemo(() => {
    if (!activeRecord) return -1;
    return playerMistakes.findIndex((m) => m.ply === activeRecord.ply);
  }, [activeRecord, playerMistakes]);

  const lesson = useMemo(() => {
    if (!activeRecord) return null;
    return buildCoachLesson(activeRecord, lang);
  }, [activeRecord, lang]);

  return (
    <div className="panel-scroll">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <span
          style={{
            fontFamily: "var(--font-serif)",
            fontSize: 15,
            fontWeight: 700,
            color: "var(--brass-light)",
          }}
        >
          {t.coachTitle}
        </span>
        <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
          {busy ? t.coachChecking : t.coachReady}
        </span>
      </div>

      {playerMistakes.length > 0 && (
        <>
          <div className="lesson-nav-bar">
            <button
              type="button"
              className="btn btn-sm"
              disabled={playerMistakes.length <= 1 && currentMistakeIndex === 0}
              onClick={() => {
                const prevIdx =
                  currentMistakeIndex <= 0
                    ? playerMistakes.length - 1
                    : currentMistakeIndex - 1;
                onSelectRecord(playerMistakes[prevIdx], "before");
              }}
            >
              <ChevronLeft size={14} />
              <span>{t.coachPrev}</span>
            </button>

            <span className="lesson-step-label">
              {currentMistakeIndex >= 0
                ? t.coachStepOf(currentMistakeIndex + 1, playerMistakes.length)
                : t.coachStepOf(1, playerMistakes.length)}
            </span>

            <button
              type="button"
              className="btn btn-sm"
              disabled={playerMistakes.length <= 1 && currentMistakeIndex === 0}
              onClick={() => {
                const nextIdx =
                  currentMistakeIndex < 0 ||
                  currentMistakeIndex >= playerMistakes.length - 1
                    ? 0
                    : currentMistakeIndex + 1;
                onSelectRecord(playerMistakes[nextIdx], "before");
              }}
            >
              <span>{t.coachNext}</span>
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="mistake-chip-list">
            {playerMistakes.map((m) => {
              const isSelected = activeRecord?.ply === m.ply;
              const mark =
                m.classification === "blunder"
                  ? "??"
                  : m.classification === "mistake"
                  ? "?"
                  : "?!";
              return (
                <button
                  key={m.ply}
                  type="button"
                  className={`mistake-chip ${isSelected ? "active" : ""}`}
                  onClick={() => onSelectRecord(m, "before")}
                >
                  <span>
                    {m.moveNumber}
                    {m.moverColor === "black" ? "…" : "."} {m.moveSan}
                  </span>
                  <span style={{ opacity: 0.8 }}>{mark}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {!activeRecord || !lesson ? (
        <div className="card">
          <div className="empty-state" style={{ padding: "14px 6px" }}>
            {allAnalyses.length === 0 ? t.coachEmpty : t.coachNoMistakesYet}
          </div>
        </div>
      ) : (
        <>
          <div className="coach-card">
            <div className="coach-card-header">
              <div className="coach-move-title">{lesson.moveLabel}</div>
              <span
                className={`coach-class-pill ${
                  lesson.isMistakeOrWorse ? "is-mistake" : "is-good"
                }`}
              >
                {t.classLabels[activeRecord.classification]}
              </span>
            </div>

            <div className="lesson-preview-tabs">
              <button
                type="button"
                className={`preview-pill ${
                  previewMode === "before" ? "active" : ""
                }`}
                onClick={() => onChangePreviewMode("before")}
              >
                {t.coachPreviewBefore}
              </button>
              <button
                type="button"
                className={`preview-pill ${
                  previewMode === "played" ? "active" : ""
                }`}
                onClick={() => onChangePreviewMode("played")}
              >
                {t.coachPreviewPlayed}
              </button>
              <button
                type="button"
                className={`preview-pill ${
                  previewMode === "best" ? "active" : ""
                }`}
                disabled={!activeRecord.bestMoveUci}
                onClick={() => onChangePreviewMode("best")}
              >
                {t.coachPreviewBest}
              </button>
            </div>
          </div>

          <div className="lesson-block">
            <div className="lesson-heading">{t.coachSectionMove}</div>
            <p className="lesson-copy">{lesson.whatHappened}</p>
          </div>

          <div
            className={`lesson-block ${
              lesson.isMistakeOrWorse ? "emphasis-warn" : "emphasis-gold"
            }`}
          >
            <div className="lesson-heading">{t.coachSectionWhy}</div>
            <p className="lesson-copy">{lesson.whyMistake}</p>

            {lesson.isMistakeOrWorse && lesson.refutationSan && (
              <div className="reply-pill">
                <span>{t.coachSectionReply}:</span>
                <strong>{lesson.refutationSan}</strong>
              </div>
            )}
          </div>

          <div className="lesson-block emphasis-gold">
            <div className="lesson-heading">{t.coachSectionInstead}</div>
            <p className="lesson-copy">{lesson.betterMoveSummary}</p>
          </div>
        </>
      )}
    </div>
  );
};
