import React from 'react';
import { MapIcon, X } from 'lucide-react';
import { UI_TEXT } from '../game/data';
import { SectorMap } from '../game/ops';
import { HudSnapshot, Language } from '../game/types';

interface SectorMapViewProps {
  language: Language;
  map: SectorMap;
  radio: HudSnapshot['radioMessage'];
  onClose: () => void;
}

const FONT = 'Barlow Condensed, sans-serif';
const path = (t: Array<[number, number]>) => t.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join('');

/** The handler's map of the sector: north up, one source of truth with command's areas and the painted marks. */
export const SectorMapView: React.FC<SectorMapViewProps> = ({ language, map, radio, onClose }) => {
  const txt = UI_TEXT[language], L = txt.mapLegend, R = map.radius + 0.5, big = map.radius;
  const status = (a: SectorMap['areas'][number]): [string, string] => {
    if (a.state === 'worked') return a.result === 'found' ? [L.found, '#34d399'] : [L.clear, '#cbd5e1'];
    if (a.painted !== 'none') return [L.unreported, '#fbbf24'];
    return a.code === map.current ? [`${Math.round(a.covered * 100)}% ${txt.coveredLabel}`, '#fb923c'] : [L.pending, '#a8a29e'];
  };
  return (
    <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-[#090c10]/80 p-2 sm:p-4">
      <section role="dialog" aria-modal="true" aria-label={txt.mapTitle} className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-white/20 bg-[#0f1318]">
        <header className="flex shrink-0 items-center gap-2 border-b border-white/10 px-3 py-2">
          <MapIcon className="h-5 w-5 text-[#fb923c]" />
          <h2 className="font-display text-lg font-bold text-white">{txt.mapTitle}</h2>
          <button type="button" onClick={onClose} aria-label={txt.mapClose} className="ml-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded border border-white/20 text-stone-200 hover:border-white/45">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 landscape:flex-row sm:flex-row">
          <svg viewBox={`${-R} ${-R} ${R * 2} ${R * 2}`} role="img" aria-label={txt.mapTitle} className="mx-auto aspect-square w-full max-w-[min(100%,calc(100dvh-210px))] shrink-0 landscape:w-[calc(100dvh-90px)] landscape:max-w-[62%] sm:max-w-[62%]">
            <defs>
              <clipPath id="sector-edge"><circle r={big} /></clipPath>
            </defs>
            <circle r={big} fill="#171d24" />
            <g clipPath="url(#sector-edge)">
              {map.photo && <image href={map.photo} x={-big} y={-big} width={big * 2} height={big * 2} preserveAspectRatio="none" />}
              {map.photo && <circle r={big} fill="rgba(9,12,16,0.28)" />}
              {map.cells.map(([x, z], i) => <rect key={i} x={x - 0.5} y={z - 0.5} width={1} height={1} fill="rgba(56,189,248,0.42)" />)}
              <path d={path(map.dogTrail)} fill="none" stroke="#fde047" strokeWidth={0.22} strokeOpacity={0.75} strokeLinejoin="round" />
              <path d={path(map.handlerTrail)} fill="none" stroke="#ffffff" strokeWidth={0.32} strokeDasharray="0.9 0.6" strokeLinejoin="round" />
            </g>
            <circle r={big} fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth={0.2} />
            {map.areas.map((a) => {
              const [label, color] = status(a), worked = a.state === 'worked', q = Math.min(a.r, 3.4);
              return (
                <g key={a.code} transform={`translate(${a.x} ${a.z})`}>
                  <circle r={a.r} fill="none" stroke={color} strokeWidth={a.code === map.current ? 0.42 : 0.26} strokeDasharray={worked || a.painted !== 'none' ? undefined : '1.1 0.7'} />
                  {(worked ? a.result : a.painted) === 'clear' && <path d={`M${-q * 0.7} ${-q * 0.7}L${q * 0.7} ${q * 0.7}M${q * 0.7} ${-q * 0.7}L${-q * 0.7} ${q * 0.7}`} stroke={color} strokeWidth={0.3} strokeOpacity={0.75} />}
                  {(worked ? a.result : a.painted) === 'found' && (
                    <g transform={`translate(0 ${q * 0.45})`}>
                      <circle r={1.05} fill="#e85d04" stroke="#fff" strokeWidth={0.18} />
                      <text textAnchor="middle" y={0.55} fontSize={1.6} fontWeight={700} fill="#fff" fontFamily={FONT}>V</text>
                    </g>
                  )}
                  {a.access !== null && (
                    <g transform={`rotate(${a.access})`}>
                      <path d={`M0 ${-a.r - 1.5}V${-a.r + 0.7}M-0.8 ${-a.r - 0.2}L0 ${-a.r + 0.8}L0.8 ${-a.r - 0.2}`} fill="none" stroke="#7dd3fc" strokeWidth={0.36} strokeLinecap="round" strokeLinejoin="round" />
                    </g>
                  )}
                  <text textAnchor="middle" y={-a.r + 2} fontSize={2.1} fontWeight={700} fill={color} stroke="#0b0f13" strokeWidth={0.5} paintOrder="stroke" fontFamily={FONT}>{a.code}</text>
                  <title>{`${a.code}: ${label}`}</title>
                </g>
              );
            })}
            <g transform={`translate(${map.base[0]} ${map.base[1]})`}>
              <rect x={-1.3} y={-0.95} width={2.6} height={1.9} rx={0.25} fill="#0ea5e9" stroke="#04121b" strokeWidth={0.12} />
              <text textAnchor="middle" y={0.62} fontSize={1.7} fontWeight={700} fill="#04121b" fontFamily={FONT}>{language === 'es' ? 'PC' : 'CP'}</text>
            </g>
            {map.crew && <rect x={map.crew[0] - 0.5} y={map.crew[1] - 0.5} width={1} height={1} fill="#34d399" stroke="#04121b" strokeWidth={0.14} />}
            <circle cx={map.dog[0]} cy={map.dog[1]} r={0.62} fill="#fde047" stroke="#1c1917" strokeWidth={0.18} />
            <g transform={`translate(${map.handler.x} ${map.handler.z}) rotate(${map.handler.yawDeg})`}>
              <path d="M0 -1.35L0.95 1L0 0.5L-0.95 1Z" fill="#ffffff" stroke="#1c1917" strokeWidth={0.18} />
            </g>
            <g transform={`translate(${-big * 0.8} ${-big * 0.8}) rotate(${map.windToDeg})`} stroke="#7dd3fc" strokeWidth={0.42} fill="none" strokeLinecap="round">
              <path d="M0 2V-2M-0.95 -0.8L0 -2L0.95 -0.8" />
            </g>
            <text x={big * 0.82} y={-big * 0.74} fontSize={2.3} fontWeight={700} fill="#e7e5e4" textAnchor="middle" fontFamily={FONT}>N</text>
            <path d={`M${big * 0.82} ${-big * 0.92}l-0.75 1.6l0.75 -0.4l0.75 0.4z`} fill="#e7e5e4" />
          </svg>
          <div className="flex min-w-0 flex-1 flex-col gap-3 text-[13px] leading-snug">
            <ul className="flex flex-col gap-1.5">
              {map.areas.map((a) => {
                const [label, color] = status(a);
                return (
                  <li key={a.code} className={`rounded border-l-4 bg-white/5 px-2 py-1.5 ${a.code === map.current ? 'ring-1 ring-[#e85d04]/70' : ''}`} style={{ borderLeftColor: color }}>
                    <span className="block font-semibold text-white">{a.code} · {a.name}</span>
                    <span style={{ color }}>{label}</span>
                    {a.hazard && <span className="mt-0.5 block text-[12px] text-sky-200">{a.hazard}</span>}
                  </li>
                );
              })}
            </ul>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px] text-stone-300">
              <li className="flex items-center gap-1.5"><svg viewBox="-2 -2 4 4" className="h-3.5 w-3.5"><path d="M0 -1.5L1.1 1.2L0 0.6L-1.1 1.2Z" fill="#fff" /></svg>{L.handler}</li>
              <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-[#fde047]" />{L.dog}</li>
              <li className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-white" />{L.trail}</li>
              <li className="flex items-center gap-1.5"><span className="h-3 w-3 bg-sky-400/60" />{L.cells}</li>
              {map.areas.some((a) => a.access !== null) && <li className="flex items-center gap-1.5"><span className="text-sky-300">➝</span>{L.way}</li>}
            </ul>
            {radio && <p className="rounded border border-white/20 bg-[#171d24] px-2.5 py-1.5 text-stone-100">{radio.text}</p>}
          </div>
        </div>
        <footer className="shrink-0 border-t border-white/10 p-2.5">
          <button type="button" autoFocus onClick={onClose} className="min-h-11 w-full cursor-pointer rounded bg-[#e85d04] px-4 py-2 text-base font-semibold text-white hover:bg-[#f26a1b]">{txt.mapClose}</button>
        </footer>
      </section>
    </div>
  );
};
