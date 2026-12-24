import * as THREE from 'three';
import { createFirewatchStylizedMaterial, FirewatchRimUniforms } from './sofiaStylizedMaterial';

export type SofiaProxyOutfitId = 'pastel' | 'nasa' | 'none';

export interface SofiaProxyMorphs {
  height_compact: number;
  hips_curve: number;
  glutes_volume: number;
  torso_short: number;
  torso_width: number;
  head_round: number;
  blink_L: number;
  blink_R: number;
  smile_soft: number;
  mouth_open: number;
  brows_warm: number;
}

export const SOFIA_PROXY_DEFAULT_MORPHS: SofiaProxyMorphs = {
  height_compact: 0.25,
  hips_curve: 0.55,
  glutes_volume: 0.5,
  torso_short: 0.35,
  torso_width: 0.2,
  head_round: 0.55,
  blink_L: 0,
  blink_R: 0,
  smile_soft: 0.35,
  mouth_open: 0,
  brows_warm: 0.25,
};

export const SOFIA_PROXY_MORPH_NAMES = Object.keys(SOFIA_PROXY_DEFAULT_MORPHS) as Array<keyof SofiaProxyMorphs>;

export interface SofiaProxyHandle {
  rimUniforms: FirewatchRimUniforms;
  faceUniforms: {
    uBrowsWarm: { value: number };
    uSmileSoft: { value: number };
    uMouthOpen: { value: number };
  };
  parts: {
    bodyBase: THREE.SkinnedMesh;
    eyesBase: THREE.SkinnedMesh | null;
    lashesBase: THREE.SkinnedMesh | null;
    teethBase: THREE.SkinnedMesh | null;
    hairMain: THREE.SkinnedMesh;
    glassesPink: THREE.SkinnedMesh;
    glassesLenses: THREE.SkinnedMesh;
    earringsPink: THREE.SkinnedMesh;
    outfitPastel: THREE.SkinnedMesh;
    outfitNasa: THREE.SkinnedMesh;
    outfitNasaBoots: THREE.SkinnedMesh;
    outfitNasaDetails: THREE.SkinnedMesh;
  };
  removedTacticalTris: number;
  totalTris: number;
  boneCount: number;
  setOutfit: (outfit: SofiaProxyOutfitId) => void;
  setAccessories: (opts: { glasses?: boolean; earrings?: boolean; hair?: boolean }) => void;
  setMorph: (name: keyof SofiaProxyMorphs, value: number) => void;
  update: (dt: number, elapsed: number, closenessWeight?: number) => void;
  dispose: () => void;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function createCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Generates an expressive dark-brown almond iris + twin sparkling highlights texture
 * matching the soft-cartoon 3D reference turnaround (KH/Kena/Pixar feel).
 */
function createStylizedEyeTexture(maxAnisotropy: number): THREE.CanvasTexture | null {
  const canvas = createCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Warm soft sclera
  const sclera = ctx.createRadialGradient(256, 256, 110, 256, 256, 256);
  sclera.addColorStop(0, '#fcf6f2');
  sclera.addColorStop(0.76, '#f4e6de');
  sclera.addColorStop(1, '#d8bab0');
  ctx.fillStyle = sclera;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle soft upper-lid AO shadow
  const lidAo = ctx.createLinearGradient(0, 0, 0, 220);
  lidAo.addColorStop(0, 'rgba(92, 58, 52, 0.42)');
  lidAo.addColorStop(1, 'rgba(92, 58, 52, 0.0)');
  ctx.fillStyle = lidAo;
  ctx.fillRect(0, 0, 512, 220);

  // Outer limbal ring
  ctx.beginPath();
  ctx.arc(256, 256, 146, 0, Math.PI * 2);
  ctx.fillStyle = '#1d100a';
  ctx.fill();

  // Warm espresso-to-amber stylized iris
  const iris = ctx.createRadialGradient(256, 272, 22, 256, 256, 138);
  iris.addColorStop(0, '#160b06');
  iris.addColorStop(0.35, '#2b160c');
  iris.addColorStop(0.68, '#5a321e');
  iris.addColorStop(0.92, '#7d4b2d');
  iris.addColorStop(1, '#26130b');
  ctx.beginPath();
  ctx.arc(256, 256, 138, 0, Math.PI * 2);
  ctx.fillStyle = iris;
  ctx.fill();

  // Soft lower golden bounce crescent inside iris
  ctx.save();
  ctx.beginPath();
  ctx.arc(256, 256, 128, 0, Math.PI * 2);
  ctx.clip();
  const bounce = ctx.createRadialGradient(256, 340, 10, 256, 330, 105);
  bounce.addColorStop(0, 'rgba(218, 152, 92, 0.55)');
  bounce.addColorStop(1, 'rgba(218, 152, 92, 0.0)');
  ctx.fillStyle = bounce;
  ctx.fillRect(110, 220, 292, 200);
  ctx.restore();

  // Deep pupil
  ctx.beginPath();
  ctx.arc(256, 252, 66, 0, Math.PI * 2);
  ctx.fillStyle = '#0e0705';
  ctx.fill();

  // Subtle radial iris strokes
  ctx.strokeStyle = 'rgba(130, 76, 46, 0.25)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 72, 256 + Math.sin(a) * 72);
    ctx.lineTo(256 + Math.cos(a) * 128, 256 + Math.sin(a) * 128);
    ctx.stroke();
  }

