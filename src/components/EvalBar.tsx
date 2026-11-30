import React from "react";
import { scoreToWhitePercent } from "../lib/chessUtils";
import type { PlayerColor, Score } from "../types/chess";

interface EvalBarProps {
  scoreWhite: Score | null;
  orientation: PlayerColor;
}

export const EvalBar: React.FC<EvalBarProps> = ({ scoreWhite, orientation }) => {
  const whitePct = scoreToWhitePercent(scoreWhite);

  const whiteFillStyle: React.CSSProperties =
    orientation === "white"
      ? { bottom: 0, height: `${whitePct}%` }
      : { top: 0, height: `${whitePct}%` };

  return (
    <div className="eval-bar" aria-hidden="true">
      <div className="eval-fill-white" style={whiteFillStyle} />
    </div>
  );
};
