/* Tipos e modelo de projeto da DAW estilo FL Studio do Solando. */

export const STEPS = 16;
export const MAX_BARS = 64;

export const COLORS = [
  "#f59f2b", "#4ea3ff", "#54d86b", "#e05a8a",
  "#b98bff", "#f2d94e", "#48d6c4", "#ff7a59",
  "#7ee08a", "#5ac8fa", "#ff9f0a", "#bf5af2",
];

export type ChannelKind =
  | "kick" | "snare" | "clap" | "hat" | "openhat" | "perc"
  | "bass808" | "bass" | "pluck" | "keys" | "pad" | "lead" | "sampler";

export interface FxState {
  eqOn: boolean;
  eqLow: number; // -12..12 dB
  eqHigh: number; // -12..12 dB
  distOn: boolean;
  dist: number; // 0..1
  delayOn: boolean;
  delay: number; // 0..1 (wet)
  reverbOn: boolean;
  reverb: number; // 0..1 (wet)
}

export const defaultFx = (): FxState => ({
  eqOn: true, eqLow: 0, eqHigh: 0,
  distOn: false, dist: 0.35,
  delayOn: false, delay: 0.25,
  reverbOn: false, reverb: 0.3,
});

export interface Channel {
  id: string;
  name: string;
  kind: ChannelKind;
  baseMidi: number;
  vol: number; // 0..1.25
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
  color: string;
  fx: FxState;
  sampleDataUrl?: string;
  sampleName?: string;
}

export interface PRNote {
  step: number;
  midi: number;
  len: number; // em steps
  vel: number; // 0..1
}

export interface Pattern {
  id: string;
  name: string;
  color: string;
  /** channelId -> 16 velocidades (0 = desligado) */
  steps: Record<string, number[]>;
  notes: Record<string, PRNote[]>;
}

export interface Project {
  version: 2;
  name: string;
  bpm: number;
  swing: number; // 0..0.6
  master: number; // 0..1
  metronome: boolean;
  songMode: boolean;
  bars: number;
  channels: Channel[];
  patterns: Pattern[];
  currentPatternId: string;
  playlist: Record<string, boolean[]>;
}

export const nid = () => Math.random().toString(36).slice(2, 10);
export const emptySteps = () => Array.from({ length: STEPS }, () => 0);
export const emptyBars = () => Array.from({ length: MAX_BARS }, () => false);

export const KIND_LABELS: Record<ChannelKind, string> = {
  kick: "Kick", snare: "Snare", clap: "Clap", hat: "HiHat", openhat: "Open Hat",
  perc: "Perc", bass808: "808", bass: "Baixo", pluck: "Pluck", keys: "Teclas",
  pad: "Pad", lead: "Lead", sampler: "Sampler",
};

export const MELODIC: ChannelKind[] = ["bass808", "bass", "pluck", "keys", "pad", "lead", "sampler"];

export function makeChannel(kind: ChannelKind, index: number, name?: string): Channel {
  const baseMidi =
    kind === "bass808" || kind === "bass" ? 36 :
    kind === "kick" ? 36 : kind === "perc" ? 55 : 60;
  return {
    id: nid(),
    name: name ?? KIND_LABELS[kind],
    kind,
    baseMidi,
    vol: kind === "pad" ? 0.55 : 0.85,
    pan: 0,
    mute: false,
    solo: false,
    color: COLORS[index % COLORS.length],
    fx: defaultFx(),
  };
}

export function makePattern(name: string, channels: Channel[], color: string): Pattern {
  const steps: Record<string, number[]> = {};
  const notes: Record<string, PRNote[]> = {};
  channels.forEach((c) => { steps[c.id] = emptySteps(); notes[c.id] = []; });
  return { id: nid(), name, color, steps, notes };
}

/** "x..x" -> velocidades; x=1, o=0.65, .=0, dígitos = vel/10 */
export function stepsFrom(str: string): number[] {
  const out = emptySteps();
  for (let i = 0; i < Math.min(STEPS, str.length); i++) {
    const ch = str[i];
    out[i] = ch === "x" || ch === "X" ? 1 : ch === "o" ? 0.65 : ch === "-" ? 0.4 :
      ch >= "1" && ch <= "9" ? Number(ch) / 10 : 0;
  }
  return out;
}

