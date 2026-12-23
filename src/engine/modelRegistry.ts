export interface BuiltInModelSpec {
  id: string;
  label: string;
  category: string;
  url: string;
  defaultHeight?: number;
  defaultYawOffset?: number;
}

/**
 * Central registry of built-in 3D character models displayed as separate sections/slots.
 * Adding new models placed inside /public/models/ automatically exposes them for comparison.
 */
export const BUILT_IN_MODELS: BuiltInModelSpec[] = [
  {
    id: 'earthen-tree-mother',
    label: 'Earthen Tree Mother',
    category: 'Rig Mixamo · 66 huesos',
    url: '/models/earthen_tree_mother.glb',
    defaultHeight: 1.82,
    defaultYawOffset: 0,
  },
];
