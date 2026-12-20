import { createStore } from 'zustand/vanilla';
import { AMBIENT_CHANNELS, type AmbientChannel } from '@/types';

/**
 * Procedural ambient soundscapes for Focus. Every sound is synthesised with the
 * Web Audio API from noise and oscillators: no recordings, so no licensing,
 * no downloads and nothing to cache.
 *
 * The AudioContext is created on the first `start()`, which the UI only calls
 * from a click; nothing ever plays without a user gesture.
 */

type AudioContextCtor = typeof AudioContext;

function getCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const g = globalThis as typeof globalThis & { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

interface Voice {
  output: GainNode;
  sources: AudioScheduledSourceNode[];
  timers: number[];
}

export interface AmbientState {
  playing: Record<AmbientChannel, boolean>;
  muted: boolean;
}

const silent = Object.fromEntries(AMBIENT_CHANNELS.map((c) => [c, false])) as Record<AmbientChannel, boolean>;

const FADE_IN_S = 1.4;
const FADE_OUT_S = 0.6;
/** Headroom: the four channels together stay well below clipping. */
const CHANNEL_GAIN: Record<AmbientChannel, number> = { rain: 0.32, space: 0.22, ocean: 0.38, wind: 0.3 };

function noiseBuffer(ctx: BaseAudioContext, kind: 'white' | 'brown', seconds = 4): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (kind === 'white') data[i] = white * 0.6;
    else {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
  }
  return buffer;
}

export class AmbientEngine {
  readonly state = createStore<AmbientState>()(() => ({ playing: { ...silent }, muted: false }));
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices = new Map<AmbientChannel, Voice>();
  private volumes: Record<AmbientChannel, number> = { rain: 0.5, space: 0.4, ocean: 0.45, wind: 0.35 };
  private buffers: { white?: AudioBuffer; brown?: AudioBuffer } = {};

  get isSupported(): boolean {
    return getCtor() !== null;
  }

  get hasContext(): boolean {
    return this.ctx !== null;
  }

