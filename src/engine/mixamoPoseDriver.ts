import * as THREE from 'three';
import { AnimationId } from '../types/studio';

export type HumanoidBoneKey =
  | 'Hips'
  | 'Spine'
  | 'Spine1'
  | 'Spine2'
  | 'Neck'
  | 'Head'
  | 'LeftShoulder'
  | 'LeftArm'
  | 'LeftForeArm'
  | 'LeftHand'
  | 'RightShoulder'
  | 'RightArm'
  | 'RightForeArm'
  | 'RightHand'
  | 'LeftUpLeg'
  | 'LeftLeg'
  | 'LeftFoot'
  | 'LeftToeBase'
  | 'RightUpLeg'
  | 'RightLeg'
  | 'RightFoot'
  | 'RightToeBase';

const BONE_PATTERNS: Record<HumanoidBoneKey, RegExp> = {
  Hips: /(?:mixamorig:?)?hips?(?:_\d+)?$/i,
  Spine: /(?:mixamorig:?)?spine(?:_\d+)?$/i,
  Spine1: /(?:mixamorig:?)?spine1(?:_\d+)?$/i,
  Spine2: /(?:(?:mixamorig:?)?spine2|chest)(?:_\d+)?$/i,
  Neck: /(?:mixamorig:?)?neck(?:_\d+)?$/i,
  Head: /(?:mixamorig:?)?head(?:_\d+)?$/i,
  LeftShoulder: /(?:(?:mixamorig:?)?leftshoulder|l_shoulder)(?:_\d+)?$/i,
  LeftArm: /(?:(?:mixamorig:?)?leftarm|l_arm|l_upperarm)(?:_\d+)?$/i,
  LeftForeArm: /(?:(?:mixamorig:?)?leftforearm|l_elbow|l_forearm)(?:_\d+)?$/i,
  LeftHand: /(?:(?:mixamorig:?)?lefthand|l_wrist|l_hand)(?:_\d+)?$/i,
  RightShoulder: /(?:(?:mixamorig:?)?rightshoulder|r_shoulder)(?:_\d+)?$/i,
  RightArm: /(?:(?:mixamorig:?)?rightarm|r_arm|r_upperarm)(?:_\d+)?$/i,
  RightForeArm: /(?:(?:mixamorig:?)?rightforearm|r_elbow|r_forearm)(?:_\d+)?$/i,
  RightHand: /(?:(?:mixamorig:?)?righthand|r_wrist|r_hand)(?:_\d+)?$/i,
  LeftUpLeg: /(?:(?:mixamorig:?)?leftupleg|l_leg|l_thigh)(?:_\d+)?$/i,
  LeftLeg: /(?:(?:mixamorig:?)?leftleg|l_knee|l_shin)(?:_\d+)?$/i,
  LeftFoot: /(?:(?:mixamorig:?)?leftfoot|l_ankle)(?:_\d+)?$/i,
  LeftToeBase: /(?:(?:mixamorig:?)?lefttoebase|l_foot)(?:_\d+)?$/i,
  RightUpLeg: /(?:(?:mixamorig:?)?rightupleg|r_leg|r_thigh)(?:_\d+)?$/i,
  RightLeg: /(?:(?:mixamorig:?)?rightleg|r_knee|r_shin)(?:_\d+)?$/i,
  RightFoot: /(?:(?:mixamorig:?)?rightfoot|r_ankle)(?:_\d+)?$/i,
  RightToeBase: /(?:(?:mixamorig:?)?righttoebase|r_foot)(?:_\d+)?$/i,
};

interface RestSnapshot {
  bone: THREE.Bone;
  restLocalPos: THREE.Vector3;
  restLocalQuat: THREE.Quaternion;
  restModelQuat: THREE.Quaternion; // Orientation relative to model root at rest
}

const _deltaQuat = new THREE.Quaternion();
const _deltaEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _parentWorldQuat = new THREE.Quaternion();
const _modelWorldQuat = new THREE.Quaternion();
const _desiredWorldQuat = new THREE.Quaternion();
const _desiredLocalQuat = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

/**
 * Character-space delta pose driver for Mixamo / Sketchfab humanoid GLB rigs.
 * Applies rotations in character-facing coordinates (+Z forward, +Y up, +X left),
 * completely eliminating twisted limbs regardless of internal FBX/glTF bone roll!
 */
