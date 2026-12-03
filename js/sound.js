/**
 * Sound Effects Manager (Web Audio API — zero external audio files required)
 */

class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('poker_sound_muted') === 'true';
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  isMuted() {
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('poker_sound_muted', String(this.muted));
    if (!this.muted) {
      this.playChip();
    }
    return this.muted;
  }

  tone(freq, duration, { type = 'sine', volume = 0.12, delay = 0, endFreq = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playDeal() {
    this.tone(420, 0.06, { type: 'triangle', volume: 0.08, endFreq: 180 });
    this.tone(520, 0.06, { type: 'triangle', volume: 0.07, delay: 0.07, endFreq: 220 });
  }

  playChip() {
    this.tone(1850, 0.055, { type: 'sine', volume: 0.09, endFreq: 1400 });
    this.tone(2450, 0.045, { type: 'triangle', volume: 0.07, delay: 0.035, endFreq: 1900 });
  }

  playCheck() {
    this.tone(220, 0.05, { type: 'triangle', volume: 0.14, endFreq: 110 });
    this.tone(240, 0.05, { type: 'triangle', volume: 0.12, delay: 0.09, endFreq: 120 });
  }

  playFold() {
    this.tone(300, 0.12, { type: 'sine', volume: 0.08, endFreq: 110 });
  }

  playTurnNotify() {
    this.tone(587.33, 0.11, { type: 'sine', volume: 0.1 }); // D5
    this.tone(880, 0.16, { type: 'sine', volume: 0.1, delay: 0.09 }); // A5
  }

  playTick() {
    this.tone(920, 0.04, { type: 'square', volume: 0.04 });
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
    notes.forEach((n, i) => {
      this.tone(n, 0.24, { type: 'triangle', volume: 0.11, delay: i * 0.08 });
    });
  }

  playReaction() {
    this.tone(520, 0.07, { type: 'sine', volume: 0.07, endFreq: 760 });
  }
}

export const sound = new SoundManager();
