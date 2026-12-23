import React from 'react';
import { ArrowRight, Check, RotateCcw, X } from 'lucide-react';
import { UI_TEXT } from '../game/data';
import { judge, LevelId, LevelRun, levelSpec, NOT_OFFICIAL } from '../game/levels';
import { Language } from '../game/types';

interface LevelResultProps {
  language: Language;
  run: LevelRun;
  onNextSearch: () => void;
  onAgain: () => void;
  onLevel: (id: LevelId) => void;
  onBack: () => void;
}

/** After a search: carry on with the next one, or see how the level went, with what to correct. */
export const LevelResult: React.FC<LevelResultProps> = ({ language, run, onNextSearch, onAgain, onLevel, onBack }) => {
  const txt = UI_TEXT[language], spec = levelSpec(run.level), more = run.results.length < run.plans.length;
  const found = run.results.reduce((a, r) => a + r.found, 0), put = (q: string) => q.replace('{s}', String(run.results.length)).replace('{t}', String(run.plans.length)).replace('{f}', String(found)).replace('{n}', String(run.level));
  const v = more ? null : judge(run.level, run.results, language), nextPlan = run.plans[run.results.length], last = run.results[run.results.length - 1];
  const big = 'flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#e85d04] px-5 text-base font-bold text-white hover:bg-[#f26a1b]', quiet = 'flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/25 px-4 text-[15px] font-semibold text-white hover:border-white/50';
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090c10]/75 p-3">
      <section className="flex max-h-full w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-xl border border-white/15 bg-[#0f1318] p-5">
        <header>
          <p className="text-[15px] font-semibold text-stone-300">{spec.name[language]}</p>
          <h2 className={`font-display text-3xl font-bold leading-tight ${v ? (v.passed ? 'text-emerald-300' : 'text-[#fdba74]') : 'text-white'}`}>{put(v ? (v.passed ? txt.lvPassed : txt.lvFailed) : txt.lvSoFar)}</h2>
        </header>
        {!v && (
          <div className="flex flex-col gap-2 text-base leading-snug text-stone-100">
            <p>{put(txt.lvSoFarBody)}</p>
            <p className="text-stone-300">{nextPlan?.tired
              ? (language === 'es' ? `La siguiente va seguida. Su perro llega con ${last.stamina}% de energía.` : `The next one follows straight on. Your dog arrives with ${last.stamina}% energy.`)
              : (language === 'es' ? 'El perro descansa, toma agua y sale fresco a la siguiente.' : 'The dog rests, drinks, and goes fresh into the next one.')}</p>
          </div>
        )}
        {v && (
          <ul className="flex flex-col gap-3">
            {v.checks.map((c) => (
              <li key={c.label} className="flex gap-3">
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${c.ok ? 'bg-emerald-600' : c.must ? 'bg-red-600' : 'bg-amber-600'}`}>{c.ok ? <Check className="h-4 w-4 text-white" /> : <X className="h-4 w-4 text-white" />}</span>
                <div className="min-w-0 flex-1 text-[15px] leading-snug">
                  <p className="flex justify-between gap-3"><span className="font-semibold text-white">{c.label}</span><span className="shrink-0 text-stone-200 tabular-nums">{c.value}</span></p>
                  {c.tip && <p className="text-stone-200">{c.tip}</p>}
                  {c.source && !c.ok && <p className="text-xs text-sky-200">{txt.lvSource}: {c.source}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {v && <p className="text-sm text-stone-400">{NOT_OFFICIAL[language]}</p>}
        <div className="flex flex-wrap gap-2">
          {more ? <button type="button" onClick={onNextSearch} className={big}>{txt.lvNextSearch}<ArrowRight className="h-5 w-5" /></button>
            : v!.passed && run.level < 5 ? <button type="button" onClick={() => onLevel((run.level + 1) as LevelId)} className={big}>{txt.lvNext.replace('{n}', String(run.level + 1))}<ArrowRight className="h-5 w-5" /></button>
            : <button type="button" onClick={onAgain} className={big}><RotateCcw className="h-5 w-5" />{txt.lvAgain}</button>}
          {!more && v!.passed && run.level < 5 && <button type="button" onClick={onAgain} className={quiet}><RotateCcw className="h-4 w-4" />{txt.lvAgain}</button>}
          <button type="button" onClick={onBack} className={quiet}>{txt.lvBack}</button>
        </div>
      </section>
    </div>
  );
};
