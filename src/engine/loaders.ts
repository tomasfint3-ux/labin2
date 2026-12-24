import { unzipSync } from 'fflate';
import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { type VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { LoadedModelMeta, MaterialModeId } from '../types/studio';
import { BodySculptSpec, MaterialPBRHint } from './modelRegistry';
import { createExternalAnimationSource, ExternalAnimationSource } from './retargeter';
import { buildSofiaFromOlgaProxy, SofiaProxyHandle } from '../characters/buildSofiaFromOlgaProxy';

const LFS_SIGNATURE = 'version https://git-lfs.github.com/spec/v1';

export function isGitLfsPointer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength === 0 || buffer.byteLength > 1024) return false;
  const text = new TextDecoder('ascii').decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 128)));
  return text.startsWith(LFS_SIGNATURE);
}

function createConfiguredGLTFLoader(): { loader: GLTFLoader; dispose: () => void } {
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('/draco/gltf/');
  dracoLoader.preload();

  const loader = new GLTFLoader();
  loader.setDRACOLoader(dracoLoader);

  return {
    loader,
    dispose: () => {
      dracoLoader.dispose();
    },
  };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface LoadedGLBResult {
  rootWrapper: THREE.Group; // Grounded at bottom-center (0, 0, 0), normalized height
  modelScene: THREE.Group;
  animations: THREE.AnimationClip[];
  meshes: THREE.Mesh[];
  bones: THREE.Bone[];
  baseHeight: number;
  meta: LoadedModelMeta;
  sofiaProxyHandle?: SofiaProxyHandle;
}

export interface LoadedVRMResult extends LoadedGLBResult {
  vrm: VRM;
}

function convertSmoothnessImageToRoughnessTexture(img: HTMLImageElement, maxAnisotropy: number): THREE.CanvasTexture | null {
  try {
    const w = Math.min(img.naturalWidth || img.width || 512, 1024);
    const h = Math.min(img.naturalHeight || img.height || 512, 1024);
    if (w <= 0 || h <= 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      const rough = 255 - d[i];
      d[i] = rough;
      d[i + 1] = rough;
      d[i + 2] = rough;
      d[i + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.flipY = true;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

function loadTextureWithHint(
  loader: THREE.TextureLoader,
  url: string,
  maxAnisotropy: number,
  isColor: boolean,
): THREE.Texture {
  const tex = loader.load(url);
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function upgradeLegacyMaterialToPBR(raw: THREE.Material, maxAnisotropy: number): THREE.Material {
  if ((raw as THREE.MeshStandardMaterial).isMeshStandardMaterial || (raw as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
    return raw;
  }
  const src = raw as THREE.MeshPhongMaterial & THREE.MeshLambertMaterial;
  if (!src.isMeshPhongMaterial && !src.isMeshLambertMaterial) {
    return raw;
  }
  const std = new THREE.MeshStandardMaterial({
    name: src.name,
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: src.map ?? null,
    normalMap: src.normalMap ?? null,
    bumpMap: src.bumpMap ?? null,
    bumpScale: src.bumpScale ?? 1,
    emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: src.emissiveMap ?? null,
    emissiveIntensity: src.emissiveMap ? 1.4 : 0,
    alphaMap: src.alphaMap ?? null,
    alphaTest: src.alphaTest ?? 0,
    transparent: Boolean(src.transparent),
    opacity: src.opacity ?? 1,
    roughness: 0.62,
    metalness: 0.12,
    side: src.side,
  });
  if (std.map) {
    std.map.colorSpace = THREE.SRGBColorSpace;
    std.map.anisotropy = maxAnisotropy;
  }
  if (std.emissiveMap) {
    std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    std.emissiveMap.anisotropy = maxAnisotropy;
  }
  if (std.normalMap) {
    std.normalMap.colorSpace = THREE.NoColorSpace;
    std.normalMap.anisotropy = maxAnisotropy;
  }
  src.dispose();
  return std;
}

function applyPBRHints(
  mesh: THREE.Mesh,
  pbrHints: Record<string, MaterialPBRHint>,
  maxAnisotropy: number,
  textureSet: Set<THREE.Texture>,
): void {
  const texLoader = new THREE.TextureLoader();
  const applyOne = (mat: THREE.Material): THREE.Material => {
    const std = mat as THREE.MeshStandardMaterial;
    if (!std?.isMeshStandardMaterial) return mat;
    const key = (std.name || '').toLowerCase();
    const hintKey = Object.keys(pbrHints).find((k) => key === k.toLowerCase() || key.includes(k.toLowerCase()));
    if (!hintKey) return mat;
    const hint = pbrHints[hintKey];

    if (hint.color) {
      std.map = loadTextureWithHint(texLoader, hint.color, maxAnisotropy, true);
      std.color.setHex(0xffffff);
      textureSet.add(std.map);
    }
    if (hint.normal) {
      std.normalMap = loadTextureWithHint(texLoader, hint.normal, maxAnisotropy, false);
      textureSet.add(std.normalMap);
    }
    if (hint.metalness) {
      std.metalnessMap = loadTextureWithHint(texLoader, hint.metalness, maxAnisotropy, false);
      std.metalness = hint.metalnessScalar ?? 1.0;
      textureSet.add(std.metalnessMap);
    }
    if (hint.smoothness) {
      std.roughness = hint.roughnessScalar ?? 1.0;
      texLoader.load(hint.smoothness, (loadedTex) => {
        const roughTex = convertSmoothnessImageToRoughnessTexture(loadedTex.image as HTMLImageElement, maxAnisotropy);
        loadedTex.dispose();
        if (roughTex) {
          std.roughnessMap = roughTex;
          std.roughness = 1.0;
          std.needsUpdate = true;
        }
      });
    }
    if (hint.emissive) {
      std.emissiveMap = loadTextureWithHint(texLoader, hint.emissive, maxAnisotropy, true);
      std.emissive.setHex(0xffffff);
      std.emissiveIntensity = 1.65;
      textureSet.add(std.emissiveMap);
    }
    std.needsUpdate = true;
    return std;
  };

  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(applyOne) : applyOne(mesh.material);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Smoothly sculpts hips, glutes, torso proportions, and head roundness directly in
 * SkinnedMesh bind-pose space, updating bone rest positions and boneInverses by the
 * exact rigid chain delta so animations and retargeting stay tear-free.
 */
export function applyBodySculpt(modelScene: THREE.Group, sculpt: BodySculptSpec): void {
  const hipWidth = sculpt.hipWidthBoost ?? 0;
  const gluteDepth = sculpt.gluteDepthBoost ?? 0;
  const gluteLift = sculpt.gluteLift ?? 0;
  const waistPinch = sculpt.waistPinch ?? 0;
  const hipY = sculpt.hipCenterY ?? 8.5;
  const gluteY = sculpt.gluteCenterY ?? 5.5;
  const waistY = sculpt.waistCenterY ?? 23.0;

  const torsoHeightScale = sculpt.torsoHeightScale ?? 1;
  const torsoWidthScale = sculpt.torsoWidthScale ?? 1;
  const torsoDepthScale = sculpt.torsoDepthScale ?? 1;
  const headWidthScale = sculpt.headWidthScale ?? 1;
  const headHeightScale = sculpt.headHeightScale ?? 1;
  const headDepthScale = sculpt.headDepthScale ?? 1;

  const hiddenProps = sculpt.hiddenProps ?? [];

  const hasHipSculpt = Boolean(hipWidth || gluteDepth || gluteLift || waistPinch);
  const hasTorsoSculpt =
    Math.abs(torsoHeightScale - 1) > 1e-4 ||
    Math.abs(torsoWidthScale - 1) > 1e-4 ||
    Math.abs(torsoDepthScale - 1) > 1e-4;
  const hasHeadSculpt =
    Math.abs(headWidthScale - 1) > 1e-4 ||
    Math.abs(headHeightScale - 1) > 1e-4 ||
    Math.abs(headDepthScale - 1) > 1e-4;
  const hasHiddenProps = hiddenProps.length > 0;

  if (!hasHipSculpt && !hasTorsoSculpt && !hasHeadSculpt && !hasHiddenProps) return;

  // Remove requested accessory subtrees before mesh collection, shadows, bounds, and export
  if (hasHiddenProps) {
    hiddenProps.forEach((propName) => {
      const prop = modelScene.getObjectByName(propName);
      if (!prop) return;
      prop.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.geometry?.dispose();
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          mats.forEach((m) => m?.dispose?.());
        }
      });
      prop.removeFromParent();
    });
  }

  modelScene.updateMatrixWorld(true);

  const isPelvisBone = (bn: string) =>
    bn === 'hip' ||
    bn === 'hips' ||
    bn === 'l_leg' ||
    bn === 'r_leg' ||
    bn === 'spine' ||
    /mixamorig:?hips/.test(bn) ||
    /mixamorig:?(left|right)upleg/.test(bn) ||
    /mixamorig:?spine($|_)/.test(bn);

  const isTorsoCoreBone = (bn: string) =>
    bn === 'spine' ||
    bn === 'chest' ||
    bn === 'neck' ||
    /breast/.test(bn) ||
    /mixamorig:?spine/.test(bn) ||
    /mixamorig:?neck/.test(bn);

  const isLeftArmBone = (bn: string) =>
    /^l_(shoulder|arm|elbow|wrist|thumb|point|middle|ring|pink)/.test(bn) ||
    /^joint_3($|_2|_3|_4|_5)$/.test(bn) ||
    /mixamorig:?left(shoulder|arm|forearm|hand)/.test(bn);

  const isRightArmBone = (bn: string) =>
    /^r_(shoulder|arm|elbow|wrist|thumb|point|middle|ring|pink)/.test(bn) ||
    /^joint_3_(6|7|8|9|10)$/.test(bn) ||
    /mixamorig:?right(shoulder|arm|forearm|hand)/.test(bn);

  const isHeadCoreBone = (bn: string) =>
    bn === 'head' ||
    bn === 'jaw' ||
    bn === 'lip' ||
    bn === 'l_eye' ||
    bn === 'r_eye' ||
    bn === 'tip' ||
    /mixamorig:?head/.test(bn);

  const isPonytailBone = (bn: string) => /ponytail|braid|hair/.test(bn);

  // Compute skeleton reference heights from the primary body mesh
  let primaryMesh: THREE.SkinnedMesh | null = null;
  modelScene.traverse((child) => {
    if (!primaryMesh && child instanceof THREE.SkinnedMesh && child.skeleton) {
      primaryMesh = child;
    }
  });

  const boneMeshLocalPos = new Map<string, THREE.Vector3>();
  const oldBoneWorldPos = new Map<THREE.Bone, THREE.Vector3>();
  const boneWorldDelta = new Map<THREE.Bone, THREE.Vector3>();
  const primaryInvBind = new THREE.Matrix4();

  if (primaryMesh) {
    const pm = primaryMesh as THREE.SkinnedMesh;
    primaryInvBind.copy(pm.bindMatrix).invert();
    pm.skeleton.bones.forEach((b) => {
      const wp = new THREE.Vector3();
      b.getWorldPosition(wp);
      oldBoneWorldPos.set(b, wp);
      const ml = wp.clone().applyMatrix4(primaryInvBind);
      boneMeshLocalPos.set(b.name.toLowerCase(), ml);
    });
  }

  const hipBoneY = boneMeshLocalPos.get('hip')?.y ?? 12.71;
  const spineBoneY = boneMeshLocalPos.get('spine')?.y ?? 28.99;
  const chestBoneY = boneMeshLocalPos.get('chest')?.y ?? 44.86;
  const neckBoneY = boneMeshLocalPos.get('neck')?.y ?? 60.5;
  const lShoulderY = boneMeshLocalPos.get('l_shoulder')?.y ?? 56.31;
  const rShoulderY = boneMeshLocalPos.get('r_shoulder')?.y ?? 56.01;
  const shoulderBoneY = (lShoulderY + rShoulderY) * 0.5;

  const torsoSpan = Math.max(1, neckBoneY - hipBoneY);
  const torsoCompress = torsoHeightScale - 1; // negative when shorter
  const torsoDeltaY = torsoSpan * torsoCompress;
  const shoulderDeltaY = Math.max(hipBoneY, Math.min(neckBoneY, shoulderBoneY)) - hipBoneY;
  const armDeltaY = shoulderDeltaY * torsoCompress;

  const chestHalfWidthRef = 15.0;
  const armShiftX = chestHalfWidthRef * (torsoWidthScale - 1);
  const torsoWidthRatio = torsoWidthScale - 1;
  const torsoDepthRatio = torsoDepthScale - 1;

  // Measure head cranium/face center in primary mesh local space
  const headCenter = new THREE.Vector3(0, 77.5, 6.8);
  let headMinY = 68.0;
  if (primaryMesh && hasHeadSculpt) {
    const pm = primaryMesh as THREE.SkinnedMesh;
    const pos = pm.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    const sIdx = pm.geometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
    const sWgt = pm.geometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    if (pos && sIdx && sWgt) {
      const headSet = new Set<number>();
      pm.skeleton.bones.forEach((b, i) => {
        if (isHeadCoreBone(b.name.toLowerCase())) headSet.add(i);
      });
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      let found = false;
      for (let i = 0; i < pos.count; i++) {
        let hw = 0;
        for (let k = 0; k < 4; k++) {
          if (headSet.has(sIdx.getComponent(i, k))) hw += sWgt.getComponent(i, k);
        }
        if (hw < 0.7) continue;
        found = true;
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      if (found) {
        // Anchor Y slightly above raw neck edge so the jaw and cranium round together cleanly
        headMinY = minY;
        const effectiveMinY = minY + (maxY - minY) * 0.14;
        headCenter.set((minX + maxX) * 0.5, (effectiveMinY + maxY) * 0.5, (minZ + maxZ) * 0.5);
      }
    }
  }

  // Compute subtle head-rounding delta for a point in mesh local space
  const headBlendMinY = headMinY + 0.5;
  const headBlendMaxY = headMinY + 6.5;
  const computeHeadRoundDelta = (x: number, y: number, z: number, out: THREE.Vector3) => {
    const mask = smoothstep(headBlendMinY, headBlendMaxY, y);
    out.set(
      (x - headCenter.x) * (headWidthScale - 1) * mask,
      (y - headCenter.y) * (headHeightScale - 1) * mask,
      (z - headCenter.z) * (headDepthScale - 1) * mask,
    );
  };

  // Compute torso width/depth bell curve so shoulders/ribcage widen smoothly and blend cleanly into hips
  const torsoWidthEnv = (y: number) => {
    const low = smoothstep(hipBoneY + 2.0, spineBoneY + 4.0, y);
    const high = 1 - smoothstep(chestBoneY + 12.0, neckBoneY + 3.0, y);
    return low * high;
  };

  // Compute bone delta for any bone name (used for both bone shifting and boneInverse compensation)
  const pony1Local = boneMeshLocalPos.get('ponytail1');
  const ponyAttachDelta = new THREE.Vector3();
  if (pony1Local && hasHeadSculpt) {
    computeHeadRoundDelta(pony1Local.x, pony1Local.y, pony1Local.z, ponyAttachDelta);
  }

  const tmpVec = new THREE.Vector3();
  const computeBoneDelta = (b: THREE.Bone, out: THREE.Vector3) => {
    out.set(0, 0, 0);
    const bn = b.name.toLowerCase();
    const ml = boneMeshLocalPos.get(bn);
    if (!ml) return;

    if (hasTorsoSculpt) {
      if (isLeftArmBone(bn)) {
        out.x += armShiftX;
        out.y += armDeltaY;
      } else if (isRightArmBone(bn)) {
        out.x -= armShiftX;
        out.y += armDeltaY;
      } else if (isHeadCoreBone(bn) || isPonytailBone(bn)) {
        out.y += torsoDeltaY;
      } else if (bn === 'spine' || bn === 'chest' || bn === 'neck' || /breast/.test(bn)) {
        const t = Math.max(0, Math.min(torsoSpan, ml.y - hipBoneY));
        out.y += t * torsoCompress;
        if (/breast/.test(bn)) {
          const env = torsoWidthEnv(ml.y);
          out.x += ml.x * torsoWidthRatio * env;
          out.z += (ml.z + 2.5) * torsoDepthRatio * env;
        }
      }
    }

    if (hasHeadSculpt) {
      if (isPonytailBone(bn)) {
        out.add(ponyAttachDelta);
      } else if (isHeadCoreBone(bn) && bn !== 'head' && bn !== 'tip') {
        computeHeadRoundDelta(ml.x, ml.y, ml.z, tmpVec);
        out.add(tmpVec);
      }
    }
  };

  if (primaryMesh && (hasTorsoSculpt || hasHeadSculpt)) {
    (primaryMesh as THREE.SkinnedMesh).skeleton.bones.forEach((b) => {
      const d = new THREE.Vector3();
      computeBoneDelta(b, d);
      boneWorldDelta.set(b, d);
    });
  }

  // 1. Deform SkinnedMesh vertices in bind-pose space
  const headDeltaTmp = new THREE.Vector3();
  modelScene.traverse((child) => {
    if (!(child instanceof THREE.SkinnedMesh)) return;
    const geom = child.geometry;
    const pos = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
    const skinIndex = geom.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
    const skinWeight = geom.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    if (!pos || !skinIndex || !skinWeight || !child.skeleton) return;

    const boneNames = child.skeleton.bones.map((b) => b.name.toLowerCase());
    const pelvisSet = new Set<number>();
    const torsoSet = new Set<number>();
    const leftArmSet = new Set<number>();
    const rightArmSet = new Set<number>();
    const headSet = new Set<number>();
    const ponySet = new Set<number>();

    boneNames.forEach((bn, idx) => {
      if (isPelvisBone(bn)) pelvisSet.add(idx);
      if (isTorsoCoreBone(bn)) torsoSet.add(idx);
      if (isLeftArmBone(bn)) leftArmSet.add(idx);
      if (isRightArmBone(bn)) rightArmSet.add(idx);
      if (isHeadCoreBone(bn)) headSet.add(idx);
      if (isPonytailBone(bn)) ponySet.add(idx);
    });

    let modified = false;
    for (let i = 0; i < pos.count; i++) {
      let pelvisMask = 0;
      let torsoMask = 0;
      let lArmMask = 0;
      let rArmMask = 0;
      let headMask = 0;
      let ponyMask = 0;

      for (let k = 0; k < 4; k++) {
        const bi = skinIndex.getComponent(i, k);
        const w = skinWeight.getComponent(i, k);
        if (w <= 0) continue;
        if (pelvisSet.has(bi)) pelvisMask += w;
        if (torsoSet.has(bi)) torsoMask += w;
        if (leftArmSet.has(bi)) lArmMask += w;
        if (rightArmSet.has(bi)) rArmMask += w;
        if (headSet.has(bi)) headMask += w;
        if (ponySet.has(bi)) ponyMask += w;
      }

      pelvisMask = Math.min(1, pelvisMask);
      torsoMask = Math.min(1, torsoMask);
      lArmMask = Math.min(1, lArmMask);
      rArmMask = Math.min(1, rArmMask);
      headMask = Math.min(1, headMask);
      ponyMask = Math.min(1, ponyMask);

      const x0 = pos.getX(i);
      const y0 = pos.getY(i);
      const z0 = pos.getZ(i);
      const absX = Math.abs(x0);

      let dx = 0;
      let dy = 0;
      let dz = 0;

      // A. Balanced hips, subtle waist transition, and rounded glutes
      if (hasHipSculpt && pelvisMask > 0.02) {
        let hdx = 0;
        let hdy = 0;
        let hdz = 0;

        if (hipWidth !== 0) {
          const sigmaY = y0 > hipY ? 6.4 : 9.0;
          const dyHip = (y0 - hipY) / sigmaY;
          const vHip = Math.exp(-0.5 * dyHip * dyHip);
          const sideMask = smoothstep(1.8, 13.5, absX);
          const outerFade = 1 - 0.18 * smoothstep(20.0, 29.0, absX);
          hdx += Math.sign(x0) * hipWidth * vHip * sideMask * outerFade;
        }

        if (waistPinch !== 0) {
          const dyWaist = (y0 - waistY) / 5.4;
          const vWaist = Math.exp(-0.5 * dyWaist * dyWaist);
          const xNorm = Math.min(1, absX / 12.0);
          hdx -= Math.sign(x0) * waistPinch * vWaist * xNorm;
        }

        if (gluteDepth !== 0 || gluteLift !== 0) {
          const dyGlute = (y0 - gluteY) / 7.2;
          const vGlute = Math.exp(-0.5 * dyGlute * dyGlute);
          const backMask = smoothstep(-0.4, -9.5, z0);
          if (backMask > 0.001 && vGlute > 0.001) {
            const dCheek = (absX - 7.5) / 5.6;
            const cheekProfile = 0.56 + 0.44 * Math.exp(-0.5 * dCheek * dCheek);
            const xFade = 1 - smoothstep(17.5, 26.5, absX);
            const gWeight = vGlute * backMask * cheekProfile * xFade;
            hdz -= gluteDepth * gWeight;
            hdy += gluteLift * gWeight;
            hdx += Math.sign(x0) * (gluteDepth * 0.18) * gWeight * smoothstep(2.0, 10.0, absX);
          }
        }

        dx += hdx * pelvisMask;
        dy += hdy * pelvisMask;
        dz += hdz * pelvisMask;
      }

      // B. Shorter & slightly wider torso with rigid shifts on arms, head, and ponytail
      if (hasTorsoSculpt) {
        if (lArmMask > 0.001) {
          dx += armShiftX * lArmMask;
          dy += armDeltaY * lArmMask;
        }
        if (rArmMask > 0.001) {
          dx -= armShiftX * rArmMask;
          dy += armDeltaY * rArmMask;
        }
        const upperRigidMask = Math.min(1, headMask + ponyMask);
        if (upperRigidMask > 0.001) {
          dy += torsoDeltaY * upperRigidMask;
        }
        // Core torso compresses cleanly between hip and neck without squashing arms/ponytail
        const nonUpperWeight = Math.max(0, 1 - upperRigidMask - lArmMask - rArmMask);
        if (nonUpperWeight > 0.001) {
          const t = Math.max(0, Math.min(torsoSpan, y0 - hipBoneY));
          if (t > 0) {
            // Smoothly guarantee neck/head boundary shares the exact same torsoDeltaY
            const compressMask = torsoMask > 0.001 || y0 > hipBoneY ? nonUpperWeight : 0;
            dy += t * torsoCompress * compressMask;
          }
          if (torsoMask > 0.001 && (torsoWidthRatio !== 0 || torsoDepthRatio !== 0)) {
            const env = torsoWidthEnv(y0);
            const wMask = torsoMask * nonUpperWeight * env;
            dx += x0 * torsoWidthRatio * wMask;
            dz += (z0 + 2.5) * torsoDepthRatio * wMask;
          }
        }
      }

      // C. Rounder head + seamless ponytail root attachment
      if (hasHeadSculpt) {
        if (headMask > 0.001) {
          computeHeadRoundDelta(x0, y0, z0, headDeltaTmp);
          dx += headDeltaTmp.x * headMask;
          dy += headDeltaTmp.y * headMask;
          dz += headDeltaTmp.z * headMask;
        }
        if (ponyMask > 0.001) {
          dx += ponyAttachDelta.x * ponyMask;
          dy += ponyAttachDelta.y * ponyMask;
          dz += ponyAttachDelta.z * ponyMask;
        }
      }

      if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4 || Math.abs(dz) > 1e-4) {
        pos.setXYZ(i, x0 + dx, y0 + dy, z0 + dz);
        modified = true;
      }
    }

    if (modified) {
      pos.needsUpdate = true;
      geom.computeVertexNormals();
      geom.computeBoundingBox();
      geom.computeBoundingSphere();
    }
  });

  // 2. Fit rigid head-mounted goggles in the exact same mesh-local coordinate space
  if (hasHeadSculpt && primaryMesh) {
    const pm = primaryMesh as THREE.SkinnedMesh;
    const headToMesh = new THREE.Matrix4();
    const meshToHead = new THREE.Matrix4();
    const gPos = new THREE.Vector3();
    const gDelta = new THREE.Vector3();

    ['goggles', 'gogglesfront'].forEach((gName) => {
      const gObj = modelScene.getObjectByName(gName);
      if (!(gObj instanceof THREE.Mesh)) return;
      gObj.updateWorldMatrix(true, false);
      headToMesh.copy(primaryInvBind).multiply(gObj.matrixWorld);
      meshToHead.copy(headToMesh).invert();

      const pos = gObj.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        gPos.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(headToMesh);
        computeHeadRoundDelta(gPos.x, gPos.y, gPos.z, gDelta);
        gPos.add(gDelta).applyMatrix4(meshToHead);
        pos.setXYZ(i, gPos.x, gPos.y, gPos.z);
      }
      pos.needsUpdate = true;
      gObj.geometry.computeVertexNormals();
      gObj.geometry.computeBoundingBox();
      gObj.geometry.computeBoundingSphere();
    });
  }

  // 3. Shift bone rest positions top-down and compensate boneInverses by T(-delta)
  // so original FBX bind-pose offsets are preserved down to floating-point precision.
  if (hasTorsoSculpt || hasHeadSculpt) {
    const parentInv = new THREE.Matrix4();
    const targetWorld = new THREE.Vector3();
    const shiftBone = (obj: THREE.Object3D) => {
      if (obj instanceof THREE.Bone) {
        const oldW = oldBoneWorldPos.get(obj);
        const delta = boneWorldDelta.get(obj);
        if (oldW && delta && obj.parent && delta.lengthSq() > 1e-8) {
          targetWorld.copy(oldW).add(delta);
          parentInv.copy(obj.parent.matrixWorld).invert();
          obj.position.copy(targetWorld).applyMatrix4(parentInv);
        }
        obj.updateMatrix();
        if (obj.parent) {
          obj.matrixWorld.multiplyMatrices(obj.parent.matrixWorld, obj.matrix);
        } else {
          obj.matrixWorld.copy(obj.matrix);
        }
      } else {
        obj.updateMatrix();
        if (obj.parent) {
          obj.matrixWorld.multiplyMatrices(obj.parent.matrixWorld, obj.matrix);
        } else {
          obj.matrixWorld.copy(obj.matrix);
        }
      }
      for (const ch of obj.children) shiftBone(ch);
    };
    shiftBone(modelScene);

    const invDeltaMat = new THREE.Matrix4();
    modelScene.traverse((child) => {
      if (!(child instanceof THREE.SkinnedMesh) || !child.skeleton) return;
      child.skeleton.bones.forEach((b, i) => {
        const d = boneWorldDelta.get(b);
        if (!d || d.lengthSq() <= 1e-8) return;
        invDeltaMat.makeTranslation(-d.x, -d.y, -d.z);
        child.skeleton.boneInverses[i].multiply(invDeltaMat);
      });
    });
  }

  // 4. Shift thigh-mounted accessories outward slightly so they stay flush outside the thigh armor
  if (hipWidth > 0.5) {
    const propOffset = hipWidth * 0.62;
    const wp = new THREE.Vector3();
    const parentInv = new THREE.Matrix4();

    ['knife', 'pistolS'].forEach((propName) => {
      const prop = modelScene.getObjectByName(propName);
      if (!prop || !prop.parent) return;
      prop.getWorldPosition(wp);
      const side = wp.x >= 0 ? 1 : -1;
      wp.x += side * propOffset;
      prop.parent.updateWorldMatrix(true, false);
      parentInv.copy(prop.parent.matrixWorld).invert();
      prop.position.copy(wp).applyMatrix4(parentInv);
      prop.updateMatrixWorld(true);
    });
  }
}

function prepareLoadedObject(
  modelScene: THREE.Group,
  rawAnimations: THREE.AnimationClip[],
  name: string,
  fileUrl: string,
  maxAnisotropy: number,
  extras?: { title?: string; author?: string },
  targetHeight = 1.82,
  upgradeLegacyMats = false,
  pbrHints?: Record<string, MaterialPBRHint>,
  bodySculpt?: BodySculptSpec,
  sofiaProxyMod = false,
): LoadedGLBResult {
  let sofiaProxyHandle: SofiaProxyHandle | undefined;
  if (sofiaProxyMod) {
    sofiaProxyHandle = buildSofiaFromOlgaProxy(modelScene, maxAnisotropy);
  } else if (bodySculpt) {
    applyBodySculpt(modelScene, bodySculpt);
  }
  const meshes: THREE.Mesh[] = [];
  const boneSet = new Set<THREE.Bone>();
  const textureSet = new Set<THREE.Texture>();
  let vertexCount = 0;

  modelScene.updateMatrixWorld(true);

  modelScene.traverse((child) => {
    if ((child as THREE.Bone).isBone) {
      boneSet.add(child as THREE.Bone);
    }

    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Prevent animated skinned limbs from ever culling out when rotating camera
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        mesh.frustumCulled = false;
        const sk = (mesh as THREE.SkinnedMesh).skeleton;
        if (sk) {
          sk.bones.forEach((b) => boneSet.add(b));
        }
      }
      meshes.push(mesh);

      const pos = mesh.geometry?.getAttribute('position');
      if (pos) vertexCount += pos.count;

      if (!sofiaProxyMod && upgradeLegacyMats) {
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map((m) => upgradeLegacyMaterialToPBR(m, maxAnisotropy))
          : upgradeLegacyMaterialToPBR(mesh.material, maxAnisotropy);
      }

      if (!sofiaProxyMod && pbrHints) {
        applyPBRHints(mesh, pbrHints, maxAnisotropy, textureSet);
      }

      const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      matList.forEach((rawMat) => {
        const m = rawMat as THREE.MeshStandardMaterial & { isMToonMaterial?: boolean };
        if (!m) return;
        // Preserve native MToon culling/alpha/color and modular Sofia proxy materials
        if (!m.isMToonMaterial && !sofiaProxyMod) {
          const isCutoutOrTransparent = Boolean(m.transparent || m.alphaMap || m.alphaTest > 0);
          m.side = isCutoutOrTransparent ? THREE.DoubleSide : THREE.FrontSide;
        }
        if (m.alphaMap) {
          m.alphaMap.anisotropy = maxAnisotropy;
          textureSet.add(m.alphaMap);
        }
        if (m.map) {
          m.map.anisotropy = maxAnisotropy;
          m.map.colorSpace = THREE.SRGBColorSpace;
          textureSet.add(m.map);
        }
        if (m.normalMap) {
          m.normalMap.anisotropy = maxAnisotropy;
          textureSet.add(m.normalMap);
        }
        if (m.roughnessMap) {
          m.roughnessMap.anisotropy = maxAnisotropy;
          textureSet.add(m.roughnessMap);
        }
        if (m.metalnessMap) {
          m.metalnessMap.anisotropy = maxAnisotropy;
          textureSet.add(m.metalnessMap);
        }
        if (m.emissiveMap) {
          m.emissiveMap.anisotropy = maxAnisotropy;
          textureSet.add(m.emissiveMap);
        }
        if (!m.isMToonMaterial) {
          m.needsUpdate = true;
        }
      });
    }
  });

  // Compute accurate bounds after initial world matrix update
  const wrapper = new THREE.Group();
  wrapper.name = 'LoadedCharacterRoot';
  wrapper.add(modelScene);

  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(modelScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  if (size.y > 0.0001 && Number.isFinite(size.y)) {
    const scale = targetHeight / size.y;
    modelScene.scale.multiplyScalar(scale);
    wrapper.updateMatrixWorld(true);
    box.setFromObject(modelScene);
    box.getCenter(center);
  }

  modelScene.position.x -= center.x;
  modelScene.position.z -= center.z;
  modelScene.position.y -= box.min.y;
  wrapper.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(wrapper);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);

  const animations = (rawAnimations ?? []).map((clip, i) => {
    const cloned = clip.clone();
    if (!cloned.name) cloned.name = `Animación ${i + 1}`;
    return cloned;
  });

  const displayTitle =
    extras?.title || name.replace(/\.(glb|gltf|fbx|vrm)$/i, '').replace(/[_-]+/g, ' ');

  return {
    rootWrapper: wrapper,
    modelScene,
    animations,
    meshes,
    bones: Array.from(boneSet),
    baseHeight: finalSize.y > 0.01 ? finalSize.y : targetHeight,
    meta: {
      name: displayTitle,
      fileUrl,
      meshCount: meshes.length,
      boneCount: boneSet.size,
      vertexCount,
      textureCount: textureSet.size,
      animations: animations.map((c) => c.name),
      author: extras?.author,
    },
    sofiaProxyHandle,
  };
}

/**
 * Loads a GLB/GLTF model from a local URL (with local Draco WASM decoder support).
 */
export async function loadGLBFromUrl(
  url: string,
  maxAnisotropy: number,
  displayName: string,
  onProgress?: (percent: number) => void,
  targetHeight = 1.82,
): Promise<LoadedGLBResult> {
  const { loader, dispose } = createConfiguredGLTFLoader();
  try {
    const gltf = await new Promise<{
      scene: THREE.Group;
      animations: THREE.AnimationClip[];
      asset?: { extras?: { title?: string; author?: string } };
    }>((resolve, reject) => {
      loader.load(
        url,
        (parsed) => resolve(parsed),
        (ev) => {
          if (ev.total > 0 && onProgress) {
            onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
          }
        },
        (err) => reject(err),
      );
    });
    onProgress?.(100);
    return prepareLoadedObject(
      gltf.scene,
      gltf.animations ?? [],
      displayName,
      url,
      maxAnisotropy,
      gltf.asset?.extras,
      targetHeight,
    );
  } finally {
    dispose();
  }
}

/**
 * Parses an uploaded local .glb / .gltf File (with local Draco WASM decoder support).
 */
export async function loadGLBFromFile(file: File, maxAnisotropy: number): Promise<LoadedGLBResult> {
  const buffer = await file.arrayBuffer();
  if (isGitLfsPointer(buffer)) {
    throw new Error(`"${file.name}" es un puntero de Git LFS y no contiene el modelo 3D real.`);
  }
  const { loader, dispose } = createConfiguredGLTFLoader();
  try {
    const gltf = await new Promise<{
      scene: THREE.Group;
      animations: THREE.AnimationClip[];
      asset?: { extras?: { title?: string; author?: string } };
    }>((resolve, reject) => {
      loader.parse(
        buffer,
        '',
        (parsed) => resolve(parsed),
        (err) => reject(err),
      );
    });
    return prepareLoadedObject(
      gltf.scene,
      gltf.animations ?? [],
      file.name,
      'local-upload',
      maxAnisotropy,
      gltf.asset?.extras,
    );
  } finally {
    dispose();
  }
}

function extractVrmMetaExtras(vrm: VRM): { title?: string; author?: string } {
  const meta = vrm.meta as { name?: string; title?: string; authors?: string[]; author?: string } | undefined;
  const title = meta?.name || meta?.title || undefined;
  const author = (Array.isArray(meta?.authors) && meta.authors.length > 0 ? meta.authors.join(', ') : meta?.author) || undefined;
  return { title, author };
}

/**
 * Loads a .vrm 0.x / 1.0 character from a local URL via @pixiv/three-vrm (native spring bones + expressions).
 */
export async function loadVRMFromUrl(
  url: string,
  maxAnisotropy: number,
  displayName: string,
  onProgress?: (percent: number) => void,
  targetHeight = 1.5,
): Promise<LoadedVRMResult> {
  const { loader, dispose } = createConfiguredGLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  try {
    const gltf = await new Promise<{
      scene: THREE.Group;
      animations: THREE.AnimationClip[];
      userData: { vrm?: VRM };
    }>((resolve, reject) => {
      loader.load(
        url,
        (parsed) => resolve(parsed),
        (ev) => {
          if (ev.total > 0 && onProgress) {
            onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
          }
        },
        (err) => reject(err),
      );
    });
    const vrm = gltf.userData.vrm;
    if (!vrm) {
      throw new Error(`"${displayName}" no contiene metadatos VRM válidos.`);
    }
    VRMUtils.rotateVRM0(vrm);
    onProgress?.(100);
    const base = prepareLoadedObject(
      vrm.scene,
      gltf.animations ?? [],
      displayName,
      url,
      maxAnisotropy,
      extractVrmMetaExtras(vrm),
      targetHeight,
    );
    return { ...base, vrm };
  } finally {
    dispose();
  }
}

/**
 * Parses an uploaded local .vrm File via @pixiv/three-vrm (preserving native VRMSpringBone & expressions).
 */
export async function loadVRMFromFile(
  file: File,
  maxAnisotropy: number,
  targetHeight = 1.5,
): Promise<LoadedVRMResult> {
  const buffer = await file.arrayBuffer();
  if (isGitLfsPointer(buffer)) {
    throw new Error(`"${file.name}" es un puntero de Git LFS y no contiene el modelo VRM real.`);
  }
  const { loader, dispose } = createConfiguredGLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  try {
    const gltf = await new Promise<{
      scene: THREE.Group;
      animations: THREE.AnimationClip[];
      userData: { vrm?: VRM };
    }>((resolve, reject) => {
      loader.parse(
        buffer,
        '',
        (parsed) => resolve(parsed),
        (err) => reject(err),
      );
    });
    const vrm = gltf.userData.vrm;
    if (!vrm) {
      throw new Error(`"${file.name}" no contiene metadatos VRM válidos.`);
    }
    VRMUtils.rotateVRM0(vrm);
    const base = prepareLoadedObject(
      vrm.scene,
      gltf.animations ?? [],
      file.name,
      'local-upload-vrm',
      maxAnisotropy,
      extractVrmMetaExtras(vrm),
      targetHeight,
    );
    return { ...base, vrm };
  } finally {
    dispose();
  }
}

/**
 * Loads an FBX model from a local URL, optionally resolving external textures from resourcePath.
 */
export async function loadFBXFromUrl(
  url: string,
  maxAnisotropy: number,
  displayName: string,
  resourcePath?: string,
  onProgress?: (percent: number) => void,
  targetHeight = 1.82,
  pbrHints?: Record<string, MaterialPBRHint>,
  bodySculpt?: BodySculptSpec,
  sofiaProxyMod = false,
): Promise<LoadedGLBResult> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`No se pudo descargar "${displayName}" (${res.status}).`);
  }
  const buffer = await res.arrayBuffer();
  if (isGitLfsPointer(buffer)) {
    throw new Error(`"${displayName}" es un puntero de Git LFS y no contiene el modelo 3D real.`);
  }
  onProgress?.(70);

  const manager = new THREE.LoadingManager();
  if (resourcePath) {
    manager.setURLModifier((requestedUrl) => {
      if (/^(data:|blob:|https?:)/i.test(requestedUrl)) return requestedUrl;
      if (/\.(fbx|glb|gltf)$/i.test(requestedUrl)) return requestedUrl;
      const baseName = requestedUrl.split(/[/\\]/).pop() ?? requestedUrl;
      return `${resourcePath.replace(/\/$/, '')}/${baseName}`;
    });
  }

  const loader = new FBXLoader(manager);
  if (resourcePath) {
    loader.setResourcePath(resourcePath.replace(/\/$/, '') + '/');
  }

  const group = loader.parse(buffer, resourcePath ? `${resourcePath.replace(/\/$/, '')}/` : '');
  onProgress?.(100);
  return prepareLoadedObject(
    group,
    group.animations ?? [],
    displayName,
    url,
    maxAnisotropy,
    undefined,
    targetHeight,
    !sofiaProxyMod,
    sofiaProxyMod ? undefined : pbrHints,
    sofiaProxyMod ? undefined : bodySculpt,
    sofiaProxyMod,
  );
}

