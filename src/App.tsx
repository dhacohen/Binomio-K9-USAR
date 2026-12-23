/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { BriefingOverlay } from './components/BriefingOverlay';
import { DebriefOverlay } from './components/DebriefOverlay';
import { BriefScene } from './components/BriefScene';
import { HandlerPhone } from './components/HandlerPhone';
import { RadioDialog } from './components/RadioDialog';
import { LevelResult } from './components/LevelResult';
import { LevelsPanel } from './components/LevelsPanel';
import { MissionHUD } from './components/MissionHUD';
import { judge, LevelId, LevelProgress, LevelRun, loadLevels, planLevel, saveLevels } from './game/levels';
import { getDeploymentZones, SCENARIO_LIST, SCENARIOS, UI_TEXT } from './game/data';
import { GraphicsQuality, SARGameEngine, savedQuality, saveQuality } from './game/engine';
import { BreedId, HudSnapshot, K9Command, Language, MissionDebrief, ScenarioId, UsarTeamLevel, WeatherId } from './game/types';
import { preloadPeople } from './game/people';

const STORAGE_KEY = 'binomio_k9_usar_records_v1';

type RecordsMap = Partial<Record<ScenarioId, number>>;

function loadRecords(): RecordsMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as RecordsMap) : {};
  } catch {
    return {};
  }
}

