import React from 'react';
import { RotateCcw, ArrowRight } from 'lucide-react';
import { BREEDS, SCENARIOS, UI_TEXT, USAR_TEAMS, WEATHERS } from '../game/data';
import { Language, MissionDebrief } from '../game/types';

interface DebriefOverlayProps {
  language: Language;
  debrief: MissionDebrief;
  bestScore: number | null;
  onReplay: () => void;
  onNextScenario: () => void;
  onChangeSetup: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const DebriefOverlay: React.FC<DebriefOverlayProps> = ({
  language,
  debrief,
  bestScore,
  onReplay,
  onNextScenario,
  onChangeSetup,
}) => {
  const txt = UI_TEXT[language];
  const scenario = SCENARIOS[debrief.scenarioId];
  const breed = BREEDS[debrief.breedId];
  const weather = WEATHERS[debrief.weatherId];

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090c10]/78 p-4">
      <div className="w-full max-w-lg rounded-lg border border-white/15 bg-[#0f1318] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-wide text-white">
              {txt.debriefTitle}
            </h2>
            <p className="text-xs text-stone-300 mt-0.5">
              {scenario.name[language]} · {breed.name[language]} · {USAR_TEAMS[debrief.teamLevel].label[language]} · {weather.label[language]}
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="font-display text-4xl font-bold text-[#e85d04] leading-none tabular-nums">
              {debrief.grade}
            </div>
            <div className="font-mono text-xs text-stone-300 mt-1 tabular-nums">
              {debrief.overallScore}/100
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-3 py-5 text-sm border-b border-white/10">
          <div className="flex items-center justify-between">
            <span className="text-stone-400">{txt.victims}</span>
            <span className="font-mono text-white tabular-nums">
              {debrief.victimsConfirmed}/{debrief.victimsTotal}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-stone-400">{txt.areasLabel}</span>
            <span className="font-mono text-white tabular-nums">{debrief.areasWorked}/{debrief.areasTotal}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-stone-400">{txt.extractedLabel}</span>
            <span className="font-mono text-white tabular-nums">{debrief.extracted}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-stone-400">{txt.falseAlerts}</span>
            <span className="font-mono text-white tabular-nums">{debrief.falseAlerts}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-stone-400">{txt.debriefTime}</span>
            <span className="font-mono text-white tabular-nums">{formatTime(debrief.elapsedSec)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-stone-400">{txt.debriefWelfare}</span>
            <span className="font-mono text-white tabular-nums">{debrief.k9WelfareScore}%</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-stone-400">{txt.debriefAftershocks}</span>
            <span className="font-mono text-white tabular-nums">
              {debrief.aftershocksSurvivedSafely}/{debrief.aftershocksTotal}
            </span>
          </div>
        </div>

        <div className="mt-3 mb-5 flex items-center justify-between text-xs text-stone-400">
          <span>{txt.debriefBest}</span>
          <span className="font-mono text-stone-200 tabular-nums">
            {bestScore !== null ? `${bestScore}/100` : txt.debriefNoRecords}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onChangeSetup}
            className="rounded border border-white/15 bg-transparent px-4 py-2 text-xs font-medium text-stone-200 hover:border-white/35 cursor-pointer"
          >
            {txt.changeSetup}
          </button>
          <button
            type="button"
            onClick={onReplay}
            className="flex items-center gap-1.5 rounded border border-white/20 bg-[#171d24] px-4 py-2 text-xs font-medium text-white hover:border-white/40 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {txt.debriefReplay}
          </button>
          <button
            type="button"
            onClick={onNextScenario}
            className="flex items-center gap-1.5 rounded bg-[#e85d04] px-5 py-2 text-xs font-semibold text-white hover:bg-[#f26a1b] cursor-pointer"
          >
            {txt.debriefNext}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
