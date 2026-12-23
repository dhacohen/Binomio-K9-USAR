import React, { useState } from 'react';
import { BadgeCheck, BookOpen, ChevronRight, Play } from 'lucide-react';
import { BREED_LIST, UI_TEXT } from '../game/data';
import { FEMA_NOTE, isFema, LevelId, LevelProgress, LEVELS, NOT_OFFICIAL } from '../game/levels';
import { BreedId, Language } from '../game/types';

interface LevelsPanelProps {
  language: Language;
  progress: LevelProgress;
  breedId: BreedId;
  onBreed: (id: BreedId) => void;
  onStart: (id: LevelId) => void;
  onResume: () => void;
}

/** The five practice levels: what each asks for, what it teaches and which published test it comes from. */
export const LevelsPanel: React.FC<LevelsPanelProps> = ({ language, progress, breedId, onBreed, onStart, onResume }) => {
  const txt = UI_TEXT[language];
  const next = LEVELS.find((l) => !progress.passed[l.id])?.id ?? 5;
  const [open, setOpen] = useState<LevelId>(progress.run?.level ?? next);
  return (
    <section className="pointer-events-auto flex min-h-0 w-full flex-1 flex-col gap-3 overflow-y-auto rounded-lg border border-white/12 bg-[#0d1116]/92 p-4 md:max-w-[520px]">
      <p className="text-[15px] leading-snug text-stone-200">{txt.lvIntro} {NOT_OFFICIAL[language]}</p>
      <label className="flex items-center justify-between gap-3 text-[15px] font-semibold text-white">
        {language === 'es' ? 'Su perro' : 'Your dog'}
        <select value={breedId} onChange={(e) => onBreed(e.target.value as BreedId)} className="min-h-11 min-w-0 cursor-pointer rounded-lg border border-white/20 bg-[#171d24] px-3 text-[15px] text-white">
          {BREED_LIST.map((b) => <option key={b.id} value={b.id}>{b.name[language]}</option>)}
        </select>
      </label>
      <ol className="flex flex-col gap-2">
        {LEVELS.map((l) => {
          const on = open === l.id, done = Boolean(progress.passed[l.id]), run = progress.run?.level === l.id ? progress.run : null;
          return (
            <li key={l.id} className={`overflow-hidden rounded-lg border ${on ? 'border-[#e85d04] bg-[#171d24]' : 'border-white/12 bg-[#12161c]'}`}>
              <button type="button" onClick={() => setOpen(l.id)} aria-expanded={on} className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-xl font-bold ${done ? 'bg-emerald-600 text-white' : l.id === next ? 'bg-[#e85d04] text-white' : 'bg-white/10 text-stone-200'}`}>{l.id}</span>
                <span className="min-w-0 flex-1">
                  <strong className="block font-display text-xl leading-tight text-white">{l.name[language]}</strong>
                  <span className="block text-sm leading-snug text-stone-300">{l.goal[language]}</span>
                </span>
                {done ? <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-emerald-300"><BadgeCheck className="h-5 w-5" />{txt.lvDone}</span> : !on && <ChevronRight className="h-5 w-5 shrink-0 text-stone-400" />}
              </button>
              {on && (
                <div className="flex flex-col gap-3 px-3 pb-3 text-[15px] leading-snug text-stone-100">
                  <div><h3 className="text-[13px] font-semibold text-stone-400">{txt.lvPass}</h3><p className="font-semibold text-white">{l.pass[language]}</p></div>
                  <div><h3 className="text-[13px] font-semibold text-stone-400">{txt.lvLearn}</h3><ul className="list-disc pl-5">{l.learn.map((q) => <li key={q.es}>{q[language]}</li>)}</ul></div>
                  <div className="text-sm text-stone-300">
                    <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-sky-300"><BookOpen className="h-4 w-4" />{txt.lvSources}</h3>
                    <p>{l.sources.map((q) => q[language]).join('. ')}.{l.sources.some(isFema) ? ` ${FEMA_NOTE[language]}` : ''}</p>
                    <h3 className="mt-2 text-[13px] font-semibold text-stone-400">{txt.lvOurs}</h3>
                    <p>{l.ours[language]}</p>
                  </div>
                  {run && (
                    <button type="button" onClick={onResume} className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#e85d04] px-4 text-base font-bold text-white hover:bg-[#f26a1b]">
                      <Play className="h-4 w-4 fill-current" />{txt.lvResume.replace('{s}', String(run.results.length + 1)).replace('{t}', String(run.plans.length))}
                    </button>
                  )}
                  <button type="button" onClick={() => onStart(l.id)} className={`flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-base font-bold text-white ${run ? 'border border-white/25 hover:border-white/50' : 'bg-[#e85d04] hover:bg-[#f26a1b]'}`}>
                    {!run && <Play className="h-4 w-4 fill-current" />}{txt.lvStart.replace('{n}', String(l.id))}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
