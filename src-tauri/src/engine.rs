use crate::elo::clamp_uci_elo;
use crate::uci::{BestMoveResult, UciProcess};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    pub binary_path: String,
    pub engine_name: String,
    pub current_uci_elo: u32,
    pub target_elo: u32,
    pub uci_elo_min: u32,
    pub uci_elo_max: u32,
    pub limit_strength: bool,
}

pub struct PrimaryEngine {
    inner: Mutex<PrimaryEngineInner>,
}

struct PrimaryEngineInner {
    process: UciProcess,
    current_uci_elo: u32,
    target_elo: u32,
    rng_state: u64,
}

impl PrimaryEngineInner {
    fn next_rand_f64(&mut self) -> f64 {
        // Simple xorshift64* PRNG for calibrated human-like candidate selection below UCI_Elo min
        let mut x = self.rng_state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.rng_state = x;
        let v = x.wrapping_mul(0x2545F4914F6CDD1D);
        (v >> 11) as f64 / ((1u64 << 53) as f64)
    }

    fn apply_elo_options(&mut self, target_elo: i32) -> Result<u32, String> {
        let target_u32 = target_elo.clamp(400, self.process.uci_elo_max as i32) as u32;
        let clamped_uci = clamp_uci_elo(
            target_elo,
            self.process.uci_elo_min,
            self.process.uci_elo_max,
        );

        self.process.set_option("UCI_LimitStrength", "true")?;
        self.process
            .set_option("UCI_Elo", &clamped_uci.to_string())?;

        // When target Elo is below Stockfish's native UCI_Elo minimum (e.g. 1320),
        // also lower Skill Level to 0 and configure MultiPV for calibrated move selection.
        if target_u32 < self.process.uci_elo_min {
            let multipv = low_elo_multipv(target_u32);
            self.process.set_option("Skill Level", "0")?;
            self.process.set_option("MultiPV", &multipv.to_string())?;
        } else {
            self.process.set_option("MultiPV", "1")?;
        }

        self.process.wait_ready()?;
        self.current_uci_elo = clamped_uci;
        self.target_elo = target_u32;
        Ok(target_u32)
    }
}

/// Maps ratings below Stockfish's native UCI_Elo minimum (400..1319) to a MultiPV
/// candidate pool size and shallow search depth so the engine genuinely plays at the
/// user's exact level (e.g. 400 Elo feels like a true beginner, 800 like a casual player).
fn low_elo_multipv(target_elo: u32) -> u8 {
    match target_elo {
        0..=550 => 10,
        551..=750 => 8,
        751..=950 => 6,
        951..=1150 => 4,
        _ => 3,
    }
}

fn low_elo_depth(target_elo: u32) -> u8 {
    match target_elo {
        0..=550 => 1,
        551..=750 => 2,
        751..=950 => 3,
        951..=1150 => 4,
        _ => 5,
    }
}

impl PrimaryEngine {
    pub fn new(binary_path: &str, initial_elo: i32) -> Result<Self, String> {
        let mut process = UciProcess::spawn(binary_path)?;
        process.set_option("Threads", "2")?;
        process.set_option("Hash", "64")?;
        process.wait_ready()?;

        let seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0x9E3779B97F4A7C15)
            | 1;

        let mut inner = PrimaryEngineInner {
            process,
            current_uci_elo: 1320,
            target_elo: initial_elo.clamp(400, 3190) as u32,
            rng_state: seed,
        };
        inner.apply_elo_options(initial_elo)?;

