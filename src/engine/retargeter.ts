import * as THREE from 'three';

const CUSTOM_BONE_ALIASES: Record<string, string> = {
  hip: 'hips',
  pelvis: 'hips',
  chest: 'spine2',
  upperchest: 'spine2',
  l_shoulder: 'leftshoulder',
  l_clavicle: 'leftshoulder',
  l_arm: 'leftarm',
  l_upperarm: 'leftarm',
  l_elbow: 'leftforearm',
  l_forearm: 'leftforearm',
  l_wrist: 'lefthand',
  l_hand: 'lefthand',
  r_shoulder: 'rightshoulder',
  r_clavicle: 'rightshoulder',
  r_arm: 'rightarm',
  r_upperarm: 'rightarm',
  r_elbow: 'rightforearm',
  r_forearm: 'rightforearm',
  r_wrist: 'righthand',
  r_hand: 'righthand',
  l_leg: 'leftupleg',
  l_thigh: 'leftupleg',
  l_knee: 'leftleg',
  l_shin: 'leftleg',
  l_ankle: 'leftfoot',
  l_foot: 'lefttoebase',
  l_toes: 'lefttoe_end',
  r_leg: 'rightupleg',
  r_thigh: 'rightupleg',
  r_knee: 'rightleg',
  r_shin: 'rightleg',
  r_ankle: 'rightfoot',
  r_foot: 'righttoebase',
  r_toes: 'righttoe_end',
  // Fingers
  l_thumb1: 'lefthandthumb1',
  l_thumb2: 'lefthandthumb2',
  l_thumb3: 'lefthandthumb3',
  l_point1: 'lefthandindex1',
  l_point2: 'lefthandindex2',
  l_point3: 'lefthandindex3',
  l_middle1: 'lefthandmiddle1',
  l_middle2: 'lefthandmiddle2',
  l_middle3: 'lefthandmiddle3',
  l_ring1: 'lefthandring1',
  l_ring2: 'lefthandring2',
  l_ring3: 'lefthandring3',
  l_pink1: 'lefthandpinky1',
  l_pink2: 'lefthandpinky2',
  l_pink3: 'lefthandpinky3',
  r_thumb1: 'righthandthumb1',
  r_thumb2: 'righthandthumb2',
  r_thumb3: 'righthandthumb3',
  r_point1: 'righthandindex1',
  r_point2: 'righthandindex2',
  r_point3: 'righthandindex3',
  r_middle1: 'righthandmiddle1',
  r_middle2: 'righthandmiddle2',
  r_middle3: 'righthandmiddle3',
  r_ring1: 'righthandring1',
  r_ring2: 'righthandring2',
  r_ring3: 'righthandring3',
  r_pink1: 'righthandpinky1',
  r_pink2: 'righthandpinky2',
  r_pink3: 'righthandpinky3',
};

/**
 * Normalizes Mixamo / Sketchfab / Cinema4D / Blender humanoid bone names into a canonical lowercase key.
 * Example: "mixamorig:LeftArm_09" -> "leftarm", "L_elbow" -> "leftforearm".
 */
export function canonicalBoneName(name: string): string {
  const cleaned = name
    .replace(/^.*[:|]/, '')
    .replace(/^mixamorig/i, '')
    .replace(/_\d+$/, '')
    .toLowerCase();
  return CUSTOM_BONE_ALIASES[cleaned] ?? cleaned;
}

interface RestBonePose {
  bone: THREE.Bone;
  canonical: string;
  restLocalPos: THREE.Vector3;
  restLocalQuat: THREE.Quaternion;
  restWorldPos: THREE.Vector3;
  restWorldQuat: THREE.Quaternion;
  restWorldQuatInv: THREE.Quaternion;
}

export interface RigRestSnapshot {
  root: THREE.Object3D;
  bones: THREE.Bone[];
  byCanonical: Map<string, RestBonePose>;
  orderedPoses: RestBonePose[];
  hipsKey: string | null;
  hipsRestHeight: number;
  rootWorldQuatInv: THREE.Quaternion;
}

