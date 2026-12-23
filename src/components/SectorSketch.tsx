import React from 'react';
import { AreaView } from '../game/ops';

interface SectorSketchProps {
  areas: AreaView[];
  current: string | null;
  base: [number, number];
  windToDeg: number;
  radius: number;
  language: 'es' | 'en';
  className?: string;
}

/** Hand sketch of the sector as it goes on an ICS 201 form: north up, command post, work areas and wind. */
export const SectorSketch: React.FC<SectorSketchProps> = ({ areas, current, base, windToDeg, radius, language, className }) => {
  const R = radius + 1;
  return (
    <svg viewBox={`${-R} ${-R} ${R * 2} ${R * 2}`} className={className} role="img" aria-label={language === 'es' ? 'Croquis del sector' : 'Sector sketch'}>
      <circle r={radius} fill="#141a20" stroke="rgba(255,255,255,0.25)" strokeWidth={0.3} strokeDasharray="1.4 1" />
      {areas.map((a) => {
        const now = a.code === current && a.state !== 'worked';
        const stroke = a.state === 'worked' ? (a.result === 'found' ? '#34d399' : '#94a3b8') : now ? '#fb923c' : 'rgba(255,255,255,0.4)';
        return (
          <g key={a.code} transform={`translate(${a.x} ${a.z})`}>
            <circle r={a.r} fill={now ? 'rgba(232,93,4,0.28)' : a.state === 'worked' ? 'rgba(148,163,184,0.16)' : 'rgba(255,255,255,0.05)'} stroke={stroke} strokeWidth={now ? 0.75 : 0.4} />
            <text textAnchor="middle" y={1.5} fontSize={5} fontWeight={700} fill={now ? '#ffd7b5' : '#e7e5e4'} fontFamily="Barlow Condensed, sans-serif">{a.code}</text>
            {a.state === 'worked' && <line x1={-a.r * 0.8} x2={a.r * 0.8} y1={0} y2={0} stroke={stroke} strokeWidth={0.6} />}
          </g>
        );
      })}
      <g transform={`translate(${base[0]} ${base[1]})`}>
        <rect x={-2.6} y={-1.9} width={5.2} height={3.8} rx={0.5} fill="#0ea5e9" />
        <text textAnchor="middle" y={1.25} fontSize={3.4} fontWeight={700} fill="#04121b" fontFamily="Barlow Condensed, sans-serif">{language === 'es' ? 'PC' : 'CP'}</text>
      </g>
      <g transform={`translate(${-radius * 0.76} ${-radius * 0.74})`}>
        <g transform={`rotate(${windToDeg})`} stroke="#7dd3fc" strokeWidth={0.9} fill="none" strokeLinecap="round">
          <line y1={4.2} y2={-4.2} />
          <polyline points="-2,-1.6 0,-4.2 2,-1.6" />
        </g>
      </g>
      <text x={radius * 0.72} y={-radius * 0.68} fontSize={4.4} fontWeight={700} fill="#e7e5e4" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif">N</text>
      <path d={`M ${radius * 0.72} ${-radius * 0.95} l -1.4 3 l 1.4 -0.8 l 1.4 0.8 z`} fill="#e7e5e4" />
    </svg>
  );
};
