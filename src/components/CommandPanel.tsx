import React from 'react';
import { AlertTriangle, MapPin, MessageCircleQuestion, Radio, Send } from 'lucide-react';
import { USAR_RESCUER_PORTRAIT_PATH } from '../game/data';
import { CommandPanel as Panel } from '../game/ops';
import { Language } from '../game/types';
import { SectorSketch } from './SectorSketch';

interface CommandPanelProps {
  language: Language;
  panel: Panel;
  onAsk: (id: string) => void;
  onConfirm: () => void;
}

/** Incident command on the radio. Covers the screen, so orders and reports cannot be missed. */
export const CommandPanel: React.FC<CommandPanelProps> = ({ language, panel, onAsk, onConfirm }) => {
  const report = panel.kind === 'report';
  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#090c10]/72 p-3">
      <section role="dialog" aria-modal="true" aria-label={panel.title} className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#e85d04]/60 bg-[#0f1318]">
        <header className="flex shrink-0 items-center gap-3 border-b border-white/10 px-4 py-2.5">
          {report ? (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-[#e85d04] text-white"><Send className="h-5 w-5" /></span>
          ) : (
            <img src={USAR_RESCUER_PORTRAIT_PATH} alt="" referrerPolicy="no-referrer" className="h-10 w-9 shrink-0 rounded border border-white/20 object-cover object-top" />
          )}
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold leading-tight text-white">{panel.title}</h2>
            {panel.disclaimer && <p className="text-[11px] leading-tight text-stone-400">{panel.disclaimer}</p>}
          </div>
          <Radio className="ml-auto h-5 w-5 shrink-0 text-[#fb923c]" />
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 sm:flex-row">
          <dl className="flex min-w-0 flex-1 flex-col gap-2 text-[13px] leading-snug">
            {panel.lines.map((l, i) => (
              <div key={i} className={l.tone === 'order' ? 'rounded border-l-4 border-[#e85d04] bg-[#e85d04]/12 px-2.5 py-1.5' : l.tone === 'risk' ? 'rounded border-l-4 border-red-500 bg-red-500/10 px-2.5 py-1.5' : l.tone === 'care' ? 'rounded border-l-4 border-sky-400 bg-sky-400/10 px-2.5 py-1.5' : 'px-0.5'}>
                <dt className="flex items-center gap-1 text-[11px] font-semibold text-stone-400">
                  {l.tone === 'order' && !report && <MapPin className="h-3 w-3 text-[#fb923c]" />}
                  {l.tone === 'risk' && <AlertTriangle className="h-3 w-3 text-red-400" />}
                  {l.label}
                </dt>
                <dd className={l.tone === 'order' ? 'font-semibold text-white' : 'text-stone-100'}>{l.text}</dd>
              </div>
            ))}
            {panel.questions.length > 0 && (
              <div className="mt-0.5 flex flex-col gap-1.5">
                {panel.questions.map((q) => (
                  <div key={q.id}>
                    {q.answer === null ? (
                      <button type="button" onClick={() => onAsk(q.id)} className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded border border-white/20 bg-[#171d24] px-2.5 py-1.5 text-left text-[13px] text-stone-100 hover:border-white/45">
                        <MessageCircleQuestion className="h-4 w-4 shrink-0 text-sky-300" />
                        {q.ask}
                      </button>
                    ) : (
                      <p className="px-0.5"><span className="block text-[11px] font-semibold text-sky-300">{q.ask}</span>{q.answer}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </dl>
          <SectorSketch areas={panel.areas} current={panel.current} base={panel.base} windToDeg={panel.windToDeg} radius={panel.radius} language={language} className="mx-auto h-40 w-40 shrink-0 sm:h-56 sm:w-56" />
        </div>

        <footer className="shrink-0 border-t border-white/10 p-3">
          <button type="button" autoFocus onClick={onConfirm} className="min-h-11 w-full cursor-pointer rounded bg-[#e85d04] px-4 py-2 text-base font-semibold text-white hover:bg-[#f26a1b]">
            {panel.confirm}
          </button>
        </footer>
      </section>
    </div>
  );
};
