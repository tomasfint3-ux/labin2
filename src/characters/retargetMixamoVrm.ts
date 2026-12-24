import * as THREE from 'three';

/**
 * Bidirectional bone name table mapping Mixamo FBX tracks ("mixamorig:*")
 * to VRM 1.0 / 0.x humanoid bone names (compatible with @pixiv/three-vrm).
 */
export const MIXAMO_TO_VRM_HUMANOID: Record<string, string> = {
  Hips: 'hips',
  Spine: 'spine',
  Spine1: 'chest',
  Spine2: 'upperChest',
  Neck: 'neck',
  Head: 'head',
  LeftShoulder: 'leftShoulder',
  LeftArm: 'leftUpperArm',
  LeftForeArm: 'leftLowerArm',
  LeftHand: 'leftHand',
  RightShoulder: 'rightShoulder',
  RightArm: 'rightUpperArm',
  RightForeArm: 'rightLowerArm',
  RightHand: 'rightHand',
  LeftUpLeg: 'leftUpperLeg',
  LeftLeg: 'leftLowerLeg',
  LeftFoot: 'leftFoot',
  LeftToeBase: 'leftToes',
  RightUpLeg: 'rightUpperLeg',
  RightLeg: 'rightLowerLeg',
  RightFoot: 'rightFoot',
  RightToeBase: 'rightToes',
  // Fingers
  LeftHandThumb1: 'leftThumbMetacarpal',
  LeftHandThumb2: 'leftThumbProximal',
  LeftHandThumb3: 'leftThumbDistal',
  LeftHandIndex1: 'leftIndexProximal',
  LeftHandIndex2: 'leftIndexIntermediate',
  LeftHandIndex3: 'leftIndexDistal',
  LeftHandMiddle1: 'leftMiddleProximal',
  LeftHandMiddle2: 'leftMiddleIntermediate',
  LeftHandMiddle3: 'leftMiddleDistal',
  LeftHandRing1: 'leftRingProximal',
  LeftHandRing2: 'leftRingIntermediate',
  LeftHandRing3: 'leftRingDistal',
  LeftHandPinky1: 'leftLittleProximal',
  LeftHandPinky2: 'leftLittleIntermediate',
  LeftHandPinky3: 'leftLittleDistal',
  RightHandThumb1: 'rightThumbMetacarpal',
  RightHandThumb2: 'rightThumbProximal',
  RightHandThumb3: 'rightThumbDistal',
  RightHandIndex1: 'rightIndexProximal',
  RightHandIndex2: 'rightIndexIntermediate',
  RightHandIndex3: 'rightIndexDistal',
  RightHandMiddle1: 'rightMiddleProximal',
  RightHandMiddle2: 'rightMiddleIntermediate',
  RightHandMiddle3: 'rightMiddleDistal',
  RightHandRing1: 'rightRingProximal',
  RightHandRing2: 'rightRingIntermediate',
  RightHandRing3: 'rightRingDistal',
  RightHandPinky1: 'rightLittleProximal',
  RightHandPinky2: 'rightLittleIntermediate',
  RightHandPinky3: 'rightLittleDistal',
};

export interface VRMHumanoidLike {
  getNormalizedBoneNode(name: string): THREE.Object3D | null;
}

/**
 * Remaps Mixamo AnimationClip tracks ("mixamorig:LeftArm.quaternion") to the actual
 * normalized VRM bone node names so Drei's useAnimations / AnimationMixer plays them directly.
 * Also supports converting VRM 0.x rest rotation & hip height scaling and optional in-place lock.
 */
export function remapMixamoClipToVRM(
  clip: THREE.AnimationClip,
  vrmHumanoid: VRMHumanoidLike,
  options: { hipsHeightScale?: number; inPlace?: boolean } = {},
): THREE.AnimationClip {
  const { hipsHeightScale = 1, inPlace = true } = options;
  const tracks: THREE.KeyframeTrack[] = [];

  for (const track of clip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx === -1) continue;

    const rawNodeName = track.name.slice(0, dotIdx);
    const property = track.name.slice(dotIdx + 1);
    const cleanMixamoName = rawNodeName
      .replace(/^.*[:|]/, '')
      .replace(/^mixamorig/i, '')
      .replace(/_\d+$/, '');

    const vrmBoneKey = MIXAMO_TO_VRM_HUMANOID[cleanMixamoName];
    if (!vrmBoneKey) continue;

    const targetNode = vrmHumanoid.getNormalizedBoneNode(vrmBoneKey);
    if (!targetNode) continue;

    const sanitizedName = `${THREE.PropertyBinding.sanitizeNodeName(targetNode.name)}.${property}`;

    if (property === 'quaternion' && track instanceof THREE.QuaternionKeyframeTrack) {
      const values = Float32Array.from(track.values);
      tracks.push(new THREE.QuaternionKeyframeTrack(sanitizedName, track.times, values));
    } else if (property === 'position' && vrmBoneKey === 'hips' && track instanceof THREE.VectorKeyframeTrack) {
      const values = Float32Array.from(track.values);
      const startX = values[0];
      const startZ = values[2];
      for (let i = 0; i < values.length; i += 3) {
        values[i] = inPlace ? 0 : (values[i] - startX) * hipsHeightScale;
        values[i + 1] *= hipsHeightScale;
        values[i + 2] = inPlace ? 0 : (values[i + 2] - startZ) * hipsHeightScale;
      }
      tracks.push(new THREE.VectorKeyframeTrack(sanitizedName, track.times, values));
    }
  }

  return new THREE.AnimationClip(`${clip.name}_vrm`, clip.duration, tracks);
}