/**
 * Parses an uploaded local .fbx File, matching any accompanying dropped image files by basename.
 */
export async function loadFBXFromFile(
  file: File,
  maxAnisotropy: number,
  textureFiles: File[] = [],
  pbrHints?: Record<string, MaterialPBRHint>,
): Promise<LoadedGLBResult> {
  const buffer = await file.arrayBuffer();
  if (isGitLfsPointer(buffer)) {
    throw new Error(`"${file.name}" es un puntero de Git LFS y no contiene el modelo 3D real.`);
  }

  const textureUrlMap = new Map<string, string>();
  const createdUrls: string[] = [];
  for (const texFile of textureFiles) {
    const objUrl = URL.createObjectURL(texFile);
    createdUrls.push(objUrl);
    textureUrlMap.set(texFile.name.toLowerCase(), objUrl);
  }

  const manager = new THREE.LoadingManager();
  if (textureUrlMap.size > 0) {
    manager.setURLModifier((requestedUrl) => {
      const baseName = (requestedUrl.split(/[/\\]/).pop() ?? requestedUrl).toLowerCase();
      return textureUrlMap.get(baseName) ?? requestedUrl;
    });
  }

  const cleanupUrls = () => {
    window.setTimeout(() => {
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    }, 8000);
  };

  try {
    const loader = new FBXLoader(manager);
    const group = loader.parse(buffer, '');
    const result = prepareLoadedObject(group, group.animations ?? [], file.name, 'local-upload', maxAnisotropy, undefined, 1.82, true, pbrHints);
    cleanupUrls();
    return result;
  } catch (err) {
    cleanupUrls();
    throw err;
  }
}

