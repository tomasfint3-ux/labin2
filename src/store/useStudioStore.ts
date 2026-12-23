import { create } from 'zustand';
import {
  AnimationId,
  CameraPresetId,
  DockTabId,
  IKTargetId,
  LightingPresetId,
  MaterialModeId,
  ModelSlotSummary,
  ToastMessage,
  ViewModeId,
} from '../types/studio';

interface StudioState {
  // Multi-model slots / apartados
  slots: ModelSlotSummary[];
  activeSlotId: string | null;
  viewMode: ViewModeId;
  syncCompareAnimations: boolean;

  // Loading state
  isLoadingModel: boolean;
  loadProgress: number;
  loadingLabel: string;
  loadError: string | null;

  // Playback state (mirrors active slot)
  animation: AnimationId;
  embeddedClipIndex: number;
  isPlaying: boolean;
  speed: number;
  timelineProgress: number;
  scrubTarget: number | null;
  clipDuration: number;

  // Playable WASD game-test mode
  gameMode: boolean;

  // Active slot display transform
  modelHeight: number;
  modelYawOffset: number;

  // Global inspection shading
  materialMode: MaterialModeId;
  envIntensity: number;
  tintColor: string;
  eyeGaze: boolean;

  // Rig & inspection aids
  showSkeleton: boolean;
  showWireframe: boolean;
  showRuler: boolean;
  ikTarget: IKTargetId;

  // Studio lighting & camera
  lighting: LightingPresetId;
  cameraPreset: CameraPresetId;
  cameraRequestId: number;
  autoTurntable: boolean;

  // UI chrome
  activeTab: DockTabId;
  dockCollapsed: boolean;
  showGuide: boolean;
  showAnimationsDrawer: boolean;
  showCompareTable: boolean;

  // Toast feedback
  toast: ToastMessage | null;

  // Actions — slots & comparison
  setSlots: (slots: ModelSlotSummary[], activeSlotId?: string | null) => void;
  setActiveSlotId: (slotId: string) => void;
  setViewMode: (mode: ViewModeId) => void;
  setSyncCompareAnimations: (sync: boolean) => void;

  // Actions — loading
  setLoadingModel: (loading: boolean, progress?: number, label?: string, error?: string | null) => void;

  // Actions — playback
  setAnimation: (animation: AnimationId) => void;
  setEmbeddedClipIndex: (index: number) => void;
  setPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  setSpeed: (speed: number) => void;
  setTimelineProgress: (progress: number) => void;
  setClipDuration: (duration: number) => void;
  requestScrub: (progress: number) => void;
  clearScrub: () => void;

  // Actions — game test
  setGameMode: (enabled: boolean) => void;
  toggleGameMode: () => void;

  // Actions — active slot transform
  setModelHeight: (height: number) => void;
  setModelYawOffset: (deg: number) => void;

  // Actions — materials & aids
  setMaterialMode: (mode: MaterialModeId) => void;
  setEnvIntensity: (val: number) => void;
  setTintColor: (hex: string) => void;
  setEyeGaze: (enabled: boolean) => void;
  setShowSkeleton: (show: boolean) => void;
  setShowWireframe: (show: boolean) => void;
  setShowRuler: (show: boolean) => void;
  setIKTarget: (target: IKTargetId) => void;

  // Actions — studio & UI
  setLighting: (preset: LightingPresetId) => void;
  triggerCameraPreset: (preset: CameraPresetId) => void;
  setAutoTurntable: (enabled: boolean) => void;
  setActiveTab: (tab: DockTabId) => void;
  toggleDock: () => void;
  setShowGuide: (show: boolean) => void;
  setShowAnimationsDrawer: (show: boolean) => void;
  toggleAnimationsDrawer: () => void;
  setShowCompareTable: (show: boolean) => void;

  showToast: (text: string, tone?: ToastMessage['tone']) => void;
  clearToast: () => void;
}

let toastCounter = 0;

