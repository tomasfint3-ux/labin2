import { useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';

interface SlotBarProps {
  onImportFiles: (files: File[]) => void;
  onRemoveSlot: (slotId: string) => void;
}

export function SlotBar({ onImportFiles, onRemoveSlot }: SlotBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const slots = useStudioStore((s) => s.slots);
  const activeSlotId = useStudioStore((s) => s.activeSlotId);
  const setActiveSlotId = useStudioStore((s) => s.setActiveSlotId);
  const lighting = useStudioStore((s) => s.lighting);

  if (slots.length === 0) return null;

  const isDark = lighting === 'dramatico';
  const surfaceBg = isDark ? 'rgba(20, 24, 32, 0.88)' : 'rgba(255, 255, 255, 0.9)';
  const borderClass = isDark ? 'border-white/12' : 'border-slate-900/10';
  const idleClass = isDark
    ? 'text-slate-300 border-transparent hover:bg-white/10 hover:text-white'
    : 'text-slate-600 border-transparent hover:bg-slate-900/6 hover:text-slate-900';
  const activeClass = isDark
    ? 'bg-blue-600/25 border-blue-500/60 text-white'
    : 'bg-blue-50 border-blue-600/35 text-blue-950';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    if (list.length > 0) onImportFiles(list);
    e.target.value = '';
  };

  return (
    <nav
      className="pointer-events-auto fixed top-18 left-5 z-20 flex max-w-[min(640px,calc(100vw-40px))] items-center gap-1.5 overflow-x-auto rounded-xl border p-1.5 shadow-sm sm:top-17 sm:left-6 studio-scroll"
      style={{ backgroundColor: surfaceBg }}
      aria-label="Apartados de modelos 3D"
    >
      <input
        ref={inputRef}
        type="file"
        accept=".glb,.gltf"
        multiple
        onChange={handleFileChange}
        className="hidden"
      />

      {slots.map((slot, index) => {
        const isActive = slot.id === activeSlotId;
        const idxLabel = String(index + 1).padStart(2, '0');
        return (
          <div
            key={slot.id}
            className={`group flex shrink-0 items-center rounded-lg border transition-colors ${
              isActive ? activeClass : idleClass
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveSlotId(slot.id)}
              className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none"
              title={`${slot.label} · ${slot.meta.boneCount} huesos · ${slot.meta.vertexCount.toLocaleString('es-ES')} vértices`}
            >
              <span className={`font-mono text-[10px] tabular-nums ${isActive ? (isDark ? 'text-blue-400' : 'text-blue-700') : mutedText}`}>
                {idxLabel}
              </span>
              <span className="max-w-[140px] truncate text-xs font-medium whitespace-nowrap">
                {slot.label}
              </span>
            </button>

            {slots.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveSlot(slot.id);
                }}
                className={`mr-1 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors ${
                  isDark ? 'text-slate-400 hover:bg-white/15 hover:text-white' : 'text-slate-400 hover:bg-slate-900/10 hover:text-slate-800'
                }`}
                aria-label={`Quitar ${slot.label}`}
                title="Quitar apartado"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-dashed px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${borderClass} ${mutedText} ${
          isDark ? 'hover:border-blue-400 hover:text-white' : 'hover:border-blue-600 hover:text-blue-700'
        }`}
        title="Añadir uno o varios modelos GLB/GLTF para comparar"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>Nuevo</span>
      </button>
    </nav>
  );
}
