use crate::elo::{BlunderRecord, MoveClassification};
use crate::uci::{
    fen_side_to_move_is_white, PositionAnalysis, PvLine, Score, UciProcess,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

pub const ANALYZER_MULTIPV: u8 = 3;
pub const ANALYZER_DEPTH: u8 = 15;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveAnalysisRequest {
    pub ply: u32,
    pub move_uci: String,
    pub move_san: String,
    pub mover_color: String,
    pub fen_before: String,
    pub fen_after: String,
    pub is_game_over: bool,
    pub is_checkmate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveAnalysisRecord {
    pub game_id: u64,
    pub ply: u32,
    pub move_number: u32,
    pub move_uci: String,
    pub move_san: String,
    pub mover_color: String,
    pub fen_before: String,
    pub fen_after: String,
    pub best_move_uci: Option<String>,
    pub eval_before_white: Score,
    pub eval_after_white: Score,
    pub cp_loss: i32,
    pub classification: MoveClassification,
    pub depth: u8,
    pub top_lines_before: Vec<PvLine>,
    pub top_lines_after: Vec<PvLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzerStatus {
    pub busy: bool,
    pub pending_jobs: usize,
    pub current_ply: Option<u32>,
    pub multipv: u8,
    pub depth: u8,
    pub engine_name: String,
}

#[derive(Debug, Clone, Default)]
pub struct GameAnalysisState {
    pub game_id: u64,
    pub records: Vec<MoveAnalysisRecord>,
    pub latest_position_lines: Vec<PvLine>,
    pub latest_eval_white: Option<Score>,
}

#[derive(Debug, Clone)]
pub struct GameSummaryStats {
    pub player_acpl: f64,
    pub engine_acpl: f64,
    pub player_accuracy: f64,
    pub blunders_count: u32,
    pub mistakes_count: u32,
    pub inaccuracies_count: u32,
    pub blunders: Vec<BlunderRecord>,
    pub all_records: Vec<MoveAnalysisRecord>,
}

enum AnalyzerJob {
    ResetGame {
        game_id: u64,
        initial_fen: String,
    },
    AnalyzeMove {
        game_id: u64,
        req: MoveAnalysisRequest,
    },
    Flush {
        reply: mpsc::SyncSender<()>,
    },
    Shutdown,
}

pub struct BackgroundAnalyzer {
    tx: Mutex<Sender<AnalyzerJob>>,
    active_game_id: Arc<AtomicU64>,
    pending_jobs: Arc<AtomicUsize>,
    state: Arc<Mutex<GameAnalysisState>>,
    engine_name: String,
}

impl BackgroundAnalyzer {
    pub fn spawn(app: AppHandle, binary_path: &str) -> Result<Self, String> {
        let mut process = UciProcess::spawn(binary_path)?;
        let engine_name = process.engine_name.clone();
        process.set_option("UCI_LimitStrength", "false")?;
        process.set_option("MultiPV", &ANALYZER_MULTIPV.to_string())?;
        process.set_option("Threads", "2")?;
        process.set_option("Hash", "64")?;
        process.wait_ready()?;

        let (tx, rx) = mpsc::channel::<AnalyzerJob>();
        let active_game_id = Arc::new(AtomicU64::new(1));
        let pending_jobs = Arc::new(AtomicUsize::new(0));
        let state = Arc::new(Mutex::new(GameAnalysisState {
            game_id: 1,
            records: Vec::new(),
            latest_position_lines: Vec::new(),
            latest_eval_white: Some(Score::Cp(20)),
        }));

        let worker_game_id = Arc::clone(&active_game_id);
        let worker_pending = Arc::clone(&pending_jobs);
        let worker_state = Arc::clone(&state);
        let worker_engine_name = engine_name.clone();

        std::thread::Builder::new()
            .name("stockfish-bg-analyzer".to_string())
            .spawn(move || {
                let mut cache: HashMap<String, PositionAnalysis> = HashMap::new();

                while let Ok(job) = rx.recv() {
                    match job {
                        AnalyzerJob::Shutdown => break,
                        AnalyzerJob::ResetGame {
                            game_id,
                            initial_fen,
                        } => {
                            if game_id != worker_game_id.load(Ordering::SeqCst) {
                                continue;
                            }
                            cache.clear();
                            let _ = process.new_game();

                            emit_status(
                                &app,
                                true,
                                worker_pending.load(Ordering::SeqCst),
                                Some(0),
                                &worker_engine_name,
                            );

                            if let Ok(analysis) =
                                process.analyze_multipv(&initial_fen, ANALYZER_MULTIPV, ANALYZER_DEPTH)
                            {
                                if game_id == worker_game_id.load(Ordering::SeqCst) {
                                    let eval_w = analysis.lines.first().map(|l| l.score_white);
                                    if let Ok(mut st) = worker_state.lock() {
                                        if st.game_id == game_id {
                                            st.latest_position_lines = analysis.lines.clone();
                                            st.latest_eval_white = eval_w;
                                        }
                                    }
                                    cache.insert(initial_fen, analysis);
                                }
                            }

                            emit_status(
                                &app,
                                false,
                                worker_pending.load(Ordering::SeqCst),
                                None,
                                &worker_engine_name,
                            );
                        }
                        AnalyzerJob::AnalyzeMove { game_id, req } => {
                            let remaining = worker_pending.fetch_sub(1, Ordering::SeqCst).saturating_sub(1);
                            if game_id != worker_game_id.load(Ordering::SeqCst) {
                                continue;
                            }

                            emit_status(&app, true, remaining, Some(req.ply), &worker_engine_name);

                            let before_analysis = if let Some(cached) = cache.get(&req.fen_before) {
                                cached.clone()
                            } else {
                                match process.analyze_multipv(
                                    &req.fen_before,
                                    ANALYZER_MULTIPV,
                                    ANALYZER_DEPTH,
                                ) {
                                    Ok(a) => {
                                        cache.insert(req.fen_before.clone(), a.clone());
                                        a
                                    }
                                    Err(err) => {
                                        eprintln!("Background Stockfish error (before): {}", err);
                                        emit_status(&app, false, remaining, None, &worker_engine_name);
                                        continue;
                                    }
                                }
                            };

                            if game_id != worker_game_id.load(Ordering::SeqCst) {
                                continue;
                            }

                            let after_analysis = if req.is_game_over {
                                PositionAnalysis {
                                    fen: req.fen_after.clone(),
                                    depth: ANALYZER_DEPTH,
                                    lines: Vec::new(),
                                    best_move: None,
                                }
                            } else if let Some(cached) = cache.get(&req.fen_after) {
                                cached.clone()
                            } else {
                                match process.analyze_multipv(
                                    &req.fen_after,
                                    ANALYZER_MULTIPV,
                                    ANALYZER_DEPTH,
                                ) {
                                    Ok(a) => {
                                        cache.insert(req.fen_after.clone(), a.clone());
                                        a
                                    }
                                    Err(err) => {
                                        eprintln!("Background Stockfish error (after): {}", err);
                                        emit_status(&app, false, remaining, None, &worker_engine_name);
                                        continue;
                                    }
                                }
                            };

                            if game_id != worker_game_id.load(Ordering::SeqCst) {
                                continue;
                            }

                            let record = build_move_record(
                                game_id,
                                &req,
                                &before_analysis,
                                &after_analysis,
                            );

                            if let Ok(mut st) = worker_state.lock() {
                                if st.game_id == game_id {
                                    st.records.retain(|r| r.ply != record.ply);
                                    st.records.push(record.clone());
                                    st.records.sort_by_key(|r| r.ply);
                                    st.latest_position_lines = after_analysis.lines.clone();
                                    st.latest_eval_white = Some(record.eval_after_white);
                                }
                            }

                            let _ = app.emit("analysis-update", &record);
                            emit_status(
                                &app,
                                remaining > 0,
                                remaining,
                                None,
                                &worker_engine_name,
                            );
                        }
                        AnalyzerJob::Flush { reply } => {
                            let _ = reply.send(());
                        }
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn background analyzer thread: {}", e))?;

        Ok(Self {
            tx: Mutex::new(tx),
            active_game_id,
            pending_jobs,
            state,
            engine_name,
        })
    }

    pub fn start_new_game(&self, initial_fen: String) -> u64 {
        let new_id = self.active_game_id.fetch_add(1, Ordering::SeqCst) + 1;
        self.pending_jobs.store(0, Ordering::SeqCst);
        if let Ok(mut st) = self.state.lock() {
            st.game_id = new_id;
            st.records.clear();
            st.latest_position_lines.clear();
            st.latest_eval_white = Some(Score::Cp(20));
        }
        if let Ok(tx) = self.tx.lock() {
            let _ = tx.send(AnalyzerJob::ResetGame {
                game_id: new_id,
                initial_fen,
            });
        }
        new_id
    }

    pub fn enqueue_move(&self, req: MoveAnalysisRequest) -> Result<(), String> {
        let game_id = self.active_game_id.load(Ordering::SeqCst);
        self.pending_jobs.fetch_add(1, Ordering::SeqCst);
        let tx = self.tx.lock().map_err(|_| "Analyzer channel poisoned".to_string())?;
        tx.send(AnalyzerJob::AnalyzeMove { game_id, req })
            .map_err(|e| format!("Failed to enqueue background analysis: {}", e))
    }

    /// Waits for all queued background analyses for the active game to finish.
    pub fn flush(&self) {
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        if let Ok(tx) = self.tx.lock() {
            if tx.send(AnalyzerJob::Flush { reply: reply_tx }).is_ok() {
                let _ = reply_rx.recv_timeout(std::time::Duration::from_secs(15));
            }
        }
    }

    pub fn status(&self) -> AnalyzerStatus {
        let pending = self.pending_jobs.load(Ordering::SeqCst);
        AnalyzerStatus {
            busy: pending > 0,
            pending_jobs: pending,
            current_ply: None,
            multipv: ANALYZER_MULTIPV,
            depth: ANALYZER_DEPTH,
            engine_name: self.engine_name.clone(),
        }
    }

    pub fn current_records(&self) -> Vec<MoveAnalysisRecord> {
        self.state
            .lock()
            .map(|st| st.records.clone())
            .unwrap_or_default()
    }

    pub fn summarize_for_player(&self, player_color: &str) -> GameSummaryStats {
        let records = self.current_records();
        summarize_records(&records, player_color)
    }
}

impl Drop for BackgroundAnalyzer {
    fn drop(&mut self) {
        if let Ok(tx) = self.tx.lock() {
            let _ = tx.send(AnalyzerJob::Shutdown);
        }
    }
}

fn emit_status(
    app: &AppHandle,
    busy: bool,
    pending_jobs: usize,
    current_ply: Option<u32>,
    engine_name: &str,
) {
    let status = AnalyzerStatus {
        busy,
        pending_jobs,
        current_ply,
        multipv: ANALYZER_MULTIPV,
        depth: ANALYZER_DEPTH,
        engine_name: engine_name.to_string(),
    };
    let _ = app.emit("analysis-status", status);
}

pub fn build_move_record(
    game_id: u64,
    req: &MoveAnalysisRequest,
    before: &PositionAnalysis,
    after: &PositionAnalysis,
) -> MoveAnalysisRecord {
    let mover_is_white = req.mover_color == "white" || fen_side_to_move_is_white(&req.fen_before);
    let best_move_uci = before
        .best_move
        .clone()
        .or_else(|| before.lines.first().and_then(|l| l.pv.first().cloned()));

    let before_mover_score = before
        .lines
        .first()
        .map(|l| l.score)
        .unwrap_or(Score::Cp(0));

    let after_mover_score = if req.is_game_over {
        if req.is_checkmate {
            Score::Mate(1) // mover just delivered checkmate
        } else {
            Score::Cp(0) // stalemate / draw
        }
    } else {
        // After the move, it is the opponent's turn; negate their score to get mover's score.
        after
            .lines
            .first()
            .map(|l| l.score.negated())
            .unwrap_or(Score::Cp(0))
    };

    let played_best = best_move_uci
        .as_deref()
        .map(|b| b == req.move_uci.as_str())
        .unwrap_or(false);

    let (cp_loss, classification) = compute_cpl_and_class(
        before_mover_score,
        after_mover_score,
        played_best,
    );

    let eval_before_white = before_mover_score.to_white_perspective(mover_is_white);
    let eval_after_white = after_mover_score.to_white_perspective(mover_is_white);

    MoveAnalysisRecord {
        game_id,
        ply: req.ply,
        move_number: req.ply.div_ceil(2),
        move_uci: req.move_uci.clone(),
        move_san: req.move_san.clone(),
        mover_color: req.mover_color.clone(),
        fen_before: req.fen_before.clone(),
        fen_after: req.fen_after.clone(),
        best_move_uci,
        eval_before_white,
        eval_after_white,
        cp_loss,
        classification,
        depth: after.depth.max(before.depth),
        top_lines_before: before.lines.clone(),
        top_lines_after: after.lines.clone(),
    }
}

pub fn compute_cpl_and_class(
    before_mover: Score,
    after_mover: Score,
    played_best: bool,
) -> (i32, MoveClassification) {
    if played_best {
        return (0, MoveClassification::Best);
    }

    let raw_diff = (before_mover.to_eval_cp() - after_mover.to_eval_cp()).max(0);
    let cap = if before_mover.is_mate() || after_mover.is_mate() {
        1000
    } else {
        1500
    };
    let cp_loss = raw_diff.min(cap);

    let classification = match cp_loss {
        0..=10 => MoveClassification::Best,
        11..=25 => MoveClassification::Excellent,
        26..=55 => MoveClassification::Good,
        56..=110 => MoveClassification::Inaccuracy,
        111..=200 => MoveClassification::Mistake,
        _ => MoveClassification::Blunder,
    };

    (cp_loss, classification)
}

pub fn summarize_records(records: &[MoveAnalysisRecord], player_color: &str) -> GameSummaryStats {
    let mut player_cpls: Vec<i32> = Vec::new();
    let mut engine_cpls: Vec<i32> = Vec::new();
    let mut blunders_count: u32 = 0;
    let mut mistakes_count: u32 = 0;
    let mut inaccuracies_count: u32 = 0;
    let mut blunders: Vec<BlunderRecord> = Vec::new();

    for rec in records {
        if rec.mover_color == player_color {
            player_cpls.push(rec.cp_loss);
            match rec.classification {
                MoveClassification::Blunder => {
                    blunders_count += 1;
                    blunders.push(BlunderRecord {
                        ply: rec.ply,
                        move_number: rec.move_number,
                        move_san: rec.move_san.clone(),
                        move_uci: rec.move_uci.clone(),
                        best_move_uci: rec.best_move_uci.clone(),
                        mover_color: rec.mover_color.clone(),
                        fen_before: rec.fen_before.clone(),
                        fen_after: rec.fen_after.clone(),
                        eval_before_white: rec.eval_before_white,
                        eval_after_white: rec.eval_after_white,
                        cp_loss: rec.cp_loss,
                        classification: rec.classification,
                        top_lines: rec.top_lines_before.clone(),
                    });
                }
                MoveClassification::Mistake => {
                    mistakes_count += 1;
                }
                MoveClassification::Inaccuracy => {
                    inaccuracies_count += 1;
                }
                _ => {}
            }
        } else {
            engine_cpls.push(rec.cp_loss);
        }
    }

    let player_acpl = mean_cp(&player_cpls);
    let engine_acpl = mean_cp(&engine_cpls);
    // Smooth accuracy mapping from ACPL: 0 ACPL -> 100%, 50 ACPL -> ~82%, 150 ACPL -> ~55%
    let player_accuracy = (103.1668 * (-0.004 * player_acpl).exp() - 3.1669).clamp(0.0, 100.0);

    GameSummaryStats {
        player_acpl: (player_acpl * 10.0).round() / 10.0,
        engine_acpl: (engine_acpl * 10.0).round() / 10.0,
        player_accuracy: (player_accuracy * 10.0).round() / 10.0,
        blunders_count,
        mistakes_count,
        inaccuracies_count,
        blunders,
        all_records: records.to_vec(),
    }
}

fn mean_cp(values: &[i32]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let sum: i64 = values.iter().map(|&v| v as i64).sum();
    sum as f64 / values.len() as f64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_blunder_and_best_move() {
        let (cpl_best, cls_best) = compute_cpl_and_class(Score::Cp(45), Score::Cp(20), true);
        assert_eq!(cpl_best, 0);
        assert_eq!(cls_best, MoveClassification::Best);

        let (cpl_blunder, cls_blunder) =
            compute_cpl_and_class(Score::Cp(120), Score::Cp(-210), false);
        assert_eq!(cpl_blunder, 330);
        assert_eq!(cls_blunder, MoveClassification::Blunder);

        let (cpl_mate_blunder, cls_mate) =
            compute_cpl_and_class(Score::Cp(50), Score::Mate(-2), false);
        assert_eq!(cpl_mate_blunder, 1000);
        assert_eq!(cls_mate, MoveClassification::Blunder);

        // Already getting mated in 2 -> getting mated in 1 is not flagged as a blunder
        let (cpl_already_mated, cls_already) =
            compute_cpl_and_class(Score::Mate(-2), Score::Mate(-1), false);
        assert_eq!(cpl_already_mated, 10);
        assert_eq!(cls_already, MoveClassification::Best);
    }
}
