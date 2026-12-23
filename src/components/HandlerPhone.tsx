import React from 'react';
import { AlertTriangle, BatteryFull, ClipboardList, Drone, MapIcon, MapPin, MessageCircleQuestion, RotateCcw, SignalHigh } from 'lucide-react';
import { UI_TEXT } from '../game/data';
import { PhoneTab, PhoneView } from '../game/ops';
import { HudSnapshot, Language } from '../game/types';
import { SectorMapView } from './SectorMapView';

interface HandlerPhoneProps {
  language: Language;
  phone: PhoneView;
  hud: HudSnapshot;
  onTab: (tab: PhoneTab | null) => void;
  onAsk: (id: string) => void;
  onReplay: () => void;
  onDrone: () => void;
}

/** The phone the handler carries: orders, map and the drone's camera in one place. */
export const HandlerPhone: React.FC<HandlerPhoneProps> = ({ language, phone, hud, onTab, onAsk, onReplay, onDrone }) => {
  const txt = UI_TEXT[language], now = new Date();
  const tabs: Array<[PhoneTab, React.ReactNode]> = [['orders', <ClipboardList key="o" className="h-5 w-5" />], ['map', <MapIcon key="m" className="h-5 w-5" />], ['drone', <Drone key="d" className="h-5 w-5" />]];
  return (
    <div className="pointer-events-auto fixed inset-0 z-20 flex items-end justify-center bg-black/35 p-2 landscape:items-center" onClick={(e) => { if (e.target === e.currentTarget) onTab(null); }}>
      <section role="dialog" aria-modal="true" aria-label={txt.utilPhone} className="flex h-[86dvh] w-full max-w-[440px] flex-col overflow-hidden rounded-[30px] border-[7px] border-[#1b1e22] bg-[#0e1216] outline outline-1 outline-white/15 landscape:h-[96dvh] landscape:max-w-[860px]">
        <div className="flex shrink-0 items-center justify-between px-5 pb-1 pt-2 text-xs font-semibold text-stone-200 tabular-nums">
          <span>{`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`}</span>
          <span className="flex items-center gap-1.5"><SignalHigh className="h-3.5 w-3.5" /><BatteryFull className="h-4 w-4" /></span>
        </div>

        <div className="min-h-0 flex-1">
          {phone.tab === 'orders' && (
            <div className="flex h-full flex-col gap-3 overflow-y-auto px-4 pb-4 pt-1">
              <h2 className="font-display text-2xl font-bold text-white">{phone.title}</h2>
              {phone.level && (
                <div className="rounded-lg border border-sky-400/40 px-3 py-2 text-[15px] leading-snug text-stone-100">
                  <strong className="text-white">{phone.level.name}</strong>
                  <p>{phone.level.pass}</p>
                </div>
              )}
              <dl className="flex flex-col gap-2.5 text-[15px] leading-snug">
                {phone.lines.map((l, i) => (
                  <div key={i} className={l.tone === 'order' ? 'rounded-lg bg-[#e85d04]/20 px-3 py-2' : l.tone === 'risk' ? 'rounded-lg bg-red-500/15 px-3 py-2' : ''}>
                    <dt className="flex items-center gap-1.5 text-[13px] font-semibold text-stone-400">
                      {l.tone === 'order' && <MapPin className="h-3.5 w-3.5 text-[#fb923c]" />}
                      {l.tone === 'risk' && <AlertTriangle className="h-3.5 w-3.5 text-red-400" />}
                      {l.label}
                    </dt>
                    <dd className={l.tone === 'order' ? 'font-semibold text-white' : 'text-stone-100'}>{l.text}</dd>
                  </div>
                ))}
              </dl>
              {phone.questions.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-[13px] font-semibold text-stone-400">{txt.phoneAsk}</h3>
                  {phone.questions.map((q) => q.answer === null ? (
                    <button key={q.id} type="button" onClick={() => onAsk(q.id)} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-white/20 bg-[#171d24] px-3 py-2 text-left text-[15px] text-white hover:border-white/45">
                      <MessageCircleQuestion className="h-5 w-5 shrink-0 text-sky-300" />{q.ask}
                    </button>
                  ) : (
                    <p key={q.id} className="text-[15px] leading-snug text-stone-100"><span className="block text-[13px] font-semibold text-sky-300">{q.ask}</span>{q.answer}</p>
                  ))}
                </div>
              )}
              {phone.level && phone.level.rules.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-[13px] font-semibold text-stone-400">{txt.lvRules}</h3>
                  {phone.level.rules.map((q) => <p key={q.text} className="text-[15px] leading-snug text-stone-100">{q.text}<span className="block text-xs text-sky-200">{txt.lvSource}: {q.source}</span></p>)}
                </div>
              )}
              {phone.canReplay && (
                <button type="button" onClick={onReplay} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-1 text-left text-[15px] font-semibold text-sky-300 hover:text-sky-200">
                  <RotateCcw className="h-4 w-4" />{txt.phoneReplay}
                </button>
              )}
              {phone.disclaimer && <p className="text-xs text-stone-500">{phone.disclaimer}</p>}
            </div>
          )}
          {phone.tab === 'map' && phone.map && <SectorMapView language={language} map={phone.map} />}
          {phone.tab === 'drone' && hud.drone && (
            <div className="flex h-full flex-col gap-4 overflow-y-auto px-4 pb-4 pt-1">
              <h2 className="font-display text-2xl font-bold text-white">{txt.droneTitle}</h2>
              <p className="text-[15px] leading-snug text-stone-100">{txt.phoneDroneText}</p>
              <p className="text-[15px] text-stone-300">{txt.phoneBatteries}: <strong className="text-white tabular-nums">{hud.drone.packs}</strong></p>
              <button type="button" onClick={onDrone} disabled={hud.drone.returning || (!hud.drone.flying && hud.drone.packs <= 0)} className="min-h-12 cursor-pointer rounded-lg bg-[#e85d04] px-4 text-base font-semibold text-white hover:bg-[#f26a1b] disabled:cursor-default disabled:bg-[#2a2f36] disabled:text-stone-400">{txt.phoneDroneAsk}</button>
              {hud.radioMessage && <p className="text-[15px] font-medium text-amber-200">{hud.radioMessage.text}</p>}
            </div>
          )}
        </div>

        <nav className="grid shrink-0 grid-cols-3 border-t border-white/10">
          {tabs.map(([id, icon]) => (
            <button key={id} type="button" onClick={() => onTab(id)} aria-current={phone.tab === id} className={`flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 text-xs font-semibold ${phone.tab === id ? 'text-[#fb923c]' : 'text-stone-300 hover:text-white'}`}>
              {icon}{txt.phoneTabs[id]}
            </button>
          ))}
        </nav>
        <button type="button" autoFocus onClick={() => onTab(null)} className="min-h-12 shrink-0 cursor-pointer bg-[#171d24] text-[15px] font-semibold text-white hover:bg-[#1f2730]">{txt.radioClose}</button>
      </section>
    </div>
  );
};
