import * as THREE from 'three';

// Reusable module-scope math helpers (zero per-frame GC allocation)
const _rootWorld = new THREE.Vector3();
const _midWorld = new THREE.Vector3();
const _endWorld = new THREE.Vector3();
const _targetLocal = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _toEnd = new THREE.Vector3();
const _toMid = new THREE.Vector3();
const _poleDir = new THREE.Vector3();
const _planeNormal = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _parentInvQuat = new THREE.Quaternion();
const _deltaQuat = new THREE.Quaternion();
const _targetWorldQuat = new THREE.Quaternion();
const _lookMat = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Second-order spring solver for organic secondary motion (breathing inertia, head drift, camera feel).
 */
export class SpringValue {
  public value: number;
  public velocity = 0;
  public stiffness: number;
  public damping: number;

  constructor(initial = 0, stiffness = 90, damping = 14) {
    this.value = initial;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  public step(target: number, dt: number): number {
    const safeDt = Math.min(dt, 0.05);
    const force = -this.stiffness * (this.value - target) - this.damping * this.velocity;
    this.velocity += force * safeDt;
    this.value += this.velocity * safeDt;
    return this.value;
  }

  public reset(value: number): void {
    this.value = value;
    this.velocity = 0;
  }
}

/**
 * Analytical Two-Bone Inverse Kinematics solver (Law of Cosines) with pole vector guidance.
 * Operates directly on Three.js Bone world transforms without heap allocations.
 */
export function solveTwoBoneIK(
  rootBone: THREE.Bone,
  midBone: THREE.Bone,
  endBone: THREE.Bone,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3,
  weight = 1.0,
): void {
  if (weight <= 0.001) return;

  rootBone.updateWorldMatrix(true, true);
  rootBone.getWorldPosition(_rootWorld);
  midBone.getWorldPosition(_midWorld);
  endBone.getWorldPosition(_endWorld);

  const lenA = _rootWorld.distanceTo(_midWorld);
  const lenB = _midWorld.distanceTo(_endWorld);
  if (lenA < 0.001 || lenB < 0.001) return;

  const maxReach = (lenA + lenB) * 0.995;
  const minReach = Math.abs(lenA - lenB) + 0.02;

  _toTarget.subVectors(targetWorld, _rootWorld);
  const rawDist = _toTarget.length();
  const dist = THREE.MathUtils.clamp(rawDist, minReach, maxReach);
  if (rawDist < 0.0001) return;
  _toTarget.normalize();

  // Law of cosines for bend angles
  const cosRootAngle = THREE.MathUtils.clamp(
    (lenA * lenA + dist * dist - lenB * lenB) / (2 * lenA * dist),
    -1,
    1,
  );
  const desiredRootAngle = Math.acos(cosRootAngle);

  // Desired mid-joint world position along pole plane
  _poleDir.subVectors(poleWorld, _rootWorld);
  _planeNormal.crossVectors(_toTarget, _poleDir);
  if (_planeNormal.lengthSq() < 1e-6) {
    _planeNormal.set(1, 0, 0);
  } else {
    _planeNormal.normalize();
  }

  // Orthogonal direction in bend plane toward pole
  const _bendDir = _axis.crossVectors(_planeNormal, _toTarget).normalize();
  const desiredMidWorld = _targetLocal
    .copy(_rootWorld)
    .addScaledVector(_toTarget, Math.cos(desiredRootAngle) * lenA)
    .addScaledVector(_bendDir, Math.sin(desiredRootAngle) * lenA);

  // Rotate rootBone so midBone aligns with desiredMidWorld
  _toMid.subVectors(_midWorld, _rootWorld).normalize();
  const _newToMid = _toEnd.subVectors(desiredMidWorld, _rootWorld).normalize();
  _deltaQuat.setFromUnitVectors(_toMid, _newToMid);

  if (rootBone.parent) {
    rootBone.parent.getWorldQuaternion(_parentInvQuat).invert();
  } else {
    _parentInvQuat.identity();
  }

  rootBone.getWorldQuaternion(_targetWorldQuat);
  _deltaQuat.multiply(_targetWorldQuat);
  _deltaQuat.premultiply(_parentInvQuat);
  if (weight < 0.999) {
    rootBone.quaternion.slerp(_deltaQuat, weight);
  } else {
    rootBone.quaternion.copy(_deltaQuat);
  }

  // Refresh matrices before solving mid bone
  rootBone.updateWorldMatrix(true, true);
  midBone.getWorldPosition(_midWorld);
  endBone.getWorldPosition(_endWorld);

  // Desired end point clamped to reach
  const clampedEnd = _targetLocal.copy(_rootWorld).addScaledVector(_toTarget, dist);
  _toEnd.subVectors(_endWorld, _midWorld).normalize();
  _toTarget.subVectors(clampedEnd, _midWorld).normalize();

  _deltaQuat.setFromUnitVectors(_toEnd, _toTarget);
  if (midBone.parent) {
    midBone.parent.getWorldQuaternion(_parentInvQuat).invert();
  } else {
    _parentInvQuat.identity();
  }
  midBone.getWorldQuaternion(_targetWorldQuat);
  _deltaQuat.multiply(_targetWorldQuat);
  _deltaQuat.premultiply(_parentInvQuat);

  if (weight < 0.999) {
    midBone.quaternion.slerp(_deltaQuat, weight);
  } else {
    midBone.quaternion.copy(_deltaQuat);
  }

  midBone.updateWorldMatrix(true, true);
}

/**
 * Smoothly steers a head/neck bone toward a world-space point with anatomical yaw/pitch limits.
 */
export function applyDampedLookAt(
  headBone: THREE.Bone,
  lookTargetWorld: THREE.Vector3,
  characterWorldQuat: THREE.Quaternion,
  weight: number,
): void {
  if (weight <= 0.001) return;
  headBone.updateWorldMatrix(true, false);
  headBone.getWorldPosition(_rootWorld);

  _toTarget.subVectors(lookTargetWorld, _rootWorld);
  if (_toTarget.lengthSq() < 0.04) return;
  _toTarget.normalize();

  // Convert direction into character local space to enforce natural neck limits
  _parentInvQuat.copy(characterWorldQuat).invert();
  _toTarget.applyQuaternion(_parentInvQuat);

  // Only look toward targets in front hemisphere
  if (_toTarget.z < 0.05) return;

  const yaw = THREE.MathUtils.clamp(Math.atan2(_toTarget.x, _toTarget.z), -0.65, 0.65);
  const pitch = THREE.MathUtils.clamp(-Math.atan2(_toTarget.y, Math.sqrt(_toTarget.x * _toTarget.x + _toTarget.z * _toTarget.z)), -0.35, 0.35);

  _lookMat.makeRotationFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  _deltaQuat.setFromRotationMatrix(_lookMat);

  // Blend cleanly on top of current pose rotation
  _targetWorldQuat.copy(headBone.quaternion).multiply(_deltaQuat);
  headBone.quaternion.slerp(_targetWorldQuat, THREE.MathUtils.clamp(weight, 0, 1));
}

export const _scratchVec3 = new THREE.Vector3();
export const _scratchVec3B = new THREE.Vector3();
export const _scratchQuat = new THREE.Quaternion();
export { _up };
