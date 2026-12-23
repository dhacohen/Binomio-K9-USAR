import React, { useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Compass,
  Droplets,
  Eye,
  Flashlight,
  Hand,
  Drone,
  MapIcon,
  Navigation,
  Pause,
  Radar,
  Radio,
  SprayCan,
  Undo2,
  Volume2,
  VolumeX,
  Wind,
  Smartphone,
} from 'lucide-react';
import { UI_TEXT, USAR_RESCUER_PORTRAIT_PATH, USAR_TEAMS, WEATHERS } from '../game/data';
import { HudSnapshot, K9Command, Language } from '../game/types';
import { MobileTouchControls } from './MobileTouchControls';

interface MissionHUDProps {
  language: Language;
  hud: HudSnapshot;
  dockOpen: boolean;
  muted: boolean;
  onToggleDock: () => void;
  onCommand: (cmd: K9Command) => void;
  onToggleK9Cam: () => void;
  onToggleIr: () => void;
  onToggleHeadlamp: () => void;
  onWindCheck: () => void;
  onMarkVoid: () => void;
  onIcsSupport: () => void;
  onCycleWeather: () => void;
  onPause: () => void;
  onToggleMute: () => void;
  onVirtualMove: (strafe: number, forward: number) => void;
  onTouchSprint: (sprinting: boolean) => void;
  onRotateLook: (dx: number, dy: number) => void;
  onToggleCrouch: () => void;
  onContextAction: () => void;
  onRadio: () => void;
  onMap: () => void;
  onDrone: () => void;
  onClimb: (v: number) => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function compassLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

export const MissionHUD: React.FC<MissionHUDProps> = ({
  language,
  hud,
  dockOpen,
  muted,
  onToggleDock,
  onCommand,
  onToggleK9Cam,
  onToggleIr,
  onToggleHeadlamp,
  onWindCheck,
  onMarkVoid,
  onIcsSupport,
  onCycleWeather,
  onPause,
  onToggleMute,
  onVirtualMove,
  onTouchSprint,
  onRotateLook,
  onToggleCrouch,
  onContextAction,
  onRadio,
  onMap,
  onDrone,
  onClimb,
}) => {
  const txt = UI_TEXT[language];
  const isK9Cam = hud.cameraMode === 'k9_cam';
  const isDrone = hud.cameraMode === 'drone';
  const [touchMode, setTouchMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      window.innerWidth < 768
    );
  });
  const [checklistOpen, setChecklistOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );

  const trainingItems: Array<{ key: keyof HudSnapshot['trainingSteps']; label: string }> = [
    { key: 'windCheck', label: txt.trainStepWind },
    { key: 'fanSearch', label: txt.trainStepFan },
    { key: 'directCast', label: txt.trainStepDirect },
    { key: 'k9Cam', label: txt.trainStepCam },
    { key: 'barkOrConfirm', label: txt.trainStepBark },
    { key: 'markInsarag', label: txt.trainStepMark },
    { key: 'report', label: txt.trainStepReport },
    { key: 'hydrate', label: txt.trainStepHydrate },
  ];
  const trainingDoneCount = trainingItems.reduce(
    (acc, item) => acc + (hud.trainingSteps[item.key] ? 1 : 0),
    0
  );
  const allTrainingDone = trainingDoneCount === trainingItems.length;

  const commandButtons: Array<{
    cmd: K9Command;
    keyLabel: string;
    label: string;
    icon: React.ReactNode;
  }> = [
    { cmd: 'search', keyLabel: '1', label: txt.cmdSearch, icon: <Navigation className="h-3.5 w-3.5" /> },
    { cmd: 'direct', keyLabel: '2', label: txt.cmdDirect, icon: <Compass className="h-3.5 w-3.5" /> },
    { cmd: 'fan_search', keyLabel: 'Q', label: txt.cmdFanSearch, icon: <Radar className="h-3.5 w-3.5" /> },
    { cmd: 'recall', keyLabel: '3', label: txt.cmdRecall, icon: <Undo2 className="h-3.5 w-3.5" /> },
    { cmd: 'stay', keyLabel: '4', label: txt.cmdStay, icon: <Hand className="h-3.5 w-3.5" /> },
    { cmd: 'bark', keyLabel: 'B', label: txt.cmdBark, icon: <Volume2 className="h-3.5 w-3.5" /> },
    { cmd: 'confirm', keyLabel: 'X', label: txt.cmdConfirm, icon: <Eye className="h-3.5 w-3.5" /> },
    { cmd: 'hydrate', keyLabel: '6', label: txt.cmdHydrate, icon: <Droplets className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {/* Dog's view overlay */}
      {isK9Cam && (
        <div
          className={`pointer-events-none fixed inset-0 ${
            hud.k9CamNightVision
              ? 'bg-[#1b2a3d]/20 ring-inset ring-2 ring-sky-300/40'
              : 'ring-inset ring-2 ring-[#e85d04]/45'
          }`}
        >
          {/* Corner Frame Brackets */}
          <div className="fixed top-4 left-4 h-10 w-10 border-t-2 border-l-2 border-white/60" />
          <div className="fixed top-4 right-4 h-10 w-10 border-t-2 border-r-2 border-white/60" />
          <div className="fixed bottom-4 left-4 h-10 w-10 border-b-2 border-l-2 border-white/60" />
          <div className="fixed bottom-4 right-4 h-10 w-10 border-b-2 border-r-2 border-white/60" />

          {/* Dog's view banner */}
          <div className="fixed top-14 left-1/2 -translate-x-1/2 flex items-center gap-3 rounded border border-white/20 bg-[#0b0f13]/85 px-3 py-1 font-mono text-[11px] text-white whitespace-nowrap">
            <span className="font-semibold text-[#fb923c]">{txt.camTitle}</span>
            <span className="text-white/30">·</span>
            <span className="tabular-nums">
              {txt.camSignal} {hud.k9DistanceM.toFixed(1)} m
            </span>
            {hud.k9CamNightVision && (
              <>
                <span className="text-white/30">·</span>
                <span className="text-sky-300 font-semibold">{txt.utilIr}</span>
              </>
            )}
          </div>

          {hud.k9InVoid && (
            <div className="fixed top-24 left-1/2 -translate-x-1/2 rounded border border-amber-500/60 bg-[#1a1308]/90 px-3 py-1 text-xs font-medium text-amber-200 whitespace-nowrap">
              {txt.camVoidWarning}
            </div>
          )}

          {/* Subtle center optical crosshair */}
          <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-8 w-8 border border-white/35 rounded-full" />
        </div>
      )}

      {/* What the pilot's screen shows */}
      {isDrone && hud.drone && (
        <div className="pointer-events-none fixed inset-0 ring-inset ring-2 ring-sky-300/40">
          <div className="fixed top-[132px] sm:top-16 left-1/2 flex w-max max-w-[92vw] -translate-x-1/2 flex-col items-center gap-0.5 rounded border border-white/20 bg-[#0b0f13]/85 px-3 py-1.5 text-center text-xs text-white">
            <span className="flex items-center gap-2.5 tabular-nums">
              <Drone className="h-4 w-4 text-sky-300" />
              <strong>{txt.droneTitle}</strong>
              <span>{hud.drone.heightM} m</span>
              <span className={hud.drone.battery < 25 ? 'font-bold text-red-300' : ''}>{hud.drone.battery}%</span>
            </span>
            <span className="text-[11px] text-stone-300">{txt.droneLimit}</span>
          </div>
        </div>
      )}

      {/* Top Bar: Minimal Mission Readout + Compass/Wind + Pause/Mute */}
      <div className="flex items-start justify-between gap-4 p-3.5 md:p-4">
        {/* Top-Left INSARAG Mission Counter */}
        <div className="pointer-events-auto flex flex-col gap-1 rounded border border-white/12 bg-[#0c1015]/85 px-3 py-2">
          <div className="flex items-center gap-2 font-mono text-xs text-stone-200 tabular-nums whitespace-nowrap">
            <span className="font-display text-sm font-bold text-[#fb923c]">{hud.insaragPhase}</span>
            <span className="text-white/25">·</span>
            <span>{formatTime(hud.elapsedSec)}</span>
            <span className="text-white/25">·</span>
            <span className="text-[11px] text-stone-300">
              {USAR_TEAMS[hud.teamLevel].code} ({hud.teamMemberCount}p)
            </span>
          </div>
          {hud.acousticPingBearingDeg !== null && hud.acousticPingDistM !== null && (
            <div className="font-mono text-[10px] text-sky-300 tabular-nums whitespace-nowrap">
              DELSAR {String(hud.acousticPingBearingDeg).padStart(3, '0')}° · {hud.acousticPingDistM}m ({hud.acousticPingTimer}s)
            </div>
          )}
          <div className="flex items-center gap-3 text-[11px] text-stone-300 whitespace-nowrap">
            <span>
              {txt.areasLabel}:{' '}
              <strong className="font-mono text-white tabular-nums">
                {hud.areasWorked}/{hud.areasTotal}
              </strong>
            </span>
            <span>
              {txt.locatedLabel}:{' '}
              <strong className="font-mono text-white tabular-nums">{hud.victimsConfirmed}</strong>
            </span>
            {hud.falseAlerts > 0 && (
              <span className="text-amber-300">
                {txt.falseAlerts}: <strong className="font-mono tabular-nums">{hud.falseAlerts}</strong>
              </span>
            )}
          </div>
          {/* The area command has assigned, and the way back to its orders */}
          {hud.area && (
            <button
              type="button"
              onClick={onRadio}
              className={`mt-0.5 flex min-h-9 cursor-pointer items-center gap-2 rounded border px-2 py-1 text-left text-[11px] text-white ${
                hud.reportPending ? 'border-[#fb923c] bg-[#e85d04]/85' : 'border-[#e85d04]/60 bg-[#e85d04]/20'
              }`}
            >
              <Navigation className="h-4 w-4 shrink-0" style={{ transform: `rotate(${hud.area.relBearingDeg - 45}deg)` }} />
              <span className="min-w-0">
                <span className="block max-w-[190px] truncate font-semibold">{hud.area.code} · {hud.area.name}</span>
                <span className="block font-mono text-[10px] text-stone-200 tabular-nums">
                  {hud.area.inside ? `${hud.area.covered}% ${txt.coveredLabel}` : `${hud.area.distanceM} m`}
                </span>
              </span>
              <span className="ml-auto flex items-center gap-1 rounded bg-black/30 px-1.5 py-0.5 font-semibold">
                <Radio className="h-3.5 w-3.5" />
                {hud.reportPending ? txt.utilReport : txt.utilOrders}
                <span className="hidden font-mono text-[10px] opacity-80 sm:inline">O</span>
              </span>
            </button>
          )}
          <div className="mt-0.5 flex gap-1.5">
            <button type="button" onClick={onMap} className="flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded border border-white/20 bg-[#171d24] px-2 text-[12px] font-semibold text-stone-100 hover:border-white/45">
              <MapIcon className="h-4 w-4 text-[#fb923c]" />{txt.utilMap}<span className="hidden font-mono text-[10px] opacity-70 sm:inline">Tab</span>
            </button>
            <button type="button" onClick={onDrone} className={`flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded border px-2 text-[12px] font-semibold ${isDrone ? 'border-sky-300 bg-sky-700/80 text-white' : 'border-white/20 bg-[#171d24] text-stone-100 hover:border-white/45'}`}>
              <Drone className="h-4 w-4 text-sky-300" />{isDrone ? txt.droneReturn : txt.utilDrone}<span className="hidden font-mono text-[10px] opacity-70 sm:inline">J</span>
            </button>
          </div>
          {hud.extraction.filter((x) => x.state !== 'done').map((x) => (
            <div key={x.code} className="text-[11px] text-emerald-300">{x.code}: {txt.extraction[x.state]}</div>
          ))}
        </div>

        {/* Top-Center Compass & Live Wind Vector */}
        <div className="hidden sm:flex items-center gap-3 rounded border border-white/12 bg-[#0c1015]/85 px-3.5 py-2 font-mono text-xs text-stone-200 tabular-nums whitespace-nowrap">
          <span>
            {String(hud.headingDeg).padStart(3, '0')}° {compassLabel(hud.headingDeg)}
          </span>
          <span className="text-white/25">·</span>
          <span className="flex items-center gap-1.5 text-stone-300">
            <Wind className="h-3.5 w-3.5 text-sky-300" />
            {compassLabel(hud.windFromDeg)} {hud.windSpeedMs.toFixed(1)} m/s
          </span>
          <span className="text-white/25">·</span>
          <span className="text-stone-300">{WEATHERS[hud.weatherId].label[language]}</span>
          <span className="text-white/25">·</span>
          <span className="text-stone-300">{hud.ambientTempC}°C</span>
        </div>

        {/* Top-Right Minimal Actions */}
        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleK9Cam}
            className={`flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isK9Cam
                ? 'border-[#e85d04] bg-[#e85d04] text-white'
                : 'border-white/15 bg-[#0c1015]/85 text-stone-200 hover:border-white/35'
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            {isK9Cam ? txt.utilHandlerCam : txt.utilK9Cam}
            <span className="font-mono text-[10px] opacity-80">T</span>
          </button>

          {isK9Cam && (
            <button
              type="button"
              onClick={onToggleIr}
              className={`h-8 rounded border px-2.5 font-mono text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hud.k9CamNightVision
                  ? 'border-sky-300 bg-sky-700/80 text-white'
                  : 'border-white/15 bg-[#0c1015]/85 text-stone-300 hover:text-white'
              }`}
            >
              {txt.utilIr} · N
            </button>
          )}

          <button
            type="button"
            onClick={() => setTouchMode((v) => !v)}
            aria-label={language === 'es' ? 'Controles táctiles' : 'Touch controls'}
            title={language === 'es' ? 'Controles táctiles' : 'Touch controls'}
            className={`flex h-9 w-9 items-center justify-center rounded border transition-colors cursor-pointer ${
              touchMode
                ? 'border-[#e85d04] bg-[#e85d04]/25 text-orange-200'
                : 'border-white/15 bg-[#0c1015]/85 text-stone-300 hover:text-white'
            }`}
          >
            <Smartphone className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label="Audio"
            className="flex h-9 w-9 items-center justify-center rounded border border-white/15 bg-[#0c1015]/85 text-stone-300 hover:text-white cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause"
            className="flex h-9 w-9 items-center justify-center rounded border border-white/15 bg-[#0c1015]/85 text-stone-300 hover:text-white cursor-pointer"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Interactive ACECC / IRO Training Checklist */}
      {hud.isTraining && (
        <div className="pointer-events-auto fixed top-[158px] sm:top-16 right-3.5 md:right-4 w-[240px] rounded border border-white/14 bg-[#0c1015]/88 overflow-hidden">
          <button
            type="button"
            onClick={() => setChecklistOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left border-b border-white/10 hover:bg-white/5 transition-colors cursor-pointer"
          >
            <span className="font-display text-xs font-bold tracking-wider uppercase text-orange-300 truncate">
              {allTrainingDone ? txt.trainDone : txt.trainTitle}
            </span>
            <span className="flex items-center gap-1 font-mono text-[11px] text-stone-300 tabular-nums shrink-0">
              {trainingDoneCount}/{trainingItems.length}
              {checklistOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </span>
          </button>
          {checklistOpen && (
            <ul className="flex flex-col gap-1 px-2.5 py-2">
              {trainingItems.map((item) => {
                const done = hud.trainingSteps[item.key];
                return (
                  <li
                    key={item.key}
                    className={`flex items-center gap-2 text-[11px] leading-tight ${
                      done ? 'text-emerald-300 line-through opacity-80' : 'text-stone-200'
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded-sm border shrink-0 ${
                        done
                          ? 'border-emerald-400 bg-emerald-500/25 text-emerald-300'
                          : 'border-white/25 bg-transparent'
                      }`}
                    >
                      {done && <Check className="h-2.5 w-2.5" />}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Active Seismic Aftershock Banner */}
      {hud.aftershockActive && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 flex flex-col items-center rounded border border-red-500/70 bg-[#2a0f0f]/92 px-4 py-1.5 text-center">
          <span className="font-display text-sm font-bold tracking-wide text-red-200 uppercase">
            {txt.aftershockWarn}
          </span>
          <span className="text-[11px] text-red-100/90">{txt.aftershockSafeHint}</span>
        </div>
      )}

      {/* Subtle Handler Center Crosshair */}
      {!isK9Cam && !isDrone && (
        <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center">
          <div className="h-1.5 w-1.5 rounded-full bg-white/80" />
        </div>
      )}

      {/* Contextual Interact Prompt */}
      {hud.contextualPrompt && !isDrone && (
        <div className="fixed top-[56%] left-1/2 -translate-x-1/2 flex items-center gap-2 rounded border border-[#e85d04]/70 bg-[#0d1116]/90 px-3 py-1.5 text-xs text-white whitespace-nowrap">
          <span className="rounded bg-[#e85d04] px-1.5 py-0.5 font-mono text-[11px] font-bold">
            {hud.contextualPrompt.key}
          </span>
          <span>{hud.contextualPrompt.label}</span>
        </div>
      )}

      {/* Radio / Dispatch Status Line with Real USAR Specialist Portrait */}
      {hud.radioMessage && (
        <div
          className={`fixed bottom-[206px] md:bottom-[122px] left-1/2 -translate-x-1/2 flex max-w-[92vw] items-center gap-2.5 rounded border pl-1.5 pr-3 py-1 text-xs font-medium ${
            hud.radioMessage.tone === 'alert'
              ? 'border-amber-500/60 bg-[#201607]/92 text-amber-200'
              : hud.radioMessage.tone === 'success'
              ? 'border-emerald-500/60 bg-[#082016]/92 text-emerald-200'
              : hud.radioMessage.tone === 'warning'
              ? 'border-red-500/60 bg-[#250e0e]/92 text-red-200'
              : 'border-white/15 bg-[#0c1015]/90 text-stone-200'
          }`}
        >
          <img
            src={USAR_RESCUER_PORTRAIT_PATH}
            alt="USAR ICS"
            referrerPolicy="no-referrer"
            className="h-7 w-6 rounded-sm object-cover object-top border border-white/20 shrink-0"
          />
          <span>{hud.radioMessage.text}</span>
        </div>
      )}

      {/* Subtle non-pointer-locked look hint (desktop only) */}
      {!touchMode && !isK9Cam && !hud.pointerLocked && hud.elapsedSec < 12 && (
        <div className="fixed top-[42%] left-1/2 -translate-x-1/2 rounded bg-[#0c1015]/75 px-3 py-1 text-[11px] text-stone-300 whitespace-nowrap">
          {txt.clickToLook}
        </div>
      )}

      {/* Dual-Thumb Mobile Touch Controls */}
      {touchMode ? (
        <MobileTouchControls
          language={language}
          hud={hud}
          onVirtualMove={onVirtualMove}
          onTouchSprint={onTouchSprint}
          onRotateLook={onRotateLook}
          onToggleCrouch={onToggleCrouch}
          onContextAction={onContextAction}
          onCommand={onCommand}
          onToggleK9Cam={onToggleK9Cam}
          onToggleIr={onToggleIr}
          onToggleHeadlamp={onToggleHeadlamp}
          onWindCheck={onWindCheck}
          onMarkVoid={onMarkVoid}
          onIcsSupport={onIcsSupport}
          onCycleWeather={onCycleWeather}
          onClimb={onClimb}
        />
      ) : (
        /* Collapsible Unified Bottom Tactical Dock (Desktop) */
        <div className="pointer-events-auto fixed bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center w-[min(980px,96vw)]">
        <button
          type="button"
          onClick={onToggleDock}
          className="mb-1 flex items-center gap-1 rounded-t border border-b-0 border-white/15 bg-[#0c1015]/90 px-3 py-0.5 text-[11px] text-stone-300 hover:text-white cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          {dockOpen ? txt.hideDock : txt.showDock} · H
        </button>

        {dockOpen && (
          <div className="flex w-full flex-col gap-2 rounded-lg border border-white/14 bg-[#0c1015]/90 px-3 py-2.5">
            {/* Row 1: K9 Telemetry & Biometrics */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-white/10 pb-2 text-[11px]">
              <div className="flex items-center gap-2 whitespace-nowrap">
                <span className="font-mono text-stone-400">{txt.dogState}:</span>
                <span
                  className={`font-semibold ${
                    hud.k9Barking
                      ? 'text-[#fb923c]'
                      : hud.k9State === 'scent_tracking'
                      ? 'text-amber-300'
                      : 'text-white'
                  }`}
                >
                  {txt.states[hud.k9State] ?? hud.k9State}
                </span>
                <span className="font-mono text-stone-400 tabular-nums">{hud.k9DistanceM.toFixed(1)}m</span>
                {hud.k9Barking && (
                  <span className="font-mono text-[10px] font-semibold text-orange-300 uppercase">
                    BARK
                  </span>
                )}
              </div>

              <div className="flex items-center gap-4 font-mono tabular-nums">
                <div className="flex items-center gap-1.5">
                  <span className="text-stone-400">{txt.staminaLabel}</span>
                  <div className="h-1.5 w-14 overflow-hidden rounded-sm bg-white/12">
                    <div className="h-full bg-emerald-500" style={{ width: `${hud.k9Stamina}%` }} />
                  </div>
                  <span className="text-stone-200">{hud.k9Stamina}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-stone-400">{txt.heatLabel}</span>
                  <div className="h-1.5 w-14 overflow-hidden rounded-sm bg-white/12">
                    <div
                      className={`h-full ${hud.k9HeatStress > 70 ? 'bg-red-500' : 'bg-amber-500'}`}
                      style={{ width: `${hud.k9HeatStress}%` }}
                    />
                  </div>
                  <span className="text-stone-200">{hud.k9HeatStress}</span>
                </div>
                <div className="hidden md:flex items-center gap-1.5">
                  <span className="text-stone-400">{txt.bondLabel}</span>
                  <span className="text-stone-200">{hud.k9Bond}</span>
                </div>
                <div className="hidden sm:flex items-center gap-1.5">
                  <span className="text-stone-400">{txt.statScent}</span>
                  <div className="h-1.5 w-12 overflow-hidden rounded-sm bg-white/12">
                    <div
                      className="h-full bg-[#e85d04]"
                      style={{ width: `${Math.round(hud.k9ScentStrength * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Row 2: Tactical K9 Commands + Utility Tools */}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1">
                {commandButtons.map((b) => {
                  const active = hud.k9ActiveCommand === b.cmd;
                  return (
                    <button
                      key={b.cmd}
                      type="button"
                      onClick={() => onCommand(b.cmd)}
                      className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-[#e85d04] bg-[#e85d04]/25 text-white'
                          : 'border-white/12 bg-[#141920] text-stone-200 hover:border-white/30'
                      }`}
                    >
                      {b.icon}
                      <span>{b.label}</span>
                      <span className="font-mono text-[10px] text-stone-400">{b.keyLabel}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onWindCheck}
                  className="flex items-center gap-1 rounded border border-white/12 bg-[#141920] px-2 py-1 text-[11px] text-stone-200 hover:border-white/30 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Wind className="h-3.5 w-3.5 text-sky-300" />
                  <span className="hidden lg:inline">{txt.utilWind}</span>
                  <span className="font-mono text-[10px] text-stone-400">G</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleHeadlamp}
                  className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] whitespace-nowrap shrink-0 cursor-pointer ${
                    hud.headlampOn
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-white/12 bg-[#141920] text-stone-200 hover:border-white/30'
                  }`}
                >
                  <Flashlight className="h-3.5 w-3.5" />
                  <span className="font-mono text-[10px] text-stone-400">F</span>
                </button>
                <button
                  type="button"
                  onClick={onMarkVoid}
                  className="flex items-center gap-1 rounded border border-white/12 bg-[#141920] px-2 py-1 text-[11px] text-stone-200 hover:border-white/30 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SprayCan className="h-3.5 w-3.5 text-[#fb923c]" />
                  <span className="hidden lg:inline">{txt.utilMark}</span>
                  <span className="font-mono text-[10px] text-stone-400">M</span>
                </button>
                <button
                  type="button"
                  onClick={onIcsSupport}
                  className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] whitespace-nowrap shrink-0 cursor-pointer ${
                    hud.supportChargesLeft > 0
                      ? 'border-sky-400/50 bg-[#111c28] text-sky-200 hover:border-sky-300'
                      : 'border-white/10 bg-[#141920] text-stone-500'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">{txt.utilSupport}</span>
                  <span className="font-mono text-[10px] tabular-nums">
                    {hud.supportChargesLeft} · R
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onCycleWeather}
                  className="flex items-center gap-1 rounded border border-white/12 bg-[#141920] px-2 py-1 text-[11px] text-stone-200 hover:border-white/30 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CloudRain className="h-3.5 w-3.5 text-stone-300" />
                  <span className="font-mono text-[10px] text-stone-400">V</span>
                </button>
              </div>
            </div>
          </div>
        )}
        </div>
      )}
    </div>
  );
};
