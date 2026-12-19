/* Motor de áudio da DAW: vozes, cadeia de efeitos, master e export WAV. */
import * as Tone from "tone";
import type { Channel, Project } from "./types";
import { STEPS } from "./types";

export interface Voice {
  key: string;
  trigger: (time: number, midi: number, durSec: number, vel: number) => void;
  setLevel: (vol: number, pan: number, audible: boolean) => void;
  setFx: (ch: Channel) => void;
  meter: Tone.Meter;
  dispose: () => void;
}

const midiToNote = (midi: number) => Tone.Frequency(midi, "midi").toNote();

/**
 * Cria uma voz completa: fonte -> gain -> EQ -> distorção -> delay ->
 * reverb -> pan -> meter -> destino (master).
 * Funciona tanto no contexto normal quanto dentro de Tone.Offline.
 */
export function buildVoice(
  ch: Channel,
  destination: Tone.ToneAudioNode,
  sampleBuffer?: AudioBuffer | null,
): Voice {
  const meter = new Tone.Meter({ normalRange: true, smoothing: 0.8 });
  const panner = new Tone.Panner(ch.pan);
  const reverb = new Tone.Reverb({ decay: 2.8, wet: 0 });
  const delay = new Tone.FeedbackDelay({ delayTime: "8n.", feedback: 0.35, wet: 0 });
  const dist = new Tone.Distortion({ distortion: 0.4, wet: 0 });
  const eq = new Tone.EQ3({ low: 0, mid: 0, high: 0 });
  const gain = new Tone.Gain(ch.vol);
  gain.connect(eq);
  eq.connect(dist);
  dist.connect(delay);
  delay.connect(reverb);
  reverb.connect(panner);
  panner.connect(meter);
  meter.connect(destination);

  const disposables: Array<{ dispose: () => void }> = [meter, panner, reverb, delay, dist, eq, gain];
  let trigger: Voice["trigger"];

  const noise = (type: "white" | "pink", decay: number, filterType: BiquadFilterType, freq: number) => {
    const n = new Tone.NoiseSynth({ noise: { type }, envelope: { attack: 0.001, decay, sustain: 0 } });
    const f = new Tone.Filter(freq, filterType);
    n.connect(f); f.connect(gain);
    disposables.push(n, f);
    return n;
  };
  const metal = (decay: number, resonance: number) => {
    const s = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay, release: 0.05 },
      harmonicity: 5.1, modulationIndex: 32, resonance, octaves: 1.5,
    }).connect(gain);
    disposables.push(s);
    return s;
  };

  switch (ch.kind) {
    case "kick": {
      const s = new Tone.MembraneSynth({
        pitchDecay: 0.045, octaves: 7,
        envelope: { attack: 0.001, decay: 0.42, sustain: 0.01, release: 0.12 },
      }).connect(gain);
      const click = noise("white", 0.03, "highpass", 3000);
      disposables.push(s);
      trigger = (t, _m, _d, v) => {
        s.triggerAttackRelease("C1", "8n", t, v);
        click.triggerAttackRelease("64n", t, v * 0.25);
      };
      break;
    }
    case "snare": {
      const n = noise("white", 0.17, "bandpass", 1900);
      const body = new Tone.MembraneSynth({
        pitchDecay: 0.02, octaves: 3.5,
        envelope: { attack: 0.001, decay: 0.11, sustain: 0 },
      }).connect(gain);
      disposables.push(body);
      trigger = (t, _m, _d, v) => {
        n.triggerAttackRelease("16n", t, v);
        body.triggerAttackRelease("G2", "32n", t, v * 0.55);
      };
      break;
    }
    case "clap": {
      const n = noise("pink", 0.14, "bandpass", 1300);
      trigger = (t, _m, _d, v) => {
        n.triggerAttackRelease("64n", t, v * 0.6);
        n.triggerAttackRelease("64n", t + 0.011, v * 0.75);
        n.triggerAttackRelease("16n", t + 0.022, v);
      };
      break;
    }
    case "hat": {
      const s = metal(0.055, 8000);
      trigger = (t, _m, _d, v) => s.triggerAttackRelease("32n", t, v * 0.32);
      break;
    }
    case "openhat": {
      const s = metal(0.38, 6500);
      trigger = (t, _m, _d, v) => s.triggerAttackRelease("16n", t, v * 0.3);
      break;
    }
    case "perc": {
      const s = new Tone.MembraneSynth({
        pitchDecay: 0.015, octaves: 2.5,
        envelope: { attack: 0.001, decay: 0.18, sustain: 0, release: 0.05 },
      }).connect(gain);
      disposables.push(s);
      trigger = (t, m, _d, v) => s.triggerAttackRelease(midiToNote(m || 55), "16n", t, v * 0.8);
      break;
    }
    case "bass808": {
      const s = new Tone.MonoSynth({
        oscillator: { type: "sine" },
        filter: { Q: 1, type: "lowpass" },
        envelope: { attack: 0.004, decay: 0.5, sustain: 0.55, release: 0.5 },
        filterEnvelope: { attack: 0.002, decay: 0.18, sustain: 0.25, baseFrequency: 90, octaves: 2.2 },
        portamento: 0.03,
      }).connect(gain);
      disposables.push(s);
      trigger = (t, m, d, v) => s.triggerAttackRelease(midiToNote(m), Math.max(d, 0.35), t, v);
      break;
    }
    case "bass": {
      const s = new Tone.MonoSynth({
        oscillator: { type: "sawtooth" },
        filter: { Q: 4, type: "lowpass" },
        envelope: { attack: 0.005, decay: 0.22, sustain: 0.45, release: 0.25 },
        filterEnvelope: { attack: 0.004, decay: 0.16, sustain: 0.3, baseFrequency: 120, octaves: 3 },
      }).connect(gain);
      disposables.push(s);
      trigger = (t, m, d, v) => s.triggerAttackRelease(midiToNote(m), d, t, v * 0.85);
      break;
    }
    case "pluck": {
      const s = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "triangle" },
        envelope: { attack: 0.002, decay: 0.28, sustain: 0.04, release: 0.35 },
      }).connect(gain);
      disposables.push(s);
      trigger = (t, m, d, v) => s.triggerAttackRelease(midiToNote(m), d, t, v);
      break;
    }
    case "keys": {
      const s = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "triangle8" },
        envelope: { attack: 0.004, decay: 0.5, sustain: 0.35, release: 0.9 },
      }).connect(gain);
      disposables.push(s);
      trigger = (t, m, d, v) => s.triggerAttackRelease(midiToNote(m), d, t, v * 0.8);
      break;
    }
    case "pad": {
      const s = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "sawtooth" },
        envelope: { attack: 0.18, decay: 0.5, sustain: 0.65, release: 1.4 },
      });
      const f = new Tone.Filter(1600, "lowpass");
      s.connect(f); f.connect(gain);
      disposables.push(s, f);
      trigger = (t, m, d, v) => s.triggerAttackRelease(midiToNote(m), d, t, v * 0.5);
      break;
    }
    case "lead": {
      const s = new Tone.MonoSynth({
        oscillator: { type: "square" },
        filter: { Q: 2, type: "lowpass" },
        envelope: { attack: 0.006, decay: 0.18, sustain: 0.6, release: 0.3 },
        filterEnvelope: { attack: 0.005, decay: 0.2, sustain: 0.5, baseFrequency: 500, octaves: 2.5 },
        portamento: 0.02,
      }).connect(gain);
      disposables.push(s);
      trigger = (t, m, d, v) => s.triggerAttackRelease(midiToNote(m), d, t, v * 0.7);
      break;
    }
    case "sampler": {
      const player = new Tone.Player(
        sampleBuffer ? new Tone.ToneAudioBuffer(sampleBuffer) : ch.sampleDataUrl,
      ).connect(gain);
      disposables.push(player);
      trigger = (t, m, _d, v) => {
        if (!player.loaded) return;
        player.playbackRate = Math.pow(2, ((m || 60) - 60) / 12);
        player.volume.value = Tone.gainToDb(Math.max(0.001, v));
        try { player.start(t); } catch { /* já tocando em outro contexto */ }
      };
      break;
    }
  }

  const voice: Voice = {
    key: voiceKey(ch),
    trigger,
    meter,
    setLevel: (vol, pan, audible) => {
      gain.gain.rampTo(audible ? vol : 0, 0.03);
      panner.pan.rampTo(pan, 0.03);
    },
    setFx: (c) => {
      eq.low.rampTo(c.fx.eqOn ? c.fx.eqLow : 0, 0.05);
      eq.high.rampTo(c.fx.eqOn ? c.fx.eqHigh : 0, 0.05);
      dist.wet.rampTo(c.fx.distOn ? c.fx.dist * 0.7 : 0, 0.05);
      dist.distortion = 0.15 + c.fx.dist * 0.75;
      delay.wet.rampTo(c.fx.delayOn ? c.fx.delay * 0.55 : 0, 0.05);
      reverb.wet.rampTo(c.fx.reverbOn ? c.fx.reverb * 0.65 : 0, 0.05);
    },
    dispose: () => disposables.forEach((d) => { try { d.dispose(); } catch { /* ok */ } }),
  };
  voice.setFx(ch);
  return voice;
}

