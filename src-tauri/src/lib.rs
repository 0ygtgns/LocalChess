pub mod analyzer;
pub mod commands;
pub mod elo;
pub mod engine;
pub mod uci;

use analyzer::BackgroundAnalyzer;
use commands::{
    enqueue_move_analysis, finish_game, get_app_state, get_game_analyses, request_engine_move,
    reset_profile, set_player_elo, start_new_game, AppState, STARTPOS_FEN,
};
use elo::{EloStore, DEFAULT_PLAYER_ELO};
use engine::PrimaryEngine;
use std::sync::{Arc, Mutex};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app data directory: {}", e))?;
            let profile_path = data_dir.join("player_profile.json");

            let resource_dir = app.path().resource_dir().ok();
            let stockfish_path = uci::resolve_stockfish_path(resource_dir.as_deref());

            let primary_engine = Arc::new(
                PrimaryEngine::new(&stockfish_path, DEFAULT_PLAYER_ELO)
                    .map_err(|e| format!("Primary Stockfish startup error: {}", e))?,
            );
            let (uci_min, uci_max) = primary_engine.bounds();

            let elo_store = EloStore::load_or_create(profile_path, uci_min, uci_max)
                .map_err(|e| format!("Failed to initialize adaptive Elo JSON store: {}", e))?;

            // Sync primary Stockfish UCI_Elo to the persisted player Elo immediately on boot
            primary_engine
                .set_elo(elo_store.profile().player_elo)
                .map_err(|e| format!("Failed to apply persisted UCI_Elo: {}", e))?;

            let analyzer = Arc::new(
                BackgroundAnalyzer::spawn(app.handle().clone(), &stockfish_path)
                    .map_err(|e| format!("Background Stockfish analyzer startup error: {}", e))?,
            );
            analyzer.start_new_game(STARTPOS_FEN.to_string());

            app.manage(AppState {
                primary_engine,
                analyzer,
                elo_store: Mutex::new(elo_store),
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_state,
            start_new_game,
            request_engine_move,
            enqueue_move_analysis,
            get_game_analyses,
            finish_game,
            set_player_elo,
            reset_profile,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Stockfish Adaptive Chess");
}
