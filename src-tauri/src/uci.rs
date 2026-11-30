use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

pub const STOCKFISH_PATH: &str = "/opt/homebrew/bin/stockfish";
pub const DEFAULT_UCI_ELO_MIN: u32 = 1320;
pub const DEFAULT_UCI_ELO_MAX: u32 = 3190;

/// Resolves the Stockfish binary path across macOS, Windows, and Linux/Ubuntu:
/// 1. Bundled binary inside the app's resource directory (`bin/stockfish[.exe]`)
/// 2. Sibling binary next to the app executable
/// 3. Standard OS package manager locations (Homebrew ARM/Intel, Ubuntu apt)
/// 4. System PATH fallback
pub fn resolve_stockfish_path(resource_dir: Option<&Path>) -> String {
    let bin_name = if cfg!(target_os = "windows") {
        "stockfish.exe"
    } else {
        "stockfish"
    };

    if let Some(res_dir) = resource_dir {
        let bundled = res_dir.join("bin").join(bin_name);
        if bundled.is_file() {
            return bundled.to_string_lossy().to_string();
        }
        let direct = res_dir.join(bin_name);
        if direct.is_file() {
            return direct.to_string_lossy().to_string();
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let sibling = exe_dir.join(bin_name);
            if sibling.is_file() {
                return sibling.to_string_lossy().to_string();
            }
            let sibling_bin = exe_dir.join("bin").join(bin_name);
            if sibling_bin.is_file() {
                return sibling_bin.to_string_lossy().to_string();
            }
        }
    }

    let candidates: &[&str] = if cfg!(target_os = "macos") {
        &["/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish"]
    } else if cfg!(target_os = "linux") {
        &[
            "/usr/games/stockfish",
            "/usr/bin/stockfish",
            "/usr/local/bin/stockfish",
        ]
    } else {
        &[]
    };

    for path in candidates {
        if PathBuf::from(path).is_file() {
            return (*path).to_string();
        }
    }

    bin_name.to_string()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "lowercase")]
pub enum Score {
    Cp(i32),
    Mate(i32),
}

impl Score {
    pub fn negated(self) -> Self {
        match self {
            Score::Cp(v) => Score::Cp(-v),
            Score::Mate(m) => Score::Mate(-m),
        }
    }

    /// Converts a score (from side-to-move's perspective) into White's perspective.
    pub fn to_white_perspective(self, side_to_move_is_white: bool) -> Self {
        if side_to_move_is_white {
            self
        } else {
            self.negated()
        }
    }

    /// Converts a score into an ordered numeric scale for centipawn-loss comparisons.
    /// Mate scores map near ±10_000 so mate-in-3 vs mate-in-4 differs by only 10 cp,
    /// whereas missing or blundering into forced mate produces a large swing.
    pub fn to_eval_cp(self) -> i32 {
        match self {
            Score::Cp(cp) => cp,
            Score::Mate(m) if m > 0 => 10_000 - (m.min(500) * 10),
            Score::Mate(m) if m < 0 => -10_000 - (m.max(-500) * 10),
            Score::Mate(_) => -10_000,
        }
    }

