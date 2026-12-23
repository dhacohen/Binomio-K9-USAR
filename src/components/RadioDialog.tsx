import React from 'react';
import { Radio } from 'lucide-react';
import { CommandPanel } from '../game/ops';

/** Radio traffic with command, low on the screen so the work stays in view. */
export const RadioDialog: React.FC<{ panel: CommandPanel; onConfirm: () => void }> = ({ panel, onConfirm }) => (
  <div className="pointer-events-auto fixed inset-x-0 bottom-0 z-30 flex justify-center bg-gradient-to-t from-black/85 via-black/60 to-transparent px-3 pb-[max(14px,env(safe-area-inset-bottom))] pt-14">
    <section role="dialog" aria-label={panel.title} className="w-full max-w-2xl">
      <h2 className="mb-2 flex items-center gap-2 text-base font-bold text-white"><Radio className="h-5 w-5 text-[#fb923c]" />{panel.title}</h2>
      <div className="flex max-h-[38vh] flex-col gap-1.5 overflow-y-auto">
        {panel.lines.map((l, i) => (
          <p key={i} className="text-[16px] leading-snug text-white">
            <span className={`mr-1.5 text-sm font-bold ${l.tone === 'risk' ? 'text-red-300' : l.tone === 'care' ? 'text-sky-300' : l.tone === 'order' ? 'text-[#fdba74]' : 'text-stone-300'}`}>{l.label}</span>
            {l.text}
          </p>
        ))}
      </div>
      <button type="button" autoFocus onClick={onConfirm} className="mt-3 min-h-12 w-full cursor-pointer rounded bg-[#e85d04] px-4 py-2 text-base font-semibold text-white hover:bg-[#f26a1b]">{panel.confirm}</button>
    </section>
  </div>
);
