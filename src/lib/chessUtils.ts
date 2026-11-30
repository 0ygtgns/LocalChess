import { Chess, type Square } from "chess.js";
import type { Key } from "chessground/types";
import type { MoveClassification, Score } from "../types/chess";

export const STARTPOS_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export function computeDests(chess: Chess): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  const moves = chess.moves({ verbose: true });
  for (const m of moves) {
    const from = m.from as Key;
    const to = m.to as Key;
    const existing = dests.get(from);
    if (existing) {
      if (!existing.includes(to)) {
        existing.push(to);
      }
    } else {
      dests.set(from, [to]);
    }
  }
  return dests;
}

export function isPromotionMove(chess: Chess, from: Key, to: Key): boolean {
  const piece = chess.get(from as Square);
  if (!piece || piece.type !== "p") return false;
  return (piece.color === "w" && to[1] === "8") || (piece.color === "b" && to[1] === "1");
}

export function parseUciMove(
  uci: string
): { from: Key; to: Key; promotion?: "q" | "r" | "b" | "n" } | null {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2) as Key;
  const to = uci.slice(2, 4) as Key;
  const promo = uci.length >= 5 ? (uci[4] as "q" | "r" | "b" | "n") : undefined;
  return { from, to, promotion: promo };
}

export function formatScore(score: Score | null | undefined): string {
  if (!score) return "0.0";
  if (score.type === "mate") {
    if (score.value === 0) return "#";
    return score.value > 0 ? `+M${score.value}` : `-M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  const sign = pawns > 0 ? "+" : "";
  return `${sign}${pawns.toFixed(1)}`;
}

export function scoreToWhitePercent(score: Score | null | undefined): number {
  if (!score) return 50;
  if (score.type === "mate") {
    return score.value >= 0 ? 97 : 3;
  }
  // Smooth logistic curve: ±400 cp maps near ~88% / ~12%
  const clamped = Math.max(-1200, Math.min(1200, score.value));
  const pct = 50 + 50 * (2 / (1 + Math.exp(-0.0042 * clamped)) - 1);
  return Math.max(4, Math.min(96, pct));
}

export function pvUciToSan(
  fen: string,
  uciMoves: string[],
  maxMoves = 8
): string[] {
  try {
    const temp = new Chess(fen);
    const out: string[] = [];
    for (const uci of uciMoves.slice(0, maxMoves)) {
      const parsed = parseUciMove(uci);
      if (!parsed) break;
      const move = temp.move({
        from: parsed.from,
        to: parsed.to,
        promotion: parsed.promotion,
      });
      if (!move) break;
      out.push(move.san);
    }
    return out;
  } catch {
    return uciMoves.slice(0, maxMoves);
  }
}

export interface CapturedSummary {
  capturedByWhite: string[];
  capturedByBlack: string[];
  materialDiffWhite: number;
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
};

const START_COUNTS: Record<string, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const UNICODE_PIECES: Record<string, Record<string, string>> = {
  w: { q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};

export function computeCapturedMaterial(fen: string): CapturedSummary {
  const chess = new Chess(fen);
  const counts: Record<"w" | "b", Record<string, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };
  let whiteMat = 0;
  let blackMat = 0;

  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === "k") continue;
      counts[sq.color][sq.type] += 1;
      const v = PIECE_VALUES[sq.type] ?? 0;
      if (sq.color === "w") whiteMat += v;
      else blackMat += v;
    }
  }

  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];
  for (const t of ["q", "r", "b", "n", "p"]) {
    const missingBlack = Math.max(0, START_COUNTS[t] - counts.b[t]);
    for (let i = 0; i < missingBlack; i++) {
      capturedByWhite.push(UNICODE_PIECES.b[t]);
    }
    const missingWhite = Math.max(0, START_COUNTS[t] - counts.w[t]);
    for (let i = 0; i < missingWhite; i++) {
      capturedByBlack.push(UNICODE_PIECES.w[t]);
    }
  }

  return {
    capturedByWhite,
    capturedByBlack,
    materialDiffWhite: whiteMat - blackMat,
  };
}

export interface ClassificationMeta {
  label: string;
  symbol: string;
  className: string;
}

export function classificationMeta(
  classification: MoveClassification
): ClassificationMeta {
  switch (classification) {
    case "best":
      return { label: "Best", symbol: "★", className: "badge-best" };
    case "excellent":
      return { label: "Excellent", symbol: "!", className: "badge-excellent" };
    case "good":
      return { label: "Good", symbol: "✓", className: "badge-good" };
    case "inaccuracy":
      return { label: "Inaccuracy", symbol: "?!", className: "badge-inaccuracy" };
    case "mistake":
      return { label: "Mistake", symbol: "?", className: "badge-mistake" };
    case "blunder":
      return { label: "Blunder", symbol: "??", className: "badge-blunder" };
  }
}
