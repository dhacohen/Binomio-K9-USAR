import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronsDown,
  CloudRain,
  Compass,
  Droplets,
  Flashlight,
  Grip,
  Hand,
  Navigation,
  Radar,
  Radio,
  SprayCan,
  Undo2,
  Volume2,
  Wind,
  X,
} from 'lucide-react';
import { UI_TEXT } from '../game/data';
import { HudSnapshot, K9Command, Language } from '../game/types';

interface MobileTouchControlsProps {
  language: Language;
  hud: HudSnapshot;
  onVirtualMove: (strafe: number, forward: number) => void;
  onTouchSprint: (sprinting: boolean) => void;
  onRotateLook: (dx: number, dy: number) => void;
  onToggleCrouch: () => void;
  onContextAction: () => void;
  onDeny: () => void;
  onCommand: (cmd: K9Command) => void;
  onToggleHeadlamp: () => void;
  onWindCheck: () => void;
  onMarkVoid: () => void;
  onIcsSupport: () => void;
  onCycleWeather: () => void;
  onClimb: (v: number) => void;
}

const STICK_RADIUS = 44;

export const MobileTouchControls: React.FC<MobileTouchControlsProps> = ({
  language,
  hud,
  onVirtualMove,
  onTouchSprint,
  onRotateLook,
  onToggleCrouch,
  onContextAction,
  onDeny,
  onCommand,
  onToggleHeadlamp,
  onWindCheck,
  onMarkVoid,
  onIcsSupport,
  onCycleWeather,
  onClimb,
}) => {
  const txt = UI_TEXT[language];
  const isDrone = hud.cameraMode === 'drone';

  // Left Analog Virtual Joystick state (independent pointerId!)
  const stickPointerId = useRef<number | null>(null);
  const stickOrigin = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [stickActive, setStickActive] = useState(false);

  // Right-side Multi-Touch Look Pad state (independent pointerId!)
  const lookPointerId = useRef<number | null>(null);
  const lookLastPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== null) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    stickOrigin.current = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
    stickPointerId.current = e.pointerId;
    setStickActive(true);
    updateStick(e.clientX, e.clientY);
  };

  const updateStick = (clientX: number, clientY: number) => {
    const rawX = clientX - stickOrigin.current.x;
    const rawY = clientY - stickOrigin.current.y;
    const dist = Math.hypot(rawX, rawY);
    const clamped = Math.min(dist, STICK_RADIUS);
    const nx = dist > 0 ? rawX / dist : 0;
    const ny = dist > 0 ? rawY / dist : 0;
    const kx = nx * clamped;
    const ky = ny * clamped;
    setKnobOffset({ x: kx, y: ky });

    const normMag = clamped / STICK_RADIUS;
    if (normMag < 0.14) {
      onVirtualMove(0, 0);
      onTouchSprint(false);
    } else {
      const scaled = (normMag - 0.14) / 0.86;
      const moveX = nx * scaled;
      const moveForward = -ny * scaled;
      onVirtualMove(moveX, moveForward);
      onTouchSprint(moveForward > 0.88 && Math.abs(moveX) < 0.45);
    }
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerId.current) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerId.current) return;
    e.stopPropagation();
    stickPointerId.current = null;
    setStickActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onVirtualMove(0, 0);
    onTouchSprint(false);
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lookPointerId.current = e.pointerId;
    lookLastPos.current = { x: e.clientX, y: e.clientY };
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== lookPointerId.current) return;
    const dx = e.clientX - lookLastPos.current.x;
    const dy = e.clientY - lookLastPos.current.y;
    lookLastPos.current = { x: e.clientX, y: e.clientY };
    onRotateLook(dx, dy);
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== lookPointerId.current) return;
    lookPointerId.current = null;
  };

  const [more, setMore] = useState(false);
  const atHeel = hud.k9State === 'heel' || hud.k9State === 'staying';
  const extra: Array<{ id: string; label: string; icon: React.ReactNode; on?: boolean; go: () => void }> = [
    { id: 'fan', label: txt.cmdFanSearch, icon: <Radar className="h-5 w-5" />, on: hud.k9ActiveCommand === 'fan_search', go: () => onCommand('fan_search') },
    { id: 'direct', label: txt.cmdDirect, icon: <Compass className="h-5 w-5" />, on: hud.k9ActiveCommand === 'direct', go: () => onCommand('direct') },
    { id: 'stay', label: txt.cmdStay, icon: <Hand className="h-5 w-5" />, on: hud.k9ActiveCommand === 'stay', go: () => onCommand('stay') },
    { id: 'bark', label: txt.cmdBark, icon: <Volume2 className="h-5 w-5" />, on: hud.k9Barking, go: () => onCommand('bark') },
    { id: 'water', label: txt.cmdHydrate, icon: <Droplets className="h-5 w-5" />, go: () => onCommand('hydrate') },
    { id: 'wind', label: txt.utilWind, icon: <Wind className="h-5 w-5" />, go: onWindCheck },
    { id: 'mark', label: txt.utilMark, icon: <SprayCan className="h-5 w-5" />, go: onMarkVoid },
    { id: 'crouch', label: language === 'es' ? 'Agacharse' : 'Crouch', icon: <ChevronsDown className="h-5 w-5" />, on: hud.crouching, go: onToggleCrouch },
    { id: 'lamp', label: language === 'es' ? 'Linterna' : 'Lamp', icon: <Flashlight className="h-5 w-5" />, on: hud.headlampOn, go: onToggleHeadlamp },
    ...(hud.level ? [] : [{ id: 'ics', label: `${language === 'es' ? 'Sonda' : 'Probe'} (${hud.supportChargesLeft})`, icon: <Radio className="h-5 w-5" />, go: onIcsSupport },
    { id: 'weather', label: language === 'es' ? 'Clima' : 'Weather', icon: <CloudRain className="h-5 w-5" />, go: onCycleWeather }]),
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none">
      {/* Right-half invisible multi-touch camera look zone */}
      <div
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
        className="pointer-events-auto fixed top-14 right-0 bottom-0 left-[36%] touch-none"
        aria-label={language === 'es' ? 'Área táctil de cámara' : 'Camera touch pad'}
      />

      {/* Left-thumb floating analog virtual joystick */}
      <div
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickUp}
        onPointerCancel={handleStickUp}
        className={`pointer-events-auto fixed left-5 bottom-[max(28px,env(safe-area-inset-bottom))] flex h-[128px] w-[128px] items-center justify-center rounded-full border-2 touch-none transition-opacity ${
          stickActive
            ? 'border-[#e85d04]/85 bg-[#0c1015]/55 opacity-100'
            : 'border-white/30 bg-[#0c1015]/35 opacity-80'
        }`}
        aria-label={language === 'es' ? 'Palanca de movimiento' : 'Movement joystick'}
      >
        <div
          className={`h-12 w-12 rounded-full border transition-colors ${
            stickActive
              ? 'border-orange-200 bg-[#e85d04]/85'
              : 'border-white/50 bg-white/25'
          }`}
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
        />
      </div>

      {/* Right-thumb ergonomic vertical action cluster */}
      {isDrone && (
        <div className="pointer-events-auto fixed right-5 bottom-[max(28px,env(safe-area-inset-bottom))] flex flex-col gap-3">
          {([[1, language === 'es' ? 'Subir' : 'Climb', ArrowUp], [-1, language === 'es' ? 'Bajar' : 'Descend', ArrowDown]] as const).map(([v, name, Icon]) => (
            <button
              key={v}
              type="button"
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onClimb(v); }}
              onPointerUp={() => onClimb(0)}
              onPointerCancel={() => onClimb(0)}
              onContextMenu={(e) => e.preventDefault()}
              className="flex h-16 w-16 touch-none flex-col items-center justify-center rounded-full border-2 border-sky-300/70 bg-[#0c1015]/75 text-[10px] font-bold text-sky-100 active:bg-sky-700/70"
            >
              <Icon className="h-5 w-5" />
              {name}
            </button>
          ))}
        </div>
      )}
      <div className={`fixed right-4 bottom-[max(28px,env(safe-area-inset-bottom))] flex-col items-end gap-3 ${isDrone ? 'hidden' : 'flex'}`}>
        {more && (
          <div className="pointer-events-auto grid w-[min(300px,calc(100vw-32px))] grid-cols-3 gap-2 rounded-xl border border-white/15 bg-[#0c1015]/94 p-2">
            {extra.map((c) => (
              <button key={c.id} type="button" onClick={() => { c.go(); setMore(false); }} className={`flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-lg border px-1 text-[13px] font-medium active:scale-95 ${c.on ? 'border-[#e85d04] bg-[#e85d04]/35 text-white' : 'border-white/12 bg-[#171d24] text-stone-100'}`}>{c.icon}{c.label}</button>
            ))}
          </div>
        )}
        {!more && hud.contextualPrompt && (
          <button type="button" onClick={onContextAction} className="pointer-events-auto flex min-h-14 max-w-[62vw] items-center gap-2 rounded-xl border-2 border-[#fdba74] bg-[#e85d04] px-4 py-2 text-left text-base font-bold leading-tight text-white transition-transform active:scale-95">
            {hud.contextualPrompt.action === 'report' ? <Radio className="h-5 w-5 shrink-0" /> : hud.contextualPrompt.action === 'mark' ? <SprayCan className="h-5 w-5 shrink-0" /> : hud.contextualPrompt.action === 'confirm' ? <Volume2 className="h-5 w-5 shrink-0" /> : <Navigation className="h-5 w-5 shrink-0" />}
            {hud.contextualPrompt.label}
          </button>
        )}
        {!more && hud.contextualPrompt?.alt && (
          <button type="button" onClick={onDeny} className="pointer-events-auto flex min-h-14 max-w-[62vw] items-center gap-2 rounded-xl border-2 border-white/60 bg-[#0c1015]/90 px-4 py-2 text-left text-base font-bold leading-tight text-white transition-transform active:scale-95">
            <X className="h-5 w-5 shrink-0" />{hud.contextualPrompt.alt.label}
          </button>
        )}
        <div className="pointer-events-auto flex items-center gap-3">
          <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/30 bg-[#0c1015]/80 text-xs font-semibold text-white active:scale-95">
            {more ? <X className="h-6 w-6" /> : <><Grip className="h-5 w-5" />{txt.utilMore}</>}
          </button>
          <button type="button" onClick={() => onCommand(atHeel ? 'search' : 'recall')} className="flex h-[76px] w-[76px] flex-col items-center justify-center gap-0.5 rounded-full border-2 border-white/60 bg-[#0c1015]/80 text-sm font-bold text-white transition-transform active:scale-95">
            {atHeel ? <Navigation className="h-6 w-6" /> : <Undo2 className="h-6 w-6" />}{atHeel ? txt.cmdSearch : txt.cmdRecall}
          </button>
        </div>
      </div>
    </div>
  );
};
