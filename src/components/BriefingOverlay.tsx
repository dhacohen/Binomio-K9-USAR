import React, { useMemo, useState } from 'react';
import { CloudRain, MapPin, Play, Users, Volume2, VolumeX } from 'lucide-react';
import {
  BREED_LIST,
  getDeploymentZones,
  HERO_K9_IMAGE,
  PANORAMA_BY_ARCHETYPE,
  SCENARIO_IMAGES,
  SCENARIO_LIST,
  UI_TEXT,
  USAR_MEMBER_ROLES,
  USAR_RESCUER_PORTRAIT_PATH,
  USAR_TEAM_ORDER,
  USAR_TEAMS,
  WEATHER_ORDER,
  WEATHERS,
} from '../game/data';
import type { GraphicsQuality } from '../game/engine';
import { BreedId, Language, RegionGroup, ScenarioId, UsarTeamLevel, WeatherId } from '../game/types';

type FilterTab = 'all' | RegionGroup;

interface BriefingOverlayProps {
  language: Language;
  scenarioId: ScenarioId;
  breedId: BreedId;
  teamLevel: UsarTeamLevel;
  deploymentZoneId: string;
  weatherId: WeatherId;
  dynamicWeather: boolean;
  muted: boolean;
  onLanguageChange: (lang: Language) => void;
  onScenarioChange: (id: ScenarioId) => void;
  onBreedChange: (id: BreedId) => void;
  onTeamLevelChange: (level: UsarTeamLevel) => void;
  onDeploymentZoneChange: (zoneId: string) => void;
  onWeatherChange: (id: WeatherId) => void;
  onDynamicWeatherChange: (enabled: boolean) => void;
  onToggleMute: () => void;
  onStart: () => void;
  tab: 'levels' | 'free';
  onTab: (tab: 'levels' | 'free') => void;
  levels: React.ReactNode;
  quality: GraphicsQuality;
  onQuality: (q: GraphicsQuality) => void;
}

const FILTER_LABELS: Record<Language, Record<FilterTab, string>> = {
  es: {
    all: 'Todos',
    training: 'Práctica',
    americas: 'América',
    world: 'Mundo',
  },
  en: {
    all: 'All',
    training: 'Training',
    americas: 'Americas',
    world: 'World',
  },
};

const LEVEL_RANK: Record<UsarTeamLevel, number> = { light: 0, medium: 1, heavy: 2 };

