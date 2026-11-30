use crate::uci::{PvLine, Score, DEFAULT_UCI_ELO_MAX, DEFAULT_UCI_ELO_MIN};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_PLAYER_ELO: i32 = 1400;
pub const MIN_PLAYER_ELO: i32 = 400;
pub const MAX_PLAYER_ELO: i32 = 3400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GameResult {
    Win,
    Loss,
    Draw,
}

impl GameResult {
    pub fn score(self) -> f64 {
        match self {
            GameResult::Win => 1.0,
            GameResult::Draw => 0.5,
            GameResult::Loss => 0.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MoveClassification {
    Best,
    Excellent,
    Good,
    Inaccuracy,
    Mistake,
    Blunder,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlunderRecord {
    pub ply: u32,
    pub move_number: u32,
    pub move_san: String,
    pub move_uci: String,
    pub best_move_uci: Option<String>,
    pub mover_color: String,
    pub fen_before: String,
    pub fen_after: String,
    pub eval_before_white: Score,
    pub eval_after_white: Score,
    pub cp_loss: i32,
    pub classification: MoveClassification,
    pub top_lines: Vec<PvLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameRecord {
    pub id: String,
    pub timestamp: String,
    pub player_color: String,
    pub opponent_elo: u32,
    pub result: GameResult,
    pub termination: String,
    pub elo_before: i32,
    pub elo_after: i32,
    pub elo_delta: i32,
    pub new_engine_uci_elo: u32,
    pub player_acpl: f64,
    pub engine_acpl: f64,
    pub player_accuracy: f64,
    pub blunders_count: u32,
    pub mistakes_count: u32,
    pub inaccuracies_count: u32,
    pub total_plies: u32,
    pub blunders: Vec<BlunderRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerProfile {
    pub player_elo: i32,
    pub engine_uci_elo: u32,
    pub uci_elo_min: u32,
    pub uci_elo_max: u32,
    pub games_played: u32,
    pub wins: u32,
    pub losses: u32,
    pub draws: u32,
    pub history: Vec<GameRecord>,
    #[serde(default)]
    pub storage_path: String,
}

impl PlayerProfile {
    pub fn new(uci_elo_min: u32, uci_elo_max: u32, storage_path: String) -> Self {
        let engine_uci_elo = clamp_uci_elo(DEFAULT_PLAYER_ELO, uci_elo_min, uci_elo_max);
        Self {
            player_elo: DEFAULT_PLAYER_ELO,
            engine_uci_elo,
            uci_elo_min,
            uci_elo_max,
            games_played: 0,
            wins: 0,
            losses: 0,
            draws: 0,
            history: Vec::new(),
            storage_path,
        }
    }

    pub fn k_factor(&self) -> f64 {
        if self.games_played < 10 {
            40.0
        } else if self.games_played < 30 {
            24.0
        } else {
            16.0
        }
    }

    pub fn sync_uci_bounds(&mut self, uci_elo_min: u32, uci_elo_max: u32) {
        self.uci_elo_min = uci_elo_min;
        self.uci_elo_max = uci_elo_max;
        self.engine_uci_elo = self.player_elo.clamp(MIN_PLAYER_ELO, uci_elo_max as i32) as u32;
    }

    pub fn set_elo(&mut self, elo: i32) {
        self.player_elo = elo.clamp(MIN_PLAYER_ELO, MAX_PLAYER_ELO);
        self.engine_uci_elo = self.player_elo.clamp(MIN_PLAYER_ELO, self.uci_elo_max as i32) as u32;
    }

    /// Applies an adaptive Elo update after a completed game and returns the recorded game entry.
    #[allow(clippy::too_many_arguments)]
    pub fn record_game(
        &mut self,
        player_color: String,
        result: GameResult,
        termination: String,
        player_acpl: f64,
        engine_acpl: f64,
        player_accuracy: f64,
        blunders_count: u32,
        mistakes_count: u32,
        inaccuracies_count: u32,
        total_plies: u32,
        blunders: Vec<BlunderRecord>,
    ) -> GameRecord {
        let elo_before = self.player_elo;
        // Opponent always matches the player's current rating 1:1 (400..=uci_elo_max)
        let opponent_elo = elo_before.clamp(MIN_PLAYER_ELO, self.uci_elo_max as i32) as u32;
        let k = self.k_factor();

        let expected = expected_score(elo_before as f64, opponent_elo as f64);
        let actual = result.score();
        let raw_delta = (k * (actual - expected)).round() as i32;
        let elo_after = (elo_before + raw_delta).clamp(MIN_PLAYER_ELO, MAX_PLAYER_ELO);
        let elo_delta = elo_after - elo_before;

        self.player_elo = elo_after;
        self.engine_uci_elo = elo_after.clamp(MIN_PLAYER_ELO, self.uci_elo_max as i32) as u32;
        self.games_played += 1;
        match result {
            GameResult::Win => self.wins += 1,
            GameResult::Loss => self.losses += 1,
            GameResult::Draw => self.draws += 1,
        }

        let now = Utc::now();
        let record = GameRecord {
            id: format!("game-{}", now.timestamp_millis()),
            timestamp: now.to_rfc3339(),
            player_color,
            opponent_elo,
            result,
            termination,
            elo_before,
            elo_after,
            elo_delta,
            new_engine_uci_elo: self.engine_uci_elo,
            player_acpl,
            engine_acpl,
            player_accuracy,
            blunders_count,
            mistakes_count,
            inaccuracies_count,
            total_plies,
            blunders,
        };

        self.history.push(record.clone());
        // Keep last 100 games to keep JSON compact and fast
        if self.history.len() > 100 {
            let drain_count = self.history.len() - 100;
            self.history.drain(0..drain_count);
        }

        record
    }
}

pub fn expected_score(player_elo: f64, opponent_elo: f64) -> f64 {
    1.0 / (1.0 + 10.0_f64.powf((opponent_elo - player_elo) / 400.0))
}

pub fn clamp_uci_elo(elo: i32, uci_min: u32, uci_max: u32) -> u32 {
    let min_i = uci_min as i32;
    let max_i = uci_max as i32;
    elo.clamp(min_i, max_i) as u32
}

pub struct EloStore {
    path: PathBuf,
    profile: PlayerProfile,
}

impl EloStore {
    pub fn load_or_create(path: PathBuf, uci_elo_min: u32, uci_elo_max: u32) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create profile directory '{}': {}", parent.display(), e))?;
        }

        let path_str = path.to_string_lossy().to_string();

        let mut profile = if path.exists() {
            let content = fs::read_to_string(&path)
                .map_err(|e| format!("Failed to read Elo JSON '{}': {}", path.display(), e))?;
            match serde_json::from_str::<PlayerProfile>(&content) {
                Ok(mut loaded) => {
                    loaded.storage_path = path_str;
                    loaded.sync_uci_bounds(uci_elo_min, uci_elo_max);
                    loaded
                }
                Err(_) => PlayerProfile::new(uci_elo_min, uci_elo_max, path_str),
            }
        } else {
            PlayerProfile::new(uci_elo_min, uci_elo_max, path_str)
        };

        profile.sync_uci_bounds(uci_elo_min, uci_elo_max);

        let store = Self { path, profile };
        store.save()?;
        Ok(store)
    }

    pub fn profile(&self) -> &PlayerProfile {
        &self.profile
    }

    pub fn profile_mut(&mut self) -> &mut PlayerProfile {
        &mut self.profile
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn reset(&mut self) -> Result<PlayerProfile, String> {
        let min_v = self.profile.uci_elo_min.max(DEFAULT_UCI_ELO_MIN);
        let max_v = self.profile.uci_elo_max.max(min_v).min(DEFAULT_UCI_ELO_MAX.max(self.profile.uci_elo_max));
        let path_str = self.path.to_string_lossy().to_string();
        self.profile = PlayerProfile::new(min_v, max_v, path_str);
        self.save()?;
        Ok(self.profile.clone())
    }

    pub fn save(&self) -> Result<(), String> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to ensure profile directory: {}", e))?;
        }
        let tmp_path = self.path.with_extension("json.tmp");
        let serialized = serde_json::to_string_pretty(&self.profile)
            .map_err(|e| format!("Failed to serialize Elo profile: {}", e))?;
        fs::write(&tmp_path, serialized)
            .map_err(|e| format!("Failed to write temp Elo JSON: {}", e))?;
        fs::rename(&tmp_path, &self.path)
            .map_err(|e| format!("Failed to atomically save Elo JSON: {}", e))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adaptive_elo_updates_and_clamps_engine_uci_elo() {
        let tmp = std::env::temp_dir().join(format!(
            "stockfish_chess_elo_test_{}.json",
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));

        let mut store = EloStore::load_or_create(tmp.clone(), 1320, 3190).expect("create store");
        assert_eq!(store.profile().player_elo, 1400);
        assert_eq!(store.profile().engine_uci_elo, 1400);

        // Win against equal 1400 engine -> +20 Elo with provisional K=40
        let rec = store.profile_mut().record_game(
            "white".into(),
            GameResult::Win,
            "checkmate".into(),
            28.5,
            45.0,
            88.0,
            0,
            1,
            2,
            44,
            vec![],
        );
        store.save().expect("save");
        assert_eq!(rec.elo_before, 1400);
        assert_eq!(rec.elo_delta, 20);
        assert_eq!(rec.elo_after, 1420);
        assert_eq!(store.profile().engine_uci_elo, 1420);

        // Reload from disk and verify JSON persistence
        let reloaded = EloStore::load_or_create(tmp.clone(), 1320, 3190).expect("reload");
        assert_eq!(reloaded.profile().player_elo, 1420);
        assert_eq!(reloaded.profile().wins, 1);
        assert_eq!(reloaded.profile().history.len(), 1);

        // Lower Elo to 400 -> opponent matches 1:1 at 400 Elo
        let mut reloaded = reloaded;
        reloaded.profile_mut().set_elo(400);
        assert_eq!(reloaded.profile().player_elo, 400);
        assert_eq!(reloaded.profile().engine_uci_elo, 400);

        let _ = fs::remove_file(tmp);
    }
}