export class MixamoPoseDriver {
  public readonly root: THREE.Group;
  public readonly bones: Partial<Record<HumanoidBoneKey, THREE.Bone>> = {};
  private readonly rest: Partial<Record<HumanoidBoneKey, RestSnapshot>> = {};
  private readonly orderedKeys: HumanoidBoneKey[] = [
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Neck',
    'Head',
    'LeftShoulder',
    'LeftArm',
    'LeftForeArm',
    'LeftHand',
    'RightShoulder',
    'RightArm',
    'RightForeArm',
    'RightHand',
    'LeftUpLeg',
    'LeftLeg',
    'LeftFoot',
    'LeftToeBase',
    'RightUpLeg',
    'RightLeg',
    'RightFoot',
    'RightToeBase',
  ];

  private readonly hipVerticalScale: number;
  private isArmTPose = false;

  constructor(root: THREE.Group, allBones: THREE.Bone[]) {
    this.root = root;
    root.updateMatrixWorld(true);

    // Map bone names safely
    for (const key of this.orderedKeys) {
      const rx = BONE_PATTERNS[key];
      const match = allBones.find((b) => rx.test(b.name));
      if (match) {
        this.bones[key] = match;
      }
    }

    // Capture rest snapshot in model-root space
    const invRoot = new THREE.Quaternion();
    root.getWorldQuaternion(invRoot).invert();

    for (const key of this.orderedKeys) {
      const bone = this.bones[key];
      if (!bone) continue;
      const worldQ = new THREE.Quaternion();
      bone.getWorldQuaternion(worldQ);
      this.rest[key] = {
        bone,
        restLocalPos: bone.position.clone(),
        restLocalQuat: bone.quaternion.clone(),
        restModelQuat: invRoot.clone().multiply(worldQ),
      };
    }

    // Measure hip local-to-world displacement ratio so procedural bounces scale properly in meters
    const hips = this.bones.Hips;
    if (hips && hips.parent) {
      const pWorld = new THREE.Vector3();
      hips.parent.getWorldScale(pWorld);
      this.hipVerticalScale = pWorld.y > 0.0001 ? 1 / pWorld.y : 1;
    } else {
      this.hipVerticalScale = 1;
    }

    // Detect if arms are in T-Pose (horizontal) vs hanging A/I-Pose
    const lArm = this.bones.LeftArm;
    const lFore = this.bones.LeftForeArm;
    if (lArm && lFore) {
      const a = new THREE.Vector3();
      const f = new THREE.Vector3();
      lArm.getWorldPosition(a);
      lFore.getWorldPosition(f);
      const dir = f.sub(a).normalize();
      this.isArmTPose = Math.abs(dir.x) > Math.abs(dir.y) * 0.9;
    }
  }

  public get hasHumanoidRig(): boolean {
    return Boolean(this.bones.Hips && this.bones.Spine && this.bones.LeftArm && this.bones.RightArm);
  }

  public resetToRest(): void {
    for (const key of this.orderedKeys) {
      const snap = this.rest[key];
      if (!snap) continue;
      snap.bone.position.copy(snap.restLocalPos);
      snap.bone.quaternion.copy(snap.restLocalQuat);
    }
    this.root.updateMatrixWorld(true);
  }

  /**
   * Applies a character-space delta rotation (pitch X, yaw Y, roll Z in radians)
   * on top of the bone's captured rest orientation.
   *
   * Convention (character faces +Z, up +Y, left +X):
   * - Legs/Arms pointing down: pitch < 0 swings FORWARD (+Z), pitch > 0 swings BACKWARD (-Z)
   * - Knees bending back: pitch > 0
   * - Elbows bending forward/up: pitch < 0
   * - Spine/Head pointing up: pitch > 0 leans/nods FORWARD (+Z)
   */
  private applyDelta(key: HumanoidBoneKey, rx: number, ry: number, rz: number, blend = 1.0): void {
    const snap = this.rest[key];
    if (!snap) return;
    const bone = snap.bone;
    const parent = bone.parent;
    if (!parent) return;

    this.root.getWorldQuaternion(_modelWorldQuat);
    parent.getWorldQuaternion(_parentWorldQuat);

    _deltaEuler.set(rx, ry, rz, 'YXZ');
    _deltaQuat.setFromEuler(_deltaEuler);

    // Rotate restModelQuat by character-space delta, then bring into current world -> parent local
    _desiredWorldQuat.copy(_modelWorldQuat).multiply(_deltaQuat).multiply(snap.restModelQuat);
    _desiredLocalQuat.copy(_parentWorldQuat).invert().multiply(_desiredWorldQuat);

    if (blend >= 0.999) {
      bone.quaternion.copy(_desiredLocalQuat);
    } else {
      bone.quaternion.slerp(_desiredLocalQuat, blend);
    }
    bone.updateMatrixWorld(true);
  }