/**
 * Unpacks a .zip archive containing .fbx / .glb / .gltf character files plus textures in memory.
 */
export async function loadModelsFromZipFile(
  zipFile: File,
  maxAnisotropy: number,
): Promise<Array<{ label: string; category: string; loaded: LoadedGLBResult }>> {
  const buffer = await zipFile.arrayBuffer();
  if (isGitLfsPointer(buffer)) {
    throw new Error(`"${zipFile.name}" es un puntero de Git LFS y no contiene el archivo real.`);
  }

  const entries = unzipSync(new Uint8Array(buffer));
  const textureFiles: File[] = [];
  const modelEntries: Array<{ name: string; data: Uint8Array }> = [];

  for (const [entryPath, data] of Object.entries(entries)) {
    if (entryPath.includes('__MACOSX/') || entryPath.endsWith('/')) continue;
    const baseName = entryPath.split('/').pop() ?? entryPath;
    if (!baseName || baseName.startsWith('._')) continue;

    if (/\.(png|jpe?g|webp)$/i.test(baseName)) {
      const ext = baseName.split('.').pop()?.toLowerCase() ?? 'png';
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
      textureFiles.push(new File([new Uint8Array(data)], baseName, { type: mime }));
    } else if (/\.(fbx|glb|gltf)$/i.test(baseName)) {
      modelEntries.push({ name: baseName, data });
    }
  }

  if (modelEntries.length === 0) {
    throw new Error(`"${zipFile.name}" no contiene ningún archivo .fbx, .glb o .gltf.`);
  }

  const zipLabelBase = zipFile.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim();
  const out: Array<{ label: string; category: string; loaded: LoadedGLBResult }> = [];

  for (let i = 0; i < modelEntries.length; i++) {
    const entry = modelEntries[i];
    const modelFile = new File([new Uint8Array(entry.data)], entry.name);
    const isFbx = /\.fbx$/i.test(entry.name);
    const loaded = isFbx
      ? await loadFBXFromFile(modelFile, maxAnisotropy, textureFiles)
      : await loadGLBFromFile(modelFile, maxAnisotropy);
    const label = modelEntries.length === 1
      ? zipLabelBase || entry.name.replace(/\.(fbx|glb|gltf)$/i, '')
      : entry.name.replace(/\.(fbx|glb|gltf)$/i, '').replace(/[_-]+/g, ' ').trim();
    out.push({
      label,
      category: isFbx ? 'FBX (ZIP)' : 'GLB (ZIP)',
      loaded,
    });
  }

  return out;
}

