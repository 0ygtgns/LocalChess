/**
 * Real studio-recorded wooden chess piece sound player.
 * Uses locally bundled MP3 files in /sounds/ (100% offline) with Web Audio
 * decoding for zero-latency playback and continuous 0..1 volume control.
 */

type SoundKind =
  | "move"
  | "capture"
  | "castle"
  | "check"
  | "promote"
  | "gameStart"
  | "gameEnd";

type SampleKey = "move" | "capture" | "notify";

const SAMPLE_URLS: Record<SampleKey, string> = {
  move: "/sounds/move.mp3",
  capture: "/sounds/capture.mp3",
  notify: "/sounds/notify.mp3",
};

class ChessSoundEngine {
  private ctx: AudioContext | null = null;
  private buffers: Partial<Record<SampleKey, AudioBuffer>> = {};
  private loading = false;
  private volume = 0.75; // 0.0 .. 1.0
  private muted = false;

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    if (!this.loading && Object.keys(this.buffers).length === 0) {
      this.loading = true;
      void this.preloadAll(this.ctx);
    }
    return this.ctx;
  }

  private async preloadAll(ctx: AudioContext) {
    await Promise.all(
      (Object.keys(SAMPLE_URLS) as SampleKey[]).map(async (key) => {
        try {
          const res = await fetch(SAMPLE_URLS[key]);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          this.buffers[key] = await ctx.decodeAudioData(arr);
        } catch {
          // Fallback to HTMLAudioElement if decode fails
        }
      })
    );
  }

  public warmup() {
    this.ensureContext();
  }

  private triggerSample(
    key: SampleKey,
    gainScale = 1.0,
    delaySec = 0,
    playbackRate = 1.0
  ) {
    if (this.muted || this.volume <= 0.001) return;
    const finalGain = Math.min(1, this.volume * gainScale);
    const ctx = this.ensureContext();

    if (ctx && this.buffers[key]) {
      const src = ctx.createBufferSource();
      src.buffer = this.buffers[key]!;
      src.playbackRate.value = playbackRate;
      const gain = ctx.createGain();
      gain.gain.value = finalGain;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(ctx.currentTime + delaySec);
      return;
    }

    // Immediate fallback if AudioBuffer is still decoding on the very first click
    const playFallback = () => {
      try {
        const audio = new Audio(SAMPLE_URLS[key]);
        audio.volume = finalGain;
        audio.playbackRate = playbackRate;
        void audio.play();
      } catch {
        // ignore autoplay restrictions
      }
    };

    if (delaySec > 0) {
      window.setTimeout(playFallback, Math.round(delaySec * 1000));
    } else {
      playFallback();
    }
  }

  public play(kind: SoundKind) {
    switch (kind) {
      case "move":
        this.triggerSample("move", 1.0);
        break;
      case "capture":
        this.triggerSample("capture", 1.0);
        break;
      case "castle":
        this.triggerSample("move", 0.95, 0);
        this.triggerSample("move", 1.0, 0.11, 0.96);
        break;
      case "check":
        this.triggerSample("capture", 1.0, 0, 1.06);
        break;
      case "promote":
        this.triggerSample("capture", 1.0);
        break;
      case "gameStart":
        this.triggerSample("notify", 0.55);
        break;
      case "gameEnd":
        this.triggerSample("notify", 0.65);
        break;
    }
  }

  public previewTick() {
    this.triggerSample("move", 1.0);
  }
}

export const chessSound = new ChessSoundEngine();

export function playMoveSound(opts: {
  san: string;
  captured?: string;
  promotion?: string;
  isCheck: boolean;
}) {
  if (opts.promotion) {
    chessSound.play("promote");
  } else if (opts.san === "O-O" || opts.san === "O-O-O") {
    chessSound.play("castle");
  } else if (opts.captured) {
    chessSound.play("capture");
  } else if (opts.isCheck) {
    chessSound.play("check");
  } else {
    chessSound.play("move");
  }
}
