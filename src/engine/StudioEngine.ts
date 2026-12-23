import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  AnimationId,
  CameraPresetId,
  IKTargetId,
  LightingPresetId,
  MaterialModeId,
  ModelSlotSummary,
} from '../types/studio';
import { _scratchQuat, _scratchVec3, _scratchVec3B, applyDampedLookAt, solveTwoBoneIK, SpringValue } from './kinematics';
import {
  exportCharacterConfigJSON,
  exportCharacterGLB,
  LoadedGLBResult,
  loadGLBFromFile,
  loadGLBFromUrl,
} from './loaders';
import { MixamoPoseDriver } from './mixamoPoseDriver';
import { BUILT_IN_MODELS } from './modelRegistry';
import { CharacterPhysicsWorld } from './physics';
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
  anchor: THREE.Group;
  pedestalRing: THREE.Mesh;
  pedestalMat: THREE.MeshBasicMaterial;
  contactShadow: THREE.Mesh;
  mixer: THREE.AnimationMixer | null;
  embeddedAction: THREE.AnimationAction | null;
  poseDriver: MixamoPoseDriver | null;
  skeletonHelper: THREE.SkeletonHelper | null;
  jointMarkers: THREE.Mesh[];
  wireframeOverlays: THREE.Mesh[];
  originalMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
  toonMaterials: Map<THREE.Mesh, THREE.MeshToonMaterial | THREE.MeshToonMaterial[]>;
  animation: AnimationId;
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

  // Multi-model slots
  private slots: ModelSlotInstance[] = [];
  private activeSlotId: string | null = null;
  private uploadCounter = 0;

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

      if (state.animation !== prev.animation && !state.gameMode) {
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
      embeddedClipIndex: s.embeddedClipIndex,
      height: s.height,
      yawOffset: s.yawOffset,
    }));
    useStudioStore.getState().setSlots(summaries, this.activeSlotId);
  }

  private async loadBuiltInModels(): Promise<void> {
    const store = useStudioStore.getState();
    store.setLoadingModel(true, 5, 'Cargando modelos base…', null);

    for (let i = 0; i < BUILT_IN_MODELS.length; i++) {
      const spec = BUILT_IN_MODELS[i];
      try {
        const result = await loadGLBFromUrl(spec.url, this.maxAnisotropy, spec.label, (pct) => {
          if (!this.isDisposed) {
            const totalPct = Math.round(((i + pct / 100) / BUILT_IN_MODELS.length) * 100);
            useStudioStore.getState().setLoadingModel(true, totalPct, `Cargando ${spec.label}…`, null);
          }
        });
        if (this.isDisposed) return;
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

    if (this.isDisposed) return;
    this.syncSlotsToStore();
    const active = this.getActiveSlot();
    if (active) this.updateClipDurationForSlot(active);
    store.setLoadingModel(false, 100, '', null);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public async importExternalFiles(files: File[]): Promise<void> {
    const valid = files.filter((f) => /\.(glb|gltf)$/i.test(f.name));
    if (valid.length === 0) return;

    const store = useStudioStore.getState();
    store.setLoadingModel(true, 20, `Importando ${valid.length} ${valid.length === 1 ? 'modelo' : 'modelos'}…`, null);

    let added = 0;
    for (let i = 0; i < valid.length; i++) {
      const file = valid[i];
      try {
        const result = await loadGLBFromFile(file, this.maxAnisotropy);
        if (this.isDisposed) return;
        this.uploadCounter += 1;
        const cleanLabel = file.name.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' ').trim();
        const id = `upload-${this.uploadCounter}-${Date.now()}`;
        const inst = this.createSlotInstance(id, cleanLabel || `Modelo ${this.uploadCounter}`, 'Subido por ti', false, result, 1.82, 0);
        this.slots.push(inst);
        this.activeSlotId = inst.id;
        added += 1;
        store.setLoadingModel(true, Math.round(((i + 1) / valid.length) * 100), `Importando ${file.name}…`, null);
      } catch (err) {
        console.error(err);
        store.showToast(`No se pudo cargar "${file.name}"`, 'error');
      }
    }

    if (this.isDisposed) return;
    store.setLoadingModel(false, 100, '', null);
    if (added > 0) {
      this.syncSlotsToStore();
      if (this.slots.length >= 2 && store.viewMode === 'individual' && valid.length > 1) {
        store.setViewMode('comparar');
      }
      const active = this.getActiveSlot();
      if (active) this.updateClipDurationForSlot(active);
      store.showToast(
        added === 1 ? 'Modelo añadido a un nuevo apartado' : `${added} modelos añadidos en apartados separados`,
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
    const toonMaterials = new Map<THREE.Mesh, THREE.MeshToonMaterial | THREE.MeshToonMaterial[]>();
    const wireframeOverlays: THREE.Mesh[] = [];

    loaded.meshes.forEach((mesh) => {
      mesh.userData.slotId = id;
      originalMaterials.set(mesh, mesh.material);

      const buildToon = (raw: THREE.Material) => {
        const std = raw as THREE.MeshStandardMaterial;
        return new THREE.MeshToonMaterial({
          color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
          map: std.map ?? null,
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

    const poseDriver = new MixamoPoseDriver(loaded.rootWrapper, loaded.bones);
    const mixer = loaded.animations.length > 0 ? new THREE.AnimationMixer(loaded.modelScene) : null;

    const initialAnim: AnimationId = loaded.animations.length > 0 ? 'original' : 'idle';
    let embeddedAction: THREE.AnimationAction | null = null;
    if (initialAnim === 'original' && mixer) {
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
      anchor,
      pedestalRing,
      pedestalMat,
      contactShadow,
      mixer,
      embeddedAction,
      poseDriver,
      skeletonHelper,
      jointMarkers,
      wireframeOverlays,
      originalMaterials,
      toonMaterials,
      animation: initialAnim,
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

    slot.loaded.meshes.forEach((m) => m.geometry?.dispose());
    slot.originalMaterials.forEach((mat) => {
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    });
    slot.toonMaterials.forEach((mat) => {
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    });
    slot.pedestalMat.dispose();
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
    if (slot.animation === 'original' && slot.embeddedAction) {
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
          const std = raw as THREE.MeshStandardMaterial;
          if (!std) return;
          std.envMapIntensity = envIntensity;
          if (std.color) std.color.copy(tint);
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
      await exportCharacterGLB(slot.loaded.rootWrapper, slot.loaded.animations, `${safeName}.glb`);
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
      } else if (slot.animation === 'original' && slot.mixer && slot.embeddedAction) {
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
