use crate::analyzer::{
    AnalyzerStatus, BackgroundAnalyzer, MoveAnalysisRecord, MoveAnalysisRequest,
};
use crate::elo::{EloStore, GameRecord, GameResult, PlayerProfile};
use crate::engine::{EngineInfo, PrimaryEngine};
use crate::uci::BestMoveResult;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use tauri::State;

pub const STARTPOS_FEN: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

pub struct AppState {
    pub primary_engine: Arc<PrimaryEngine>,
    pub analyzer: Arc<BackgroundAnalyzer>,
    pub elo_store: Mutex<EloStore>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapResponse {
    pub profile: PlayerProfile,
    pub engine: EngineInfo,
    pub analyzer: AnalyzerStatus,
    pub analyses: Vec<MoveAnalysisRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewGameResponse {
    pub game_id: u64,
    pub engine: EngineInfo,
    pub profile: PlayerProfile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinishGameRequest {
    pub player_color: String,
    pub result: GameResult,
    pub termination: String,
    pub total_plies: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinishGameResponse {
    pub profile: PlayerProfile,
    pub engine: EngineInfo,
    pub game_record: GameRecord,
    pub all_analyses: Vec<MoveAnalysisRecord>,
}

#[tauri::command]
pub fn get_app_state(state: State<'_, AppState>) -> Result<BootstrapResponse, String> {
    let profile = state
        .elo_store
        .lock()
        .map_err(|_| "Elo store lock poisoned".to_string())?
        .profile()
        .clone();

    Ok(BootstrapResponse {
        profile,
        engine: state.primary_engine.info(),
        analyzer: state.analyzer.status(),
        analyses: state.analyzer.current_records(),
    })
}

#[tauri::command]
pub fn start_new_game(
    initial_fen: Option<String>,
    state: State<'_, AppState>,
) -> Result<NewGameResponse, String> {
    let profile = state
        .elo_store
        .lock()
        .map_err(|_| "Elo store lock poisoned".to_string())?
        .profile()
        .clone();

    let engine = state.primary_engine.new_game(profile.player_elo)?;
    let fen = initial_fen.unwrap_or_else(|| STARTPOS_FEN.to_string());
    let game_id = state.analyzer.start_new_game(fen);

    Ok(NewGameResponse {
        game_id,
        engine,
        profile,
    })
}

#[tauri::command]
pub async fn request_engine_move(
    fen: String,
    movetime_ms: Option<u64>,
    state: State<'_, AppState>,
) -> Result<BestMoveResult, String> {
    let engine = Arc::clone(&state.primary_engine);
    let time = movetime_ms.unwrap_or(550);
    tauri::async_runtime::spawn_blocking(move || engine.best_move(&fen, time))
        .await
        .map_err(|e| format!("Engine task join error: {}", e))?
}

#[tauri::command]
pub fn enqueue_move_analysis(
    request: MoveAnalysisRequest,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.analyzer.enqueue_move(request)
}

#[tauri::command]
pub fn get_game_analyses(state: State<'_, AppState>) -> Result<Vec<MoveAnalysisRecord>, String> {
    Ok(state.analyzer.current_records())
}

#[tauri::command]
pub async fn finish_game(
    request: FinishGameRequest,
    state: State<'_, AppState>,
) -> Result<FinishGameResponse, String> {
    // Wait on a blocking thread for the secondary Stockfish process to finish remaining plies.
    let analyzer = Arc::clone(&state.analyzer);
    let player_color = request.player_color.clone();
    let summary = tauri::async_runtime::spawn_blocking(move || {
        analyzer.flush();
        analyzer.summarize_for_player(&player_color)
    })
    .await
    .map_err(|e| format!("Analyzer flush failed: {}", e))?;

    let (profile, game_record) = {
        let mut store = state
            .elo_store
            .lock()
            .map_err(|_| "Elo store lock poisoned".to_string())?;
        let record = store.profile_mut().record_game(
            request.player_color,
            request.result,
            request.termination,
            summary.player_acpl,
            summary.engine_acpl,
            summary.player_accuracy,
            summary.blunders_count,
            summary.mistakes_count,
            summary.inaccuracies_count,
            request.total_plies,
            summary.blunders,
        );
        store.save()?;
        (store.profile().clone(), record)
    };

    // Immediately push the newly adapted Elo to the primary Stockfish process's UCI_Elo!
    state.primary_engine.set_elo(profile.player_elo)?;
    let engine = state.primary_engine.info();

    Ok(FinishGameResponse {
        profile,
        engine,
        game_record,
        all_analyses: summary.all_records,
    })
}

#[tauri::command]
pub fn set_player_elo(
    new_elo: i32,
    state: State<'_, AppState>,
) -> Result<(PlayerProfile, EngineInfo), String> {
    let profile = {
        let mut store = state
            .elo_store
            .lock()
            .map_err(|_| "Elo store lock poisoned".to_string())?;
        store.profile_mut().set_elo(new_elo);
        store.save()?;
        store.profile().clone()
    };

    state.primary_engine.set_elo(profile.player_elo)?;
    let engine = state.primary_engine.info();
    Ok((profile, engine))
}

#[tauri::command]
pub fn reset_profile(state: State<'_, AppState>) -> Result<(PlayerProfile, EngineInfo), String> {
    let profile = {
        let mut store = state
            .elo_store
            .lock()
            .map_err(|_| "Elo store lock poisoned".to_string())?;
        store.reset()?
    };

    state.primary_engine.set_elo(profile.player_elo)?;
    let engine = state.primary_engine.info();
    Ok((profile, engine))
}
