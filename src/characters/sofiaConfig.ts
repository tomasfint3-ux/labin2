import { SofiaMorphPreset, SofiaPalette, SofiaSpringBoneConfig } from './types';

export const SOFIA_PALETTE: SofiaPalette = {
  skinBase: '#f6d4be',
  skinShadow: '#d99a82',
  cheekBlush: '#ee9aa0',
  hairBase: '#201614',
  hairSheen: '#4a322b',
  eyeIrisDark: '#26140c',
  eyeIrisWarm: '#633722',
  lips: '#d87a7a',
  glassesPink: '#f19cb8',
  earringCoral: '#eb7d85',
  earringHookGold: '#e5c17d',
  outfitPastel: '#edb4c6',
  outfitTrim: '#d1849e',
  rimWarm: '#ffcf9e',
  rimCool: '#a7c9f5',
};

export const SOFIA_DEFAULT_MORPHS: SofiaMorphPreset = {
  height_compact: 0.25,
  hips_curve: 0.45,
  torso_width: 0.22,
  head_round: 0.55,
  blink_L: 0,
  blink_R: 0,
  smile_soft: 0.32,
};

/**
 * VRM-style SpringBone configuration metadata (matches @pixiv/three-vrm semantics
 * so the native VRMSpringBone system can take over 1:1 once validated).
 */
export const SOFIA_SPRING_BONES: SofiaSpringBoneConfig[] = [
  { boneName: 'bangs_L', stiffness: 28, drag: 0.32, gravity: 0.35, hitRadius: 0.015, maxAngleRad: 0.32 },
  { boneName: 'bangs_C', stiffness: 30, drag: 0.34, gravity: 0.32, hitRadius: 0.015, maxAngleRad: 0.28 },
  { boneName: 'bangs_R', stiffness: 28, drag: 0.32, gravity: 0.35, hitRadius: 0.015, maxAngleRad: 0.32 },
  { boneName: 'hairBack_L', stiffness: 18, drag: 0.28, gravity: 0.55, hitRadius: 0.03, maxAngleRad: 0.45 },
  { boneName: 'hairBack_C', stiffness: 16, drag: 0.26, gravity: 0.6, hitRadius: 0.03, maxAngleRad: 0.48 },
  { boneName: 'hairBack_R', stiffness: 18, drag: 0.28, gravity: 0.55, hitRadius: 0.03, maxAngleRad: 0.45 },
  { boneName: 'earring_L', stiffness: 22, drag: 0.16, gravity: 1.0, hitRadius: 0.01, maxAngleRad: 0.58 },
  { boneName: 'earring_R', stiffness: 22, drag: 0.16, gravity: 1.0, hitRadius: 0.01, maxAngleRad: 0.58 },
];

export const SOFIA_MORPH_NAMES = [
  'height_compact',
  'hips_curve',
  'torso_width',
  'head_round',
  'blink_L',
  'blink_R',
  'smile_soft',
] as const;
