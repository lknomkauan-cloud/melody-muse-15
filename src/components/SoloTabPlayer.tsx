import { useEffect, useMemo, useRef, useState } from "react";
import * as Tone from "tone";
import { Pause, Play, Repeat, RotateCcw, Search, Music2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Solos nota a nota — player inspirado nos vídeos verticais de tablatura
 * animada: a tab rola com uma linha de leitura, as notas atuais acendem
 * e o braço do instrumento (ou o teclado) mostra onde pôr os dedos,
 * tudo sincronizado com o som.
 *
 * Para adicionar uma aula nova, basta acrescentar um item em LESSONS:
 * cada evento tem `at` (posição em colcheias) e as notas tocadas ali.
 * Cordas: 0 = mais grave (Mi) ... última = mais aguda.
 */

type TabNote = { string: number; fret: number };
type KeyNote = { midi: number };

type LessonEvent = {
  at: number; // posição em colcheias (2 por tempo)
  notes: TabNote[] | KeyNote[];
  technique?: string;
};

type Lesson = {
  id: string;
  instrument: "Guitarra" | "Baixo" | "Teclado";
  artist: string;
  title: string;
  subtitle: string;
  difficulty: "Fácil" | "Médio" | "Difícil";
  tuningLabel: string;
  bpm: number;
  totalSteps: number;
  /** MIDI das cordas soltas, da mais grave para a mais aguda (vazio no teclado). */
  tuning: number[];
  stringLabels: string[]; // da mais aguda para a mais grave, como na tab
  events: LessonEvent[];
};

const GUITAR_TUNING = [40, 45, 50, 55, 59, 64]; // E A D G B e
const BASS_TUNING = [28, 33, 38, 43]; // E A D G

const LESSONS: Lesson[] = [
  {
    id: "crazy-train-riff",
    instrument: "Guitarra",
    artist: "Ozzy Osbourne",
    title: "Crazy Train",
    subtitle: "Riff principal · nota a nota",
    difficulty: "Médio",
    tuningLabel: "E A D G B E",
    bpm: 138,
    totalSteps: 32,
    tuning: GUITAR_TUNING,
    stringLabels: ["e", "B", "G", "D", "A", "E"],
    events: [
      // compasso 1
      { at: 0, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 1, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 2, notes: [{ string: 1, fret: 0 }, { string: 2, fret: 2 }, { string: 3, fret: 2 }] },
      { at: 4, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 5, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 6, notes: [{ string: 0, fret: 3 }] },
      { at: 7, notes: [{ string: 0, fret: 4 }] },
      // compasso 2
      { at: 8, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 9, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 10, notes: [{ string: 1, fret: 0 }, { string: 2, fret: 2 }, { string: 3, fret: 2 }] },
      { at: 12, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 13, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 14, notes: [{ string: 0, fret: 2 }] },
      { at: 15, notes: [{ string: 0, fret: 2 }] },
      // compasso 3 (repete a ideia)
      { at: 16, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 17, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 18, notes: [{ string: 1, fret: 0 }, { string: 2, fret: 2 }, { string: 3, fret: 2 }] },
      { at: 20, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 21, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 22, notes: [{ string: 0, fret: 3 }] },
      { at: 23, notes: [{ string: 0, fret: 4 }] },
      // compasso 4 (fecha)
      { at: 24, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 25, notes: [{ string: 1, fret: 0 }], technique: "PALM MUTE" },
      { at: 26, notes: [{ string: 1, fret: 0 }, { string: 2, fret: 2 }, { string: 3, fret: 2 }] },
      { at: 28, notes: [{ string: 0, fret: 2 }] },
      { at: 30, notes: [{ string: 1, fret: 0 }, { string: 2, fret: 2 }, { string: 3, fret: 2 }] },
    ],
  },
  {
    id: "lick-pentatonico-am",
    instrument: "Guitarra",
    artist: "Exercício Solando",
    title: "Lick Pentatônico",
    subtitle: "Lá menor · posição 5 · nota a nota",
    difficulty: "Médio",
    tuningLabel: "E A D G B E",
    bpm: 90,
    totalSteps: 32,
    tuning: GUITAR_TUNING,
    stringLabels: ["e", "B", "G", "D", "A", "E"],
    events: [
      { at: 0, notes: [{ string: 5, fret: 5 }] },
      { at: 2, notes: [{ string: 5, fret: 8 }], technique: "BEND" },
      { at: 4, notes: [{ string: 5, fret: 5 }] },
      { at: 6, notes: [{ string: 4, fret: 8 }] },
      { at: 8, notes: [{ string: 4, fret: 5 }] },
      { at: 10, notes: [{ string: 3, fret: 7 }] },
      { at: 12, notes: [{ string: 3, fret: 5 }] },
      { at: 14, notes: [{ string: 2, fret: 7 }] },
      { at: 16, notes: [{ string: 2, fret: 5 }] },
      { at: 18, notes: [{ string: 1, fret: 7 }] },
      { at: 20, notes: [{ string: 1, fret: 5 }] },
      { at: 22, notes: [{ string: 0, fret: 8 }] },
      { at: 24, notes: [{ string: 0, fret: 5 }], technique: "VIBRATO" },
      { at: 28, notes: [{ string: 1, fret: 7 }] },
      { at: 30, notes: [{ string: 2, fret: 7 }] },
    ],
  },
  {
    id: "groove-baixo-mi",
    instrument: "Baixo",
    artist: "Exercício Solando",
    title: "Groove em Mi",
    subtitle: "Baixo 4 cordas · nota a nota",
    difficulty: "Fácil",
    tuningLabel: "E A D G",
    bpm: 100,
    totalSteps: 32,
    tuning: BASS_TUNING,
    stringLabels: ["G", "D", "A", "E"],
    events: [
      { at: 0, notes: [{ string: 0, fret: 0 }] },
      { at: 2, notes: [{ string: 0, fret: 0 }] },
      { at: 3, notes: [{ string: 0, fret: 0 }] },
      { at: 4, notes: [{ string: 0, fret: 3 }] },
      { at: 6, notes: [{ string: 0, fret: 5 }] },
      { at: 8, notes: [{ string: 1, fret: 0 }] },
      { at: 10, notes: [{ string: 1, fret: 0 }] },
      { at: 11, notes: [{ string: 1, fret: 2 }] },
      { at: 12, notes: [{ string: 1, fret: 3 }] },
      { at: 14, notes: [{ string: 0, fret: 5 }] },
      { at: 16, notes: [{ string: 0, fret: 0 }] },
      { at: 18, notes: [{ string: 0, fret: 0 }] },
      { at: 19, notes: [{ string: 0, fret: 0 }] },
      { at: 20, notes: [{ string: 0, fret: 3 }] },
      { at: 22, notes: [{ string: 0, fret: 5 }] },
      { at: 24, notes: [{ string: 2, fret: 2 }] },
      { at: 26, notes: [{ string: 2, fret: 0 }] },
      { at: 28, notes: [{ string: 1, fret: 2 }] },
      { at: 30, notes: [{ string: 0, fret: 0 }] },
    ],
  },
  {
    id: "arpejo-teclado-am",
    instrument: "Teclado",
    artist: "Exercício Solando",
    title: "Arpejo em Lá menor",
    subtitle: "Teclado · nota a nota",
    difficulty: "Fácil",
    tuningLabel: "C4 – B5",
    bpm: 90,
    totalSteps: 32,
    tuning: [],
    stringLabels: [],
    events: [
      { at: 0, notes: [{ midi: 57 }] }, // A3
      { at: 2, notes: [{ midi: 60 }] }, // C4
      { at: 4, notes: [{ midi: 64 }] }, // E4
      { at: 6, notes: [{ midi: 69 }] }, // A4
      { at: 8, notes: [{ midi: 72 }] }, // C5
      { at: 10, notes: [{ midi: 76 }] }, // E5
      { at: 12, notes: [{ midi: 81 }] }, // A5
      { at: 14, notes: [{ midi: 76 }] },
      { at: 16, notes: [{ midi: 72 }] },
      { at: 18, notes: [{ midi: 69 }] },
      { at: 20, notes: [{ midi: 64 }] },
      { at: 22, notes: [{ midi: 60 }] },
      { at: 24, notes: [{ midi: 57 }, { midi: 60 }, { midi: 64 }], technique: "ACORDE" },
      { at: 28, notes: [{ midi: 57 }, { midi: 64 }, { midi: 69 }], technique: "ACORDE" },
    ],
  },
  {
    id: "smoke-on-the-water",
    instrument: "Guitarra",
    artist: "Deep Purple",
    title: "Smoke on the Water",
    subtitle: "Riff principal · nota a nota",
    difficulty: "Fácil",
    tuningLabel: "E A D G B E",
    bpm: 112,
    totalSteps: 32,
    tuning: GUITAR_TUNING,
    stringLabels: ["e", "B", "G", "D", "A", "E"],
    events: [
      { at: 0, notes: [{ string: 1, fret: 5 }, { string: 2, fret: 5 }] },
      { at: 3, notes: [{ string: 1, fret: 8 }, { string: 2, fret: 8 }] },
      { at: 6, notes: [{ string: 1, fret: 10 }, { string: 2, fret: 10 }] },
      { at: 10, notes: [{ string: 1, fret: 5 }, { string: 2, fret: 5 }] },
      { at: 13, notes: [{ string: 1, fret: 8 }, { string: 2, fret: 8 }] },
      { at: 16, notes: [{ string: 1, fret: 11 }, { string: 2, fret: 11 }] },
      { at: 18, notes: [{ string: 1, fret: 10 }, { string: 2, fret: 10 }] },
      { at: 22, notes: [{ string: 1, fret: 5 }, { string: 2, fret: 5 }] },
      { at: 25, notes: [{ string: 1, fret: 8 }, { string: 2, fret: 8 }] },
      { at: 28, notes: [{ string: 1, fret: 10 }, { string: 2, fret: 10 }] },
      { at: 30, notes: [{ string: 1, fret: 8 }, { string: 2, fret: 8 }] },
    ],
  },
  {
    id: "seven-nation-army",
    instrument: "Guitarra",
    artist: "The White Stripes",
    title: "Seven Nation Army",
    subtitle: "Riff principal · nota a nota",
    difficulty: "Fácil",
    tuningLabel: "E A D G B E",
    bpm: 124,
    totalSteps: 32,
    tuning: GUITAR_TUNING,
    stringLabels: ["e", "B", "G", "D", "A", "E"],
    events: [
      { at: 0, notes: [{ string: 1, fret: 7 }] },
      { at: 4, notes: [{ string: 1, fret: 7 }] },
      { at: 6, notes: [{ string: 1, fret: 10 }] },
      { at: 8, notes: [{ string: 1, fret: 7 }] },
      { at: 10, notes: [{ string: 1, fret: 5 }] },
      { at: 12, notes: [{ string: 1, fret: 3 }] },
      { at: 14, notes: [{ string: 1, fret: 2 }] },
      { at: 16, notes: [{ string: 1, fret: 7 }] },
      { at: 20, notes: [{ string: 1, fret: 7 }] },
      { at: 22, notes: [{ string: 1, fret: 10 }] },
      { at: 24, notes: [{ string: 1, fret: 7 }] },
      { at: 26, notes: [{ string: 1, fret: 5 }] },
      { at: 28, notes: [{ string: 1, fret: 3 }] },
      { at: 29, notes: [{ string: 1, fret: 2 }] },
      { at: 30, notes: [{ string: 1, fret: 3 }] },
      { at: 31, notes: [{ string: 1, fret: 2 }] },
    ],
  },
  {
    id: "come-as-you-are",
    instrument: "Guitarra",
    artist: "Nirvana",
    title: "Come As You Are",
    subtitle: "Riff de abertura · nota a nota",
    difficulty: "Fácil",
    tuningLabel: "E A D G B E",
    bpm: 120,
    totalSteps: 32,
    tuning: GUITAR_TUNING,
    stringLabels: ["e", "B", "G", "D", "A", "E"],
    events: [
      { at: 0, notes: [{ string: 0, fret: 0 }] },
      { at: 2, notes: [{ string: 0, fret: 0 }] },
      { at: 4, notes: [{ string: 0, fret: 1 }] },
      { at: 6, notes: [{ string: 0, fret: 2 }] },
      { at: 8, notes: [{ string: 0, fret: 2 }] },
      { at: 10, notes: [{ string: 0, fret: 2 }] },
      { at: 12, notes: [{ string: 0, fret: 1 }] },
      { at: 14, notes: [{ string: 0, fret: 0 }] },
      { at: 16, notes: [{ string: 0, fret: 0 }] },
      { at: 18, notes: [{ string: 0, fret: 1 }] },
      { at: 20, notes: [{ string: 0, fret: 2 }] },
      { at: 22, notes: [{ string: 0, fret: 2 }] },
      { at: 24, notes: [{ string: 1, fret: 2 }] },
      { at: 26, notes: [{ string: 1, fret: 0 }] },
      { at: 28, notes: [{ string: 0, fret: 2 }] },
      { at: 30, notes: [{ string: 0, fret: 1 }] },
    ],
  },
  {
    id: "fur-elise-teclado",
    instrument: "Teclado",
    artist: "Beethoven",
    title: "Für Elise",
    subtitle: "Abertura · nota a nota",
    difficulty: "Médio",
    tuningLabel: "C4 – B5",
    bpm: 100,
    totalSteps: 32,
    tuning: [],
    stringLabels: [],
    events: [
      { at: 0, notes: [{ midi: 76 }] },
      { at: 2, notes: [{ midi: 75 }] },
      { at: 4, notes: [{ midi: 76 }] },
      { at: 6, notes: [{ midi: 75 }] },
      { at: 8, notes: [{ midi: 76 }] },
      { at: 10, notes: [{ midi: 71 }] },
      { at: 12, notes: [{ midi: 74 }] },
      { at: 14, notes: [{ midi: 72 }] },
      { at: 16, notes: [{ midi: 60 }] },
      { at: 18, notes: [{ midi: 64 }] },
      { at: 20, notes: [{ midi: 69 }] },
      { at: 22, notes: [{ midi: 71 }] },
      { at: 24, notes: [{ midi: 64 }] },
      { at: 26, notes: [{ midi: 68 }] },
      { at: 28, notes: [{ midi: 71 }] },
      { at: 30, notes: [{ midi: 72 }] },
    ],
  },
];

const STEP_W = 54; // px por colcheia na tab
const PLAYHEAD_X = 140; // onde a linha de leitura fica parada
const SPEEDS = [0.5, 0.75, 1, 1.25];

function isTabNote(n: TabNote | KeyNote): n is TabNote {
  return "fret" in n;
}

export function SoloTabPlayer() {
  const [lessonId, setLessonId] = useState(LESSONS[0].id);
  const lesson = useMemo(() => LESSONS.find((l) => l.id === lessonId) ?? LESSONS[0], [lessonId]);
  const [query, setQuery] = useState("");
  const [instrumentFilter, setInstrumentFilter] = useState<string>("Todos");
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState(0); // posição atual em colcheias (fracionária)
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(true);

  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const lastPlayedRef = useRef(-1);
  const synthRef = useRef<Tone.PolySynth | null>(null);
  const stateRef = useRef({ playing, speed, loop, lesson });
  stateRef.current = { playing, speed, loop, lesson };

  const currentEvent = useMemo(() => {
    let current: LessonEvent | null = null;
    for (const ev of lesson.events) {
      if (ev.at <= step) current = ev;
      else break;
    }
    // a nota "acende" por 1 colcheia e meia depois de tocada
    return current && step - current.at < 1.5 ? current : null;
  }, [lesson, step]);

  async function ensureSynth() {
    await Tone.start();
    if (!synthRef.current) {
      const filter = new Tone.Filter(3200, "lowpass").toDestination();
      const distortion = new Tone.Distortion(0.35).connect(filter);
      synthRef.current = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "sawtooth" },
        envelope: { attack: 0.004, decay: 0.18, sustain: 0.35, release: 0.4 },
      }).connect(distortion);
      synthRef.current.volume.value = -14;
    }
    return synthRef.current;
  }

  function playEvent(ev: LessonEvent) {
    const synth = synthRef.current;
    if (!synth) return;
    const { lesson: currentLesson, speed: currentSpeed } = stateRef.current;
    const dur = 60 / currentLesson.bpm / 2 / currentSpeed;
    for (const note of ev.notes) {
      const midi = isTabNote(note)
        ? currentLesson.tuning[note.string] + note.fret
        : note.midi;
      const freq = Tone.Frequency(midi, "midi").toFrequency();
      synth.triggerAttackRelease(freq, Math.max(dur * 1.6, 0.22));
    }
  }

  useEffect(() => {
    if (!playing) {
      lastTimeRef.current = null;
      return;
    }
    let cancelled = false;
    const tick = (now: number) => {
      if (cancelled) return;
      const { speed: sp, loop: lp, lesson: ls } = stateRef.current;
      if (lastTimeRef.current != null) {
        const dt = (now - lastTimeRef.current) / 1000;
        const stepsPerSecond = (ls.bpm / 60) * 2 * sp;
        setStep((prev) => {
          let next = prev + dt * stepsPerSecond;
          // dispara os eventos cruzados neste frame
          for (const ev of ls.events) {
            if (ev.at > prev && ev.at <= next && lastPlayedRef.current !== ev.at) {
              lastPlayedRef.current = ev.at;
              playEvent(ev);
            }
          }
          if (next >= ls.totalSteps) {
            if (lp) {
              lastPlayedRef.current = -1;
              next = next % ls.totalSteps;
            } else {
              next = ls.totalSteps;
              setPlaying(false);
            }
          }
          return next;
        });
      }
      lastTimeRef.current = now;
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  async function togglePlay() {
    if (!playing) {
      await ensureSynth();
      if (step >= lesson.totalSteps) {
        setStep(0);
        lastPlayedRef.current = -1;
      }
      // toca o evento inicial se estamos no começo
      if (step === 0) {
        const first = lesson.events.find((e) => e.at === 0);
        if (first) {
          lastPlayedRef.current = 0;
          playEvent(first);
        }
      }
    }
    setPlaying((p) => !p);
  }

  function restart() {
    setStep(0);
    lastPlayedRef.current = -1;
  }

  function selectLesson(id: string) {
    setLessonId(id);
    setPlaying(false);
    setStep(0);
    lastPlayedRef.current = -1;
  }

  const isKeyboard = lesson.instrument === "Teclado";
  const stringCount = lesson.stringLabels.length;
  const tabHeight = Math.max(stringCount, 1) * 34 + 16;
  const instruments = ["Todos", "Guitarra", "Baixo", "Teclado"];
  const filtered = LESSONS.filter((l) => {
    const matchesInstrument = instrumentFilter === "Todos" || l.instrument === instrumentFilter;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      l.title.toLowerCase().includes(q) ||
      l.artist.toLowerCase().includes(q) ||
      l.instrument.toLowerCase().includes(q);
    return matchesInstrument && matchesQuery;
  });

  return (
    <div>
      {/* Escolher a música */}
      <div className="mb-5 rounded-3xl bg-card p-4 ring-1 ring-border sm:p-5">
        <label className="flex items-center gap-2 rounded-full bg-muted/60 px-4 py-2.5 ring-1 ring-border focus-within:ring-primary">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar música ou artista… ex.: Crazy Train, Nirvana, Beethoven"
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          {instruments.map((inst) => (
            <button
              key={inst}
              onClick={() => setInstrumentFilter(inst)}
              className={cn(
                "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                instrumentFilter === inst
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {inst}
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {filtered.map((l) => (
            <button
              key={l.id}
              onClick={() => selectLesson(l.id)}
              className={cn(
                "flex items-center gap-3 rounded-2xl px-4 py-3 text-left ring-1 transition-colors",
                l.id === lessonId
                  ? "bg-emerald-300/15 ring-emerald-400/60"
                  : "bg-muted/40 ring-border hover:bg-muted",
              )}
            >
              <span
                className={cn(
                  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                  l.id === lessonId ? "bg-emerald-300 text-neutral-950" : "bg-primary/15 text-primary",
                )}
              >
                <Music2 className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-foreground">{l.title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {l.artist} · {l.instrument}
                </span>
              </span>
              <span className="shrink-0 text-right text-[11px] font-semibold text-muted-foreground">
                {l.difficulty}
                <span className="block font-normal">{l.bpm} BPM</span>
              </span>
            </button>
          ))}
          {filtered.length === 0 && (
            <p className="px-1 py-3 text-sm text-muted-foreground sm:col-span-2">
              Nenhuma música encontrada com esse nome ainda. Peça essa música que a gente monta a aula nota a nota.
            </p>
          )}
        </div>
      </div>

      {/* Player vertical, igual ao vídeo */}
      <div className="mx-auto w-full max-w-[430px] overflow-hidden rounded-[2rem] bg-neutral-950 text-neutral-100 shadow-2xl ring-1 ring-white/10">
        <div className="flex aspect-[9/15] flex-col">
          {/* Cabeçalho no estilo do vídeo */}
          <div className="px-5 pt-5">
            <div className="h-0.5 w-full overflow-hidden rounded bg-white/15">
              <div
                className="h-full bg-emerald-300 transition-[width] duration-100"
                style={{ width: `${(step / lesson.totalSteps) * 100}%` }}
              />
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold">{lesson.artist}</p>
              <p className="text-xs text-neutral-400">@solando</p>
            </div>
            <h2 className="font-serif text-5xl font-medium leading-[1.05]">{lesson.title}</h2>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <p className="text-[13px] text-neutral-400">{lesson.subtitle}</p>
              <p className="shrink-0 text-[11px] tracking-widest text-neutral-400">
                {isKeyboard ? "Faixa" : "Tuning"}{" "}
                <span className="font-bold tracking-[0.2em] text-neutral-100">{lesson.tuningLabel}</span>
              </p>
            </div>
          </div>

          {/* Tablatura rolando (instrumentos de corda) */}
          {!isKeyboard ? (
            <div className="relative mt-5 shrink-0 overflow-hidden" style={{ height: tabHeight }}>
              {lesson.stringLabels.map((label, i) => (
                <div key={label + i} className="absolute left-0 right-0 flex items-center" style={{ top: 8 + i * 34 }}>
                  <span className="w-8 shrink-0 pl-3 text-xs font-semibold text-neutral-400">{label}</span>
                  <div className="h-px flex-1 bg-white/20" />
                </div>
              ))}
              <div
                className="absolute inset-y-0 left-0 will-change-transform"
                style={{ transform: `translateX(${PLAYHEAD_X - step * STEP_W}px)` }}
              >
                {lesson.events.map((ev) =>
                  (ev.notes as TabNote[]).map((note, ni) => {
                    const row = stringCount - 1 - note.string;
                    const isCurrent = currentEvent === ev;
                    const isPast = ev.at < step - 1.5;
                    return (
                      <span
                        key={`${ev.at}-${ni}`}
                        className={cn(
                          "absolute -translate-x-1/2 rounded bg-neutral-950 px-1 text-xl font-bold leading-none",
                          isCurrent
                            ? "text-emerald-300 drop-shadow-[0_0_10px_rgba(110,231,183,0.9)]"
                            : isPast
                              ? "text-neutral-600"
                              : "text-neutral-100",
                        )}
                        style={{ left: ev.at * STEP_W, top: 8 + row * 34 - 10 }}
                      >
                        {note.fret}
                      </span>
                    );
                  }),
                )}
              </div>
              <div
                className="absolute inset-y-0 w-0.5 bg-emerald-300/90 shadow-[0_0_12px_rgba(110,231,183,0.8)]"
                style={{ left: PLAYHEAD_X }}
              />
              {currentEvent?.technique && (
                <span className="absolute bottom-1 right-4 text-[11px] font-bold tracking-[0.25em] text-emerald-200">
                  {currentEvent.technique}
                </span>
              )}
            </div>
          ) : (
            <div className="mt-5 shrink-0 px-5">
              <p className="text-center text-[11px] font-bold tracking-[0.3em] text-neutral-400">
                {currentEvent?.technique ?? "NOTA A NOTA"}
              </p>
            </div>
          )}

          {/* Braço diagonal igual ao vídeo / teclado */}
          <div className="relative min-h-0 flex-1 overflow-hidden">
            {isKeyboard ? (
              <div className="absolute inset-x-4 top-8">
                <KeyboardView activeMidis={((currentEvent?.notes ?? []) as KeyNote[]).map((n) => n.midi)} />
              </div>
            ) : (
              <div
                className="absolute left-1/2 top-[46%] w-[175%]"
                style={{ transform: "translate(-50%, -50%) rotate(31deg)" }}
              >
                <FretboardView lesson={lesson} activeNotes={(currentEvent?.notes ?? []) as TabNote[]} />
              </div>
            )}
          </div>

          {/* Controles */}
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-4 py-3">
            <button
              onClick={togglePlay}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-emerald-300 text-neutral-950 transition-transform hover:scale-105"
              aria-label={playing ? "Pausar" : "Tocar"}
            >
              {playing ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
            </button>
            <button
              onClick={restart}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-neutral-200 hover:bg-white/20"
              aria-label="Voltar ao início"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              onClick={() => setLoop((v) => !v)}
              className={cn(
                "inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold",
                loop
                  ? "bg-emerald-300/20 text-emerald-200 ring-1 ring-emerald-300/50"
                  : "bg-white/10 text-neutral-300 hover:bg-white/20",
              )}
              aria-pressed={loop}
            >
              <Repeat className="h-4 w-4" /> Repetir
            </button>
            <div className="ml-auto flex items-center gap-1">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  onClick={() => setSpeed(s)}
                  className={cn(
                    "rounded-full px-2 py-1.5 text-[11px] font-bold",
                    speed === s ? "bg-emerald-300 text-neutral-950" : "bg-white/10 text-neutral-300 hover:bg-white/20",
                  )}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FretboardView({ lesson, activeNotes }: { lesson: Lesson; activeNotes: TabNote[] }) {
  const frets = 13; // 0..12
  const stringCount = lesson.tuning.length;
  const height = stringCount * 38 + 34;

  return (
    <div
      className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-neutral-900 via-neutral-950 to-black ring-1 ring-white/10"
      style={{ height }}
    >
      {/* casas */}
      {Array.from({ length: frets }, (_, fret) => (
        <div
          key={fret}
          className="absolute inset-y-0 border-l border-white/25"
          style={{ left: `${(fret / frets) * 100}%`, width: `${100 / frets}%` }}
        >
          {[3, 5, 7, 9, 12].includes(fret) && (
            <>
              <span className="absolute left-1/2 top-1/2 h-4 w-7 -translate-x-1/2 -translate-y-1/2 rotate-[-8deg] rounded-sm bg-white/25" />
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[10px] font-semibold text-neutral-500">
                {fret}
              </span>
            </>
          )}
          {fret === 0 && (
            <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[10px] font-semibold text-neutral-500">
              solta
            </span>
          )}
        </div>
      ))}
      {/* cordas + pontos acesos (aguda em cima, como na tab) */}
      {lesson.tuning.map((_, stringIdx) => {
        const row = stringCount - 1 - stringIdx;
        const y = 18 + row * 38;
        const activeFrets = activeNotes.filter((n) => n.string === stringIdx);
        return (
          <div key={stringIdx}>
            <div
              className={cn(
                "absolute left-0 right-0 h-px",
                activeFrets.length ? "bg-emerald-200 shadow-[0_0_8px_rgba(110,231,183,0.9)]" : "bg-white/35",
              )}
              style={{ top: y }}
            />
            {activeFrets.map((n) => (
              <span
                key={n.fret}
                className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-200 shadow-[0_0_18px_6px_rgba(110,231,183,0.75)]"
                style={{
                  left: n.fret === 0 ? `${0.5 / frets * 100}%` : `${((n.fret - 0.5) / frets) * 100}%`,
                  top: y,
                }}
              />
            ))}
          </div>
        );
      })}
      <span className="sr-only">
        Braço com {activeNotes.length} nota(s) acesa(s):{" "}
        {activeNotes.map((n) => `corda ${n.string + 1}, casa ${n.fret}`).join("; ")}
      </span>
    </div>
  );
}

function KeyboardView({ activeMidis }: { activeMidis: number[] }) {
  const start = 53; // F3
  const end = 84; // C6
  const whites: number[] = [];
  for (let m = start; m <= end; m++) {
    if (![1, 3, 6, 8, 10].includes(m % 12)) whites.push(m);
  }
  const whiteW = 100 / whites.length;
  const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(m % 12);

  return (
    <div className="relative h-40 overflow-hidden rounded-2xl bg-neutral-900 ring-1 ring-white/10">
      {whites.map((midi, i) => (
        <div
          key={midi}
          className={cn(
            "absolute inset-y-0 border-r border-neutral-300",
            activeMidis.includes(midi) ? "bg-emerald-300 shadow-[inset_0_0_24px_rgba(16,185,129,0.65)]" : "bg-neutral-100",
          )}
          style={{ left: `${i * whiteW}%`, width: `${whiteW}%` }}
        />
      ))}
      {Array.from({ length: end - start + 1 }, (_, i) => start + i)
        .filter(isBlack)
        .map((midi) => {
          const whitesBefore = whites.filter((w) => w < midi).length;
          return (
            <div
              key={midi}
              className={cn(
                "absolute top-0 z-10 h-24 rounded-b-md",
                activeMidis.includes(midi) ? "bg-emerald-400 shadow-[0_0_18px_rgba(110,231,183,0.9)]" : "bg-neutral-950",
              )}
              style={{ left: `calc(${whitesBefore * whiteW}% - ${whiteW * 0.32}%)`, width: `${whiteW * 0.64}%` }}
            />
          );
        })}
    </div>
  );
}
