export interface MaterialPBRHint {
  color?: string;
  normal?: string;
  metalness?: string;
  smoothness?: string;
  emissive?: string;
  metalnessScalar?: number;
  roughnessScalar?: number;
}

export interface BodySculptSpec {
  hipWidthBoost?: number;
  gluteDepthBoost?: number;
  gluteLift?: number;
  waistPinch?: number;
  hipCenterY?: number;
  gluteCenterY?: number;
  waistCenterY?: number;
  /** Vertical scale factor for the torso segment between hip and neck (e.g. 0.86 = 14% shorter). */
  torsoHeightScale?: number;
  /** Lateral X scale factor for the torso/ribcage/shoulders (e.g. 1.07 = 7% wider). */
  torsoWidthScale?: number;
  /** Front-to-back Z scale factor for the torso so widening stays natural. */
  torsoDepthScale?: number;
  /** Lateral X scale factor for rounding the head. */
  headWidthScale?: number;
  /** Vertical Y scale factor for rounding the head. */
  headHeightScale?: number;
  /** Front-to-back Z scale factor for rounding the head. */
  headDepthScale?: number;
  /** Optional object/prop names to remove from the character (e.g. ['pistolS']). */
  hiddenProps?: string[];
}

export interface BuiltInModelSpec {
  id: string;
  label: string;
  category: string;
  url: string;
  format?: 'glb' | 'fbx';
  resourcePath?: string;
  defaultHeight?: number;
  defaultYawOffset?: number;
  pbrHints?: Record<string, MaterialPBRHint>;
  bodySculpt?: BodySculptSpec;
  /** Transforms olgapose1.fbx in place into the modular soft-cartoon Sofia proxy with 81/81 bones untouched. */
  sofiaProxyMod?: boolean;
}

/**
 * Central registry of built-in 3D character models displayed as separate sections/slots.
 * Adding new models placed inside /public/models/ automatically exposes them for comparison.
 */
export const BUILT_IN_MODELS: BuiltInModelSpec[] = [
  {
    id: 'sofia',
    label: 'Sofia (Proxy Modificada)',
    category: 'Modular · 1.50 m · 81 huesos',
    url: '/models/female-specops/source/olgapose1.fbx',
    format: 'fbx',
    defaultHeight: 1.5,
    defaultYawOffset: 0,
    sofiaProxyMod: true,
  },
  {
    id: 'female-specops',
    label: 'Female SpecOps',
    category: 'Base · 1.80 m',
    url: '/models/female-specops/source/olgapose1.fbx',
    format: 'fbx',
    resourcePath: '/models/female-specops/textures',
    defaultHeight: 1.8,
    defaultYawOffset: 0,
    pbrHints: {
      olga: {
        color: '/models/female-specops/textures/olgaColor.png',
        normal: '/models/female-specops/textures/olgaNormal.png',
        metalness: '/models/female-specops/textures/Olgametallic.png',
        smoothness: '/models/female-specops/textures/olgaSmoothness.png',
        metalnessScalar: 1,
        roughnessScalar: 1,
      },
      goggles: {
        color: '/models/female-specops/textures/gogglesColor.png',
        normal: '/models/female-specops/textures/gogglesNormal.png',
        metalness: '/models/female-specops/textures/gogglesMetallic.png',
        smoothness: '/models/female-specops/textures/gogglesSmoothness.png',
        emissive: '/models/female-specops/textures/gogglesEmmisive.png',
        metalnessScalar: 1,
        roughnessScalar: 1,
      },
      knife: {
        color: '/models/female-specops/textures/knifeColor.png',
        normal: '/models/female-specops/textures/knifeNormal.png',
        metalness: '/models/female-specops/textures/knifeMetallic.png',
        smoothness: '/models/female-specops/textures/knifeSmoothness.png',
        metalnessScalar: 1,
        roughnessScalar: 1,
      },
      pistol: {
        color: '/models/female-specops/textures/psitolSColor.png',
        normal: '/models/female-specops/textures/psitolSNormal.png',
        metalness: '/models/female-specops/textures/psitolSmetallic.png',
        smoothness: '/models/female-specops/textures/psitolSsmoothness.png',
        metalnessScalar: 1,
        roughnessScalar: 1,
      },
    },
  },
  {
    id: 'earthen-tree-mother',
    label: 'Earthen Tree Mother',
    category: 'GLB · 66 huesos',
    url: '/models/earthen_tree_mother.glb',
    format: 'glb',
    defaultHeight: 1.82,
    defaultYawOffset: 0,
  },
];
