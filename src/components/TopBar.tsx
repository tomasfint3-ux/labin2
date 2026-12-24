import { useRef } from 'react';
import { BookOpen, Columns2, Download, Film, Table2, Upload, User } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';

interface TopBarProps {
  onImportFiles: (files: File[]) => void;
  onExportGLB: () => void;
}

export function TopBar({ onImportFiles, onExportGLB }: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lighting = useStudioStore((s) => s.lighting);
  const slots = useStudioStore((s) => s.slots);
  const activeSlotId = useStudioStore((s) => s.activeSlotId);
  const viewMode = useStudioStore((s) => s.viewMode);
  const setViewMode = useStudioStore((s) => s.setViewMode);
  const setShowGuide = useStudioStore((s) => s.setShowGuide);
  const setShowCompareTable = useStudioStore((s) => s.setShowCompareTable);
  const showAnimationsDrawer = useStudioStore((s) => s.showAnimationsDrawer);
  const toggleAnimationsDrawer = useStudioStore((s) => s.toggleAnimationsDrawer);
  const modelHeight = useStudioStore((s) => s.modelHeight);

  const activeSlot = slots.find((sl) => sl.id === activeSlotId) ?? slots[0] ?? null;
  const isDark = lighting === 'dramatico';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-600';
  const btnBg = isDark ? 'rgba(20, 24, 32, 0.88)' : 'rgba(255, 255, 255, 0.9)';
  const borderClass = isDark ? 'border-white/14' : 'border-slate-900/12';
  const btnSecondary = isDark
    ? 'text-slate-200 border-white/14 hover:bg-white/10'
    : 'text-slate-800 border-slate-900/12 hover:bg-slate-900/6';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    if (fileList.length > 0) onImportFiles(fileList);
    e.target.value = '';
  };

  return (
    <header className="pointer-events-none absolute top-0 right-0 left-0 z-20 flex flex-wrap items-center justify-between gap-3 px-5 pt-4 sm:px-6">
      {/* Zone 1: Brand mark + quiet unboxed metadata */}
      <div className="pointer-events-auto flex flex-col">
        <span className={`font-display text-lg font-semibold tracking-tight whitespace-nowrap ${textPrimary}`}>
          Atelier 3D
        </span>
        <p className={`flex items-center gap-x-2 text-xs tabular-nums whitespace-nowrap ${textMuted}`}>
          <span>
            {slots.length} {slots.length === 1 ? 'apartado' : 'apartados'}
          </span>
          {activeSlot && (
            <>
              <span aria-hidden="true">·</span>
              <span>{activeSlot.meta.boneCount} huesos</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">{modelHeight.toFixed(2)} m</span>
            </>
          )}
        </p>
      </div>

      {/* Zone 2: Individual / Comparar segmented toggle */}
      <div
        style={{ backgroundColor: btnBg }}
        className={`pointer-events-auto inline-flex items-center gap-0.5 rounded-xl border p-1 shadow-sm ${borderClass}`}
        role="group"
        aria-label="Modo de visualización"
      >
        <button
          type="button"
          onClick={() => setViewMode('individual')}
          className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
            viewMode === 'individual'
              ? 'bg-blue-700 text-white shadow-sm'
              : isDark
                ? 'text-slate-300 hover:bg-white/10'
                : 'text-slate-600 hover:bg-slate-900/6'
          }`}
        >
          <User className="h-3.5 w-3.5" />
          <span>Individual</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('comparar')}
          className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
            viewMode === 'comparar'
              ? 'bg-blue-700 text-white shadow-sm'
              : isDark
                ? 'text-slate-300 hover:bg-white/10'
                : 'text-slate-600 hover:bg-slate-900/6'
          }`}
          title="Ver todos los modelos lado a lado (atajo: V)"
        >
          <Columns2 className="h-3.5 w-3.5" />
          <span>Comparar</span>
        </button>
      </div>

      {/* Zone 3: Functional workflow actions */}
      <div className="pointer-events-auto flex items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".glb,.gltf,.fbx,.vrm,.zip,.png,.jpg,.jpeg,.webp"
          multiple
          onChange={handleFileChange}
          className="hidden"
          aria-label="Agregar uno o varios modelos GLB, GLTF, FBX, VRM o ZIP"
        />

        <button
          type="button"
          onClick={toggleAnimationsDrawer}
          style={showAnimationsDrawer ? undefined : { backgroundColor: btnBg }}
          className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${
            showAnimationsDrawer
              ? 'border-blue-700 bg-blue-700 text-white shadow-sm hover:bg-blue-600'
              : btnSecondary
          }`}
          aria-expanded={showAnimationsDrawer}
        >
          <Film className="h-3.5 w-3.5" />
          <span>Animaciones</span>
        </button>

        <button
          type="button"
          onClick={() => setShowCompareTable(true)}
          style={{ backgroundColor: btnBg }}
          className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${btnSecondary}`}
          title="Ver tabla comparativa de modelos"
        >
          <Table2 className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Ficha</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-xs font-medium whitespace-nowrap text-white shadow-sm transition-colors hover:bg-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Agregar modelo</span>
        </button>

        <button
          type="button"
          onClick={onExportGLB}
          style={{ backgroundColor: btnBg }}
          className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${btnSecondary}`}
          aria-label="Exportar modelo activo como GLB"
          title="Exportar GLB activo"
        >
          <Download className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setShowGuide(true)}
          style={{ backgroundColor: btnBg }}
          className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border transition-colors focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none ${btnSecondary}`}
          aria-label="Abrir guía de integración"
          title="Guía de integración"
        >
          <BookOpen className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