type NoteTuple = [step: number, midi: number, len?: number, vel?: number];
export const notesFrom = (arr: NoteTuple[]): PRNote[] =>
  arr.map(([step, midi, len = 2, vel = 0.9]) => ({ step, midi, len, vel }));

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const midiName = (midi: number) => `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
export const isBlackKey = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);

/* ---------------- construção de projetos ---------------- */

interface ChannelDef { kind: ChannelKind; name: string; vol?: number; pan?: number; fx?: Partial<FxState> }
interface PatternDef {
  name: string;
  steps?: Record<string, string>;
  notes?: Record<string, NoteTuple[]>;
}

function buildProject(
  name: string, bpm: number, swing: number, bars: number,
  channelDefs: ChannelDef[], patternDefs: PatternDef[],
  playlistDef: Record<string, number[]>,
): Project {
  const channels = channelDefs.map((d, i) => {
    const c = makeChannel(d.kind, i, d.name);
    if (d.vol !== undefined) c.vol = d.vol;
    if (d.pan !== undefined) c.pan = d.pan;
    if (d.fx) c.fx = { ...c.fx, ...d.fx };
    return c;
  });
  const byName = new Map(channels.map((c) => [c.name, c.id]));
  const patterns = patternDefs.map((pd, i) => {
    const p = makePattern(pd.name, channels, COLORS[i % COLORS.length]);
    for (const [chName, str] of Object.entries(pd.steps ?? {})) {
      const id = byName.get(chName);
      if (id) p.steps[id] = stepsFrom(str);
    }
    for (const [chName, arr] of Object.entries(pd.notes ?? {})) {
      const id = byName.get(chName);
      if (id) p.notes[id] = notesFrom(arr);
    }
    return p;
  });
  const playlist: Record<string, boolean[]> = {};
  patterns.forEach((p) => {
    const arr = emptyBars();
    (playlistDef[p.name] ?? []).forEach((b) => { if (b < MAX_BARS) arr[b] = true; });
    playlist[p.id] = arr;
  });
  return {
    version: 2, name, bpm, swing, master: 0.85, metronome: false,
    songMode: true, bars, channels, patterns,
    currentPatternId: patterns[0].id, playlist,
  };
}

const stdChannels = (extra: ChannelDef[] = []): ChannelDef[] => [
  { kind: "kick", name: "Kick" },
  { kind: "clap", name: "Clap" },
  { kind: "snare", name: "Snare" },
  { kind: "hat", name: "HiHat", vol: 0.6 },
  { kind: "openhat", name: "Open Hat", vol: 0.5 },
  { kind: "perc", name: "Perc", vol: 0.55, pan: 0.25 },
  { kind: "bass808", name: "808", vol: 0.95 },
  ...extra,
];

export function demoTrap(): Project {
  return buildProject("Trap — demo", 140, 0.08, 8,
    stdChannels([
      { kind: "keys", name: "Teclas", vol: 0.6, fx: { reverbOn: true, reverb: 0.35 } },
      { kind: "pluck", name: "Pluck", vol: 0.65, fx: { delayOn: true, delay: 0.3 } },
      { kind: "pad", name: "Pad", vol: 0.4, fx: { reverbOn: true, reverb: 0.5 } },
    ]),
    [
      { name: "Intro", steps: { HiHat: "x-x-x-x-x-x-x-x-" },
        notes: { Teclas: [[0, 57, 8], [0, 60, 8], [0, 64, 8], [8, 55, 8], [8, 59, 8], [8, 62, 8]],
                 Pad: [[0, 45, 16, 0.6]] } },
      { name: "Beat", steps: {
          Kick: "x.....x...x.....", Clap: "....x.......x...",
          HiHat: "x-xo-x-x-x-xo-x-", "Open Hat": "..............x.", Perc: "..x...x...x...x." },
        notes: { "808": [[0, 33, 6], [6, 33, 3], [10, 36, 4], [14, 31, 2]],
                 Teclas: [[0, 57, 8], [0, 60, 8], [0, 64, 8], [8, 53, 8], [8, 57, 8], [8, 60, 8]],
                 Pluck: [[0, 69, 2], [3, 67, 2], [6, 64, 2], [8, 62, 2], [11, 64, 2], [14, 67, 2]] } },
      { name: "Beat 2", steps: {
          Kick: "x.....x.....x.x.", Clap: "....x.......x...",
          HiHat: "xxxx-xxx-xxxx-xx", Snare: "..............x." },
        notes: { "808": [[0, 33, 6], [6, 33, 3], [12, 38, 3], [14, 36, 2]],
                 Teclas: [[0, 55, 8], [0, 59, 8], [0, 62, 8], [8, 57, 8], [8, 60, 8], [8, 64, 8]],
                 Pluck: [[0, 71, 2], [3, 69, 2], [6, 67, 2], [10, 69, 2], [13, 72, 3]] } },
    ],
    { Intro: [0, 1], Beat: [2, 3, 6], "Beat 2": [4, 5, 7] });
}

export function demoFunk(): Project {
  return buildProject("Funk — demo", 130, 0.04, 8,
    stdChannels([
      { kind: "keys", name: "Teclas", vol: 0.55, fx: { reverbOn: true, reverb: 0.25 } },
      { kind: "lead", name: "Lead", vol: 0.5, fx: { delayOn: true, delay: 0.22 } },
    ]),
    [
      { name: "Tamborzão", steps: {
          Kick: "x..x..x...x.x...", Clap: "....x.......x...",
          HiHat: "x-x-x-x-x-x-x-x-", Perc: "x.x.x.x.x.x.x.x." },
        notes: { "808": [[0, 38, 4], [7, 38, 2], [10, 38, 3], [14, 41, 2]],
                 Teclas: [[0, 62, 4], [0, 65, 4], [0, 69, 4], [8, 62, 4], [8, 65, 4], [8, 69, 4]] } },
      { name: "Melodia", steps: {
          Kick: "x..x..x...x.x...", Clap: "....x.......x...",
          HiHat: "xxxxxxxxxxxxxxxx", "Open Hat": "......x.......x." },
        notes: { "808": [[0, 38, 4], [7, 38, 2], [10, 36, 3], [14, 34, 2]],
                 Lead: [[0, 74, 2], [2, 72, 2], [4, 69, 3], [8, 74, 2], [10, 77, 2], [12, 74, 4]],
                 Teclas: [[0, 58, 8], [0, 62, 8], [0, 65, 8], [8, 60, 8], [8, 64, 8], [8, 67, 8]] } },
    ],
    { "Tamborzão": [0, 1, 4, 5], Melodia: [2, 3, 6, 7] });
}

export function demoHouse(): Project {
  return buildProject("House — demo", 124, 0, 8,
    stdChannels([
      { kind: "keys", name: "Teclas", vol: 0.6, fx: { reverbOn: true, reverb: 0.3 } },
      { kind: "pad", name: "Pad", vol: 0.42, fx: { reverbOn: true, reverb: 0.55 } },
      { kind: "pluck", name: "Pluck", vol: 0.6, fx: { delayOn: true, delay: 0.28 } },
    ]),
    [
      { name: "Groove", steps: {
          Kick: "x...x...x...x...", Clap: "....x.......x...",
          HiHat: "..x...x...x...x.", "Open Hat": "..x...x...x...x." },
        notes: { "808": [[2, 41, 2], [6, 41, 2], [10, 41, 2], [14, 44, 2]],
                 Teclas: [[0, 65, 4], [0, 69, 4], [0, 72, 4], [8, 63, 4], [8, 67, 4], [8, 70, 4]] } },
      { name: "Drop", steps: {
          Kick: "x...x...x...x...", Clap: "....x...x...x...",
          HiHat: "x-x-x-x-x-x-x-x-", Perc: "..x...x...x...x." },
        notes: { "808": [[2, 41, 2], [6, 41, 2], [10, 39, 2], [14, 41, 2]],
                 Pad: [[0, 53, 16, 0.55], [0, 57, 16, 0.55], [0, 60, 16, 0.55]],
                 Pluck: [[0, 77, 2], [3, 76, 2], [6, 74, 2], [8, 72, 2], [11, 74, 2], [14, 76, 2]] } },
    ],
    { Groove: [0, 1, 2, 3], Drop: [4, 5, 6, 7] });
}

export const DEMOS: Array<{ label: string; make: () => Project }> = [
  { label: "Trap", make: demoTrap },
  { label: "Funk", make: demoFunk },
  { label: "House", make: demoHouse },
];

export function newProject(): Project {
  const channels = stdChannels([
    { kind: "keys", name: "Teclas", vol: 0.6 },
    { kind: "pluck", name: "Pluck", vol: 0.65 },
    { kind: "pad", name: "Pad", vol: 0.45 },
  ]).map((d, i) => {
    const c = makeChannel(d.kind, i, d.name);
    if (d.vol !== undefined) c.vol = d.vol;
    if (d.pan !== undefined) c.pan = d.pan;
    return c;
  });
  const p = makePattern("Pattern 1", channels, COLORS[0]);
  const byName = new Map(channels.map((c) => [c.name, c.id]));
  p.steps[byName.get("Kick")!] = stepsFrom("x...x...x...x...");
  p.steps[byName.get("Clap")!] = stepsFrom("....x.......x...");
  p.steps[byName.get("HiHat")!] = stepsFrom("x-x-x-x-x-x-x-x-");
  const playlist: Record<string, boolean[]> = { [p.id]: emptyBars() };
  for (let i = 0; i < 4; i++) playlist[p.id][i] = true;
  return {
    version: 2, name: "Meu projeto", bpm: 128, swing: 0, master: 0.85,
    metronome: false, songMode: false, bars: 8, channels,
    patterns: [p], currentPatternId: p.id, playlist,
  };
}

/** Valida/normaliza um projeto vindo de localStorage ou arquivo JSON. */
export function sanitizeProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<Project>;
  if (!Array.isArray(p.channels) || !Array.isArray(p.patterns) || p.patterns.length === 0) return null;
  const channels: Channel[] = p.channels.map((c, i) => ({
    ...makeChannel((c.kind as ChannelKind) ?? "keys", i, c.name ?? `Canal ${i + 1}`),
    ...c,
    fx: { ...defaultFx(), ...(c.fx ?? {}) },
  }));
  const patterns: Pattern[] = p.patterns.map((pat, i) => {
    const steps: Record<string, number[]> = {};
    const notes: Record<string, PRNote[]> = {};
    channels.forEach((c) => {
      const s = pat.steps?.[c.id];
      steps[c.id] = Array.from({ length: STEPS }, (_, k) =>
        typeof s?.[k] === "number" ? Math.min(1, Math.max(0, s[k])) : s?.[k] ? 1 : 0);
      notes[c.id] = Array.isArray(pat.notes?.[c.id]) ? pat.notes[c.id] : [];
    });
    return { id: pat.id ?? nid(), name: pat.name ?? `Pattern ${i + 1}`,
      color: pat.color ?? COLORS[i % COLORS.length], steps, notes };
  });
  const playlist: Record<string, boolean[]> = {};
  patterns.forEach((pat) => {
    const src = p.playlist?.[pat.id];
    playlist[pat.id] = Array.from({ length: MAX_BARS }, (_, k) => !!src?.[k]);
  });
  return {
    version: 2,
    name: typeof p.name === "string" ? p.name : "Projeto",
    bpm: Math.min(250, Math.max(40, Number(p.bpm) || 128)),
    swing: Math.min(0.6, Math.max(0, Number(p.swing) || 0)),
    master: Math.min(1, Math.max(0, Number(p.master ?? 0.85))),
    metronome: !!p.metronome,
    songMode: !!p.songMode,
    bars: Math.min(MAX_BARS, Math.max(1, Number(p.bars) || 8)),
    channels, patterns, playlist,
    currentPatternId: patterns.some((x) => x.id === p.currentPatternId)
      ? (p.currentPatternId as string) : patterns[0].id,
  };
}
