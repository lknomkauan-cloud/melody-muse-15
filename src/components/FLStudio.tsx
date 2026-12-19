import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Tone from "tone";
import {
  Play, Square, Plus, Trash2, Music2, Grid3X3, Sliders, ListMusic,
  Volume2, Headphones, Copy, Eraser, Repeat, Undo2, Redo2, Save,
  Download, Upload, FilePlus2, Mic, AudioLines, Pencil, Check, X,
  FolderOpen, Sparkles, Timer,
} from "lucide-react";
import {
  STEPS, MAX_BARS, COLORS, KIND_LABELS, MELODIC, DEMOS,
  makeChannel, makePattern, newProject, sanitizeProject, emptySteps,
  emptyBars, midiName, isBlackKey, nid,
  type Channel, type ChannelKind, type Pattern, type Project,
} from "./daw/types";
import { DawEngine, renderProjectWav } from "./daw/audio";

/* ============================================================
   DAW estilo FL Studio — Channel Rack, Piano Roll, Playlist,
   Mixer com efeitos, autosave, export WAV, samples e demos.
   Playhead e medidores atualizam via DOM direto (sem re-render).
============================================================ */

const FL = {
  bg: "#141419", panel: "#23232b", panelAlt: "#2e2e38", inset: "#101014",
  border: "rgba(255,255,255,.07)", line: "#3d3d4a", text: "#f2f2f6", dim: "#a7a7b8",
  accent: "#ffa02e", accent2: "#54a8ff", green: "#4fe37a", red: "#ff5f57",
};
const grad = (c: string) => `linear-gradient(180deg, ${c} 0%, ${c}cc 55%, ${c}99 100%)`;
const panelBg = "linear-gradient(180deg,#282832 0%,#202028 100%)";
const insetBg = "linear-gradient(180deg,#0d0d11 0%,#15151b 100%)";
const LS_KEY = "solando-daw-v2";
type View = "rack" | "piano" | "playlist" | "mixer";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export default function FLStudio() {
  const [project, setProject] = useState<Project>(() => demoInitial());
  const [view, setView] = useState<View>("rack");
  const [playing, setPlaying] = useState(false);
  const [selectedChannelId, setSelectedChannelId] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [exporting, setExporting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [savedAt, setSavedAt] = useState<string>("");
  const [velocityBrush, setVelocityBrush] = useState(1);
  const [velocityMode, setVelocityMode] = useState(false);

  const projectRef = useRef(project);
  projectRef.current = project;
  const engineRef = useRef<DawEngine | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const stepRef = useRef(0);
  const loopIdRef = useRef<number | null>(null);
  const historyRef = useRef<{ past: string[]; future: string[]; last: number }>({
    past: [], future: [], last: 0,
  });
  const [, setHistoryTick] = useState(0);
  const loadedRef = useRef(false);
  const recorderRef = useRef<{ mr: MediaRecorder; stream: MediaStream } | null>(null);

  const pattern = project.patterns.find((p) => p.id === project.currentPatternId) ?? project.patterns[0];
  const selectedChannel =
    project.channels.find((c) => c.id === selectedChannelId) ??
    project.channels.find((c) => MELODIC.includes(c.kind)) ?? project.channels[0];

  /* ---------- histórico / mutações ---------- */
  const mutate = useCallback((fn: (p: Project) => Project, forceHistory = false) => {
    const now = Date.now();
    const h = historyRef.current;
    if (forceHistory || now - h.last > 500) {
      h.past.push(JSON.stringify(projectRef.current));
      if (h.past.length > 60) h.past.shift();
      h.future = [];
      h.last = now;
      setHistoryTick((t) => t + 1);
    }
    setProject((p) => fn(structuredClone(p)));
  }, []);

  const undo = useCallback(() => {
    const h = historyRef.current;
    const prev = h.past.pop();
    if (!prev) return;
    h.future.push(JSON.stringify(projectRef.current));
    const restored = sanitizeProject(JSON.parse(prev));
    if (restored) setProject(restored);
    setHistoryTick((t) => t + 1);
  }, []);

  const redo = useCallback(() => {
    const h = historyRef.current;
    const next = h.future.pop();
    if (!next) return;
    h.past.push(JSON.stringify(projectRef.current));
    const restored = sanitizeProject(JSON.parse(next));
    if (restored) setProject(restored);
    setHistoryTick((t) => t + 1);
  }, []);

  /* ---------- carregar / autosave ---------- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LS_KEY);
      if (raw) {
        const restored = sanitizeProject(JSON.parse(raw));
        if (restored) setProject(restored);
      }
    } catch { /* sem autosave */ }
    loadedRef.current = true;
  }, []);

  useEffect(() => {
    if (!loadedRef.current) return;
    const id = window.setTimeout(() => {
      try {
        window.localStorage.setItem(LS_KEY, JSON.stringify(project));
        setSavedAt(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
      } catch {
        // provavelmente sample grande demais: salva sem os áudios
        try {
          const slim = structuredClone(project);
          slim.channels.forEach((c) => { delete c.sampleDataUrl; });
          window.localStorage.setItem(LS_KEY, JSON.stringify(slim));
          setSavedAt("sem sample (grande)");
        } catch { /* ignora */ }
      }
    }, 600);
    return () => window.clearTimeout(id);
  }, [project]);

  /* ---------- engine / sincronização ---------- */
  const ensureEngine = useCallback(async () => {
    await Tone.start();
    if (!engineRef.current) engineRef.current = new DawEngine();
    engineRef.current.sync(projectRef.current);
    engineRef.current.setMaster(projectRef.current.master);
    return engineRef.current;
  }, []);

  useEffect(() => {
    engineRef.current?.sync(project);
    engineRef.current?.setMaster(project.master);
  }, [project]);

  useEffect(() => {
    const t = Tone.getTransport();
    t.bpm.value = project.bpm;
    t.swing = project.swing;
    t.swingSubdivision = "16n";
  }, [project.bpm, project.swing]);

  useEffect(() => () => {
    const t = Tone.getTransport();
    t.stop();
    if (loopIdRef.current !== null) t.clear(loopIdRef.current);
    engineRef.current?.dispose();
    engineRef.current = null;
    recorderRef.current?.stream.getTracks().forEach((tr) => tr.stop());
  }, []);

  /* ---------- playhead via DOM ---------- */
  const paintPlayhead = useCallback((globalStep: number) => {
    const root = rootRef.current;
    if (!root) return;
    const step = globalStep % STEPS;
    const bar = Math.floor(globalStep / STEPS);
    root.querySelectorAll<HTMLElement>("[data-ph-col]").forEach((el) => {
      el.style.opacity = Number(el.dataset.phCol) === step ? "1" : "0";
    });
    root.querySelectorAll<HTMLElement>("[data-ph-line]").forEach((el) => {
      el.style.transform = `translateX(${(step / STEPS) * 100}%)`;
      el.style.opacity = "1";
    });
    root.querySelectorAll<HTMLElement>("[data-ph-bar]").forEach((el) => {
      el.style.opacity = Number(el.dataset.phBar) === bar ? "1" : "0";
    });
  }, []);

  const clearPlayhead = useCallback(() => {
    rootRef.current?.querySelectorAll<HTMLElement>("[data-ph-col],[data-ph-line],[data-ph-bar]")
      .forEach((el) => { el.style.opacity = "0"; });
  }, []);

  /* ---------- transporte ---------- */
  const triggerStep = useCallback((globalStep: number, time: number) => {
    const p = projectRef.current;
    const engine = engineRef.current;
    if (!engine) return;
    const step = globalStep % STEPS;
    const bar = Math.floor(globalStep / STEPS);
    const stepDur = 60 / p.bpm / 4;
    if (p.metronome && step % 4 === 0) engine.click(time, step === 0);
    const active = p.songMode
      ? p.patterns.filter((pat) => p.playlist[pat.id]?.[bar])
      : p.patterns.filter((pat) => pat.id === p.currentPatternId);
    const anySolo = p.channels.some((c) => c.solo);
    for (const pat of active) {
      for (const ch of p.channels) {
        if (ch.mute || (anySolo && !ch.solo)) continue;
        const voice = engine.voices.get(ch.id);
        if (!voice) continue;
        const vel = pat.steps[ch.id]?.[step] ?? 0;
        if (vel > 0) voice.trigger(time, ch.baseMidi, stepDur, vel * 0.95);
        for (const n of pat.notes[ch.id] ?? []) {
          if (n.step === step) voice.trigger(time, n.midi, stepDur * Math.max(1, n.len), n.vel);
        }
      }
    }
  }, []);

  const start = useCallback(async () => {
    await ensureEngine();
    const t = Tone.getTransport();
    const p = projectRef.current;
    t.bpm.value = p.bpm;
    t.swing = p.swing;
    t.swingSubdivision = "16n";
    stepRef.current = 0;
    if (loopIdRef.current !== null) t.clear(loopIdRef.current);
    loopIdRef.current = t.scheduleRepeat((time) => {
      const proj = projectRef.current;
      const total = proj.songMode ? proj.bars * STEPS : STEPS;
      const s = stepRef.current % total;
      triggerStep(s, time);
      Tone.getDraw().schedule(() => paintPlayhead(s), time);
      stepRef.current = (s + 1) % total;
    }, "16n");
    t.start();
    setPlaying(true);
  }, [ensureEngine, triggerStep, paintPlayhead]);

  const stop = useCallback(() => {
    const t = Tone.getTransport();
    t.stop();
    if (loopIdRef.current !== null) { t.clear(loopIdRef.current); loopIdRef.current = null; }
    stepRef.current = 0;
    clearPlayhead();
    setPlaying(false);
  }, [clearPlayhead]);

  const preview = useCallback(async (ch: Channel, midi?: number) => {
    const engine = await ensureEngine();
    engine.voices.get(ch.id)?.trigger(Tone.now(), midi ?? ch.baseMidi, 0.45, 0.9);
  }, [ensureEngine]);

  /* ---------- teclado do computador ---------- */
  useEffect(() => {
    const KEYMAP: Record<string, number> = {
      a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66,
      g: 67, y: 68, h: 69, u: 70, j: 71, k: 72,
    };
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") {
        ev.preventDefault();
        if (ev.shiftKey) redo(); else undo();
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y") {
        ev.preventDefault(); redo(); return;
      }
      if (ev.code === "Space") {
        ev.preventDefault();
        if (playing) stop(); else void start();
        return;
      }
      const midi = KEYMAP[ev.key.toLowerCase()];
      if (midi !== undefined && !ev.repeat) {
        const p = projectRef.current;
        const ch = p.channels.find((c) => c.id === selectedChannelId) ??
          p.channels.find((c) => MELODIC.includes(c.kind));
        if (ch) void preview(ch, midi);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playing, start, stop, undo, redo, preview, selectedChannelId]);

  /* ---------- ações de projeto ---------- */
  const loadProject = useCallback((p: Project, msg: string) => {
    mutate(() => p, true);
    setSelectedChannelId("");
    setStatus(msg);
  }, [mutate]);

  const exportJson = () => {
    downloadBlob(
      new Blob([JSON.stringify(project, null, 2)], { type: "application/json" }),
      `${slug(project.name)}.solando.json`,
    );
    setStatus("Projeto exportado em JSON.");
  };

  const importJson = (file: File) => {
    file.text().then((text) => {
      const restored = sanitizeProject(JSON.parse(text));
      if (restored) loadProject(restored, `Projeto "${restored.name}" importado.`);
      else setStatus("Arquivo inválido: não é um projeto da DAW.");
    }).catch(() => setStatus("Não consegui ler esse arquivo."));
  };

  const exportWav = async () => {
    setExporting(true);
    setStatus("Renderizando WAV…");
    try {
      await ensureEngine();
      const blob = await renderProjectWav(projectRef.current, engineRef.current!.sampleBuffers);
      downloadBlob(blob, `${slug(projectRef.current.name)}.wav`);
      setStatus("WAV pronto! Download iniciado.");
    } catch (err) {
      setStatus(`Falha ao exportar WAV: ${err instanceof Error ? err.message : "erro desconhecido"}`);
    } finally {
      setExporting(false);
    }
  };

  /* ---------- sample / microfone ---------- */
  const addSamplerChannel = useCallback((dataUrl: string, name: string) => {
    mutate((p) => {
      const ch = makeChannel("sampler", p.channels.length, name.slice(0, 18));
      ch.sampleDataUrl = dataUrl;
      ch.sampleName = name;
      ch.fx.reverbOn = true; ch.fx.reverb = 0.2;
      p.channels.push(ch);
      p.patterns.forEach((pat) => { pat.steps[ch.id] = emptySteps(); pat.notes[ch.id] = []; });
      return p;
    }, true);
    setStatus(`Sample "${name}" virou um canal. Marque os steps pra tocar.`);
  }, [mutate]);

  const importSample = (file: File) => {
    if (file.size > 12 * 1024 * 1024) { setStatus("Sample muito grande (máx. 12 MB)."); return; }
    const reader = new FileReader();
    reader.onload = () => addSamplerChannel(String(reader.result), file.name.replace(/\.[^.]+$/, ""));
    reader.onerror = () => setStatus("Não consegui ler o arquivo de áudio.");
    reader.readAsDataURL(file);
  };

  const toggleRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.mr.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        recorderRef.current = null;
        setRecording(false);
        const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
        const reader = new FileReader();
        reader.onload = () => addSamplerChannel(String(reader.result), "Minha gravação");
        reader.readAsDataURL(blob);
      };
      recorderRef.current = { mr, stream };
      mr.start();
      setRecording(true);
      setStatus("Gravando… toque no microfone de novo pra parar.");
    } catch {
      setStatus("Microfone negado ou indisponível. Libere a permissão do navegador e tente de novo.");
    }
  };

  /* ---------- tap tempo ---------- */
  const tapsRef = useRef<number[]>([]);
  const tapTempo = () => {
    const now = performance.now();
    tapsRef.current = [...tapsRef.current.filter((t) => now - t < 2200), now];
    if (tapsRef.current.length >= 2) {
      const diffs = tapsRef.current.slice(1).map((t, i) => t - tapsRef.current[i]);
      const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      mutate((p) => ({ ...p, bpm: clamp(Math.round(60000 / avg), 40, 250) }));
    }
  };

  const h = historyRef.current;

  return (
    <div ref={rootRef} className="daw-root overflow-hidden rounded-2xl select-none"
      style={{ color: FL.text,
        background: "radial-gradient(120% 90% at 50% -10%, #2b2b38 0%, #1a1a21 45%, #121218 100%)",
        border: "1px solid rgba(255,255,255,.09)",
        boxShadow: "0 24px 60px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.08)" }}>
      <style>{`
        .daw-root{font-variant-numeric:tabular-nums;-webkit-tap-highlight-color:transparent}
        .daw-root button{transition:transform .12s ease,box-shadow .18s ease,background-color .18s ease,opacity .18s ease,filter .18s ease}
        .daw-root button:hover{filter:brightness(1.12)}
        .daw-root button:active{transform:scale(.96)}
        .daw-root button:focus-visible,.daw-root input:focus-visible,.daw-root select:focus-visible{outline:2px solid #ffa02e;outline-offset:2px}
        .daw-scroll{scrollbar-width:thin;scrollbar-color:#454552 transparent}
        .daw-scroll::-webkit-scrollbar{height:8px;width:8px}
        .daw-scroll::-webkit-scrollbar-thumb{background:linear-gradient(180deg,#4c4c5c,#34343f);border-radius:99px}
        .daw-scroll::-webkit-scrollbar-track{background:rgba(0,0,0,.25);border-radius:99px}
        .daw-fade-x{-webkit-mask-image:linear-gradient(90deg,transparent,#000 14px,#000 calc(100% - 14px),transparent);mask-image:linear-gradient(90deg,transparent,#000 14px,#000 calc(100% - 14px),transparent)}
        input[type=range].daw-range{-webkit-appearance:none;appearance:none;height:22px;background:transparent;cursor:pointer}
        input[type=range].daw-range::-webkit-slider-runnable-track{height:6px;border-radius:99px;background:linear-gradient(90deg,#ffa02e,#ff7a3c);box-shadow:inset 0 1px 3px rgba(0,0,0,.7),0 1px 0 rgba(255,255,255,.06)}
        input[type=range].daw-range::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;margin-top:-6px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#c9c9d4 55%,#7d7d8c);border:1px solid rgba(0,0,0,.6);box-shadow:0 2px 6px rgba(0,0,0,.6)}
        input[type=range].daw-range::-moz-range-track{height:6px;border-radius:99px;background:linear-gradient(90deg,#ffa02e,#ff7a3c)}
        input[type=range].daw-range::-moz-range-thumb{width:17px;height:17px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#c9c9d4 55%,#7d7d8c);border:1px solid rgba(0,0,0,.6)}
        .daw-led{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;text-shadow:0 0 8px rgba(255,160,46,.75),0 0 22px rgba(255,140,0,.35)}
        .daw-playing{animation:dawPulse 1.1s ease-in-out infinite}
        @keyframes dawPulse{0%,100%{box-shadow:0 0 0 0 rgba(79,227,122,.45),0 6px 18px rgba(0,0,0,.5)}50%{box-shadow:0 0 0 9px rgba(79,227,122,0),0 6px 18px rgba(0,0,0,.5)}}
        .daw-meter-seg{background:repeating-linear-gradient(90deg,transparent 0 7px,rgba(0,0,0,.6) 7px 9px)}
        .daw-label{text-transform:uppercase;letter-spacing:.14em;font-size:10px;font-weight:800}
      `}</style>

      {/* ======= barra de projeto ======= */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:px-4"
        style={{ background: "linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,0))",
          borderBottom: `1px solid ${FL.border}` }}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{ background: "linear-gradient(145deg,#ffb03a,#f07d1a)",
            boxShadow: "0 4px 14px rgba(240,125,26,.45), inset 0 1px 0 rgba(255,255,255,.5)" }}>
          <AudioLines className="h-5 w-5" style={{ color: "#2a1503" }} />
        </span>
        <input value={project.name} aria-label="Nome do projeto"
          onChange={(e) => mutate((p) => ({ ...p, name: e.target.value }))}
          className="min-w-0 flex-1 rounded-lg px-3 py-2 text-[15px] font-extrabold tracking-tight outline-none sm:max-w-60"
          style={{ background: insetBg, color: FL.text, border: `1px solid ${FL.border}`,
            boxShadow: "inset 0 2px 6px rgba(0,0,0,.55)" }} />
        <span className="hidden items-center gap-1 text-[11px] sm:flex" style={{ color: FL.dim }}>
          <Save className="h-3.5 w-3.5" /> {savedAt ? `salvo ${savedAt}` : "autosave ligado"}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {DEMOS.map((d) => (
            <button key={d.label} onClick={() => loadProject(d.make(), `Demo ${d.label} carregada. Aperta o play!`)}
              className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
              style={{ background: "linear-gradient(180deg,rgba(79,227,122,.22),rgba(79,227,122,.10))",
                color: FL.green, border: "1px solid rgba(79,227,122,.35)",
                boxShadow: "inset 0 1px 0 rgba(255,255,255,.12)" }}>
              <Sparkles className="h-3.5 w-3.5" /> {d.label}
            </button>
          ))}
          <IconBtn title="Novo projeto" onClick={() => loadProject(newProject(), "Projeto novo criado.")}>
            <FilePlus2 className="h-4 w-4" />
          </IconBtn>
          <IconBtn title="Desfazer (Ctrl+Z)" disabled={h.past.length === 0} onClick={undo}>
            <Undo2 className="h-4 w-4" />
          </IconBtn>
          <IconBtn title="Refazer (Ctrl+Y)" disabled={h.future.length === 0} onClick={redo}>
            <Redo2 className="h-4 w-4" />
          </IconBtn>
          <IconBtn title="Exportar projeto (JSON)" onClick={exportJson}>
            <Download className="h-4 w-4" />
          </IconBtn>
          <label title="Importar projeto (JSON)"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition hover:brightness-125"
            style={{ background: panelBg, color: FL.dim, border: `1px solid ${FL.border}`,
              boxShadow: "0 2px 6px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.07)" }}>
            <Upload className="h-4 w-4" />
            <input type="file" accept=".json,application/json" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ""; }} />
          </label>
          <button onClick={exportWav} disabled={exporting}
            className="flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold disabled:opacity-50"
            style={{ background: "linear-gradient(180deg,#ffb03a,#f07d1a)", color: "#2a1503",
              boxShadow: "0 4px 14px rgba(240,125,26,.4), inset 0 1px 0 rgba(255,255,255,.55)" }}>
            <FolderOpen className="h-3.5 w-3.5" /> {exporting ? "Renderizando…" : "Exportar WAV"}
          </button>
        </div>
      </div>

      {/* ======= transporte ======= */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-3 py-3 sm:px-4"
        style={{ background: "linear-gradient(180deg,#2a2a34,#1f1f27)",
          borderBottom: `1px solid ${FL.border}`,
          boxShadow: "inset 0 1px 0 rgba(255,255,255,.06)" }}>
        <div className="flex items-center gap-1.5">
          <button onClick={() => (playing ? stop() : void start())} title="Play/Stop (espaço)"
            aria-label={playing ? "Parar" : "Tocar"}
            className={`flex h-14 w-14 items-center justify-center rounded-full ${playing ? "daw-playing" : ""}`}
            style={{ color: "#0e2412",
              background: playing
                ? "radial-gradient(circle at 35% 28%,#a8ffc0,#4fe37a 55%,#22b34c)"
                : "radial-gradient(circle at 35% 28%,#8dffab,#35d465 55%,#1da344)",
              boxShadow: "0 8px 22px rgba(53,212,101,.4), inset 0 2px 2px rgba(255,255,255,.65), inset 0 -4px 8px rgba(0,0,0,.25)",
              border: "1px solid rgba(0,0,0,.35)" }}>
            {playing ? <Square className="h-6 w-6 fill-current" /> : <Play className="ml-1 h-7 w-7 fill-current" />}
          </button>
          <button onClick={() => mutate((p) => ({ ...p, songMode: !p.songMode }), true)}
            title="Alternar Pattern / Song"
            className="flex h-11 items-center gap-1 rounded-full p-1 text-[11px] font-extrabold tracking-wider"
            style={{ background: insetBg, border: `1px solid ${FL.border}`,
              boxShadow: "inset 0 2px 6px rgba(0,0,0,.6)" }}>
            <span className="rounded-full px-3 py-2 transition-all"
              style={!project.songMode
                ? { background: "linear-gradient(180deg,#ffb03a,#f07d1a)", color: "#2a1503",
                    boxShadow: "0 3px 10px rgba(240,125,26,.45), inset 0 1px 0 rgba(255,255,255,.5)" }
                : { color: FL.dim }}>PAT</span>
            <span className="flex items-center gap-1 rounded-full px-3 py-2 transition-all"
              style={project.songMode
                ? { background: "linear-gradient(180deg,#ffb03a,#f07d1a)", color: "#2a1503",
                    boxShadow: "0 3px 10px rgba(240,125,26,.45), inset 0 1px 0 rgba(255,255,255,.5)" }
                : { color: FL.dim }}>
              <Repeat className="h-3.5 w-3.5" /> SONG
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-baseline gap-1.5 rounded-lg px-3 py-1.5"
            style={{ background: "linear-gradient(180deg,#070708,#101014)",
              border: "1px solid rgba(255,160,46,.25)",
              boxShadow: "inset 0 2px 8px rgba(0,0,0,.85), 0 1px 0 rgba(255,255,255,.05)" }}>
            <input type="number" min={40} max={250} value={project.bpm} aria-label="BPM"
              onChange={(e) => mutate((p) => ({ ...p, bpm: clamp(Number(e.target.value) || 120, 40, 250) }))}
              className="daw-led w-16 bg-transparent text-[26px] leading-none font-bold outline-none"
              style={{ color: "#ffb03a" }} />
            <span className="daw-label" style={{ color: "#8a6a3d" }}>BPM</span>
          </div>
          <input type="range" min={40} max={250} value={project.bpm} aria-label="BPM (slider)"
            onChange={(e) => mutate((p) => ({ ...p, bpm: Number(e.target.value) }))}
            className="daw-range w-24 sm:w-32" />
          <button onClick={tapTempo} title="Tap tempo: toque no ritmo"
            className="flex h-10 items-center gap-1 rounded-lg px-3 text-xs font-extrabold tracking-wider"
            style={{ background: panelBg, color: FL.text, border: `1px solid ${FL.border}`,
              boxShadow: "0 3px 8px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.08)" }}>
            <Timer className="h-4 w-4" style={{ color: FL.accent }} /> TAP
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs" style={{ color: FL.dim }}>
          Swing
          <input type="range" min={0} max={0.6} step={0.02} value={project.swing}
            onChange={(e) => mutate((p) => ({ ...p, swing: Number(e.target.value) }))}
            className="daw-range w-20" />
          <span className="w-8">{Math.round(project.swing * 100)}%</span>
        </label>

        <button onClick={() => mutate((p) => ({ ...p, metronome: !p.metronome }), true)}
          className="rounded-full px-3.5 py-2 text-xs font-extrabold"
          style={project.metronome
            ? { background: "linear-gradient(180deg,#7cc0ff,#3d8fe8)", color: "#071a30",
                boxShadow: "0 4px 14px rgba(84,168,255,.45), inset 0 1px 0 rgba(255,255,255,.55)" }
            : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
          Metrônomo
        </button>

        <label className="ml-auto flex items-center gap-2 text-xs" style={{ color: FL.dim }}>
          <Volume2 className="h-4 w-4" /> Master
          <input type="range" min={0} max={1} step={0.01} value={project.master}
            onChange={(e) => mutate((p) => ({ ...p, master: Number(e.target.value) }))}
            className="daw-range w-24" />
        </label>
      </div>

      {/* ======= patterns + abas ======= */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:px-4"
        style={{ background: "linear-gradient(180deg,rgba(255,255,255,.035),rgba(0,0,0,.12))",
          borderBottom: `1px solid ${FL.border}` }}>
        <span className="daw-label" style={{ color: FL.dim }}>Patterns</span>
        <div className="daw-scroll daw-fade-x flex max-w-full items-center gap-1.5 overflow-x-auto px-2 pb-0.5">
          {project.patterns.map((p) => (
            <PatternChip key={p.id} pattern={p} active={p.id === pattern.id}
              onSelect={() => mutate((proj) => ({ ...proj, currentPatternId: p.id }))}
              onRename={(name) => mutate((proj) => {
                const pat = proj.patterns.find((x) => x.id === p.id);
                if (pat) pat.name = name;
                return proj;
              }, true)}
              onDelete={project.patterns.length > 1 ? () => mutate((proj) => {
                proj.patterns = proj.patterns.filter((x) => x.id !== p.id);
                delete proj.playlist[p.id];
                if (proj.currentPatternId === p.id) proj.currentPatternId = proj.patterns[0].id;
                return proj;
              }, true) : undefined} />
          ))}
        </div>
        <button onClick={() => mutate((p) => {
            const pat = makePattern(`Pattern ${p.patterns.length + 1}`, p.channels,
              COLORS[p.patterns.length % COLORS.length]);
            p.patterns.push(pat);
            p.playlist[pat.id] = emptyBars();
            p.currentPatternId = pat.id;
            return p;
          }, true)}
          className="flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-bold"
          style={{ background: panelBg, color: FL.accent, border: `1px solid ${FL.border}` }}>
          <Plus className="h-3.5 w-3.5" /> Novo
        </button>
        <button onClick={() => mutate((p) => {
            const src = p.patterns.find((x) => x.id === p.currentPatternId);
            if (!src) return p;
            const copy: Pattern = structuredClone(src);
            copy.id = nid();
            copy.name = `${src.name} (cópia)`;
            p.patterns.push(copy);
            p.playlist[copy.id] = emptyBars();
            p.currentPatternId = copy.id;
            return p;
          }, true)}
          className="flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-bold"
          style={{ background: panelBg, color: FL.accent2, border: `1px solid ${FL.border}` }}>
          <Copy className="h-3.5 w-3.5" /> Duplicar
        </button>
        <button onClick={() => mutate((p) => {
            const pat = p.patterns.find((x) => x.id === p.currentPatternId);
            if (pat) p.channels.forEach((c) => { pat.steps[c.id] = emptySteps(); pat.notes[c.id] = []; });
            return p;
          }, true)}
          className="flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-bold"
          style={{ background: panelBg, color: FL.red, border: `1px solid ${FL.border}` }}>
          <Eraser className="h-3.5 w-3.5" /> Limpar
        </button>

        <div className="ml-auto flex gap-1 rounded-xl p-1"
          style={{ background: insetBg, border: `1px solid ${FL.border}`,
            boxShadow: "inset 0 2px 6px rgba(0,0,0,.55)" }}>
          {([
            ["rack", "Channel Rack", Grid3X3],
            ["piano", "Piano Roll", Music2],
            ["playlist", "Playlist", ListMusic],
            ["mixer", "Mixer", Sliders],
          ] as Array<[View, string, typeof Grid3X3]>).map(([v, label, Icon]) => (
            <button key={v} onClick={() => setView(v)}
              className="flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold"
              style={view === v
                ? { background: "linear-gradient(180deg,#ffb03a,#f07d1a)", color: "#2a1503",
                    boxShadow: "0 4px 14px rgba(240,125,26,.45), inset 0 1px 0 rgba(255,255,255,.55)" }
                : { color: FL.dim }}>
              <Icon className="h-4 w-4" />
              <span className="hidden md:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {status && (
        <div className="px-4 py-2 text-xs font-semibold"
          style={{ background: "linear-gradient(90deg,rgba(79,227,122,.16),rgba(79,227,122,.04))",
            color: "#b9f4c6", borderBottom: `1px solid ${FL.border}` }}>
          {status}
        </div>
      )}

      {/* ======= views ======= */}
      <div className="p-2.5 sm:p-4">
        {view === "rack" && (
          <ChannelRack project={project} pattern={pattern} mutate={mutate}
            velocityMode={velocityMode} setVelocityMode={setVelocityMode}
            velocityBrush={velocityBrush} setVelocityBrush={setVelocityBrush}
            onPreview={(ch) => void preview(ch)}
            onSelect={(id) => setSelectedChannelId(id)}
            selectedId={selectedChannel?.id ?? ""}
            onOpenPiano={(id) => { setSelectedChannelId(id); setView("piano"); }}
            onImportSample={importSample}
            recording={recording} onToggleRecording={() => void toggleRecording()} />
        )}
        {view === "piano" && selectedChannel && (
          <PianoRoll project={project} pattern={pattern} channel={selectedChannel}
            mutate={mutate}
            onSelectChannel={(id) => setSelectedChannelId(id)}
            onPreview={(midi) => void preview(selectedChannel, midi)} />
        )}
        {view === "playlist" && (
          <Playlist project={project} mutate={mutate}
            onSelectPattern={(id) => mutate((p) => ({ ...p, currentPatternId: id }))} />
        )}
        {view === "mixer" && (
          <Mixer project={project} mutate={mutate} engineRef={engineRef}
            ensureEngine={ensureEngine} />
        )}
      </div>

      <div className="px-4 pb-4 text-[11px] leading-relaxed" style={{ color: FL.dim }}>
        Dicas: espaço = play/stop · teclas A–K tocam o canal selecionado · Ctrl+Z desfaz ·
        botão direito num step ajusta a velocidade · o projeto salva sozinho neste aparelho.
      </div>
    </div>
  );
}

function demoInitial(): Project {
  return DEMOS[0].make();
}

function slug(name: string) {
  return name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "projeto";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function IconBtn({ children, title, onClick, disabled }: {
  children: React.ReactNode; title: string; onClick: () => void; disabled?: boolean;
}) {
  return (
    <button title={title} aria-label={title} onClick={onClick} disabled={disabled}
      className="flex h-9 w-9 items-center justify-center rounded-lg disabled:opacity-30"
      style={{ background: panelBg, color: FL.dim, border: `1px solid ${FL.border}`,
        boxShadow: "0 2px 6px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.07)" }}>
      {children}
    </button>
  );
}

function PatternChip({ pattern, active, onSelect, onRename, onDelete }: {
  pattern: Pattern; active: boolean;
  onSelect: () => void; onRename: (name: string) => void; onDelete?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(pattern.name);
  if (editing) {
    return (
      <span className="flex items-center gap-1">
        <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { onRename(draft.trim() || pattern.name); setEditing(false); }
            if (e.key === "Escape") setEditing(false);
          }}
          className="w-28 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none"
          style={{ background: insetBg, color: FL.text, border: `1px solid ${FL.accent}` }} />
        <button onClick={() => { onRename(draft.trim() || pattern.name); setEditing(false); }}
          style={{ color: FL.green }}><Check className="h-4 w-4" /></button>
      </span>
    );
  }
  return (
    <span className="flex shrink-0 items-center">
      <button onClick={onSelect} onDoubleClick={() => { setDraft(pattern.name); setEditing(true); }}
        title="Clique pra selecionar · duplo clique pra renomear"
        className="rounded-l-lg px-3.5 py-2 text-xs font-extrabold whitespace-nowrap"
        style={active
          ? { background: grad(pattern.color), color: "#17171d",
              boxShadow: `0 4px 14px ${pattern.color}55, inset 0 1px 0 rgba(255,255,255,.55)` }
          : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}`,
              boxShadow: `inset 3px 0 0 ${pattern.color}` }}>
        {pattern.name}
      </button>
      <button onClick={() => { setDraft(pattern.name); setEditing(true); }} title="Renomear"
        className="px-1.5 py-2" style={{ background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
        <Pencil className="h-3 w-3" />
      </button>
      {onDelete && (
        <button onClick={onDelete} title="Excluir pattern"
          className="rounded-r-lg px-2 py-2" style={{ background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
          <Trash2 className="h-3 w-3" />
        </button>
      )}
    </span>
  );
}

type Mutate = (fn: (p: Project) => Project, forceHistory?: boolean) => void;

/* ============================================================
   CHANNEL RACK
============================================================ */

const ADD_KINDS: ChannelKind[] = [
  "kick", "snare", "clap", "hat", "openhat", "perc",
  "bass808", "bass", "pluck", "keys", "pad", "lead",
];

function ChannelRack({ project, pattern, mutate, velocityMode, setVelocityMode,
  velocityBrush, setVelocityBrush, onPreview, onSelect, selectedId, onOpenPiano,
  onImportSample, recording, onToggleRecording }: {
  project: Project; pattern: Pattern; mutate: Mutate;
  velocityMode: boolean; setVelocityMode: (v: boolean) => void;
  velocityBrush: number; setVelocityBrush: (v: number) => void;
  onPreview: (ch: Channel) => void; onSelect: (id: string) => void;
  selectedId: string; onOpenPiano: (id: string) => void;
  onImportSample: (f: File) => void; recording: boolean; onToggleRecording: () => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const setStep = (chId: string, step: number, vel: number) =>
    mutate((p) => {
      const pat = p.patterns.find((x) => x.id === p.currentPatternId);
      if (pat) {
        if (!pat.steps[chId]) pat.steps[chId] = emptySteps();
        pat.steps[chId][step] = vel;
      }
      return p;
    });

  const clickStep = (ch: Channel, step: number) => {
    const cur = pattern.steps[ch.id]?.[step] ?? 0;
    if (velocityMode) {
      setStep(ch.id, step, cur > 0 && Math.abs(cur - velocityBrush) < 0.01 ? 0 : velocityBrush);
    } else {
      setStep(ch.id, step, cur > 0 ? 0 : 1);
      if (cur === 0) onPreview(ch);
    }
  };

  const cycleVelocity = (ch: Channel, step: number) => {
    const cur = pattern.steps[ch.id]?.[step] ?? 0;
    const next = cur === 0 ? 0.4 : cur < 0.55 ? 0.7 : cur < 0.85 ? 1 : 0;
    setStep(ch.id, step, next);
  };

  const updateChannel = (id: string, patch: Partial<Channel>) =>
    mutate((p) => {
      const c = p.channels.find((x) => x.id === id);
      if (c) Object.assign(c, patch);
      return p;
    });

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button onClick={() => setVelocityMode(!velocityMode)}
          className="rounded-full px-3.5 py-2 text-xs font-extrabold"
          style={velocityMode
            ? { background: "linear-gradient(180deg,#ffb03a,#f07d1a)", color: "#2a1503",
                boxShadow: "0 4px 14px rgba(240,125,26,.45), inset 0 1px 0 rgba(255,255,255,.55)" }
            : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
          Velocity {velocityMode ? "ON" : "OFF"}
        </button>
        {velocityMode && (
          <label className="flex items-center gap-2 text-xs" style={{ color: FL.dim }}>
            Força
            <input type="range" min={0.15} max={1} step={0.05} value={velocityBrush}
              onChange={(e) => setVelocityBrush(Number(e.target.value))} className="daw-range w-28" />
            <span>{Math.round(velocityBrush * 100)}%</span>
          </label>
        )}
        <div className="ml-auto flex flex-wrap gap-1.5">
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition hover:brightness-125"
            style={{ background: panelBg, color: FL.accent2, border: `1px solid ${FL.border}` }}>
            <Upload className="h-3.5 w-3.5" /> Sample do aparelho
            <input type="file" accept="audio/*" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onImportSample(f); e.target.value = ""; }} />
          </label>
          <button onClick={onToggleRecording}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold"
            style={recording
              ? { background: "linear-gradient(180deg,#ff7a70,#e83a30)", color: "#fff",
                  boxShadow: "0 4px 16px rgba(255,95,87,.55)" }
              : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
            <Mic className="h-3.5 w-3.5" /> {recording ? "Parar gravação" : "Gravar voz"}
          </button>
          <button onClick={() => setAddOpen(!addOpen)}
            className="flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold"
            style={{ background: "linear-gradient(180deg,#ffb03a,#f07d1a)", color: "#2a1503",
              boxShadow: "0 4px 14px rgba(240,125,26,.45), inset 0 1px 0 rgba(255,255,255,.55)" }}>
            <Plus className="h-3.5 w-3.5" /> Canal
          </button>
        </div>
      </div>

      {addOpen && (
        <div className="mb-2.5 flex flex-wrap gap-1.5 rounded-xl p-2.5"
          style={{ background: panelBg, border: `1px solid ${FL.border}`,
            boxShadow: "inset 0 1px 0 rgba(255,255,255,.06), 0 10px 24px rgba(0,0,0,.35)" }}>
          {ADD_KINDS.map((kind) => (
            <button key={kind}
              onClick={() => mutate((p) => {
                const ch = makeChannel(kind, p.channels.length);
                p.channels.push(ch);
                p.patterns.forEach((pat) => { pat.steps[ch.id] = emptySteps(); pat.notes[ch.id] = []; });
                return p;
              }, true)}
              className="rounded-lg px-3 py-2 text-xs font-bold"
              style={{ background: "linear-gradient(180deg,#363642,#2a2a34)", color: FL.text,
                border: `1px solid ${FL.border}`, boxShadow: "inset 0 1px 0 rgba(255,255,255,.08)" }}>
              + {KIND_LABELS[kind]}
            </button>
          ))}
        </div>
      )}

      <div className="daw-scroll overflow-x-auto rounded-2xl"
        style={{ background: "linear-gradient(180deg,#26262f,#1c1c23)",
          border: `1px solid ${FL.border}`,
          boxShadow: "inset 0 1px 0 rgba(255,255,255,.07), inset 0 -18px 30px rgba(0,0,0,.25), 0 14px 30px rgba(0,0,0,.35)" }}>
        <div className="min-w-[800px] p-2.5">
          {/* régua de passos + playhead */}
          <div className="relative mb-1.5 flex items-center gap-1 pl-[256px]">
            {Array.from({ length: STEPS }, (_, s) => (
              <div key={s} className="relative flex-1 pb-1.5 text-center text-[10px] font-extrabold"
                style={{ color: s % 4 === 0 ? FL.accent : "#6d6d7d",
                  marginLeft: s > 0 && s % 4 === 0 ? 10 : 0 }}>
                {s + 1}
                <span data-ph-col={s} className="pointer-events-none absolute inset-x-1 bottom-0 h-[3px] rounded-full"
                  style={{ background: FL.green, opacity: 0, transition: "opacity 60ms",
                    boxShadow: `0 0 8px ${FL.green}` }} />
              </div>
            ))}
          </div>

          {project.channels.map((ch) => {
            const steps = pattern.steps[ch.id] ?? emptySteps();
            const noteCount = pattern.notes[ch.id]?.length ?? 0;
            const selected = ch.id === selectedId;
            return (
              <div key={ch.id} className="flex items-center gap-2 rounded-xl px-1.5 py-1 transition-colors"
                style={{ background: selected
                    ? `linear-gradient(90deg, ${ch.color}26, rgba(255,255,255,.03) 55%, transparent)`
                    : "transparent",
                  boxShadow: selected ? `inset 0 0 0 1px ${ch.color}44` : undefined,
                  opacity: ch.mute ? 0.5 : 1 }}>
                <div className="flex w-[240px] shrink-0 items-center gap-1.5">
                  <span className="h-10 w-2 shrink-0 rounded-full"
                    style={{ background: grad(ch.color), boxShadow: `0 0 10px ${ch.color}88` }} />
                  {editingId === ch.id ? (
                    <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => { updateChannel(ch.id, { name: draft.trim() || ch.name }); setEditingId(null); }}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                      className="w-24 rounded-lg px-2 py-2 text-xs font-bold outline-none"
                      style={{ background: insetBg, color: FL.text, border: `1px solid ${ch.color}` }} />
                  ) : (
                    <button onClick={() => { onSelect(ch.id); onPreview(ch); }}
                      onDoubleClick={() => { setDraft(ch.name); setEditingId(ch.id); }}
                      title="Tocar pra ouvir · duplo clique renomeia"
                      className="min-w-0 flex-1 truncate rounded-lg px-2.5 py-2.5 text-left text-[13px] font-extrabold tracking-tight"
                      style={{ background: `linear-gradient(180deg, ${ch.color}30, ${ch.color}14)`,
                        color: FL.text, border: `1px solid ${ch.color}55`,
                        boxShadow: "inset 0 1px 0 rgba(255,255,255,.10), 0 3px 8px rgba(0,0,0,.35)" }}>
                      {ch.name}
                      {noteCount > 0 && <span style={{ color: FL.accent }}> ♪{noteCount}</span>}
                    </button>
                  )}
                  <button title="Mute" onClick={() => updateChannel(ch.id, { mute: !ch.mute })}
                    className="flex h-9 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-extrabold"
                    style={ch.mute
                      ? { background: "linear-gradient(180deg,#ff7a70,#e83a30)", color: "#fff",
                          boxShadow: "0 0 12px rgba(255,95,87,.6)" }
                      : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
                    M
                  </button>
                  <button title="Solo" onClick={() => updateChannel(ch.id, { solo: !ch.solo })}
                    className="flex h-9 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-extrabold"
                    style={ch.solo
                      ? { background: "linear-gradient(180deg,#8dffab,#35d465)", color: "#0e2412",
                          boxShadow: "0 0 12px rgba(79,227,122,.6)" }
                      : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
                    S
                  </button>
                  <button title="Piano Roll deste canal" onClick={() => onOpenPiano(ch.id)}
                    className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg"
                    style={{ background: panelBg, color: FL.accent2, border: `1px solid ${FL.border}` }}>
                    <Music2 className="h-3.5 w-3.5" />
                  </button>
                  <button title="Remover canal"
                    onClick={() => mutate((p) => {
                      p.channels = p.channels.filter((c) => c.id !== ch.id);
                      p.patterns.forEach((pat) => { delete pat.steps[ch.id]; delete pat.notes[ch.id]; });
                      return p;
                    }, true)}
                    className="flex h-9 w-7 shrink-0 items-center justify-center rounded-lg"
                    style={{ background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="relative flex flex-1 gap-1">
                  {steps.map((vel, s) => (
                    <button key={s}
                      onClick={() => clickStep(ch, s)}
                      onContextMenu={(e) => { e.preventDefault(); cycleVelocity(ch, s); }}
                      title={`Passo ${s + 1}${vel > 0 ? ` · velocidade ${Math.round(vel * 100)}%` : ""}`}
                      className="relative h-11 flex-1 overflow-hidden rounded-[10px]"
                      style={{
                        marginLeft: s > 0 && s % 4 === 0 ? 10 : 0,
                        background: vel > 0
                          ? `linear-gradient(180deg, ${ch.color} 0%, ${ch.color}d9 55%, ${ch.color}8c 100%)`
                          : Math.floor(s / 4) % 2
                            ? "linear-gradient(180deg,#3a3a46,#2e2e38)"
                            : "linear-gradient(180deg,#32323d,#26262f)",
                        border: vel > 0 ? `1px solid ${ch.color}` : "1px solid rgba(255,255,255,.06)",
                        boxShadow: vel > 0
                          ? `0 0 14px ${ch.color}66, inset 0 1px 0 rgba(255,255,255,.55), inset 0 -3px 6px rgba(0,0,0,.28)`
                          : "inset 0 2px 5px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.05)",
                      }}>
                      {vel > 0 && vel < 1 && (
                        <span className="absolute inset-x-0 bottom-0"
                          style={{ height: `${(1 - vel) * 100}%`, background: "rgba(0,0,0,.45)" }} />
                      )}
                      <span data-ph-col={s}
                        className="pointer-events-none absolute inset-0 rounded-[10px]"
                        style={{ opacity: 0, transition: "opacity 60ms",
                          background: "linear-gradient(180deg,rgba(140,255,170,.38),rgba(79,227,122,.16))",
                          boxShadow: "inset 0 0 0 2px rgba(140,255,170,.85)" }} />
                    </button>
                  ))}
                </div>
              </div>
            );
          })}

          {/* volume/pan rápidos do canal selecionado */}
          {(() => {
            const ch = project.channels.find((c) => c.id === selectedId);
            if (!ch) return null;
            return (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl px-3.5 py-2.5 text-xs"
                style={{ background: insetBg, color: FL.dim, border: `1px solid ${FL.border}`,
                  boxShadow: "inset 0 2px 8px rgba(0,0,0,.5)" }}>
                <span className="font-bold" style={{ color: ch.color }}>{ch.name}</span>
                <label className="flex items-center gap-2">Volume
                  <input type="range" min={0} max={1.25} step={0.01} value={ch.vol}
                    onChange={(e) => updateChannel(ch.id, { vol: Number(e.target.value) })}
                    className="daw-range w-28" />
                </label>
                <label className="flex items-center gap-2">Pan
                  <input type="range" min={-1} max={1} step={0.05} value={ch.pan}
                    onChange={(e) => updateChannel(ch.id, { pan: Number(e.target.value) })}
                    className="daw-range w-24" />
                  <span>{ch.pan === 0 ? "C" : ch.pan < 0 ? `E${Math.round(-ch.pan * 100)}` : `D${Math.round(ch.pan * 100)}`}</span>
                </label>
                <span>Mixer tem EQ, reverb, delay e distorção por canal.</span>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   PLAYLIST
============================================================ */

function Playlist({ project, mutate, onSelectPattern }: {
  project: Project; mutate: Mutate; onSelectPattern: (id: string) => void;
}) {
  const bars = project.bars;
  const toggle = (patternId: string, bar: number) =>
    mutate((p) => {
      if (!p.playlist[patternId]) p.playlist[patternId] = emptyBars();
      p.playlist[patternId][bar] = !p.playlist[patternId][bar];
      return p;
    });

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-xs" style={{ color: FL.dim }}>
        <label className="flex items-center gap-2">
          Compassos
          <input type="range" min={2} max={32} step={1} value={bars}
            onChange={(e) => mutate((p) => ({ ...p, bars: Number(e.target.value) }))}
            className="daw-range w-32" />
          <span className="font-bold" style={{ color: FL.text }}>{bars}</span>
        </label>
        <button onClick={() => mutate((p) => ({ ...p, songMode: !p.songMode }), true)}
          className="rounded-full px-3.5 py-2 font-extrabold"
          style={project.songMode
            ? { background: "linear-gradient(180deg,#ffb03a,#f07d1a)", color: "#2a1503",
                boxShadow: "0 4px 14px rgba(240,125,26,.45), inset 0 1px 0 rgba(255,255,255,.55)" }
            : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
          {project.songMode ? "Tocando a SONG inteira" : "Tocando só o PATTERN — toque pra Song"}
        </button>
        <span>Toque numa célula pra ligar/desligar o pattern naquele compasso.</span>
      </div>

      <div className="daw-scroll overflow-x-auto rounded-2xl"
        style={{ background: "linear-gradient(180deg,#26262f,#1c1c23)",
          border: `1px solid ${FL.border}`,
          boxShadow: "inset 0 1px 0 rgba(255,255,255,.07), 0 14px 30px rgba(0,0,0,.35)" }}>
        <div className="p-2.5" style={{ minWidth: 220 + bars * 46 }}>
          <div className="relative mb-1 flex gap-1 pl-[212px]">
            {Array.from({ length: bars }, (_, b) => (
              <div key={b} className="relative flex-1 pb-1.5 text-center text-[10px] font-extrabold"
                style={{ color: b % 4 === 0 ? FL.accent : "#6d6d7d" }}>
                {b + 1}
                <span data-ph-bar={b} className="pointer-events-none absolute inset-x-1 bottom-0 h-[3px] rounded-full"
                  style={{ background: FL.green, opacity: 0, transition: "opacity 60ms",
                    boxShadow: `0 0 8px ${FL.green}` }} />
              </div>
            ))}
          </div>
          {project.patterns.map((pat) => (
            <div key={pat.id} className="flex items-center gap-1 py-0.5">
              <button onClick={() => onSelectPattern(pat.id)}
                className="h-11 w-[204px] shrink-0 truncate rounded-lg px-3 text-left text-[13px] font-extrabold"
                style={pat.id === project.currentPatternId
                  ? { background: grad(pat.color), color: "#17171d",
                      boxShadow: `0 4px 14px ${pat.color}55, inset 0 1px 0 rgba(255,255,255,.55)` }
                  : { background: `linear-gradient(180deg, ${pat.color}2e, ${pat.color}12)`,
                      color: FL.text, border: `1px solid ${pat.color}44` }}>
                {pat.name}
              </button>
              {Array.from({ length: bars }, (_, b) => {
                const on = !!project.playlist[pat.id]?.[b];
                return (
                  <button key={b} onClick={() => toggle(pat.id, b)}
                    title={`${pat.name} · compasso ${b + 1}`}
                    className="relative h-11 flex-1 overflow-hidden rounded-[9px]"
                    style={{
                      background: on
                        ? `linear-gradient(180deg, ${pat.color} 0%, ${pat.color}c9 60%, ${pat.color}8c 100%)`
                        : b % 4 === 0
                          ? "linear-gradient(180deg,#33333f,#292933)"
                          : "linear-gradient(180deg,#2c2c36,#23232b)",
                      border: on ? `1px solid ${pat.color}` : "1px solid rgba(255,255,255,.05)",
                      boxShadow: on
                        ? `0 0 12px ${pat.color}55, inset 0 1px 0 rgba(255,255,255,.5), inset 0 -4px 7px rgba(0,0,0,.3)`
                        : "inset 0 2px 5px rgba(0,0,0,.4)",
                    }}>
                    {on && (
                      <span className="pointer-events-none absolute inset-x-1 top-1 truncate text-left text-[9px] font-extrabold tracking-wide"
                        style={{ color: "rgba(20,20,26,.75)" }}>
                        {pat.name}
                      </span>
                    )}
                    <span data-ph-bar={b}
                      className="pointer-events-none absolute inset-0 rounded-[9px]"
                      style={{ opacity: 0, transition: "opacity 60ms",
                        background: "linear-gradient(180deg,rgba(140,255,170,.35),rgba(79,227,122,.14))",
                        boxShadow: "inset 0 0 0 2px rgba(140,255,170,.85)" }} />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   PIANO ROLL
============================================================ */

const PR_TOP = 84; // C6
const PR_BOTTOM = 36; // C2
const ROW_H = 20;

function PianoRoll({ project, pattern, channel, mutate, onSelectChannel, onPreview }: {
  project: Project; pattern: Pattern; channel: Channel; mutate: Mutate;
  onSelectChannel: (id: string) => void; onPreview: (midi: number) => void;
}) {
  const [noteLen, setNoteLen] = useState(2);
  const [rootPc, setRootPc] = useState(0); // tônica (C)
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: "paint" | "erase" | "resize";
    noteKey?: string;
    lastCell?: string;
  } | null>(null);

  const notes = pattern.notes[channel.id] ?? [];
  const rows = useMemo(
    () => Array.from({ length: PR_TOP - PR_BOTTOM + 1 }, (_, i) => PR_TOP - i), []);

  useEffect(() => {
    // rola até a região do C4 ao abrir/trocar de canal
    const el = scrollRef.current;
    if (el) el.scrollTop = (PR_TOP - 72) * ROW_H;
  }, [channel.id]);

  const applyNotes = useCallback((fn: (list: Pattern["notes"][string]) => Pattern["notes"][string]) => {
    mutate((p) => {
      const pat = p.patterns.find((x) => x.id === p.currentPatternId);
      if (pat) pat.notes[channel.id] = fn(pat.notes[channel.id] ?? []);
      return p;
    });
  }, [mutate, channel.id]);

  const cellFromEvent = (e: React.PointerEvent) => {
    const grid = gridRef.current;
    if (!grid) return null;
    const rect = grid.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const step = clamp(Math.floor((x / rect.width) * STEPS), 0, STEPS - 1);
    const row = clamp(Math.floor(y / ROW_H), 0, rows.length - 1);
    return { step, midi: rows[row], x, cellW: rect.width / STEPS };
  };

  const noteAt = (step: number, midi: number) =>
    notes.find((n) => n.midi === midi && step >= n.step && step < n.step + n.len);

  const onPointerDown = (e: React.PointerEvent) => {
    const cell = cellFromEvent(e);
    if (!cell) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const existing = noteAt(cell.step, cell.midi);
    if (existing) {
      const noteRightX = (existing.step + existing.len) * cell.cellW;
      if (cell.x > noteRightX - 14) {
        dragRef.current = { mode: "resize", noteKey: `${existing.step}:${existing.midi}` };
        return;
      }
      dragRef.current = { mode: "erase", lastCell: `${cell.step}:${cell.midi}` };
      applyNotes((list) => list.filter((n) => n !== existing &&
        !(n.step === existing.step && n.midi === existing.midi)));
    } else {
      dragRef.current = { mode: "paint", lastCell: `${cell.step}:${cell.midi}` };
      applyNotes((list) => [...list, { step: cell.step, midi: cell.midi, len: noteLen, vel: 0.9 }]);
      onPreview(cell.midi);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const cell = cellFromEvent(e);
    if (!cell) return;
    if (drag.mode === "resize" && drag.noteKey) {
      const [startStep, midi] = drag.noteKey.split(":").map(Number);
      const newLen = clamp(cell.step - startStep + 1, 1, STEPS - startStep);
      applyNotes((list) => list.map((n) =>
        n.step === startStep && n.midi === midi ? { ...n, len: newLen } : n));
      setNoteLen(newLen);
      return;
    }
    const key = `${cell.step}:${cell.midi}`;
    if (key === drag.lastCell) return;
    drag.lastCell = key;
    if (drag.mode === "paint") {
      if (!noteAt(cell.step, cell.midi)) {
        applyNotes((list) => [...list, { step: cell.step, midi: cell.midi, len: noteLen, vel: 0.9 }]);
        onPreview(cell.midi);
      }
    } else if (drag.mode === "erase") {
      const existing = noteAt(cell.step, cell.midi);
      if (existing) {
        applyNotes((list) => list.filter((n) =>
          !(n.step === existing.step && n.midi === existing.midi)));
      }
    }
  };

  const endDrag = () => { dragRef.current = null; };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: FL.dim }}>
        <span className="font-bold" style={{ color: FL.text }}>Canal:</span>
        <div className="daw-scroll flex max-w-full gap-1 overflow-x-auto">
          {project.channels.filter((c) => MELODIC.includes(c.kind)).map((c) => (
            <button key={c.id} onClick={() => onSelectChannel(c.id)}
              className="shrink-0 rounded-full px-3.5 py-2 font-extrabold"
              style={c.id === channel.id
                ? { background: grad(c.color), color: "#17171d",
                    boxShadow: `0 4px 14px ${c.color}55, inset 0 1px 0 rgba(255,255,255,.55)` }
                : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}`,
                    boxShadow: `inset 3px 0 0 ${c.color}` }}>
              {c.name}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5">
          Duração
          <button onClick={() => setNoteLen(clamp(noteLen - 1, 1, 16))}
            className="h-8 w-8 rounded-lg text-base font-extrabold"
            style={{ background: panelBg, color: FL.text, border: `1px solid ${FL.border}` }}>−</button>
          <span className="w-14 text-center font-bold" style={{ color: FL.accent }}>
            {noteLen} passo{noteLen > 1 ? "s" : ""}
          </span>
          <button onClick={() => setNoteLen(clamp(noteLen + 1, 1, 16))}
            className="h-8 w-8 rounded-lg text-base font-extrabold"
            style={{ background: panelBg, color: FL.text, border: `1px solid ${FL.border}` }}>+</button>
        </label>
        <label className="flex items-center gap-1.5">
          Tônica
          <select value={rootPc} onChange={(e) => setRootPc(Number(e.target.value))}
            className="rounded-lg px-2 py-2 font-bold outline-none"
            style={{ background: panelBg, color: FL.text, border: `1px solid ${FL.border}` }}>
            {["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].map((n, i) => (
              <option key={n} value={i}>{n}</option>
            ))}
          </select>
        </label>
        <button onClick={() => applyNotes(() => [])}
          className="rounded-lg px-3 py-2 font-bold"
          style={{ background: panelBg, color: FL.red, border: `1px solid ${FL.border}` }}>
          Limpar notas
        </button>
        <span className="hidden lg:inline">Arraste pra desenhar · arraste a ponta da nota pra alongar · toque numa nota pra apagar.</span>
      </div>

      <div className="overflow-hidden rounded-2xl"
        style={{ background: "linear-gradient(180deg,#26262f,#1a1a21)",
          border: `1px solid ${FL.border}`,
          boxShadow: "inset 0 1px 0 rgba(255,255,255,.07), 0 14px 30px rgba(0,0,0,.35)" }}>
        {/* régua */}
        <div className="relative flex" style={{ paddingLeft: 56 }}>
          {Array.from({ length: STEPS }, (_, s) => (
            <div key={s} className="relative flex-1 py-1.5 text-center text-[10px] font-extrabold"
              style={{ color: s % 4 === 0 ? FL.accent : "#6d6d7d",
                background: Math.floor(s / 4) % 2
                  ? "linear-gradient(180deg,#33333f,#2a2a34)"
                  : "linear-gradient(180deg,#2c2c36,#24242d)" }}>
              {s + 1}
              <span data-ph-col={s} className="pointer-events-none absolute inset-x-1 bottom-0.5 h-[3px] rounded-full"
                style={{ background: FL.green, opacity: 0, transition: "opacity 60ms",
                  boxShadow: `0 0 8px ${FL.green}` }} />
            </div>
          ))}
        </div>

        <div ref={scrollRef} className="daw-scroll relative max-h-[420px] overflow-y-auto">
          <div className="relative flex" style={{ height: rows.length * ROW_H }}>
            {/* teclado lateral */}
            <div className="sticky left-0 z-10 w-14 shrink-0"
              style={{ background: "#1b1b21", boxShadow: "4px 0 10px rgba(0,0,0,.45)" }}>
              {rows.map((midi) => {
                const black = isBlackKey(midi);
                const isRoot = midi % 12 === rootPc;
                return (
                  <button key={midi} onPointerDown={() => onPreview(midi)}
                    className="flex w-full items-center justify-end pr-1.5 text-[9px] font-bold"
                    style={{
                      height: ROW_H,
                      width: black ? "68%" : "100%",
                      background: black
                        ? "linear-gradient(90deg,#3a3a44,#101014 70%)"
                        : "linear-gradient(90deg,#ffffff,#e3e3ea 75%,#c9c9d4)",
                      color: black ? "#9a9aa8" : "#33333c",
                      borderBottom: "1px solid rgba(0,0,0,.3)",
                      borderRadius: black ? "0 4px 4px 0" : "0 3px 3px 0",
                      boxShadow: isRoot
                        ? `inset -5px 0 0 ${FL.accent}, 2px 1px 4px rgba(0,0,0,.4)`
                        : "2px 1px 3px rgba(0,0,0,.35)",
                    }}>
                    {midi % 12 === 0 ? midiName(midi) : ""}
                  </button>
                );
              })}
            </div>

            {/* grade */}
            <div ref={gridRef} className="relative flex-1 touch-none"
              onPointerDown={onPointerDown} onPointerMove={onPointerMove}
              onPointerUp={endDrag} onPointerCancel={endDrag}>
              {rows.map((midi) => (
                <div key={midi} className="absolute inset-x-0"
                  style={{
                    top: (PR_TOP - midi) * ROW_H, height: ROW_H,
                    background: midi % 12 === rootPc
                      ? `linear-gradient(90deg, ${channel.color}30, ${channel.color}14)`
                      : isBlackKey(midi) ? "rgba(0,0,0,.34)" : "rgba(255,255,255,.022)",
                    borderBottom: midi % 12 === 0
                      ? "1px solid rgba(255,255,255,.18)" : "1px solid rgba(255,255,255,.045)",
                  }} />
              ))}
              {Array.from({ length: 4 }, (_, g) => (
                <div key={`g${g}`} className="absolute top-0 bottom-0"
                  style={{ left: `${g * 25}%`, width: "25%",
                    background: g % 2 ? "rgba(255,255,255,.018)" : "transparent" }} />
              ))}
              {Array.from({ length: STEPS + 1 }, (_, s) => (
                <div key={s} className="absolute top-0 bottom-0"
                  style={{
                    left: `${(s / STEPS) * 100}%`, width: s % 4 === 0 ? 2 : 1,
                    background: s % 4 === 0 ? "rgba(255,255,255,.20)" : "rgba(255,255,255,.055)",
                  }} />
              ))}
              {/* playhead */}
              <div data-ph-line className="pointer-events-none absolute top-0 bottom-0 left-0 z-20"
                style={{ width: `${100 / STEPS}%`, opacity: 0,
                  background: "linear-gradient(90deg,rgba(79,227,122,.30),rgba(79,227,122,.08))",
                  borderLeft: `2px solid ${FL.green}`,
                  boxShadow: `-2px 0 14px rgba(79,227,122,.55)` }} />
              {/* notas */}
              {notes.map((n) => (
                <div key={`${n.step}:${n.midi}`}
                  className="absolute z-10 overflow-hidden rounded-[6px]"
                  style={{
                    left: `calc(${(n.step / STEPS) * 100}% + 1px)`,
                    width: `calc(${(n.len / STEPS) * 100}% - 2px)`,
                    top: (PR_TOP - n.midi) * ROW_H + 1.5,
                    height: ROW_H - 3,
                    background: `linear-gradient(180deg, ${channel.color} 0%, ${channel.color}d9 55%, ${channel.color}94 100%)`,
                    border: `1px solid ${channel.color}`,
                    boxShadow: `0 0 10px ${channel.color}66, inset 0 1px 0 rgba(255,255,255,.6), inset 0 -3px 5px rgba(0,0,0,.3)`,
                  }}>
                  {n.len >= 2 && (
                    <span className="pointer-events-none absolute inset-y-0 left-1.5 flex items-center text-[9px] font-extrabold"
                      style={{ color: "rgba(20,20,26,.8)" }}>
                      {midiName(n.midi)}
                    </span>
                  )}
                  <span className="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize"
                    style={{ background: "linear-gradient(90deg,transparent,rgba(0,0,0,.35))" }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   MIXER
============================================================ */

function Mixer({ project, mutate, engineRef, ensureEngine }: {
  project: Project; mutate: Mutate;
  engineRef: React.RefObject<DawEngine | null>;
  ensureEngine: () => Promise<DawEngine>;
}) {
  // medidores via rAF + DOM direto, sem re-render
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const engine = engineRef.current;
      document.querySelectorAll<HTMLElement>("[data-meter]").forEach((el) => {
        const id = el.dataset.meter!;
        const level = !engine ? 0
          : id === "master" ? Number(engine.masterMeter.getValue())
          : Number(engine.voices.get(id)?.meter.getValue() ?? 0);
        const v = Number.isFinite(level) ? clamp(level, 0, 1) : 0;
        el.style.transform = `scaleX(${v})`;
        el.style.background = v > 0.92 ? FL.red : v > 0.7 ? FL.accent : FL.green;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [engineRef]);

  const updateChannel = (id: string, patch: Partial<Channel>) =>
    mutate((p) => {
      const c = p.channels.find((x) => x.id === id);
      if (c) Object.assign(c, patch);
      return p;
    });

  const updateFx = (id: string, patch: Partial<Channel["fx"]>) =>
    mutate((p) => {
      const c = p.channels.find((x) => x.id === id);
      if (c) c.fx = { ...c.fx, ...patch };
      return p;
    });

  return (
    <div>
      <p className="mb-2 text-xs" style={{ color: FL.dim }}>
        <Headphones className="mr-1 inline h-3.5 w-3.5" />
        Fader, pan, EQ, distorção, delay e reverb por canal. Master com compressor + limiter.
        Toque no play pra ver os medidores.
      </p>
      <div className="daw-scroll daw-fade-x flex gap-2.5 overflow-x-auto px-2 pb-2.5 pt-1">
        {project.channels.map((ch) => (
          <div key={ch.id} className="w-[140px] shrink-0 rounded-2xl p-2.5"
            style={{ background: "linear-gradient(180deg,#2b2b35,#1f1f27)",
              border: `1px solid ${FL.border}`,
              boxShadow: `inset 0 3px 0 ${ch.color}, inset 0 1px 0 rgba(255,255,255,.07), 0 12px 24px rgba(0,0,0,.35)` }}>
            <div className="truncate rounded-lg px-2 py-1.5 text-center text-xs font-extrabold"
              title={ch.name}
              style={{ background: `linear-gradient(180deg, ${ch.color}33, ${ch.color}14)`,
                border: `1px solid ${ch.color}44` }}>{ch.name}</div>
            <div className="relative mt-2 h-2.5 overflow-hidden rounded-full"
              style={{ background: insetBg, boxShadow: "inset 0 1px 4px rgba(0,0,0,.8)" }}>
              <div data-meter={ch.id} className="h-full w-full origin-left rounded-full"
                style={{ transform: "scaleX(0)", background: FL.green,
                  boxShadow: "0 0 8px rgba(79,227,122,.7)" }} />
              <div className="daw-meter-seg pointer-events-none absolute inset-0" />
            </div>
            <Fader value={ch.vol} max={1.25} color={ch.color}
              onChange={(v) => updateChannel(ch.id, { vol: v })} />
            <div className="daw-led text-center text-[11px] font-bold" style={{ color: ch.color }}>
              {Math.round(ch.vol * 100)}%
            </div>
            <label className="mt-1 block text-[10px]" style={{ color: FL.dim }}>
              Pan
              <input type="range" min={-1} max={1} step={0.05} value={ch.pan}
                onChange={(e) => updateChannel(ch.id, { pan: Number(e.target.value) })}
                className="daw-range w-full" />
            </label>
            <div className="mt-1 flex gap-1">
              <button onClick={() => updateChannel(ch.id, { mute: !ch.mute })}
                className="flex-1 rounded-lg py-1.5 text-[10px] font-extrabold tracking-wider"
                style={ch.mute
                  ? { background: "linear-gradient(180deg,#ff7a70,#e83a30)", color: "#fff",
                      boxShadow: "0 0 12px rgba(255,95,87,.6)" }
                  : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
                MUTE
              </button>
              <button onClick={() => updateChannel(ch.id, { solo: !ch.solo })}
                className="flex-1 rounded-lg py-1.5 text-[10px] font-extrabold tracking-wider"
                style={ch.solo
                  ? { background: "linear-gradient(180deg,#8dffab,#35d465)", color: "#0e2412",
                      boxShadow: "0 0 12px rgba(79,227,122,.6)" }
                  : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
                SOLO
              </button>
            </div>

            <div className="mt-2 space-y-1.5 border-t pt-2" style={{ borderColor: FL.line }}>
              <FxToggle label="EQ" on={ch.fx.eqOn}
                onToggle={() => updateFx(ch.id, { eqOn: !ch.fx.eqOn })} />
              {ch.fx.eqOn && (
                <>
                  <FxSlider label="Grave" value={(ch.fx.eqLow + 12) / 24}
                    onChange={(v) => updateFx(ch.id, { eqLow: v * 24 - 12 })} />
                  <FxSlider label="Agudo" value={(ch.fx.eqHigh + 12) / 24}
                    onChange={(v) => updateFx(ch.id, { eqHigh: v * 24 - 12 })} />
                </>
              )}
              <FxToggle label="Distorção" on={ch.fx.distOn}
                onToggle={() => updateFx(ch.id, { distOn: !ch.fx.distOn })} />
              {ch.fx.distOn && (
                <FxSlider label="Força" value={ch.fx.dist}
                  onChange={(v) => updateFx(ch.id, { dist: v })} />
              )}
              <FxToggle label="Delay" on={ch.fx.delayOn}
                onToggle={() => { void ensureEngine(); updateFx(ch.id, { delayOn: !ch.fx.delayOn }); }} />
              {ch.fx.delayOn && (
                <FxSlider label="Eco" value={ch.fx.delay}
                  onChange={(v) => updateFx(ch.id, { delay: v })} />
              )}
              <FxToggle label="Reverb" on={ch.fx.reverbOn}
                onToggle={() => { void ensureEngine(); updateFx(ch.id, { reverbOn: !ch.fx.reverbOn }); }} />
              {ch.fx.reverbOn && (
                <FxSlider label="Sala" value={ch.fx.reverb}
                  onChange={(v) => updateFx(ch.id, { reverb: v })} />
              )}
            </div>
          </div>
        ))}

        {/* master */}
        <div className="w-[148px] shrink-0 rounded-2xl p-2.5"
          style={{ background: "linear-gradient(180deg,#33291a,#241c11)",
            border: "1px solid rgba(255,160,46,.4)",
            boxShadow: `inset 0 3px 0 ${FL.accent}, 0 0 24px rgba(255,160,46,.18), 0 12px 24px rgba(0,0,0,.4)` }}>
          <div className="rounded-lg px-2 py-1.5 text-center text-xs font-extrabold tracking-[.2em]"
            style={{ color: "#ffb03a", background: "rgba(255,160,46,.12)",
              border: "1px solid rgba(255,160,46,.35)" }}>MASTER</div>
          <div className="relative mt-2 h-2.5 overflow-hidden rounded-full"
            style={{ background: insetBg, boxShadow: "inset 0 1px 4px rgba(0,0,0,.8)" }}>
            <div data-meter="master" className="h-full w-full origin-left rounded-full"
              style={{ transform: "scaleX(0)", background: FL.green,
                boxShadow: "0 0 8px rgba(79,227,122,.7)" }} />
            <div className="daw-meter-seg pointer-events-none absolute inset-0" />
          </div>
          <Fader value={project.master} max={1} color={FL.accent}
            onChange={(v) => mutate((p) => ({ ...p, master: v }))} />
          <div className="daw-led text-center text-[11px] font-bold" style={{ color: "#ffb03a" }}>
            {Math.round(project.master * 100)}%
          </div>
          <p className="mt-2 text-center text-[10px] leading-relaxed" style={{ color: FL.dim }}>
            Compressor + limiter ligados, pra não estourar o som.
          </p>
        </div>
      </div>
    </div>
  );
}

function FxToggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} aria-pressed={on}
      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold"
      style={on
        ? { background: "linear-gradient(180deg,#ffb03a,#f07d1a)", color: "#2a1503",
            boxShadow: "0 3px 10px rgba(240,125,26,.45), inset 0 1px 0 rgba(255,255,255,.55)" }
        : { background: panelBg, color: FL.dim, border: `1px solid ${FL.border}` }}>
      {label}
      <span className="flex items-center gap-1.5 text-[9px] tracking-widest">
        <span className="h-2 w-2 rounded-full"
          style={{ background: on ? "#2a1503" : "#55555f",
            boxShadow: on ? "0 0 6px rgba(42,21,3,.8)" : "inset 0 1px 2px rgba(0,0,0,.6)" }} />
        {on ? "ON" : "OFF"}
      </span>
    </button>
  );
}

function FxSlider({ label, value, onChange }: {
  label: string; value: number; onChange: (v: number) => void;
}) {
  return (
    <label className="block text-[10px]" style={{ color: FL.dim }}>
      {label}
      <input type="range" min={0} max={1} step={0.01} value={clamp(value, 0, 1)}
        onChange={(e) => onChange(Number(e.target.value))} className="daw-range w-full" />
    </label>
  );
}

/** Fader vertical com arrasto (toque e mouse). */
function Fader({ value, max, color, onChange }: {
  value: number; max: number; color: string; onChange: (v: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const setFromEvent = (e: React.PointerEvent) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
    onChange(Math.round(ratio * max * 100) / 100);
  };
  const ratio = clamp(value / max, 0, 1);
  return (
    <div ref={ref} className="relative mx-auto mt-2.5 h-36 w-12 cursor-pointer touch-none rounded-xl"
      style={{ background: insetBg, border: `1px solid ${FL.border}`,
        boxShadow: "inset 0 3px 10px rgba(0,0,0,.65)" }}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setFromEvent(e);
      }}
      onPointerMove={(e) => { if (e.buttons > 0) setFromEvent(e); }}>
      {[0, 25, 50, 75, 100].map((t) => (
        <span key={t} className="absolute left-1.5 h-px w-2"
          style={{ bottom: `${t}%`, background: "rgba(255,255,255,.28)" }} />
      ))}
      {[0, 25, 50, 75, 100].map((t) => (
        <span key={`r${t}`} className="absolute right-1.5 h-px w-2"
          style={{ bottom: `${t}%`, background: "rgba(255,255,255,.28)" }} />
      ))}
      <div className="absolute left-1/2 top-2 bottom-2 w-[6px] -translate-x-1/2 rounded-full"
        style={{ background: "rgba(0,0,0,.75)", boxShadow: "inset 0 1px 3px rgba(0,0,0,.9)" }} />
      <div className="absolute left-1/2 bottom-2 w-[6px] -translate-x-1/2 rounded-full"
        style={{ height: `calc(${ratio * 100}% - ${ratio * 16}px)`,
          background: `linear-gradient(180deg, ${color}, ${color}88)`,
          boxShadow: `0 0 10px ${color}88` }} />
      <div className="absolute inset-x-1 h-5 rounded-md"
        style={{
          bottom: `calc(${ratio * 100}% - ${ratio * 20}px)`,
          background: "linear-gradient(180deg,#5a5a68 0%,#3a3a45 45%,#26262f 55%,#454552 100%)",
          border: "1px solid rgba(0,0,0,.65)",
          boxShadow: "0 4px 10px rgba(0,0,0,.65), inset 0 1px 0 rgba(255,255,255,.35)",
        }}>
        <span className="absolute inset-x-1 top-1/2 h-[3px] -translate-y-1/2 rounded-full"
          style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      </div>
    </div>
  );
}
