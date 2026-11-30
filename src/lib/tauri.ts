import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AnalyzerStatus,
  BestMoveResult,
  BootstrapResponse,
  EngineInfo,
  FinishGameRequest,
  FinishGameResponse,
  MoveAnalysisRecord,
  MoveAnalysisRequest,
  NewGameResponse,
  PlayerProfile,
} from "../types/chess";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getAppState(): Promise<BootstrapResponse> {
  return invoke<BootstrapResponse>("get_app_state");
}

export async function startNewGame(initialFen?: string): Promise<NewGameResponse> {
  return invoke<NewGameResponse>("start_new_game", {
    initialFen: initialFen ?? null,
  });
}

export async function requestEngineMove(
  fen: string,
  movetimeMs = 550
): Promise<BestMoveResult> {
  return invoke<BestMoveResult>("request_engine_move", {
    fen,
    movetimeMs,
  });
}

export async function enqueueMoveAnalysis(
  request: MoveAnalysisRequest
): Promise<void> {
  return invoke<void>("enqueue_move_analysis", { request });
}

export async function getGameAnalyses(): Promise<MoveAnalysisRecord[]> {
  return invoke<MoveAnalysisRecord[]>("get_game_analyses");
}

export async function finishGame(
  request: FinishGameRequest
): Promise<FinishGameResponse> {
  return invoke<FinishGameResponse>("finish_game", { request });
}

export async function setPlayerElo(
  newElo: number
): Promise<[PlayerProfile, EngineInfo]> {
  return invoke<[PlayerProfile, EngineInfo]>("set_player_elo", { newElo });
}

export async function resetProfile(): Promise<[PlayerProfile, EngineInfo]> {
  return invoke<[PlayerProfile, EngineInfo]>("reset_profile");
}

export async function onAnalysisUpdate(
  cb: (record: MoveAnalysisRecord) => void
): Promise<UnlistenFn> {
  return listen<MoveAnalysisRecord>("analysis-update", (event) => {
    cb(event.payload);
  });
}

export async function onAnalysisStatus(
  cb: (status: AnalyzerStatus) => void
): Promise<UnlistenFn> {
  return listen<AnalyzerStatus>("analysis-status", (event) => {
    cb(event.payload);
  });
}
