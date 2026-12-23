import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LoadedModelMeta, MaterialModeId } from '../types/studio';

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
}

function prepareLoadedGLTF(
  gltf: { scene: THREE.Group; animations: THREE.AnimationClip[]; asset?: { extras?: { title?: string; author?: string } } },
  name: string,
  fileUrl: string,
  maxAnisotropy: number,
  targetHeight = 1.82,
): LoadedGLBResult {
  const modelScene = gltf.scene;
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

      const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      matList.forEach((rawMat) => {
        const m = rawMat as THREE.MeshStandardMaterial;
        if (!m) return;
        m.side = THREE.FrontSide;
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
        m.needsUpdate = true;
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

  const animations = (gltf.animations ?? []).map((clip, i) => {
    const cloned = clip.clone();
    if (!cloned.name) cloned.name = `Animación ${i + 1}`;
    return cloned;
  });

  const displayTitle =
    gltf.asset?.extras?.title || name.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' ');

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
      author: gltf.asset?.extras?.author,
    },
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
    return prepareLoadedGLTF(gltf, displayName, url, maxAnisotropy);
  } finally {
    dispose();
  }
}

/**
 * Parses an uploaded local .glb / .gltf File (with local Draco WASM decoder support).
 */
export async function loadGLBFromFile(file: File, maxAnisotropy: number): Promise<LoadedGLBResult> {
  const buffer = await file.arrayBuffer();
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
    return prepareLoadedGLTF(gltf, file.name, 'local-upload', maxAnisotropy);
  } finally {
    dispose();
  }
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
