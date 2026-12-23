import React from 'react';
import { ChevronRight, FastForward, Volume2, VolumeX } from 'lucide-react';
import { UI_TEXT } from '../game/data';
import { BriefView } from '../game/ops';
import { Language } from '../game/types';

interface BriefSceneProps {
  language: Language;
  brief: BriefView;
  voice: { on: boolean; available: boolean };
  onAdvance: () => void;
  onAnswer: (id: string) => void;
  onSkip: () => void;
  onVoice: (on: boolean) => void;
}

/** Bars, subtitles and answers over the scene at the command post. The words on screen carry everything. */
export const BriefScene: React.FC<BriefSceneProps> = ({ language, brief, voice, onAdvance, onAnswer, onSkip, onVoice }) => {
  const txt = UI_TEXT[language], walk = brief.stage === 'walk', site = brief.stage === 'site', ask = brief.stage === 'ask';
  return (
    <div className="pointer-events-none fixed inset-0 z-20">
      {!walk && !ask && <button type="button" aria-label={txt.sceneTap} onClick={onAdvance} className="pointer-events-auto absolute inset-0 h-full w-full cursor-pointer" />}
      <div className={`absolute inset-x-0 top-0 bg-black transition-[height] duration-700 ${walk ? 'h-0' : 'h-[7vh] portrait:h-[9vh]'}`} />
      <div className={`absolute inset-x-0 bottom-0 bg-black transition-[height] duration-700 ${walk ? 'h-0' : 'h-[7vh] portrait:h-[9vh]'}`} />

      <div className={`absolute z-10 flex gap-2 ${walk ? 'left-3 top-[76px]' : 'right-3 top-3'}`}>
        {voice.available && !walk && (
          <button type="button" onClick={() => onVoice(!voice.on)} aria-pressed={voice.on} aria-label={voice.on ? txt.voiceOn : txt.voiceOff} className="pointer-events-auto flex h-11 w-11 cursor-pointer items-center justify-center rounded border border-white/25 bg-black/60 text-white">
            {voice.on ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
          </button>
        )}
        <button type="button" onClick={onSkip} className="pointer-events-auto flex h-11 cursor-pointer items-center gap-1.5 rounded border border-white/25 bg-black/60 px-3.5 text-sm font-semibold text-white">
          {txt.sceneSkip}<FastForward className="h-4 w-4" />
        </button>
      </div>

      {site && (
        <div className="absolute inset-x-0 bottom-[14vh] px-6 text-center sm:text-left md:px-14">
          <h1 className="font-display text-4xl font-bold leading-none text-white [text-shadow:0_2px_14px_rgba(0,0,0,0.85)] md:text-6xl">{brief.title}</h1>
          <p className="mt-2 text-base leading-snug text-white/90 [text-shadow:0_1px_8px_rgba(0,0,0,0.95)]">{brief.sub}</p>
        </div>
      )}
      {brief.text && (
        <div className="absolute inset-x-0 bottom-[8vh] flex flex-col items-center gap-3 px-4 portrait:bottom-[11vh]">
          <p className="max-w-2xl text-center text-[19px] font-medium leading-snug text-white [text-shadow:0_0_4px_#000,0_1px_8px_#000,0_0_18px_rgba(0,0,0,0.8)] md:text-2xl" aria-live="polite">
            <span className={`mr-2 text-base font-bold md:text-lg ${brief.who === 'you' ? 'text-[#fdba74]' : 'text-sky-200'}`}>{brief.who === 'you' ? txt.you : txt.commander}</span>
            {brief.text}
          </p>
          {ask && (
            <div className="pointer-events-auto grid w-full max-w-2xl gap-2 sm:grid-cols-2">
              {brief.choices.map((c) => (
                <button key={c.id} type="button" onClick={() => onAnswer(c.id)} className={`flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded border px-4 py-2 text-left text-[15px] font-semibold ${c.id === 'go' ? 'border-[#e85d04] bg-[#e85d04] text-white hover:bg-[#f26a1b]' : 'border-white/30 bg-black/70 text-white hover:border-white/60'}`}>
                  {c.label}<ChevronRight className="h-4 w-4 shrink-0 opacity-70" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
