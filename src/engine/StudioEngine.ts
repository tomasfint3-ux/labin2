import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { type VRM, VRMUtils } from '@pixiv/three-vrm';
import {
  AnimationId,
  CameraPresetId,
  ExternalAnimationSummary,
  IKTargetId,
  LightingPresetId,
  MaterialModeId,
  ModelSlotSummary,
} from '../types/studio';
import { BUILT_IN_ANIMATIONS } from './animationRegistry';
import { _scratchQuat, _scratchVec3, _scratchVec3B, applyDampedLookAt, solveTwoBoneIK, SpringValue } from './kinematics';
import {
  exportCharacterConfigJSON,
  exportCharacterGLB,
  loadAnimationSourceFromUrl,
  loadAnimationSourcesFromFile,
  LoadedGLBResult,
  loadFBXFromFile,
  loadFBXFromUrl,
  loadGLBFromFile,
  loadGLBFromUrl,
  loadModelsFromZipFile,
  loadVRMFromFile,
} from './loaders';
import { MixamoPoseDriver } from './mixamoPoseDriver';
import { BUILT_IN_MODELS } from './modelRegistry';
import { CharacterPhysicsWorld } from './physics';
import {
  captureRigRestSnapshot,
  createExternalAnimationSource,
  ExternalAnimationSource,
  retargetClipToRig,
  RigRestSnapshot,
} from './retargeter';
import { createSofiaProceduralBase, SofiaProceduralHandle } from '../characters/createSofiaProceduralBase';
import { SofiaProxyHandle } from '../characters/buildSofiaFromOlgaProxy';
import { remapMixamoClipToVRM } from '../characters/retargetMixamoVrm';
import { createStudioTextures, StudioTextureSet } from './textures';
import { useStudioStore } from '../store/useStudioStore';

const CAMERA_PRESETS: Record<CameraPresetId, { pos: [number, number, number]; target: [number, number, number] }> = {
  trescuartos: { pos: [2.15, 1.52, 2.85], target: [0, 0.92, 0] },
  frente: { pos: [0, 1.15, 3.35], target: [0, 0.92, 0] },
  perfil: { pos: [3.25, 1.12, 0.05], target: [0, 0.92, 0] },
  espalda: { pos: [0.05, 1.28, -3.25], target: [0, 0.92, 0] },
  retrato: { pos: [0.46, 1.62, 1.1], target: [0, 1.54, 0.02] },
};

interface ModelSlotInstance {
  id: string;
  label: string;
  category: string;
  isBuiltIn: boolean;
  loaded: LoadedGLBResult;
  vrm?: VRM;
  anchor: THREE.Group;
  pedestalRing: THREE.Mesh;
  pedestalMat: THREE.MeshBasicMaterial;
  contactShadow: THREE.Mesh;
  mixer: THREE.AnimationMixer | null;
  embeddedAction: THREE.AnimationAction | null;
  rigRest: RigRestSnapshot;
  retargetedCache: Map<string, THREE.AnimationClip>;
  poseDriver: MixamoPoseDriver | null;
  skeletonHelper: THREE.SkeletonHelper | null;
  jointMarkers: THREE.Mesh[];
  wireframeOverlays: THREE.Mesh[];
  originalMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
  originalColors: Map<THREE.Material, THREE.Color>;
  toonMaterials: Map<THREE.Mesh, THREE.MeshToonMaterial | THREE.MeshToonMaterial[]>;
  animation: AnimationId;
  activeExternalAnimId: string | null;
  embeddedClipIndex: number;
  height: number;
  yawOffset: number;
  proceduralTime: number;
  lastMaterialKey: string;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class StudioEngine {
  private readonly container: HTMLElement;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly orbit: OrbitControls;
  private readonly transformControls: TransformControls;
  private readonly textures: StudioTextureSet;
  private readonly physics: CharacterPhysicsWorld;
  private readonly maxAnisotropy: number;

  // Lighting rig
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;

  // Stage environment
  private readonly floorMesh: THREE.Mesh;
  private readonly floorMat: THREE.MeshStandardMaterial;
  private readonly turntableRim: THREE.Mesh;
  private readonly turntableRimMat: THREE.MeshStandardMaterial;
  private readonly rulerGroup: THREE.Group;

  // Shared inspection assets
  private readonly clayMaterial: THREE.MeshPhysicalMaterial;
  private readonly normalMaterial: THREE.MeshNormalMaterial;
  private readonly wireOverlayMat: THREE.MeshBasicMaterial;
  private readonly jointVizGeo: THREE.BufferGeometry;
  private readonly jointVizMat: THREE.MeshBasicMaterial;
  private readonly pedestalGeo: THREE.BufferGeometry;
  private readonly shadowPlaneGeo: THREE.BufferGeometry;
  private readonly shadowPlaneMat: THREE.MeshBasicMaterial;

  // Multi-model slots & retargetable external animations
  private slots: ModelSlotInstance[] = [];
  private activeSlotId: string | null = null;
  private uploadCounter = 0;
  private externalAnims: ExternalAnimationSource[] = [];
  private sofiaHandle: SofiaProceduralHandle | null = null;
  private sofiaProxyHandle: SofiaProxyHandle | null = null;
  private sofiaBaseWarmGlow = 0.22;
  private elapsedTime = 0;

  // Interactive IK target handles
  private readonly ikHandles: Record<Exclude<IKTargetId, 'none'>, THREE.Mesh>;
  private readonly ikPoleRightArm = new THREE.Vector3(-0.7, 1.15, -0.5);
  private readonly ikPoleLeftArm = new THREE.Vector3(0.7, 1.15, -0.5);
  private readonly ikPoleRightLeg = new THREE.Vector3(-0.18, 0.52, 1.2);
  private readonly ikPoleLeftLeg = new THREE.Vector3(0.18, 0.52, 1.2);

  // Raycasting for clicking models in Comparar mode
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };

  // State tracking
  private playerYaw = 0;
  private activeGameAnim: AnimationId = 'idle';
  private lastLighting: LightingPresetId | null = null;
  private lastCameraRequestId = -1;
  private lastViewMode: string = 'individual';
  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;
  private lastTimelinePush = 0;
  private readonly gazeSpring = new SpringValue(0, 60, 12);
  private readonly keys = new Set<string>();

  // Render lifecycle
  private frameId = 0;
  private isDisposed = false;
  private readonly clock = new THREE.Clock();
  private unsubscribeStore: () => void;

