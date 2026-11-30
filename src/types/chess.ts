export type PlayerColor = "white" | "black";

export type Score =
  | { type: "cp"; value: number }
  | { type: "mate"; value: number };

export type MoveClassification =
  | "best"
  | "excellent"
  | "good"
  | "inaccuracy"
  | "mistake"
  | "blunder";

export type GameResult = "win" | "loss" | "draw";

export interface PvLine {
  multipv: number;
  depth: number;
  score: Score;
  scoreWhite: Score;
  pv: string[];
}

export interface BestMoveResult {
  bestMove: string | null;
  ponder: string | null;
  depth: number;
  score: Score | null;
}

export interface MoveAnalysisRequest {
  ply: number;
  moveUci: string;
  moveSan: string;
  moverColor: PlayerColor;
  fenBefore: string;
  fenAfter: string;
  isGameOver: boolean;
  isCheckmate: boolean;
}

export interface MoveAnalysisRecord {
  gameId: number;
  ply: number;
  moveNumber: number;
  moveUci: string;
  moveSan: string;
  moverColor: PlayerColor;
  fenBefore: string;
  fenAfter: string;
  bestMoveUci: string | null;
  evalBeforeWhite: Score;
  evalAfterWhite: Score;
  cpLoss: number;
  classification: MoveClassification;
  depth: number;
  topLinesBefore: PvLine[];
  topLinesAfter: PvLine[];
}

export interface BlunderRecord {
  ply: number;
  moveNumber: number;
  moveSan: string;
  moveUci: string;
  bestMoveUci: string | null;
  moverColor: PlayerColor;
  fenBefore: string;
  fenAfter: string;
  evalBeforeWhite: Score;
  evalAfterWhite: Score;
  cpLoss: number;
  classification: MoveClassification;
  topLines: PvLine[];
}

export interface GameRecord {
  id: string;
  timestamp: string;
  playerColor: PlayerColor;
  opponentElo: number;
  result: GameResult;
  termination: string;
  eloBefore: number;
  eloAfter: number;
  eloDelta: number;
  newEngineUciElo: number;
  playerAcpl: number;
  engineAcpl: number;
  playerAccuracy: number;
  blundersCount: number;
  mistakesCount: number;
  inaccuraciesCount: number;
  totalPlies: number;
  blunders: BlunderRecord[];
}

export interface PlayerProfile {
  playerElo: number;
  engineUciElo: number;
  uciEloMin: number;
  uciEloMax: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  history: GameRecord[];
  storagePath: string;
}

export interface EngineInfo {
  binaryPath: string;
  engineName: string;
  currentUciElo: number;
  targetElo: number;
  uciEloMin: number;
  uciEloMax: number;
  limitStrength: boolean;
}

export interface AnalyzerStatus {
  busy: boolean;
  pendingJobs: number;
  currentPly: number | null;
  multipv: number;
  depth: number;
  engineName: string;
}

export interface BootstrapResponse {
  profile: PlayerProfile;
  engine: EngineInfo;
  analyzer: AnalyzerStatus;
  analyses: MoveAnalysisRecord[];
}

export interface NewGameResponse {
  gameId: number;
  engine: EngineInfo;
  profile: PlayerProfile;
}

export interface FinishGameRequest {
  playerColor: PlayerColor;
  result: GameResult;
  termination: string;
  totalPlies: number;
}

export interface FinishGameResponse {
  profile: PlayerProfile;
  engine: EngineInfo;
  gameRecord: GameRecord;
  allAnalyses: MoveAnalysisRecord[];
}

export interface PlayedMove {
  ply: number;
  moveNumber: number;
  color: PlayerColor;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
}
