# LocalChess — Local Adaptive Stockfish Desktop App

A clean, distraction-free desktop chess application built with **React, TypeScript, chess.js, chessground, Rust, and Tauri v2**, powered **100% locally** by **Stockfish** via the UCI protocol — with zero cloud APIs, zero accounts, and zero internet required.

> **100% Offline & Local Engine** — Every opponent move, position evaluation, coach lesson, and Elo rating update runs directly on your machine's CPU.

---

## Highlights

- **Dual-Process Local Stockfish UCI Architecture (Rust)**
  - **Primary Engine Process:** Communicates with Stockfish over piped `stdin`/`stdout` (`std::process::Command`) and dynamically adjusts strength to match your rating **1:1 from 400 to 3190 Elo** (native `UCI_LimitStrength` + `UCI_Elo` at 1320+, seamlessly blended with calibrated low-depth `MultiPV` move selection for 400–1319 so beginners get a genuinely fair match).
  - **Secondary Background Analyzer Process:** Runs independently on a dedicated Rust worker thread with `MultiPV=3` at `depth 15` after every move, tracking centipawn loss, move quality, and post-game blunders without blocking the UI.
- **Adaptive Player Elo (Local JSON Persistence)**
  - Starts at your chosen preset (**400 Beginner**, **800 Casual**, **1200 Club**, **1600 Strong**, **2000 Master**) or any **Custom Elo (400–3000)**.
  - Updates your rating automatically after every completed game using an adaptive K-factor (`40` provisional → `24` intermediate → `16` established), persists progress atomically in a local JSON file, and immediately syncs the opponent's strength for your next match.
- **Plain-Language Interactive Chess Coach**
  - Explains mistakes step by step like a real teacher — without overwhelming numeric engine jargon.
  - Highlights hanging pieces, missed captures, missed checkmates, king-safety errors, and opponent refutations.
  - Interactive 3-way board preview on every mistake: **Before** (played mistake vs. recommended move arrows), **Your Move** (opponent's punishment), and **Best Move**.
- **9 Languages Built In**
  - Türkçe, English, Français, Deutsch, Español, Русский, 日本語, 中文, 한국어 — including all UI labels, piece names, and Coach explanations.
- **Refined Classical UI & Real Wooden Piece Acoustics**
  - Calm walnut, ivory, and matte-brass aesthetic with pixel-aligned 8px-snapped `chessground` board rendering (`ResizeObserver`), subtle smooth transitions, and a hidden slide-over Settings drawer.
  - Real studio-recorded wooden chess piece sounds bundled offline with continuous `0–100%` volume control.

---

## Architecture

```
┌───────────────────────────────────────────────────────────────────────┐
│                Frontend (React + TypeScript + Vite)                   │
│   Welcome / Level Picker / Chessground Board / Coach / Settings       │
│   chess.js (rules) • Bundled wooden MP3 audio • 9-language i18n       │
└───────────────────────────────┬───────────────────────────────────────┘
                                │ Tauri v2 IPC (invoke + events)
┌───────────────────────────────▼───────────────────────────────────────┐
│                     Backend (Rust / Tauri v2)                         │
│                                                                       │
│  ┌──────────────────────────────┐  ┌───────────────────────────────┐  │
│  │ Primary Stockfish Process    │  │ Secondary Stockfish Process   │  │
│  │ std::process::Command pipes  │  │ Dedicated background thread   │  │
│  │ Adaptive Elo (400–3190)      │  │ MultiPV=3, depth 15 per move  │  │
│  │ UCI_LimitStrength + UCI_Elo  │  │ CPL & post-game blunder log   │  │
│  └──────────────────────────────┘  └───────────────────────────────┘  │
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────────┐  │
│  │ Adaptive Elo Store (Atomic Local JSON: player_profile.json)     │  │
│  └─────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────┘
```

---

## Download (macOS)

Download the standalone macOS installer directly from the **[Releases](https://github.com/0ygtgns/LocalChess/releases/latest)** page:

- **`Chess_0.1.0_aarch64.dmg`** — Apple Silicon (**M1, M2, M3, M4, M5**)
  - Includes Stockfish 19 bundled inside `Chess.app` — **no Homebrew or extra setup needed**.
  - Open the `.dmg` and drag **Chess** into **Applications**.
  - *(Because this open-source build is unsigned, on first launch right-click `Chess.app` → **Open**, or run `xattr -cr /Applications/Chess.app`.)*

> Windows (`.exe` / `.msi`) and Ubuntu Linux (`.deb` / `.AppImage`) builds are automated via GitHub Actions in [`.github/workflows/release.yml`](.github/workflows/release.yml).

### Minimum Requirements (macOS)
- **CPU:** Apple Silicon (M1 or newer)
- **OS:** macOS 11 Big Sur or newer (macOS 12+ recommended)
- **RAM:** 4 GB (uses ~300–450 MB at runtime)
- **Network:** None (100% offline)

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Desktop Shell & Backend** | Rust, Tauri v2, `std::process::Command` (UCI over stdin/stdout), Serde, Chrono |
| **Chess Engine** | Stockfish 19 (dual-process: gameplay + `MultiPV=3 depth 15` background analyzer) |
| **Frontend** | React 18, TypeScript, Vite, `chess.js`, `chessground`, Lucide icons |
| **Storage** | Local atomic JSON (`player_profile.json` in OS App Data directory) |

---

## Building from Source

### Prerequisites
- [Node.js](https://nodejs.org/) 20+
- [Rust](https://www.rust-lang.org/) stable toolchain
- Local Stockfish binary:
  - **macOS:** `brew install stockfish`
  - **Ubuntu/Debian:** `sudo apt install stockfish libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`
  - **Windows:** place `stockfish.exe` inside `src-tauri/bin/`

### Run in Development
```bash
npm install
npm run tauri dev
```

### Build Production Installer
```bash
npm run tauri build
```

### Run Tests
```bash
# Frontend type-check & production bundle
npm run build

# Rust unit tests & live Stockfish UCI integration tests
cargo test --manifest-path src-tauri/Cargo.toml
```