  // Twin sparkling anime/Kena catchlights
  ctx.fillStyle = 'rgba(255, 252, 248, 0.96)';
  ctx.beginPath();
  ctx.ellipse(202, 198, 30, 24, -0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 248, 240, 0.85)';
  ctx.beginPath();
  ctx.arc(308, 304, 14, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a silky near-black/espresso stylized hair texture with soft anisotropic sheen streaks.
 */
function createStylizedHairTexture(maxAnisotropy: number): THREE.CanvasTexture | null {
  const canvas = createCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
  baseGrad.addColorStop(0, '#1a1110');
  baseGrad.addColorStop(0.28, '#281b18');
  baseGrad.addColorStop(0.55, '#211513');
  baseGrad.addColorStop(1, '#170f0e');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Soft strand stripes
  for (let i = 0; i < 64; i++) {
    const x = (i / 64) * 512;
    const w = 3 + ((i * 7) % 6);
    const bright = (i % 5 === 0) ? 0.14 : (i % 3 === 0) ? 0.08 : 0.03;
    ctx.fillStyle = `rgba(116, 78, 66, ${bright})`;
    ctx.fillRect(x, 0, w, 512);
  }

  // Soft angelic sheen band across upper-mid hair
  const sheen = ctx.createLinearGradient(0, 120, 0, 230);
  sheen.addColorStop(0, 'rgba(130, 92, 78, 0.0)');
  sheen.addColorStop(0.45, 'rgba(138, 98, 82, 0.28)');
  sheen.addColorStop(0.6, 'rgba(165, 118, 98, 0.34)');
  sheen.addColorStop(1, 'rgba(130, 92, 78, 0.0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 120, 512, 110);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a subtle pastel-knit fabric texture with soft shade gradients (no pores or realism).
 */
function createPastelKnitTexture(hexBase: string, hexTrim: string, maxAnisotropy: number): THREE.CanvasTexture | null {
  const canvas = createCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = hexBase;
  ctx.fillRect(0, 0, 256, 256);

  // Faint stylized ribbed knit lines
  ctx.strokeStyle = hexTrim;
  ctx.globalAlpha = 0.09;
  ctx.lineWidth = 2;
  for (let x = 0; x < 256; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp stylized body skin material that paints clean soft-cartoon face details
 * (eyebrows, winged eyeliner, rosy cheeks, soft pink lips, nose warmth, subtle collarbone)
 * using REST-SPACE coordinates (`vSofiaLocal`) so makeup never drifts during Mixamo animations!
 */
function createSofiaBodyMaterial(
  sharedRimUniforms: FirewatchRimUniforms,
  faceUniforms: {
    uBrowsWarm: { value: number };
    uSmileSoft: { value: number };
    uMouthOpen: { value: number };
  },
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.64,
    metalness: 0.0,
    side: THREE.FrontSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFwRimColor = sharedRimUniforms.uRimColor;
    shader.uniforms.uFwGlobalRimScale = sharedRimUniforms.uRimStrength;
    shader.uniforms.uFwWarmGlow = sharedRimUniforms.uWarmGlow;
    shader.uniforms.uFwShadowTint = sharedRimUniforms.uShadowTint;
    shader.uniforms.uBrowsWarm = faceUniforms.uBrowsWarm;
    shader.uniforms.uSmileSoft = faceUniforms.uSmileSoft;
    shader.uniforms.uMouthOpen = faceUniforms.uMouthOpen;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSofiaLocal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vSofiaLocal = position;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSofiaLocal;
uniform vec3 uFwRimColor;
uniform float uFwGlobalRimScale;
uniform float uFwWarmGlow;
uniform vec3 uFwShadowTint;
uniform float uBrowsWarm;
uniform float uSmileSoft;
uniform float uMouthOpen;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 lp = vSofiaLocal;
  float ax = abs( lp.x );

  // --- Soft stylized face makeup in rest-pose space (zero UV distortion) ---
  if ( lp.y > 65.5 && lp.y < 83.5 && lp.z > 10.5 ) {
    float faceFront = smoothstep( 10.8, 15.0, lp.z );

    // 1) Rosy cheeks (warm Pixar/Kena blush under eyes)
    float dCheekX = ( ax - 4.35 ) / 2.25;
    float dCheekY = ( lp.y - 72.75 ) / 1.55;
    float cheek = exp( -0.5 * ( dCheekX * dCheekX + dCheekY * dCheekY ) ) * faceFront;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.90, 0.44, 0.46 ), cheek * ( 0.34 + 0.14 * uSmileSoft ) );

    // 2) Soft nose-tip peach warmth
    float dNose = length( vec2( ax / 1.15, ( lp.y - 72.25 ) / 0.9 ) );
    float noseTip = exp( -0.5 * dNose * dNose ) * smoothstep( 16.0, 18.6, lp.z );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.88, 0.48, 0.44 ), noseTip * 0.28 );

    // 3) Defined arched dark-espresso eyebrows (softly reactive to brows_warm)
    float browArch = 77.75 + 0.58 * sin( clamp( ( ax - 1.0 ) / 3.9, 0.0, 1.0 ) * 3.14159 );
    float innerLift = ( 1.0 - smoothstep( 1.0, 2.8, ax ) ) * uBrowsWarm * 0.48;
    float browCenterY = browArch + innerLift;
    float browThick = mix( 0.44, 0.22, smoothstep( 1.6, 5.2, ax ) );
    float browMaskX = smoothstep( 0.95, 1.45, ax ) * ( 1.0 - smoothstep( 4.85, 5.6, ax ) );
    float browMaskY = 1.0 - smoothstep( browThick * 0.45, browThick, abs( lp.y - browCenterY ) );
    float browMask = browMaskX * browMaskY * smoothstep( 14.0, 16.6, lp.z );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.09, 0.05, 0.04 ), browMask * 0.92 );

    // 4) Subtle upper-lid winged eyeliner framing Olga's almond eyes (centered at ±3.07, 76.03)
    float eDx = ax - 3.07;
    float eDy = lp.y - 76.03;
    float upperArcY = 76.42 + 0.36 * ( 1.0 - clamp( ( eDx / 1.9 ) * ( eDx / 1.9 ), 0.0, 1.0 ) ) + max( 0.0, eDx - 0.9 ) * 0.24;
    float linerX = smoothstep( -1.55, -1.1, eDx ) * ( 1.0 - smoothstep( 1.55, 2.1, eDx ) );
    float linerY = 1.0 - smoothstep( 0.08, 0.34, abs( lp.y - upperArcY ) );
    float liner = linerX * linerY * smoothstep( 13.8, 15.8, lp.z );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.05, 0.025, 0.025 ), liner * 0.82 );

    // Subtle soft lower-lid warmth
    float lowerArcY = 75.05 - 0.1 * ( 1.0 - clamp( ( eDx / 1.6 ) * ( eDx / 1.6 ), 0.0, 1.0 ) );
    float lowerL = linerX * ( 1.0 - smoothstep( 0.08, 0.25, abs( lp.y - lowerArcY ) ) ) * smoothstep( 14.0, 15.8, lp.z );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.38, 0.22, 0.20 ), lowerL * 0.24 );

    // 5) Soft pink stylized lips with gentle smile curve
    float lipCornerY = 69.25 + ( ax * ax ) * ( 0.06 + 0.11 * uSmileSoft );
    float lipHalfW = 2.05 + 0.28 * uSmileSoft;
    float lipProfileX = 1.0 - smoothstep( lipHalfW * 0.62, lipHalfW, ax );
    float upperLip = smoothstep( lipCornerY - 0.18, lipCornerY + 0.1, lp.y ) * ( 1.0 - smoothstep( lipCornerY + 0.28 + 0.25 * ( 1.0 - ax / lipHalfW ), lipCornerY + 0.72, lp.y ) );
    float lowerLipH = 0.65 + 0.25 * uMouthOpen;
    float lowerLip = ( 1.0 - smoothstep( lipCornerY - 0.05, lipCornerY + 0.16, lp.y ) ) * smoothstep( lipCornerY - lowerLipH - 0.28, lipCornerY - lowerLipH * 0.45, lp.y );
    float lipMask = clamp( upperLip + lowerLip, 0.0, 1.0 ) * lipProfileX * smoothstep( 14.4, 16.8, lp.z );
    vec3 lipCol = mix( vec3( 0.78, 0.34, 0.38 ), vec3( 0.88, 0.46, 0.48 ), lowerLip * 0.55 );
    diffuseColor.rgb = mix( diffuseColor.rgb, lipCol, lipMask * 0.88 );

    // Soft lip parting line (darkens subtly when smiling or opening mouth)
    float partLine = lipProfileX * ( 1.0 - smoothstep( 0.06, 0.16 + 0.22 * uMouthOpen, abs( lp.y - lipCornerY ) ) ) * smoothstep( 14.8, 17.0, lp.z );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.30, 0.09, 0.11 ), partLine * ( 0.42 + 0.4 * uMouthOpen ) );

    // 6) Tiny subtle forehead hairline softness (under wispy bangs)
    float hairShadow = smoothstep( 79.8, 84.5, lp.y ) * smoothstep( 10.5, 15.0, lp.z );
    diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.86, 0.78, 0.76 ), hairShadow * 0.35 );
  }

  // --- Soft peach clavicle & knee/elbow blush for living warmth ---
  float kneeBlush = exp( -0.5 * pow( ( lp.y + 32.0 ) / 7.5, 2.0 ) ) * smoothstep( -4.0, 3.0, lp.z ) * smoothstep( 2.0, 8.0, ax ) * ( 1.0 - smoothstep( 16.0, 22.0, ax ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.88, 0.56, 0.48 ), kneeBlush * 0.18 );

  float elbowBlush = exp( -0.5 * pow( ( lp.y - 34.0 ) / 7.0, 2.0 ) ) * smoothstep( 22.0, 38.0, ax );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.88, 0.56, 0.48 ), elbowBlush * 0.14 );

  // Delicate navel tint on bare torso
  float navel = exp( -0.5 * ( pow( lp.x / 0.55, 2.0 ) + pow( ( lp.y - 23.2 ) / 0.85, 2.0 ) ) ) * smoothstep( 8.0, 14.2, lp.z );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.68, 0.52, 0.48 ), navel * 0.55 );
}`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
  vec3 nView = normalize( normal );
  vec3 vDir = normalize( vViewPosition );
  float ndotv = clamp( dot( nView, vDir ), 0.0, 1.0 );
  float fresnel = pow( 1.0 - ndotv, 2.6 );
  float upBias = smoothstep( -0.4, 0.8, nView.y );
  vec3 rimGlow = uFwRimColor * fresnel * ( 0.42 + 0.58 * upBias ) * 0.42 * uFwGlobalRimScale;

  float goldenFactor = clamp( uFwWarmGlow, 0.0, 1.15 );
  float softWrap = pow( 1.0 - ndotv, 1.65 );
  vec3 goldenGlow = vec3( 1.0, 0.72, 0.48 ) * softWrap * ( 0.08 + 0.14 * goldenFactor ) * goldenFactor;

  float luma = dot( gl_FragColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
  float shadowMask = 1.0 - smoothstep( 0.10, 0.52, luma );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, gl_FragColor.rgb * ( vec3( 0.88 ) + uFwShadowTint * 0.42 ), shadowMask * ( 0.26 + 0.12 * goldenFactor ) );
  gl_FragColor.rgb += rimGlow + goldenGlow;
}
#include <dithering_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'sofia-proxy-body-v1';
  return mat;
}

/**
 * Helper to create a triangle subset BufferGeometry from a non-indexed SkinnedMesh source.
 */
function buildSubsetGeometry(
  src: THREE.BufferGeometry,
  triIndices: number[],
): THREE.BufferGeometry {
  const srcPos = src.getAttribute('position') as THREE.BufferAttribute;
  const srcNorm = src.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const srcUv = src.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const srcSIdx = src.getAttribute('skinIndex') as THREE.BufferAttribute;
  const srcSWgt = src.getAttribute('skinWeight') as THREE.BufferAttribute;

  const vCount = triIndices.length * 3;
  const pos = new Float32Array(vCount * 3);
  const norm = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const sIdx = new Uint16Array(vCount * 4);
  const sWgt = new Float32Array(vCount * 4);

  for (let i = 0; i < triIndices.length; i++) {
    const t = triIndices[i];
    for (let k = 0; k < 3; k++) {
      const si = t * 3 + k;
      const di = i * 3 + k;
      pos[di * 3] = srcPos.getX(si);
      pos[di * 3 + 1] = srcPos.getY(si);
      pos[di * 3 + 2] = srcPos.getZ(si);
      if (srcNorm) {
        norm[di * 3] = srcNorm.getX(si);
        norm[di * 3 + 1] = srcNorm.getY(si);
        norm[di * 3 + 2] = srcNorm.getZ(si);
      }
      if (srcUv) {
        uv[di * 2] = srcUv.getX(si);
        uv[di * 2 + 1] = srcUv.getY(si);
      }
      for (let c = 0; c < 4; c++) {
        sIdx[di * 4 + c] = srcSIdx.getComponent(si, c);
        sWgt[di * 4 + c] = srcSWgt.getComponent(si, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sWgt, 4));
  if (!srcNorm) geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Welded Laplacian smoothing on non-indexed mesh geometry to melt harsh tactical panel ridges
 * while preserving overall body silhouette, face features, and 5 fingers.
 */
function smoothWeldedPositions(
  geo: THREE.BufferGeometry,
  weightFn: (x: number, y: number, z: number) => number,
  iterations = 2,
): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const n = pos.count;
  const triCount = Math.floor(n / 3);

  const keyToUid = new Map<string, number>();
  const vertToUid = new Int32Array(n);
  let uidCount = 0;
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`;
    let uid = keyToUid.get(key);
    if (uid === undefined) {
      uid = uidCount++;
      keyToUid.set(key, uid);
    }
    vertToUid[i] = uid;
  }

  const ux = new Float32Array(uidCount);
  const uy = new Float32Array(uidCount);
  const uz = new Float32Array(uidCount);
  const uw = new Float32Array(uidCount);
  for (let i = 0; i < n; i++) {
    const u = vertToUid[i];
    ux[u] = pos.getX(i);
    uy[u] = pos.getY(i);
    uz[u] = pos.getZ(i);
    uw[u] = weightFn(ux[u], uy[u], uz[u]);
  }

  const adj: number[][] = Array.from({ length: uidCount }, () => []);
  const addEdge = (a: number, b: number) => {
    if (a === b) return;
    if (!adj[a].includes(b)) adj[a].push(b);
    if (!adj[b].includes(a)) adj[b].push(a);
  };
  for (let t = 0; t < triCount; t++) {
    const a = vertToUid[t * 3];
    const b = vertToUid[t * 3 + 1];
    const c = vertToUid[t * 3 + 2];
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }

  const nx = new Float32Array(uidCount);
  const ny = new Float32Array(uidCount);
  const nz = new Float32Array(uidCount);
  for (let iter = 0; iter < iterations; iter++) {
    for (let u = 0; u < uidCount; u++) {
      const w = uw[u];
      const nb = adj[u];
      if (w <= 1e-4 || nb.length === 0) {
        nx[u] = ux[u];
        ny[u] = uy[u];
        nz[u] = uz[u];
        continue;
      }
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let j = 0; j < nb.length; j++) {
        const v = nb[j];
        sx += ux[v];
        sy += uy[v];
        sz += uz[v];
      }
      const inv = 1 / nb.length;
      nx[u] = ux[u] + (sx * inv - ux[u]) * w;
      ny[u] = uy[u] + (sy * inv - uy[u]) * w;
      nz[u] = uz[u] + (sz * inv - uz[u]) * w;
    }
    ux.set(nx);
    uy.set(ny);
    uz.set(nz);
  }

  for (let i = 0; i < n; i++) {
    const u = vertToUid[i];
    pos.setXYZ(i, ux[u], uy[u], uz[u]);
  }
  pos.needsUpdate = true;
}

