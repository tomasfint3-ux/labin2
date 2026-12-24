import {
  Bone,
  Camera,
  ChevronDown,
  ChevronUp,
  FileJson,
  Gamepad2,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ANIMATION_LIST,
  CameraPresetId,
  DockTabId,
  IKTargetId,
  LightingPresetId,
  MaterialModeId,
} from '../types/studio';
import { SOFIA_PROXY_DEFAULT_MORPHS } from '../characters/buildSofiaFromOlgaProxy';
import { SofiaEditableMorphs, useStudioStore } from '../store/useStudioStore';

interface ControlDockProps {
  onExportJSON: () => void;
}

const TABS: Array<{ id: DockTabId; label: string; icon: typeof Play }> = [
  { id: 'sofia', label: 'Sofía', icon: SlidersHorizontal },
  { id: 'animacion', label: 'Animación', icon: Play },
  { id: 'materiales', label: 'Materiales', icon: Palette },
  { id: 'rig', label: 'Rig e IK', icon: Bone },
  { id: 'estudio', label: 'Estudio', icon: Camera },
];

const SOFIA_MORPH_CONTROLS: Array<{ key: keyof SofiaEditableMorphs; label: string }> = [
  { key: 'height_compact', label: 'Compacta' },
  { key: 'hips_curve', label: 'Cadera' },
  { key: 'glutes_volume', label: 'Glúteos' },
  { key: 'torso_short', label: 'Tronco corto' },
  { key: 'torso_width', label: 'Tronco ancho' },
  { key: 'head_round', label: 'Cabeza' },
  { key: 'smile_soft', label: 'Sonrisa' },
  { key: 'brows_warm', label: 'Cejas cálidas' },
  { key: 'mouth_open', label: 'Boca' },
];

const MATERIAL_MODES: Array<{ id: MaterialModeId; label: string }> = [
  { id: 'original', label: 'Texturas PBR' },
  { id: 'arcilla', label: 'Arcilla' },
  { id: 'estilizado', label: 'Estilizado' },
  { id: 'normales', label: 'Normales' },
];

const TINT_SWATCHES = [
  { id: 'blanco', label: 'Neutro', hex: '#ffffff' },
  { id: 'calido', label: 'Cálido', hex: '#f4dfd0' },
  { id: 'musgo', label: 'Bosque', hex: '#d7e6cf' },
  { id: 'frio', label: 'Frío', hex: '#d4e2f2' },
  { id: 'ambar', label: 'Ámbar', hex: '#ebd5b0' },
];

const LIGHTING_PRESETS: Array<{ id: LightingPresetId; label: string }> = [
  { id: 'claro', label: 'Estudio claro' },
  { id: 'dramatico', label: 'Dramático' },
  { id: 'atardecer', label: 'Atardecer' },
];

const CAMERA_PRESETS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'trescuartos', label: '3/4' },
  { id: 'frente', label: 'Frente' },
  { id: 'perfil', label: 'Perfil' },
  { id: 'espalda', label: 'Espalda' },
  { id: 'retrato', label: 'Retrato' },
];

const IK_TARGETS: Array<{ id: IKTargetId; label: string }> = [
  { id: 'none', label: 'Libre' },
  { id: 'rightHand', label: 'Mano der.' },
  { id: 'leftHand', label: 'Mano izq.' },
  { id: 'rightFoot', label: 'Pie der.' },
  { id: 'leftFoot', label: 'Pie izq.' },
  { id: 'head', label: 'Mirada' },
];

