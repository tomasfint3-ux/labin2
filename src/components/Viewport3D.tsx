import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { StudioEngine } from '../engine/StudioEngine';

interface Viewport3DProps {
  onEngineReady: (engine: StudioEngine | null) => void;
}

export function Viewport3D({ onEngineReady }: Viewport3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<StudioEngine | null>(null);
  const [draggingFile, setDraggingFile] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new StudioEngine(container);
    engineRef.current = engine;
    onEngineReady(engine);

    return () => {
      onEngineReady(null);
      engine.dispose();
      engineRef.current = null;
    };
  }, [onEngineReady]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!draggingFile) setDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingFile(false);
    const files = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    const supported = files.filter((f) => /\.(glb|gltf|fbx|vrm|zip|png|jpe?g|webp)$/i.test(f.name));
    if (supported.length > 0) {
      void engineRef.current?.importExternalFiles(supported);
    }
  };

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div ref={mountRef} className="h-full w-full" />

      {draggingFile && (
        <div
          className="pointer-events-none absolute inset-4 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-600"
          style={{ backgroundColor: 'rgba(239, 246, 255, 0.9)' }}
        >
          <Upload className="mb-2 h-8 w-8 text-blue-600" />
          <p className="font-display text-base font-semibold text-slate-900">
            Suelta archivos .GLB / .GLTF / .FBX / .VRM / .ZIP para crear sus apartados
          </p>
        </div>
      )}
    </div>
  );
}