export interface ExternalAnimationSource {
  id: string;
  label: string;
  category: string;
  source: 'builtin' | 'upload';
  root: THREE.Group;
  clip: THREE.AnimationClip;
  rest: RigRestSnapshot;
  inPlace: boolean;
  duration: number;
  boneCount: number;
}

// Primary limb bones that benefit from virtual T-pose / A-pose direction alignment
const ALIGN_DIRECTION_PAIRS: Record<string, string> = {
  leftarm: 'leftforearm',
  rightarm: 'rightforearm',
  leftforearm: 'lefthand',
  rightforearm: 'righthand',
  leftupleg: 'leftleg',
  rightupleg: 'rightleg',
  leftleg: 'leftfoot',
  rightleg: 'rightfoot',
};

function getBoneDepth(bone: THREE.Object3D, root: THREE.Object3D): number {
  let depth = 0;
  let cur: THREE.Object3D | null = bone;
  while (cur && cur !== root) {
    depth += 1;
    cur = cur.parent;
  }
  return depth;
}

/**
 * Captures the rest pose of every bone in a rig relative to its root object.
 * Must be called BEFORE any AnimationMixer or pose driver modifies the skeleton.
 */
export function captureRigRestSnapshot(root: THREE.Object3D, allBones: THREE.Bone[]): RigRestSnapshot {
  root.updateMatrixWorld(true);

  const rootWorldQuat = new THREE.Quaternion();
  const rootWorldPos = new THREE.Vector3();
  const rootWorldScale = new THREE.Vector3();
  root.matrixWorld.decompose(rootWorldPos, rootWorldQuat, rootWorldScale);
  const rootWorldQuatInv = rootWorldQuat.clone().invert();

  const sorted = [...allBones].sort((a, b) => getBoneDepth(a, root) - getBoneDepth(b, root));
  const byCanonical = new Map<string, RestBonePose>();
  const orderedPoses: RestBonePose[] = [];
  let hipsKey: string | null = null;
  let hipsRestHeight = 1.0;

  for (const bone of sorted) {
    const canonical = canonicalBoneName(bone.name);
    if (!canonical || byCanonical.has(canonical)) continue;

    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    const ws = new THREE.Vector3();
    bone.matrixWorld.decompose(wp, wq, ws);

    // Express world pose relative to root frame so different model scales/placements match cleanly
    const relPos = wp.clone().sub(rootWorldPos);
    const relQuat = rootWorldQuatInv.clone().multiply(wq);

    const pose: RestBonePose = {
      bone,
      canonical,
      restLocalPos: bone.position.clone(),
      restLocalQuat: bone.quaternion.clone(),
      restWorldPos: relPos,
      restWorldQuat: relQuat,
      restWorldQuatInv: relQuat.clone().invert(),
    };
    byCanonical.set(canonical, pose);
    orderedPoses.push(pose);

    if (canonical === 'hips') {
      hipsKey = canonical;
      hipsRestHeight = Math.max(Math.abs(relPos.y), 0.05);
    }
  }

  return {
    root,
    bones: sorted,
    byCanonical,
    orderedPoses,
    hipsKey,
    hipsRestHeight,
    rootWorldQuatInv,
  };
}

export function createExternalAnimationSource(
  id: string,
  label: string,
  category: string,
  source: 'builtin' | 'upload',
  root: THREE.Group,
  rawClip: THREE.AnimationClip,
  inPlace = true,
): ExternalAnimationSource {
  const boneSet = new Set<THREE.Bone>();
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      boneSet.add(obj as THREE.Bone);
    }
  });
  const bones = Array.from(boneSet);
  const rest = captureRigRestSnapshot(root, bones);

  const clip = rawClip.clone();
  clip.name = label;

  return {
    id,
    label,
    category,
    source,
    root,
    clip,
    rest,
    inPlace,
    duration: Math.max(clip.duration, 0.01),
    boneCount: bones.length,
  };
}