export const voiceKey = (ch: Channel) =>
  `${ch.kind}|${ch.sampleDataUrl ? ch.sampleDataUrl.length : 0}`;

/* ---------------- master / engine ao vivo ---------------- */

export class DawEngine {
  masterGain: Tone.Gain;
  masterMeter: Tone.Meter;
  private comp: Tone.Compressor;
  private limiter: Tone.Limiter;
  voices = new Map<string, Voice>();
  sampleBuffers = new Map<string, AudioBuffer>();
  private metro: Tone.MembraneSynth;
  private metroGain: Tone.Gain;

  constructor() {
    this.masterMeter = new Tone.Meter({ normalRange: true, smoothing: 0.8 });
    this.limiter = new Tone.Limiter(-1);
    this.comp = new Tone.Compressor({ threshold: -16, ratio: 3, attack: 0.01, release: 0.18 });
    this.masterGain = new Tone.Gain(0.85);
    this.masterGain.connect(this.comp);
    this.comp.connect(this.limiter);
    this.limiter.connect(this.masterMeter);
    this.masterMeter.toDestination();
    this.metroGain = new Tone.Gain(0.18).connect(this.masterGain);
    this.metro = new Tone.MembraneSynth({
      pitchDecay: 0.005, octaves: 2,
      envelope: { attack: 0.001, decay: 0.06, sustain: 0 },
    }).connect(this.metroGain);
  }

