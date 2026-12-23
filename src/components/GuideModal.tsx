import { Check, Copy, X } from 'lucide-react';
import { useState } from 'react';
import { useStudioStore } from '../store/useStudioStore';

const SNIPPET = `import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as THREE from 'three';

const draco = new DRACOLoader();
draco.setDecoderPath('/draco/gltf/');

const loader = new GLTFLoader();
loader.setDRACOLoader(draco);

loader.load('/models/earthen_tree_mother.glb', (gltf) => {
  const character = gltf.scene;
  scene.add(character);

  const mixer = new THREE.AnimationMixer(character);
  if (gltf.animations[0]) {
    mixer.clipAction(gltf.animations[0]).play();
  }
});`;

const STACK_ITEMS = [
  { name: 'earthen_tree_mother.glb', role: 'Modelo cargado en public/models/ (2.5 MB, 66 huesos Mixamo, 3 texturas PBR WebP)' },
  { name: 'DRACOLoader (local)', role: 'Decodificador WASM local en /draco/gltf/ sin dependencias externas ni errores 404' },
  { name: 'MixamoPoseDriver', role: 'Retargeting en espacio del personaje para caminar, correr, saltar, saludar y combate' },
  { name: 'Two-Bone IK Solver', role: 'Cinemática inversa interactiva en manos, pies y seguimiento de mirada' },
  { name: 'cannon-es', role: 'Física 3D de gravedad, colisión con el suelo y salto en el modo Probar WASD' },
  { name: 'GLTFExporter / GLTFLoader', role: 'Permite cambiar el modelo, inspeccionarlo y exportarlo listo para tu videojuego' },
];

export function GuideModal() {
  const showGuide = useStudioStore((s) => s.showGuide);
  const setShowGuide = useStudioStore((s) => s.setShowGuide);
  const slots = useStudioStore((s) => s.slots);
  const activeSlotId = useStudioStore((s) => s.activeSlotId);
  const modelMeta = slots.find((sl) => sl.id === activeSlotId)?.meta ?? slots[0]?.meta ?? null;
  const [copied, setCopied] = useState(false);

  if (!showGuide) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(SNIPPET);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API fallback ignored silently
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.52)' }}
      onClick={() => setShowGuide(false)}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="guide-title" className="font-display text-lg font-semibold">
            {modelMeta?.name || 'Earthen Tree Mother'} — Integración en juego
          </h2>
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            aria-label="Cerrar guía"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="studio-scroll max-h-[75vh] space-y-5 overflow-y-auto px-6 py-5 text-sm">
          <div>
            <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-slate-500">
              Pipeline configurado
            </h3>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {STACK_ITEMS.map((item) => (
                <div key={item.name} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                  <span className="font-mono text-xs font-medium text-blue-700 whitespace-nowrap">{item.name}</span>
                  <span className="text-xs text-slate-600 sm:text-right">{item.role}</span>
                </div>
              ))}
            </div>
          </div>

          {modelMeta?.author && (
            <p className="text-xs text-slate-500">
              Créditos del modelo: {modelMeta.author}
            </p>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500">
                Cargar el modelo Draco en Three.js + React
              </h3>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
            <pre className="studio-scroll overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{SNIPPET}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
