import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Square } from "chess.js";
import type { DrawShape } from "chessground/draw";
import type { Key } from "chessground/types";
import {
  BookOpen,
  FlipVertical2,
  ListOrdered,
  Plus,
  Settings,
  Trophy,
} from "lucide-react";
import { BlunderReviewModal } from "./components/BlunderReviewModal";
import {
  ChessBoardPanel,
  type PendingPromotion,
} from "./components/ChessBoardPanel";
import {
  CoachLessonPanel,
  type LessonPreviewMode,
} from "./components/CoachLessonPanel";
import { MatchSetupScreen } from "./components/MatchSetupScreen";
import { MoveHistoryPanel } from "./components/MoveHistoryPanel";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { WelcomeScreen } from "./components/WelcomeScreen";
import {
  computeDests,
  isPromotionMove,
  parseUciMove,
  STARTPOS_FEN,
} from "./lib/chessUtils";
import { buildCoachLesson } from "./lib/coach";
import {
  TRANSLATIONS,
  translateTermination,
  type Language,
} from "./lib/i18n";
import { chessSound, playMoveSound } from "./lib/sound";
import {
  enqueueMoveAnalysis,
  finishGame,
  getAppState,
  isTauriRuntime,
  onAnalysisStatus,
  onAnalysisUpdate,
  requestEngineMove,
  resetProfile,
  setPlayerElo,
  startNewGame,
} from "./lib/tauri";
import type {
  AnalyzerStatus,
  BlunderRecord,
  EngineInfo,
  GameRecord,
  GameResult,
  MoveAnalysisRecord,
  PlayedMove,
  PlayerColor,
  PlayerProfile,
  Score,
} from "./types/chess";

type Screen = "welcome" | "setup" | "game";
type SidebarTab = "game" | "coach";

interface ActiveLessonState {
  record: MoveAnalysisRecord;
  mode: LessonPreviewMode;
}

const VALID_LANGS: Language[] = [
  "tr",
  "en",
  "fr",
  "de",
  "es",
  "ru",
  "ja",
  "zh",
  "ko",
];

function loadSavedLang(): Language {
  try {
    const saved = localStorage.getItem("chess-lang") as Language | null;
    if (saved && VALID_LANGS.includes(saved)) return saved;
  } catch {
    // ignore
  }
  return "tr";
}

function loadSavedVolume(): number {
  try {
    const raw = localStorage.getItem("chess-volume");
    if (raw !== null) {
      const n = Number(raw);
      if (!Number.isNaN(n) && n >= 0 && n <= 100) return n;
    }
  } catch {
    // ignore
  }
  return 75;
}

function loadSavedMuted(): boolean {
  try {
    return localStorage.getItem("chess-muted") === "true";
  } catch {
    return false;
  }
}

