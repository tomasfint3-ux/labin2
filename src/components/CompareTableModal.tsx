import { useRef } from 'react';
import { Trash2, Upload, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';

interface CompareTableModalProps {
  onImportFiles: (files: File[]) => void;
  onRemoveSlot: (slotId: string) => void;
}

export function CompareTableModal({ onImportFiles, onRemoveSlot }: CompareTableModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const show = useStudioStore((s) => s.showCompareTable);
  const setShow = useStudioStore((s) => s.setShowCompareTable);
  const slots = useStudioStore((s) => s.slots);
  const activeSlotId = useStudioStore((s) => s.activeSlotId);
  const setActiveSlotId = useStudioStore((s) => s.setActiveSlotId);
  const setViewMode = useStudioStore((s) => s.setViewMode);

  if (!show) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    if (list.length > 0) onImportFiles(list);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.52)' }}
      onClick={() => setShow(false)}
    >
      <div
        className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="compare-table-title"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="compare-table-title" className="font-display text-lg font-semibold">
              Comparativa técnica de modelos
            </h2>
            <p className="text-xs text-slate-500">
              {slots.length} {slots.length === 1 ? 'modelo cargado' : 'modelos cargados'} · Comparación de geometría, rig y animaciones
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShow(false)}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            aria-label="Cerrar tabla comparativa"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="studio-scroll max-h-[65vh] overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                <th className="px-5 py-3">Apartado</th>
                <th className="px-3 py-3 text-right">Huesos</th>
                <th className="px-3 py-3 text-right">Vértices</th>
                <th className="px-3 py-3 text-right">Mallas</th>
                <th className="px-3 py-3 text-right">Texturas</th>
                <th className="px-3 py-3 text-right">Altura</th>
                <th className="px-3 py-3 text-right">Clips GLB</th>
                <th className="px-5 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {slots.map((slot, index) => {
                const isActive = slot.id === activeSlotId;
                return (
                  <tr
                    key={slot.id}
                    className={isActive ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'}
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[11px] text-slate-400">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <div>
                          <div className="font-medium text-slate-900">{slot.label}</div>
                          <div className="text-[11px] text-slate-500">{slot.category}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono">{slot.meta.boneCount}</td>
                    <td className="px-3 py-3 text-right font-mono">
                      {slot.meta.vertexCount.toLocaleString('es-ES')}
                    </td>
                    <td className="px-3 py-3 text-right font-mono">{slot.meta.meshCount}</td>
                    <td className="px-3 py-3 text-right font-mono">{slot.meta.textureCount}</td>
                    <td className="px-3 py-3 text-right font-mono">{slot.height.toFixed(2)} m</td>
                    <td className="px-3 py-3 text-right font-mono">{slot.meta.animations.length}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSlotId(slot.id);
                            setViewMode('individual');
                            setShow(false);
                          }}
                          className="cursor-pointer rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100"
                        >
                          Enfocar
                        </button>
                        {slots.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onRemoveSlot(slot.id)}
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                            aria-label={`Eliminar ${slot.label}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <p className="text-xs text-slate-500">
            Puedes arrastrar varios archivos <span className="font-mono">.glb</span> o <span className="font-mono">.gltf</span> directamente al visor 3D.
          </p>
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept=".glb,.gltf"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            {slots.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setViewMode('comparar');
                  setShow(false);
                }}
                className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100"
              >
                Ver lado a lado
              </button>
            )}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-600"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Subir más modelos</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
