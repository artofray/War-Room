import type { GeminiVoiceName, ProjectileType } from '../types/game';

export type VoiceMode = 'gemini' | 'browser' | 'muted';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private voiceMode: VoiceMode = 'gemini';
  private sfxEnabled = true;
  private activeAudio: HTMLAudioElement | null = null;
  private speakingQueue: Promise<void> = Promise.resolve();
  private lastTtsTime = 0;
  private lastGeminiTtsTime = 0;
  private geminiCooldownUntil = 0;

  private ensureCtx(): AudioContext | null {
    if (!this.sfxEnabled) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setVoiceMode(mode: VoiceMode) {
    this.voiceMode = mode;
    if (mode === 'muted') {
      this.stopSpeech();
    }
  }

  public getVoiceMode(): VoiceMode {
    return this.voiceMode;
  }

  public setSfxEnabled(enabled: boolean) {
    this.sfxEnabled = enabled;
  }

  public stopSpeech() {
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public playPulleyCreak() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.045);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playTrebuchetFire() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Counterweight heavy thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(120, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    thudGain.gain.setValueAtTime(0.32, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    thud.connect(thudGain).connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.26);

    // Sling whoosh (filtered noise)
    const bufferSize = ctx.sampleRate * 0.35;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((i / bufferSize) * Math.PI);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, now + 0.05);
    filter.frequency.exponentialRampToValueAtTime(1250, now + 0.32);
    filter.Q.value = 1.8;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.22, now + 0.04);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    noise.connect(filter).connect(nGain).connect(ctx.destination);
    noise.start(now + 0.04);
  }

  public playDeathRayBeam() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(140, now);
    osc1.frequency.exponentialRampToValueAtTime(420, now + 0.45);
    osc2.frequency.setValueAtTime(283, now);
    osc2.frequency.exponentialRampToValueAtTime(845, now + 0.45);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(ctx.destination);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.2);
    osc2.stop(now + 1.2);
  }

  public playImpact(projectile: ProjectileType) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (projectile === 'flying_cow') {
      // Synthesized comic "MOOOO"
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(155, now);
      osc.frequency.linearRampToValueAtTime(175, now + 0.15);
      osc.frequency.exponentialRampToValueAtTime(112, now + 0.55);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(480, now);
      filter.Q.value = 3.2;
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.6);
      return;
    }

    if (projectile === 'royal_piano') {
      // Discordant grand piano chord crash
      const freqs = [130.81, 155.56, 196.0, 233.08, 277.18, 369.99];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sawtooth';
        osc.frequency.setValueAtTime(f + (Math.random() - 0.5) * 8, now);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.78);
      });
      return;
    }

    if (projectile === 'bouncing_anvil') {
      // Metallic ring clang
      [520, 795, 1180].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(0.09 / (i + 1), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.45);
      });
      return;
    }

    // Default explosion / stone / cheese impact
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.35);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playRepairClink() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980 + Math.random() * 180, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.08);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public speakNpcLine(
    text: string,
    voiceName: GeminiVoiceName,
    style: string,
    priority = false,
  ) {
    if (this.voiceMode === 'muted') return;
    const now = Date.now();
    // Avoid spamming overlapping autonomous background lines too rapidly
    if (!priority && now - this.lastTtsTime < 4500) {
      return;
    }
    this.lastTtsTime = now;

    if (priority) {
      this.stopSpeech();
    }

    this.speakingQueue = this.speakingQueue
      .then(async () => {
        if (this.voiceMode === 'muted') return;

        const nowMs = Date.now();
        // Pace non-priority autonomous chatter to stay within free-tier RPM limits;
        // priority player interactions bypass spacing unless in active rate-limit cooldown.
        const canUseGemini =
          this.voiceMode === 'gemini' &&
          nowMs >= this.geminiCooldownUntil &&
          (priority || nowMs - this.lastGeminiTtsTime >= 22000);

        if (canUseGemini) {
          this.lastGeminiTtsTime = nowMs;
          try {
            const res = await fetch('/api/npc/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text, voiceName, style, priority }),
            });
            if (res.status === 429) {
              const data = await res.json().catch(() => ({}));
              const retrySec = Number(data.retryAfterSec) || 60;
              this.geminiCooldownUntil = Date.now() + retrySec * 1000;
            } else if (res.ok) {
              const data = await res.json();
              if (data.rateLimited) {
                const retrySec = Number(data.retryAfterSec) || 60;
                this.geminiCooldownUntil = Date.now() + retrySec * 1000;
              } else if (data.audioBase64) {
                await this.playWavBase64(data.audioBase64);
                return;
              }
            }
          } catch {
            // Fall through cleanly to browser speech synthesis
          }
        }

        await this.speakWithBrowser(text.replace(/<[^>]+>/g, ''), voiceName);
      })
      .catch(() => {});
  }

  private playWavBase64(base64: string): Promise<void> {
    return new Promise((resolve) => {
      try {
        const audio = new Audio(`data:audio/wav;base64,${base64}`);
        audio.volume = 0.92;
        this.activeAudio = audio;
        const done = () => {
          if (this.activeAudio === audio) this.activeAudio = null;
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
      } catch {
        resolve();
      }
    });
  }

  private speakWithBrowser(text: string, voiceName: GeminiVoiceName): Promise<void> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      const pitchMap: Record<GeminiVoiceName, number> = {
        Kore: 1.22,
        Zephyr: 1.15,
        Puck: 1.18,
        Fenrir: 0.88,
        Charon: 0.78,
      };
      utter.pitch = pitchMap[voiceName] ?? 1.0;
      utter.rate = 1.04;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });
  }
}

export const soundEngine = new SoundEngine();
