import { useCallback, useEffect, useRef } from 'react';
import { AnimationsDrawer } from './components/AnimationsDrawer';
import { CompareTableModal } from './components/CompareTableModal';
import { ControlDock } from './components/ControlDock';
import { GuideModal } from './components/GuideModal';
import { SlotBar } from './components/SlotBar';
import { TopBar } from './components/TopBar';
import { Viewport3D } from './components/Viewport3D';
import { StudioEngine } from './engine/StudioEngine';
import { useStudioStore } from './store/useStudioStore';

export default function App() {
  const engineRef = useRef<StudioEngine | null>(null);
  const gameMode = useStudioStore((s) => s.gameMode);
  const viewMode = useStudioStore((s) => s.viewMode);
  const slotsCount = useStudioStore((s) => s.slots.length);
  const lighting = useStudioStore((s) => s.lighting);
  const isLoadingModel = useStudioStore((s) => s.isLoadingModel);
  const loadProgress = useStudioStore((s) => s.loadProgress);
  const loadingLabel = useStudioStore((s) => s.loadingLabel);
  const loadError = useStudioStore((s) => s.loadError);
  const toast = useStudioStore((s) => s.toast);
  const clearToast = useStudioStore((s) => s.clearToast);

  const handleEngineReady = useCallback((engine: StudioEngine | null) => {
    engineRef.current = engine;
  }, []);

  const handleImportFiles = useCallback((files: File[]) => {
    void engineRef.current?.importExternalFiles(files);
  }, []);

  const handleImportAnimations = useCallback((files: File[]) => {
    void engineRef.current?.importAnimationFiles(files);
  }, []);

  const handleRemoveSlot = useCallback((slotId: string) => {
    engineRef.current?.removeSlot(slotId);
  }, []);

  const handleExportGLB = useCallback(() => {
    void engineRef.current?.exportGLB();
  }, []);

  const handleExportJSON = useCallback(() => {
    engineRef.current?.exportConfigJSON();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => clearToast(), 3200);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  const isDark = lighting === 'dramatico';

  return (
    <main className={`relative h-screen w-screen overflow-hidden ${isDark ? 'bg-[#13161d]' : 'bg-[#e7eaef]'}`}>
      <Viewport3D onEngineReady={handleEngineReady} />

      <TopBar
        onImportFiles={handleImportFiles}
        onExportGLB={handleExportGLB}
      />

      <SlotBar
        onImportFiles={handleImportFiles}
        onRemoveSlot={handleRemoveSlot}
      />

      {isLoadingModel && (
        <div
          className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center gap-3"
          style={{ backgroundColor: isDark ? 'rgba(19, 22, 29, 0.72)' : 'rgba(231, 234, 239, 0.72)' }}
        >
          <p className={`font-display text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
            {loadingLabel || 'Cargando modelo 3D…'} {loadProgress}%
          </p>
          <div className="h-1.5 w-48 overflow-hidden rounded-full bg-slate-400/30">
            <div
              className="h-full rounded-full bg-blue-700 transition-all duration-150"
              style={{ width: `${Math.max(8, loadProgress)}%` }}
            />
          </div>
        </div>
      )}

      {loadError && !isLoadingModel && (
        <div className="fixed top-20 left-1/2 z-30 -translate-x-1/2 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs font-medium text-red-900 shadow-md">
          {loadError}
        </div>
      )}

      {gameMode && (
        <div
          className="pointer-events-none fixed top-20 left-1/2 z-20 -translate-x-1/2 rounded-lg border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shadow-sm"
          style={{
            backgroundColor: isDark ? 'rgba(20, 24, 32, 0.9)' : 'rgba(255, 255, 255, 0.92)',
            borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)',
            color: isDark ? '#e2e8f0' : '#1e293b',
          }}
        >
          WASD mover · Shift correr · Espacio saltar · C agacharse
        </div>
      )}

      {!gameMode && viewMode === 'comparar' && slotsCount > 1 && (
        <div
          className="pointer-events-none fixed top-20 left-1/2 z-20 -translate-x-1/2 rounded-lg border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shadow-sm"
          style={{
            backgroundColor: isDark ? 'rgba(20, 24, 32, 0.88)' : 'rgba(255, 255, 255, 0.9)',
            borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)',
            color: isDark ? '#e2e8f0' : '#1e293b',
          }}
        >
          Haz clic en cualquier personaje para seleccionarlo · Atajo V alterna vista
        </div>
      )}

      {toast && (
        <div
          className={`fixed top-18 right-6 z-30 rounded-lg border px-3.5 py-2 text-xs font-medium shadow-md ${
            toast.tone === 'error'
              ? 'border-red-300 bg-red-50 text-red-900'
              : toast.tone === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-slate-200 bg-white text-slate-900'
          }`}
          role="status"
        >
          {toast.text}
        </div>
      )}

      <AnimationsDrawer onImportAnimations={handleImportAnimations} />
      <CompareTableModal onImportFiles={handleImportFiles} onRemoveSlot={handleRemoveSlot} />
      <ControlDock onExportJSON={handleExportJSON} />
      <GuideModal />
    </main>
  );
}