  /**
   * Lowers T-Pose arms naturally downward to relaxed side posture before applying swing deltas.
   */
  private armDownOffset(side: 'L' | 'R'): number {
    if (!this.isArmTPose) return 0;
    // Left arm is at +X: rotating around Z by -1.28 drops (+X -> -Y)
    // Right arm is at -X: rotating around Z by +1.28 drops (-X -> -Y)
    return side === 'L' ? -1.28 : 1.28;
  }

  private applyHipOffset(dxMeters: number, dyMeters: number, dzMeters: number): void {
    const snap = this.rest.Hips;
    if (!snap) return;
    const s = this.hipVerticalScale;
    snap.bone.position.set(
      snap.restLocalPos.x + dxMeters * s,
      snap.restLocalPos.y + dyMeters * s,
      snap.restLocalPos.z + dzMeters * s,
    );
  }

  public getClipDuration(animId: AnimationId): number {
    switch (animId) {
      case 'idle': return 3.6;
      case 'walk': return 1.06;
      case 'run': return 0.68;
      case 'jump': return 1.15;
      case 'wave': return 2.2;
      case 'crouch': return 2.4;
      case 'combat': return 1.6;
      default: return 1.0;
    }
  }

  /**
   * Evaluates procedural human animation at normalized time `timeSec` directly on the Mixamo GLB rig.
   */
  public applyPose(animId: AnimationId, timeSec: number): void {
    this.resetToRest();
    if (animId === 'rest') return;

    const dur = this.getClipDuration(animId);
    const u = ((timeSec % dur) + dur) % dur / dur;
    const p = u * Math.PI * 2;
    const lDown = this.armDownOffset('L');
    const rDown = this.armDownOffset('R');

    if (animId === 'idle') {
      const breath = Math.sin(p);
      const sway = Math.sin(p * 0.5);
      const head = Math.sin(p + 0.8);
      this.applyHipOffset(sway * 0.015, -0.015 + breath * 0.008, 0);
      this.applyDelta('Hips', 0.015, -sway * 0.035, -sway * 0.025);
      this.applyDelta('Spine', -breath * 0.018, sway * 0.02, sway * 0.015);
      this.applyDelta('Spine1', -breath * 0.022, sway * 0.015, 0);
      this.applyDelta('Spine2', -breath * 0.022, 0, 0);
      this.applyDelta('Neck', 0.02 + breath * 0.015, head * 0.045, 0);
      this.applyDelta('Head', -0.02, head * 0.055, -sway * 0.02);

      this.applyDelta('LeftArm', 0.04, 0, lDown + 0.08 + breath * 0.02);
      this.applyDelta('LeftForeArm', -0.22 - breath * 0.02, 0, 0);
      this.applyDelta('RightArm', 0.04, 0, rDown - 0.08 - breath * 0.02);
      this.applyDelta('RightForeArm', -0.22 - breath * 0.02, 0, 0);

      this.applyDelta('LeftUpLeg', -0.05, 0.04, 0.03);
      this.applyDelta('LeftLeg', 0.1, 0, 0);
      this.applyDelta('LeftFoot', -0.05, 0, 0);
      this.applyDelta('RightUpLeg', -0.05, -0.04, -0.03);
      this.applyDelta('RightLeg', 0.1, 0, 0);
      this.applyDelta('RightFoot', -0.05, 0, 0);
      return;
    }

    if (animId === 'walk') {
      const s = Math.sin(p);
      const c = Math.cos(p);
      const bounce = Math.abs(Math.sin(p));

      const lHipX = -s * 0.4;
      const rHipX = s * 0.4;
      const lKneeX = Math.max(0.05, Math.sin(p - 0.65) * 0.62 + 0.16);
      const rKneeX = Math.max(0.05, Math.sin(p + Math.PI - 0.65) * 0.62 + 0.16);

      this.applyHipOffset(c * 0.016, -0.04 + bounce * 0.042, 0);
      this.applyDelta('Hips', 0.04, -s * 0.13, c * 0.04);
      this.applyDelta('Spine', 0.03, s * 0.08, -c * 0.025);
      this.applyDelta('Spine1', 0.02, s * 0.09, -c * 0.02);
      this.applyDelta('Spine2', 0.02, s * 0.08, 0);
      this.applyDelta('Neck', -0.03, -s * 0.05, 0);
      this.applyDelta('Head', -0.03, -s * 0.07, 0);

      this.applyDelta('LeftArm', s * 0.36, 0, lDown + 0.08);
      this.applyDelta('LeftForeArm', -0.25 - Math.max(0, -s) * 0.32, 0, 0);
      this.applyDelta('RightArm', -s * 0.36, 0, rDown - 0.08);
      this.applyDelta('RightForeArm', -0.25 - Math.max(0, s) * 0.32, 0, 0);

      this.applyDelta('LeftUpLeg', lHipX, 0.02, 0.02);
      this.applyDelta('LeftLeg', lKneeX, 0, 0);
      this.applyDelta('LeftFoot', -lHipX * 0.35 + c * 0.2 - 0.05, 0, 0);

      this.applyDelta('RightUpLeg', rHipX, -0.02, -0.02);
      this.applyDelta('RightLeg', rKneeX, 0, 0);
      this.applyDelta('RightFoot', -rHipX * 0.35 - c * 0.2 - 0.05, 0, 0);
      return;
    }

    if (animId === 'run') {
      const s = Math.sin(p);
      const c = Math.cos(p);
      const flight = Math.sin(p * 2 - 0.5);

      const lHipX = -s * 0.72 - 0.1;
      const rHipX = s * 0.72 - 0.1;
      const lKneeX = Math.max(0.12, Math.sin(p - 0.7) * 1.05 + 0.45);
      const rKneeX = Math.max(0.12, Math.sin(p + Math.PI - 0.7) * 1.05 + 0.45);

      this.applyHipOffset(c * 0.015, -0.05 + flight * 0.065, 0);
      this.applyDelta('Hips', 0.15, -s * 0.2, c * 0.05);
      this.applyDelta('Spine', 0.08, s * 0.12, -c * 0.03);
      this.applyDelta('Spine1', 0.06, s * 0.14, 0);
      this.applyDelta('Spine2', 0.06, s * 0.12, 0);
      this.applyDelta('Neck', -0.14, -s * 0.08, 0);
      this.applyDelta('Head', -0.12, -s * 0.1, 0);

      this.applyDelta('LeftArm', s * 0.78 - 0.08, 0, lDown + 0.14);
      this.applyDelta('LeftForeArm', -1.28 + s * 0.14, 0, 0);
      this.applyDelta('RightArm', -s * 0.78 - 0.08, 0, rDown - 0.14);
      this.applyDelta('RightForeArm', -1.28 - s * 0.14, 0, 0);

      this.applyDelta('LeftUpLeg', lHipX, 0.02, 0.02);
      this.applyDelta('LeftLeg', lKneeX, 0, 0);
      this.applyDelta('LeftFoot', -lHipX * 0.2 + c * 0.16, 0, 0);

      this.applyDelta('RightUpLeg', rHipX, -0.02, -0.02);
      this.applyDelta('RightLeg', rKneeX, 0, 0);
      this.applyDelta('RightFoot', -rHipX * 0.2 - c * 0.16, 0, 0);
      return;
    }

    if (animId === 'jump') {
      const arc = Math.sin(u * Math.PI);
      const crouch = u < 0.22 ? Math.sin((u / 0.22) * Math.PI) : u > 0.78 ? Math.sin(((u - 0.78) / 0.22) * Math.PI) : 0;
      const air = Math.max(0, Math.sin(((u - 0.18) / 0.64) * Math.PI));

      this.applyHipOffset(0, -crouch * 0.22 + air * 0.36, 0);
      this.applyDelta('Hips', crouch * 0.2 - air * 0.06, 0, 0);
      this.applyDelta('Spine', crouch * 0.18 - air * 0.08, 0, 0);
      this.applyDelta('Head', -crouch * 0.18 + arc * 0.04, 0, 0);

      const armLift = crouch * 0.6 - air * 1.9;
      this.applyDelta('LeftArm', armLift, 0, lDown + 0.18 + air * 0.22);
      this.applyDelta('LeftForeArm', -0.45 - air * 0.3, 0, 0);
      this.applyDelta('RightArm', armLift, 0, rDown - 0.18 - air * 0.22);
      this.applyDelta('RightForeArm', -0.45 - air * 0.3, 0, 0);

      this.applyDelta('LeftUpLeg', -crouch * 0.85 - air * 0.55, 0, 0.04);
      this.applyDelta('LeftLeg', crouch * 1.45 + air * 0.9, 0, 0);
      this.applyDelta('LeftFoot', -crouch * 0.55 + air * 0.18, 0, 0);
      this.applyDelta('RightUpLeg', -crouch * 0.85 - air * 0.38, 0, -0.04);
      this.applyDelta('RightLeg', crouch * 1.45 + air * 0.72, 0, 0);
      this.applyDelta('RightFoot', -crouch * 0.55 + air * 0.22, 0, 0);
      return;
    }

    if (animId === 'wave') {
      const w = Math.sin(p * 3);
      const sway = Math.sin(p);
      this.applyHipOffset(0.025 + sway * 0.008, -0.015, 0);
      this.applyDelta('Hips', 0.01, -0.06, -0.03);
      this.applyDelta('Spine', 0, 0.05, 0.04);
      this.applyDelta('Spine2', -0.02, 0.05, 0.04);
      this.applyDelta('Head', -0.04, -0.05, -0.08 + w * 0.02);

      this.applyDelta('LeftArm', 0.04, 0, lDown + 0.12);
      this.applyDelta('LeftForeArm', -0.32, 0, 0);

      // Right arm raised cleanly to wave
      this.applyDelta('RightArm', -0.25, -0.15, rDown - 2.35 + w * 0.08);
      this.applyDelta('RightForeArm', -0.32, 0, -0.38 + w * 0.34);
      this.applyDelta('RightHand', 0, 0, w * 0.22);

      this.applyDelta('LeftUpLeg', -0.05, 0.05, 0.02);
      this.applyDelta('LeftLeg', 0.1, 0, 0);
      this.applyDelta('RightUpLeg', -0.1, -0.1, -0.06);
      this.applyDelta('RightLeg', 0.2, 0, 0);
      return;
    }

    if (animId === 'crouch') {
      const breath = Math.sin(p);
      this.applyHipOffset(0, -0.3 + breath * 0.01, -0.04);
      this.applyDelta('Hips', 0.3, 0.08, 0);
      this.applyDelta('Spine', 0.16 - breath * 0.02, -0.04, 0);
      this.applyDelta('Spine1', 0.1, 0, 0);
      this.applyDelta('Neck', -0.26, 0, 0);
      this.applyDelta('Head', -0.22, Math.sin(p * 0.5) * 0.08, 0);

      this.applyDelta('LeftArm', -0.45, 0.18, lDown + 0.16);
      this.applyDelta('LeftForeArm', -1.0, 0, 0);
      this.applyDelta('RightArm', -0.52, -0.18, rDown - 0.16);
      this.applyDelta('RightForeArm', -1.05, 0, 0);

      this.applyDelta('LeftUpLeg', -1.15, 0.1, 0.1);
      this.applyDelta('LeftLeg', 1.72, 0, 0);
      this.applyDelta('LeftFoot', -0.5, 0, -0.06);
      this.applyDelta('RightUpLeg', -1.02, -0.1, -0.1);
      this.applyDelta('RightLeg', 1.52, 0, 0);
      this.applyDelta('RightFoot', -0.45, 0, 0.06);
      return;
    }

    if (animId === 'combat') {
      const bob = Math.sin(p * 2);
      const sway = Math.sin(p);
      this.applyHipOffset(sway * 0.022, -0.12 + bob * 0.02, 0);
      this.applyDelta('Hips', 0.12, -0.42, 0);
      this.applyDelta('Spine', 0.08, 0.18, 0);
      this.applyDelta('Spine2', 0.06, 0.16, 0);
      this.applyDelta('Head', -0.12, 0.06, 0);

      this.applyDelta('LeftArm', -0.9 + bob * 0.05, 0.28, lDown + 0.22);
      this.applyDelta('LeftForeArm', -1.45 + bob * 0.06, -0.18, 0);
      this.applyDelta('RightArm', -1.05 - bob * 0.05, -0.32, rDown - 0.22);
      this.applyDelta('RightForeArm', -1.6 - bob * 0.06, 0.2, 0);

      this.applyDelta('LeftUpLeg', -0.52 + bob * 0.04, 0.2, 0.12);
      this.applyDelta('LeftLeg', 0.78, 0, 0);
      this.applyDelta('LeftFoot', -0.25, -0.1, 0);
      this.applyDelta('RightUpLeg', -0.22 - bob * 0.04, -0.15, -0.12);
      this.applyDelta('RightLeg', 0.5, 0, 0);
      this.applyDelta('RightFoot', -0.26, 0.1, 0);
    }
  }
}

export { _axisX, _axisY, _axisZ };