const _tmpVec = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpQuatB = new THREE.Quaternion();
const _tmpMat4 = new THREE.Matrix4();
const _tmpScale = new THREE.Vector3();
const _sDir = new THREE.Vector3();
const _tDir = new THREE.Vector3();
const _alignQ = new THREE.Quaternion();
const _deltaWorld = new THREE.Quaternion();
const _desiredWorld = new THREE.Quaternion();
const _desiredLocal = new THREE.Quaternion();
const _parentWorldQuat = new THREE.Quaternion();
const _parentWorldMatInv = new THREE.Matrix4();

/**
 * Retargets an external animation clip (e.g. Mixamo FBX) onto any target humanoid rig.
 * Uses character-space rest-pose quaternion delta compensation plus virtual T-pose alignment
 * for arms/legs so A-pose GLB models match T-pose FBX clips without drooping or twisting.
 * Returns a native AnimationClip directly playable by the target's AnimationMixer at full speed.
 */
export function retargetClipToRig(
  animSource: ExternalAnimationSource,
  targetRest: RigRestSnapshot,
): THREE.AnimationClip | null {
  const sourceRoot = animSource.root;
  const targetRoot = targetRest.root;

  // Save live target pose so we never corrupt the active scene graph
  const savedTargetLocals = targetRest.orderedPoses.map((p) => ({
    bone: p.bone,
    pos: p.bone.position.clone(),
    quat: p.bone.quaternion.clone(),
  }));

  // Save rootWrapper transform and temporarily reset to identity for clean rest-frame math
  const savedRootPos = targetRoot.position.clone();
  const savedRootQuat = targetRoot.quaternion.clone();
  const savedRootScale = targetRoot.scale.clone();

  const savedSourceLocals = animSource.rest.orderedPoses.map((p) => ({
    bone: p.bone,
    pos: p.bone.position.clone(),
    quat: p.bone.quaternion.clone(),
  }));

  // Pair bones present in both source and target rigs, sorted top-down
  const pairs: Array<{
    canonical: string;
    src: RestBonePose;
    dst: RestBonePose;
    alignedDstRestWorldQuat: THREE.Quaternion;
  }> = [];

  for (const dst of targetRest.orderedPoses) {
    const src = animSource.rest.byCanonical.get(dst.canonical);
    if (!src) continue;

    // Virtual T-pose limb alignment (e.g. lifts GLB A-pose arms into exact FBX T-pose)
    const aligned = dst.restWorldQuat.clone();
    const childKey = ALIGN_DIRECTION_PAIRS[dst.canonical];
    if (childKey) {
      const srcChild = animSource.rest.byCanonical.get(childKey);
      const dstChild = targetRest.byCanonical.get(childKey);
      if (srcChild && dstChild) {
        _sDir.copy(srcChild.restWorldPos).sub(src.restWorldPos);
        _tDir.copy(dstChild.restWorldPos).sub(dst.restWorldPos);
        if (_sDir.lengthSq() > 1e-6 && _tDir.lengthSq() > 1e-6) {
          _sDir.normalize();
          _tDir.normalize();
          const dot = THREE.MathUtils.clamp(_tDir.dot(_sDir), -1, 1);
          // Only correct meaningful pose mismatches (> 2 deg) and avoid degenerate 180-deg flips
          if (dot < 0.9994 && dot > -0.95) {
            _alignQ.setFromUnitVectors(_tDir, _sDir);
            aligned.premultiply(_alignQ);
          }
        }
      }
    }

    pairs.push({
      canonical: dst.canonical,
      src,
      dst,
      alignedDstRestWorldQuat: aligned,
    });
  }

  if (pairs.length === 0) {
    return null;
  }

  const duration = Math.max(animSource.clip.duration, 0.01);
  const mixer = new THREE.AnimationMixer(sourceRoot);
  const action = mixer.clipAction(animSource.clip);
  action.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play();

  const sampleAt = (timeSec: number) => {
    action.time = Math.max(0, Math.min(timeSec, duration));
    mixer.update(0);
    sourceRoot.updateMatrixWorld(true);
  };
  const fps = 30;
  const frameCount = Math.min(Math.max(Math.round(duration * fps) + 1, 2), 600);
  const times = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    times[f] = (f / (frameCount - 1)) * duration;
  }

  const quatBuffers = pairs.map(() => new Float32Array(frameCount * 4));
  const hipsPairIdx = pairs.findIndex((p) => p.canonical === 'hips');
  const hipsPosBuffer = hipsPairIdx >= 0 ? new Float32Array(frameCount * 3) : null;

  // Pre-sample source hips start/end positions to strip linear root drift (in-place mode)
  const srcHipsStart = new THREE.Vector3();
  const srcHipsEnd = new THREE.Vector3();
  const srcHipsRaw = new THREE.Vector3();
  const srcRootPos = new THREE.Vector3();
  const srcRootQuatInv = new THREE.Quaternion();

  try {
    targetRoot.position.set(0, 0, 0);
    targetRoot.quaternion.set(0, 0, 0, 1);
    targetRoot.scale.set(1, 1, 1);
    // Start target from its clean rest pose
    for (const saved of savedTargetLocals) {
      const p = targetRest.byCanonical.get(canonicalBoneName(saved.bone.name));
      if (p) {
        saved.bone.position.copy(p.restLocalPos);
        saved.bone.quaternion.copy(p.restLocalQuat);
      }
    }
    targetRoot.updateMatrixWorld(true);

    sourceRoot.updateMatrixWorld(true);
    sourceRoot.matrixWorld.decompose(srcRootPos, _tmpQuat, _tmpScale);
    srcRootQuatInv.copy(_tmpQuat).invert();

    const hipHeightRatio = targetRest.hipsRestHeight / Math.max(animSource.rest.hipsRestHeight, 0.01);

    if (hipsPairIdx >= 0 && animSource.inPlace) {
      const srcHips = pairs[hipsPairIdx].src.bone;
      sampleAt(0);
      srcHips.getWorldPosition(srcHipsStart);
      srcHipsStart.sub(srcRootPos);

      sampleAt(duration);
      srcHips.getWorldPosition(srcHipsEnd);
      srcHipsEnd.sub(srcRootPos);
    }

    for (let f = 0; f < frameCount; f++) {
      const t = times[f];
      const u = duration > 0 ? t / duration : 0;
      sampleAt(t);

      // Update hips translation first (in-place scaled into target parent local space)
      if (hipsPairIdx >= 0 && hipsPosBuffer) {
        const hp = pairs[hipsPairIdx];
        hp.src.bone.getWorldPosition(srcHipsRaw);
        srcHipsRaw.sub(srcRootPos);

        const dy = (srcHipsRaw.y - hp.src.restWorldPos.y) * hipHeightRatio;
        let dx = (srcHipsRaw.x - hp.src.restWorldPos.x) * hipHeightRatio;
        let dz = (srcHipsRaw.z - hp.src.restWorldPos.z) * hipHeightRatio;

        if (animSource.inPlace) {
          const driftX = srcHipsStart.x + (srcHipsEnd.x - srcHipsStart.x) * u;
          const driftZ = srcHipsStart.z + (srcHipsEnd.z - srcHipsStart.z) * u;
          dx = (srcHipsRaw.x - driftX) * hipHeightRatio;
          dz = (srcHipsRaw.z - driftZ) * hipHeightRatio;
        }

        _tmpVec.set(
          hp.dst.restWorldPos.x + dx,
          hp.dst.restWorldPos.y + dy,
          hp.dst.restWorldPos.z + dz,
        );

        const parent = hp.dst.bone.parent;
        if (parent) {
          parent.updateWorldMatrix(true, false);
          _parentWorldMatInv.copy(parent.matrixWorld).invert();
          _tmpVec.applyMatrix4(_parentWorldMatInv);
        }
        hp.dst.bone.position.copy(_tmpVec);
        hipsPosBuffer[f * 3] = _tmpVec.x;
        hipsPosBuffer[f * 3 + 1] = _tmpVec.y;
        hipsPosBuffer[f * 3 + 2] = _tmpVec.z;
      }

      // Update paired bone rotations strictly top-down so parentWorld is always fresh
      for (let p = 0; p < pairs.length; p++) {
        const pair = pairs[p];
        pair.src.bone.matrixWorld.decompose(_tmpVecB, _tmpQuat, _tmpScale);
        // Source world quat relative to source root
        _tmpQuatB.copy(srcRootQuatInv).multiply(_tmpQuat);
        // World delta from source rest
        _deltaWorld.copy(_tmpQuatB).multiply(pair.src.restWorldQuatInv);
        // Apply delta to target's T-pose-aligned rest orientation
        _desiredWorld.copy(_deltaWorld).multiply(pair.alignedDstRestWorldQuat);

        const parent = pair.dst.bone.parent;
        if (parent) {
          parent.updateWorldMatrix(true, false);
          parent.matrixWorld.decompose(_tmpVecB, _parentWorldQuat, _tmpScale);
          _desiredLocal.copy(_parentWorldQuat).invert().multiply(_desiredWorld);
        } else {
          _desiredLocal.copy(_desiredWorld);
        }
        _desiredLocal.normalize();
        pair.dst.bone.quaternion.copy(_desiredLocal);

        // Enforce quaternion hemisphere continuity for clean slerp interpolation
        const out = quatBuffers[p];
        const base = f * 4;
        if (f > 0) {
          const prevDot =
            out[base - 4] * _desiredLocal.x +
            out[base - 3] * _desiredLocal.y +
            out[base - 2] * _desiredLocal.z +
            out[base - 1] * _desiredLocal.w;
          if (prevDot < 0) {
            out[base] = -_desiredLocal.x;
            out[base + 1] = -_desiredLocal.y;
            out[base + 2] = -_desiredLocal.z;
            out[base + 3] = -_desiredLocal.w;
            continue;
          }
        }
        out[base] = _desiredLocal.x;
        out[base + 1] = _desiredLocal.y;
        out[base + 2] = _desiredLocal.z;
        out[base + 3] = _desiredLocal.w;
      }

      // Unused matrix ref safety cleanup
      _tmpMat4.identity();
    }
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(sourceRoot);

    for (const saved of savedSourceLocals) {
      saved.bone.position.copy(saved.pos);
      saved.bone.quaternion.copy(saved.quat);
    }
    sourceRoot.updateMatrixWorld(true);

    targetRoot.position.copy(savedRootPos);
    targetRoot.quaternion.copy(savedRootQuat);
    targetRoot.scale.copy(savedRootScale);
    for (const saved of savedTargetLocals) {
      saved.bone.position.copy(saved.pos);
      saved.bone.quaternion.copy(saved.quat);
    }
    targetRoot.updateMatrixWorld(true);
  }

  const tracks: THREE.KeyframeTrack[] = [];
  if (hipsPairIdx >= 0 && hipsPosBuffer) {
    const trackNode = THREE.PropertyBinding.sanitizeNodeName(pairs[hipsPairIdx].dst.bone.name);
    tracks.push(
      new THREE.VectorKeyframeTrack(`${trackNode}.position`, times, hipsPosBuffer),
    );
  }
  for (let p = 0; p < pairs.length; p++) {
    const trackNode = THREE.PropertyBinding.sanitizeNodeName(pairs[p].dst.bone.name);
    tracks.push(
      new THREE.QuaternionKeyframeTrack(`${trackNode}.quaternion`, times, quatBuffers[p]),
    );
  }

  return new THREE.AnimationClip(animSource.label, duration, tracks);
}