export function ControlDock({ onExportJSON }: ControlDockProps) {
  const s = useStudioStore();
  const activeSlot = s.slots.find((sl) => sl.id === s.activeSlotId) ?? s.slots[0] ?? null;
  const isSofiaActive = activeSlot?.id === 'sofia' || activeSlot?.id === 'sofia-stylized';
  const modelMeta = activeSlot?.meta ?? null;
  const isDark = s.lighting === 'dramatico';
  const visibleTabs = isSofiaActive ? TABS : TABS.filter((t) => t.id !== 'sofia');
  const morphsDirty = SOFIA_MORPH_CONTROLS.some(
    (c) => Math.abs(s.sofiaMorphs[c.key] - SOFIA_PROXY_DEFAULT_MORPHS[c.key]) > 0.005,
  );

  const panelBg = isDark ? 'rgba(18, 22, 30, 0.94)' : 'rgba(252, 253, 255, 0.94)';
  const borderClass = isDark ? 'border-white/12' : 'border-slate-900/10';
  const textMain = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const subtleBg = isDark ? 'bg-white/6' : 'bg-slate-900/5';
  const chipIdle = isDark
    ? 'text-slate-300 hover:bg-white/10 hover:text-white border-transparent'
    : 'text-slate-600 hover:bg-slate-900/8 hover:text-slate-900 border-transparent';
  const chipActive = 'bg-blue-700 text-white border-blue-700 shadow-sm';
  const trackColor = isDark ? 'text-white/15' : 'text-slate-900/15';

  const currentSeconds = (s.timelineProgress * s.clipDuration).toFixed(2);
  const totalSeconds = s.clipDuration.toFixed(2);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 sm:px-4">
      <div
        className="pointer-events-auto flex w-full max-w-[940px] min-w-0 flex-col items-center pb-4 transition-transform duration-200 ease-out"
        style={{ transform: s.dockCollapsed ? 'translateY(calc(100% - 32px))' : 'translateY(0)' }}
      >
        <button
          type="button"
          onClick={s.toggleDock}
          style={{ backgroundColor: panelBg }}
          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-t-xl border border-b-0 px-4 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${borderClass} ${textMuted} ${isDark ? 'hover:text-slate-100' : 'hover:text-slate-900'}`}
          title="Atajo de teclado: H"
        >
          {s.dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Mostrar controles</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Ocultar controles</span>
            </>
          )}
        </button>

        <section
          style={{ backgroundColor: panelBg }}
          className={`w-full min-w-0 rounded-2xl border shadow-xl ${borderClass} ${textMain}`}
          aria-label="Panel de controles del personaje 3D"
        >
          <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4 ${borderClass}`}>
            <nav className="studio-scroll flex min-w-0 items-center gap-1 overflow-x-auto" aria-label="Categorías">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = s.activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => s.setActiveTab(tab.id)}
                  className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
                    active ? chipActive : chipIdle
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={s.toggleGameMode}
            className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
              s.gameMode
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : isDark
                  ? 'border-white/15 bg-white/8 text-slate-200 hover:bg-white/14'
                  : 'border-slate-900/12 bg-slate-900/5 text-slate-800 hover:bg-slate-900/10'
            }`}
            title="Probar el personaje con WASD, Shift, Espacio y C"
          >
            <Gamepad2 className="h-3.5 w-3.5" />
            <span>{s.gameMode ? 'Salir de juego' : 'Probar WASD'}</span>
          </button>
        </div>

        <div className="px-4 py-3">
          {s.activeTab === 'sofia' && isSofiaActive && (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`mr-1 text-xs ${textMuted}`}>Outfit</span>
                  <button
                    type="button"
                    onClick={() => s.setSofiaOutfit('pastel')}
                    className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.sofiaOutfit === 'pastel' ? chipActive : chipIdle
                    }`}
                  >
                    Pastel
                  </button>
                  <button
                    type="button"
                    onClick={() => s.setSofiaOutfit('nasa')}
                    className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.sofiaOutfit === 'nasa' ? chipActive : chipIdle
                    }`}
                  >
                    Traje NASA
                  </button>
                  <button
                    type="button"
                    onClick={() => s.setSofiaOutfit('none')}
                    className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.sofiaOutfit === 'none' ? chipActive : chipIdle
                    }`}
                  >
                    Base
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`mr-1 text-xs ${textMuted}`}>Capas</span>
                  <button
                    type="button"
                    onClick={() => s.setSofiaShowHair(!s.sofiaShowHair)}
                    className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.sofiaShowHair ? chipActive : chipIdle
                    }`}
                  >
                    Pelo
                  </button>
                  <button
                    type="button"
                    onClick={() => s.setSofiaShowGlasses(!s.sofiaShowGlasses)}
                    className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.sofiaShowGlasses ? chipActive : chipIdle
                    }`}
                  >
                    Gafas rosas
                  </button>
                  <button
                    type="button"
                    onClick={() => s.setSofiaShowEarrings(!s.sofiaShowEarrings)}
                    className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.sofiaShowEarrings ? chipActive : chipIdle
                    }`}
                  >
                    Aretes coral
                  </button>
                </div>

                {morphsDirty && (
                  <button
                    type="button"
                    onClick={s.resetSofiaMorphs}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs transition-colors ${chipIdle}`}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Restablecer</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-x-4 gap-y-2 pt-0.5 sm:grid-cols-5 lg:grid-cols-9">
                {SOFIA_MORPH_CONTROLS.map((ctrl) => {
                  const value = s.sofiaMorphs[ctrl.key];
                  return (
                    <label key={ctrl.key} className="flex flex-col gap-1 text-[11px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-medium whitespace-nowrap">{ctrl.label}</span>
                        <span className={`font-mono text-[10px] tabular-nums ${textMuted}`}>
                          {Math.round(value * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={value}
                        onChange={(e) => s.setSofiaMorph(ctrl.key, Number(e.target.value))}
                        className={`studio-slider w-full ${trackColor}`}
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {s.activeTab === 'animacion' && (
            <div className="flex flex-col gap-3">
              <div className="studio-scroll flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {s.externalAnims.map((ext) => {
                  const active = !s.gameMode && s.animation === 'external' && s.activeExternalAnimId === ext.id;
                  return (
                    <button
                      key={ext.id}
                      type="button"
                      onClick={() => s.selectExternalAnim(ext.id)}
                      title={`${ext.category} · ${ext.duration.toFixed(1)}s`}
                      className={`h-8 shrink-0 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
                        active ? chipActive : chipIdle
                      }`}
                    >
                      {ext.label}
                    </button>
                  );
                })}
                {s.externalAnims.length > 0 && (
                  <span className={`mx-0.5 h-5 w-px shrink-0 ${isDark ? 'bg-white/14' : 'bg-slate-900/12'}`} aria-hidden="true" />
                )}
                {ANIMATION_LIST.map((clip) => {
                  if (clip.id === 'external') return null;
                  const hasEmbedded = (modelMeta?.animations.length ?? 0) > 0;
                  if (clip.id === 'original' && !hasEmbedded) return null;
                  const active = !s.gameMode && s.animation === clip.id;
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => s.setAnimation(clip.id)}
                      title={clip.shortDesc}
                      className={`h-8 shrink-0 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
                        active ? chipActive : chipIdle
                      }`}
                    >
                      {clip.label}
                    </button>
                  );
                })}
                {s.viewMode === 'comparar' && s.slots.length > 1 && (
                  <button
                    type="button"
                    onClick={() => s.setSyncCompareAnimations(!s.syncCompareAnimations)}
                    className={`ml-auto h-8 shrink-0 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.syncCompareAnimations ? chipActive : chipIdle
                    }`}
                    title="Aplicar la animación seleccionada a todos los modelos en comparativa"
                  >
                    {s.syncCompareAnimations ? 'Sincronizado' : 'Por separado'}
                  </button>
                )}
              </div>

              {s.animation === 'original' && (modelMeta?.animations.length ?? 0) > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-xs ${textMuted}`}>Clips del GLB</span>
                  {modelMeta?.animations.map((name, idx) => (
                    <button
                      key={`${name}-${idx}`}
                      type="button"
                      onClick={() => s.setEmbeddedClipIndex(idx)}
                      className={`h-7 cursor-pointer rounded-md border px-2.5 text-xs transition-colors ${
                        s.embeddedClipIndex === idx ? chipActive : chipIdle
                      }`}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={s.togglePlaying}
                  className={`inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors ${borderClass} ${subtleBg} hover:bg-blue-700 hover:text-white`}
                  aria-label={s.isPlaying ? 'Pausar animación' : 'Reproducir animación'}
                >
                  {s.isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>

                <div className="flex min-w-[160px] flex-1 items-center gap-2.5">
                  <span className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${textMuted}`}>
                    {currentSeconds}s / {totalSeconds}s
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.002}
                    value={s.timelineProgress}
                    onChange={(e) => s.requestScrub(Number(e.target.value))}
                    className={`studio-slider w-full ${trackColor}`}
                    aria-label="Línea de tiempo de animación"
                  />
                </div>

                <div className="flex items-center gap-1">
                  {[0.25, 0.5, 1, 1.5, 2].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => s.setSpeed(sp)}
                      className={`h-7 cursor-pointer rounded-md border px-2 font-mono text-[11px] tabular-nums whitespace-nowrap transition-colors ${
                        s.speed === sp ? chipActive : chipIdle
                      }`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {s.activeTab === 'materiales' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`mr-1 text-xs ${textMuted}`}>Vista</span>
                {MATERIAL_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => s.setMaterialMode(m.id)}
                    className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.materialMode === m.id ? chipActive : chipIdle
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {s.materialMode === 'original' && (
                <>
                  <label className="flex min-w-[140px] items-center gap-2 text-xs">
                    <span className={`whitespace-nowrap ${textMuted}`}>Reflejo</span>
                    <input
                      type="range"
                      min={0.2}
                      max={2.2}
                      step={0.05}
                      value={s.envIntensity}
                      onChange={(e) => s.setEnvIntensity(Number(e.target.value))}
                      className={`studio-slider w-24 ${trackColor}`}
                    />
                    <span className={`font-mono text-[11px] tabular-nums ${textMuted}`}>
                      {s.envIntensity.toFixed(1)}
                    </span>
                  </label>

                  <div className="flex items-center gap-1.5">
                    <span className={`mr-1 text-xs ${textMuted}`}>Tinte</span>
                    {TINT_SWATCHES.map((sw) => {
                      const active = s.tintColor === sw.hex;
                      return (
                        <button
                          key={sw.id}
                          type="button"
                          onClick={() => s.setTintColor(sw.hex)}
                          title={sw.label}
                          aria-label={`Tinte ${sw.label}`}
                          className={`h-6 w-6 cursor-pointer rounded-full border-2 transition-transform hover:scale-110 ${
                            active ? 'border-blue-600 scale-105' : isDark ? 'border-white/25' : 'border-slate-300'
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      );
                    })}
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => s.setEyeGaze(!s.eyeGaze)}
                className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  s.eyeGaze ? chipActive : chipIdle
                }`}
              >
                Mirada a cámara
              </button>
            </div>
          )}

          {s.activeTab === 'rig' && (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => s.setShowSkeleton(!s.showSkeleton)}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.showSkeleton ? chipActive : chipIdle
                    }`}
                  >
                    <Bone className="h-3.5 w-3.5" />
                    <span>Esqueleto</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => s.setShowWireframe(!s.showWireframe)}
                    className={`h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.showWireframe ? chipActive : chipIdle
                    }`}
                  >
                    Malla
                  </button>
                  <button
                    type="button"
                    onClick={() => s.setShowRuler(!s.showRuler)}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.showRuler ? chipActive : chipIdle
                    }`}
                  >
                    <Ruler className="h-3.5 w-3.5" />
                    <span>Regla métrica</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`mr-1 text-xs ${textMuted}`}>IK en vivo</span>
                  {IK_TARGETS.map((ik) => (
                    <button
                      key={ik.id}
                      type="button"
                      onClick={() => s.setIKTarget(ik.id)}
                      className={`h-8 cursor-pointer rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        s.ikTarget === ik.id ? chipActive : chipIdle
                      }`}
                    >
                      {ik.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-0.5">
                <label className="flex items-center gap-2.5 text-xs">
                  <span className="font-medium whitespace-nowrap">Altura</span>
                  <input
                    type="range"
                    min={1.2}
                    max={2.4}
                    step={0.02}
                    value={s.modelHeight}
                    onChange={(e) => s.setModelHeight(Number(e.target.value))}
                    className={`studio-slider w-28 ${trackColor}`}
                  />
                  <span className={`font-mono text-[11px] tabular-nums ${textMuted}`}>
                    {s.modelHeight.toFixed(2)} m
                  </span>
                </label>

                <label className="flex items-center gap-2.5 text-xs">
                  <span className="font-medium whitespace-nowrap">Orientación</span>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={5}
                    value={s.modelYawOffset}
                    onChange={(e) => s.setModelYawOffset(Number(e.target.value))}
                    className={`studio-slider w-28 ${trackColor}`}
                  />
                  <span className={`font-mono text-[11px] tabular-nums ${textMuted}`}>
                    {s.modelYawOffset}°
                  </span>
                </label>

                {(s.modelHeight !== 1.82 || s.modelYawOffset !== 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      s.setModelHeight(1.82);
                      s.setModelYawOffset(0);
                    }}
                    className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs transition-colors ${chipIdle}`}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Restablecer</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {s.activeTab === 'estudio' && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`mr-1 text-xs ${textMuted}`}>Luz</span>
                {LIGHTING_PRESETS.map((lp) => (
                  <button
                    key={lp.id}
                    type="button"
                    onClick={() => s.setLighting(lp.id)}
                    className={`h-8 cursor-pointer rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.lighting === lp.id ? chipActive : chipIdle
                    }`}
                  >
                    {lp.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`mr-1 text-xs ${textMuted}`}>Cámara</span>
                {CAMERA_PRESETS.map((cp) => (
                  <button
                    key={cp.id}
                    type="button"
                    onClick={() => s.triggerCameraPreset(cp.id)}
                    className={`h-8 cursor-pointer rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      s.cameraPreset === cp.id ? chipActive : chipIdle
                    }`}
                  >
                    {cp.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => s.setAutoTurntable(!s.autoTurntable)}
                  className={`h-8 cursor-pointer rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    s.autoTurntable ? chipActive : chipIdle
                  }`}
                >
                  Giro 360°
                </button>
              </div>

              <button
                type="button"
                onClick={onExportJSON}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${chipIdle}`}
              >
                <FileJson className="h-3.5 w-3.5" />
                <span>Guardar JSON</span>
              </button>
            </div>
          )}
        </div>
        </section>
      </div>
    </div>
  );
}
