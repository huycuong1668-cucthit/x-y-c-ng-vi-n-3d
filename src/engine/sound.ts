import { AudioSettings } from '../types/game';

export interface SpatialAudioParams {
  listenerX: number;
  listenerY: number;
  listenerZ: number;
  forwardX: number;
  forwardZ: number;
  paused: boolean;
  crowdIntensity: number;
  crowdX: number;
  crowdZ: number;
  crowdDistSq: number;
  waterIntensity: number;
  waterX: number;
  waterZ: number;
  waterDistSq: number;
  rideIntensity: number;
  rideX: number;
  rideZ: number;
  rideDistSq: number;
  musicIntensity: number;
  musicX: number;
  musicZ: number;
  musicDistSq: number;
  sirenIntensity: number;
  sirenX: number;
  sirenZ: number;
  sirenDistSq: number;
  hoseIntensity: number;
  hoseX: number;
  hoseZ: number;
  hoseDistSq: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeStereoPan(
  srcX: number,
  srcZ: number,
  listenerX: number,
  listenerZ: number,
  forwardX: number,
  forwardZ: number,
): number {
  const dx = srcX - listenerX;
  const dz = srcZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.25) return 0;
  // Right vector in XZ plane given forward = (forwardX, forwardZ) with +Y up: right = (-forwardZ, forwardX)
  const rightX = -forwardZ;
  const rightZ = forwardX;
  return clamp((dx * rightX + dz * rightZ) / dist, -0.92, 0.92);
}