  private ensure(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const Ctor = getCtor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.state.getState().muted ? 0 : 1;
      const compressor = ctx.createDynamicsCompressor();
      master.connect(compressor).connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      return ctx;
    } catch {
      return null;
    }
  }

  private buffer(kind: 'white' | 'brown'): AudioBuffer {
    const ctx = this.ctx!;
    return (this.buffers[kind] ??= noiseBuffer(ctx, kind));
  }

  private loop(kind: 'white' | 'brown'): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.buffer(kind);
    src.loop = true;
    // Random start offsets keep simultaneous channels from phase-aligning.
    src.start(0, Math.random() * 3);
    return src;
  }

  private lfo(frequency: number, depth: number, target: AudioParam): OscillatorNode {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.value = depth;
    osc.connect(gain).connect(target);
    osc.start();
    return osc;
  }

  private build(channel: AmbientChannel, out: GainNode): Voice {
    const ctx = this.ctx!;
    const voice: Voice = { output: out, sources: [], timers: [] };
    switch (channel) {
      case 'rain': {
        // Steady hiss plus irregular "patter" from a band-passed layer whose gain jumps.
        const hiss = this.loop('white');
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 500;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 5200;
        hiss.connect(hp).connect(lp).connect(out);
        const patter = this.loop('white');
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2600;
        bp.Q.value = 1.4;
        const drops = ctx.createGain();
        drops.gain.value = 0;
        patter.connect(bp).connect(drops).connect(out);
        const timer = window.setInterval(() => {
          const t = ctx.currentTime;
          drops.gain.setTargetAtTime(Math.random() < 0.4 ? 0.6 + Math.random() * 0.8 : 0.05, t, 0.015);
        }, 70);
        voice.sources.push(hiss, patter);
        voice.timers.push(timer);
        break;
      }
      case 'ocean': {
        const body = this.loop('brown');
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 700;
        const swell = ctx.createGain();
        swell.gain.value = 0.55;
        body.connect(lp).connect(swell).connect(out);
        voice.sources.push(body, this.lfo(0.085, 0.42, swell.gain), this.lfo(0.085, 380, lp.frequency));
        break;
      }
      case 'wind': {
        const air = this.loop('white');
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 520;
        bp.Q.value = 0.9;
        const gust = ctx.createGain();
        gust.gain.value = 0.6;
        air.connect(bp).connect(gust).connect(out);
        voice.sources.push(air, this.lfo(0.045, 320, bp.frequency), this.lfo(0.07, 0.35, gust.gain));
        break;
      }
      case 'space': {
        // A slow, consonant drone (A1, E2, A2 slightly detuned) under a breathing filter.
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 520;
        lp.Q.value = 0.7;
        lp.connect(out);
        for (const [freq, detune, level] of [
          [55, -4, 0.5],
          [82.41, 3, 0.32],
          [110, 6, 0.26],
          [164.81, -7, 0.12],
        ] as const) {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;
          osc.detune.value = detune;
          const g = ctx.createGain();
          g.gain.value = level;
          osc.connect(g).connect(lp);
          osc.start();
          voice.sources.push(osc);
        }
        const shimmer = this.loop('brown');
        const shimmerGain = ctx.createGain();
        shimmerGain.gain.value = 0.08;
        shimmer.connect(shimmerGain).connect(lp);
        voice.sources.push(shimmer, this.lfo(0.03, 260, lp.frequency));
        break;
      }
    }
    return voice;
  }

  /** Starts a channel. Must be called from a user gesture the first time. */
  start(channel: AmbientChannel): boolean {
    if (this.voices.has(channel)) return true;
    const ctx = this.ensure();
    if (!ctx || !this.master) return false;
    try {
      const out = ctx.createGain();
      out.gain.value = 0.0001;
      out.connect(this.master);
      const voice = this.build(channel, out);
      out.gain.setTargetAtTime(this.volumes[channel] * CHANNEL_GAIN[channel], ctx.currentTime, FADE_IN_S / 3);
      this.voices.set(channel, voice);
      this.setPlaying(channel, true);
      return true;
    } catch {
      return false;
    }
  }

  stop(channel: AmbientChannel): void {
    const voice = this.voices.get(channel);
    if (!voice || !this.ctx) return;
    this.voices.delete(channel);
    this.setPlaying(channel, false);
    const ctx = this.ctx;
    voice.timers.forEach((t) => window.clearInterval(t));
    voice.output.gain.setTargetAtTime(0.0001, ctx.currentTime, FADE_OUT_S / 3);
    const end = ctx.currentTime + FADE_OUT_S + 0.1;
    for (const src of voice.sources) {
      try {
        src.stop(end);
      } catch {
        /* already stopped */
      }
    }
    window.setTimeout(() => voice.output.disconnect(), (FADE_OUT_S + 0.2) * 1000);
  }

  stopAll(): void {
    for (const channel of [...this.voices.keys()]) this.stop(channel);
  }

  setVolume(channel: AmbientChannel, volume: number): void {
    const v = Math.min(1, Math.max(0, volume));
    this.volumes[channel] = v;
    const voice = this.voices.get(channel);
    if (voice && this.ctx) voice.output.gain.setTargetAtTime(Math.max(0.0001, v * CHANNEL_GAIN[channel]), this.ctx.currentTime, 0.08);
  }

  setMuted(muted: boolean): void {
    this.state.setState({ muted });
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  private setPlaying(channel: AmbientChannel, value: boolean) {
    const { playing } = this.state.getState();
    this.state.setState({ playing: { ...playing, [channel]: value } });
  }

  /** Stops everything and releases the audio device. */
  async dispose(): Promise<void> {
    this.stopAll();
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.buffers = {};
    if (ctx) await ctx.close().catch(() => {});
  }
}

export const ambientEngine = new AmbientEngine();
