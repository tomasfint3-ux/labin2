export type AnimationId =
  | 'external'
  | 'original'
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'wave'
  | 'crouch'
  | 'combat'
  | 'rest';

export type MaterialModeId = 'original' | 'arcilla' | 'estilizado' | 'normales';

export type LightingPresetId = 'claro' | 'dramatico' | 'atardecer';

export type CameraPresetId = 'trescuartos' | 'frente' | 'perfil' | 'espalda' | 'retrato';

export type DockTabId = 'sofia' | 'animacion' | 'materiales' | 'rig' | 'estudio';

export type IKTargetId = 'none' | 'rightHand' | 'leftHand' | 'rightFoot' | 'leftFoot' | 'head';

export type ViewModeId = 'individual' | 'comparar';

export interface AnimationMeta {
  id: AnimationId;
  label: string;
  shortDesc: string;
}

export const ANIMATION_LIST: AnimationMeta[] = [
  { id: 'original', label: 'Original', shortDesc: 'Animación incluida en el archivo' },
  { id: 'idle', label: 'Reposo', shortDesc: 'Respiración y cambio de peso' },
  { id: 'walk', label: 'Caminar', shortDesc: 'Ciclo de marcha humano' },
  { id: 'run', label: 'Correr', shortDesc: 'Zancada atlética inclinada' },
  { id: 'jump', label: 'Saltar', shortDesc: 'Impulso, vuelo y aterrizaje' },
  { id: 'wave', label: 'Saludar', shortDesc: 'Saludo con brazo derecho' },
  { id: 'crouch', label: 'Agacharse', shortDesc: 'Postura baja estable' },
  { id: 'combat', label: 'Combate', shortDesc: 'Guardia dinámica de acción' },
  { id: 'rest', label: 'Pose base', shortDesc: 'Postura de referencia del rig' },
];

export interface ExternalAnimationSummary {
  id: string;
  label: string;
  category: string;
  source: 'builtin' | 'upload';
  duration: number;
  boneCount: number;
}

export interface LoadedModelMeta {
  name: string;
  fileUrl: string;
  meshCount: number;
  boneCount: number;
  vertexCount: number;
  textureCount: number;
  animations: string[];
  author?: string;
}

export interface ModelSlotSummary {
  id: string;
  label: string;
  category: string;
  isBuiltIn: boolean;
  meta: LoadedModelMeta;
  animation: AnimationId;
  activeExternalAnimId: string | null;
  embeddedClipIndex: number;
  height: number;
  yawOffset: number;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}