export const useStudioStore = create<StudioState>((set) => ({
  slots: [],
  activeSlotId: null,
  viewMode: 'individual',
  syncCompareAnimations: true,

  isLoadingModel: true,
  loadProgress: 0,
  loadingLabel: 'Preparando estudio 3D…',
  loadError: null,

  animation: 'original',
  embeddedClipIndex: 0,
  isPlaying: true,
  speed: 1.0,
  timelineProgress: 0,
  scrubTarget: null,
  clipDuration: 1,

  gameMode: false,

  modelHeight: 1.82,
  modelYawOffset: 0,

  materialMode: 'original',
  envIntensity: 1.0,
  tintColor: '#ffffff',
  eyeGaze: false,

  showSkeleton: false,
  showWireframe: false,
  showRuler: true,
  ikTarget: 'none',

  lighting: 'claro',
  cameraPreset: 'trescuartos',
  cameraRequestId: 0,
  autoTurntable: false,

  activeTab: 'animacion',
  dockCollapsed: false,
  showGuide: false,
  showAnimationsDrawer: false,
  showCompareTable: false,

  toast: null,

  setSlots: (slots, activeSlotId) =>
    set((s) => {
      const nextActiveId = activeSlotId !== undefined ? activeSlotId : s.activeSlotId;
      const active = slots.find((sl) => sl.id === nextActiveId) ?? slots[0] ?? null;
      return {
        slots,
        activeSlotId: active?.id ?? null,
        animation: active?.animation ?? s.animation,
        embeddedClipIndex: active?.embeddedClipIndex ?? 0,
        modelHeight: active?.height ?? s.modelHeight,
        modelYawOffset: active?.yawOffset ?? s.modelYawOffset,
      };
    }),

  setActiveSlotId: (slotId) =>
    set((s) => {
      const active = s.slots.find((sl) => sl.id === slotId);
      if (!active) return s;
      return {
        activeSlotId: slotId,
        animation: active.animation,
        embeddedClipIndex: active.embeddedClipIndex,
        modelHeight: active.height,
        modelYawOffset: active.yawOffset,
        ikTarget: 'none',
      };
    }),

  setViewMode: (viewMode) =>
    set((s) => ({
      viewMode,
      gameMode: viewMode === 'comparar' ? false : s.gameMode,
      ikTarget: viewMode === 'comparar' ? 'none' : s.ikTarget,
    })),

  setSyncCompareAnimations: (syncCompareAnimations) => set({ syncCompareAnimations }),

  setLoadingModel: (isLoadingModel, progress, label, error = null) =>
    set((s) => ({
      isLoadingModel,
      loadProgress: progress ?? s.loadProgress,
      loadingLabel: label ?? s.loadingLabel,
      loadError: error,
    })),

  setAnimation: (animation) =>
    set((s) => ({
      animation,
      isPlaying: true,
      gameMode: false,
      scrubTarget: null,
      slots: s.slots.map((sl) =>
        s.syncCompareAnimations && s.viewMode === 'comparar'
          ? { ...sl, animation }
          : sl.id === s.activeSlotId
            ? { ...sl, animation }
            : sl,
      ),
    })),

  setEmbeddedClipIndex: (embeddedClipIndex) =>
    set((s) => ({
      embeddedClipIndex,
      slots: s.slots.map((sl) =>
        sl.id === s.activeSlotId ? { ...sl, embeddedClipIndex } : sl,
      ),
    })),

  setPlaying: (isPlaying) => set({ isPlaying }),
  togglePlaying: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setSpeed: (speed) => set({ speed }),
  setTimelineProgress: (timelineProgress) => set({ timelineProgress }),
  setClipDuration: (clipDuration) => set({ clipDuration }),
  requestScrub: (progress) =>
    set({
      scrubTarget: Math.max(0, Math.min(1, progress)),
      timelineProgress: Math.max(0, Math.min(1, progress)),
      isPlaying: false,
    }),
  clearScrub: () => set({ scrubTarget: null }),

  setGameMode: (gameMode) =>
    set((s) => ({
      gameMode,
      viewMode: gameMode ? 'individual' : s.viewMode,
      isPlaying: true,
      ikTarget: gameMode ? 'none' : s.ikTarget,
      autoTurntable: gameMode ? false : s.autoTurntable,
    })),
  toggleGameMode: () =>
    set((s) => {
      const next = !s.gameMode;
      return {
        gameMode: next,
        viewMode: next ? 'individual' : s.viewMode,
        isPlaying: true,
        ikTarget: next ? 'none' : s.ikTarget,
        autoTurntable: next ? false : s.autoTurntable,
      };
    }),

  setModelHeight: (modelHeight) =>
    set((s) => ({
      modelHeight,
      slots: s.slots.map((sl) => (sl.id === s.activeSlotId ? { ...sl, height: modelHeight } : sl)),
    })),

  setModelYawOffset: (modelYawOffset) =>
    set((s) => ({
      modelYawOffset,
      slots: s.slots.map((sl) => (sl.id === s.activeSlotId ? { ...sl, yawOffset: modelYawOffset } : sl)),
    })),

  setMaterialMode: (materialMode) => set({ materialMode }),
  setEnvIntensity: (envIntensity) => set({ envIntensity }),
  setTintColor: (tintColor) => set({ tintColor }),
  setEyeGaze: (eyeGaze) => set({ eyeGaze }),
  setShowSkeleton: (showSkeleton) => set({ showSkeleton }),
  setShowWireframe: (showWireframe) => set({ showWireframe }),
  setShowRuler: (showRuler) => set({ showRuler }),
  setIKTarget: (ikTarget) =>
    set((s) => ({
      ikTarget,
      gameMode: ikTarget !== 'none' ? false : s.gameMode,
      viewMode: ikTarget !== 'none' ? 'individual' : s.viewMode,
    })),

  setLighting: (lighting) => set({ lighting }),
  triggerCameraPreset: (cameraPreset) =>
    set((s) => ({ cameraPreset, cameraRequestId: s.cameraRequestId + 1, autoTurntable: false })),
  setAutoTurntable: (autoTurntable) => set({ autoTurntable }),

  setActiveTab: (activeTab) => set({ activeTab, dockCollapsed: false }),
  toggleDock: () => set((s) => ({ dockCollapsed: !s.dockCollapsed })),
  setShowGuide: (showGuide) => set({ showGuide }),
  setShowAnimationsDrawer: (showAnimationsDrawer) => set({ showAnimationsDrawer }),
  toggleAnimationsDrawer: () => set((s) => ({ showAnimationsDrawer: !s.showAnimationsDrawer })),
  setShowCompareTable: (showCompareTable) => set({ showCompareTable }),

  showToast: (text, tone = 'info') => {
    toastCounter += 1;
    set({ toast: { id: toastCounter, text, tone } });
  },
  clearToast: () => set({ toast: null }),
}));
