import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Chessground } from "chessground";
import type { Api as ChessgroundApi } from "chessground/api";
import type { DrawShape } from "chessground/draw";
import type { Key } from "chessground/types";
import { Crown, User } from "lucide-react";
import { computeCapturedMaterial } from "../lib/chessUtils";
import type { Translations } from "../lib/i18n";
import type { EngineInfo, PlayerColor, PlayerProfile, Score } from "../types/chess";
import { EvalBar } from "./EvalBar";

export interface PendingPromotion {
  from: Key;
  to: Key;
  color: PlayerColor;
}

interface ChessBoardPanelProps {
  fen: string;
  orientation: PlayerColor;
  turnColor: PlayerColor;
  playerColor: PlayerColor;
  dests: Map<Key, Key[]>;
  lastMove?: [Key, Key];
  inCheck: boolean;
  interactive: boolean;
  autoShapes: DrawShape[];
  evalWhite: Score | null;
  engineThinking: boolean;
  engineInfo: EngineInfo | null;
  profile: PlayerProfile | null;
  pendingPromotion: PendingPromotion | null;
  onSelectPromotion: (piece: "q" | "r" | "b" | "n") => void;
  onCancelPromotion: () => void;
  onUserMove: (from: Key, to: Key) => void;
  reviewLabel: string | null;
  onExitReview: () => void;
  statusMessage: string;
  t: Translations;
}

