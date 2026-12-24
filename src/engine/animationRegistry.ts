export interface BuiltInAnimationSpec {
  id: string;
  label: string;
  category: string;
  url: string;
  format: 'fbx' | 'glb';
  inPlace?: boolean;
}

/**
 * Central registry of external animation clips retargeted onto every loaded character slot.
 */
export const BUILT_IN_ANIMATIONS: BuiltInAnimationSpec[] = [
  {
    id: 'ninja-idle',
    label: 'Ninja Idle',
    category: 'FBX · Mixamo',
    url: '/animations/ninja_idle.fbx',
    format: 'fbx',
    inPlace: true,
  },
  {
    id: 'walking',
    label: 'Walking',
    category: 'FBX · Mixamo',
    url: '/animations/walking.fbx',
    format: 'fbx',
    inPlace: true,
  },
];