/**
 * Loads an animation-only FBX or GLB clip from a local URL for retargeting onto any character rig.
 */
export async function loadAnimationSourceFromUrl(
  id: string,
  label: string,
  category: string,
  url: string,
  format: 'fbx' | 'glb',
  inPlace = true,
): Promise<ExternalAnimationSource> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo descargar la animación "${label}" (${res.status}).`);
  const buffer = await res.arrayBuffer();
  if (isGitLfsPointer(buffer)) {
    throw new Error(`"${label}" es un puntero de Git LFS y no contiene la animación real.`);
  }

  let group: THREE.Group;
  let clips: THREE.AnimationClip[];
  if (format === 'fbx') {
    const loader = new FBXLoader();
    group = loader.parse(buffer, '');
    clips = group.animations ?? [];
  } else {
    const { loader, dispose } = createConfiguredGLTFLoader();
    try {
      const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
        loader.parse(buffer, '', (p) => resolve(p), (e) => reject(e));
      });
      group = gltf.scene;
      clips = gltf.animations ?? [];
    } finally {
      dispose();
    }
  }

  if (clips.length === 0) {
    throw new Error(`El archivo "${label}" no contiene clips de animación.`);
  }

  return createExternalAnimationSource(id, label, category, 'builtin', group, clips[0], inPlace);
}

/**
 * Parses one uploaded FBX/GLB/GLTF animation file into one or more retargetable ExternalAnimationSource items.
 */
export async function loadAnimationSourcesFromFile(file: File): Promise<ExternalAnimationSource[]> {
  const buffer = await file.arrayBuffer();
  if (isGitLfsPointer(buffer)) {
    throw new Error(`"${file.name}" es un puntero de Git LFS y no contiene la animación real.`);
  }

  const isFbx = /\.fbx$/i.test(file.name);
  let group: THREE.Group;
  let clips: THREE.AnimationClip[];

  if (isFbx) {
    const loader = new FBXLoader();
    group = loader.parse(buffer, '');
    clips = group.animations ?? [];
  } else {
    const { loader, dispose } = createConfiguredGLTFLoader();
    try {
      const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
        loader.parse(buffer, '', (p) => resolve(p), (e) => reject(e));
      });
      group = gltf.scene;
      clips = gltf.animations ?? [];
    } finally {
      dispose();
    }
  }

  if (clips.length === 0) {
    throw new Error(`"${file.name}" no contiene animaciones.`);
  }

  const baseLabel = file.name.replace(/\.(fbx|glb|gltf)$/i, '').replace(/[_-]+/g, ' ').trim();
  const category = isFbx ? 'FBX subido' : 'GLB subido';

  return clips.map((clip, i) => {
    const suffix = clips.length > 1 ? ` ${i + 1}` : '';
    const label = `${baseLabel}${suffix}` || `Animación ${i + 1}`;
    const id = `anim-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
    return createExternalAnimationSource(id, label, category, 'upload', group, clip, true);
  });
}

/**
 * Exports the currently loaded character and animation clips as a binary .glb ready for any Three.js game.
 */
export function exportCharacterGLB(
  root: THREE.Object3D,
  animations: THREE.AnimationClip[],
  filename = 'earthen_tree_mother_studio.glb',
): Promise<void> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      root,
      (result) => {
        if (result instanceof ArrayBuffer) {
          triggerDownload(new Blob([result], { type: 'model/gltf-binary' }), filename);
          resolve();
        } else {
          const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
          triggerDownload(blob, filename.replace(/\.glb$/, '.gltf'));
          resolve();
        }
      },
      (err) => reject(err),
      { binary: true, animations, onlyVisible: true },
    );
  });
}

export function exportCharacterConfigJSON(config: {
  modelName: string;
  height: number;
  yawOffset: number;
  materialMode: MaterialModeId;
  envIntensity: number;
  boneNames: string[];
  animations: string[];
}): void {
  const payload = {
    schema: 'atelier3d-glb-v1',
    engine: 'three.js + react',
    coordinateSystem: 'right-handed Y-up',
    units: 'meters',
    ...config,
    exportedAt: new Date().toISOString(),
  };
  triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), 'personaje_config.json');
}