export const ChessBoardPanel: React.FC<ChessBoardPanelProps> = ({
  fen,
  orientation,
  turnColor,
  playerColor,
  dests,
  lastMove,
  inCheck,
  interactive,
  autoShapes,
  evalWhite,
  engineThinking,
  engineInfo,
  profile,
  pendingPromotion,
  onSelectPromotion,
  onCancelPromotion,
  onUserMove,
  reviewLabel,
  onExitReview,
  statusMessage,
  t,
}) => {
  const measureRef = useRef<HTMLDivElement | null>(null);
  const cgHostRef = useRef<HTMLDivElement | null>(null);
  const cgRef = useRef<ChessgroundApi | null>(null);
  const onUserMoveRef = useRef(onUserMove);
  onUserMoveRef.current = onUserMove;

  // Always snap board size to an exact multiple of 8px so every square & piece aligns to 0.00px
  const [boardPx, setBoardPx] = useState<number>(560);

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;

    const recompute = () => {
      const rect = el.getBoundingClientRect();
      // Reserve space for the top/bottom player strips (116px) and eval bar + padding (44px)
      const availW = Math.max(320, rect.width - 42);
      const availH = Math.max(320, rect.height - 138);
      const raw = Math.min(availW, availH, 656);
      const snapped = Math.max(320, Math.floor(raw / 8) * 8);
      setBoardPx((prev) => (prev === snapped ? prev : snapped));
    };

    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!cgHostRef.current) return;
    const api = Chessground(cgHostRef.current, {
      fen,
      orientation,
      turnColor,
      coordinates: true,
      animation: {
        enabled: true,
        duration: 200,
      },
      highlight: {
        lastMove: true,
        check: true,
      },
      movable: {
        free: false,
        color: interactive ? playerColor : undefined,
        dests: interactive ? dests : new Map(),
        showDests: true,
        events: {
          after: (orig, dest) => {
            onUserMoveRef.current(orig, dest);
          },
        },
      },
      drawable: {
        enabled: true,
        visible: true,
        autoShapes,
      },
    });
    cgRef.current = api;

    return () => {
      api.destroy();
      cgRef.current = null;
    };
    // Mount once; updates flow through api.set(...)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-sync Chessground bounds whenever the exact 8px-snapped board size changes
  useEffect(() => {
    const api = cgRef.current;
    if (!api) return;
    const raf = window.requestAnimationFrame(() => {
      api.redrawAll();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [boardPx]);

  useEffect(() => {
    const api = cgRef.current;
    if (!api) return;
    api.set({
      fen,
      orientation,
      turnColor,
      lastMove,
      check: inCheck,
      movable: {
        free: false,
        color: interactive ? playerColor : undefined,
        dests: interactive ? dests : new Map(),
        showDests: true,
      },
    });
    api.setAutoShapes(autoShapes);
  }, [
    fen,
    orientation,
    turnColor,
    playerColor,
    dests,
    lastMove,
    inCheck,
    interactive,
    autoShapes,
    pendingPromotion,
  ]);

  const captured = useMemo(() => computeCapturedMaterial(fen), [fen]);

  const engineColor: PlayerColor = playerColor === "white" ? "black" : "white";
  const topIsEngine = orientation === playerColor;
  const playerElo = profile?.playerElo ?? 1400;
  const opponentElo = engineInfo?.targetElo ?? profile?.engineUciElo ?? playerElo;

  const renderStrip = (isEngine: boolean) => {
    const color = isEngine ? engineColor : playerColor;
    const isTurn = turnColor === color && !reviewLabel;
    const pieces =
      color === "white" ? captured.capturedByWhite : captured.capturedByBlack;
    const adv =
      color === "white"
        ? captured.materialDiffWhite
        : -captured.materialDiffWhite;

    return (
      <div className={`player-strip ${isTurn ? "active-turn" : ""}`}>
        <div className="player-info">
          <div className="player-avatar">
            {isEngine ? <Crown size={14} /> : <User size={14} />}
          </div>
          <div className="player-name">
            <span>{isEngine ? t.opponent : t.you}</span>
            <span className="player-elo-tag">
              {isEngine ? opponentElo : playerElo}
            </span>
            {isEngine && engineThinking && (
              <span className="thinking-tag">{t.thinking}</span>
            )}
          </div>
        </div>
        <div className="captured-row">
          <span>{pieces.join("")}</span>
          {adv > 0 && <span className="material-adv">+{adv}</span>}
        </div>
      </div>
    );
  };

  const promoIcons =
    pendingPromotion?.color === "white"
      ? [
          { type: "q" as const, icon: "♕" },
          { type: "r" as const, icon: "♖" },
          { type: "b" as const, icon: "♗" },
          { type: "n" as const, icon: "♘" },
        ]
      : [
          { type: "q" as const, icon: "♛" },
          { type: "r" as const, icon: "♜" },
          { type: "b" as const, icon: "♝" },
          { type: "n" as const, icon: "♞" },
        ];

  // Outer stage width matches board + wooden frame (16px) + eval bar & gap (24px)
  const stageWidth = boardPx + 40;

  return (
    <div className="board-column" ref={measureRef}>
      <div className="board-stage" style={{ width: stageWidth }}>
        {renderStrip(topIsEngine)}

        <div className="board-and-eval">
          <EvalBar scoreWhite={evalWhite} orientation={orientation} />

          <div
            className="board-frame"
            style={{ width: boardPx + 16, height: boardPx + 16 }}
          >
            <div
              className="board-inner"
              style={{ width: boardPx, height: boardPx }}
            >
              <div
                ref={cgHostRef}
                className="cg-host"
                style={{ width: boardPx, height: boardPx }}
              />
            </div>

            {pendingPromotion && (
              <div className="promotion-overlay" onClick={onCancelPromotion}>
                <div
                  className="promotion-card"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="promotion-title">{t.promoteTitle}</div>
                  <div className="promotion-buttons">
                    {promoIcons.map((p) => (
                      <button
                        key={p.type}
                        type="button"
                        className="promo-btn"
                        onClick={() => onSelectPromotion(p.type)}
                      >
                        {p.icon}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {renderStrip(!topIsEngine)}

        <div className="board-status-strip">
          <span>{statusMessage}</span>
          {reviewLabel && (
            <div className="review-banner">
              <span>{reviewLabel}</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onExitReview}
                style={{ height: 22, padding: "0 8px", fontSize: 11 }}
              >
                {t.returnToGame}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
