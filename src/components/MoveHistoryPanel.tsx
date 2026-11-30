import React, { useEffect, useRef } from "react";
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Flag,
} from "lucide-react";
import type { Translations } from "../lib/i18n";
import type { MoveAnalysisRecord, PlayedMove } from "../types/chess";

interface MoveHistoryPanelProps {
  moves: PlayedMove[];
  analysesByPly: Map<number, MoveAnalysisRecord>;
  selectedPly: number | null;
  onSelectPly: (ply: number | null) => void;
  gameOver: boolean;
  onResign: () => void;
  t: Translations;
}

export const MoveHistoryPanel: React.FC<MoveHistoryPanelProps> = ({
  moves,
  analysesByPly,
  selectedPly,
  onSelectPly,
  gameOver,
  onResign,
  t,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedPly === null && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [moves.length, selectedPly]);

  const pairs: Array<{
    moveNumber: number;
    white?: PlayedMove;
    black?: PlayedMove;
  }> = [];

  for (let i = 0; i < moves.length; i += 2) {
    pairs.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: moves[i],
      black: moves[i + 1],
    });
  }

  const effectivePly = selectedPly === null ? moves.length : selectedPly;

  const renderMoveCell = (move?: PlayedMove) => {
    if (!move) return <div />;
    const analysis = analysesByPly.get(move.ply);
    const isSelected = effectivePly === move.ply;

    let mark: { text: string; cls: string } | null = null;
    if (analysis) {
      if (analysis.classification === "blunder") {
        mark = { text: "??", cls: "mark-blunder" };
      } else if (analysis.classification === "mistake") {
        mark = { text: "?", cls: "mark-mistake" };
      } else if (analysis.classification === "inaccuracy") {
        mark = { text: "?!", cls: "mark-inaccuracy" };
      }
    }

    return (
      <button
        type="button"
        className={`move-cell ${isSelected ? "selected" : ""}`}
        onClick={() => onSelectPly(move.ply === moves.length ? null : move.ply)}
      >
        <span className="move-san">{move.san}</span>
        {mark && <span className={`move-mark ${mark.cls}`}>{mark.text}</span>}
      </button>
    );
  };

  return (
    <>
      <div className="moves-container" ref={scrollRef}>
        {pairs.length === 0 ? (
          <div className="empty-state">{t.movesEmpty}</div>
        ) : (
          pairs.map((pair) => (
            <div key={pair.moveNumber} className="move-row">
              <span className="move-num">{pair.moveNumber}.</span>
              {renderMoveCell(pair.white)}
              {renderMoveCell(pair.black)}
            </div>
          ))
        )}
      </div>

      <div className="moves-footer">
        <div className="nav-group">
          <button
            type="button"
            className="btn btn-icon btn-sm"
            disabled={moves.length === 0 || effectivePly === 0}
            onClick={() => onSelectPly(0)}
          >
            <ChevronFirst size={15} />
          </button>
          <button
            type="button"
            className="btn btn-icon btn-sm"
            disabled={moves.length === 0 || effectivePly <= 0}
            onClick={() => onSelectPly(Math.max(0, effectivePly - 1))}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            className="btn btn-icon btn-sm"
            disabled={moves.length === 0 || effectivePly >= moves.length}
            onClick={() => {
              const next = effectivePly + 1;
              onSelectPly(next >= moves.length ? null : next);
            }}
          >
            <ChevronRight size={15} />
          </button>
          <button
            type="button"
            className="btn btn-icon btn-sm"
            disabled={moves.length === 0 || selectedPly === null}
            onClick={() => onSelectPly(null)}
          >
            <ChevronLast size={15} />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-danger btn-sm"
          disabled={gameOver || moves.length === 0}
          onClick={onResign}
        >
          <Flag size={13} />
          <span>{t.resign}</span>
        </button>
      </div>
    </>
  );
};
