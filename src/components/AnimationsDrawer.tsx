import { useEffect, useRef } from 'react';
import { Pause, Play, Upload, X } from 'lucide-react';
import { ANIMATION_LIST, AnimationId } from '../types/studio';
import { useStudioStore } from '../store/useStudioStore';

interface AnimationsDrawerProps {
  onImportAnimations: (files: File[]) => void;
}

export function AnimationsDrawer({ onImportAnimations }: AnimationsDrawerProps) {
  const animInputRef = useRef<HTMLInputElement>(null);
  const show = useStudioStore((s) => s.showAnimationsDrawer);
  const setShow = useStudioStore((s) => s.setShowAnimationsDrawer);
  const animation = useStudioStore((s) => s.animation);
  const setAnimation = useStudioStore((s) => s.setAnimation);
  const externalAnims = useStudioStore((s) => s.externalAnims);
  const activeExternalAnimId = useStudioStore((s) => s.activeExternalAnimId);
  const selectExternalAnim = useStudioStore((s) => s.selectExternalAnim);
  const embeddedClipIndex = useStudioStore((s) => s.embeddedClipIndex);
  const setEmbeddedClipIndex = useStudioStore((s) => s.setEmbeddedClipIndex);
  const slots = useStudioStore((s) => s.slots);
  const activeSlotId = useStudioStore((s) => s.activeSlotId);
  const activeSlot = slots.find((sl) => sl.id === activeSlotId) ?? slots[0] ?? null;
  const modelMeta = activeSlot?.meta ?? null;
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  const speed = useStudioStore((s) => s.speed);
  const setSpeed = useStudioStore((s) => s.setSpeed);
  const gameMode = useStudioStore((s) => s.gameMode);
  const clipDuration = useStudioStore((s) => s.clipDuration);
  const timelineProgress = useStudioStore((s) => s.timelineProgress);
  const requestScrub = useStudioStore((s) => s.requestScrub);
  const lighting = useStudioStore((s) => s.lighting);

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShow(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [show, setShow]);

  if (!show) return null;

  const isDark = lighting === 'dramatico';
  const panelBg = isDark ? 'rgba(18, 22, 30, 0.96)' : 'rgba(252, 253, 255, 0.96)';
  const borderClass = isDark ? 'border-white/12' : 'border-slate-900/12';
  const textMain = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const rowIdle = isDark
    ? 'border-transparent hover:bg-white/8 text-slate-200'
    : 'border-transparent hover:bg-slate-900/5 text-slate-800';
  const rowActive = isDark
    ? 'border-blue-500/50 bg-blue-600/20 text-white'
    : 'border-blue-600/30 bg-blue-50 text-blue-950';
  const trackColor = isDark ? 'text-white/15' : 'text-slate-900/15';

  const embeddedClips = modelMeta?.animations ?? [];
  const proceduralClips = ANIMATION_LIST.filter((c) => c.id !== 'original' && c.id !== 'external');

  const handleSelectProcedural = (id: AnimationId) => {
    setAnimation(id);
  };

  const handleSelectEmbedded = (index: number) => {
    setEmbeddedClipIndex(index);
    setAnimation('original');
  };

  const handleAnimFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) onImportAnimations(files);
    e.target.value = '';
  };

  return (
    <aside
      style={{ backgroundColor: panelBg }}
      className={`fixed top-16 right-5 z-30 flex max-h-[calc(100vh-140px)] w-[min(320px,calc(100vw-40px))] flex-col overflow-hidden rounded-2xl border shadow-2xl ${borderClass} ${textMain}`}
      aria-label="Lista de animaciones"
    >
      {/* Header */}
      <div className={`flex items-center justify-between border-b px-4 py-3 ${borderClass}`}>
        <div>
          <h2 className="font-display text-sm font-semibold">Animaciones</h2>
          <p className={`text-[11px] tabular-nums ${textMuted}`}>
            {externalAnims.length + embeddedClips.length + proceduralClips.length} disponibles
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShow(false)}
          className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors ${
            isDark ? 'text-slate-400 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-900/8 hover:text-slate-900'
          }`}
          aria-label="Cerrar panel de animaciones"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Add animation CTA */}
      <div className={`border-b px-3 py-2.5 ${borderClass}`}>
        <input
          ref={animInputRef}
          type="file"
          accept=".fbx,.glb,.gltf"
          multiple
          onChange={handleAnimFileChange}
          className="hidden"
          aria-label="Subir animaciones FBX, GLB o GLTF"
        />
        <button
          type="button"
          onClick={() => animInputRef.current?.click()}
          className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-medium text-white transition-colors hover:bg-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Subir animación (.fbx / .glb)</span>
        </button>
      </div>

      {/* Scrollable list */}
      <div className="studio-scroll flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {externalAnims.length > 0 && (
          <div className="space-y-1.5">
            <p className={`px-2 text-[11px] font-semibold tracking-wide ${textMuted}`}>
              Animaciones aplicadas (FBX)
            </p>
            {externalAnims.map((clip) => {
              const active = !gameMode && animation === 'external' && activeExternalAnimId === clip.id;
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => selectExternalAnim(clip.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
                    active ? rowActive : rowIdle
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">{clip.label}</div>
                    <div className={`text-[11px] tabular-nums ${textMuted}`}>
                      {clip.category} · {clip.duration.toFixed(1)}s
                    </div>
                  </div>
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      active ? 'bg-blue-700 text-white' : isDark ? 'bg-white/8 text-slate-300' : 'bg-slate-900/6 text-slate-600'
                    }`}
                  >
                    {active && isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {embeddedClips.length > 0 && (
          <div className="space-y-1.5">
            <p className={`px-2 text-[11px] font-semibold tracking-wide ${textMuted}`}>
              Incluidas en el modelo
            </p>
            {embeddedClips.map((clipName, idx) => {
              const active = !gameMode && animation === 'original' && embeddedClipIndex === idx;
              return (
                <button
                  key={`${clipName}-${idx}`}
                  type="button"
                  onClick={() => handleSelectEmbedded(idx)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
                    active ? rowActive : rowIdle
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">{clipName}</div>
                    <div className={`text-[11px] ${textMuted}`}>Animación original del modelo</div>
                  </div>
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      active ? 'bg-blue-700 text-white' : isDark ? 'bg-white/8 text-slate-300' : 'bg-slate-900/6 text-slate-600'
                    }`}
                  >
                    {active && isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="space-y-1.5">
          <p className={`px-2 text-[11px] font-semibold tracking-wide ${textMuted}`}>
            Movimientos procedurales
          </p>
          {proceduralClips.map((clip) => {
            const active = !gameMode && animation === clip.id;
            return (
              <button
                key={clip.id}
                type="button"
                onClick={() => handleSelectProcedural(clip.id)}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
                  active ? rowActive : rowIdle
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">{clip.label}</div>
                  <div className={`truncate text-[11px] ${textMuted}`}>{clip.shortDesc}</div>
                </div>
                <span
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    active ? 'bg-blue-700 text-white' : isDark ? 'bg-white/8 text-slate-300' : 'bg-slate-900/6 text-slate-600'
                  }`}
                >
                  {active && isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact playback footer */}
      <div className={`space-y-2.5 border-t px-4 py-3 ${borderClass}`}>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={togglePlaying}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-blue-700 text-white transition-colors hover:bg-blue-600"
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.002}
            value={timelineProgress}
            onChange={(e) => requestScrub(Number(e.target.value))}
            className={`studio-slider flex-1 ${trackColor}`}
            aria-label="Posición de reproducción"
          />
          <span className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${textMuted}`}>
            {(timelineProgress * clipDuration).toFixed(1)}s
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className={`text-[11px] ${textMuted}`}>Velocidad</span>
          <div className="flex items-center gap-1">
            {[0.5, 1, 1.5, 2].map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`h-6 cursor-pointer rounded-md border px-2 font-mono text-[11px] tabular-nums transition-colors ${
                  speed === sp
                    ? 'border-blue-700 bg-blue-700 text-white'
                    : isDark
                      ? 'border-white/10 text-slate-300 hover:bg-white/10'
                      : 'border-slate-900/10 text-slate-600 hover:bg-slate-900/6'
                }`}
              >
                {sp}×
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