function computeAttenuation(distSq3d: number, refDist: number): number {
  return 1 / (1 + distSq3d / (refDist * refDist));
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;
  private settings: AudioSettings = {
    master: 0.78,
    ambience: 0.75,
    rides: 0.8,
    sirens: 0.9,
    ui: 0.7,
  };

  // Master & channel buses
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ridesGain: GainNode | null = null;
  private sirensGain: GainNode | null = null;
  private uiGain: GainNode | null = null;

  // Continuous procedural spatial nodes
  private spatialInitialized = false;
  private breezeGain: GainNode | null = null;

  private crowdGain: GainNode | null = null;
  private crowdPanner: StereoPannerNode | null = null;

  private waterGain: GainNode | null = null;
  private waterPanner: StereoPannerNode | null = null;

  private motorGain: GainNode | null = null;
  private motorPanner: StereoPannerNode | null = null;
  private motorFilter: BiquadFilterNode | null = null;

  private musicGain: GainNode | null = null;
  private musicPanner: StereoPannerNode | null = null;
  private musicOsc1: OscillatorNode | null = null;
  private musicOsc2: OscillatorNode | null = null;
  private musicStepTimer = 0;
  private musicStepIdx = 0;

  private sirenGain: GainNode | null = null;
  private sirenPanner: StereoPannerNode | null = null;

  private hoseGain: GainNode | null = null;
  private hosePanner: StereoPannerNode | null = null;

  private ensureContext(allowWhenMuted = false): AudioContext | null {
    if (this.muted && !allowWhenMuted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.initBuses(this.ctx);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.spatialInitialized) {
      this.initSpatialSoundscape(this.ctx);
    }
    return this.muted ? null : this.ctx;
  }

  private initBuses(ctx: AudioContext) {
    this.masterGain = ctx.createGain();
    this.ambienceGain = ctx.createGain();
    this.ridesGain = ctx.createGain();
    this.sirensGain = ctx.createGain();
    this.uiGain = ctx.createGain();

    this.ambienceGain.connect(this.masterGain);
    this.ridesGain.connect(this.masterGain);
    this.sirensGain.connect(this.masterGain);
    this.uiGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.applyMixerGains();
  }

  private applyMixerGains() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const master = this.muted ? 0 : clamp(this.settings.master, 0, 1);
    this.masterGain.gain.setTargetAtTime(master, now, 0.05);
    this.ambienceGain?.gain.setTargetAtTime(clamp(this.settings.ambience, 0, 1), now, 0.05);
    this.ridesGain?.gain.setTargetAtTime(clamp(this.settings.rides, 0, 1), now, 0.05);
    this.sirensGain?.gain.setTargetAtTime(clamp(this.settings.sirens, 0, 1), now, 0.05);
    this.uiGain?.gain.setTargetAtTime(clamp(this.settings.ui, 0, 1), now, 0.05);
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number, mode: 'pink' | 'chatter'): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let syllableEnv = 0.4;
    let syllableCounter = 0;

    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      const pink = (b0 + b1 + b2 + b3 + white * 0.1848) * 0.11;
      b3 = white * 0.115926;

      if (mode === 'chatter') {
        if (syllableCounter <= 0) {
          syllableCounter = Math.floor(sampleRate * (0.09 + Math.random() * 0.22));
          syllableEnv = 0.25 + Math.random() * 0.95;
        }
        syllableCounter--;
        const mod = 0.65 + 0.35 * Math.sin((i / sampleRate) * 19.0) * Math.sin((i / sampleRate) * 4.3);
        data[i] = pink * syllableEnv * mod;
      } else {
        data[i] = pink;
      }
    }

    // Crossfade start/end 40ms for seamless click-free looping
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.05), Math.floor(length * 0.1));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      const blended = data[i] * t + data[tailIdx] * (1 - t);
      data[i] = blended;
      data[tailIdx] = blended;
    }

    return buffer;
  }

  private initSpatialSoundscape(ctx: AudioContext) {
    if (this.spatialInitialized || !this.ambienceGain || !this.ridesGain || !this.sirensGain) return;
    this.spatialInitialized = true;

    const pinkBuffer = this.createNoiseBuffer(ctx, 4.0, 'pink');
    const chatterBuffer = this.createNoiseBuffer(ctx, 4.5, 'chatter');

    // 1. Soft outdoor park air / breeze bed
    const breezeSrc = ctx.createBufferSource();
    breezeSrc.buffer = pinkBuffer;
    breezeSrc.loop = true;
    const breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'lowpass';
    breezeFilter.frequency.value = 340;
    this.breezeGain = ctx.createGain();
    this.breezeGain.gain.value = 0;
    breezeSrc.connect(breezeFilter);
    breezeFilter.connect(this.breezeGain);
    this.breezeGain.connect(this.ambienceGain);
    breezeSrc.start();

    // 2. Crowd chatter & laughter murmur (dual vocal formant filters)
    const crowdSrc = ctx.createBufferSource();
    crowdSrc.buffer = chatterBuffer;
    crowdSrc.loop = true;
    const formantLow = ctx.createBiquadFilter();
    formantLow.type = 'bandpass';
    formantLow.frequency.value = 520;
    formantLow.Q.value = 1.6;
    const formantHigh = ctx.createBiquadFilter();
    formantHigh.type = 'bandpass';
    formantHigh.frequency.value = 1320;
    formantHigh.Q.value = 1.8;

    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    this.crowdPanner = ctx.createStereoPanner();
    crowdSrc.connect(formantLow);
    crowdSrc.connect(formantHigh);
    formantLow.connect(this.crowdGain);
    formantHigh.connect(this.crowdGain);
    this.crowdGain.connect(this.crowdPanner);
    this.crowdPanner.connect(this.ambienceGain);
    crowdSrc.start();

    // 3. Fountain jets & lake water splash shimmer
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = pinkBuffer;
    waterSrc.loop = true;
    const waterBand = ctx.createBiquadFilter();
    waterBand.type = 'bandpass';
    waterBand.frequency.value = 1750;
    waterBand.Q.value = 0.75;
    const waterAir = ctx.createBiquadFilter();
    waterAir.type = 'highshelf';
    waterAir.frequency.value = 2800;
    waterAir.gain.value = 4.5;
    this.waterGain = ctx.createGain();
    this.waterGain.gain.value = 0;
    this.waterPanner = ctx.createStereoPanner();
    waterSrc.connect(waterBand);
    waterBand.connect(waterAir);
    waterAir.connect(this.waterGain);
    this.waterGain.connect(this.waterPanner);
    this.waterPanner.connect(this.ridesGain);
    waterSrc.start();

    // 4. Ride hydraulic / electric motor hum
    const motorOsc1 = ctx.createOscillator();
    motorOsc1.type = 'triangle';
    motorOsc1.frequency.value = 64;
    const motorOsc2 = ctx.createOscillator();
    motorOsc2.type = 'sawtooth';
    motorOsc2.frequency.value = 128;
    const motorSubGain = ctx.createGain();
    motorSubGain.gain.value = 0.35;

    const motorLfo = ctx.createOscillator();
    motorLfo.type = 'sine';
    motorLfo.frequency.value = 2.4;
    const motorLfoGain = ctx.createGain();
    motorLfoGain.gain.value = 45;

    this.motorFilter = ctx.createBiquadFilter();
    this.motorFilter.type = 'lowpass';
    this.motorFilter.frequency.value = 240;
    motorLfo.connect(motorLfoGain);
    motorLfoGain.connect(this.motorFilter.frequency);

    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorPanner = ctx.createStereoPanner();

    motorOsc1.connect(this.motorFilter);
    motorOsc2.connect(motorSubGain);
    motorSubGain.connect(this.motorFilter);
    this.motorFilter.connect(this.motorGain);
    this.motorGain.connect(this.motorPanner);
    this.motorPanner.connect(this.ridesGain);

    motorOsc1.start();
    motorOsc2.start();
    motorLfo.start();

    // 5. Fairground / Circus Calliope & Music Stage warmth
    this.musicOsc1 = ctx.createOscillator();
    this.musicOsc1.type = 'triangle';
    this.musicOsc1.frequency.value = 523.25;
    this.musicOsc2 = ctx.createOscillator();
    this.musicOsc2.type = 'sine';
    this.musicOsc2.frequency.value = 659.25;
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 1600;
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicPanner = ctx.createStereoPanner();
    this.musicOsc1.connect(musicFilter);
    this.musicOsc2.connect(musicFilter);
    musicFilter.connect(this.musicGain);
    this.musicGain.connect(this.musicPanner);
    this.musicPanner.connect(this.ridesGain);
    this.musicOsc1.start();
    this.musicOsc2.start();

    // 6. Fire truck dual-tone modulated siren
    const sirenOsc = ctx.createOscillator();
    sirenOsc.type = 'sawtooth';
    sirenOsc.frequency.value = 720;
    const sirenLfo = ctx.createOscillator();
    sirenLfo.type = 'sine';
    sirenLfo.frequency.value = 1.45;
    const sirenLfoDepth = ctx.createGain();
    sirenLfoDepth.gain.value = 140;
    sirenLfo.connect(sirenLfoDepth);
    sirenLfoDepth.connect(sirenOsc.frequency);

    const sirenFilter = ctx.createBiquadFilter();
    sirenFilter.type = 'lowpass';
    sirenFilter.frequency.value = 1650;
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenPanner = ctx.createStereoPanner();
    sirenOsc.connect(sirenFilter);
    sirenFilter.connect(this.sirenGain);
    this.sirenGain.connect(this.sirenPanner);
    this.sirenPanner.connect(this.sirensGain);
    sirenOsc.start();
    sirenLfo.start();

    // 7. Pressurized fire hose water jet spray
    const hoseSrc = ctx.createBufferSource();
    hoseSrc.buffer = pinkBuffer;
    hoseSrc.loop = true;
    const hoseFilter = ctx.createBiquadFilter();
    hoseFilter.type = 'bandpass';
    hoseFilter.frequency.value = 2400;
    hoseFilter.Q.value = 1.1;
    this.hoseGain = ctx.createGain();
    this.hoseGain.gain.value = 0;
    this.hosePanner = ctx.createStereoPanner();
    hoseSrc.connect(hoseFilter);
    hoseFilter.connect(this.hoseGain);
    this.hoseGain.connect(this.hosePanner);
    this.hosePanner.connect(this.sirensGain);
    hoseSrc.start();
  }

  public unlock() {
    this.ensureContext(false);
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && !muted && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.applyMixerGains();
  }

  public setSettings(settings: AudioSettings) {
    this.settings = { ...settings };
    this.applyMixerGains();
  }

  public updateSpatialAudio(dt: number, params: SpatialAudioParams) {
    if (this.muted || !this.ctx || !this.spatialInitialized) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    if (params.paused) {
      this.breezeGain?.gain.setTargetAtTime(0, now, 0.08);
      this.crowdGain?.gain.setTargetAtTime(0, now, 0.08);
      this.waterGain?.gain.setTargetAtTime(0, now, 0.08);
      this.motorGain?.gain.setTargetAtTime(0, now, 0.08);
      this.musicGain?.gain.setTargetAtTime(0, now, 0.08);
      this.sirenGain?.gain.setTargetAtTime(0, now, 0.08);
      this.hoseGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const heightAtt = 1 / (1 + Math.max(0, params.listenerY - 4) * 0.045);

    // Gentle breeze fills outdoor park scene subtly
    this.breezeGain?.gain.setTargetAtTime(0.032 * heightAtt, now, 0.15);

    // Crowd chatter near nearby visitors
    if (this.crowdGain && this.crowdPanner) {
      const att = computeAttenuation(params.crowdDistSq, 14);
      const target = clamp(params.crowdIntensity * att * 0.16 * heightAtt, 0, 0.22);
      const pan = computeStereoPan(
        params.crowdX,
        params.crowdZ,
        params.listenerX,
        params.listenerZ,
        params.forwardX,
        params.forwardZ,
      );
      this.crowdGain.gain.setTargetAtTime(target, now, 0.12);
      this.crowdPanner.pan.setTargetAtTime(pan, now, 0.1);
    }

    // Water fountains / lakes
    if (this.waterGain && this.waterPanner) {
      const att = computeAttenuation(params.waterDistSq, 15);
      const target = clamp(params.waterIntensity * att * 0.12 * heightAtt, 0, 0.16);
      const pan = computeStereoPan(
        params.waterX,
        params.waterZ,
        params.listenerX,
        params.listenerZ,
        params.forwardX,
        params.forwardZ,
      );
      this.waterGain.gain.setTargetAtTime(target, now, 0.12);
      this.waterPanner.pan.setTargetAtTime(pan, now, 0.1);
    }

    // Ride mechanical motors
    if (this.motorGain && this.motorPanner) {
      const att = computeAttenuation(params.rideDistSq, 17);
      const target = clamp(params.rideIntensity * att * 0.085 * heightAtt, 0, 0.12);
      const pan = computeStereoPan(
        params.rideX,
        params.rideZ,
        params.listenerX,
        params.listenerZ,
        params.forwardX,
        params.forwardZ,
      );
      this.motorGain.gain.setTargetAtTime(target, now, 0.14);
      this.motorPanner.pan.setTargetAtTime(pan, now, 0.1);
    }

    // Fairground / Animal Circus / Music Stage pleasant melody shimmer
    if (this.musicGain && this.musicPanner && this.musicOsc1 && this.musicOsc2) {
      const att = computeAttenuation(params.musicDistSq, 19);
      const target = clamp(params.musicIntensity * att * 0.036 * heightAtt, 0, 0.055);
      const pan = computeStereoPan(
        params.musicX,
        params.musicZ,
        params.listenerX,
        params.listenerZ,
        params.forwardX,
        params.forwardZ,
      );
      this.musicGain.gain.setTargetAtTime(target, now, 0.14);
      this.musicPanner.pan.setTargetAtTime(pan, now, 0.1);

      if (target > 0.002) {
        this.musicStepTimer += dt;
        if (this.musicStepTimer >= 0.42) {
          this.musicStepTimer = 0;
          const melody = [523.25, 587.33, 659.25, 783.99, 659.25, 880, 783.99, 587.33];
          const rootNote = melody[this.musicStepIdx % melody.length];
          this.musicOsc1.frequency.setTargetAtTime(rootNote, now, 0.03);
          this.musicOsc2.frequency.setTargetAtTime(rootNote * 1.25, now, 0.03);
          this.musicStepIdx++;
        }
      }
    }

    // Active fire truck siren
    if (this.sirenGain && this.sirenPanner) {
      const att = computeAttenuation(params.sirenDistSq, 24);
      const target = clamp(params.sirenIntensity * att * 0.058, 0, 0.09);
      const pan = computeStereoPan(
        params.sirenX,
        params.sirenZ,
        params.listenerX,
        params.listenerZ,
        params.forwardX,
        params.forwardZ,
      );
      this.sirenGain.gain.setTargetAtTime(target, now, 0.1);
      this.sirenPanner.pan.setTargetAtTime(pan, now, 0.08);
    }

    // Active firefighter water hose spray
    if (this.hoseGain && this.hosePanner) {
      const att = computeAttenuation(params.hoseDistSq, 14);
      const target = clamp(params.hoseIntensity * att * 0.11, 0, 0.15);
      const pan = computeStereoPan(
        params.hoseX,
        params.hoseZ,
        params.listenerX,
        params.listenerZ,
        params.forwardX,
        params.forwardZ,
      );
      this.hoseGain.gain.setTargetAtTime(target, now, 0.12);
      this.hosePanner.pan.setTargetAtTime(pan, now, 0.08);
    }
  }

  private getUiTarget(ctx: AudioContext): AudioNode {
    return this.uiGain ?? ctx.destination;
  }

  private getSirenTarget(ctx: AudioContext): AudioNode {
    return this.sirensGain ?? ctx.destination;
  }

  public playClick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(280, ctx.currentTime + 0.06);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
    osc.connect(gain);
    gain.connect(this.getUiTarget(ctx));
    osc.start();
    osc.stop(ctx.currentTime + 0.07);
  }

  public playBuild() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const target = this.getUiTarget(ctx);
    const osc1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(160, now);
    osc1.frequency.exponentialRampToValueAtTime(65, now + 0.14);
    g1.gain.setValueAtTime(0.14, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc1.connect(g1);
    g1.connect(target);
    osc1.start(now);
    osc1.stop(now + 0.16);

    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(587.33, now + 0.04);
    osc2.frequency.setValueAtTime(880, now + 0.1);
    g2.gain.setValueAtTime(0.07, now + 0.04);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc2.connect(g2);
    g2.connect(target);
    osc2.start(now + 0.04);
    osc2.stop(now + 0.25);
  }

  public playCash() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const target = this.getUiTarget(ctx);
    [987.77, 1318.51].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.06, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.18);
      osc.connect(gain);
      gain.connect(target);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.19);
    });
  }

  public playDemolish() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.2);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(gain);
    gain.connect(this.getUiTarget(ctx));
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playQuestComplete() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const target = this.getUiTarget(ctx);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.08);
      gain.gain.setValueAtTime(0.08, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.28);
      osc.connect(gain);
      gain.connect(target);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.3);
    });
  }

  public playArrest() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const target = this.getSirenTarget(ctx);
    [880, 1174.66].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.07, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.14);
      osc.connect(gain);
      gain.connect(target);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.15);
    });
  }

  public playExplosion() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.36);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.getSirenTarget(ctx));
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playSiren() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.linearRampToValueAtTime(860, now + 0.22);
    osc.frequency.linearRampToValueAtTime(620, now + 0.44);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    osc.connect(gain);
    gain.connect(this.getSirenTarget(ctx));
    osc.start(now);
    osc.stop(now + 0.47);
  }

  public playBalloonGift() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const target = this.getUiTarget(ctx);
    [659.25, 880, 1174.66].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.05);
      gain.gain.setValueAtTime(0.045, now + idx * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.05 + 0.16);
      osc.connect(gain);
      gain.connect(target);
      osc.start(now + idx * 0.05);
      osc.stop(now + idx * 0.05 + 0.17);
    });
  }

  public playParadeFanfare() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const target = this.getUiTarget(ctx);
    const notes = [
      { f: 523.25, t: 0, d: 0.16 },
      { f: 659.25, t: 0.12, d: 0.16 },
      { f: 783.99, t: 0.24, d: 0.16 },
      { f: 1046.5, t: 0.38, d: 0.34 },
      { f: 783.99, t: 0.56, d: 0.14 },
      { f: 1046.5, t: 0.70, d: 0.42 },
    ];
    notes.forEach(({ f, t, d }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + t);
      gain.gain.setValueAtTime(0.075, now + t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
      osc.connect(gain);
      gain.connect(target);
      osc.start(now + t);
      osc.stop(now + t + d + 0.02);
    });
  }

  public playFireworkLaunch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const target = this.ridesGain ?? this.getUiTarget(ctx);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240 + Math.random() * 80, now);
    osc.frequency.exponentialRampToValueAtTime(1050 + Math.random() * 260, now + 0.38);
    gain.gain.setValueAtTime(0.022, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain);
    gain.connect(target);
    osc.start(now);
    osc.stop(now + 0.44);
  }

  public playFireworkBurst(heavy = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const target = this.ridesGain ?? this.getUiTarget(ctx);

    // Muffled aerial mortar thump
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(heavy ? 105 : 135, now);
    thump.frequency.exponentialRampToValueAtTime(28, now + 0.24);
    thumpGain.gain.setValueAtTime(heavy ? 0.095 : 0.065, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    thump.connect(thumpGain);
    thumpGain.connect(target);
    thump.start(now);
    thump.stop(now + 0.27);

    // Crisp filtered noise burst + sparkle crackle tail
    const len = Math.floor(ctx.sampleRate * 0.48);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 1.85);
      const crackle = i > len * 0.25 && Math.random() < 0.06 ? 1.8 : 0.55;
      ch[i] = (Math.random() * 2 - 1) * env * crackle;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(heavy ? 950 : 1450, now);
    bp.Q.value = 0.7;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(heavy ? 0.08 : 0.055, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(bp);
    bp.connect(nGain);
    nGain.connect(target);
    src.start(now);
  }
}

export const soundEngine = new SoundEngine();