  setMaster(v: number) {
    this.masterGain.gain.rampTo(v, 0.05);
  }

  click(time: number, accent: boolean) {
    this.metro.triggerAttackRelease(accent ? "A5" : "E5", "64n", time, accent ? 0.9 : 0.55);
  }

  /** Cria/remove/atualiza vozes para casar com os canais do projeto. */
  sync(project: Project) {
    const anySolo = project.channels.some((c) => c.solo);
    const ids = new Set(project.channels.map((c) => c.id));
    for (const [id, voice] of Array.from(this.voices)) {
      if (!ids.has(id)) { voice.dispose(); this.voices.delete(id); }
    }
    for (const ch of project.channels) {
      let voice = this.voices.get(ch.id);
      if (voice && voice.key !== voiceKey(ch)) {
        voice.dispose();
        this.voices.delete(ch.id);
        voice = undefined;
      }
      if (!voice) {
        voice = buildVoice(ch, this.masterGain, this.sampleBuffers.get(ch.id));
        this.voices.set(ch.id, voice);
        // guarda o buffer decodificado do sampler p/ o export offline
        if (ch.kind === "sampler" && ch.sampleDataUrl && !this.sampleBuffers.has(ch.id)) {
          const buf = new Tone.ToneAudioBuffer(ch.sampleDataUrl, () => {
            if (buf.get()) this.sampleBuffers.set(ch.id, buf.get() as AudioBuffer);
          });
        }
      }
      voice.setLevel(ch.vol, ch.pan, !ch.mute && (!anySolo || ch.solo));
      voice.setFx(ch);
    }
  }

