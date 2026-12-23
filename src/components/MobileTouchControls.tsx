import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  CloudRain,
  Compass,
  Droplets,
  Eye,
  Flashlight,
  Hand,
  Navigation,
  Radar,
  Radio,
  SprayCan,
  Undo2,
  Volume2,
  Wind,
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
  onCommand: (cmd: K9Command) => void;
  onToggleK9Cam: () => void;
  onToggleIr: () => void;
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
  onCommand,
  onToggleK9Cam,
  onToggleIr,
  onToggleHeadlamp,
  onWindCheck,
  onMarkVoid,
  onIcsSupport,
  onCycleWeather,
  onClimb,
}) => {
  const txt = UI_TEXT[language];
  const isK9Cam = hud.cameraMode === 'k9_cam';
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

  const quickCommands: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    active?: boolean;
    onPress: () => void;
  }> = [
    {
      id: 'search',
      label: txt.cmdSearch,
      icon: <Navigation className="h-4 w-4" />,
      active: hud.k9ActiveCommand === 'search',
      onPress: () => onCommand('search'),
    },
    {
      id: 'fan_search',
      label: txt.cmdFanSearch,
      icon: <Radar className="h-4 w-4" />,
      active: hud.k9ActiveCommand === 'fan_search',
      onPress: () => onCommand('fan_search'),
    },
    {
      id: 'direct',
      label: txt.cmdDirect,
      icon: <Compass className="h-4 w-4" />,
      active: hud.k9ActiveCommand === 'direct',
      onPress: () => onCommand('direct'),
    },
    {
      id: 'recall',
      label: txt.cmdRecall,
      icon: <Undo2 className="h-4 w-4" />,
      active: hud.k9ActiveCommand === 'recall',
      onPress: () => onCommand('recall'),
    },
    {
      id: 'stay',
      label: txt.cmdStay,
      icon: <Hand className="h-4 w-4" />,
      active: hud.k9ActiveCommand === 'stay',
      onPress: () => onCommand('stay'),
    },
    {
      id: 'bark',
      label: txt.cmdBark,
      icon: <Volume2 className="h-4 w-4" />,
      active: hud.k9Barking,
      onPress: () => onCommand('bark'),
    },
    {
      id: 'k9cam',
      label: isK9Cam ? (language === 'es' ? 'GUÍA' : 'HANDLER') : language === 'es' ? 'VER PERRO' : 'DOG VIEW',
      icon: <Camera className="h-4 w-4" />,
      active: isK9Cam,
      onPress: onToggleK9Cam,
    },
    ...(isK9Cam
      ? [
          {
            id: 'ir',
            label: txt.utilIr,
            icon: <Eye className="h-4 w-4" />,
            active: hud.k9CamNightVision,
            onPress: onToggleIr,
          },
        ]
      : []),
    {
      id: 'mark',
      label: txt.utilMark,
      icon: <SprayCan className="h-4 w-4 text-[#fb923c]" />,
      onPress: onMarkVoid,
    },
    {
      id: 'hydrate',
      label: txt.cmdHydrate,
      icon: <Droplets className="h-4 w-4" />,
      onPress: () => onCommand('hydrate'),
    },
    {
      id: 'wind',
      label: txt.utilWind,
      icon: <Wind className="h-4 w-4 text-sky-300" />,
      onPress: onWindCheck,
    },
    {
      id: 'lamp',
      label: language === 'es' ? 'Luz' : 'Light',
      icon: <Flashlight className="h-4 w-4" />,
      active: hud.headlampOn,
      onPress: onToggleHeadlamp,
    },
    {
      id: 'ics',
      label: `ICS ${hud.supportChargesLeft}`,
      icon: <Radio className="h-4 w-4 text-sky-300" />,
      onPress: onIcsSupport,
    },
    {
      id: 'weather',
      label: language === 'es' ? 'Clima' : 'Weather',
      icon: <CloudRain className="h-4 w-4" />,
      onPress: onCycleWeather,
    },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none">
      {/* Right-half invisible multi-touch camera look zone */}
      <div
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
        className="pointer-events-auto fixed top-14 right-0 bottom-[68px] left-[36%] touch-none"
        aria-label={language === 'es' ? 'Área táctil de cámara' : 'Camera touch pad'}
      />

      {/* Left-thumb floating analog virtual joystick */}
      <div
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickUp}
        onPointerCancel={handleStickUp}
        className={`pointer-events-auto fixed left-4 bottom-[78px] flex h-[116px] w-[116px] items-center justify-center rounded-full border-2 touch-none transition-opacity ${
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
        <div className="pointer-events-auto fixed right-4 bottom-[86px] flex flex-col gap-3">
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
      <div className={`pointer-events-auto fixed right-4 bottom-[86px] flex-col items-end gap-2.5 ${isDrone ? 'hidden' : 'flex'}`}>
        {hud.contextualPrompt && (
          <button
            type="button"
            onClick={onContextAction}
            className="flex h-12 items-center gap-2 rounded-lg border-2 border-[#fb923c] bg-[#e85d04]/92 px-4 text-xs font-bold text-white active:scale-95 transition-transform"
          >
            {hud.contextualPrompt.action === 'report' ? (
              <Radio className="h-4 w-4" />
            ) : hud.contextualPrompt.action === 'mark' ? (
              <SprayCan className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
            <span className="max-w-[190px] whitespace-normal text-left leading-tight">{hud.contextualPrompt.label}</span>
          </button>
        )}

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleCrouch}
            className={`flex h-12 min-w-[54px] flex-col items-center justify-center rounded-full border text-[9px] font-semibold leading-none active:scale-95 transition-transform ${
              hud.crouching
                ? 'border-[#e85d04] bg-[#e85d04]/88 text-white'
                : 'border-white/30 bg-[#0c1015]/70 text-stone-100'
            }`}
          >
            <span>{hud.crouching ? (language === 'es' ? 'BAJO' : 'LOW') : language === 'es' ? 'AGACH.' : 'CROUCH'}</span>
          </button>

          <button
            type="button"
            onClick={() => onCommand('confirm')}
            className="flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-amber-300/70 bg-[#0c1015]/78 text-[9px] font-bold text-amber-200 active:scale-95 transition-transform"
          >
            <Eye className="h-4 w-4 mb-0.5" />
            <span>{language === 'es' ? 'CONF.' : 'CONF.'}</span>
          </button>
        </div>
      </div>

      {/* Compact single-row horizontal swipeable K9 Command Rail */}
      <div className="pointer-events-auto fixed right-0 bottom-0 left-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar border-t border-white/12 bg-[#0c1015]/90 px-2.5 pt-1.5 pb-[max(8px,env(safe-area-inset-bottom))]">
        {quickCommands.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.onPress}
            className={`flex h-[46px] min-w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded border px-2 text-[9px] font-medium active:scale-95 transition-transform ${
              item.active
                ? 'border-[#e85d04] bg-[#e85d04]/30 text-white'
                : 'border-white/12 bg-[#141a22] text-stone-200'
            }`}
          >
            {item.icon}
            <span className="max-w-[60px] truncate">{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