export const BriefingOverlay: React.FC<BriefingOverlayProps> = ({
  language,
  scenarioId,
  breedId,
  teamLevel,
  deploymentZoneId,
  weatherId,
  dynamicWeather,
  muted,
  onLanguageChange,
  onScenarioChange,
  onBreedChange,
  onTeamLevelChange,
  onDeploymentZoneChange,
  onWeatherChange,
  onDynamicWeatherChange,
  onToggleMute,
  onStart,
  tab,
  onTab,
  levels,
  quality,
  onQuality,
}) => {
  const txt = UI_TEXT[language];
  const [regionFilter, setRegionFilter] = useState<FilterTab>('all');
  const [mobilePanel, setMobilePanel] = useState<'scenario' | 'unit'>('scenario');

  const activeScenario = SCENARIO_LIST.find((s) => s.id === scenarioId) ?? SCENARIO_LIST[0];
  const activeBreed = BREED_LIST.find((b) => b.id === breedId) ?? BREED_LIST[0];
  const deploymentZones = useMemo(() => getDeploymentZones(activeScenario), [activeScenario]);
  const activeTeam = USAR_TEAMS[teamLevel];
  const activeRoles = useMemo(
    () => USAR_MEMBER_ROLES.filter((r) => LEVEL_RANK[r.minLevel] <= LEVEL_RANK[teamLevel]),
    [teamLevel]
  );

  const filteredScenarios = useMemo(() => {
    if (regionFilter === 'all') return SCENARIO_LIST;
    return SCENARIO_LIST.filter((s) => s.regionGroup === regionFilter);
  }, [regionFilter]);

  const statRows: Array<{ label: string; value: number }> = [
    { label: txt.statScent, value: activeBreed.stats.scentRange },
    { label: txt.statSpeed, value: activeBreed.stats.speed },
    { label: txt.statStamina, value: activeBreed.stats.stamina },
    { label: txt.statAgility, value: activeBreed.stats.agility },
    { label: txt.statHeat, value: activeBreed.stats.heatTolerance },
    { label: txt.statObedience, value: activeBreed.stats.obedience },
  ];

  const tabs: FilterTab[] = ['all', 'training', 'americas', 'world'];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 md:p-5">
      {/* Top Bar */}
      <header className="pointer-events-auto flex items-center justify-between gap-6 border-b border-white/10 pb-2.5">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-wide text-[#f3f4f6] md:text-3xl whitespace-nowrap">
            {txt.brand}
          </h1>
          <p className="text-xs text-stone-300 truncate">{txt.subtitle}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center rounded bg-[#0f1318]/90 p-0.5 border border-white/12">
            <button
              type="button"
              onClick={() => onLanguageChange('es')}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                language === 'es' ? 'bg-[#e85d04] text-white' : 'text-stone-300 hover:text-white'
              }`}
            >
              ES
            </button>
            <button
              type="button"
              onClick={() => onLanguageChange('en')}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                language === 'en' ? 'bg-[#e85d04] text-white' : 'text-stone-300 hover:text-white'
              }`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="flex h-8 w-8 items-center justify-center rounded border border-white/12 bg-[#0f1318]/90 text-stone-300 hover:text-white transition-colors shrink-0 cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <div role="tablist" className="pointer-events-auto mt-2 grid w-full shrink-0 grid-cols-2 gap-1 rounded-lg border border-white/12 bg-[#0d1116]/92 p-1 md:max-w-[520px]">
        {([['levels', txt.lvTab], ['free', txt.lvFree]] as const).map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTab(id)} className={`min-h-11 cursor-pointer rounded font-display text-lg font-bold ${tab === id ? 'bg-[#e85d04] text-white' : 'text-stone-200 hover:text-white'}`}>{name}</button>
        ))}
      </div>
      <div role="radiogroup" aria-label={language === 'es' ? 'Calidad gráfica' : 'Graphics quality'} className="pointer-events-auto mt-1.5 flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-[#0d1116]/92 p-1 md:max-w-[520px]">
        <span className="shrink-0 px-2 text-xs text-stone-300">{language === 'es' ? 'Gráficas' : 'Graphics'}</span>
        {(['baja', 'media', 'alta'] as const).map((q) => (
          <button key={q} type="button" role="radio" aria-checked={quality === q} onClick={() => q !== quality && onQuality(q)} className={`min-h-9 flex-1 cursor-pointer rounded text-sm font-semibold ${quality === q ? 'bg-white/20 text-white' : 'text-stone-300 hover:text-white'}`}>
            {language === 'es' ? { baja: 'Fluida', media: 'Media', alta: 'Alta' }[q] : { baja: 'Smooth', media: 'Medium', alta: 'High' }[q]}
          </button>
        ))}
      </div>
      {tab === 'levels' && <div className="flex min-h-0 flex-1 flex-col py-3">{levels}</div>}

      {/* Mobile Panel Switcher (lets phone users access K9 Breed & USAR Team tabs!) */}
      <div className={tab === 'levels' ? 'hidden' : 'contents'}>
      <div className="pointer-events-auto flex md:hidden items-center gap-1 rounded-lg border border-white/12 bg-[#0d1116]/90 p-1 mt-2 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePanel('scenario')}
          className={`flex-1 rounded py-2 text-xs font-semibold transition-colors cursor-pointer ${
            mobilePanel === 'scenario' ? 'bg-[#e85d04] text-white' : 'text-stone-300'
          }`}
        >
          {language === 'es' ? 'Escenario y Clima' : 'Scenario & Weather'}
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('unit')}
          className={`flex-1 rounded py-2 text-xs font-semibold transition-colors cursor-pointer ${
            mobilePanel === 'unit' ? 'bg-[#e85d04] text-white' : 'text-stone-300'
          }`}
        >
          {language === 'es' ? 'Perro K9 y Equipo' : 'K9 Breed & Team'}
        </button>
      </div>

      {/* Center Split: Left Scenarios / Deployment / Weather, Center Live 3D K9 Clear, Right Breed & USAR/ICS Team */}
      <div className="flex flex-1 items-stretch justify-between gap-4 py-3 overflow-hidden min-h-0">
        {/* Left Briefing Panel */}
        <aside
          className={`pointer-events-auto w-full md:max-w-[350px] flex-col gap-2 rounded-lg border border-white/12 bg-[#0d1116]/88 p-3 overflow-hidden ${
            mobilePanel === 'scenario' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <div className="flex items-center justify-between shrink-0">
            <h2 className="font-display text-sm font-semibold tracking-wider text-stone-200 uppercase">
              {txt.scenarioTitle}
            </h2>
            <span className="font-mono text-[11px] text-stone-400 tabular-nums">
              {activeScenario.sectorCode}
            </span>
          </div>

          {/* Segmented Region Filter Tabs */}
          <div className="grid grid-cols-4 gap-1 rounded border border-white/10 bg-[#12161c]/90 p-0.5 shrink-0">
            {tabs.map((tab) => {
              const isActive = regionFilter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setRegionFilter(tab)}
                  className={`rounded-sm px-1.5 py-1 text-[10px] font-semibold tracking-wide transition-colors whitespace-nowrap truncate cursor-pointer ${
                    isActive ? 'bg-[#e85d04] text-white' : 'text-stone-400 hover:text-stone-100'
                  }`}
                >
                  {FILTER_LABELS[language][tab]}
                </button>
              );
            })}
          </div>

          {/* Scrollable Scenario Cards */}
          <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto pr-1 min-h-[110px]">
            {filteredScenarios.map((sc) => {
              const selected = sc.id === scenarioId;
              const metaParts = [
                sc.region[language],
                sc.year ? String(sc.year) : null,
                sc.magnitudeMw ?? null,
              ].filter(Boolean);

              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => onScenarioChange(sc.id)}
                  className={`group flex flex-col overflow-hidden rounded border text-left transition-colors shrink-0 cursor-pointer ${
                    selected
                      ? 'border-[#e85d04] bg-[#171d24]'
                      : 'border-white/10 bg-[#12161c]/85 hover:border-white/25'
                  }`}
                >
                  {(() => {
                    const cardImg =
                      sc.imagePath ??
                      SCENARIO_IMAGES[sc.id] ??
                      PANORAMA_BY_ARCHETYPE[sc.visualArchetype];
                    return cardImg ? (
                      <div className="relative h-[60px] w-full bg-[#1a1f26]">
                        <img
                          src={cardImg}
                          alt={sc.name[language]}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover opacity-88 transition-opacity group-hover:opacity-100"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0d1116]/95 via-[#0d1116]/30 to-transparent" />
                        <div className="absolute bottom-1 left-2.5 right-2.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-display text-[14px] font-semibold leading-tight text-white truncate">
                              {sc.name[language]}
                            </span>
                            <span className="font-mono text-[10px] text-orange-300 tabular-nums shrink-0">
                              {sc.isTraining ? 'IRO' : sc.magnitudeMw ?? sc.sectorCode}
                            </span>
                          </div>
                          <div className="text-[10px] text-stone-300 truncate">
                            {metaParts.join(' · ')}
                          </div>
                        </div>
                      </div>
                    ) : null;
                  })()}
                </button>
              );
            })}
          </div>

          {/* Deployment Zone Selector */}
          <div className="border-t border-white/10 pt-2 shrink-0">
            <div className="mb-1 flex items-center justify-between">
              <span className="flex items-center gap-1 font-display text-xs font-semibold tracking-wider text-stone-200 uppercase">
                <MapPin className="h-3 w-3 text-[#fb923c]" />
                {txt.deployTitle}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              {deploymentZones.map((zone) => {
                const selected = zone.id === deploymentZoneId;
                return (
                  <button
                    key={zone.id}
                    type="button"
                    onClick={() => onDeploymentZoneChange(zone.id)}
                    className={`flex items-center justify-between gap-2 rounded border px-2 py-1 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#e85d04] bg-[#e85d04]/18 text-white'
                        : 'border-white/10 bg-[#12161c]/80 text-stone-300 hover:border-white/25'
                    }`}
                  >
                    <span className="text-[11px] font-medium truncate">{zone.label[language]}</span>
                    <span className="font-mono text-[10px] text-orange-200/85 shrink-0">
                      {zone.exposureTag[language]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Weather Selector */}
          <div className="border-t border-white/10 pt-2 shrink-0">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-semibold tracking-wider text-stone-200 uppercase">
                {txt.weatherTitle}
              </h3>
              <button
                type="button"
                onClick={() => onDynamicWeatherChange(!dynamicWeather)}
                className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dynamicWeather
                    ? 'border-[#e85d04] bg-[#e85d04]/20 text-orange-200'
                    : 'border-white/15 bg-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                <CloudRain className="h-3 w-3" />
                {txt.dynamicLabel}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {WEATHER_ORDER.map((wid) => (
                <button
                  key={wid}
                  type="button"
                  onClick={() => onWeatherChange(wid)}
                  className={`rounded border px-2 py-1 text-[10px] font-medium text-left transition-colors truncate cursor-pointer ${
                    weatherId === wid
                      ? 'border-[#e85d04] bg-[#e85d04]/20 text-white'
                      : 'border-white/10 bg-[#12161c]/80 text-stone-300 hover:border-white/25'
                  }`}
                >
                  {WEATHERS[wid].label[language]}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right K9 Breed + USAR / Incident Command (SCI) Panel */}
        <aside
          className={`pointer-events-auto w-full md:w-[334px] flex-col gap-2.5 rounded-lg border border-white/12 bg-[#0d1116]/88 p-3.5 overflow-y-auto ${
            mobilePanel === 'unit' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <div className="flex items-center justify-between shrink-0">
            <h2 className="font-display text-sm font-semibold tracking-wider text-stone-200 uppercase">
              {txt.breedTitle}
            </h2>
            <span className="font-mono text-[11px] text-stone-400">{activeScenario.teamCode}</span>
          </div>

          <div className="relative h-24 w-full overflow-hidden rounded border border-white/10 bg-[#171c22] shrink-0">
            <img
              src={HERO_K9_IMAGE}
              alt={activeBreed.name[language]}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-top"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0d1116]/95 via-[#0d1116]/25 to-transparent" />
            <div className="absolute bottom-1.5 left-2.5 right-2.5">
              <div className="font-display text-lg font-bold leading-tight text-white">
                {activeBreed.name[language]}
              </div>
              <div className="text-[11px] text-orange-300">
                {activeBreed.certification[language]}
              </div>
            </div>
          </div>

          {/* 7 K9 Breeds including Bretón Español */}
          <div className="grid grid-cols-2 gap-1 shrink-0">
            {BREED_LIST.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onBreedChange(b.id)}
                className={`rounded border px-2 py-1 text-[11px] font-medium text-left transition-colors truncate cursor-pointer ${
                  breedId === b.id
                    ? 'border-[#e85d04] bg-[#e85d04]/20 text-white'
                    : 'border-white/10 bg-[#12161c]/80 text-stone-300 hover:border-white/25'
                }`}
              >
                {b.name[language].replace('Pastor Belga ', '').replace('Pastor ', '')}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-white/10 pt-2 shrink-0">
            {statRows.map((row) => (
              <div key={row.label} className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-stone-300">{row.label}</span>
                  <span className="font-mono text-stone-200 tabular-nums">{row.value}</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-sm bg-white/10">
                  <div className="h-full bg-[#e85d04]" style={{ width: `${row.value}%` }} />
                </div>
              </div>
            ))}
          </div>

          {/* USAR Team Classification & Incident Command (SCI) */}
          <div className="border-t border-white/10 pt-2.5 flex flex-col gap-1.5 shrink-0">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 font-display text-xs font-semibold tracking-wider text-stone-200 uppercase">
                <Users className="h-3.5 w-3.5 text-[#fb923c]" />
                {txt.teamTitle}
              </h3>
              <span className="font-mono text-[10px] text-stone-400 tabular-nums">
                {activeTeam.code} · {activeTeam.personnelCount}p
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {USAR_TEAM_ORDER.map((lvl) => {
                const spec = USAR_TEAMS[lvl];
                const selected = teamLevel === lvl;
                const isRec = activeScenario.recommendedTeamLevel === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => onTeamLevelChange(lvl)}
                    className={`flex flex-col items-center rounded border px-1.5 py-1 text-center transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#e85d04] bg-[#e85d04]/22 text-white'
                        : 'border-white/10 bg-[#12161c]/80 text-stone-300 hover:border-white/25'
                    }`}
                  >
                    <span className="text-[11px] font-semibold whitespace-nowrap">
                      {spec.label[language].replace('USAR ', '')}
                    </span>
                    <span className="font-mono text-[9px] text-orange-200/85 tabular-nums">
                      {spec.personnelCount}p{isRec ? ` · ${txt.recommendedLabel}` : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 rounded border border-white/10 bg-[#12161c]/85 p-2">
              <img
                src={USAR_RESCUER_PORTRAIT_PATH}
                alt={activeTeam.label[language]}
                referrerPolicy="no-referrer"
                className="h-12 w-10 rounded-sm object-cover object-top shrink-0 border border-white/15"
              />
              <p className="text-[10px] leading-snug text-stone-300">
                {activeTeam.description[language]}
              </p>
            </div>

            {/* Active ICS/USAR Roster deployed inside the 3D scene */}
            <div className="grid grid-cols-1 gap-1 pt-0.5">
              {activeRoles.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between text-[10px] text-stone-300 border-b border-white/5 pb-0.5 last:border-b-0"
                >
                  <span className="truncate">{r.label[language]}</span>
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-white/30 shrink-0"
                    style={{ backgroundColor: `#${r.helmetColor.toString(16).padStart(6, '0')}` }}
                  />
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Bottom Launch Bar */}
      <footer className="pointer-events-auto flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-white/12 bg-[#0d1116]/90 px-4 py-2.5">
        <div className="text-[11px] text-stone-300 font-mono truncate">
          {txt.controlsSummary} · [R] {txt.utilSupport}
        </div>
        <button
          type="button"
          onClick={onStart}
          className="flex items-center justify-center gap-2 rounded bg-[#e85d04] px-6 py-2 font-display text-base font-bold tracking-wide text-white hover:bg-[#f26a1b] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="h-4 w-4 fill-current" />
          {txt.startMission}
        </button>
      </footer>
      </div>
    </div>
  );
};
