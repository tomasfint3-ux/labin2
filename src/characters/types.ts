export type SofiaOutfitId = 'pastel' | 'none';

export interface SofiaMorphPreset {
  height_compact: number; // 0..1
  hips_curve: number;     // 0..1
  torso_width: number;    // 0..1
  head_round: number;     // 0..1
  blink_L: number;        // 0..1
  blink_R: number;        // 0..1
  smile_soft: number;     // 0..1
}

export interface SofiaSpringBoneConfig {
  boneName: string;
  stiffness: number;
  drag: number;
  gravity: number;
  hitRadius: number;
  maxAngleRad: number;
}

export interface SofiaPalette {
  skinBase: string;
  skinShadow: string;
  cheekBlush: string;
  hairBase: string;
  hairSheen: string;
  eyeIrisDark: string;
  eyeIrisWarm: string;
  lips: string;
  glassesPink: string;
  earringCoral: string;
  earringHookGold: string;
  outfitPastel: string;
  outfitTrim: string;
  rimWarm: string;
  rimCool: string;
}