  dispose() {
    this.voices.forEach((v) => v.dispose());
    this.voices.clear();
    [this.metro, this.metroGain, this.masterGain, this.comp, this.limiter, this.masterMeter]
      .forEach((n) => { try { n.dispose(); } catch { /* ok */ } });
  }
}

/* ---------------- export WAV (offline) ---------------- */

function audioBufferToWav(buffer: Tone.ToneAudioBuffer): Blob {
  const numCh = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = length * blockAlign;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF"); view.setUint32(4, 36 + dataSize, true); writeStr(8, "WAVE");
  writeStr(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); writeStr(36, "data"); view.setUint32(40, dataSize, true);
  const channels: Float32Array[] = [];
  for (let c = 0; c < numCh; c++) channels.push(buffer.getChannelData(c));
  let off = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
  }
  return new Blob([ab], { type: "audio/wav" });
}

/**
 * Renderiza o projeto offline. Modo Song usa a playlist; se estiver vazia
 * (ou fora do modo Song) renderiza 4 repetições do pattern atual.
 */
export async function renderProjectWav(
  project: Project,
  sampleBuffers: Map<string, AudioBuffer>,
): Promise<Blob> {
  const stepDur = 60 / project.bpm / 4;
  const songHasContent = project.patterns.some((p) =>
    project.playlist[p.id]?.slice(0, project.bars).some(Boolean));
  const useSong = project.songMode && songHasContent;
  const totalBars = useSong ? project.bars : 4;
  const duration = totalBars * STEPS * stepDur + 1.8; // cauda de reverb

  const rendered = await Tone.Offline(async () => {
    const limiter = new Tone.Limiter(-1).toDestination();
    const comp = new Tone.Compressor({ threshold: -16, ratio: 3, attack: 0.01, release: 0.18 });
    comp.connect(limiter);
    const master = new Tone.Gain(project.master).connect(comp);

    const anySolo = project.channels.some((c) => c.solo);
    const voices = new Map<string, Voice>();
    for (const ch of project.channels) {
      const v = buildVoice(ch, master, sampleBuffers.get(ch.id));
      v.setLevel(ch.vol, ch.pan, !ch.mute && (!anySolo || ch.solo));
      v.setFx(ch);
      voices.set(ch.id, v);
    }
    // espera reverb/samplers carregarem no contexto offline
    await Tone.loaded().catch(() => undefined);

    for (let bar = 0; bar < totalBars; bar++) {
      const active = useSong
        ? project.patterns.filter((p) => project.playlist[p.id]?.[bar])
        : project.patterns.filter((p) => p.id === project.currentPatternId);
      for (const pat of active) {
        for (const ch of project.channels) {
          if (ch.mute || (anySolo && !ch.solo)) continue;
          const voice = voices.get(ch.id);
          if (!voice) continue;
          const steps = pat.steps[ch.id] ?? [];
          for (let s = 0; s < STEPS; s++) {
            const vel = steps[s] ?? 0;
            if (vel > 0) {
              const t = (bar * STEPS + s) * stepDur + (s % 2 === 1 ? project.swing * stepDur : 0);
              voice.trigger(t, ch.baseMidi, stepDur, vel * 0.95);
            }
          }
          for (const n of pat.notes[ch.id] ?? []) {
            const t = (bar * STEPS + n.step) * stepDur +
              (n.step % 2 === 1 ? project.swing * stepDur : 0);
            voice.trigger(t, n.midi, stepDur * Math.max(1, n.len), n.vel);
          }
        }
      }
    }
  }, duration, 2, 44100);

  return audioBufferToWav(rendered);
}