function saveRecord(scenarioId: ScenarioId, score: number): RecordsMap {
  const prev = loadRecords();
  const next: RecordsMap = { ...prev, [scenarioId]: Math.max(prev[scenarioId] ?? 0, score) };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SARGameEngine | null>(null);

  const [language, setLanguage] = useState<Language>('es');
  const [scenarioId, setScenarioId] = useState<ScenarioId>('hatay');
  const [breedId, setBreedId] = useState<BreedId>('malinois');
  const [teamLevel, setTeamLevel] = useState<UsarTeamLevel>('heavy');
  const [deploymentZoneId, setDeploymentZoneId] = useState<string>('boo');
  const [weatherId, setWeatherId] = useState<WeatherId>('clear_dust');
  const [dynamicWeather, setDynamicWeather] = useState(true);
  const [quality, setQuality] = useState<GraphicsQuality>(() => savedQuality());
  const [muted, setMuted] = useState(false);
  /** What the menu shows now, for a renderer rebuilt with another graphics setting. */
  const chosen = useRef<(e: SARGameEngine) => void>(() => undefined);
  const [dockOpen, setDockOpen] = useState(true);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [debrief, setDebrief] = useState<MissionDebrief | null>(null);
  const [records, setRecords] = useState<RecordsMap>(() => loadRecords());
  const [contextLost, setContextLost] = useState(false);
  const [menuTab, setMenuTab] = useState<'levels' | 'free'>('levels');
  const [progress, setProgress] = useState<LevelProgress>(() => loadLevels());
  /** The level on screen; kept in a ref too because the engine reports back outside of React. */
  const [run, setRunState] = useState<LevelRun | null>(null);
  const runRef = useRef<LevelRun | null>(null);
  const setRun = (r: LevelRun | null) => { runRef.current = r; setRunState(r); };

  chosen.current = (e) => {
    e.setLanguage(language);
    if (scenarioId !== 'hatay') e.setScenario(scenarioId);
    if (breedId !== 'malinois') e.setBreed(breedId);
    if (teamLevel !== 'heavy') e.setTeamLevel(teamLevel);
    e.setDeploymentZone(deploymentZoneId);
    e.setWeather(weatherId);
    e.setDynamicWeather(dynamicWeather);
    e.setMuted(muted);
  };
  const firstEngine = useRef(true);
  useEffect(() => { preloadPeople(); }, []);
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new SARGameEngine(container, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onMissionComplete: (report) => {
        const cur = runRef.current;
        if (cur && report.search) {
          const next: LevelRun = { ...cur, results: [...cur.results, report.search] };
          setRun(next);
          const done = next.results.length >= next.plans.length, passed = done && judge(next.level, next.results, 'es').passed;
          setProgress((p) => {
            const q: LevelProgress = { passed: passed ? { ...p.passed, [next.level]: new Date().toISOString() } : p.passed, run: done ? null : next };
            saveLevels(q);
            return q;
          });
          return;
        }
        setRecords(saveRecord(report.scenarioId, report.overallScore));
        setDebrief(report);
      },
      onContextLost: () => {
        setContextLost(true);
      },
    }, quality);
    engineRef.current = engine;
    if (!firstEngine.current) chosen.current(engine);
    firstEngine.current = false;

    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyH') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);

    return () => {
      window.removeEventListener('keydown', handleGlobalKey);
      engine.dispose();
      engineRef.current = null;
    };
  }, [quality]);

  const handleLanguageChange = (lang: Language) => {
    setLanguage(lang);
    engineRef.current?.setLanguage(lang);
  };

  const handleScenarioChange = (id: ScenarioId) => {
    setScenarioId(id);
    const sc = SCENARIOS[id];
    if (sc) {
      setWeatherId(sc.defaultWeather);
      setTeamLevel(sc.recommendedTeamLevel);
      setDeploymentZoneId(getDeploymentZones(sc)[0].id);
    }
    engineRef.current?.setScenario(id);
  };

  const handleBreedChange = (id: BreedId) => {
    setBreedId(id);
    engineRef.current?.setBreed(id);
  };

  const handleTeamLevelChange = (level: UsarTeamLevel) => {
    setTeamLevel(level);
    engineRef.current?.setTeamLevel(level);
  };

  const handleDeploymentZoneChange = (zoneId: string) => {
    setDeploymentZoneId(zoneId);
    engineRef.current?.setDeploymentZone(zoneId);
  };

  const handleWeatherChange = (id: WeatherId) => {
    setWeatherId(id);
    engineRef.current?.setWeather(id);
  };

  const handleDynamicWeatherChange = (enabled: boolean) => {
    setDynamicWeather(enabled);
    engineRef.current?.setDynamicWeather(enabled);
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    engineRef.current?.setMuted(next);
  };

  const handleStart = () => {
    setDebrief(null);
    const cur = runRef.current;
    if (cur) { startSearch(cur); return; }
    engineRef.current?.startMission();
  };

  /** Plays the next search of a level; the dog brings its tiredness when two run back to back. */
  const startSearch = (r: LevelRun) => {
    const engine = engineRef.current, plan = r.plans[r.results.length], last = r.results[r.results.length - 1];
    if (!engine || !plan) return;
    setRun(r);
    engine.setStage(plan, last ? { stamina: last.stamina, heat: last.heat } : null);
    engine.startMission();
  };

  const startLevel = (id: LevelId) => startSearch({ level: id, plans: planLevel(id), results: [] });

  const leaveLevel = () => {
    setRun(null);
    const engine = engineRef.current;
    if (!engine) return;
    engine.setStage(null);
    engine.returnToBriefing();
    engine.showScenario(scenarioId, weatherId, dynamicWeather);
    engine.setTeamLevel(teamLevel);
    engine.setDeploymentZone(deploymentZoneId);
  };

  const handleCommand = (cmd: K9Command) => {
    engineRef.current?.issueCommand(cmd);
  };

  const handleNextScenario = () => {
    const idx = SCENARIO_LIST.findIndex((s) => s.id === scenarioId);
    const next = SCENARIO_LIST[(idx + 1) % SCENARIO_LIST.length];
    setScenarioId(next.id);
    setWeatherId(next.defaultWeather);
    setTeamLevel(next.recommendedTeamLevel);
    setDeploymentZoneId(getDeploymentZones(next)[0].id);
    setDebrief(null);
    engineRef.current?.setScenario(next.id);
    engineRef.current?.startMission();
  };

  const txt = UI_TEXT[language];
  const phase = hud?.phase ?? 'briefing';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0b0d10]">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Subtle zero-blur cinematic lens vignette for tactical camera framing */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0)_58%,rgba(6,9,12,0.38)_100%)]" />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d10] p-6 text-center">
          <div className="max-w-sm rounded border border-white/15 bg-[#12161c] p-5">
            <h2 className="font-display text-xl font-bold text-white mb-2">WebGL</h2>
            <p className="text-xs text-stone-300">
              {language === 'es'
                ? 'El contexto gráfico se interrumpió. Recargue la página para continuar.'
                : 'Graphics context was lost. Please reload the page to continue.'}
            </p>
          </div>
        </div>
      )}

      {phase === 'briefing' && (
        <BriefingOverlay
          language={language}
          scenarioId={scenarioId}
          breedId={breedId}
          teamLevel={teamLevel}
          deploymentZoneId={deploymentZoneId}
          weatherId={weatherId}
          dynamicWeather={dynamicWeather}
          muted={muted}
          onLanguageChange={handleLanguageChange}
          onScenarioChange={handleScenarioChange}
          onBreedChange={handleBreedChange}
          onTeamLevelChange={handleTeamLevelChange}
          onDeploymentZoneChange={handleDeploymentZoneChange}
          onWeatherChange={handleWeatherChange}
          onDynamicWeatherChange={handleDynamicWeatherChange}
          onToggleMute={handleToggleMute}
          onStart={handleStart}
          tab={menuTab}
          onTab={setMenuTab}
          quality={quality}
          onQuality={(q) => { saveQuality(q); setQuality(q); }}
          levels={<LevelsPanel language={language} progress={progress} breedId={breedId} onBreed={handleBreedChange} onStart={startLevel} onResume={() => progress.run && startSearch(progress.run)} />}
        />
      )}

      {(phase === 'playing' || phase === 'paused') && hud && !hud.panel && (!hud.brief || hud.brief.stage === 'walk') && (
        <MissionHUD
          language={language}
          hud={hud}
          dockOpen={dockOpen}
          onToggleDock={() => setDockOpen((p) => !p)}
          onCommand={handleCommand}
          onView={(v) => engineRef.current?.setView(v)}
          onToggleIr={() => engineRef.current?.toggleK9CamIr()}
          onToggleHeadlamp={() => engineRef.current?.toggleHeadlamp()}
          onWindCheck={() => engineRef.current?.triggerWindCheck()}
          onMarkVoid={() => engineRef.current?.tryMarkNearbyVoid()}
          onIcsSupport={() => engineRef.current?.triggerIcsSupport()}
          onCycleWeather={() => {
            engineRef.current?.cycleWeather();
          }}
          onPause={() => engineRef.current?.setPaused(true)}
          onVirtualMove={(sx, fy) => engineRef.current?.setVirtualMove(sx, fy)}
          onTouchSprint={(s) => engineRef.current?.setTouchSprint(s)}
          onRotateLook={(dx, dy) => engineRef.current?.rotateLookBy(dx, dy)}
          onToggleCrouch={() => engineRef.current?.toggleCrouch()}
          onContextAction={() => engineRef.current?.triggerContextAction()}
          onDeny={() => engineRef.current?.denyAlert()}
          onPhone={() => engineRef.current?.openPhone('orders')}
          onDrone={() => engineRef.current?.toggleDrone()}
          onClimb={(v) => engineRef.current?.setClimb(v)}
        />
      )}

      {phase === 'playing' && hud?.brief && (
        <BriefScene
          language={language}
          brief={hud.brief}
          voice={hud.voice}
          onAdvance={() => engineRef.current?.advanceBrief()}
          onAnswer={(id) => engineRef.current?.answerBrief(id)}
          onSkip={() => engineRef.current?.skipBrief()}
          onVoice={(on) => engineRef.current?.setVoice(on)}
        />
      )}

      {phase === 'playing' && hud?.phone && !hud.panel && (
        <HandlerPhone
          language={language}
          phone={hud.phone}
          hud={hud}
          onTab={(tab) => engineRef.current?.openPhone(tab)}
          onAsk={(id) => engineRef.current?.askCommand(id)}
          onReplay={() => engineRef.current?.replayBrief()}
          onDrone={() => engineRef.current?.toggleDrone()}
        />
      )}

      {phase === 'playing' && hud?.panel && <RadioDialog panel={hud.panel} onConfirm={() => engineRef.current?.confirmPanel()} />}

      {phase === 'paused' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090c10]/72 p-4">
          <div className="flex w-full max-w-xs flex-col gap-3 rounded-lg border border-white/15 bg-[#0f1318] p-5 text-center">
            <h2 className="font-display text-2xl font-bold text-white">{txt.pausedTitle}</h2>
            <button
              type="button"
              onClick={() => engineRef.current?.setPaused(false)}
              className="rounded bg-[#e85d04] px-4 py-2 text-sm font-semibold text-white hover:bg-[#f26a1b] cursor-pointer"
            >
              {txt.resume}
            </button>
            <button type="button" onClick={handleToggleMute} className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded border border-white/15 bg-[#171d24] px-4 py-2 text-sm text-stone-200 hover:border-white/35">
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}{language === 'es' ? (muted ? 'Activar sonido' : 'Quitar sonido') : muted ? 'Sound on' : 'Sound off'}
            </button>
            <button
              type="button"
              onClick={handleStart}
              className="rounded border border-white/15 bg-[#171d24] px-4 py-2 text-sm text-stone-200 hover:border-white/35 cursor-pointer"
            >
              {txt.restart}
            </button>
            <button
              type="button"
              onClick={() => (run ? leaveLevel() : engineRef.current?.returnToBriefing())}
              className="rounded border border-white/12 bg-transparent px-4 py-2 text-sm text-stone-300 hover:text-white cursor-pointer"
            >
              {run ? txt.lvBack : txt.changeSetup}
            </button>
          </div>
        </div>
      )}

      {phase === 'debrief' && run && run.results.length > 0 && (
        <LevelResult language={language} run={run} onNextSearch={() => startSearch(run)} onAgain={() => startLevel(run.level)} onLevel={startLevel} onBack={leaveLevel} />
      )}

      {phase === 'debrief' && !run && debrief && (
        <DebriefOverlay
          language={language}
          debrief={debrief}
          bestScore={records[debrief.scenarioId] ?? null}
          onReplay={handleStart}
          onNextScenario={handleNextScenario}
          onChangeSetup={() => {
            setDebrief(null);
            engineRef.current?.returnToBriefing();
          }}
        />
      )}
    </div>
  );
}