/**
 * Computes welded vertex normals so garment shells pushed outward along normals never crack at UV seams.
 */
function computeWeldedNormals(geo: THREE.BufferGeometry): Float32Array {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const n = pos.count;
  const triCount = Math.floor(n / 3);
  const keyToUid = new Map<string, number>();
  const vertToUid = new Int32Array(n);
  let uidCount = 0;
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`;
    let uid = keyToUid.get(key);
    if (uid === undefined) {
      uid = uidCount++;
      keyToUid.set(key, uid);
    }
    vertToUid[i] = uid;
  }

  const nx = new Float32Array(uidCount);
  const ny = new Float32Array(uidCount);
  const nz = new Float32Array(uidCount);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i0 + 1);
    c.fromBufferAttribute(pos, i0 + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    fn.crossVectors(ab, ac);
    for (let k = 0; k < 3; k++) {
      const u = vertToUid[i0 + k];
      nx[u] += fn.x;
      ny[u] += fn.y;
      nz[u] += fn.z;
    }
  }

  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = vertToUid[i];
    const len = Math.hypot(nx[u], ny[u], nz[u]) || 1;
    out[i * 3] = nx[u] / len;
    out[i * 3 + 1] = ny[u] / len;
    out[i * 3 + 2] = nz[u] / len;
  }
  return out;
}

/**
 * Helper to append a closed/open curved ribbon or tube into a raw geometry builder bound to bone weights.
 */
interface RawGeoBuilder {
  pos: number[];
  uv: number[];
  col: number[];
  sIdx: number[];
  sWgt: number[];
}

function createRawBuilder(): RawGeoBuilder {
  return { pos: [], uv: [], col: [], sIdx: [], sWgt: [] };
}

function pushVertex(
  b: RawGeoBuilder,
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
  color: THREE.Color,
  weights: Array<[number, number]>,
): void {
  b.pos.push(x, y, z);
  b.uv.push(u, v);
  b.col.push(color.r, color.g, color.b);

  const merged = new Map<number, number>();
  for (const [bi, w] of weights) {
    if (bi < 0 || w <= 1e-5) continue;
    merged.set(bi, (merged.get(bi) ?? 0) + w);
  }
  const top = Array.from(merged.entries()).sort((a, c) => c[1] - a[1]).slice(0, 4);
  const sum = top.reduce((acc, p) => acc + p[1], 0) || 1;
  for (let k = 0; k < 4; k++) {
    b.sIdx.push(top[k]?.[0] ?? 0);
    b.sWgt.push(top[k] ? top[k][1] / sum : 0);
  }
}

function pushQuad(
  b: RawGeoBuilder,
  v0: { x: number; y: number; z: number; u: number; v: number; c: THREE.Color; w: Array<[number, number]> },
  v1: { x: number; y: number; z: number; u: number; v: number; c: THREE.Color; w: Array<[number, number]> },
  v2: { x: number; y: number; z: number; u: number; v: number; c: THREE.Color; w: Array<[number, number]> },
  v3: { x: number; y: number; z: number; u: number; v: number; c: THREE.Color; w: Array<[number, number]> },
): void {
  pushVertex(b, v0.x, v0.y, v0.z, v0.u, v0.v, v0.c, v0.w);
  pushVertex(b, v1.x, v1.y, v1.z, v1.u, v1.v, v1.c, v1.w);
  pushVertex(b, v2.x, v2.y, v2.z, v2.u, v2.v, v2.c, v2.w);

  pushVertex(b, v0.x, v0.y, v0.z, v0.u, v0.v, v0.c, v0.w);
  pushVertex(b, v2.x, v2.y, v2.z, v2.u, v2.v, v2.c, v2.w);
  pushVertex(b, v3.x, v3.y, v3.z, v3.u, v3.v, v3.c, v3.w);
}

function finalizeRawBuilder(b: RawGeoBuilder, withVertexColors = false): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  if (withVertexColors) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.sIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.sWgt, 4));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Adds a sculpted curved solid hair lock (flattened elliptical tube with tapered tip).
 */
function addHairStrand(
  b: RawGeoBuilder,
  spine: Array<{ x: number; y: number; z: number; rx: number; rz: number; w: Array<[number, number]> }>,
  radialSegs: number,
  colorRoot: THREE.Color,
  colorTip: THREE.Color,
): void {
  const ringPts: Array<Array<{ x: number; y: number; z: number; u: number; v: number; c: THREE.Color; w: Array<[number, number]> }>> = [];
  const tmpCol = new THREE.Color();

  for (let i = 0; i < spine.length; i++) {
    const s = spine[i];
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(spine.length - 1, i + 1)];
    const tang = new THREE.Vector3(next.x - prev.x, next.y - prev.y, next.z - prev.z).normalize();
    const ref = Math.abs(tang.z) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const right = new THREE.Vector3().crossVectors(ref, tang).normalize();
    const fwd = new THREE.Vector3().crossVectors(tang, right).normalize();

    const v = i / (spine.length - 1);
    tmpCol.copy(colorRoot).lerp(colorTip, v);
    const row: Array<{ x: number; y: number; z: number; u: number; v: number; c: THREE.Color; w: Array<[number, number]> }> = [];
    for (let j = 0; j <= radialSegs; j++) {
      const ang = (j / radialSegs) * Math.PI * 2;
      const cx = Math.cos(ang) * s.rx;
      const cz = Math.sin(ang) * s.rz;
      row.push({
        x: s.x + right.x * cx + fwd.x * cz,
        y: s.y + right.y * cx + fwd.y * cz,
        z: s.z + right.z * cx + fwd.z * cz,
        u: j / radialSegs,
        v,
        c: tmpCol.clone(),
        w: s.w,
      });
    }
    ringPts.push(row);
  }

  for (let i = 0; i < ringPts.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      pushQuad(b, ringPts[i][j], ringPts[i][j + 1], ringPts[i + 1][j + 1], ringPts[i + 1][j]);
    }
  }
}

/**
 * Adds a transformed primitive BufferGeometry (non-indexed) into a RawGeoBuilder bound to a single bone.
 */
function addPrimitiveToBuilder(
  b: RawGeoBuilder,
  prim: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
  color: THREE.Color,
  weights: Array<[number, number]>,
): void {
  const g = prim.index ? prim.toNonIndexed() : prim.clone();
  g.applyMatrix4(matrix);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  for (let i = 0; i < pos.count; i++) {
    pushVertex(
      b,
      pos.getX(i),
      pos.getY(i),
      pos.getZ(i),
      uv ? uv.getX(i) : 0.5,
      uv ? uv.getY(i) : 0.5,
      color,
      weights,
    );
  }
  g.dispose();
}

/**
 * Generates Sofia's long straight dark-espresso hair with wispy parted front bangs
 * and silky side face-framing locks, skinned to the EXISTING olgapose1 bones (`head`,
 * `neck`, `chest`, `ponytail1..6`) so zero bones are added or moved!
 */
function buildSofiaHairGeometry(findBoneIdx: (name: string) => number): THREE.BufferGeometry {
  const bHead = findBoneIdx('head');
  const bNeck = findBoneIdx('neck');
  const bChest = findBoneIdx('chest');
  const bP1 = findBoneIdx('ponytail1');
  const bP2 = findBoneIdx('ponytail2');
  const bP3 = findBoneIdx('ponytail3');
  const bP4 = findBoneIdx('ponytail4');
  const bP5 = findBoneIdx('ponytail5');

  const rootCol = new THREE.Color('#1d1311');
  const midCol = new THREE.Color('#2a1c19');
  const tipCol = new THREE.Color('#19100e');

  const b = createRawBuilder();

  // 1) Rounded hair dome / crown hugging olgapose1 cranium (slightly fuller silhouette like Reference #2)
  const capGeo = new THREE.SphereGeometry(1, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.68);
  const capPos = capGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < capPos.count; i++) {
    const x = capPos.getX(i);
    const y = capPos.getY(i);
    const z = capPos.getZ(i);
    let px = x * 9.55;
    let py = 78.6 + y * 11.45;
    let pz = 5.45 + z * 12.15;
    // Slight front forehead lift so eyes & brows stay completely unobstructed under wispy bangs
    if (z > 0.35 && y < 0.35) {
      py += 1.65 * smoothstep(0.35, 0.9, z) * (1 - smoothstep(0.0, 0.35, y));
      pz += 0.95 * smoothstep(0.35, 0.9, z);
    }
    // Gently tuck near ears so pink temples & coral earrings read clearly
    if (Math.abs(x) > 0.65 && z > -0.25 && z < 0.3 && y < 0.15) {
      py += 2.2 * smoothstep(0.65, 1.0, Math.abs(x)) * (1 - smoothstep(-0.15, 0.15, y));
    }
    // Slight fullness at back of head
    if (z < -0.1) pz -= 1.05 * Math.abs(z);
    capPos.setXYZ(i, px, py, pz);
  }
  addPrimitiveToBuilder(b, capGeo, new THREE.Matrix4(), rootCol, [[bHead, 1]]);
  capGeo.dispose();

  // 2) Wispy parted front bangs (9 delicate layered curved strands leaving peeks of forehead!)
  const bangSpecs = [
    { x0: -0.4, x1: -1.15, yEnd: 78.4, rx: 0.72, rz: 0.44, zOut: 19.35 }, // center-left wispy split
    { x0: -1.45, x1: -2.45, yEnd: 78.0, rx: 0.92, rz: 0.48, zOut: 19.1 },
    { x0: -2.8, x1: -4.15, yEnd: 77.75, rx: 1.08, rz: 0.52, zOut: 18.65 },
    { x0: -4.3, x1: -6.15, yEnd: 76.95, rx: 1.15, rz: 0.56, zOut: 17.55 },
    { x0: 0.4, x1: 1.15, yEnd: 78.45, rx: 0.72, rz: 0.44, zOut: 19.35 },  // center-right wispy split
    { x0: 1.45, x1: 2.45, yEnd: 78.0, rx: 0.92, rz: 0.48, zOut: 19.1 },
    { x0: 2.8, x1: 4.15, yEnd: 77.75, rx: 1.08, rz: 0.52, zOut: 18.65 },
    { x0: 4.3, x1: 6.15, yEnd: 76.95, rx: 1.15, rz: 0.56, zOut: 17.55 },
  ];
  for (const bg of bangSpecs) {
    addHairStrand(
      b,
      [
        { x: bg.x0 * 0.72, y: 87.9, z: 12.2, rx: bg.rx * 0.95, rz: bg.rz * 0.85, w: [[bHead, 1]] },
        { x: bg.x0 + (bg.x1 - bg.x0) * 0.25, y: 84.8, z: bg.zOut - 1.1, rx: bg.rx * 1.1, rz: bg.rz, w: [[bHead, 1]] },
        { x: bg.x0 + (bg.x1 - bg.x0) * 0.65, y: 81.1, z: bg.zOut, rx: bg.rx * 0.92, rz: bg.rz * 0.82, w: [[bHead, 1]] },
        { x: bg.x1, y: bg.yEnd, z: bg.zOut - 0.15, rx: bg.rx * 0.22, rz: bg.rz * 0.22, w: [[bHead, 1]] },
      ],
      6,
      rootCol,
      midCol,
    );
  }

  // 3) Face-framing side locks curving smoothly past cheeks onto collarbones/shoulders
  for (const side of [-1, 1]) {
    const sideLocks = [
      { xTop: 6.8, xMid: 9.0, xLow: 9.4, zTop: 10.6, zMid: 10.8, zLow: 11.4, yEnd: 48.0, rx: 2.15, rz: 1.25 },
      { xTop: 7.7, xMid: 9.8, xLow: 11.2, zTop: 7.4, zMid: 7.2, zLow: 6.2, yEnd: 41.5, rx: 2.45, rz: 1.55 },
      { xTop: 7.4, xMid: 10.0, xLow: 11.4, zTop: 3.4, zMid: 2.0, zLow: -2.0, yEnd: 35.0, rx: 2.8, rz: 1.8 },
    ];
    for (const lk of sideLocks) {
      addHairStrand(
        b,
        [
          { x: side * lk.xTop, y: 84.5, z: lk.zTop, rx: lk.rx * 0.85, rz: lk.rz * 0.85, w: [[bHead, 1]] },
          { x: side * lk.xMid, y: 74.5, z: lk.zMid, rx: lk.rx, rz: lk.rz, w: [[bHead, 0.92], [bNeck, 0.08]] },
          { x: side * (lk.xMid + 0.6), y: 63.0, z: lk.zMid * 0.72 + lk.zLow * 0.28, rx: lk.rx * 1.04, rz: lk.rz * 1.05, w: [[bHead, 0.42], [bNeck, 0.36], [bChest, 0.22]] },
          { x: side * lk.xLow, y: 52.5, z: lk.zLow, rx: lk.rx * 0.85, rz: lk.rz * 0.78, w: [[bChest, 0.76], [bHead, 0.24]] },
          { x: side * (lk.xLow * 0.94), y: lk.yEnd, z: lk.zLow + 0.6, rx: lk.rx * 0.16, rz: lk.rz * 0.16, w: [[bChest, 0.9], [bNeck, 0.1]] },
        ],
        7,
        rootCol,
        tipCol,
      );
    }
  }

  // 4) Lush long straight back hair curtain reaching mid-back (Y ≈ 24..28) skinned to existing ponytail1..5!
  const backCount = 9;
  for (let k = 0; k < backCount; k++) {
    const t = k / (backCount - 1) - 0.5; // -0.5..0.5
    const archX = t * 17.5;
    const depthOffset = (1 - Math.abs(t * 2)) * 2.4;
    const tipY = 26.5 + Math.abs(t) * 8.5 + (k % 2 === 0 ? -1.8 : 1.4);
    const rx = 2.85 + (k % 2 === 0 ? 0.35 : -0.15);
    const rz = 1.95;

    addHairStrand(
      b,
      [
        { x: archX * 0.42, y: 86.2, z: -2.2 - depthOffset * 0.5, rx: rx * 0.9, rz: rz * 0.85, w: [[bHead, 1]] },
        { x: archX * 0.78, y: 74.0, z: -6.2 - depthOffset, rx: rx * 1.12, rz: rz * 1.05, w: [[bHead, 0.78], [bP1, 0.22]] },
        { x: archX * 0.96, y: 60.5, z: -8.6 - depthOffset, rx: rx * 1.18, rz: rz * 1.1, w: [[bChest, 0.42], [bP2, 0.36], [bHead, 0.22]] },
        { x: archX * 1.05, y: 46.5, z: -10.2 - depthOffset * 0.8, rx: rx * 1.05, rz: rz * 0.86, w: [[bChest, 0.48], [bP3, 0.36], [bP4, 0.16]] },
        { x: archX * 0.98, y: 36.0, z: -10.8 - depthOffset * 0.5, rx: rx * 0.62, rz: rz * 0.52, w: [[bChest, 0.36], [bP4, 0.36], [bP5, 0.28]] },
        { x: archX * 0.90, y: tipY, z: -10.5 - depthOffset * 0.35, rx: 0.28, rz: 0.24, w: [[bChest, 0.25], [bP5, 0.75]] },
      ],
      7,
      rootCol,
      tipCol,
    );
  }

  return finalizeRawBuilder(b, true);
}

/**
 * Generates Sofia's signature round/oval pastel-pink glasses frames + translucent lenses
 * fitted accurately to olgapose1's eye centers (±3.07, 76.03, 14.58) and nose bridge.
 */
function buildSofiaGlassesGeometries(bHead: number): {
  frameGeo: THREE.BufferGeometry;
  lensGeo: THREE.BufferGeometry;
} {
  const frameB = createRawBuilder();
  const lensB = createRawBuilder();
  const frameCol = new THREE.Color('#f2a0ba');
  const lensCol = new THREE.Color('#fff5f8');

  const eyeY = 75.88;
  const eyeX = 3.22;
  const frameZ = 18.65;

  // Round-oval slightly oversized rims
  const rimRx = 2.55;
  const rimRy = 2.15;
  const rimTube = 0.28;
  const rimGeo = new THREE.TorusGeometry(1, rimTube / 2.2, 12, 32);
  const lensDiskGeo = new THREE.CircleGeometry(1, 28);

  const m = new THREE.Matrix4();
  for (const side of [-1, 1]) {
    // Frame ring
    m.makeTranslation(side * eyeX, eyeY, frameZ).multiply(
      new THREE.Matrix4().makeScale(rimRx, rimRy, 0.95),
    );
    addPrimitiveToBuilder(frameB, rimGeo, m, frameCol, [[bHead, 1]]);

    // Translucent lens
    m.makeTranslation(side * eyeX, eyeY, frameZ - 0.04).multiply(
      new THREE.Matrix4().makeScale(rimRx - 0.14, rimRy - 0.14, 1),
    );
    addPrimitiveToBuilder(lensB, lensDiskGeo, m, lensCol, [[bHead, 1]]);

    // Slender temple arm reaching cleanly back over ear
    const temple = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (eyeX + rimRx - 0.05), eyeY + 0.55, frameZ - 0.15),
      new THREE.Vector3(side * 8.15, eyeY + 0.65, 13.8),
      new THREE.Vector3(side * 8.95, eyeY + 0.55, 6.4),
      new THREE.Vector3(side * 8.75, eyeY - 0.55, 3.6),
    ]);
    const tGeo = new THREE.TubeGeometry(temple, 14, 0.17, 6, false);
    addPrimitiveToBuilder(frameB, tGeo, new THREE.Matrix4(), frameCol, [[bHead, 1]]);
    tGeo.dispose();
  }

  // Curved nose bridge between rims
  const bridge = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.78, eyeY + 0.35, frameZ + 0.05),
    new THREE.Vector3(0, eyeY + 0.72, frameZ + 0.48),
    new THREE.Vector3(0.78, eyeY + 0.35, frameZ + 0.05),
  ]);
  const bridgeGeo = new THREE.TubeGeometry(bridge, 10, 0.18, 6, false);
  addPrimitiveToBuilder(frameB, bridgeGeo, new THREE.Matrix4(), frameCol, [[bHead, 1]]);
  bridgeGeo.dispose();

  rimGeo.dispose();
  lensDiskGeo.dispose();

  return {
    frameGeo: finalizeRawBuilder(frameB, false),
    lensGeo: finalizeRawBuilder(lensB, false),
  };
}

/**
 * Generates Sofia's small dangling two-piece earrings (gold post + coral/pink round bead)
 * tucked cleanly beneath the earlobes (±8.55, 72.1, 4.9).
 */
function buildSofiaEarringsGeometry(bHead: number): THREE.BufferGeometry {
  const b = createRawBuilder();
  const gold = new THREE.Color('#e8c37d');
  const coral = new THREE.Color('#ef7e88');

  const studGeo = new THREE.SphereGeometry(0.28, 10, 8);
  const hookGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.95, 8);
  const beadGeo = new THREE.SphereGeometry(0.68, 14, 12);

  for (const side of [-1, 1]) {
    const ex = side * 8.6;
    const ey = 72.15;
    const ez = 4.9;
    addPrimitiveToBuilder(b, studGeo, new THREE.Matrix4().makeTranslation(ex, ey, ez), gold, [[bHead, 1]]);
    addPrimitiveToBuilder(b, hookGeo, new THREE.Matrix4().makeTranslation(ex + side * 0.12, ey - 0.52, ez), gold, [[bHead, 1]]);
    addPrimitiveToBuilder(b, beadGeo, new THREE.Matrix4().makeTranslation(ex + side * 0.16, ey - 1.32, ez), coral, [[bHead, 1]]);
  }

  studGeo.dispose();
  hookGeo.dispose();
  beadGeo.dispose();
  return finalizeRawBuilder(b, true);
}

/**
 * Builds a conformal garment shell directly from `bodyBase` triangles pushed smoothly outward
 * along welded vertex normals — guarantees ZERO clipping during Mixamo animation & morph targets!
 */
function buildConformalGarmentGeometry(
  bodyGeo: THREE.BufferGeometry,
  includeTri: (cx: number, cy: number, cz: number, avgBoneName: string) => boolean,
  offsetFn: (x: number, y: number, z: number) => number,
  colorFn?: (x: number, y: number, z: number, out: THREE.Color) => void,
): THREE.BufferGeometry {
  const pos = bodyGeo.getAttribute('position') as THREE.BufferAttribute;
  const sIdx = bodyGeo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const weldedNorms = computeWeldedNormals(bodyGeo);
  const triCount = Math.floor(pos.count / 3);

  const keep: number[] = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const cx = (pos.getX(i0) + pos.getX(i0 + 1) + pos.getX(i0 + 2)) / 3;
    const cy = (pos.getY(i0) + pos.getY(i0 + 1) + pos.getY(i0 + 2)) / 3;
    const cz = (pos.getZ(i0) + pos.getZ(i0 + 1) + pos.getZ(i0 + 2)) / 3;
    if (includeTri(cx, cy, cz, String(sIdx.getComponent(i0, 0)))) {
      keep.push(t);
    }
  }

  const sub = buildSubsetGeometry(bodyGeo, keep);
  const subPos = sub.getAttribute('position') as THREE.BufferAttribute;
  const colArr = colorFn ? new Float32Array(subPos.count * 3) : null;
  const tmpCol = new THREE.Color();

  for (let i = 0; i < keep.length; i++) {
    const srcT = keep[i];
    for (let k = 0; k < 3; k++) {
      const si = srcT * 3 + k;
      const di = i * 3 + k;
      const x = subPos.getX(di);
      const y = subPos.getY(di);
      const z = subPos.getZ(di);
      const push = offsetFn(x, y, z);
      subPos.setXYZ(
        di,
        x + weldedNorms[si * 3] * push,
        y + weldedNorms[si * 3 + 1] * push,
        z + weldedNorms[si * 3 + 2] * push,
      );
      if (colorFn && colArr) {
        colorFn(x, y, z, tmpCol);
        colArr[di * 3] = tmpCol.r;
        colArr[di * 3 + 1] = tmpCol.g;
        colArr[di * 3 + 2] = tmpCol.b;
      }
    }
  }

  if (colArr) {
    sub.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  }
  subPos.needsUpdate = true;
  sub.computeVertexNormals();
  sub.computeBoundingBox();
  sub.computeBoundingSphere();
  return sub;
}

/**
 * Adds thin sculpted spaghetti shoulder straps for the pastel sports crop top (References #1 & #2).
 */
function addPastelStraps(
  dst: THREE.BufferGeometry,
  bChest: number,
  bShoulderL: number,
  bShoulderR: number,
  strapColor: THREE.Color,
): THREE.BufferGeometry {
  const b = createRawBuilder();
  // Copy existing outfit_pastel triangles
  const pos = dst.getAttribute('position') as THREE.BufferAttribute;
  const uv = dst.getAttribute('uv') as THREE.BufferAttribute;
  const col = dst.getAttribute('color') as THREE.BufferAttribute;
  const sIdx = dst.getAttribute('skinIndex') as THREE.BufferAttribute;
  const sWgt = dst.getAttribute('skinWeight') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    b.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    b.uv.push(uv.getX(i), uv.getY(i));
    b.col.push(col.getX(i), col.getY(i), col.getZ(i));
    for (let c = 0; c < 4; c++) {
      b.sIdx.push(sIdx.getComponent(i, c));
      b.sWgt.push(sWgt.getComponent(i, c));
    }
  }

  for (const side of [-1, 1]) {
    const shBone = side > 0 ? bShoulderL : bShoulderR;
    addHairStrand(
      b,
      [
        { x: side * 8.2, y: 45.2, z: 12.6, rx: 1.05, rz: 0.34, w: [[bChest, 1]] },
        { x: side * 9.0, y: 52.8, z: 8.8, rx: 1.0, rz: 0.34, w: [[bChest, 0.72], [shBone, 0.28]] },
        { x: side * 9.3, y: 58.6, z: 0.5, rx: 0.96, rz: 0.34, w: [[bChest, 0.45], [shBone, 0.55]] },
        { x: side * 8.6, y: 53.5, z: -7.8, rx: 0.96, rz: 0.34, w: [[bChest, 0.85], [shBone, 0.15]] },
        { x: side * 7.8, y: 44.5, z: -8.6, rx: 1.02, rz: 0.34, w: [[bChest, 1]] },
      ],
      6,
      strapColor,
      strapColor,
    );
  }

  dst.dispose();
  return finalizeRawBuilder(b, true);
}

/**
 * Adds retro-NASA pink flight-suit collar scarf, dark burgundy belt + gold buckle, and chest patch accents
 * matching Reference #3!
 */
function buildNasaDetailsGeometry(bChest: number, bSpine: number, bNeck: number): THREE.BufferGeometry {
  const b = createRawBuilder();
  const scarfCol = new THREE.Color('#ee9ab4');
  const beltCol = new THREE.Color('#5a2634');
  const goldCol = new THREE.Color('#dfb668');
  const nasaBlue = new THREE.Color('#27559e');
  const patchCream = new THREE.Color('#ecdcc8');

  // Pink cozy scarf ring around neck
  const scarfTorus = new THREE.TorusGeometry(6.8, 1.35, 10, 26);
  const scarfMat = new THREE.Matrix4()
    .makeTranslation(0, 58.6, 1.2)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI * 0.46))
    .multiply(new THREE.Matrix4().makeScale(1.02, 1.08, 0.92));
  addPrimitiveToBuilder(b, scarfTorus, scarfMat, scarfCol, [[bNeck, 0.65], [bChest, 0.35]]);
  scarfTorus.dispose();

  // Soft front scarf knot & tails
  const knotGeo = new THREE.SphereGeometry(1.75, 10, 8);
  addPrimitiveToBuilder(b, knotGeo, new THREE.Matrix4().makeTranslation(0.6, 56.2, 8.6), scarfCol, [[bChest, 0.85], [bNeck, 0.15]]);
  knotGeo.dispose();

  addHairStrand(
    b,
    [
      { x: -0.4, y: 55.8, z: 9.2, rx: 1.05, rz: 0.42, w: [[bChest, 1]] },
      { x: -1.8, y: 51.0, z: 12.6, rx: 1.15, rz: 0.42, w: [[bChest, 1]] },
      { x: -2.2, y: 46.8, z: 14.5, rx: 0.55, rz: 0.25, w: [[bChest, 1]] },
    ],
    6,
    scarfCol,
    scarfCol,
  );
  addHairStrand(
    b,
    [
      { x: 1.2, y: 55.8, z: 9.1, rx: 0.95, rz: 0.38, w: [[bChest, 1]] },
      { x: 2.3, y: 51.6, z: 12.4, rx: 1.05, rz: 0.38, w: [[bChest, 1]] },
      { x: 2.6, y: 48.0, z: 14.1, rx: 0.48, rz: 0.22, w: [[bChest, 1]] },
    ],
    6,
    scarfCol,
    scarfCol,
  );

  // Dark burgundy waist belt + warm gold buckle
  const beltGeo = new THREE.TorusGeometry(11.4, 1.45, 8, 32);
  const beltMat = new THREE.Matrix4()
    .makeTranslation(0, 26.8, 3.6)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI * 0.5))
    .multiply(new THREE.Matrix4().makeScale(1.12, 0.88, 1.0));
  addPrimitiveToBuilder(b, beltGeo, beltMat, beltCol, [[bSpine, 1]]);
  beltGeo.dispose();

  const buckleGeo = new THREE.BoxGeometry(3.8, 2.9, 1.45);
  addPrimitiveToBuilder(b, buckleGeo, new THREE.Matrix4().makeTranslation(0, 26.8, 14.9), goldCol, [[bSpine, 1]]);
  buckleGeo.dispose();

  // Blue circular mission patch on left chest + gold emblem on right chest
  const patchGeo = new THREE.CylinderGeometry(1.9, 1.9, 0.55, 18);
  const patchMat = new THREE.Matrix4()
    .makeTranslation(6.4, 46.8, 14.4)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI * 0.45))
    .multiply(new THREE.Matrix4().makeRotationZ(-0.22));
  addPrimitiveToBuilder(b, patchGeo, patchMat, nasaBlue, [[bChest, 1]]);

  const badgeMat = new THREE.Matrix4()
    .makeTranslation(-5.8, 46.8, 14.1)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI * 0.45))
    .multiply(new THREE.Matrix4().makeRotationZ(0.22))
    .multiply(new THREE.Matrix4().makeScale(0.75, 0.85, 0.75));
  addPrimitiveToBuilder(b, patchGeo, badgeMat, patchCream, [[bChest, 1]]);
  patchGeo.dispose();

  return finalizeRawBuilder(b, true);
}

/**
 * Generates synchronized proportion + facial GLTF Shape Keys (`morphAttributes.position`)
 * on ANY sibling SkinnedMesh sharing the exact olgapose1 local coordinate space.
 * Zero bone mutation!
 */
function attachSofiaShapeKeys(
  geo: THREE.BufferGeometry,
  morphNames: ReadonlyArray<keyof SofiaProxyMorphs>,
  isHair = false,
): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const count = pos.count;
  const targets: THREE.BufferAttribute[] = [];

  for (const name of morphNames) {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      let dx = 0;
      let dy = 0;
      let dz = 0;
      const ax = Math.abs(x);

      switch (name) {
        case 'height_compact': {
          // Gentle vertical compactness (keeping feet firmly grounded at Y=-89.1!)
          const t = clamp01((y + 89.1) / 178.0);
          dy -= t * 6.5;
          break;
        }
        case 'hips_curve': {
          const sigmaY = y > 8.5 ? 7.2 : 10.5;
          const v = Math.exp(-0.5 * Math.pow((y - 7.5) / sigmaY, 2));
          const sideMask = smoothstep(1.6, 12.0, ax);
          const waistIn = Math.exp(-0.5 * Math.pow((y - 26.0) / 6.2, 2)) * Math.min(1, ax / 12.0);
          dx += Math.sign(x) * (v * sideMask * 2.15 - waistIn * 0.85);
          break;
        }
        case 'glutes_volume': {
          const v = Math.exp(-0.5 * Math.pow((y - 4.5) / 7.8, 2));
          const back = smoothstep(-0.5, -9.5, z);
          const cheek = 0.58 + 0.42 * Math.exp(-0.5 * Math.pow((ax - 7.8) / 5.5, 2));
          const g = v * back * cheek;
          dz -= g * 2.9;
          dy += g * 0.55;
          dx += Math.sign(x) * g * 0.42;
          break;
        }
        case 'torso_short': {
          // Pure vertex-space torso compression pulling upper body softly closer to hips (NO bone scaling!)
          const t = smoothstep(12.0, 62.0, y);
          dy -= t * 4.2;
          break;
        }
        case 'torso_width': {
          const env = smoothstep(16.0, 32.0, y) * (1 - smoothstep(52.0, 63.0, y));
          const armMask = smoothstep(15.0, 21.0, ax);
          dx += x * env * (1 - armMask) * 0.095 + Math.sign(x) * armMask * env * 1.15;
          dz += (z - 2.0) * env * (1 - armMask) * 0.05;
          break;
        }
        case 'head_round': {
          const mask = smoothstep(64.5, 71.0, y) * (isHair ? 1.0 : smoothstep(64.5, 70.0, y));
          const cx = 0;
          const cy = 76.5;
          const cz = 6.2;
          dx += (x - cx) * 0.11 * mask;
          dy += (y - cy) * -0.055 * mask;
          dz += (z - cz) * 0.03 * mask;
          break;
        }
        case 'blink_L': {
          if (!isHair && x > 0.8 && x < 5.6 && y > 75.5 && y < 78.2 && z > 13.0) {
            const w = Math.exp(-0.5 * (Math.pow((x - 3.07) / 1.55, 2) + Math.pow((y - 76.6) / 0.85, 2)));
            dy -= w * 1.55;
            dz += w * 0.25;
          }
          break;
        }
        case 'blink_R': {
          if (!isHair && x < -0.8 && x > -5.6 && y > 75.5 && y < 78.2 && z > 13.0) {
            const w = Math.exp(-0.5 * (Math.pow((x + 3.07) / 1.55, 2) + Math.pow((y - 76.6) / 0.85, 2)));
            dy -= w * 1.55;
            dz += w * 0.25;
          }
          break;
        }
        case 'smile_soft': {
          if (!isHair && y > 67.2 && y < 74.2 && z > 13.5 && ax < 6.0) {
            const corner = Math.exp(-0.5 * (Math.pow((ax - 2.35) / 1.35, 2) + Math.pow((y - 69.3) / 1.2, 2)));
            const cheekLift = Math.exp(-0.5 * (Math.pow((ax - 4.1) / 2.2, 2) + Math.pow((y - 72.3) / 1.8, 2)));
            dy += corner * 0.72 + cheekLift * 0.42;
            dx += Math.sign(x) * corner * 0.42;
            dz += cheekLift * 0.32;
          }
          break;
        }
        case 'mouth_open': {
          if (!isHair && y > 65.5 && y < 69.7 && z > 12.2 && ax < 3.6) {
            const w = Math.exp(-0.5 * Math.pow(ax / 2.1, 2)) * (1 - smoothstep(69.1, 69.6, y));
            dy -= w * 1.65;
            dz -= w * 0.42;
          }
          break;
        }
        case 'brows_warm': {
          if (!isHair && y > 76.8 && y < 80.5 && z > 13.8 && ax < 5.5) {
            const w = Math.exp(-0.5 * (Math.pow((ax - 1.7) / 1.8, 2) + Math.pow((y - 78.2) / 1.1, 2)));
            dy += w * 0.65;
          }
          break;
        }
      }

      arr[i * 3] = x + dx;
      arr[i * 3 + 1] = y + dy;
      arr[i * 3 + 2] = z + dz;
    }

    const attr = new THREE.BufferAttribute(arr, 3);
    attr.name = name;
    targets.push(attr);
  }

  geo.morphAttributes.position = targets;
  geo.morphTargetsRelative = false;
}

/**
 * Helper to instantiate a modular sibling SkinnedMesh bound to the EXACT original olgapose1 skeleton
 * and bindMatrix so Mixamo retargeting remains 100% intact (81/81 bones untouched!).
 */
function createSiblingSkinnedMesh(
  name: string,
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  sourceMesh: THREE.SkinnedMesh,
): THREE.SkinnedMesh {
  const m = new THREE.SkinnedMesh(geo, material);
  m.name = name;
  m.castShadow = true;
  m.receiveShadow = true;
  m.frustumCulled = false;
  m.position.copy(sourceMesh.position);
  m.quaternion.copy(sourceMesh.quaternion);
  m.scale.copy(sourceMesh.scale);
  sourceMesh.parent!.add(m);
  m.bind(sourceMesh.skeleton, sourceMesh.bindMatrix.clone());
  if (geo.morphAttributes.position?.length) {
    m.updateMorphTargets();
    geo.morphAttributes.position.forEach((attr, idx) => {
      if (attr.name && m.morphTargetDictionary) {
        m.morphTargetDictionary[attr.name] = idx;
      }
    });
  }
  return m;
}

/**
 * Transforms `olgapose1.fbx` IN PLACE into a clean, stylized, modular Sofia proxy matching the
 * 3 attached reference turnarounds while strictly preserving ALL 81 armature bones, names, rest
 * poses, and Mixamo animation compatibility.
 */
export function buildSofiaFromOlgaProxy(
  modelScene: THREE.Group,
  maxAnisotropy: number,
): SofiaProxyHandle {
  const disposables: Array<{ dispose: () => void }> = [];

  // 1) Remove rigid military prop subtrees (pistol, knife, tactical goggles)
  ['pistolS', 'knife', 'goggles', 'gogglesfront'].forEach((propName) => {
    const obj = modelScene.getObjectByName(propName);
    if (!obj) return;
    obj.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry?.dispose();
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach((m) => m?.dispose?.());
      }
    });
    obj.removeFromParent();
  });

  modelScene.updateMatrixWorld(true);

  const srcMesh = modelScene.getObjectByName('mesh') as THREE.SkinnedMesh | undefined;
  if (!srcMesh || !srcMesh.skeleton) {
    throw new Error('olgapose1.fbx no contiene el SkinnedMesh principal "mesh".');
  }

  const skeleton = srcMesh.skeleton;
  const boneNames = skeleton.bones.map((b) => b.name);
  const findBoneIdx = (name: string) => {
    const exact = boneNames.findIndex((bn) => bn.toLowerCase() === name.toLowerCase());
    return exact >= 0 ? exact : 0;
  };

  // 2) Connected-component separation of all 46 islands inside the single fused "mesh"
  const srcGeo = srcMesh.geometry;
  const pos = srcGeo.getAttribute('position') as THREE.BufferAttribute;
  const sIdx = srcGeo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const triCount = Math.floor(pos.count / 3);

  const vertKey = new Map<string, number>();
  const vId = new Int32Array(pos.count);
  let uniq = 0;
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`;
    let id = vertKey.get(k);
    if (id === undefined) {
      id = uniq++;
      vertKey.set(k, id);
    }
    vId[i] = id;
  }
  const uf = new Int32Array(uniq);
  for (let i = 0; i < uniq; i++) uf[i] = i;
  const find = (x: number): number => {
    while (uf[x] !== x) {
      uf[x] = uf[uf[x]];
      x = uf[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) uf[ra] = rb;
  };
  for (let t = 0; t < triCount; t++) {
    union(vId[t * 3], vId[t * 3 + 1]);
    union(vId[t * 3 + 1], vId[t * 3 + 2]);
  }

  interface IslandStats {
    root: number;
    tris: number[];
    domBone: string;
    minY: number;
    maxY: number;
    boneCounts: Map<string, number>;
  }
  const islands = new Map<number, IslandStats>();
  for (let t = 0; t < triCount; t++) {
    const r = find(vId[t * 3]);
    let st = islands.get(r);
    if (!st) {
      st = { root: r, tris: [], domBone: '', minY: Infinity, maxY: -Infinity, boneCounts: new Map() };
      islands.set(r, st);
    }
    st.tris.push(t);
    for (let k = 0; k < 3; k++) {
      const i = t * 3 + k;
      const y = pos.getY(i);
      if (y < st.minY) st.minY = y;
      if (y > st.maxY) st.maxY = y;
      const bn = boneNames[sIdx.getComponent(i, 0)] ?? '';
      st.boneCounts.set(bn, (st.boneCounts.get(bn) ?? 0) + 1);
    }
  }

  let bodyRoot = -1;
  let maxTris = -1;
  for (const st of islands.values()) {
    let topBone = '';
    let topCnt = -1;
    for (const [bn, cnt] of st.boneCounts.entries()) {
      if (cnt > topCnt) {
        topCnt = cnt;
        topBone = bn;
      }
    }
    st.domBone = topBone;
    if (st.tris.length > maxTris) {
      maxTris = st.tris.length;
      bodyRoot = st.root;
    }
  }

  const bodyTris: number[] = [];
  const eyeTris: number[] = [];
  const lashTris: number[] = [];
  const teethTris: number[] = [];
  let removedTacticalTris = 0;

  for (const st of islands.values()) {
    if (st.root === bodyRoot) {
      bodyTris.push(...st.tris);
    } else if (st.domBone === 'L_eye' || st.domBone === 'R_eye') {
      eyeTris.push(...st.tris);
    } else if (st.domBone === 'jaw' || (st.domBone === 'head' && st.minY >= 68.3 && st.maxY <= 70.6)) {
      teethTris.push(...st.tris);
    } else if (st.domBone === 'head' && st.tris.length === 32 && st.minY >= 76.2 && st.maxY <= 78.4) {
      lashTris.push(...st.tris);
    } else {
      // Tactical vest, belt, buckles, pouches, knee pad, shoulder pad, holsters, straps, old ponytail/mohawk
      removedTacticalTris += st.tris.length;
    }
  }

  // 3) Build clean `body_base` geometry & apply barefoot / soft-cartoon vertex sculpt (ZERO bone edits!)
  const bodyGeo = buildSubsetGeometry(srcGeo, bodyTris);

  // Melt harsh tactical plating ridges & bulky boot cuffs via selective Laplacian smoothing
  smoothWeldedPositions(
    bodyGeo,
    (x, y, z) => {
      // Preserve crisp face features (eyes, nose, lips) and fingertips!
      if (y > 65.5 && y < 82.0 && z > 11.5) return 0.1;
      if (Math.abs(x) > 47.0) return 0.12;
      // Stronger smoothing on boot cuffs/calves & torso armor ridges
      if (y < -64.0) return 0.48;
      if (y > -10.0 && y < 60.0) return 0.36;
      return 0.24;
    },
    3,
  );

  // Sculpt balanced reference proportions directly in vertex space (NO bone moves!)
  const bPos = bodyGeo.getAttribute('position') as THREE.BufferAttribute;
  const bCol = new Float32Array(bPos.count * 3);
  const skinBase = new THREE.Color('#f6d2ba');
  const skinWarm = new THREE.Color('#ecad99');
  const skinShadow = new THREE.Color('#e3a792');
  const nailTone = new THREE.Color('#f3bdc0');
  const tmpC = new THREE.Color();

  for (let i = 0; i < bPos.count; i++) {
    let x = bPos.getX(i);
    let y = bPos.getY(i);
    let z = bPos.getZ(i);
    const ax = Math.abs(x);

    // Taper bulky tactical boot cuffs down into graceful barefoot ankles & soft forefoot
    if (y < -62.0) {
      const side = Math.sign(x) || 1;
      const legCenterX = side * 15.6;
      const ankleEnv = Math.exp(-0.5 * Math.pow((y + 73.5) / 5.2, 2));
      x = legCenterX + (x - legCenterX) * (1 - 0.16 * ankleEnv);
      z = -11.4 + (z + 11.4) * (1 - 0.14 * ankleEnv);
      // Soften blocky boot toe cap slightly
      if (y < -82.0 && z > -2.0) {
        const toeMask = smoothstep(-2.0, 4.5, z) * smoothstep(-82.0, -88.5, y);
        y -= toeMask * 0.65;
        x = legCenterX + (x - legCenterX) * (1 - 0.08 * toeMask);
      }
    }

    // Softer sloped shoulders (less military square!)
    if (y > 50.0 && y < 62.0 && ax > 10.0 && ax < 24.0) {
      const shMask = smoothstep(10.0, 18.0, ax) * (1 - smoothstep(20.0, 25.0, ax)) * smoothstep(50.0, 56.5, y);
      y -= shMask * 1.15;
    }

    // Default harmonious waist -> hip -> fuller thigh curve matching References #1 & #2
    if (y > -30.0 && y < 34.0 && ax < 23.0) {
      const waist = Math.exp(-0.5 * Math.pow((y - 25.5) / 6.0, 2)) * Math.min(1, ax / 12.0);
      const hip = Math.exp(-0.5 * Math.pow((y - 6.5) / 8.8, 2)) * smoothstep(1.8, 12.5, ax);
      const thigh = Math.exp(-0.5 * Math.pow((y + 11.0) / 11.5, 2)) * smoothstep(2.0, 13.0, ax);
      x += Math.sign(x) * (-waist * 0.9 + hip * 1.35 + thigh * 0.85);
      // Soft rounded glutes
      if (z < -0.5) {
        const glute = Math.exp(-0.5 * Math.pow((y - 4.0) / 7.5, 2)) * smoothstep(-0.5, -10.0, z);
        const cheek = 0.56 + 0.44 * Math.exp(-0.5 * Math.pow((ax - 7.8) / 5.5, 2));
        z -= glute * cheek * 1.85;
      }
    }

    // Softer, slightly rounder head cheeks & jawline (matches Reference #2 3D turnaround face!)
    if (y > 64.8 && y < 88.5) {
      const mask = smoothstep(64.8, 70.5, y);
      const cheekRound = Math.exp(-0.5 * Math.pow((y - 73.2) / 4.5, 2)) * smoothstep(1.5, 8.0, ax);
      x += Math.sign(x) * cheekRound * 0.55;
      y = 76.2 + (y - 76.2) * (1 - 0.03 * mask);
    }

    bPos.setXYZ(i, x, y, z);

    // Clean warm peach soft-cartoon vertex colors (NO tactical armor bleed!)
    tmpC.copy(skinBase);
    // Gentle warm shading beneath chin/neck and inner thighs
    const underChin = Math.exp(-0.5 * Math.pow((y - 63.0) / 3.5, 2)) * smoothstep(1.0, 9.0, z);
    tmpC.lerp(skinShadow, underChin * 0.28);
    const innerThigh = Math.exp(-0.5 * Math.pow((y + 8.0) / 14.0, 2)) * (1 - smoothstep(1.0, 6.0, ax));
    tmpC.lerp(skinWarm, innerThigh * 0.22);
    // Faint warm blush at hands/feet
    const footBlush = smoothstep(-76.0, -88.0, y);
    tmpC.lerp(nailTone, footBlush * 0.22);
    const handBlush = smoothstep(48.0, 60.0, ax);
    tmpC.lerp(nailTone, handBlush * 0.16);
    bCol[i * 3] = tmpC.r;
    bCol[i * 3 + 1] = tmpC.g;
    bCol[i * 3 + 2] = tmpC.b;
  }
  bPos.needsUpdate = true;
  bodyGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
  bodyGeo.computeVertexNormals();
  bodyGeo.computeBoundingBox();
  bodyGeo.computeBoundingSphere();

  // Shared Firewatch rim + Golden Hour Glow + living face uniforms
  const faceUniforms = {
    uBrowsWarm: { value: SOFIA_PROXY_DEFAULT_MORPHS.brows_warm },
    uSmileSoft: { value: SOFIA_PROXY_DEFAULT_MORPHS.smile_soft },
    uMouthOpen: { value: SOFIA_PROXY_DEFAULT_MORPHS.mouth_open },
  };
  const { uniforms: rimUniforms, material: _dummy } = createFirewatchStylizedMaterial({ color: '#ffffff' });
  _dummy.dispose();

  const bodyMat = createSofiaBodyMaterial(rimUniforms, faceUniforms);
  disposables.push(bodyGeo, bodyMat);

  // Create `body_base` sibling SkinnedMesh
  attachSofiaShapeKeys(bodyGeo, SOFIA_PROXY_MORPH_NAMES, false);
  const bodyBase = createSiblingSkinnedMesh('body_base', bodyGeo, bodyMat, srcMesh);

  // 4) Expressive dark-brown stylized eyeballs (`eyes_base`)
  let eyesBase: THREE.SkinnedMesh | null = null;
  if (eyeTris.length > 0) {
    const eyeGeo = buildSubsetGeometry(srcGeo, eyeTris);
    const ePos = eyeGeo.getAttribute('position') as THREE.BufferAttribute;
    const eUv = eyeGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < ePos.count; i++) {
      const x = ePos.getX(i);
      const y = ePos.getY(i);
      const cx = x >= 0 ? 3.07 : -3.07;
      const cy = 76.03;
      // Map crisp frontal iris right onto the visible front of Olga's eye spheres!
      eUv.setXY(i, 0.5 + (x - cx) / 3.0, 0.5 + (y - cy) / 3.0);
    }
    eUv.needsUpdate = true;
    const eyeTex = createStylizedEyeTexture(maxAnisotropy);
    const eyeMat = new THREE.MeshStandardMaterial({
      map: eyeTex,
      roughness: 0.14,
      metalness: 0.0,
      emissive: new THREE.Color('#2a150a'),
      emissiveIntensity: 0.12,
    });
    if (eyeTex) disposables.push(eyeTex);
    disposables.push(eyeGeo, eyeMat);
    eyesBase = createSiblingSkinnedMesh('eyes_base', eyeGeo, eyeMat, srcMesh);
  }

  // 5) Dark velvety eyelashes (`lashes_base`)
  let lashesBase: THREE.SkinnedMesh | null = null;
  if (lashTris.length > 0) {
    const lashGeo = buildSubsetGeometry(srcGeo, lashTris);
    attachSofiaShapeKeys(lashGeo, SOFIA_PROXY_MORPH_NAMES, false);
    const lashMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#160d0b'),
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    disposables.push(lashGeo, lashMat);
    lashesBase = createSiblingSkinnedMesh('lashes_base', lashGeo, lashMat, srcMesh);
  }

  // 6) Soft ivory teeth (`teeth_base`, hidden nicely behind lips unless mouth opens)
  let teethBase: THREE.SkinnedMesh | null = null;
  if (teethTris.length > 0) {
    const teethGeo = buildSubsetGeometry(srcGeo, teethTris);
    const teethMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f7efe9'),
      roughness: 0.35,
      metalness: 0.0,
    });
    disposables.push(teethGeo, teethMat);
    teethBase = createSiblingSkinnedMesh('teeth_base', teethGeo, teethMat, srcMesh);
  }

  // 7) Stylized long straight dark-espresso hair with wispy parted bangs (`hair_main`)
  const hairGeo = buildSofiaHairGeometry(findBoneIdx);
  attachSofiaShapeKeys(hairGeo, SOFIA_PROXY_MORPH_NAMES, true);
  const hairTex = createStylizedHairTexture(maxAnisotropy);
  const { material: hairMat } = createFirewatchStylizedMaterial(
    {
      color: '#ffffff',
      map: hairTex,
      roughness: 0.42,
      metalness: 0.06,
      rimStrength: 0.58,
      rimPower: 2.3,
      shadowTint: '#5e3c36',
      side: THREE.DoubleSide,
    },
    rimUniforms,
  );
  hairMat.vertexColors = true;
  if (hairTex) disposables.push(hairTex);
  disposables.push(hairGeo, hairMat);
  const hairMain = createSiblingSkinnedMesh('hair_main', hairGeo, hairMat, srcMesh);

  // 8) Round/oval translucent pastel-pink glasses (`glasses_pink` + `glasses_lenses`)
  const bHead = findBoneIdx('head');
  const { frameGeo, lensGeo } = buildSofiaGlassesGeometries(bHead);
  attachSofiaShapeKeys(frameGeo, SOFIA_PROXY_MORPH_NAMES, true);
  attachSofiaShapeKeys(lensGeo, SOFIA_PROXY_MORPH_NAMES, true);

  const frameMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f4a4be'),
    roughness: 0.25,
    metalness: 0.14,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fff5f8'),
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  disposables.push(frameGeo, lensGeo, frameMat, lensMat);
  const glassesPink = createSiblingSkinnedMesh('glasses_pink', frameGeo, frameMat, srcMesh);
  const glassesLenses = createSiblingSkinnedMesh('glasses_lenses', lensGeo, lensMat, srcMesh);

  // 9) Small dangling gold post + coral-pink bead earrings (`earrings_pink`)
  const earringsGeo = buildSofiaEarringsGeometry(bHead);
  attachSofiaShapeKeys(earringsGeo, SOFIA_PROXY_MORPH_NAMES, true);
  const earringsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.26,
    metalness: 0.32,
  });
  disposables.push(earringsGeo, earringsMat);
  const earringsPink = createSiblingSkinnedMesh('earrings_pink', earringsGeo, earringsMat, srcMesh);

  // 10) Outfit A: Pastel-pink sports crop top + fitted shorts (`outfit_pastel`, References #1 & #2)
  const pastelBase = new THREE.Color('#ecb2c5');
  const pastelTrim = new THREE.Color('#d27f9d');
  let pastelGeo = buildConformalGarmentGeometry(
    bodyGeo,
    (cx, cy, _cz) => {
      const ax = Math.abs(cx);
      // Crop top band (clean chest/upper back, excluding arms!)
      const isTop = cy >= 33.5 && cy <= 46.8 && ax < 14.5;
      // Fitted shorts (waist down past upper thighs)
      const isShorts = cy >= -7.8 && cy <= 16.5 && ax < 23.0;
      return isTop || isShorts;
    },
    () => 0.46,
    (_x, y, _z, out) => {
      const isHem =
        (y >= 33.5 && y <= 36.4) ||
        (y >= 44.8 && y <= 46.8) ||
        (y >= 13.8 && y <= 16.5) ||
        (y >= -7.8 && y <= -5.8);
      out.copy(isHem ? pastelTrim : pastelBase);
    },
  );
  pastelGeo = addPastelStraps(
    pastelGeo,
    findBoneIdx('chest'),
    findBoneIdx('L_shoulder'),
    findBoneIdx('R_shoulder'),
    pastelTrim,
  );
  attachSofiaShapeKeys(pastelGeo, SOFIA_PROXY_MORPH_NAMES, false);
  const pastelTex = createPastelKnitTexture('#ffffff', '#d07d9b', maxAnisotropy);
  const { material: pastelMat } = createFirewatchStylizedMaterial(
    {
      color: '#ffffff',
      map: pastelTex,
      roughness: 0.72,
      metalness: 0.0,
      rimStrength: 0.46,
      shadowTint: '#c98298',
      side: THREE.DoubleSide,
    },
    rimUniforms,
  );
  pastelMat.vertexColors = true;
  if (pastelTex) disposables.push(pastelTex);
  disposables.push(pastelGeo, pastelMat);
  const outfitPastel = createSiblingSkinnedMesh('outfit_pastel', pastelGeo, pastelMat, srcMesh);

  // 11) Outfit B: Pink Retro-NASA Flight Suit + White Boots + Scarf (`outfit_nasa`, Reference #3!)
  const suitPink = new THREE.Color('#e38aa5');
  const suitRib = new THREE.Color('#c86b89');
  const bootWhite = new THREE.Color('#eee9e4');
  const bootSole = new THREE.Color('#c9bbb3');

  const nasaGeo = buildConformalGarmentGeometry(
    bodyGeo,
    (cx, cy, _cz) => {
      const ax = Math.abs(cx);
      // Full jumpsuit from ankle cuffs to neck, wrists to shoulders (leaves bare hands & head!)
      if (cy >= -66.0 && cy <= 58.2 && ax < 47.0) return true;
      return false;
    },
    () => 0.56,
    (x, y, _z, out) => {
      const ax = Math.abs(x);
      const isPad =
        (cyIn(y, 50, 56) && ax > 13 && ax < 22) || // shoulder ribbed pads
        (cyIn(y, -39, -28) && ax < 22) || // knee pads
        (cyIn(y, 29, 36) && ax > 27 && ax < 37) || // elbow pads
        (cyIn(y, -66, -63)) || // ankle cuff trim
        (ax > 43 && ax < 47); // wrist cuffs
      out.copy(isPad ? suitRib : suitPink);
    },
  );
  attachSofiaShapeKeys(nasaGeo, SOFIA_PROXY_MORPH_NAMES, false);
  const { material: nasaMat } = createFirewatchStylizedMaterial(
    {
      color: '#ffffff',
      map: pastelTex,
      roughness: 0.62,
      metalness: 0.04,
      rimStrength: 0.5,
      shadowTint: '#a65a73',
      side: THREE.DoubleSide,
    },
    rimUniforms,
  );
  nasaMat.vertexColors = true;
  disposables.push(nasaGeo, nasaMat);
  const outfitNasa = createSiblingSkinnedMesh('outfit_nasa', nasaGeo, nasaMat, srcMesh);

  const nasaBootsGeo = buildConformalGarmentGeometry(
    bodyGeo,
    (_cx, cy, _cz) => cy < -65.0,
    (_x, y) => (y < -82.0 ? 1.05 : 0.92),
    (_x, y, _z, out) => {
      out.copy(y < -84.0 ? bootSole : bootWhite);
    },
  );
  attachSofiaShapeKeys(nasaBootsGeo, SOFIA_PROXY_MORPH_NAMES, false);
  const { material: nasaBootsMat } = createFirewatchStylizedMaterial(
    {
      color: '#ffffff',
      roughness: 0.52,
      metalness: 0.04,
      rimStrength: 0.35,
      shadowTint: '#b8a89e',
      side: THREE.DoubleSide,
    },
    rimUniforms,
  );
  nasaBootsMat.vertexColors = true;
  disposables.push(nasaBootsGeo, nasaBootsMat);
  const outfitNasaBoots = createSiblingSkinnedMesh('outfit_nasa_boots', nasaBootsGeo, nasaBootsMat, srcMesh);

  const nasaDetailsGeo = buildNasaDetailsGeometry(
    findBoneIdx('chest'),
    findBoneIdx('spine'),
    findBoneIdx('neck'),
  );
  attachSofiaShapeKeys(nasaDetailsGeo, SOFIA_PROXY_MORPH_NAMES, false);
  const nasaDetailsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.14,
  });
  disposables.push(nasaDetailsGeo, nasaDetailsMat);
  const outfitNasaDetails = createSiblingSkinnedMesh('outfit_nasa_details', nasaDetailsGeo, nasaDetailsMat, srcMesh);

  // 12) Remove original fused tactical mesh (keeping skeleton & armature bones 100% untouched!)
  srcMesh.geometry?.dispose();
  const origMats = Array.isArray(srcMesh.material) ? srcMesh.material : [srcMesh.material];
  origMats.forEach((m) => m?.dispose?.());
  srcMesh.removeFromParent();

  // Synchronized sibling SkinnedMesh list for shape keys
  const morphMeshes: THREE.SkinnedMesh[] = [
    bodyBase,
    hairMain,
    glassesPink,
    glassesLenses,
    earringsPink,
    outfitPastel,
    outfitNasa,
    outfitNasaBoots,
    outfitNasaDetails,
  ];
  if (lashesBase) morphMeshes.push(lashesBase);

  const setMorph = (name: keyof SofiaProxyMorphs, rawVal: number) => {
    const val = clamp01(rawVal);
    if (name === 'brows_warm') faceUniforms.uBrowsWarm.value = val;
    if (name === 'smile_soft') faceUniforms.uSmileSoft.value = val;
    if (name === 'mouth_open') faceUniforms.uMouthOpen.value = val;

    for (const m of morphMeshes) {
      const idx = m.morphTargetDictionary?.[name];
      if (idx !== undefined && m.morphTargetInfluences) {
        m.morphTargetInfluences[idx] = val;
      }
    }
  };

  // Apply default balanced proportions matching references
  for (const key of SOFIA_PROXY_MORPH_NAMES) {
    setMorph(key, SOFIA_PROXY_DEFAULT_MORPHS[key]);
  }

  const setOutfit = (outfit: SofiaProxyOutfitId) => {
    outfitPastel.visible = outfit === 'pastel';
    const isNasa = outfit === 'nasa';
    outfitNasa.visible = isNasa;
    outfitNasaBoots.visible = isNasa;
    outfitNasaDetails.visible = isNasa;
  };
  setOutfit('pastel');

  const setAccessories = (opts: { glasses?: boolean; earrings?: boolean; hair?: boolean }) => {
    if (opts.glasses !== undefined) {
      glassesPink.visible = opts.glasses;
      glassesLenses.visible = opts.glasses;
    }
    if (opts.earrings !== undefined) {
      earringsPink.visible = opts.earrings;
    }
    if (opts.hair !== undefined) {
      hairMain.visible = opts.hair;
    }
  };

  // Organic living blink + subtle smile boost on camera closeness + subtle ponytail sway
  const ponyBones = ['ponytail2', 'ponytail3', 'ponytail4', 'ponytail5']
    .map((n) => skeleton.bones.find((bn) => bn.name === n))
    .filter((bn): bn is THREE.Bone => Boolean(bn));
  const ponyRestQuats = ponyBones.map((bn) => bn.quaternion.clone());
  const tmpEuler = new THREE.Euler();
  const tmpQ = new THREE.Quaternion();

  let blinkTimer = 2.6;
  let blinkProgress = -1;
  let userSmileBase = SOFIA_PROXY_DEFAULT_MORPHS.smile_soft;

  const update = (dt: number, elapsed: number, closenessWeight = 0) => {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

    // Periodic gentle blink
    blinkTimer -= safeDt;
    if (blinkTimer <= 0 && blinkProgress < 0) {
      blinkProgress = 0;
      blinkTimer = 3.2 + Math.random() * 2.4;
    }
    let blinkVal = 0;
    if (blinkProgress >= 0) {
      blinkProgress += safeDt / 0.16;
      if (blinkProgress >= 1) {
        blinkProgress = -1;
        blinkVal = 0;
      } else {
        blinkVal = Math.sin(blinkProgress * Math.PI);
      }
    }
    setMorph('blink_L', blinkVal);
    setMorph('blink_R', blinkVal);

    // Warm living presence smile (gentle breathing boost when camera draws closer)
    const liveSmile = clamp01(userSmileBase + Math.sin(elapsed * 0.72) * 0.05 + closenessWeight * 0.24);
    faceUniforms.uSmileSoft.value = liveSmile;
    for (const m of morphMeshes) {
      const idx = m.morphTargetDictionary?.['smile_soft'];
      if (idx !== undefined && m.morphTargetInfluences) {
        m.morphTargetInfluences[idx] = liveSmile;
      }
    }

    // Subtle secondary hair breeze sway via existing ponytail bones (additive only, never modifies rest pose!)
    for (let i = 0; i < ponyBones.length; i++) {
      const amp = 0.018 + i * 0.01;
      tmpEuler.set(
        Math.sin(elapsed * 1.35 + i * 0.55) * amp,
        0,
        Math.cos(elapsed * 1.05 + i * 0.65) * amp * 0.9,
      );
      tmpQ.setFromEuler(tmpEuler);
      ponyBones[i].quaternion.copy(ponyRestQuats[i]).multiply(tmpQ);
    }
  };

  // Wrapper setMorph so user slider updates base smile cleanly
  const publicSetMorph = (name: keyof SofiaProxyMorphs, rawVal: number) => {
    if (name === 'smile_soft') userSmileBase = clamp01(rawVal);
    setMorph(name, rawVal);
  };

  // Calculate total triangle count across all modular sibling meshes
  let totalTris = 0;
  const allParts = [
    bodyBase, eyesBase, lashesBase, teethBase, hairMain,
    glassesPink, glassesLenses, earringsPink, outfitPastel,
    outfitNasa, outfitNasaBoots, outfitNasaDetails,
  ];
  for (const p of allParts) {
    if (!p) continue;
    const pPos = p.geometry.getAttribute('position');
    totalTris += Math.round(pPos.count / 3);
  }

  return {
    rimUniforms,
    faceUniforms,
    parts: {
      bodyBase,
      eyesBase,
      lashesBase,
      teethBase,
      hairMain,
      glassesPink,
      glassesLenses,
      earringsPink,
      outfitPastel,
      outfitNasa,
      outfitNasaBoots,
      outfitNasaDetails,
    },
    removedTacticalTris,
    totalTris,
    boneCount: skeleton.bones.length,
    setOutfit,
    setAccessories,
    setMorph: publicSetMorph,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function cyIn(y: number, a: number, b: number): boolean {
  return y >= a && y <= b;
}