export default function App() {
  const chessRef = useRef<Chess>(new Chess());
  const gameSessionRef = useRef<number>(1);
  const finishedCurrentGameRef = useRef<boolean>(false);

  const [screen, setScreen] = useState<Screen>("welcome");
  const [hasStartedAnyGame, setHasStartedAnyGame] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  const [lang, setLang] = useState<Language>(loadSavedLang);
  const [volume, setVolume] = useState<number>(loadSavedVolume);
  const [muted, setMuted] = useState<boolean>(loadSavedMuted);
  const t = TRANSLATIONS[lang];

  const [fen, setFen] = useState<string>(STARTPOS_FEN);
  const [moves, setMoves] = useState<PlayedMove[]>([]);
  const [playerColor, setPlayerColor] = useState<PlayerColor>("white");
  const [orientation, setOrientation] = useState<PlayerColor>("white");
  const [preferredSide, setPreferredSide] = useState<PlayerColor | "random">(
    "white"
  );
  const [movetimeMs, setMovetimeMs] = useState<number>(550);

  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [engineInfo, setEngineInfo] = useState<EngineInfo | null>(null);
  const [analyzerStatus, setAnalyzerStatus] = useState<AnalyzerStatus | null>(
    null
  );
  const [analysesByPly, setAnalysesByPly] = useState<
    Map<number, MoveAnalysisRecord>
  >(new Map());

  const [engineThinking, setEngineThinking] = useState<boolean>(false);
  const [gameOver, setGameOver] = useState<boolean>(false);
  const [customStatus, setCustomStatus] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [pendingPromotion, setPendingPromotion] =
    useState<PendingPromotion | null>(null);
  const [selectedPly, setSelectedPly] = useState<number | null>(null);
  const [activeLesson, setActiveLesson] = useState<ActiveLessonState | null>(
    null
  );
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("game");

  const [lastGameRecord, setLastGameRecord] = useState<GameRecord | null>(null);
  const [showReviewModal, setShowReviewModal] = useState<boolean>(false);

  // Keep audio engine in sync with volume & mute state
  useEffect(() => {
    chessSound.setVolume(volume / 100);
    chessSound.setMuted(muted);
    try {
      localStorage.setItem("chess-volume", String(volume));
      localStorage.setItem("chess-muted", String(muted));
    } catch {
      // ignore
    }
  }, [volume, muted]);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem("chess-lang", lang);
    } catch {
      // ignore
    }
  }, [lang]);

  const showError = useCallback((msg: string) => {
    setErrorMessage(msg);
    window.setTimeout(() => {
      setErrorMessage((cur) => (cur === msg ? null : cur));
    }, 5500);
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let unlistenUpdate: (() => void) | null = null;
    let unlistenStatus: (() => void) | null = null;
    let active = true;

    (async () => {
      try {
        const boot = await getAppState();
        if (!active) return;
        setProfile(boot.profile);
        setEngineInfo(boot.engine);
        setAnalyzerStatus(boot.analyzer);
        const map = new Map<number, MoveAnalysisRecord>();
        for (const rec of boot.analyses) {
          map.set(rec.ply, rec);
        }
        setAnalysesByPly(map);

        unlistenUpdate = await onAnalysisUpdate((rec) => {
          setAnalysesByPly((prev) => {
            const next = new Map(prev);
            next.set(rec.ply, rec);
            return next;
          });
        });

        unlistenStatus = await onAnalysisStatus((st) => {
          setAnalyzerStatus(st);
        });
      } catch (err) {
        showError(String(err));
      }
    })();

    return () => {
      active = false;
      unlistenUpdate?.();
      unlistenStatus?.();
    };
  }, [showError]);

  const concludeGame = useCallback(
    async (
      result: GameResult,
      termination: string,
      colorForPlayer: PlayerColor,
      totalPlies: number
    ) => {
      if (finishedCurrentGameRef.current) return;
      finishedCurrentGameRef.current = true;
      setGameOver(true);
      setEngineThinking(false);
      setCustomStatus(t.gameEndedNote(translateTermination(termination, lang)));

      chessSound.play("gameEnd");

      if (!isTauriRuntime()) return;

      try {
        const resp = await finishGame({
          playerColor: colorForPlayer,
          result,
          termination,
          totalPlies,
        });
        setProfile(resp.profile);
        setEngineInfo(resp.engine);
        const map = new Map<number, MoveAnalysisRecord>();
        for (const rec of resp.allAnalyses) {
          map.set(rec.ply, rec);
        }
        setAnalysesByPly(map);
        setLastGameRecord(resp.gameRecord);
        setShowReviewModal(true);
      } catch (err) {
        showError(String(err));
      }
    },
    [lang, showError, t]
  );

  const checkTerminalState = useCallback(
    (chess: Chess, colorForPlayer: PlayerColor, totalPlies: number): boolean => {
      if (!chess.isGameOver()) return false;
      if (chess.isCheckmate()) {
        const loserColor: PlayerColor = chess.turn() === "w" ? "white" : "black";
        const result: GameResult = loserColor === colorForPlayer ? "loss" : "win";
        void concludeGame(result, "Checkmate", colorForPlayer, totalPlies);
        return true;
      }
      let termination = "Draw";
      if (chess.isStalemate()) termination = "Stalemate";
      else if (chess.isThreefoldRepetition())
        termination = "Threefold repetition";
      else if (chess.isInsufficientMaterial())
        termination = "Insufficient material";
      else if (chess.isDraw()) termination = "50-move draw";

      void concludeGame("draw", termination, colorForPlayer, totalPlies);
      return true;
    },
    [concludeGame]
  );

  const triggerEngineTurn = useCallback(
    async (
      sessionId: number,
      currentFen: string,
      colorForPlayer: PlayerColor,
      currentPlies: number
    ) => {
      if (!isTauriRuntime()) return;
      setEngineThinking(true);
      setCustomStatus(null);

      try {
        const res = await requestEngineMove(currentFen, movetimeMs);
        if (
          sessionId !== gameSessionRef.current ||
          finishedCurrentGameRef.current
        ) {
          return;
        }
        if (!res.bestMove) {
          setEngineThinking(false);
          return;
        }

        const parsed = parseUciMove(res.bestMove);
        if (!parsed) {
          setEngineThinking(false);
          return;
        }

        const chess = chessRef.current;
        const fenBefore = chess.fen();
        const moverColor: PlayerColor = chess.turn() === "w" ? "white" : "black";
        const applied = chess.move({
          from: parsed.from as Square,
          to: parsed.to as Square,
          promotion: parsed.promotion,
        });

        if (!applied) {
          setEngineThinking(false);
          return;
        }

        playMoveSound({
          san: applied.san,
          captured: applied.captured,
          promotion: applied.promotion,
          isCheck: chess.inCheck(),
        });

        const fenAfter = chess.fen();
        const ply = currentPlies + 1;
        const uci = `${applied.from}${applied.to}${applied.promotion ?? ""}`;
        const played: PlayedMove = {
          ply,
          moveNumber: Math.ceil(ply / 2),
          color: moverColor,
          san: applied.san,
          uci,
          from: applied.from,
          to: applied.to,
          fenBefore,
          fenAfter,
        };

        setFen(fenAfter);
        setMoves((prev) => [...prev, played]);
        setEngineThinking(false);

        const isOver = chess.isGameOver();
        const isMate = chess.isCheckmate();

        void enqueueMoveAnalysis({
          ply,
          moveUci: uci,
          moveSan: applied.san,
          moverColor,
          fenBefore,
          fenAfter,
          isGameOver: isOver,
          isCheckmate: isMate,
        }).catch(() => {});

        checkTerminalState(chess, colorForPlayer, ply);
      } catch (err) {
        setEngineThinking(false);
        showError(String(err));
      }
    },
    [checkTerminalState, movetimeMs, showError]
  );

  const commitPlayerMove = useCallback(
    (from: Key, to: Key, promotion?: "q" | "r" | "b" | "n") => {
      const chess = chessRef.current;
      const fenBefore = chess.fen();
      const moverColor: PlayerColor = chess.turn() === "w" ? "white" : "black";

      const applied = chess.move({
        from: from as Square,
        to: to as Square,
        promotion,
      });

      if (!applied) {
        setFen(fenBefore);
        return;
      }

      playMoveSound({
        san: applied.san,
        captured: applied.captured,
        promotion: applied.promotion,
        isCheck: chess.inCheck(),
      });

      const fenAfter = chess.fen();
      const ply = moves.length + 1;
      const uci = `${applied.from}${applied.to}${applied.promotion ?? ""}`;
      const played: PlayedMove = {
        ply,
        moveNumber: Math.ceil(ply / 2),
        color: moverColor,
        san: applied.san,
        uci,
        from: applied.from,
        to: applied.to,
        fenBefore,
        fenAfter,
      };

      setFen(fenAfter);
      setMoves((prev) => [...prev, played]);
      setSelectedPly(null);
      setActiveLesson(null);
      setCustomStatus(null);

      const isOver = chess.isGameOver();
      const isMate = chess.isCheckmate();

      if (isTauriRuntime()) {
        void enqueueMoveAnalysis({
          ply,
          moveUci: uci,
          moveSan: applied.san,
          moverColor,
          fenBefore,
          fenAfter,
          isGameOver: isOver,
          isCheckmate: isMate,
        }).catch(() => {});
      }

      if (!checkTerminalState(chess, playerColor, ply)) {
        void triggerEngineTurn(
          gameSessionRef.current,
          fenAfter,
          playerColor,
          ply
        );
      }
    },
    [checkTerminalState, moves.length, playerColor, triggerEngineTurn]
  );

  const handleUserMove = useCallback(
    (from: Key, to: Key) => {
      if (gameOver || engineThinking || selectedPly !== null || activeLesson) {
        return;
      }
      const chess = chessRef.current;
      const turn: PlayerColor = chess.turn() === "w" ? "white" : "black";
      if (turn !== playerColor) return;

      if (isPromotionMove(chess, from, to)) {
        setPendingPromotion({ from, to, color: playerColor });
        return;
      }
      commitPlayerMove(from, to);
    },
    [
      activeLesson,
      commitPlayerMove,
      engineThinking,
      gameOver,
      playerColor,
      selectedPly,
    ]
  );

  const launchMatch = useCallback(
    async (targetElo: number, sideChoice: PlayerColor | "random") => {
      chessSound.warmup();
      setPreferredSide(sideChoice);

      const chosenColor: PlayerColor =
        sideChoice === "random"
          ? Math.random() < 0.5
            ? "white"
            : "black"
          : sideChoice;

      gameSessionRef.current += 1;
      const sessionId = gameSessionRef.current;
      finishedCurrentGameRef.current = false;

      chessRef.current = new Chess();
      setFen(STARTPOS_FEN);
      setMoves([]);
      setAnalysesByPly(new Map());
      setPlayerColor(chosenColor);
      setOrientation(chosenColor);
      setGameOver(false);
      setEngineThinking(false);
      setSelectedPly(null);
      setActiveLesson(null);
      setPendingPromotion(null);
      setShowReviewModal(false);
      setCustomStatus(null);
      setSidebarTab("game");
      setHasStartedAnyGame(true);
      setScreen("game");

      chessSound.play("gameStart");

      if (isTauriRuntime()) {
        try {
          if (profile?.playerElo !== targetElo) {
            const [nextProfile, nextEngine] = await setPlayerElo(targetElo);
            setProfile(nextProfile);
            setEngineInfo(nextEngine);
          }
          const res = await startNewGame(STARTPOS_FEN);
          setEngineInfo(res.engine);
          setProfile(res.profile);
        } catch (err) {
          showError(String(err));
          return;
        }

        if (chosenColor === "black") {
          void triggerEngineTurn(sessionId, STARTPOS_FEN, chosenColor, 0);
        }
      }
    },
    [profile?.playerElo, showError, triggerEngineTurn]
  );

  const handleResign = useCallback(() => {
    if (gameOver || moves.length === 0) return;
    void concludeGame("loss", "Resignation", playerColor, moves.length);
  }, [concludeGame, gameOver, moves.length, playerColor]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSettingsOpen(false);
        setPendingPromotion(null);
        setActiveLesson(null);
        setSelectedPly(null);
        return;
      }
      if (
        screen !== "game" ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        setActiveLesson(null);
        setSelectedPly((cur) => {
          const eff = cur === null ? moves.length : cur;
          return Math.max(0, eff - 1);
        });
      } else if (e.key === "ArrowRight") {
        setActiveLesson(null);
        setSelectedPly((cur) => {
          if (cur === null) return null;
          const next = cur + 1;
          return next >= moves.length ? null : next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moves.length, screen]);

  const allAnalysesSorted = useMemo(
    () => Array.from(analysesByPly.values()).sort((a, b) => a.ply - b.ply),
    [analysesByPly]
  );

  const playerMistakes = useMemo(
    () =>
      allAnalysesSorted.filter(
        (rec) =>
          rec.moverColor === playerColor &&
          (rec.classification === "blunder" ||
            rec.classification === "mistake" ||
            rec.classification === "inaccuracy")
      ),
    [allAnalysesSorted, playerColor]
  );

  const coachDisplayRecord = useMemo<MoveAnalysisRecord | null>(() => {
    if (activeLesson) return activeLesson.record;
    if (selectedPly !== null && selectedPly > 0) {
      return analysesByPly.get(selectedPly) ?? null;
    }
    if (playerMistakes.length > 0) {
      return playerMistakes[playerMistakes.length - 1];
    }
    if (allAnalysesSorted.length > 0) {
      return allAnalysesSorted[allAnalysesSorted.length - 1];
    }
    return null;
  }, [
    activeLesson,
    allAnalysesSorted,
    analysesByPly,
    playerMistakes,
    selectedPly,
  ]);

  const miniCoachNote = useMemo(() => {
    const targetPly =
      selectedPly !== null && selectedPly > 0
        ? selectedPly
        : moves.length > 0
        ? moves[moves.length - 1].ply
        : null;
    if (!targetPly) return t.coachClickHint;
    const rec = analysesByPly.get(targetPly);
    if (!rec) return t.coachChecking;
    const lesson = buildCoachLesson(rec, lang);
    return lesson.isMistakeOrWorse ? lesson.whyMistake : lesson.whatHappened;
  }, [analysesByPly, lang, moves, selectedPly, t]);

  const openBlunderAsLesson = useCallback(
    (b: BlunderRecord) => {
      const existing = analysesByPly.get(b.ply);
      const record: MoveAnalysisRecord = existing ?? {
        gameId: 0,
        ply: b.ply,
        moveNumber: b.moveNumber,
        moveUci: b.moveUci,
        moveSan: b.moveSan,
        moverColor: b.moverColor,
        fenBefore: b.fenBefore,
        fenAfter: b.fenAfter,
        bestMoveUci: b.bestMoveUci,
        evalBeforeWhite: b.evalBeforeWhite,
        evalAfterWhite: b.evalAfterWhite,
        cpLoss: b.cpLoss,
        classification: b.classification,
        depth: 15,
        topLinesBefore: b.topLines,
        topLinesAfter: [],
      };
      setSelectedPly(null);
      setActiveLesson({ record, mode: "before" });
      setSidebarTab("coach");
      setScreen("game");
    },
    [analysesByPly]
  );

  const boardView = useMemo(() => {
    if (activeLesson) {
      const { record, mode } = activeLesson;
      let displayFen = record.fenBefore;
      let lastMove: [Key, Key] | undefined;
      const shapes: DrawShape[] = [];

      if (mode === "before") {
        displayFen = record.fenBefore;
        const playedP = parseUciMove(record.moveUci);
        if (playedP) {
          shapes.push({ orig: playedP.from, dest: playedP.to, brush: "red" });
        }
        if (record.bestMoveUci) {
          const bestP = parseUciMove(record.bestMoveUci);
          if (bestP) {
            shapes.push({ orig: bestP.from, dest: bestP.to, brush: "yellow" });
          }
        }
      } else if (mode === "played") {
        displayFen = record.fenAfter;
        const playedP = parseUciMove(record.moveUci);
        if (playedP) lastMove = [playedP.from, playedP.to];
        const refutation = record.topLinesAfter[0]?.pv[0];
        if (refutation) {
          const rp = parseUciMove(refutation);
          if (rp) shapes.push({ orig: rp.from, dest: rp.to, brush: "red" });
        }
      } else if (mode === "best" && record.bestMoveUci) {
        const tempBest = new Chess(record.fenBefore);
        const bestP = parseUciMove(record.bestMoveUci);
        if (bestP) {
          const ok = tempBest.move({
            from: bestP.from as Square,
            to: bestP.to as Square,
            promotion: bestP.promotion,
          });
          if (ok) {
            displayFen = tempBest.fen();
            lastMove = [bestP.from, bestP.to];
            shapes.push({ orig: bestP.from, dest: bestP.to, brush: "yellow" });
          }
        }
      }

      const temp = new Chess(displayFen);
      const moveLabel = `${record.moveNumber}${
        record.moverColor === "black" ? "…" : "."
      } ${record.moveSan}`;

      return {
        fen: displayFen,
        turnColor: (temp.turn() === "w" ? "white" : "black") as PlayerColor,
        inCheck: temp.inCheck(),
        lastMove,
        dests: new Map<Key, Key[]>(),
        interactive: false,
        autoShapes: shapes,
        evalWhite:
          mode === "played"
            ? record.evalAfterWhite
            : (record.evalBeforeWhite as Score | null),
        reviewLabel: t.lessonBanner(moveLabel),
      };
    }

    if (selectedPly !== null) {
      const targetFen =
        selectedPly === 0
          ? STARTPOS_FEN
          : moves[selectedPly - 1]?.fenAfter ?? fen;
      const targetMove = selectedPly > 0 ? moves[selectedPly - 1] : undefined;
      const temp = new Chess(targetFen);
      const analysis =
        selectedPly > 0 ? analysesByPly.get(selectedPly) : undefined;
      return {
        fen: targetFen,
        turnColor: (temp.turn() === "w" ? "white" : "black") as PlayerColor,
        inCheck: temp.inCheck(),
        lastMove: targetMove
          ? ([targetMove.from as Key, targetMove.to as Key] as [Key, Key])
          : undefined,
        dests: new Map<Key, Key[]>(),
        interactive: false,
        autoShapes: [] as DrawShape[],
        evalWhite:
          analysis?.evalAfterWhite ?? ({ type: "cp", value: 20 } as Score),
        reviewLabel: t.inspectingMove(Math.ceil(selectedPly / 2)),
      };
    }

    const liveChess = chessRef.current;
    const liveTurn: PlayerColor = liveChess.turn() === "w" ? "white" : "black";
    const lastPlayed = moves[moves.length - 1];
    const latestAnalysis =
      lastPlayed != null ? analysesByPly.get(lastPlayed.ply) : undefined;

    let latestEval: Score | null = latestAnalysis?.evalAfterWhite ?? null;
    if (!latestAnalysis && analysesByPly.size > 0) {
      const maxPly = Math.max(...analysesByPly.keys());
      latestEval = analysesByPly.get(maxPly)?.evalAfterWhite ?? null;
    }

    const canInteract =
      !gameOver && !engineThinking && liveTurn === playerColor;

    return {
      fen,
      turnColor: liveTurn,
      inCheck: liveChess.inCheck(),
      lastMove: lastPlayed
        ? ([lastPlayed.from as Key, lastPlayed.to as Key] as [Key, Key])
        : undefined,
      dests: canInteract ? computeDests(liveChess) : new Map<Key, Key[]>(),
      interactive: canInteract,
      autoShapes: [] as DrawShape[],
      evalWhite: latestEval,
      reviewLabel: null as string | null,
    };
  }, [
    activeLesson,
    analysesByPly,
    engineThinking,
    fen,
    gameOver,
    moves,
    playerColor,
    selectedPly,
    t,
  ]);

  const statusMessage = useMemo(() => {
    if (!isTauriRuntime()) return t.previewNotice;
    if (customStatus) return customStatus;
    if (engineThinking) return t.opponentTurn;
    const colorName = playerColor === "white" ? t.white : t.black;
    return chessRef.current.inCheck()
      ? t.yourTurnCheck(colorName)
      : t.yourTurn(colorName);
  }, [customStatus, engineThinking, playerColor, t]);

  const currentElo = profile?.playerElo ?? 1400;

  return (
    <>
      {screen === "welcome" && (
        <WelcomeScreen
          currentElo={currentElo}
          hasActiveGame={hasStartedAnyGame && !gameOver}
          lang={lang}
          t={t}
          onChangeLang={setLang}
          onPlay={() => {
            chessSound.warmup();
            setScreen("setup");
          }}
          onResume={() => setScreen("game")}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {screen === "setup" && (
        <MatchSetupScreen
          currentElo={currentElo}
          initialSide={preferredSide}
          t={t}
          onBack={() => setScreen("welcome")}
          onOpenSettings={() => setSettingsOpen(true)}
          onStartMatch={launchMatch}
        />
      )}

      {screen === "game" && (
        <div className="app-shell screen-enter">
          <header className="topbar">
            <button
              type="button"
              className="brand-button"
              onClick={() => setScreen("welcome")}
            >
              <div className="brand-mark">♔</div>
              <div className="brand-title">{t.appName}</div>
            </button>

            <div className="topbar-right">
              <div className="rating-chip">
                <span>{t.rating}</span>
                <strong>{currentElo}</strong>
              </div>

              <button
                type="button"
                className="btn btn-icon"
                onClick={() =>
                  setOrientation((o) => (o === "white" ? "black" : "white"))
                }
                title={t.flipBoard}
              >
                <FlipVertical2 size={15} />
              </button>

              {lastGameRecord && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setShowReviewModal(true)}
                >
                  <Trophy size={14} color="var(--brass-light)" />
                  <span>{t.matchSummary}</span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setScreen("setup")}
              >
                <Plus size={14} />
                <span>{t.newGame}</span>
              </button>

              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setSettingsOpen(true)}
                title={t.settings}
              >
                <Settings size={15} />
              </button>
            </div>
          </header>

          <main className="workspace">
            <ChessBoardPanel
              fen={boardView.fen}
              orientation={orientation}
              turnColor={boardView.turnColor}
              playerColor={playerColor}
              dests={boardView.dests}
              lastMove={boardView.lastMove}
              inCheck={boardView.inCheck}
              interactive={boardView.interactive}
              autoShapes={boardView.autoShapes}
              evalWhite={boardView.evalWhite}
              engineThinking={engineThinking}
              engineInfo={engineInfo}
              profile={profile}
              pendingPromotion={pendingPromotion}
              onSelectPromotion={(piece) => {
                if (!pendingPromotion) return;
                const { from, to } = pendingPromotion;
                setPendingPromotion(null);
                commitPlayerMove(from, to, piece);
              }}
              onCancelPromotion={() => setPendingPromotion(null)}
              onUserMove={handleUserMove}
              reviewLabel={boardView.reviewLabel}
              onExitReview={() => {
                setActiveLesson(null);
                setSelectedPly(null);
              }}
              statusMessage={statusMessage}
              t={t}
            />

            <aside className="sidebar">
              <div className="sidebar-tabs">
                <button
                  type="button"
                  className={`tab-btn ${sidebarTab === "game" ? "active" : ""}`}
                  onClick={() => setSidebarTab("game")}
                >
                  <ListOrdered size={14} />
                  <span>{t.tabMoves}</span>
                </button>
                <button
                  type="button"
                  className={`tab-btn ${
                    sidebarTab === "coach" ? "active" : ""
                  }`}
                  onClick={() => {
                    setSidebarTab("coach");
                    if (!activeLesson && playerMistakes.length > 0) {
                      setActiveLesson({
                        record: playerMistakes[playerMistakes.length - 1],
                        mode: "before",
                      });
                    }
                  }}
                >
                  <BookOpen size={14} />
                  <span>{t.tabCoach}</span>
                  {playerMistakes.length > 0 && (
                    <span className="tab-count">{playerMistakes.length}</span>
                  )}
                </button>
              </div>

              <div className="sidebar-body">
                {sidebarTab === "game" && (
                  <>
                    <div className="coach-mini-strip">
                      <div className="coach-mini-header">
                        <div className="coach-mini-title">
                          <BookOpen size={14} />
                          <span>{t.coachTitle}</span>
                        </div>
                        {playerMistakes.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{
                              height: 24,
                              padding: "0 8px",
                              fontSize: 11.5,
                            }}
                            onClick={() => {
                              setActiveLesson({
                                record:
                                  playerMistakes[playerMistakes.length - 1],
                                mode: "before",
                              });
                              setSidebarTab("coach");
                            }}
                          >
                            {t.coachOpenLesson}
                          </button>
                        )}
                      </div>
                      <div className="coach-mini-note">{miniCoachNote}</div>
                    </div>

                    <MoveHistoryPanel
                      moves={moves}
                      analysesByPly={analysesByPly}
                      selectedPly={selectedPly}
                      onSelectPly={(p) => {
                        setActiveLesson(null);
                        setSelectedPly(p);
                      }}
                      gameOver={gameOver}
                      onResign={handleResign}
                      t={t}
                    />
                  </>
                )}

                {sidebarTab === "coach" && (
                  <CoachLessonPanel
                    allAnalyses={allAnalysesSorted}
                    playerMistakes={playerMistakes}
                    activeRecord={coachDisplayRecord}
                    previewMode={activeLesson?.mode ?? "before"}
                    analyzerStatus={analyzerStatus}
                    lang={lang}
                    t={t}
                    onSelectRecord={(rec, mode = "before") => {
                      setSelectedPly(null);
                      setActiveLesson({ record: rec, mode });
                    }}
                    onChangePreviewMode={(mode) => {
                      if (coachDisplayRecord) {
                        setSelectedPly(null);
                        setActiveLesson({ record: coachDisplayRecord, mode });
                      }
                    }}
                  />
                )}
              </div>
            </aside>
          </main>
        </div>
      )}

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        lang={lang}
        onChangeLang={setLang}
        volume={volume}
        muted={muted}
        onChangeVolume={(val) => {
          setVolume(val);
          if (val > 0 && muted) setMuted(false);
        }}
        onToggleMuted={() => setMuted((m) => !m)}
        movetimeMs={movetimeMs}
        onChangeMovetimeMs={setMovetimeMs}
        onResetProfile={async () => {
          if (!isTauriRuntime()) return;
          const [nextProfile, nextEngine] = await resetProfile();
          setProfile(nextProfile);
          setEngineInfo(nextEngine);
          setLastGameRecord(null);
        }}
        onOpenGameRecord={(rec) => {
          setLastGameRecord(rec);
          setShowReviewModal(true);
        }}
        t={t}
      />

      {showReviewModal && lastGameRecord && (
        <BlunderReviewModal
          record={lastGameRecord}
          lang={lang}
          t={t}
          onInspectBlunder={openBlunderAsLesson}
          onOpenCoachTab={() => {
            if (playerMistakes.length > 0) {
              setActiveLesson({
                record: playerMistakes[0],
                mode: "before",
              });
            }
            setSidebarTab("coach");
            setScreen("game");
          }}
          onNewGame={() => {
            setShowReviewModal(false);
            void launchMatch(
              lastGameRecord.eloAfter,
              preferredSide
            );
          }}
          onClose={() => setShowReviewModal(false)}
        />
      )}

      {errorMessage && <div className="error-toast">{errorMessage}</div>}
    </>
  );
}
