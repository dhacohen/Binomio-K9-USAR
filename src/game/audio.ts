/**
 * Procedural Web Audio synthesizer for K9 USAR tactile immersion.
 * Zero external audio files required.
 */
import { Voice } from './voice';

export class SARAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;
  private lastPantTime = 0;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.65;
      this.masterGain.connect(this.ctx.destination);

      // Shared 2-second white noise buffer
      const length = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Looping wind layer
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 260;
      this.windFilter.Q.value = 1.4;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.08;
      windSrc.connect(this.windFilter).connect(this.windGain).connect(this.masterGain);
      windSrc.start();

      // Looping rain layer
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.noiseBuffer;
      rainSrc.loop = true;
      this.rainFilter = this.ctx.createBiquadFilter();
      this.rainFilter.type = 'highpass';
      this.rainFilter.frequency.value = 1100;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(this.rainFilter).connect(this.rainGain).connect(this.masterGain);
      rainSrc.start();

      this.initialized = true;
    } catch {
      // Audio unavailable
    }
  }

  public setMuted(muted: boolean): void {
    this.voice.setMuted(muted);
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateAmbience(windSpeedMs: number, raining: boolean, timeSec: number): void {
    if (!this.ctx || !this.windGain || !this.windFilter || !this.rainGain) return;
    const now = this.ctx.currentTime;
    const gust = 0.72 + Math.sin(timeSec * 0.43) * 0.18 + Math.sin(timeSec * 1.1) * 0.1;
    const targetWind = Math.min(0.24, (windSpeedMs / 10) * 0.18) * gust;
    this.windGain.gain.setTargetAtTime(targetWind, now, 0.25);
    this.windFilter.frequency.setTargetAtTime(180 + windSpeedMs * 32 * gust, now, 0.3);
    this.rainGain.gain.setTargetAtTime(raining ? 0.14 : 0, now, 0.35);
  }

  public playFootstep(surface: 'concrete' | 'gravel' | 'snow' = 'concrete'): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value =
      surface === 'snow' ? 680 + Math.random() * 180 : surface === 'gravel' ? 1400 + Math.random() * 450 : 950 + Math.random() * 300;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 0.12);
  }

  public playWhistleCommand(pattern: 'single' | 'double' | 'recall' | 'stay'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const emit = (offset: number, dur: number, fStart: number, fEnd: number) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fStart, now + offset);
      osc.frequency.exponentialRampToValueAtTime(fEnd, now + offset + dur);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.14, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain).connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.02);
    };

    if (pattern === 'single') emit(0, 0.16, 2600, 2950);
    else if (pattern === 'double') {
      emit(0, 0.1, 2500, 2850);
      emit(0.14, 0.13, 2750, 3100);
    } else if (pattern === 'recall') {
      emit(0, 0.09, 2900, 3250);
      emit(0.12, 0.09, 2900, 3250);
      emit(0.24, 0.18, 2950, 2600);
    } else {
      emit(0, 0.24, 1950, 1750);
    }
  }

  public playDogBark(distanceM: number, urgent = true): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const atten = Math.max(0.12, Math.min(1, 1 - distanceM / 42));

    const singleBark = (offset: number, pitchMul: number) => {
      // Vocal chord formant oscillator
      const osc = this.ctx!.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340 * pitchMul, now + offset);
      osc.frequency.exponentialRampToValueAtTime(520 * pitchMul, now + offset + 0.04);
      osc.frequency.exponentialRampToValueAtTime(220 * pitchMul, now + offset + 0.17);

      const bp = this.ctx!.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(760 * pitchMul, now + offset);
      bp.Q.value = 2.1;

      const gain = this.ctx!.createGain();
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.32 * atten, now + offset + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.19);

      osc.connect(bp).connect(gain).connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.21);

      // Breath rasp layer
      const n = this.ctx!.createBufferSource();
      n.buffer = this.noiseBuffer!;
      const ng = this.ctx!.createGain();
      ng.gain.setValueAtTime(0.001, now + offset);
      ng.gain.linearRampToValueAtTime(0.14 * atten, now + offset + 0.015);
      ng.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);
      const nf = this.ctx!.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = 950;
      n.connect(nf).connect(ng).connect(this.masterGain!);
      n.start(now + offset, Math.random() * 1.1, 0.16);
    };

    singleBark(0, urgent ? 1.05 : 0.92);
    if (urgent) {
      singleBark(0.24, 1.12);
    }
  }

  public playDogPant(heatStress: number, timeSec: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (heatStress < 45) return;
    const rate = heatStress > 75 ? 0.36 : 0.55;
    if (timeSec - this.lastPantTime < rate) return;
    this.lastPantTime = timeSec;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1450;
    bp.Q.value = 2.4;
    const g = this.ctx.createGain();
    const vol = Math.min(0.075, ((heatStress - 40) / 60) * 0.075);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(bp).connect(g).connect(this.masterGain);
    src.start(now, Math.random() * 1.4, 0.16);
  }

  public playSprayPaint(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.04);
    g.gain.setValueAtTime(0.16, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    src.connect(hp).connect(g).connect(this.masterGain);
    src.start(now, Math.random() * 0.5, 0.6);
  }

  /** Air horn: one long blast stops the work, one long and one short resumes it, three short clear the site. */
  public playHorn(signal: 'quiet' | 'resume' | 'evacuate'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const blasts = signal === 'quiet' ? [3] : signal === 'resume' ? [3, 1] : [1, 1, 1];
    let at = this.ctx.currentTime + 0.05;
    for (const len of blasts) {
      const g = this.ctx.createGain();
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1700;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.11, at + 0.05);
      g.gain.setValueAtTime(0.11, at + len - 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      lp.connect(g).connect(this.masterGain);
      for (const f of [392, 494, 397]) {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.connect(lp);
        o.start(at);
        o.stop(at + len + 0.02);
      }
      at += len + 0.35;
    }
  }

  public readonly voice = new Voice();
  private droneTone: { gain: GainNode; stop: () => void; osc: OscillatorNode[] } | null = null;

  /** Rotor hum. level 0 turns it off; effort bends the pitch. */
  public setDrone(level: number, effort = 0): void {
    if (!this.ctx || !this.masterGain) return;
    if (level <= 0 || this.muted) {
      if (this.droneTone) { this.droneTone.stop(); this.droneTone = null; }
      return;
    }
    if (!this.droneTone) {
      const gain = this.ctx.createGain(), lp = this.ctx.createBiquadFilter();
      gain.gain.value = 0;
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      lp.connect(gain).connect(this.masterGain);
      const osc = [181, 187, 193, 366].map((f) => {
        const o = this.ctx!.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.connect(lp);
        o.start();
        return o;
      });
      this.droneTone = { gain, osc, stop: () => { for (const o of osc) o.stop(); gain.disconnect(); } };
    }
    const now = this.ctx.currentTime;
    this.droneTone.gain.gain.setTargetAtTime(level * 0.05, now, 0.15);
    this.droneTone.osc.forEach((o, i) => o.frequency.setTargetAtTime([181, 187, 193, 366][i] * (1 + effort * 0.12), now, 0.2));
  }

  private motor: { gain: GainNode; osc: OscillatorNode[]; stop: () => void } | null = null;
  /** Diesel at a distance. */
  public setEngine(level: number, effort: number): void {
    if (!this.ctx || !this.masterGain) return;
    if (level < 0.02 || this.muted) {
      if (this.motor) { this.motor.stop(); this.motor = null; }
      return;
    }
    if (!this.motor) {
      const gain = this.ctx.createGain(), lp = this.ctx.createBiquadFilter();
      gain.gain.value = 0;
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      lp.connect(gain).connect(this.masterGain);
      const osc = [41, 62, 83].map((f) => { const o = this.ctx!.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); return o; });
      this.motor = { gain, osc, stop: () => { for (const o of osc) o.stop(); gain.disconnect(); } };
    }
    const now = this.ctx.currentTime;
    this.motor.gain.gain.setTargetAtTime(level * 0.16, now, 0.2);
    this.motor.osc.forEach((o, i) => o.frequency.setTargetAtTime([41, 62, 83][i] * (1 + effort * 0.9), now, 0.25));
  }

  /** Two side-release buckles, one after the other. */
  public playBuckle(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    for (const at of [0, 0.13]) {
      const now = this.ctx.currentTime + at;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2100 + at * 3000;
      bp.Q.value = 5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      src.connect(bp).connect(g).connect(this.masterGain);
      src.start(now, Math.random() * 0.5, 0.06);
    }
  }

  public playWindPuff(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(750, now);
    bp.frequency.exponentialRampToValueAtTime(320, now + 0.32);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    src.connect(bp).connect(g).connect(this.masterGain);
    src.start(now, 0.2, 0.38);
  }

  public playRadioConfirm(positive = true): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const g = this.ctx.createGain();
    if (positive) {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.09);
    } else {
      osc.frequency.setValueAtTime(360, now);
      osc.frequency.setValueAtTime(240, now + 0.11);
    }
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playAftershockRumble(durationSec = 4.2): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(92, now);
    lp.frequency.linearRampToValueAtTime(145, now + durationSec * 0.35);
    lp.frequency.linearRampToValueAtTime(60, now + durationSec);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.45);
    g.gain.setValueAtTime(0.35, now + durationSec * 0.65);
    g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(lp).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + durationSec + 0.05);
  }

  public playVictimTap(distanceM: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (distanceM > 14) return;
    const now = this.ctx.currentTime;
    const atten = Math.max(0.08, 1 - distanceM / 14) * 0.2;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.16;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(210, t);
      osc.frequency.exponentialRampToValueAtTime(75, t + 0.07);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(atten, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.09);
    }
  }

  public dispose(): void {
    try {
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.initialized = false;
  }
}