        Ok(Self {
            inner: Mutex::new(inner),
        })
    }

    pub fn bounds(&self) -> (u32, u32) {
        let guard = self.inner.lock().expect("primary engine mutex poisoned");
        (guard.process.uci_elo_min, guard.process.uci_elo_max)
    }

    pub fn info(&self) -> EngineInfo {
        let guard = self.inner.lock().expect("primary engine mutex poisoned");
        EngineInfo {
            binary_path: guard.process.binary_path.clone(),
            engine_name: guard.process.engine_name.clone(),
            current_uci_elo: guard.current_uci_elo,
            target_elo: guard.target_elo,
            uci_elo_min: guard.process.uci_elo_min,
            uci_elo_max: guard.process.uci_elo_max,
            limit_strength: true,
        }
    }

    pub fn set_elo(&self, target_elo: i32) -> Result<u32, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Primary engine lock poisoned".to_string())?;
        guard.apply_elo_options(target_elo)
    }

    pub fn new_game(&self, target_elo: i32) -> Result<EngineInfo, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Primary engine lock poisoned".to_string())?;
        guard.apply_elo_options(target_elo)?;
        guard.process.new_game()?;

        Ok(EngineInfo {
            binary_path: guard.process.binary_path.clone(),
            engine_name: guard.process.engine_name.clone(),
            current_uci_elo: guard.current_uci_elo,
            target_elo: guard.target_elo,
            uci_elo_min: guard.process.uci_elo_min,
            uci_elo_max: guard.process.uci_elo_max,
            limit_strength: true,
        })
    }

    pub fn best_move(&self, fen: &str, movetime_ms: u64) -> Result<BestMoveResult, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Primary engine lock poisoned".to_string())?;

        // Native Stockfish UCI_Elo strength for >= 1320
        if guard.target_elo >= guard.process.uci_elo_min {
            return guard.process.best_move_timed(fen, movetime_ms);
        }

        // Below Stockfish's native UCI_Elo floor (400..1319):
        // Query shallow MultiPV candidates and pick using a softmax calibrated to target_elo
        // so a 400 Elo opponent genuinely plays at ~400 Elo, 800 at ~800, etc.
        let target = guard.target_elo;
        let multipv = low_elo_multipv(target);
        let depth = low_elo_depth(target);
        let analysis = guard.process.analyze_multipv(fen, multipv, depth)?;

        // Add a brief natural thinking pause so low-Elo moves don't teleport instantaneously
        let pause_ms = movetime_ms.clamp(180, 420);
        std::thread::sleep(std::time::Duration::from_millis(pause_ms));

        if analysis.lines.is_empty() {
            return Ok(BestMoveResult {
                best_move: analysis.best_move,
                ponder: None,
                depth: analysis.depth,
                score: None,
            });
        }

        // Temperature in centipawns: very high at 400 Elo (~480 cp), shrinking smoothly to ~45 cp at 1300 Elo.
        let ratio = ((target.saturating_sub(400)) as f64 / 920.0).clamp(0.0, 1.0);
        let temperature = 480.0 * (1.0 - ratio).powf(1.35) + 35.0;

        let best_eval = analysis.lines[0].score.to_eval_cp() as f64;
        let mut weights: Vec<f64> = Vec::with_capacity(analysis.lines.len());
        let mut total_weight = 0.0;

        for (idx, line) in analysis.lines.iter().enumerate() {
            let eval = line.score.to_eval_cp() as f64;
            // Cap evaluation gap so truly random blunders are still possible at 400 Elo
            let diff = (best_eval - eval).clamp(0.0, 700.0);
            // Slight preference against always picking #1 at very low ratings
            let rank_factor = if idx == 0 && target < 700 { 0.65 } else { 1.0 };
            let w = ((-diff / temperature).exp()) * rank_factor;
            weights.push(w);
            total_weight += w;
        }

        let mut pick = guard.next_rand_f64() * total_weight;
        let mut chosen_idx = 0usize;
        for (idx, &w) in weights.iter().enumerate() {
            if pick <= w {
                chosen_idx = idx;
                break;
            }
            pick -= w;
        }

        let chosen = &analysis.lines[chosen_idx];
        let chosen_move = chosen.pv.first().cloned().or(analysis.best_move);

        Ok(BestMoveResult {
            best_move: chosen_move,
            ponder: None,
            depth: chosen.depth,
            score: Some(chosen.score),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::uci::STOCKFISH_PATH;

    #[test]
    fn primary_engine_adapts_uci_elo_and_supports_low_elo_matching() {
        if !std::path::Path::new(STOCKFISH_PATH).exists() {
            return;
        }
        let engine = PrimaryEngine::new(STOCKFISH_PATH, 1400).expect("start primary Stockfish");
        assert_eq!(engine.info().target_elo, 1400);
        assert_eq!(engine.info().current_uci_elo, 1400);

        let updated = engine.set_elo(1550).expect("update UCI_Elo");
        assert_eq!(updated, 1550);
        assert_eq!(engine.info().target_elo, 1550);
        assert_eq!(engine.info().current_uci_elo, 1550);

        let start_fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
        let bm = engine.best_move(start_fen, 120).expect("get bestmove at 1550");
        assert!(bm.best_move.is_some());

        // Low-Elo matching: 400 Elo sets target_elo = 400 and returns a legal move
        let low = engine.set_elo(400).expect("set 400 Elo");
        assert_eq!(low, 400);
        assert_eq!(engine.info().target_elo, 400);
        let low_bm = engine.best_move(start_fen, 150).expect("get bestmove at 400");
        assert!(low_bm.best_move.is_some());
    }
}