    pub fn is_mate(self) -> bool {
        matches!(self, Score::Mate(_))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PvLine {
    pub multipv: u8,
    pub depth: u8,
    pub score: Score,
    pub score_white: Score,
    pub pv: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionAnalysis {
    pub fen: String,
    pub depth: u8,
    pub lines: Vec<PvLine>,
    pub best_move: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BestMoveResult {
    pub best_move: Option<String>,
    pub ponder: Option<String>,
    pub depth: u8,
    pub score: Option<Score>,
}

pub struct UciProcess {
    child: Child,
    stdin: BufWriter<ChildStdin>,
    stdout: BufReader<ChildStdout>,
    pub binary_path: String,
    pub engine_name: String,
    pub uci_elo_min: u32,
    pub uci_elo_max: u32,
}

impl UciProcess {
    pub fn spawn(binary_path: &str) -> Result<Self, String> {
        let mut command = Command::new(binary_path);
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            command.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = command
            .spawn()
            .map_err(|e| format!("Failed to spawn Stockfish at '{}': {}", binary_path, e))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Failed to open stdin pipe for Stockfish".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to open stdout pipe for Stockfish".to_string())?;

        let mut proc = Self {
            child,
            stdin: BufWriter::new(stdin),
            stdout: BufReader::new(stdout),
            binary_path: binary_path.to_string(),
            engine_name: "Stockfish".to_string(),
            uci_elo_min: DEFAULT_UCI_ELO_MIN,
            uci_elo_max: DEFAULT_UCI_ELO_MAX,
        };

        proc.handshake()?;
        Ok(proc)
    }

    fn handshake(&mut self) -> Result<(), String> {
        self.send("uci")?;
        loop {
            let Some(line) = self.read_line()? else {
                return Err("Stockfish process exited unexpectedly during UCI handshake".to_string());
            };
            let trimmed = line.trim();
            if let Some(name) = trimmed.strip_prefix("id name ") {
                self.engine_name = name.trim().to_string();
            } else if let Some((min_v, max_v)) = parse_uci_elo_bounds(trimmed) {
                self.uci_elo_min = min_v;
                self.uci_elo_max = max_v;
            } else if trimmed == "uciok" {
                break;
            }
        }
        self.wait_ready()?;
        Ok(())
    }

    pub fn send(&mut self, cmd: &str) -> Result<(), String> {
        writeln!(self.stdin, "{}", cmd)
            .and_then(|_| self.stdin.flush())
            .map_err(|e| format!("Failed to write UCI command '{}': {}", cmd, e))
    }

    pub fn read_line(&mut self) -> Result<Option<String>, String> {
        let mut line = String::new();
        let bytes = self
            .stdout
            .read_line(&mut line)
            .map_err(|e| format!("Failed to read from Stockfish stdout: {}", e))?;
        if bytes == 0 {
            return Ok(None);
        }
        Ok(Some(line))
    }

    pub fn wait_ready(&mut self) -> Result<(), String> {
        self.send("isready")?;
        loop {
            let Some(line) = self.read_line()? else {
                return Err("Stockfish process exited while waiting for readyok".to_string());
            };
            if line.trim() == "readyok" {
                return Ok(());
            }
        }
    }

    pub fn set_option(&mut self, name: &str, value: &str) -> Result<(), String> {
        self.send(&format!("setoption name {} value {}", name, value))
    }

    pub fn new_game(&mut self) -> Result<(), String> {
        self.send("ucinewgame")?;
        self.wait_ready()
    }

    pub fn best_move_timed(&mut self, fen: &str, movetime_ms: u64) -> Result<BestMoveResult, String> {
        self.send(&format!("position fen {}", fen))?;
        self.send(&format!("go movetime {}", movetime_ms.max(50)))?;

        let mut latest_depth: u8 = 0;
        let mut latest_score: Option<Score> = None;

        loop {
            let Some(line) = self.read_line()? else {
                return Err("Stockfish exited while searching for bestmove".to_string());
            };
            let trimmed = line.trim();
            if trimmed.starts_with("info ") {
                if let Some(info) = parse_info_line(trimmed) {
                    if !info.is_bound || latest_score.is_none() {
                        latest_depth = info.depth;
                        latest_score = Some(info.score);
                    }
                }
            } else if trimmed.starts_with("bestmove ") {
                let (best_move, ponder) = parse_bestmove_line(trimmed);
                return Ok(BestMoveResult {
                    best_move,
                    ponder,
                    depth: latest_depth,
                    score: latest_score,
                });
            }
        }
    }

    pub fn analyze_multipv(
        &mut self,
        fen: &str,
        multipv: u8,
        depth: u8,
    ) -> Result<PositionAnalysis, String> {
        let side_to_move_is_white = fen_side_to_move_is_white(fen);
        self.send(&format!("position fen {}", fen))?;
        self.send(&format!("go depth {}", depth.max(1)))?;

        let mut lines_by_pv: BTreeMap<u8, PvLine> = BTreeMap::new();
        let mut best_depth: u8 = 0;

        loop {
            let Some(line) = self.read_line()? else {
                return Err("Stockfish analyzer exited during search".to_string());
            };
            let trimmed = line.trim();
            if trimmed.starts_with("info ") {
                if let Some(info) = parse_info_line(trimmed) {
                    if info.multipv <= multipv && !info.pv.is_empty() {
                        let should_update = match lines_by_pv.get(&info.multipv) {
                            None => true,
                            Some(existing) => {
                                if info.depth > existing.depth {
                                    true
                                } else if info.depth == existing.depth {
                                    !info.is_bound
                                } else {
                                    false
                                }
                            }
                        };

                        if should_update {
                            if info.depth > best_depth {
                                best_depth = info.depth;
                            }
                            lines_by_pv.insert(
                                info.multipv,
                                PvLine {
                                    multipv: info.multipv,
                                    depth: info.depth,
                                    score: info.score,
                                    score_white: info.score.to_white_perspective(side_to_move_is_white),
                                    pv: info.pv,
                                },
                            );
                        }
                    }
                }
            } else if trimmed.starts_with("bestmove ") {
                let (best_move, _) = parse_bestmove_line(trimmed);
                let lines: Vec<PvLine> = lines_by_pv.into_values().collect();
                let resolved_best = best_move.or_else(|| {
                    lines.first().and_then(|l| l.pv.first().cloned())
                });
                return Ok(PositionAnalysis {
                    fen: fen.to_string(),
                    depth: best_depth,
                    lines,
                    best_move: resolved_best,
                });
            }
        }
    }
}

impl Drop for UciProcess {
    fn drop(&mut self) {
        let _ = writeln!(self.stdin, "quit");
        let _ = self.stdin.flush();
        if let Ok(None) = self.child.try_wait() {
            std::thread::sleep(std::time::Duration::from_millis(25));
            if let Ok(None) = self.child.try_wait() {
                let _ = self.child.kill();
            }
        }
        let _ = self.child.wait();
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedInfoLine {
    pub depth: u8,
    pub multipv: u8,
    pub score: Score,
    pub is_bound: bool,
    pub pv: Vec<String>,
}

pub fn fen_side_to_move_is_white(fen: &str) -> bool {
    fen.split_whitespace().nth(1).map(|t| t == "w").unwrap_or(true)
}

pub fn parse_uci_elo_bounds(line: &str) -> Option<(u32, u32)> {
    if !line.starts_with("option name UCI_Elo ") {
        return None;
    }
    let tokens: Vec<&str> = line.split_whitespace().collect();
    let mut min_val: Option<u32> = None;
    let mut max_val: Option<u32> = None;
    for i in 0..tokens.len().saturating_sub(1) {
        if tokens[i] == "min" {
            min_val = tokens[i + 1].parse::<u32>().ok();
        } else if tokens[i] == "max" {
            max_val = tokens[i + 1].parse::<u32>().ok();
        }
    }
    match (min_val, max_val) {
        (Some(mn), Some(mx)) if mn <= mx => Some((mn, mx)),
        _ => None,
    }
}

pub fn parse_bestmove_line(line: &str) -> (Option<String>, Option<String>) {
    let tokens: Vec<&str> = line.split_whitespace().collect();
    let best = tokens
        .get(1)
        .filter(|m| **m != "(none)" && **m != "0000")
        .map(|s| (*s).to_string());
    let ponder = tokens
        .iter()
        .position(|&t| t == "ponder")
        .and_then(|idx| tokens.get(idx + 1))
        .filter(|m| **m != "(none)" && **m != "0000")
        .map(|s| (*s).to_string());
    (best, ponder)
}

pub fn parse_info_line(line: &str) -> Option<ParsedInfoLine> {
    if !line.starts_with("info ") || line.starts_with("info string") {
        return None;
    }
    let tokens: Vec<&str> = line.split_whitespace().collect();
    let mut depth: Option<u8> = None;
    let mut multipv: u8 = 1;
    let mut score: Option<Score> = None;
    let mut is_bound = false;
    let mut pv: Vec<String> = Vec::new();

    let mut i = 1;
    while i < tokens.len() {
        match tokens[i] {
            "depth" if i + 1 < tokens.len() => {
                depth = tokens[i + 1].parse::<u8>().ok();
                i += 2;
            }
            "multipv" if i + 1 < tokens.len() => {
                if let Ok(v) = tokens[i + 1].parse::<u8>() {
                    multipv = v;
                }
                i += 2;
            }
            "score" if i + 2 < tokens.len() => {
                match tokens[i + 1] {
                    "cp" => {
                        if let Ok(cp) = tokens[i + 2].parse::<i32>() {
                            score = Some(Score::Cp(cp));
                        }
                    }
                    "mate" => {
                        if let Ok(m) = tokens[i + 2].parse::<i32>() {
                            score = Some(Score::Mate(m));
                        }
                    }
                    _ => {}
                }
                i += 3;
                if i < tokens.len() && (tokens[i] == "upperbound" || tokens[i] == "lowerbound") {
                    is_bound = true;
                    i += 1;
                }
            }
            "pv" => {
                pv = tokens[i + 1..].iter().map(|s| (*s).to_string()).collect();
                break;
            }
            _ => {
                i += 1;
            }
        }
    }

    Some(ParsedInfoLine {
        depth: depth?,
        multipv,
        score: score?,
        is_bound,
        pv,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_uci_elo_option_bounds() {
        let line = "option name UCI_Elo type spin default 1320 min 1320 max 3190";
        assert_eq!(parse_uci_elo_bounds(line), Some((1320, 3190)));
    }

    #[test]
    fn parses_multipv_info_lines() {
        let line = "info depth 15 seldepth 22 multipv 2 score cp -34 nodes 120000 nps 1500000 time 80 pv e2e4 e7e5 g1f3";
        let parsed = parse_info_line(line).expect("should parse info line");
        assert_eq!(parsed.depth, 15);
        assert_eq!(parsed.multipv, 2);
        assert_eq!(parsed.score, Score::Cp(-34));
        assert!(!parsed.is_bound);
        assert_eq!(parsed.pv, vec!["e2e4", "e7e5", "g1f3"]);
    }

    #[test]
    fn parses_mate_and_bound_info_lines() {
        let line = "info depth 15 multipv 1 score mate 3 lowerbound pv d1h5 g7g6 h5e5";
        let parsed = parse_info_line(line).expect("should parse mate info line");
        assert_eq!(parsed.score, Score::Mate(3));
        assert!(parsed.is_bound);
        assert_eq!(parsed.pv[0], "d1h5");
    }

    #[test]
    fn parses_bestmove_lines() {
        assert_eq!(
            parse_bestmove_line("bestmove e2e4 ponder e7e5"),
            (Some("e2e4".to_string()), Some("e7e5".to_string()))
        );
        assert_eq!(parse_bestmove_line("bestmove (none)"), (None, None));
    }

    #[test]
    fn live_stockfish_uci_and_multipv_depth_15() {
        if !std::path::Path::new(STOCKFISH_PATH).exists() {
            return;
        }
        let mut proc = UciProcess::spawn(STOCKFISH_PATH).expect("spawn stockfish");
        assert!(proc.engine_name.contains("Stockfish"));
        assert!(proc.uci_elo_min >= 1000 && proc.uci_elo_max >= 2800);

        proc.set_option("MultiPV", "3").expect("set MultiPV");
        proc.wait_ready().expect("ready");
        let start_fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
        let analysis = proc
            .analyze_multipv(start_fen, 3, 15)
            .expect("analyze multipv 3 depth 15");
        assert_eq!(analysis.lines.len(), 3);
        assert!(analysis.depth >= 15);
        assert!(analysis.best_move.is_some());
    }
}