  // Event handler refs
  private readonly onResizeBound: () => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;
  private readonly onContextLostBound: (e: Event) => void;
  private readonly onContextRestoredBound: () => void;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#e7eaef');
    this.scene.fog = new THREE.Fog('#e7eaef', 12, 34);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.08, 90);
    this.camera.position.set(...CAMERA_PRESETS.trescuartos.pos);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(...CAMERA_PRESETS.trescuartos.target);
    this.orbit.enableDamping = !this.isSoftwareGl;
    this.orbit.dampingFactor = 0.06;
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    this.orbit.minDistance = 0.6;
    this.orbit.maxDistance = 18;
    this.orbit.autoRotateSpeed = 1.2;
    this.orbit.update();

    this.orbit.addEventListener('start', () => {
      this.camGoalPos = null;
      this.camGoalTarget = null;
    });

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createStudioTextures(this.maxAnisotropy);

    // Shared inspection resources
    this.clayMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xc9b8a8,
      roughness: 0.78,
      metalness: 0.02,
      bumpMap: this.textures.clayBump,
      bumpScale: 0.008,
      sheen: 0.25,
      sheenRoughness: 0.85,
      sheenColor: new THREE.Color('#f4e8dc'),
    });
    this.normalMaterial = new THREE.MeshNormalMaterial({ flatShading: false });
    this.wireOverlayMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    this.jointVizGeo = new THREE.SphereGeometry(0.015, 8, 6);
    this.jointVizMat = new THREE.MeshBasicMaterial({
      color: 0x2563eb,
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    this.pedestalGeo = new THREE.RingGeometry(0.56, 0.64, 48);
    this.shadowPlaneGeo = new THREE.PlaneGeometry(1.45, 1.45);
    this.shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    // 3-point studio lighting rig
    this.hemiLight = new THREE.HemisphereLight('#dce7f7', '#b5a898', 0.95);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#fff5e6', 2.25);
    this.keyLight.position.set(3.8, 5.8, 4.2);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 20;
    const d = 6.2;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.025;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight('#b9d4f5', 0.8);
    this.fillLight.position.set(-4.5, 2.6, 2.8);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight('#dbeafe', 1.25);
    this.rimLight.position.set(-2.4, 3.6, -4.4);
    this.scene.add(this.rimLight);

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const sbLeft = new THREE.RectAreaLight('#fff7eb', 2.4, 3.0, 4.2);
      sbLeft.position.set(4.0, 2.6, 1.8);
      sbLeft.lookAt(0, 1.0, 0);
      const sbBack = new THREE.RectAreaLight('#cfe0fb', 1.9, 3.8, 3.0);
      sbBack.position.set(-3.2, 2.8, -3.4);
      sbBack.lookAt(0, 1.0, 0);
      this.scene.add(sbLeft, sbBack);
    }

    // Studio floor turntable sized cleanly for multi-model comparison
    this.floorMat = new THREE.MeshStandardMaterial({
      map: this.textures.floorLight,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.floorMesh = new THREE.Mesh(new THREE.CircleGeometry(7.2, 72), this.floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh);

    this.turntableRimMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.42,
      metalness: 0.6,
    });
    this.turntableRim = new THREE.Mesh(new THREE.TorusGeometry(7.2, 0.036, 12, 96), this.turntableRimMat);
    this.turntableRim.rotation.x = Math.PI / 2;
    this.turntableRim.position.y = 0.004;
    this.scene.add(this.turntableRim);

    // Metric height ruler (0.0m - 2.2m)
    this.rulerGroup = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.4, metalness: 0.65 });
    const postBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.024, 24), postMat);
    postBase.position.y = 0.012;
    const postRod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 2.24, 12), postMat);
    postRod.position.y = 1.12;
    const scalePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 2.2),
      new THREE.MeshBasicMaterial({
        map: this.textures.rulerScale,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    scalePlane.position.set(0.17, 1.1, 0);
    this.rulerGroup.add(postBase, postRod, scalePlane);
    this.rulerGroup.position.set(-1.15, 0, -0.15);
    this.scene.add(this.rulerGroup);

    // Interactive IK handles
    const createIKHandle = (name: string, colorHex: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 1),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          wireframe: true,
          depthTest: false,
          transparent: true,
          opacity: 0.9,
        }),
      );
      mesh.name = name;
      mesh.visible = false;
      mesh.renderOrder = 25;
      this.scene.add(mesh);
      return mesh;
    };

    this.ikHandles = {
      rightHand: createIKHandle('IK_RightHand', 0xea580c),
      leftHand: createIKHandle('IK_LeftHand', 0x2563eb),
      rightFoot: createIKHandle('IK_RightFoot', 0xdc2626),
      leftFoot: createIKHandle('IK_LeftFoot', 0x059669),
      head: createIKHandle('IK_Head', 0x7c3aed),
    };

    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.setSize(0.72);
    this.transformControls.addEventListener('dragging-changed', (ev) => {
      this.orbit.enabled = !ev.value;
    });
    this.scene.add(this.transformControls.getHelper());

    this.physics = new CharacterPhysicsWorld();
    this.applyLighting(useStudioStore.getState().lighting);

    // Event bindings
    this.onResizeBound = () => this.handleResize();
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onPointerDownBound = (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    this.onPointerUpBound = (e) => this.handleViewportClick(e);
    this.onContextLostBound = (e) => {
      e.preventDefault();
      window.cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.frameId);
    };
    this.onContextRestoredBound = () => {
      this.clock.getDelta();
      this.scheduleNextFrame();
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDownBound);
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUpBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound, false);

    // Reactive store subscription
    this.unsubscribeStore = useStudioStore.subscribe((state, prev) => {
      if (state.activeSlotId && state.activeSlotId !== prev.activeSlotId) {
        this.activeSlotId = state.activeSlotId;
        const slot = this.getActiveSlot();
        if (slot) {
          this.updateClipDurationForSlot(slot);
          this.syncIKTargetAttachment(state.ikTarget);
        }
      }

      if (state.viewMode !== prev.viewMode) {
        this.lastViewMode = state.viewMode;
        this.frameCameraForMode(state.viewMode);
        if (state.viewMode === 'comparar') {
          this.syncIKTargetAttachment('none');
        }
      }

      if (state.ikTarget !== prev.ikTarget) {
        this.syncIKTargetAttachment(state.ikTarget);
      }

      if (state.gameMode !== prev.gameMode) {
        this.handleGameModeChange(state.gameMode);
      }

      if (state.activeExternalAnimId && (state.activeExternalAnimId !== prev.activeExternalAnimId || (state.animation === 'external' && prev.animation !== 'external')) && !state.gameMode) {
        if (state.viewMode === 'comparar' && state.syncCompareAnimations) {
          this.slots.forEach((sl) => this.playSlotExternalAnimation(sl, state.activeExternalAnimId!));
        } else {
          const active = this.getActiveSlot();
          if (active) this.playSlotExternalAnimation(active, state.activeExternalAnimId);
        }
      } else if (state.animation !== prev.animation && !state.gameMode) {
        if (state.viewMode === 'comparar' && state.syncCompareAnimations) {
          this.slots.forEach((sl) => this.applyAnimationToSlot(sl, state.animation));
        } else {
          const active = this.getActiveSlot();
          if (active) this.applyAnimationToSlot(active, state.animation);
        }
      }

      if (state.embeddedClipIndex !== prev.embeddedClipIndex && state.animation === 'original') {
        const active = this.getActiveSlot();
        if (active) {
          active.embeddedClipIndex = state.embeddedClipIndex;
          this.playSlotEmbeddedClip(active, state.embeddedClipIndex);
        }
      }

      if (state.modelHeight !== prev.modelHeight) {
        const active = this.getActiveSlot();
        if (active) active.height = state.modelHeight;
      }

      if (state.modelYawOffset !== prev.modelYawOffset) {
        const active = this.getActiveSlot();
        if (active) active.yawOffset = state.modelYawOffset;
      }

      if (this.sofiaHandle) {
        if (state.sofiaOutfit !== prev.sofiaOutfit) {
          this.sofiaHandle.setOutfit(state.sofiaOutfit === 'none' ? 'none' : 'pastel');
        }
        if (state.sofiaShowGlasses !== prev.sofiaShowGlasses || state.sofiaShowEarrings !== prev.sofiaShowEarrings) {
          this.sofiaHandle.setAccessories({
            glasses: state.sofiaShowGlasses,
            earrings: state.sofiaShowEarrings,
          });
        }
        if (state.sofiaMorphs !== prev.sofiaMorphs) {
          this.sofiaHandle.setMorph('height_compact', state.sofiaMorphs.height_compact);
          this.sofiaHandle.setMorph('hips_curve', state.sofiaMorphs.hips_curve);
          this.sofiaHandle.setMorph('torso_width', state.sofiaMorphs.torso_width);
          this.sofiaHandle.setMorph('head_round', state.sofiaMorphs.head_round);
        }
      }

      if (this.sofiaProxyHandle) {
        if (state.sofiaOutfit !== prev.sofiaOutfit) {
          this.sofiaProxyHandle.setOutfit(state.sofiaOutfit);
        }
        if (
          state.sofiaShowGlasses !== prev.sofiaShowGlasses ||
          state.sofiaShowEarrings !== prev.sofiaShowEarrings ||
          state.sofiaShowHair !== prev.sofiaShowHair
        ) {
          this.sofiaProxyHandle.setAccessories({
            glasses: state.sofiaShowGlasses,
            earrings: state.sofiaShowEarrings,
            hair: state.sofiaShowHair,
          });
        }
        if (state.sofiaMorphs !== prev.sofiaMorphs) {
          this.sofiaProxyHandle.setMorph('height_compact', state.sofiaMorphs.height_compact);
          this.sofiaProxyHandle.setMorph('hips_curve', state.sofiaMorphs.hips_curve);
          this.sofiaProxyHandle.setMorph('glutes_volume', state.sofiaMorphs.glutes_volume);
          this.sofiaProxyHandle.setMorph('torso_short', state.sofiaMorphs.torso_short);
          this.sofiaProxyHandle.setMorph('torso_width', state.sofiaMorphs.torso_width);
          this.sofiaProxyHandle.setMorph('head_round', state.sofiaMorphs.head_round);
          this.sofiaProxyHandle.setMorph('smile_soft', state.sofiaMorphs.smile_soft);
          this.sofiaProxyHandle.setMorph('brows_warm', state.sofiaMorphs.brows_warm);
          this.sofiaProxyHandle.setMorph('mouth_open', state.sofiaMorphs.mouth_open);
        }
      }
    });

    void this.loadBuiltInModels();

    this.clock.start();
    this.scheduleNextFrame();
  }

  private getActiveSlot(): ModelSlotInstance | null {
    return this.slots.find((s) => s.id === this.activeSlotId) ?? this.slots[0] ?? null;
  }

  private syncSlotsToStore(): void {
    const summaries: ModelSlotSummary[] = this.slots.map((s) => ({
      id: s.id,
      label: s.label,
      category: s.category,
      isBuiltIn: s.isBuiltIn,
      meta: s.loaded.meta,
      animation: s.animation,
      activeExternalAnimId: s.activeExternalAnimId,
      embeddedClipIndex: s.embeddedClipIndex,
      height: s.height,
      yawOffset: s.yawOffset,
    }));
    useStudioStore.getState().setSlots(summaries, this.activeSlotId);
  }

  private syncExternalAnimsToStore(): void {
    const summaries: ExternalAnimationSummary[] = this.externalAnims.map((a) => ({
      id: a.id,
      label: a.label,
      category: a.category,
      source: a.source,
      duration: a.duration,
      boneCount: a.boneCount,
    }));
    useStudioStore.getState().setExternalAnims(summaries);
  }

  private async loadBuiltInModels(): Promise<void> {
    const store = useStudioStore.getState();
    store.setLoadingModel(true, 5, 'Cargando modelos base…', null);

    // Load built-in models FIRST so Sofia (Proxy Modificada, 81/81 bones untouched) is primary active slot
    for (let i = 0; i < BUILT_IN_MODELS.length; i++) {
      const spec = BUILT_IN_MODELS[i];
      try {
        const onProgress = (pct: number) => {
          if (!this.isDisposed) {
            const totalPct = Math.round(((i + pct / 100) / BUILT_IN_MODELS.length) * 100);
            useStudioStore.getState().setLoadingModel(true, totalPct, `Cargando ${spec.label}…`, null);
          }
        };
        const isFbx = spec.format === 'fbx' || /\.fbx$/i.test(spec.url);
        const result = isFbx
          ? await loadFBXFromUrl(
              spec.url,
              this.maxAnisotropy,
              spec.label,
              spec.resourcePath,
              onProgress,
              spec.defaultHeight ?? 1.82,
              spec.pbrHints,
              spec.bodySculpt,
              spec.sofiaProxyMod,
            )
          : await loadGLBFromUrl(spec.url, this.maxAnisotropy, spec.label, onProgress, spec.defaultHeight ?? 1.82);
        if (this.isDisposed) return;

        if (result.sofiaProxyHandle) {
          this.sofiaProxyHandle = result.sofiaProxyHandle;
          this.sofiaProxyHandle.setOutfit(store.sofiaOutfit);
          this.sofiaProxyHandle.setAccessories({
            glasses: store.sofiaShowGlasses,
            earrings: store.sofiaShowEarrings,
            hair: store.sofiaShowHair,
          });
          this.sofiaProxyHandle.setMorph('height_compact', store.sofiaMorphs.height_compact);
          this.sofiaProxyHandle.setMorph('hips_curve', store.sofiaMorphs.hips_curve);
          this.sofiaProxyHandle.setMorph('glutes_volume', store.sofiaMorphs.glutes_volume);
          this.sofiaProxyHandle.setMorph('torso_short', store.sofiaMorphs.torso_short);
          this.sofiaProxyHandle.setMorph('torso_width', store.sofiaMorphs.torso_width);
          this.sofiaProxyHandle.setMorph('head_round', store.sofiaMorphs.head_round);
          this.sofiaProxyHandle.setMorph('smile_soft', store.sofiaMorphs.smile_soft);
          this.sofiaProxyHandle.setMorph('brows_warm', store.sofiaMorphs.brows_warm);
          this.sofiaProxyHandle.setMorph('mouth_open', store.sofiaMorphs.mouth_open);
        }

        const inst = this.createSlotInstance(
          spec.id,
          spec.label,
          spec.category,
          true,
          result,
          spec.defaultHeight ?? 1.82,
          spec.defaultYawOffset ?? 0,
        );
        this.slots.push(inst);
        if (!this.activeSlotId) {
          this.activeSlotId = inst.id;
        }
      } catch (err) {
        console.error(`Failed loading ${spec.url}:`, err);
        store.setLoadingModel(false, 0, '', `No se pudo cargar ${spec.label}`);
        return;
      }
    }

    // Keep the procedural Sofia base available as a comparison slot right after the modified proxy
    try {
      this.sofiaHandle = createSofiaProceduralBase(this.maxAnisotropy);
      this.sofiaHandle.setOutfit(store.sofiaOutfit === 'none' ? 'none' : 'pastel');
      this.sofiaHandle.setAccessories({
        glasses: store.sofiaShowGlasses,
        earrings: store.sofiaShowEarrings,
      });
      this.sofiaHandle.setMorph('height_compact', store.sofiaMorphs.height_compact);
      this.sofiaHandle.setMorph('hips_curve', store.sofiaMorphs.hips_curve);
      this.sofiaHandle.setMorph('torso_width', store.sofiaMorphs.torso_width);
      this.sofiaHandle.setMorph('head_round', store.sofiaMorphs.head_round);
      const sofiaInst = this.createSlotInstance(
        'sofia-stylized',
        'Sofia (Procedural)',
        'Alternativa · 1.50 m',
        true,
        this.sofiaHandle.loaded,
        1.5,
        0,
      );
      this.slots.push(sofiaInst);
    } catch (err) {
      console.error('Failed creating procedural Sofia base:', err);
    }
    this.applyLighting(store.lighting);

    if (this.isDisposed) return;

    // Load built-in external FBX animations and apply the first one directly onto all loaded models
    for (const animSpec of BUILT_IN_ANIMATIONS) {
      try {
        const animSrc = await loadAnimationSourceFromUrl(
          animSpec.id,
          animSpec.label,
          animSpec.category,
          animSpec.url,
          animSpec.format,
          animSpec.inPlace ?? true,
        );
        if (this.isDisposed) return;
        this.externalAnims.push(animSrc);
      } catch (err) {
        console.warn(`Could not load animation ${animSpec.url}:`, err);
      }
    }
    this.syncExternalAnimsToStore();

    if (this.externalAnims.length > 0) {
      const defaultAnimId = this.externalAnims[0].id;
      this.slots.forEach((sl) => this.playSlotExternalAnimation(sl, defaultAnimId));
    }

    this.syncSlotsToStore();
    const active = this.getActiveSlot();
    if (active) this.updateClipDurationForSlot(active);
    store.setLoadingModel(false, 100, '', null);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public async importExternalFiles(files: File[]): Promise<void> {
    const modelFiles = files.filter((f) => /\.(glb|gltf|fbx|vrm|zip)$/i.test(f.name));
    const textureFiles = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name));
    if (modelFiles.length === 0) return;

    const store = useStudioStore.getState();
    store.setLoadingModel(true, 20, `Importando ${modelFiles.length} ${modelFiles.length === 1 ? 'archivo' : 'archivos'}…`, null);

    let addedModels = 0;
    let addedAnims = 0;
    let lastAddedAnimId: string | null = null;
    for (let i = 0; i < modelFiles.length; i++) {
      const file = modelFiles[i];
      try {
        // Handle .zip archives containing FBX/GLB + textures
        if (/\.zip$/i.test(file.name)) {
          store.setLoadingModel(true, Math.round(((i + 0.3) / modelFiles.length) * 100), `Descomprimiendo ${file.name}…`, null);
          const extracted = await loadModelsFromZipFile(file, this.maxAnisotropy);
          if (this.isDisposed) return;
          for (const item of extracted) {
            if (item.loaded.meshes.length === 0 && item.loaded.animations.length > 0) {
              item.loaded.animations.forEach((clip, idx) => {
                const id = `anim-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
                const src = createExternalAnimationSource(id, item.label, 'ZIP subido', 'upload', item.loaded.modelScene, clip, true);
                this.externalAnims.push(src);
                lastAddedAnimId = id;
                addedAnims += 1;
              });
              continue;
            }
            this.uploadCounter += 1;
            const id = `upload-${this.uploadCounter}-${Date.now()}`;
            const inst = this.createSlotInstance(id, item.label, item.category, false, item.loaded, 1.8, 0);
            this.slots.push(inst);
            this.activeSlotId = inst.id;
            const curExtId = store.activeExternalAnimId ?? this.externalAnims[0]?.id ?? null;
            if (curExtId) this.playSlotExternalAnimation(inst, curExtId);
            addedModels += 1;
          }
          store.setLoadingModel(true, Math.round(((i + 1) / modelFiles.length) * 100), `Importando ${file.name}…`, null);
          continue;
        }

        const isVrm = /\.vrm$/i.test(file.name);
        const isFbx = /\.fbx$/i.test(file.name);
        const loadedVrm = isVrm ? await loadVRMFromFile(file, this.maxAnisotropy, 1.5) : null;
        const result = loadedVrm
          ? loadedVrm
          : isFbx
            ? await loadFBXFromFile(file, this.maxAnisotropy, textureFiles)
            : await loadGLBFromFile(file, this.maxAnisotropy);
        if (this.isDisposed) return;

        // Smart auto-detection: animation-only files (0 meshes, >=1 clip) are retargeted onto loaded models!
        if (!isVrm && result.meshes.length === 0 && result.animations.length > 0) {
          const baseLabel = file.name.replace(/\.(glb|gltf|fbx)$/i, '').replace(/[_-]+/g, ' ').trim();
          result.animations.forEach((clip, idx) => {
            const label = result.animations.length > 1 ? `${baseLabel} ${idx + 1}` : baseLabel || `Animación ${idx + 1}`;
            const id = `anim-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
            const src = createExternalAnimationSource(
              id,
              label,
              isFbx ? 'FBX subido' : 'GLB subido',
              'upload',
              result.modelScene,
              clip,
              true,
            );
            this.externalAnims.push(src);
            lastAddedAnimId = id;
            addedAnims += 1;
          });
          store.setLoadingModel(true, Math.round(((i + 1) / modelFiles.length) * 100), `Importando ${file.name}…`, null);
          continue;
        }

        this.uploadCounter += 1;
        const cleanLabel = result.meta.name || file.name.replace(/\.(glb|gltf|fbx|vrm)$/i, '').replace(/[_-]+/g, ' ').trim();
        const id = `upload-${this.uploadCounter}-${Date.now()}`;
        const category = isVrm ? 'VRM · Spring Bones' : isFbx ? 'FBX subido' : 'Subido por ti';
        const defaultHeight = isVrm ? 1.5 : 1.82;
        const inst = this.createSlotInstance(
          id,
          cleanLabel || `Modelo ${this.uploadCounter}`,
          category,
          false,
          result,
          defaultHeight,
          0,
          loadedVrm?.vrm,
        );
        this.slots.push(inst);
        this.activeSlotId = inst.id;

        // Automatically apply the currently active external animation onto the newly imported model!
        const curExtId = store.activeExternalAnimId ?? this.externalAnims[0]?.id ?? null;
        if (curExtId) {
          this.playSlotExternalAnimation(inst, curExtId);
        }

        addedModels += 1;
        store.setLoadingModel(true, Math.round(((i + 1) / modelFiles.length) * 100), `Importando ${file.name}…`, null);
      } catch (err) {
        console.error(err);
        const msg = err instanceof Error && err.message ? err.message : `No se pudo cargar "${file.name}"`;
        store.showToast(msg, 'error');
      }
    }

    if (this.isDisposed) return;
    store.setLoadingModel(false, 100, '', null);
    if (addedAnims > 0) {
      this.syncExternalAnimsToStore();
      if (lastAddedAnimId) {
        store.selectExternalAnim(lastAddedAnimId);
        this.slots.forEach((sl) => this.playSlotExternalAnimation(sl, lastAddedAnimId!));
      }
      store.showToast(
        addedAnims === 1 ? 'Animación añadida y aplicada a tus modelos' : `${addedAnims} animaciones añadidas`,
        'success',
      );
    }
    if (addedModels > 0) {
      this.syncSlotsToStore();
      if (this.slots.length >= 2 && store.viewMode === 'individual' && addedModels > 1) {
        store.setViewMode('comparar');
      }
      const active = this.getActiveSlot();
      if (active) this.updateClipDurationForSlot(active);
      store.showToast(
        addedModels === 1 ? 'Modelo añadido a un nuevo apartado' : `${addedModels} modelos añadidos en apartados separados`,
        'success',
      );
    }
  }

  public async importAnimationFiles(files: File[]): Promise<void> {
    const valid = files.filter((f) => /\.(fbx|glb|gltf)$/i.test(f.name));
    if (valid.length === 0) return;

    const store = useStudioStore.getState();
    store.setLoadingModel(true, 20, `Cargando ${valid.length} ${valid.length === 1 ? 'animación' : 'animaciones'}…`, null);

    let added = 0;
    let lastId: string | null = null;
    for (let i = 0; i < valid.length; i++) {
      const file = valid[i];
      try {
        const sources = await loadAnimationSourcesFromFile(file);
        if (this.isDisposed) return;
        for (const src of sources) {
          this.externalAnims.push(src);
          lastId = src.id;
          added += 1;
        }
        store.setLoadingModel(true, Math.round(((i + 1) / valid.length) * 100), `Procesando ${file.name}…`, null);
      } catch (err) {
        console.error(err);
        const msg = err instanceof Error && err.message ? err.message : `No se pudo leer "${file.name}"`;
        store.showToast(msg, 'error');
      }
    }

    if (this.isDisposed) return;
    store.setLoadingModel(false, 100, '', null);
    if (added > 0) {
      this.syncExternalAnimsToStore();
      if (lastId) {
        if (store.viewMode === 'comparar' && store.syncCompareAnimations) {
          this.slots.forEach((sl) => this.playSlotExternalAnimation(sl, lastId!));
        } else {
          const active = this.getActiveSlot();
          if (active) this.playSlotExternalAnimation(active, lastId);
        }
        store.selectExternalAnim(lastId);
      }
      this.syncSlotsToStore();
      store.showToast(
        added === 1 ? 'Animación lista y aplicada al personaje' : `${added} animaciones listas`,
        'success',
      );
    }
  }

  public removeSlot(slotId: string): void {
    const idx = this.slots.findIndex((s) => s.id === slotId);
    if (idx === -1 || this.slots.length <= 1) return;

    const [removed] = this.slots.splice(idx, 1);
    this.disposeSlotInstance(removed);

    if (this.activeSlotId === slotId) {
      this.activeSlotId = this.slots[Math.max(0, idx - 1)]?.id ?? null;
    }

    this.syncSlotsToStore();
    const active = this.getActiveSlot();
    if (active) this.updateClipDurationForSlot(active);
    if (useStudioStore.getState().viewMode === 'comparar') {
      this.frameCameraForMode('comparar');
    }
    useStudioStore.getState().showToast(`Apartado "${removed.label}" eliminado`, 'info');
  }

  private createSlotInstance(
    id: string,
    label: string,
    category: string,
    isBuiltIn: boolean,
    loaded: LoadedGLBResult,
    defaultHeight: number,
    defaultYawOffset: number,
    vrm?: VRM,
  ): ModelSlotInstance {
    const anchor = new THREE.Group();
    anchor.name = `SlotAnchor_${id}`;
    anchor.add(loaded.rootWrapper);

    const pedestalMat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const pedestalRing = new THREE.Mesh(this.pedestalGeo, pedestalMat);
    pedestalRing.rotation.x = -Math.PI / 2;
    pedestalRing.position.y = 0.006;
    pedestalRing.visible = false;
    anchor.add(pedestalRing);

    const contactShadow = new THREE.Mesh(this.shadowPlaneGeo, this.shadowPlaneMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.003;
    anchor.add(contactShadow);

    this.scene.add(anchor);

    const originalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    const originalColors = new Map<THREE.Material, THREE.Color>();
    const toonMaterials = new Map<THREE.Mesh, THREE.MeshToonMaterial | THREE.MeshToonMaterial[]>();
    const wireframeOverlays: THREE.Mesh[] = [];

    loaded.meshes.forEach((mesh) => {
      mesh.userData.slotId = id;
      originalMaterials.set(mesh, mesh.material);
      const matsArr = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      matsArr.forEach((rm) => {
        const std = rm as THREE.MeshStandardMaterial;
        if (std?.color && !originalColors.has(rm)) {
          originalColors.set(rm, std.color.clone());
        }
      });

      const buildToon = (raw: THREE.Material) => {
        const std = raw as THREE.MeshStandardMaterial;
        return new THREE.MeshToonMaterial({
          color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
          vertexColors: Boolean(std.vertexColors),
          map: std.map ?? null,
          alphaMap: std.alphaMap ?? null,
          transparent: Boolean(std.transparent),
          alphaTest: std.alphaTest ?? 0,
          side: std.side,
          gradientMap: this.textures.toonGradient,
        });
      };
      toonMaterials.set(
        mesh,
        Array.isArray(mesh.material) ? mesh.material.map(buildToon) : buildToon(mesh.material),
      );

      let wireMesh: THREE.Mesh;
      if (mesh instanceof THREE.SkinnedMesh) {
        const dst = new THREE.SkinnedMesh(mesh.geometry, this.wireOverlayMat);
        dst.bind(mesh.skeleton, mesh.bindMatrix);
        dst.frustumCulled = false;
        wireMesh = dst;
      } else {
        wireMesh = new THREE.Mesh(mesh.geometry, this.wireOverlayMat);
      }
      wireMesh.visible = useStudioStore.getState().showWireframe;
      wireMesh.renderOrder = 10;
      wireMesh.scale.setScalar(1.002);
      mesh.parent?.add(wireMesh);
      wireframeOverlays.push(wireMesh);
    });

    let skeletonHelper: THREE.SkeletonHelper | null = null;
    const jointMarkers: THREE.Mesh[] = [];
    if (loaded.bones.length > 0) {
      skeletonHelper = new THREE.SkeletonHelper(loaded.rootWrapper);
      (skeletonHelper.material as THREE.LineBasicMaterial).depthTest = false;
      (skeletonHelper.material as THREE.LineBasicMaterial).transparent = true;
      (skeletonHelper.material as THREE.LineBasicMaterial).opacity = 0.85;
      skeletonHelper.renderOrder = 20;
      skeletonHelper.visible = useStudioStore.getState().showSkeleton;
      this.scene.add(skeletonHelper);

      loaded.bones.forEach((b) => {
        const marker = new THREE.Mesh(this.jointVizGeo, this.jointVizMat);
        marker.renderOrder = 21;
        marker.visible = useStudioStore.getState().showSkeleton;
        b.add(marker);
        jointMarkers.push(marker);
      });
    }

    // Capture clean rest pose BEFORE any AnimationMixer or poseDriver touches bone transforms!
    const rigRest = captureRigRestSnapshot(loaded.rootWrapper, loaded.bones);
    const poseDriver = new MixamoPoseDriver(loaded.rootWrapper, loaded.bones);
    const mixer = new THREE.AnimationMixer(loaded.rootWrapper);

    const initialAnim: AnimationId = loaded.animations.length > 0 ? 'original' : 'idle';
    let embeddedAction: THREE.AnimationAction | null = null;
    if (initialAnim === 'original' && loaded.animations.length > 0) {
      const clip = loaded.animations[0];
      embeddedAction = mixer.clipAction(clip);
      embeddedAction.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play();
    }

    return {
      id,
      label,
      category,
      isBuiltIn,
      loaded,
      vrm,
      anchor,
      pedestalRing,
      pedestalMat,
      contactShadow,
      mixer,
      embeddedAction,
      rigRest,
      retargetedCache: new Map(),
      poseDriver,
      skeletonHelper,
      jointMarkers,
      wireframeOverlays,
      originalMaterials,
      originalColors,
      toonMaterials,
      animation: initialAnim,
      activeExternalAnimId: null,
      embeddedClipIndex: 0,
      height: defaultHeight,
      yawOffset: defaultYawOffset,
      proceduralTime: 0,
      lastMaterialKey: '',
    };
  }

  private disposeSlotInstance(slot: ModelSlotInstance): void {
    this.scene.remove(slot.anchor);
    if (slot.skeletonHelper) {
      this.scene.remove(slot.skeletonHelper);
      slot.skeletonHelper.dispose();
    }
    slot.jointMarkers.forEach((m) => m.parent?.remove(m));
    slot.wireframeOverlays.forEach((w) => w.parent?.remove(w));
    if (slot.mixer) slot.mixer.stopAllAction();

    if (slot.vrm) {
      VRMUtils.deepDispose(slot.vrm.scene);
    } else {
      slot.loaded.meshes.forEach((m) => m.geometry?.dispose());
      slot.originalMaterials.forEach((mat) => {
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      });
    }
    slot.toonMaterials.forEach((mat) => {
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    });
    slot.pedestalMat.dispose();
  }

  private playSlotExternalAnimation(slot: ModelSlotInstance, animId: string): void {
    const source = this.externalAnims.find((a) => a.id === animId);
    if (!source || !slot.mixer) return;

    let clip = slot.retargetedCache.get(animId);
    if (!clip) {
      let retargeted: THREE.AnimationClip | null = null;
      if (slot.vrm) {
        const vrmHips = slot.vrm.humanoid.getNormalizedBoneNode('hips');
        const vrmHipsY = vrmHips ? vrmHips.position.y || 0.85 : 0.85;
        const srcHipsY = Math.max(source.rest.hipsRestHeight, 0.01);
        const mapped = remapMixamoClipToVRM(source.clip, slot.vrm.humanoid, {
          hipsHeightScale: vrmHipsY / srcHipsY,
          inPlace: source.inPlace,
        });
        if (mapped.tracks.length > 0) retargeted = mapped;
      }
      if (!retargeted) {
        retargeted = retargetClipToRig(source, slot.rigRest);
      }
      if (!retargeted) {
        useStudioStore.getState().showToast(
          `El esqueleto de "${slot.label}" no coincide con "${source.label}"`,
          'error',
        );
        return;
      }
      clip = retargeted;
      slot.retargetedCache.set(animId, clip);
    }

    slot.animation = 'external';
    slot.activeExternalAnimId = animId;
    slot.mixer.stopAllAction();
    const action = slot.mixer.clipAction(clip);
    action.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play();
    slot.embeddedAction = action;
    if (slot.id === this.activeSlotId) {
      useStudioStore.getState().setClipDuration(clip.duration);
    }
  }

  private playSlotEmbeddedClip(slot: ModelSlotInstance, index: number): void {
    if (!slot.mixer || slot.loaded.animations.length === 0) return;
    const safeIdx = Math.max(0, Math.min(index, slot.loaded.animations.length - 1));
    const clip = slot.loaded.animations[safeIdx];
    slot.mixer.stopAllAction();
    const action = slot.mixer.clipAction(clip);
    action.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play();
    slot.embeddedAction = action;
    if (slot.id === this.activeSlotId) {
      useStudioStore.getState().setClipDuration(clip.duration);
    }
  }

  private applyAnimationToSlot(slot: ModelSlotInstance, animId: AnimationId): void {
    if (animId === 'external' && slot.activeExternalAnimId) {
      this.playSlotExternalAnimation(slot, slot.activeExternalAnimId);
      return;
    }

    const targetAnim: AnimationId =
      animId === 'original' && slot.loaded.animations.length === 0 ? 'idle' : animId;
    slot.animation = targetAnim;

    if (targetAnim === 'original' && slot.mixer && slot.loaded.animations.length > 0) {
      this.playSlotEmbeddedClip(slot, slot.embeddedClipIndex);
    } else {
      if (slot.mixer) slot.mixer.stopAllAction();
      slot.embeddedAction = null;
      slot.proceduralTime = 0;
      if (slot.id === this.activeSlotId) {
        this.updateClipDurationForSlot(slot);
      }
    }
  }

  private updateClipDurationForSlot(slot: ModelSlotInstance): void {
    const st = useStudioStore.getState();
    if ((slot.animation === 'original' || slot.animation === 'external') && slot.embeddedAction) {
      st.setClipDuration(slot.embeddedAction.getClip().duration);
    } else {
      st.setClipDuration(slot.poseDriver?.getClipDuration(slot.animation) ?? 1.0);
    }
  }

  private frameCameraForMode(mode: 'individual' | 'comparar'): void {
    if (mode === 'comparar' && this.slots.length > 1) {
      const span = (this.slots.length - 1) * 1.95;
      const dist = Math.max(3.6, span * 1.35 + 1.8);
      this.camGoalPos = new THREE.Vector3(0, 1.85, dist);
      this.camGoalTarget = new THREE.Vector3(0, 0.92, 0);
    } else {
      const preset = CAMERA_PRESETS.trescuartos;
      this.camGoalPos = new THREE.Vector3(...preset.pos);
      this.camGoalTarget = new THREE.Vector3(...preset.target);
    }
  }

  private handleViewportClick(e: PointerEvent): void {
    const st = useStudioStore.getState();
    if (st.viewMode !== 'comparar' || this.slots.length <= 1) return;
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    if (dx * dx + dy * dy > 36) return; // ignore orbit drags

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const meshes = this.slots.flatMap((s) => s.loaded.meshes);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length > 0) {
      const hitSlotId = hits[0].object.userData.slotId as string | undefined;
      if (hitSlotId && hitSlotId !== this.activeSlotId) {
        useStudioStore.getState().setActiveSlotId(hitSlotId);
      }
    }
  }

  private syncSlotMaterials(slot: ModelSlotInstance, mode: MaterialModeId, envIntensity: number, tintHex: string): void {
    const key = `${mode}:${envIntensity.toFixed(2)}:${tintHex}`;
    if (key === slot.lastMaterialKey) return;
    slot.lastMaterialKey = key;

    const tint = new THREE.Color(tintHex);
    slot.loaded.meshes.forEach((mesh) => {
      const orig = slot.originalMaterials.get(mesh);
      if (!orig) return;

      if (mode === 'arcilla') {
        mesh.material = this.clayMaterial;
      } else if (mode === 'normales') {
        mesh.material = this.normalMaterial;
      } else if (mode === 'estilizado') {
        const toon = slot.toonMaterials.get(mesh);
        if (toon) mesh.material = toon;
      } else {
        mesh.material = orig;
        const list = Array.isArray(orig) ? orig : [orig];
        list.forEach((raw) => {
          const std = raw as THREE.MeshStandardMaterial & { isMToonMaterial?: boolean };
          if (!std || std.isMToonMaterial) return;
          if ('envMapIntensity' in std) {
            std.envMapIntensity = envIntensity;
          }
          if (std.color) {
            const baseCol = slot.originalColors.get(raw);
            if (baseCol) std.color.copy(baseCol).multiply(tint);
            else std.color.copy(tint);
          }
        });
      }
    });
  }

  private applyLighting(preset: LightingPresetId): void {
    if (this.lastLighting === preset) return;
    this.lastLighting = preset;

    if (preset === 'dramatico') {
      const bg = '#13161d';
      this.scene.background = new THREE.Color(bg);
      this.scene.fog = new THREE.Fog(bg, 10, 30);
      this.floorMat.map = this.textures.floorDark;
      this.floorMat.needsUpdate = true;
      this.turntableRimMat.color.set('#334155');
      this.hemiLight.color.set('#6b85ad');
      this.hemiLight.groundColor.set('#181c24');
      this.hemiLight.intensity = 0.58;
      this.keyLight.color.set('#ffe4be');
      this.keyLight.intensity = 2.65;
      this.fillLight.color.set('#4c76a8');
      this.fillLight.intensity = 0.5;
      this.rimLight.color.set('#7dd3fc');
      this.rimLight.intensity = 2.25;
      this.renderer.toneMappingExposure = 1.05;
    } else if (preset === 'atardecer') {
      const bg = '#d9c6b4';
      this.scene.background = new THREE.Color(bg);
      this.scene.fog = new THREE.Fog(bg, 11, 32);
      this.floorMat.map = this.textures.floorLight;
      this.floorMat.needsUpdate = true;
      this.turntableRimMat.color.set('#b8a490');
      this.hemiLight.color.set('#f5d0ab');
      this.hemiLight.groundColor.set('#4e4661');
      this.hemiLight.intensity = 0.88;
      this.keyLight.color.set('#ffb46a');
      this.keyLight.intensity = 2.7;
      this.fillLight.color.set('#8096cc');
      this.fillLight.intensity = 0.9;
      this.rimLight.color.set('#ffd29d');
      this.rimLight.intensity = 1.65;
      this.renderer.toneMappingExposure = 1.02;
    } else {
      const bg = '#e7eaef';
      this.scene.background = new THREE.Color(bg);
      this.scene.fog = new THREE.Fog(bg, 12, 34);
      this.floorMat.map = this.textures.floorLight;
      this.floorMat.needsUpdate = true;
      this.turntableRimMat.color.set('#cbd5e1');
      this.hemiLight.color.set('#dce7f7');
      this.hemiLight.groundColor.set('#b5a898');
      this.hemiLight.intensity = 0.95;
      this.keyLight.color.set('#fff5e6');
      this.keyLight.intensity = 2.25;
      this.fillLight.color.set('#b9d4f5');
      this.fillLight.intensity = 0.78;
      this.rimLight.color.set('#dbeafe');
      this.rimLight.intensity = 1.2;
      this.renderer.toneMappingExposure = 1.1;
    }

    const rimHandles = [this.sofiaHandle?.rimUniforms, this.sofiaProxyHandle?.rimUniforms];
    for (const u of rimHandles) {
      if (!u) continue;
      if (preset === 'atardecer') {
        u.uRimColor.value.set('#ffbe7b');
        u.uRimStrength.value = 1.28;
        this.sofiaBaseWarmGlow = 0.85;
      } else if (preset === 'dramatico') {
        u.uRimColor.value.set('#7dd3fc');
        u.uRimStrength.value = 1.1;
        this.sofiaBaseWarmGlow = 0.14;
      } else {
        u.uRimColor.value.set('#ffe2c6');
        u.uRimStrength.value = 0.65;
        this.sofiaBaseWarmGlow = 0.22;
      }
      u.uWarmGlow.value = this.sofiaBaseWarmGlow;
    }
  }

  private handleResize(): void {
    if (this.isDisposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.keys.add(e.code);

    if (e.code === 'KeyH') {
      useStudioStore.getState().toggleDock();
    } else if (e.code === 'KeyV') {
      const st = useStudioStore.getState();
      if (this.slots.length > 1) {
        st.setViewMode(st.viewMode === 'comparar' ? 'individual' : 'comparar');
      }
    } else if (e.code === 'Space') {
      const st = useStudioStore.getState();
      if (st.gameMode) {
        e.preventDefault();
        this.physics.jump(7.2);
      } else {
        e.preventDefault();
        st.togglePlaying();
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleGameModeChange(enabled: boolean): void {
    const slot = this.getActiveSlot();
    if (!slot) return;
    if (enabled) {
      this.physics.reset();
      slot.anchor.position.set(0, 0, 0);
      this.playerYaw = 0;
      this.activeGameAnim = 'idle';
      slot.proceduralTime = 0;
      if (slot.mixer) slot.mixer.stopAllAction();
      slot.embeddedAction = null;
      this.syncIKTargetAttachment('none');
    } else {
      slot.anchor.position.set(0, 0, 0);
      slot.anchor.rotation.y = 0;
      slot.contactShadow.position.set(0, 0.003, 0);
      slot.contactShadow.scale.setScalar(1);
      this.applyAnimationToSlot(slot, slot.animation);
    }
  }

  private syncIKTargetAttachment(target: IKTargetId): void {
    (Object.keys(this.ikHandles) as Array<Exclude<IKTargetId, 'none'>>).forEach((key) => {
      this.ikHandles[key].visible = key === target;
    });

    const slot = this.getActiveSlot();
    if (target === 'none' || !slot?.poseDriver) {
      this.transformControls.detach();
      return;
    }

    const boneMap: Record<Exclude<IKTargetId, 'none'>, THREE.Bone | undefined> = {
      rightHand: slot.poseDriver.bones.RightHand,
      leftHand: slot.poseDriver.bones.LeftHand,
      rightFoot: slot.poseDriver.bones.RightFoot,
      leftFoot: slot.poseDriver.bones.LeftFoot,
      head: slot.poseDriver.bones.Head,
    };

    const bone = boneMap[target];
    if (!bone) {
      this.transformControls.detach();
      useStudioStore.getState().showToast('Hueso no encontrado en este modelo', 'error');
      return;
    }

    slot.loaded.rootWrapper.updateMatrixWorld(true);
    const handle = this.ikHandles[target];
    bone.getWorldPosition(handle.position);
    if (target === 'head') handle.position.z += 0.65;
    this.transformControls.attach(handle);
  }

  public async exportGLB(): Promise<void> {
    const slot = this.getActiveSlot();
    if (!slot) return;
    const store = useStudioStore.getState();
    try {
      const prevMode = store.materialMode;
      this.syncSlotMaterials(slot, 'original', store.envIntensity, store.tintColor);
      const safeName = slot.label.toLowerCase().replace(/[^a-z0-9]+/gi, '_') || 'personaje';
      const retargetedClips = Array.from(slot.retargetedCache.values());
      const allClips = [...slot.loaded.animations, ...retargetedClips];
      await exportCharacterGLB(slot.loaded.rootWrapper, allClips, `${safeName}.glb`);
      slot.lastMaterialKey = '';
      this.syncSlotMaterials(slot, prevMode, store.envIntensity, store.tintColor);
      store.showToast(`"${safeName}.glb" exportado`, 'success');
    } catch (err) {
      console.error(err);
      store.showToast('Error al exportar el archivo GLB', 'error');
    }
  }

  public exportConfigJSON(): void {
    const slot = this.getActiveSlot();
    if (!slot) return;
    const st = useStudioStore.getState();
    exportCharacterConfigJSON({
      modelName: slot.label,
      height: slot.height,
      yawOffset: slot.yawOffset,
      materialMode: st.materialMode,
      envIntensity: st.envIntensity,
      boneNames: slot.loaded.bones.map((b) => b.name),
      animations: slot.loaded.animations.map((a) => a.name),
    });
    st.showToast('Configuración JSON guardada', 'success');
  }

  private scheduleNextFrame(): void {
    if (this.isDisposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => this.tick(), 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.isDisposed) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsedTime += dt;
    const st = useStudioStore.getState();

    this.applyLighting(st.lighting);

    // Smooth camera preset fly-to
    if (st.cameraRequestId !== this.lastCameraRequestId) {
      this.lastCameraRequestId = st.cameraRequestId;
      const preset = CAMERA_PRESETS[st.cameraPreset];
      if (preset) {
        const zoomOut = st.viewMode === 'comparar' && this.slots.length > 1 ? Math.max(1.2, this.slots.length * 0.55) : 1;
        this.camGoalPos = new THREE.Vector3(preset.pos[0] * zoomOut, preset.pos[1] * Math.max(1, zoomOut * 0.8), preset.pos[2] * zoomOut);
        this.camGoalTarget = new THREE.Vector3(...preset.target);
      }
    }

    if (this.camGoalPos && this.camGoalTarget) {
      const k = 7.2;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.camGoalPos.x, k, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.camGoalPos.y, k, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.camGoalPos.z, k, dt);
      this.orbit.target.x = THREE.MathUtils.damp(this.orbit.target.x, this.camGoalTarget.x, k, dt);
      this.orbit.target.y = THREE.MathUtils.damp(this.orbit.target.y, this.camGoalTarget.y, k, dt);
      this.orbit.target.z = THREE.MathUtils.damp(this.orbit.target.z, this.camGoalTarget.z, k, dt);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.02) {
        this.camGoalPos = null;
        this.camGoalTarget = null;
      }
    }

    this.orbit.autoRotate = st.autoTurntable && !this.isSoftwareGl && !st.gameMode && st.ikTarget === 'none';
    this.orbit.update();

    const isCompare = st.viewMode === 'comparar' && this.slots.length > 1;
    this.rulerGroup.visible = st.showRuler;

    // Update ruler position cleanly to the left edge of the lineup
    const targetRulerX = isCompare ? -((this.slots.length - 1) * 1.95) * 0.5 - 1.1 : -1.15;
    this.rulerGroup.position.x = THREE.MathUtils.damp(this.rulerGroup.position.x, targetRulerX, 8, dt);

    // Update each slot instance
    const spacing = 1.95;
    this.slots.forEach((slot, idx) => {
      const isActive = slot.id === this.activeSlotId;
      const visible = isCompare || isActive;
      slot.anchor.visible = visible;
      if (slot.skeletonHelper) slot.skeletonHelper.visible = visible && st.showSkeleton;
      slot.jointMarkers.forEach((m) => (m.visible = visible && st.showSkeleton));
      slot.wireframeOverlays.forEach((w) => (w.visible = visible && st.showWireframe));

      if (!visible) return;

      // Smooth pedestal alignment
      const desiredX = isCompare ? (idx - (this.slots.length - 1) * 0.5) * spacing : 0;
      if (!st.gameMode) {
        slot.anchor.position.x = THREE.MathUtils.damp(slot.anchor.position.x, desiredX, 8, dt);
        slot.anchor.position.z = THREE.MathUtils.damp(slot.anchor.position.z, 0, 8, dt);
        slot.anchor.position.y = THREE.MathUtils.damp(slot.anchor.position.y, 0, 8, dt);
        slot.anchor.rotation.y = THREE.MathUtils.damp(slot.anchor.rotation.y, 0, 8, dt);
      }

      // Highlight active slot ring in comparison mode
      slot.pedestalRing.visible = isCompare;
      if (isCompare) {
        slot.pedestalMat.color.setHex(isActive ? 0x1d4ed8 : 0x94a3b8);
        slot.pedestalMat.opacity = isActive ? 0.9 : 0.35;
      }

      // Scale & yaw offset
      const sFactor = slot.height / Math.max(slot.loaded.baseHeight, 0.01);
      slot.loaded.rootWrapper.scale.setScalar(sFactor);
      slot.loaded.rootWrapper.rotation.y = THREE.MathUtils.degToRad(slot.yawOffset);

      // Materials sync
      this.syncSlotMaterials(slot, st.materialMode, st.envIntensity, st.tintColor);

      // Animation or Game Mode
      if (isActive && st.gameMode) {
        this.updateGameMode(slot, dt, st.speed);
      } else if ((slot.animation === 'original' || slot.animation === 'external') && slot.mixer && slot.embeddedAction) {
        const dur = Math.max(slot.embeddedAction.getClip().duration, 0.001);
        if (isActive && st.scrubTarget !== null) {
          slot.embeddedAction.time = st.scrubTarget * dur;
          slot.mixer.update(0);
          st.clearScrub();
        } else if (st.isPlaying) {
          slot.mixer.update(dt * st.speed);
        } else {
          slot.mixer.update(0);
        }
        if (isActive && st.isPlaying) {
          const now = performance.now();
          if (now - this.lastTimelinePush > 66) {
            this.lastTimelinePush = now;
            st.setTimelineProgress((((slot.embeddedAction.time % dur) + dur) % dur) / dur);
          }
        }
      } else if (slot.poseDriver) {
        const dur = slot.poseDriver.getClipDuration(slot.animation);
        if (isActive && st.scrubTarget !== null) {
          slot.proceduralTime = st.scrubTarget * dur;
          st.clearScrub();
        } else if (st.isPlaying) {
          slot.proceduralTime += dt * st.speed;
        }
        slot.poseDriver.applyPose(slot.animation, slot.proceduralTime);
        if (isActive && st.isPlaying) {
          const now = performance.now();
          if (now - this.lastTimelinePush > 66) {
            this.lastTimelinePush = now;
            st.setTimelineProgress((((slot.proceduralTime % dur) + dur) % dur) / dur);
          }
        }
      }

      // Live IK & head gaze on active slot
      if (isActive && !isCompare) {
        if (st.ikTarget !== 'none' && slot.poseDriver) {
          this.applyActiveIK(slot, st.ikTarget);
        }
        const gazeGoal = st.eyeGaze && st.ikTarget !== 'head' && slot.animation !== 'rest' ? 0.5 : 0;
        const gazeW = this.gazeSpring.step(gazeGoal, dt);
        if (gazeW > 0.01 && slot.poseDriver?.bones.Head) {
          slot.anchor.getWorldQuaternion(_scratchQuat);
          applyDampedLookAt(slot.poseDriver.bones.Head, this.camera.position, _scratchQuat, gazeW);
        }
      }

      // Tick native @pixiv/three-vrm spring bones, constraints, lookAt & expressions
      if (slot.vrm) {
        slot.vrm.update(dt);
      }

      // Tick modified Sofia proxy (81/81 bones untouched, additive hair sway, blink, smile & Golden Hour Glow)
      if (slot.id === 'sofia' && this.sofiaProxyHandle) {
        const camDist = this.camera.position.distanceTo(slot.anchor.position);
        const closeness = THREE.MathUtils.clamp(1 - (camDist - 1.0) / 2.2, 0, 1);
        this.sofiaProxyHandle.rimUniforms.uWarmGlow.value = THREE.MathUtils.clamp(
          this.sofiaBaseWarmGlow + closeness * 0.35,
          0,
          1.15,
        );
        this.sofiaProxyHandle.update(dt, this.elapsedTime, closeness);
      }

      // Tick procedural Sofia fallback comparison slot
      if (slot.id === 'sofia-stylized' && this.sofiaHandle) {
        const camDist = this.camera.position.distanceTo(slot.anchor.position);
        const closeness = THREE.MathUtils.clamp(1 - (camDist - 1.0) / 2.2, 0, 1);
        this.sofiaHandle.rimUniforms.uWarmGlow.value = THREE.MathUtils.clamp(
          this.sofiaBaseWarmGlow + closeness * 0.35,
          0,
          1.15,
        );
        this.sofiaHandle.update(dt, this.elapsedTime, closeness);
      }
    });

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  }

  private updateGameMode(slot: ModelSlotInstance, dt: number, speedMult: number): void {
    const forward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const strafe =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const crouching = this.keys.has('KeyC');

    this.camera.getWorldDirection(_scratchVec3);
    _scratchVec3.y = 0;
    if (_scratchVec3.lengthSq() < 1e-4) _scratchVec3.set(0, 0, -1);
    _scratchVec3.normalize();
    _scratchVec3B.crossVectors(_scratchVec3, THREE.Object3D.DEFAULT_UP).normalize();

    const moveX = _scratchVec3.x * forward + _scratchVec3B.x * strafe;
    const moveZ = _scratchVec3.z * forward + _scratchVec3B.z * strafe;
    const mag = Math.hypot(moveX, moveZ);

    const maxSpeed = crouching ? 1.5 : sprinting ? 4.4 : 2.35;
    const targetVx = mag > 0.01 ? (moveX / mag) * maxSpeed : 0;
    const targetVz = mag > 0.01 ? (moveZ / mag) * maxSpeed : 0;

    const pState = this.physics.step(dt, targetVx, targetVz);
    slot.anchor.position.set(pState.x, pState.y, pState.z);
    slot.contactShadow.scale.setScalar(THREE.MathUtils.clamp(1 - pState.y * 0.45, 0.45, 1));

    if (mag > 0.01) {
      const targetYaw = Math.atan2(targetVx, targetVz);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * (1 - Math.exp(-12 * dt));
      slot.anchor.rotation.y = this.playerYaw;
    }

    let nextAnim: AnimationId = 'idle';
    if (!pState.grounded) nextAnim = 'jump';
    else if (crouching) nextAnim = 'crouch';
    else if (mag > 0.05) nextAnim = sprinting ? 'run' : 'walk';

    if (nextAnim !== this.activeGameAnim) {
      this.activeGameAnim = nextAnim;
      slot.proceduralTime = 0;
    }
    slot.proceduralTime += dt * speedMult;
    slot.poseDriver?.applyPose(this.activeGameAnim, slot.proceduralTime);
  }

  private applyActiveIK(slot: ModelSlotInstance, target: Exclude<IKTargetId, 'none'>): void {
    const driver = slot.poseDriver;
    if (!driver) return;
    const pos = this.ikHandles[target].position;

    if (target === 'rightHand' && driver.bones.RightArm && driver.bones.RightForeArm && driver.bones.RightHand) {
      solveTwoBoneIK(driver.bones.RightArm, driver.bones.RightForeArm, driver.bones.RightHand, pos, this.ikPoleRightArm);
    } else if (target === 'leftHand' && driver.bones.LeftArm && driver.bones.LeftForeArm && driver.bones.LeftHand) {
      solveTwoBoneIK(driver.bones.LeftArm, driver.bones.LeftForeArm, driver.bones.LeftHand, pos, this.ikPoleLeftArm);
    } else if (target === 'rightFoot' && driver.bones.RightUpLeg && driver.bones.RightLeg && driver.bones.RightFoot) {
      solveTwoBoneIK(driver.bones.RightUpLeg, driver.bones.RightLeg, driver.bones.RightFoot, pos, this.ikPoleRightLeg);
    } else if (target === 'leftFoot' && driver.bones.LeftUpLeg && driver.bones.LeftLeg && driver.bones.LeftFoot) {
      solveTwoBoneIK(driver.bones.LeftUpLeg, driver.bones.LeftLeg, driver.bones.LeftFoot, pos, this.ikPoleLeftLeg);
    } else if (target === 'head' && driver.bones.Head) {
      slot.anchor.getWorldQuaternion(_scratchQuat);
      applyDampedLookAt(driver.bones.Head, pos, _scratchQuat, 0.92);
    }
  }

  public dispose(): void {
    this.isDisposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.unsubscribeStore();

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDownBound);
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUpBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.slots.forEach((s) => this.disposeSlotInstance(s));
    this.slots = [];
    this.sofiaHandle?.dispose();
    this.sofiaHandle = null;
    this.sofiaProxyHandle?.dispose();
    this.sofiaProxyHandle = null;

    this.transformControls.dispose();
    this.orbit.dispose();
    this.textures.dispose();
    this.clayMaterial.dispose();
    this.normalMaterial.dispose();
    this.wireOverlayMat.dispose();
    this.jointVizGeo.dispose();
    this.jointVizMat.dispose();
    this.pedestalGeo.dispose();
    this.shadowPlaneGeo.dispose();
    this.shadowPlaneMat.dispose();

    this.floorMesh.geometry.dispose();
    this.floorMat.dispose();
    this.turntableRim.geometry.dispose();
    this.turntableRimMat.dispose();

    Object.values(this.ikHandles).forEach((h) => {
      h.geometry.dispose();
      (h.material as THREE.Material).dispose();
    });

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
