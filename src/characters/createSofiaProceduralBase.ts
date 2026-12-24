import * as THREE from 'three';
import { LoadedGLBResult } from '../engine/loaders';
import { SOFIA_DEFAULT_MORPHS, SOFIA_MORPH_NAMES, SOFIA_PALETTE, SOFIA_SPRING_BONES } from './sofiaConfig';
import { createFirewatchStylizedMaterial, FirewatchRimUniforms } from './sofiaStylizedMaterial';
import { SofiaMorphPreset, SofiaOutfitId } from './types';

interface LoftRing {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
  frontBoost?: number; // extra +Z bulge on front (cos>0)
  backBoost?: number;  // extra -Z bulge on back (cos<0)
  bustSplit?: number;  // soft double-contour on chest front
  waistPinch?: number;
  boneWeights: Array<[number, number]>;
}

interface RawPart {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  skinIndices: number[];
  skinWeights: number[];
}

export interface SofiaProceduralHandle {
  loaded: LoadedGLBResult;
  rimUniforms: FirewatchRimUniforms;
  setOutfit: (outfit: SofiaOutfitId) => void;
  setMorph: (name: keyof SofiaMorphPreset, value: number) => void;
  setAccessories: (opts: { glasses?: boolean; earrings?: boolean }) => void;
  update: (dt: number, elapsed: number, closenessWeight?: number) => void;
  dispose: () => void;
}

const _tmpV = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpQ = new THREE.Quaternion();
const _tmpQ2 = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function normalizeWeights(pairs: Array<[number, number]>): [number, number, number, number, number, number, number, number] {
  const merged = new Map<number, number>();
  for (const [bi, w] of pairs) {
    if (w <= 1e-5) continue;
    merged.set(bi, (merged.get(bi) ?? 0) + w);
  }
  const sorted = Array.from(merged.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = sorted.reduce((acc, p) => acc + p[1], 0) || 1;
  const idx = [0, 0, 0, 0];
  const wgt = [0, 0, 0, 0];
  sorted.forEach(([bi, w], i) => {
    idx[i] = bi;
    wgt[i] = w / sum;
  });
  return [idx[0], idx[1], idx[2], idx[3], wgt[0], wgt[1], wgt[2], wgt[3]];
}

function mergeRawParts(parts: RawPart[]): THREE.BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const p of parts) {
    vCount += p.positions.length / 3;
    iCount += p.indices.length;
  }

  const pos = new Float32Array(vCount * 3);
  const norm = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const sIdx = new Uint16Array(vCount * 4);
  const sWgt = new Float32Array(vCount * 4);
  const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);

  let vOff = 0;
  let iOff = 0;
  for (const p of parts) {
    pos.set(p.positions, vOff * 3);
    norm.set(p.normals, vOff * 3);
    uv.set(p.uvs, vOff * 2);
    sIdx.set(p.skinIndices, vOff * 4);
    sWgt.set(p.skinWeights, vOff * 4);
    for (let k = 0; k < p.indices.length; k++) {
      idx[iOff + k] = p.indices[k] + vOff;
    }
    vOff += p.positions.length / 3;
    iOff += p.indices.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sWgt, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function buildLoftPart(
  rings: LoftRing[],
  radialSegs: number,
  capBottom = true,
  capTop = true,
  axis: 'y' | 'x' = 'y',
  uvScaleU = 1,
): RawPart {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  const rowStride = radialSegs + 1;
  const rCount = rings.length;

  for (let r = 0; r < rCount; r++) {
    const ring = rings[r];
    const vCoord = rCount > 1 ? r / (rCount - 1) : 0;
    const nw = normalizeWeights(ring.boneWeights);

    for (let i = 0; i <= radialSegs; i++) {
      const uCoord = i / radialSegs;
      const theta = uCoord * Math.PI * 2;
      const s = Math.sin(theta);
      const c = Math.cos(theta);

      if (axis === 'y') {
        let zLocal = c * ring.rz;
        let xLocal = s * ring.rx;

        if (ring.frontBoost && c > 0) {
          zLocal += ring.frontBoost * Math.pow(c, 1.4);
        }
        if (ring.backBoost && c < 0) {
          zLocal -= ring.backBoost * Math.pow(-c, 1.5);
        }
        if (ring.bustSplit && c > 0.1) {
          const lobe = Math.sin(Math.min(Math.PI, Math.abs(s) * Math.PI * 1.15));
          const mound = Math.pow(Math.max(0, lobe), 1.35) * Math.pow(c, 1.2);
          zLocal += ring.bustSplit * (0.28 + 0.72 * mound);
        }
        if (ring.waistPinch && Math.abs(c) > 0.6) {
          zLocal *= 1 - ring.waistPinch * 0.08;
        }

        positions.push((ring.cx ?? 0) + xLocal, ring.y, (ring.cz ?? 0) + zLocal);
        normals.push(s, 0, c);
      } else {
        // Horizontal limb loft along X (ring.y stores X station, cx stores Y center)
        positions.push(ring.y, (ring.cx ?? 0) + s * ring.rx, (ring.cz ?? 0) + c * ring.rz);
        normals.push(0, s, c);
      }

      uvs.push(uCoord * uvScaleU, vCoord);
      skinIndices.push(nw[0], nw[1], nw[2], nw[3]);
      skinWeights.push(nw[4], nw[5], nw[6], nw[7]);
    }
  }

  for (let r = 0; r < rCount - 1; r++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = r * rowStride + i;
      const b = a + 1;
      const d = (r + 1) * rowStride + i;
      const c = d + 1;
      if (axis === 'y') {
        indices.push(a, b, d, b, c, d);
      } else {
        // X-axis direction reverses winding relative to Y
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  if (capBottom && rCount > 0) {
    const ring = rings[0];
    const nw = normalizeWeights(ring.boneWeights);
    const centerIdx = positions.length / 3;
    if (axis === 'y') {
      positions.push(ring.cx ?? 0, ring.y, ring.cz ?? 0);
      normals.push(0, -1, 0);
    } else {
      positions.push(ring.y, ring.cx ?? 0, ring.cz ?? 0);
      normals.push(-1, 0, 0);
    }
    uvs.push(0.5, 0);
    skinIndices.push(nw[0], nw[1], nw[2], nw[3]);
    skinWeights.push(nw[4], nw[5], nw[6], nw[7]);
    for (let i = 0; i < radialSegs; i++) {
      if (axis === 'y') indices.push(centerIdx, i + 1, i);
      else indices.push(centerIdx, i, i + 1);
    }
  }

  if (capTop && rCount > 0) {
    const ring = rings[rCount - 1];
    const nw = normalizeWeights(ring.boneWeights);
    const base = (rCount - 1) * rowStride;
    const centerIdx = positions.length / 3;
    if (axis === 'y') {
      positions.push(ring.cx ?? 0, ring.y, ring.cz ?? 0);
      normals.push(0, 1, 0);
    } else {
      positions.push(ring.y, ring.cx ?? 0, ring.cz ?? 0);
      normals.push(1, 0, 0);
    }
    uvs.push(0.5, 1);
    skinIndices.push(nw[0], nw[1], nw[2], nw[3]);
    skinWeights.push(nw[4], nw[5], nw[6], nw[7]);
    for (let i = 0; i < radialSegs; i++) {
      if (axis === 'y') indices.push(centerIdx, base + i, base + i + 1);
      else indices.push(centerIdx, base + i + 1, base + i);
    }
  }

  return { positions, normals, uvs, indices, skinIndices, skinWeights };
}

function geometryToRawPart(geo: THREE.BufferGeometry, boneWeights: Array<[number, number]>): RawPart {
  const src = geo.index ? geo : geo;
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const norm = (src.getAttribute('normal') as THREE.BufferAttribute | undefined);
  const uv = (src.getAttribute('uv') as THREE.BufferAttribute | undefined);
  const nw = normalizeWeights(boneWeights);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < pos.count; i++) {
    positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    normals.push(norm ? norm.getX(i) : 0, norm ? norm.getY(i) : 1, norm ? norm.getZ(i) : 0);
    uvs.push(uv ? uv.getX(i) : 0.5, uv ? uv.getY(i) : 0.5);
    skinIndices.push(nw[0], nw[1], nw[2], nw[3]);
    skinWeights.push(nw[4], nw[5], nw[6], nw[7]);
  }
  if (src.index) {
    for (let i = 0; i < src.index.count; i++) indices.push(src.index.getX(i));
  } else {
    for (let i = 0; i < pos.count; i++) indices.push(i);
  }
  geo.dispose();
  return { positions, normals, uvs, indices, skinIndices, skinWeights };
}

/**
 * Builds a stylized tapered hair ribbon lock along a 3D Catmull-Rom curve,
 * smoothly interpolating skin weights from rootBone to tipBone so spring bones bend gracefully.
 */
function buildHairRibbonPart(
  points: THREE.Vector3[],
  widthStart: number,
  widthEnd: number,
  thickness: number,
  rootBoneIdx: number,
  tipBoneIdx: number,
  segsLen = 10,
  segsWidth = 6,
): RawPart {
  const curve = new THREE.CatmullRomCurve3(points);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  const ringStride = segsWidth + 1;
  const upRef = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const fwd = new THREE.Vector3();

  for (let r = 0; r <= segsLen; r++) {
    const t = r / segsLen;
    const pt = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();

    // Compute radial outward normal from head/torso spine center so ribbon lies flat on the skull/back
    const radial = new THREE.Vector3(pt.x, Math.max(0, pt.y - 1.38) * 0.6, pt.z - 0.005);
    if (radial.lengthSq() < 1e-4) radial.set(0, 0, 1);
    radial.normalize();

    side.crossVectors(tangent, radial);
    if (side.lengthSq() < 1e-4) side.crossVectors(tangent, upRef);
    side.normalize();
    fwd.crossVectors(side, tangent).normalize();

    const tipProfile = Math.pow(1 - t, 0.55);
    const wHalf = THREE.MathUtils.lerp(widthStart, widthEnd, t) * 0.5;
    const thick = thickness * (0.45 + 0.55 * tipProfile);

    // Progressive spring weight from root to tip
    const tipW = smoothstep(0.08, 0.92, t);
    const nw = normalizeWeights([
      [rootBoneIdx, 1 - tipW],
      [tipBoneIdx, tipW],
    ]);

    for (let i = 0; i <= segsWidth; i++) {
      const u = i / segsWidth;
      const phi = u * Math.PI * 2;
      const cs = Math.cos(phi);
      const sn = Math.sin(phi);

      const x = pt.x + side.x * cs * wHalf + fwd.x * sn * thick;
      const y = pt.y + side.y * cs * wHalf + fwd.y * sn * thick;
      const z = pt.z + side.z * cs * wHalf + fwd.z * sn * thick;
      positions.push(x, y, z);

      const nx = side.x * cs + fwd.x * sn;
      const ny = side.y * cs + fwd.y * sn;
      const nz = side.z * cs + fwd.z * sn;
      normals.push(nx, ny, nz);
      uvs.push(u, t);
      skinIndices.push(nw[0], nw[1], nw[2], nw[3]);
      skinWeights.push(nw[4], nw[5], nw[6], nw[7]);
    }
  }

  for (let r = 0; r < segsLen; r++) {
    for (let i = 0; i < segsWidth; i++) {
      const a = r * ringStride + i;
      const b = a + 1;
      const d = (r + 1) * ringStride + i;
      const c = d + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  return { positions, normals, uvs, indices, skinIndices, skinWeights };
}

function createFaceCanvasTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Base warm fair skin gradient (soft KH / Kena / Zelda feel, zero pores)
  const skinGrad = ctx.createLinearGradient(0, 0, 0, size);
  skinGrad.addColorStop(0, '#f3ceba');
  skinGrad.addColorStop(0.55, SOFIA_PALETTE.skinBase);
  skinGrad.addColorStop(1, '#ecc2ad');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle top hair shadow on forehead
  const foreheadShadow = ctx.createLinearGradient(0, 0, 0, size * 0.28);
  foreheadShadow.addColorStop(0, 'rgba(65, 36, 30, 0.20)');
  foreheadShadow.addColorStop(1, 'rgba(65, 36, 30, 0.0)');
  ctx.fillStyle = foreheadShadow;
  ctx.fillRect(0, 0, size, size * 0.28);

  // Map head loft front UV: u=0 and u=1 correspond to +Z front center (seam is at back!).
  // We draw symmetrical facial features centered at u=0.0 (wrapped to both 0 and 1) by shifting helper.
  const drawMirrored = (fn: (cx: number) => void) => {
    fn(0);
    fn(size);
  };

  // NOTE: on our head loft, v=1 is crown (canvas y=0) and v=0 is chin (canvas y=size).
  const eyeY = size * 0.50;
  const eyeOffsetX = size * 0.072; // ~26 deg left/right of front center

  drawMirrored((baseX) => {
    // Soft rosy cheek blush
    [-1, 1].forEach((side) => {
      const bx = baseX + side * (size * 0.11);
      const by = size * 0.60;
      const blush = ctx.createRadialGradient(bx, by, 8, bx, by, 72);
      blush.addColorStop(0, 'rgba(238, 146, 152, 0.34)');
      blush.addColorStop(1, 'rgba(238, 146, 152, 0.0)');
      ctx.fillStyle = blush;
      ctx.beginPath();
      ctx.ellipse(bx, by, 78, 44, 0, 0, Math.PI * 2);
      ctx.fill();
    });

    // Subtle nose tip warmth
    const noseGrad = ctx.createRadialGradient(baseX, size * 0.625, 2, baseX, size * 0.625, 26);
    noseGrad.addColorStop(0, 'rgba(222, 140, 128, 0.26)');
    noseGrad.addColorStop(1, 'rgba(222, 140, 128, 0)');
    ctx.fillStyle = noseGrad;
    ctx.beginPath();
    ctx.arc(baseX, size * 0.625, 26, 0, Math.PI * 2);
    ctx.fill();

    // Soft arched eyebrows (dark brown)
    [-1, 1].forEach((side) => {
      ctx.strokeStyle = '#33201b';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(baseX + side * (eyeOffsetX - 30), eyeY - 62);
      ctx.quadraticCurveTo(baseX + side * (eyeOffsetX + 4), eyeY - 78, baseX + side * (eyeOffsetX + 40), eyeY - 58);
      ctx.stroke();
    });

    // Large expressive almond eyes (warm dark brown with dual highlights)
    [-1, 1].forEach((side) => {
      const ex = baseX + side * eyeOffsetX;
      const ey = eyeY;

      // Eye sclera
      ctx.fillStyle = '#fff9f5';
      ctx.beginPath();
      ctx.ellipse(ex, ey, 38, 28, side * -0.05, 0, Math.PI * 2);
      ctx.fill();

      // Clip iris inside sclera
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(ex, ey, 37, 27, side * -0.05, 0, Math.PI * 2);
      ctx.clip();

      // Upper eyelid soft ambient shadow on sclera
      const sclShadow = ctx.createLinearGradient(0, ey - 28, 0, ey - 4);
      sclShadow.addColorStop(0, 'rgba(120, 82, 76, 0.28)');
      sclShadow.addColorStop(1, 'rgba(120, 82, 76, 0)');
      ctx.fillStyle = sclShadow;
      ctx.fillRect(ex - 42, ey - 30, 84, 30);

      // Rich warm dark brown iris gradient
      const irisGrad = ctx.createRadialGradient(ex, ey + 6, 4, ex, ey, 26);
      irisGrad.addColorStop(0, SOFIA_PALETTE.eyeIrisWarm);
      irisGrad.addColorStop(0.55, '#3d2014');
      irisGrad.addColorStop(1, SOFIA_PALETTE.eyeIrisDark);
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(ex, ey + 1, 22, 24, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dark pupil
      ctx.fillStyle = '#140b08';
      ctx.beginPath();
      ctx.ellipse(ex, ey + 1, 10.5, 11.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dual crisp white catchlights (KH / Kena sparkle)
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(ex - 8, ey - 8, 6.2, 5.2, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + 8, ey + 9, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Expressive curved upper lash line + gentle outer wing
      ctx.strokeStyle = '#1d1210';
      ctx.lineWidth = 8.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - side * 36, ey + 2);
      ctx.quadraticCurveTo(ex, ey - 34, ex + side * 42, ey - 5);
      ctx.stroke();

      // Soft lower lash hint
      ctx.strokeStyle = 'rgba(60, 36, 30, 0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ex - side * 24, ey + 25);
      ctx.quadraticCurveTo(ex, ey + 31, ex + side * 24, ey + 23);
      ctx.stroke();
    });

    // Soft warm rosy lips with gentle bow & subtle smile line
    const mouthY = size * 0.725;
    const lipGrad = ctx.createLinearGradient(0, mouthY - 12, 0, mouthY + 18);
    lipGrad.addColorStop(0, '#cf7070');
    lipGrad.addColorStop(0.5, SOFIA_PALETTE.lips);
    lipGrad.addColorStop(1, '#e69793');
    ctx.fillStyle = lipGrad;
    ctx.beginPath();
    ctx.moveTo(baseX - 36, mouthY);
    ctx.quadraticCurveTo(baseX - 12, mouthY - 14, baseX, mouthY - 7);
    ctx.quadraticCurveTo(baseX + 12, mouthY - 14, baseX + 36, mouthY);
    ctx.quadraticCurveTo(baseX, mouthY + 24, baseX - 36, mouthY);
    ctx.fill();

    // Gentle mouth center smile crease
    ctx.strokeStyle = 'rgba(130, 56, 56, 0.65)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX - 32, mouthY);
    ctx.quadraticCurveTo(baseX, mouthY + 7, baseX + 32, mouthY);
    ctx.stroke();

    // Tiny glossy lower lip highlight
    ctx.fillStyle = 'rgba(255, 240, 236, 0.45)';
    ctx.beginPath();
    ctx.ellipse(baseX, mouthY + 9, 14, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createHairCanvasTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#18100f');
  bg.addColorStop(0.35, SOFIA_PALETTE.hairBase);
  bg.addColorStop(1, '#2a1d19');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical strand sheen bands (clean anime/KH hair block look)
  for (let i = 0; i < 64; i++) {
    const x = (i / 64) * w;
    const alpha = 0.04 + 0.08 * Math.abs(Math.sin(i * 1.7));
    ctx.fillStyle = `rgba(92, 66, 56, ${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 4 + (i % 3) * 2, h);
  }

  // Soft glossy angel-ring highlight band across upper-mid hair
  const sheen = ctx.createLinearGradient(0, h * 0.22, 0, h * 0.42);
  sheen.addColorStop(0, 'rgba(130, 96, 86, 0)');
  sheen.addColorStop(0.5, 'rgba(130, 96, 86, 0.28)');
  sheen.addColorStop(1, 'rgba(130, 96, 86, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, h * 0.22, w, h * 0.2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createPastelKnitTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#f3c1d0');
  grad.addColorStop(1, '#e19ab2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(195, 118, 144, 0.16)';
  ctx.lineWidth = 2;
  for (let y = 0; y < size; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Computes the stylized morph delta for a body/outfit vertex so BOTH body_base
 * and every modular outfit SkinnedMesh deform together with zero clipping.
 */
function buildBodyMorphTargets(
  geo: THREE.BufferGeometry,
  isHeadMesh: boolean,
): { morphAttributes: THREE.BufferAttribute[]; dictionary: Record<string, number> } {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const count = pos.count;
  const headCenterY = 1.402;
  const headCenterZ = 0.008;

  const targets: THREE.BufferAttribute[] = [];
  const dictionary: Record<string, number> = {};

  for (let m = 0; m < SOFIA_MORPH_NAMES.length; m++) {
    const name = SOFIA_MORPH_NAMES[m];
    const arr = new Float32Array(count * 3);
    dictionary[name] = m;

    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      let dx = 0;
      let dy = 0;
      let dz = 0;

      if (name === 'height_compact') {
        const k = smoothstep(0.05, 1.35, y);
        dy = -0.055 * k;
      } else if (name === 'hips_curve') {
        const vy = Math.exp(-0.5 * Math.pow((y - 0.79) / 0.11, 2));
        const absX = Math.abs(x);
        const side = smoothstep(0.02, 0.11, absX);
        dx = Math.sign(x) * 0.018 * vy * side;
        const back = smoothstep(-0.01, -0.07, z);
        dz = -0.022 * vy * back;
        dy = 0.004 * vy * back;
      } else if (name === 'torso_width') {
        const vy = smoothstep(0.91, 1.04, y) * (1 - smoothstep(1.19, 1.25, y));
        dx = x * 0.08 * vy;
        dz = z * 0.04 * vy;
      } else if (name === 'head_round') {
        if (isHeadMesh || y >= 1.28) {
          const hm = smoothstep(1.28, 1.34, y);
          dx = x * 0.095 * hm;
          dy = (y - headCenterY) * -0.045 * hm;
          dz = (z - headCenterZ) * 0.015 * hm;
        }
      } else if (name === 'smile_soft') {
        if (y >= 1.335 && y <= 1.375 && z > 0.055 && Math.abs(x) >= 0.012 && Math.abs(x) <= 0.046) {
          const cm = Math.exp(-0.5 * Math.pow((y - 1.352) / 0.012, 2)) * Math.exp(-0.5 * Math.pow((Math.abs(x) - 0.026) / 0.011, 2));
          dy = 0.004 * cm;
          dz = 0.002 * cm;
        }
      }
      // blink_L / blink_R are driven primarily on the dedicated eyelid meshes

      arr[i * 3] = x + dx;
      arr[i * 3 + 1] = y + dy;
      arr[i * 3 + 2] = z + dz;
    }
    targets.push(new THREE.Float32BufferAttribute(arr, 3));
  }

  return { morphAttributes: targets, dictionary };
}

/**
 * Generates a stylized soft-cartoon modular base of Sofía (1.50 m, T-pose, Mixamo-compatible rig,
 * sibling SkinnedMesh outfits sharing one skeleton, native morph targets, Firewatch rim-light shader,
 * and VRM-compatible spring bones for bangs, long dark hair, and pink coral earrings).
 */
export function createSofiaProceduralBase(maxAnisotropy = 4): SofiaProceduralHandle {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  // --- Shared Armature Root (every SkinnedMesh is a DIRECT sibling of `hips`!) ---
  const modelScene = new THREE.Group();
  modelScene.name = 'SofiaStylizedArmatureRoot';

  const bones: THREE.Bone[] = [];
  const boneByName = new Map<string, THREE.Bone>();
  const makeBone = (name: string, parent: THREE.Object3D, worldX: number, worldY: number, worldZ: number): number => {
    const b = new THREE.Bone();
    b.name = name;
    const pWorld = new THREE.Vector3();
    if (parent instanceof THREE.Bone) {
      parent.getWorldPosition(pWorld);
    }
    b.position.set(worldX - pWorld.x, worldY - pWorld.y, worldZ - pWorld.z);
    parent.add(b);
    b.updateMatrixWorld(true);
    const idx = bones.length;
    bones.push(b);
    boneByName.set(name, b);
    return idx;
  };

  // Core Mixamo-compatible humanoid skeleton (T-pose facing +Z, feet at y = 0.000, height = 1.50 m)
  const bHips = makeBone('hips', modelScene, 0, 0.805, 0);
  const bSpine = makeBone('spine', bones[bHips], 0, 0.905, 0);
  const bSpine1 = makeBone('spine1', bones[bSpine], 0, 1.005, 0);
  const bSpine2 = makeBone('spine2', bones[bSpine1], 0, 1.115, 0);
  const bNeck = makeBone('neck', bones[bSpine2], 0, 1.245, 0);
  const bHead = makeBone('head', bones[bNeck], 0, 1.305, 0);

  // Left arm (+X)
  const bLShoulder = makeBone('leftShoulder', bones[bSpine2], 0.055, 1.205, 0);
  const bLArm = makeBone('leftArm', bones[bLShoulder], 0.145, 1.200, 0);
  const bLForeArm = makeBone('leftForeArm', bones[bLArm], 0.365, 1.200, 0);
  const bLHand = makeBone('leftHand', bones[bLForeArm], 0.568, 1.200, 0);

  // Right arm (-X)
  const bRShoulder = makeBone('rightShoulder', bones[bSpine2], -0.055, 1.205, 0);
  const bRArm = makeBone('rightArm', bones[bRShoulder], -0.145, 1.200, 0);
  const bRForeArm = makeBone('rightForeArm', bones[bRArm], -0.365, 1.200, 0);
  const bRHand = makeBone('rightHand', bones[bRForeArm], -0.568, 1.200, 0);

  // Legs
  const bLUpLeg = makeBone('leftUpLeg', bones[bHips], 0.088, 0.775, 0);
  const bLLeg = makeBone('leftLeg', bones[bLUpLeg], 0.088, 0.430, 0);
  const bLFoot = makeBone('leftFoot', bones[bLLeg], 0.088, 0.068, 0);
  const bLToes = makeBone('leftToeBase', bones[bLFoot], 0.088, 0.015, 0.105);

  const bRUpLeg = makeBone('rightUpLeg', bones[bHips], -0.088, 0.775, 0);
  const bRLeg = makeBone('rightLeg', bones[bRUpLeg], -0.088, 0.430, 0);
  const bRFoot = makeBone('rightFoot', bones[bRLeg], -0.088, 0.068, 0);
  const bRToes = makeBone('rightToeBase', bones[bRFoot], -0.088, 0.015, 0.105);

  // VRM-style secondary Spring Bones (flequillo, melena larga, aretes colgantes)
  const bBangsL = makeBone('bangs_L', bones[bHead], -0.042, 1.455, 0.072);
  const bBangsC = makeBone('bangs_C', bones[bHead], 0, 1.460, 0.082);
  const bBangsR = makeBone('bangs_R', bones[bHead], 0.042, 1.455, 0.072);
  const bHairBackL = makeBone('hairBack_L', bones[bHead], -0.075, 1.385, -0.065);
  const bHairBackC = makeBone('hairBack_C', bones[bHead], 0, 1.380, -0.085);
  const bHairBackR = makeBone('hairBack_R', bones[bHead], 0.075, 1.385, -0.065);
  const bEarringL = makeBone('earring_L', bones[bHead], 0.088, 1.382, -0.004);
  const bEarringR = makeBone('earring_R', bones[bHead], -0.088, 1.382, -0.004);

  modelScene.updateMatrixWorld(true);
  const sharedSkeleton = new THREE.Skeleton(bones);
  sharedSkeleton.calculateInverses();

  // --- Shared Firewatch Rim-Light Stylized Materials ---
  const faceTex = createFaceCanvasTexture();
  if (faceTex) {
    faceTex.anisotropy = maxAnisotropy;
    track(faceTex);
  }
  const hairTex = createHairCanvasTexture();
  if (hairTex) {
    hairTex.anisotropy = maxAnisotropy;
    track(hairTex);
  }
  const knitTex = createPastelKnitTexture();
  if (knitTex) {
    knitTex.anisotropy = maxAnisotropy;
    track(knitTex);
  }

  const { material: skinMat, uniforms: rimUniforms } = createFirewatchStylizedMaterial({
    color: SOFIA_PALETTE.skinBase,
    roughness: 0.72,
    metalness: 0.0,
    rimColor: SOFIA_PALETTE.rimWarm,
    rimStrength: 0.55,
    rimPower: 2.9,
    shadowTint: SOFIA_PALETTE.skinShadow,
  });
  track(skinMat);

  const { material: headMat } = createFirewatchStylizedMaterial(
    {
      color: faceTex ? '#ffffff' : SOFIA_PALETTE.skinBase,
      map: faceTex,
      roughness: 0.70,
      metalness: 0.0,
      rimStrength: 0.50,
      rimPower: 2.9,
      shadowTint: SOFIA_PALETTE.skinShadow,
    },
    rimUniforms,
  );
  track(headMat);

  const { material: hairMat } = createFirewatchStylizedMaterial(
    {
      color: hairTex ? '#ffffff' : SOFIA_PALETTE.hairBase,
      map: hairTex,
      roughness: 0.42,
      metalness: 0.06,
      rimStrength: 0.85,
      rimPower: 2.4,
      shadowTint: '#362228',
      side: THREE.DoubleSide,
    },
    rimUniforms,
  );
  track(hairMat);

  const { material: outfitMat } = createFirewatchStylizedMaterial(
    {
      color: knitTex ? '#ffffff' : SOFIA_PALETTE.outfitPastel,
      map: knitTex,
      roughness: 0.82,
      metalness: 0.0,
      rimStrength: 0.52,
      rimPower: 2.6,
      shadowTint: SOFIA_PALETTE.outfitTrim,
    },
    rimUniforms,
  );
  track(outfitMat);

  const { material: outfitTrimMat } = createFirewatchStylizedMaterial(
    {
      color: SOFIA_PALETTE.outfitTrim,
      roughness: 0.78,
      metalness: 0.0,
      rimStrength: 0.45,
      rimPower: 2.6,
      shadowTint: '#a65e79',
    },
    rimUniforms,
  );
  track(outfitTrimMat);

  const { material: glassesMat } = createFirewatchStylizedMaterial(
    {
      color: SOFIA_PALETTE.glassesPink,
      roughness: 0.28,
      metalness: 0.08,
      rimStrength: 0.75,
      rimPower: 2.2,
      shadowTint: '#c87392',
    },
    rimUniforms,
  );
  track(glassesMat);

  const lensMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#fff4f8',
      roughness: 0.06,
      metalness: 0.0,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    }),
  );

  const { material: earringCoralMat } = createFirewatchStylizedMaterial(
    {
      color: SOFIA_PALETTE.earringCoral,
      roughness: 0.22,
      metalness: 0.12,
      rimStrength: 0.85,
      rimPower: 2.0,
      shadowTint: '#b8505a',
    },
    rimUniforms,
  );
  track(earringCoralMat);

  const hookGoldMat = track(
    new THREE.MeshStandardMaterial({
      color: SOFIA_PALETTE.earringHookGold,
      roughness: 0.24,
      metalness: 0.9,
    }),
  );

  // =========================================================================
  // 1. BODY_BASE (CONSTANT SKIN MESH — torso, head, limbs, 5 fingers, 5 toes)
  // =========================================================================
  const bodyParts: RawPart[] = [];

  // Continuous Torso + Pelvis + Neck Loft
  const torsoRings: LoftRing[] = [
    { y: 0.720, rx: 0.072, rz: 0.058, backBoost: 0.010, boneWeights: [[bHips, 1]] },
    { y: 0.755, rx: 0.126, rz: 0.086, backBoost: 0.024, boneWeights: [[bHips, 0.92], [bLUpLeg, 0.04], [bRUpLeg, 0.04]] },
    { y: 0.795, rx: 0.144, rz: 0.095, backBoost: 0.032, boneWeights: [[bHips, 1]] },
    { y: 0.840, rx: 0.139, rz: 0.090, backBoost: 0.024, boneWeights: [[bHips, 0.85], [bSpine, 0.15]] },
    { y: 0.885, rx: 0.120, rz: 0.080, backBoost: 0.008, boneWeights: [[bHips, 0.45], [bSpine, 0.55]] },
    { y: 0.935, rx: 0.104, rz: 0.072, frontBoost: 0.006, waistPinch: 0.6, boneWeights: [[bSpine, 0.85], [bSpine1, 0.15]] },
    { y: 0.985, rx: 0.109, rz: 0.075, frontBoost: 0.006, boneWeights: [[bSpine, 0.35], [bSpine1, 0.65]] },
    { y: 1.035, rx: 0.122, rz: 0.082, bustSplit: 0.014, boneWeights: [[bSpine1, 0.75], [bSpine2, 0.25]] },
    { y: 1.095, rx: 0.129, rz: 0.086, bustSplit: 0.038, boneWeights: [[bSpine2, 0.92], [bSpine1, 0.08]] },
    { y: 1.145, rx: 0.131, rz: 0.083, bustSplit: 0.022, boneWeights: [[bSpine2, 0.95], [bNeck, 0.05]] },
    { y: 1.190, rx: 0.138, rz: 0.074, frontBoost: 0.004, boneWeights: [[bSpine2, 0.8], [bLShoulder, 0.1], [bRShoulder, 0.1]] },
    { y: 1.225, rx: 0.112, rz: 0.062, boneWeights: [[bSpine2, 0.65], [bNeck, 0.35]] },
    { y: 1.255, rx: 0.052, rz: 0.048, boneWeights: [[bNeck, 0.9], [bSpine2, 0.1]] },
    { y: 1.295, rx: 0.043, rz: 0.042, boneWeights: [[bNeck, 0.7], [bHead, 0.3]] },
    { y: 1.325, rx: 0.042, rz: 0.041, boneWeights: [[bHead, 0.9], [bNeck, 0.1]] },
  ];
  bodyParts.push(buildLoftPart(torsoRings, 28, true, false, 'y'));

  // Soft curved clavicles & shoulder caps blending torso smoothly into arms
  [-1, 1].forEach((side) => {
    const shBone = side > 0 ? bLShoulder : bRShoulder;
    const armBone = side > 0 ? bLArm : bRArm;
    const cap = new THREE.SphereGeometry(0.046, 14, 12);
    cap.scale(1.18, 0.95, 0.96);
    cap.translate(side * 0.138, 1.196, 0);
    bodyParts.push(geometryToRawPart(cap, [[shBone, 0.5], [armBone, 0.5]]));
  });

  // Left & Right Arms + Hands (5 sculpted fingers each!)
  [-1, 1].forEach((side) => {
    const shB = side > 0 ? bLShoulder : bRShoulder;
    const aB = side > 0 ? bLArm : bRArm;
    const fB = side > 0 ? bLForeArm : bRForeArm;
    const hB = side > 0 ? bLHand : bRHand;

    const stations = [
      { x: 0.135, ry: 0.042, rz: 0.042, w: [[shB, 0.45], [aB, 0.55]] as Array<[number, number]> },
      { x: 0.215, ry: 0.038, rz: 0.039, w: [[aB, 1]] as Array<[number, number]> },
      { x: 0.310, ry: 0.033, rz: 0.034, w: [[aB, 0.85], [fB, 0.15]] as Array<[number, number]> },
      { x: 0.365, ry: 0.031, rz: 0.032, w: [[aB, 0.45], [fB, 0.55]] as Array<[number, number]> },
      { x: 0.430, ry: 0.033, rz: 0.033, w: [[fB, 1]] as Array<[number, number]> },
      { x: 0.510, ry: 0.026, rz: 0.027, w: [[fB, 0.95], [hB, 0.05]] as Array<[number, number]> },
      { x: 0.568, ry: 0.022, rz: 0.024, w: [[fB, 0.25], [hB, 0.75]] as Array<[number, number]> },
    ];
    const armRings: LoftRing[] = (side > 0 ? stations : [...stations].reverse()).map((st) => ({
      y: side * st.x,
      cx: 1.200,
      cz: 0,
      rx: st.ry,
      rz: st.rz,
      boneWeights: st.w,
    }));
    bodyParts.push(buildLoftPart(armRings, 16, true, true, 'x'));

    // Palm
    const palm = new THREE.BoxGeometry(0.068, 0.019, 0.058, 3, 2, 3);
    // Softly round palm corners
    const pp = palm.getAttribute('position');
    for (let i = 0; i < pp.count; i++) {
      const px = pp.getX(i), py = pp.getY(i), pz = pp.getZ(i);
      const r2 = (px / 0.04) ** 2 + (py / 0.015) ** 2 + (pz / 0.035) ** 2;
      const pull = r2 > 1 ? 1 / Math.sqrt(0.4 + 0.6 * r2) : 1;
      pp.setXYZ(i, px * pull, py * pull, pz * pull);
    }
    palm.translate(side * 0.602, 1.198, 0.002);
    bodyParts.push(geometryToRawPart(palm, [[hB, 1]]));

    // 4 tapered fingers (index, middle, ring, pinky) + thumb = 5 fingers!
    const fingers = [
      { z: 0.020, len: 0.056, r: 0.0066, curl: -0.14 },
      { z: 0.006, len: 0.062, r: 0.0068, curl: -0.16 },
      { z: -0.008, len: 0.057, r: 0.0064, curl: -0.18 },
      { z: -0.021, len: 0.046, r: 0.0056, curl: -0.20 },
    ];
    fingers.forEach((fg) => {
      const fGeo = new THREE.CapsuleGeometry(fg.r, fg.len - fg.r * 2, 4, 8);
      fGeo.rotateZ(side * (Math.PI / 2 - fg.curl));
      fGeo.translate(side * (0.630 + fg.len * 0.48), 1.194 - Math.abs(fg.curl) * 0.018, fg.z);
      bodyParts.push(geometryToRawPart(fGeo, [[hB, 1]]));
    });
    const thumb = new THREE.CapsuleGeometry(0.0074, 0.030, 4, 8);
    thumb.rotateX(0.85);
    thumb.rotateZ(side * 1.05);
    thumb.translate(side * 0.596, 1.190, 0.038);
    bodyParts.push(geometryToRawPart(thumb, [[hB, 1]]));
  });

  // Left & Right Legs + Bare Feet (5 sculpted toes each, resting flush at y = 0.000!)
  [-1, 1].forEach((side) => {
    const upB = side > 0 ? bLUpLeg : bRUpLeg;
    const lgB = side > 0 ? bLLeg : bRLeg;
    const ftB = side > 0 ? bLFoot : bRFoot;
    const toB = side > 0 ? bLToes : bRToes;

    const legRings: LoftRing[] = [
      { y: 0.058, cx: side * 0.088, rx: 0.032, rz: 0.036, cz: -0.004, boneWeights: [[lgB, 0.25], [ftB, 0.75]] },
      { y: 0.110, cx: side * 0.088, rx: 0.033, rz: 0.036, cz: -0.004, boneWeights: [[lgB, 0.85], [ftB, 0.15]] },
      { y: 0.220, cx: side * 0.088, rx: 0.044, rz: 0.047, cz: -0.008, boneWeights: [[lgB, 1]] },
      { y: 0.315, cx: side * 0.088, rx: 0.052, rz: 0.056, cz: -0.012, backBoost: 0.008, boneWeights: [[lgB, 1]] },
      { y: 0.430, cx: side * 0.088, rx: 0.047, rz: 0.050, cz: 0.002, frontBoost: 0.005, boneWeights: [[upB, 0.48], [lgB, 0.52]] },
      { y: 0.560, cx: side * 0.088, rx: 0.060, rz: 0.064, cz: 0.002, boneWeights: [[upB, 1]] },
      { y: 0.690, cx: side * 0.086, rx: 0.072, rz: 0.076, cz: 0.0, backBoost: 0.012, boneWeights: [[upB, 0.92], [bHips, 0.08]] },
      { y: 0.775, cx: side * 0.082, rx: 0.075, rz: 0.078, cz: -0.002, backBoost: 0.018, boneWeights: [[upB, 0.55], [bHips, 0.45]] },
    ];
    bodyParts.push(buildLoftPart(legRings, 20, true, true, 'y'));

    // Bare foot sole & instep (bottom rests flush at y = 0.000)
    const footBody = new THREE.SphereGeometry(0.044, 14, 10);
    footBody.scale(0.84, 0.58, 1.82);
    footBody.translate(side * 0.088, 0.025, 0.044);
    bodyParts.push(geometryToRawPart(footBody, [[ftB, 0.8], [toB, 0.2]]));

    // Heel rounding
    const heel = new THREE.SphereGeometry(0.031, 12, 10);
    heel.scale(0.95, 0.85, 1.05);
    heel.translate(side * 0.088, 0.027, -0.016);
    bodyParts.push(geometryToRawPart(heel, [[ftB, 1]]));

    // 5 sculpted toes (big toe on inner side)
    const toeOffsets = [
      { dx: -0.020, dz: 0.132, r: 0.0105, len: 0.018 },
      { dx: -0.004, dz: 0.134, r: 0.0085, len: 0.016 },
      { dx: 0.010, dz: 0.129, r: 0.0076, len: 0.015 },
      { dx: 0.022, dz: 0.122, r: 0.0068, len: 0.013 },
      { dx: 0.032, dz: 0.112, r: 0.0060, len: 0.011 },
    ];
    toeOffsets.forEach((toe) => {
      const tg = new THREE.CapsuleGeometry(toe.r, toe.len, 4, 8);
      tg.rotateX(Math.PI / 2);
      tg.translate(side * (0.088 + toe.dx), toe.r + 0.0005, toe.dz);
      bodyParts.push(geometryToRawPart(tg, [[toB, 1]]));
    });
  });

  // Ground body_base geometry exactly
  const bodyGeo = track(mergeRawParts(bodyParts));
  const bodyMorph = buildBodyMorphTargets(bodyGeo, false);
  bodyGeo.morphAttributes.position = bodyMorph.morphAttributes;

  const bodyMesh = new THREE.SkinnedMesh(bodyGeo, skinMat);
  bodyMesh.name = 'body_base';
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyMesh.frustumCulled = false;
  bodyMesh.morphTargetDictionary = bodyMorph.dictionary;
  bodyMesh.morphTargetInfluences = new Array(SOFIA_MORPH_NAMES.length).fill(0);
  bodyMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(bodyMesh);

  // =========================================================================
  // 2. HEAD_SKIN (oval-heart stylized face w/ painted eyes, highlights, blush, lips)
  // =========================================================================
  const headRings: LoftRing[] = [
    { y: 1.300, rx: 0.026, rz: 0.032, cz: 0.034, frontBoost: 0.006, boneWeights: [[bHead, 1]] }, // soft chin
    { y: 1.320, rx: 0.056, rz: 0.068, cz: 0.018, frontBoost: 0.010, boneWeights: [[bHead, 1]] }, // jawline
    { y: 1.348, rx: 0.076, rz: 0.082, cz: 0.012, frontBoost: 0.012, boneWeights: [[bHead, 1]] }, // lower cheeks / lips
    { y: 1.376, rx: 0.086, rz: 0.090, cz: 0.010, frontBoost: 0.011, boneWeights: [[bHead, 1]] }, // fuller cheeks
    { y: 1.404, rx: 0.090, rz: 0.092, cz: 0.008, frontBoost: 0.008, boneWeights: [[bHead, 1]] }, // eyes / temples
    { y: 1.436, rx: 0.089, rz: 0.092, cz: 0.005, frontBoost: 0.005, boneWeights: [[bHead, 1]] }, // forehead
    { y: 1.466, rx: 0.078, rz: 0.083, cz: 0.001, boneWeights: [[bHead, 1]] }, // upper cranium
    { y: 1.488, rx: 0.052, rz: 0.057, cz: -0.002, boneWeights: [[bHead, 1]] }, // crown
    { y: 1.500, rx: 0.016, rz: 0.018, cz: -0.003, boneWeights: [[bHead, 1]] }, // apex
  ];
  const headParts: RawPart[] = [buildLoftPart(headRings, 36, true, true, 'y', 1)];

  // Delicate 3D sculpted nose tip
  const nose = new THREE.SphereGeometry(0.012, 10, 8);
  nose.scale(0.85, 1.05, 1.25);
  nose.translate(0, 1.378, 0.104);
  headParts.push(geometryToRawPart(nose, [[bHead, 1]]));

  // Soft ears
  [-1, 1].forEach((side) => {
    const ear = new THREE.SphereGeometry(0.020, 10, 10);
    ear.scale(0.45, 1.15, 0.78);
    ear.translate(side * 0.089, 1.396, -0.004);
    headParts.push(geometryToRawPart(ear, [[bHead, 1]]));
  });

  const headGeo = track(mergeRawParts(headParts));
  const headMorph = buildBodyMorphTargets(headGeo, true);
  headGeo.morphAttributes.position = headMorph.morphAttributes;

  const headMesh = new THREE.SkinnedMesh(headGeo, headMat);
  headMesh.name = 'head_base';
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headMesh.frustumCulled = false;
  headMesh.morphTargetDictionary = headMorph.dictionary;
  headMesh.morphTargetInfluences = new Array(SOFIA_MORPH_NAMES.length).fill(0);
  headMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(headMesh);

  // Dedicated smooth blink eyelid shells (siblings sharing skeleton, driven by blink_L / blink_R morphs)
  const makeEyelidMesh = (side: -1 | 1, name: string, morphKey: 'blink_L' | 'blink_R') => {
    const lidGeo = track(new THREE.SphereGeometry(0.025, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
    lidGeo.scale(1.18, 0.92, 0.42);
    const angle = side * 0.40;
    lidGeo.rotateY(angle);
    lidGeo.translate(side * 0.036, 1.414, 0.092);

    const closed = new Float32Array((lidGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array);
    // Open state tucks eyelid cleanly inside the brow line above the eye
    const pos = lidGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      pos.setY(i, 1.416 + (y - 1.414) * 0.25);
      pos.setZ(i, z - 0.008);
    }
    const raw = geometryToRawPart(lidGeo, [[bHead, 1]]);
    const g = track(mergeRawParts([raw]));
    const openArr = (g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const closedArr = new Float32Array(openArr.length);
    for (let i = 0; i < openArr.length / 3; i++) {
      closedArr[i * 3] = closed[i * 3];
      closedArr[i * 3 + 1] = closed[i * 3 + 1] - 0.013;
      closedArr[i * 3 + 2] = closed[i * 3 + 2] + 0.004;
    }
    g.morphAttributes.position = [new THREE.Float32BufferAttribute(closedArr, 3)];
    const mesh = new THREE.SkinnedMesh(g, skinMat);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.morphTargetDictionary = { [morphKey]: 0 };
    mesh.morphTargetInfluences = [0];
    mesh.bind(sharedSkeleton, new THREE.Matrix4());
    modelScene.add(mesh);
    return mesh;
  };
  const eyelidLeft = makeEyelidMesh(1, 'eyelid_L', 'blink_L');
  const eyelidRight = makeEyelidMesh(-1, 'eyelid_R', 'blink_R');

  // =========================================================================
  // 3. HAIR_MAIN (long straight dark hair + wispy bangs w/ Spring Bones!)
  // =========================================================================
  const hairParts: RawPart[] = [];

  // Smooth rounded hair cap wrapping cranium and back/sides
  const capGeo = new THREE.SphereGeometry(0.097, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
  capGeo.scale(1.03, 1.06, 1.05);
  capGeo.rotateX(-0.22);
  capGeo.translate(0, 1.410, -0.003);
  hairParts.push(geometryToRawPart(capGeo, [[bHead, 1]]));

  // 7 wispy straight bangs locks slightly parted in the center forehead
  const bangsDefs = [
    { x0: -0.064, x1: -0.072, z0: 0.070, z1: 0.092, yBot: 1.408, w0: 0.032, w1: 0.011, tipBone: bBangsL },
    { x0: -0.042, x1: -0.045, z0: 0.084, z1: 0.104, yBot: 1.412, w0: 0.028, w1: 0.009, tipBone: bBangsL },
    { x0: -0.020, x1: -0.024, z0: 0.092, z1: 0.108, yBot: 1.416, w0: 0.022, w1: 0.007, tipBone: bBangsC },
    // Subtle airy center parting opening showing a touch of forehead!
    { x0: 0.018, x1: 0.022, z0: 0.092, z1: 0.108, yBot: 1.415, w0: 0.022, w1: 0.007, tipBone: bBangsC },
    { x0: 0.041, x1: 0.045, z0: 0.084, z1: 0.104, yBot: 1.412, w0: 0.028, w1: 0.009, tipBone: bBangsR },
    { x0: 0.064, x1: 0.072, z0: 0.070, z1: 0.092, yBot: 1.408, w0: 0.032, w1: 0.011, tipBone: bBangsR },
  ];
  bangsDefs.forEach((bd) => {
    hairParts.push(
      buildHairRibbonPart(
        [
          new THREE.Vector3(bd.x0, 1.492, 0.026),
          new THREE.Vector3((bd.x0 + bd.x1) * 0.5, 1.462, bd.z0 + 0.010),
          new THREE.Vector3(bd.x1, bd.yBot, bd.z1),
        ],
        bd.w0,
        bd.w1,
        0.0085,
        bHead,
        bd.tipBone,
        7,
        6,
      ),
    );
  });

  // Side cheek-framing long strands draping gracefully over the clavicles
  [-1, 1].forEach((side) => {
    const tipB = side > 0 ? bHairBackR : bHairBackL;
    hairParts.push(
      buildHairRibbonPart(
        [
          new THREE.Vector3(side * 0.072, 1.472, 0.022),
          new THREE.Vector3(side * 0.098, 1.385, 0.044),
          new THREE.Vector3(side * 0.104, 1.255, 0.068),
          new THREE.Vector3(side * 0.092, 1.135, 0.092),
          new THREE.Vector3(side * 0.082, 1.045, 0.098),
        ],
        0.042,
        0.016,
        0.013,
        bHead,
        tipB,
        11,
        6,
      ),
    );
  });

  // Layered long straight back hair flowing cleanly down past shoulder blades
  const backStrands = [
    { x: -0.095, lenY: 0.96, zMid: -0.088, w0: 0.062, w1: 0.028, tipBone: bHairBackL },
    { x: -0.060, lenY: 0.92, zMid: -0.106, w0: 0.070, w1: 0.032, tipBone: bHairBackL },
    { x: -0.026, lenY: 0.90, zMid: -0.114, w0: 0.072, w1: 0.034, tipBone: bHairBackC },
    { x: 0.004, lenY: 0.89, zMid: -0.118, w0: 0.074, w1: 0.036, tipBone: bHairBackC },
    { x: 0.034, lenY: 0.90, zMid: -0.114, w0: 0.072, w1: 0.034, tipBone: bHairBackC },
    { x: 0.065, lenY: 0.92, zMid: -0.106, w0: 0.070, w1: 0.032, tipBone: bHairBackR },
    { x: 0.096, lenY: 0.96, zMid: -0.088, w0: 0.062, w1: 0.028, tipBone: bHairBackR },
  ];
  backStrands.forEach((bs) => {
    hairParts.push(
      buildHairRibbonPart(
        [
          new THREE.Vector3(bs.x * 0.72, 1.462, -0.045),
          new THREE.Vector3(bs.x * 0.98, 1.330, bs.zMid + 0.006),
          new THREE.Vector3(bs.x * 1.12, 1.150, bs.zMid - 0.010),
          new THREE.Vector3(bs.x * 1.05, bs.lenY, bs.zMid - 0.018),
        ],
        bs.w0,
        bs.w1,
        0.018,
        bHead,
        bs.tipBone,
        12,
        6,
      ),
    );
  });

  const hairGeo = track(mergeRawParts(hairParts));
  const hairMesh = new THREE.SkinnedMesh(hairGeo, hairMat);
  hairMesh.name = 'hair_main';
  hairMesh.castShadow = true;
  hairMesh.receiveShadow = true;
  hairMesh.frustumCulled = false;
  hairMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(hairMesh);

  // =========================================================================
  // 4. GLASSES_PINK (round/oval signature pink frames + delicate lenses)
  // =========================================================================
  const frameParts: RawPart[] = [];
  const lensParts: RawPart[] = [];
  [-1, 1].forEach((side) => {
    const rx = 0.031;
    const ry = 0.025;
    const gx = side * 0.038;
    const gy = 1.402;
    const gz = 0.104;

    const rim = new THREE.TorusGeometry(rx, 0.0034, 10, 28);
    rim.scale(1.0, ry / rx, 0.9);
    rim.rotateY(side * 0.18);
    rim.translate(gx, gy, gz);
    frameParts.push(geometryToRawPart(rim, [[bHead, 1]]));

    const lens = new THREE.CircleGeometry(rx - 0.002, 24);
    lens.scale(1.0, ry / rx, 1);
    lens.rotateY(side * 0.18);
    lens.translate(gx, gy, gz + 0.0005);
    lensParts.push(geometryToRawPart(lens, [[bHead, 1]]));

    // Slim temple arm going back over ear
    const temple = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.068, gy + 0.004, gz - 0.008),
        new THREE.Vector3(side * 0.090, gy + 0.005, 0.035),
        new THREE.Vector3(side * 0.091, gy - 0.002, -0.024),
      ]),
      8,
      0.0022,
      6,
      false,
    );
    frameParts.push(geometryToRawPart(temple, [[bHead, 1]]));
  });
  // Delicate arched nose bridge
  const bridge = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.008, 1.404, 0.110),
      new THREE.Vector3(0, 1.408, 0.114),
      new THREE.Vector3(0.008, 1.404, 0.110),
    ]),
    6,
    0.0026,
    6,
    false,
  );
  frameParts.push(geometryToRawPart(bridge, [[bHead, 1]]));

  const glassesMesh = new THREE.SkinnedMesh(track(mergeRawParts(frameParts)), glassesMat);
  glassesMesh.name = 'glasses_pink';
  glassesMesh.castShadow = true;
  glassesMesh.frustumCulled = false;
  glassesMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(glassesMesh);

  const lensesMesh = new THREE.SkinnedMesh(track(mergeRawParts(lensParts)), lensMat);
  lensesMesh.name = 'glasses_lenses';
  lensesMesh.frustumCulled = false;
  lensesMesh.renderOrder = 3;
  lensesMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(lensesMesh);

  // =========================================================================
  // 5. EARRINGS_PINK (small dangling pink/coral beads on spring bones!)
  // =========================================================================
  const earringBeadParts: RawPart[] = [];
  const earringHookParts: RawPart[] = [];
  [-1, 1].forEach((side) => {
    const eb = side > 0 ? bEarringL : bEarringR;
    const ex = side * 0.092;
    const hook = new THREE.CylinderGeometry(0.0011, 0.0011, 0.019, 6);
    hook.translate(ex, 1.372, -0.004);
    earringHookParts.push(geometryToRawPart(hook, [[eb, 1]]));

    const bead = new THREE.SphereGeometry(0.0072, 12, 10);
    bead.translate(ex, 1.358, -0.004);
    earringBeadParts.push(geometryToRawPart(bead, [[eb, 1]]));
  });

  const earringsMesh = new THREE.SkinnedMesh(track(mergeRawParts(earringBeadParts)), earringCoralMat);
  earringsMesh.name = 'earrings_pink';
  earringsMesh.castShadow = true;
  earringsMesh.frustumCulled = false;
  earringsMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(earringsMesh);

  const earringHooksMesh = new THREE.SkinnedMesh(track(mergeRawParts(earringHookParts)), hookGoldMat);
  earringHooksMesh.name = 'earrings_hooks';
  earringHooksMesh.frustumCulled = false;
  earringHooksMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(earringHooksMesh);

  // =========================================================================
  // 6. OUTFIT_PASTEL (MODULAR sibling SkinnedMesh — sports top + shorts!)
  // =========================================================================
  const outfitOffset = 0.0065;
  const topRings: LoftRing[] = [
    { y: 1.025, rx: 0.120 + outfitOffset, rz: 0.080 + outfitOffset, bustSplit: 0.012, boneWeights: [[bSpine1, 0.78], [bSpine2, 0.22]] },
    { y: 1.055, rx: 0.125 + outfitOffset, rz: 0.084 + outfitOffset, bustSplit: 0.025, boneWeights: [[bSpine1, 0.45], [bSpine2, 0.55]] },
    { y: 1.095, rx: 0.129 + outfitOffset, rz: 0.086 + outfitOffset, bustSplit: 0.039, boneWeights: [[bSpine2, 0.92], [bSpine1, 0.08]] },
    { y: 1.135, rx: 0.130 + outfitOffset, rz: 0.083 + outfitOffset, bustSplit: 0.026, boneWeights: [[bSpine2, 0.96], [bNeck, 0.04]] },
    { y: 1.158, rx: 0.128 + outfitOffset * 0.8, rz: 0.078 + outfitOffset * 0.8, bustSplit: 0.012, boneWeights: [[bSpine2, 0.94], [bNeck, 0.06]] },
  ];
  const outfitMainParts: RawPart[] = [buildLoftPart(topRings, 28, false, false, 'y')];

  // Sports top shoulder straps arching cleanly over clavicles
  [-1, 1].forEach((side) => {
    const strap = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.074, 1.155, 0.068),
        new THREE.Vector3(side * 0.074, 1.224, 0.012),
        new THREE.Vector3(side * 0.070, 1.155, -0.064),
      ]),
      10,
      0.010,
      8,
      false,
    );
    outfitMainParts.push(geometryToRawPart(strap, [[bSpine2, 0.9], [side > 0 ? bLShoulder : bRShoulder, 0.1]]));
  });

  // Fitted pastel-pink shorts matching hips/glutes smoothly
  const shortsRings: LoftRing[] = [
    { y: 0.720, rx: 0.138 + outfitOffset, rz: 0.090 + outfitOffset, backBoost: 0.018, boneWeights: [[bHips, 0.92], [bLUpLeg, 0.04], [bRUpLeg, 0.04]] },
    { y: 0.755, rx: 0.134 + outfitOffset, rz: 0.088 + outfitOffset, backBoost: 0.025, boneWeights: [[bHips, 0.94], [bLUpLeg, 0.03], [bRUpLeg, 0.03]] },
    { y: 0.795, rx: 0.144 + outfitOffset, rz: 0.095 + outfitOffset, backBoost: 0.032, boneWeights: [[bHips, 1]] },
    { y: 0.840, rx: 0.139 + outfitOffset, rz: 0.090 + outfitOffset, backBoost: 0.024, boneWeights: [[bHips, 0.85], [bSpine, 0.15]] },
    { y: 0.868, rx: 0.128 + outfitOffset * 0.9, rz: 0.084 + outfitOffset * 0.9, backBoost: 0.013, boneWeights: [[bHips, 0.6], [bSpine, 0.4]] },
  ];
  outfitMainParts.push(buildLoftPart(shortsRings, 28, true, true, 'y'));

  // Shorts thigh cuffs hugging upper thighs cleanly
  [-1, 1].forEach((side) => {
    const upB = side > 0 ? bLUpLeg : bRUpLeg;
    const cuffRings: LoftRing[] = [
      { y: 0.675, cx: side * 0.086, rx: 0.072 + outfitOffset, rz: 0.076 + outfitOffset, backBoost: 0.011, boneWeights: [[upB, 0.95], [bHips, 0.05]] },
      { y: 0.725, cx: side * 0.084, rx: 0.074 + outfitOffset, rz: 0.077 + outfitOffset, backBoost: 0.015, boneWeights: [[upB, 0.75], [bHips, 0.25]] },
      { y: 0.770, cx: side * 0.082, rx: 0.075 + outfitOffset, rz: 0.078 + outfitOffset, backBoost: 0.018, boneWeights: [[upB, 0.55], [bHips, 0.45]] },
    ];
    outfitMainParts.push(buildLoftPart(cuffRings, 20, false, false, 'y'));
  });

  const outfitGeo = track(mergeRawParts(outfitMainParts));
  const outfitMorph = buildBodyMorphTargets(outfitGeo, false);
  outfitGeo.morphAttributes.position = outfitMorph.morphAttributes;

  const outfitPastelMesh = new THREE.SkinnedMesh(outfitGeo, outfitMat);
  outfitPastelMesh.name = 'outfit_pastel';
  outfitPastelMesh.castShadow = true;
  outfitPastelMesh.receiveShadow = true;
  outfitPastelMesh.frustumCulled = false;
  outfitPastelMesh.morphTargetDictionary = outfitMorph.dictionary;
  outfitPastelMesh.morphTargetInfluences = new Array(SOFIA_MORPH_NAMES.length).fill(0);
  outfitPastelMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(outfitPastelMesh);

  // Subtle darker pink trim bands on waistband & top hem
  const trimParts: RawPart[] = [
    buildLoftPart(
      [
        { y: 1.022, rx: 0.122 + outfitOffset, rz: 0.082 + outfitOffset, boneWeights: [[bSpine1, 0.78], [bSpine2, 0.22]] },
        { y: 1.040, rx: 0.123 + outfitOffset, rz: 0.083 + outfitOffset, boneWeights: [[bSpine1, 0.62], [bSpine2, 0.38]] },
      ],
      28,
      false,
      false,
      'y',
    ),
    buildLoftPart(
      [
        { y: 0.854, rx: 0.135 + outfitOffset, rz: 0.088 + outfitOffset, backBoost: 0.019, boneWeights: [[bHips, 0.72], [bSpine, 0.28]] },
        { y: 0.870, rx: 0.129 + outfitOffset, rz: 0.085 + outfitOffset, backBoost: 0.013, boneWeights: [[bHips, 0.58], [bSpine, 0.42]] },
      ],
      28,
      false,
      false,
      'y',
    ),
  ];
  const trimGeo = track(mergeRawParts(trimParts));
  const trimMorph = buildBodyMorphTargets(trimGeo, false);
  trimGeo.morphAttributes.position = trimMorph.morphAttributes;

  const outfitTrimMesh = new THREE.SkinnedMesh(trimGeo, outfitTrimMat);
  outfitTrimMesh.name = 'outfit_pastel_trim';
  outfitTrimMesh.castShadow = true;
  outfitTrimMesh.frustumCulled = false;
  outfitTrimMesh.morphTargetDictionary = trimMorph.dictionary;
  outfitTrimMesh.morphTargetInfluences = new Array(SOFIA_MORPH_NAMES.length).fill(0);
  outfitTrimMesh.bind(sharedSkeleton, new THREE.Matrix4());
  modelScene.add(outfitTrimMesh);

  // --- Root Wrapper (bottom-center grounded at y = 0, exact 1.50 m height) ---
  const rootWrapper = new THREE.Group();
  rootWrapper.name = 'LoadedCharacterRoot';
  rootWrapper.add(modelScene);
  rootWrapper.updateMatrixWorld(true);

  const allMeshes: THREE.Mesh[] = [
    bodyMesh,
    headMesh,
    eyelidLeft,
    eyelidRight,
    hairMesh,
    glassesMesh,
    lensesMesh,
    earringsMesh,
    earringHooksMesh,
    outfitPastelMesh,
    outfitTrimMesh,
  ];

  let vertexCount = 0;
  allMeshes.forEach((m) => {
    const p = m.geometry.getAttribute('position');
    if (p) vertexCount += p.count;
  });

  // --- Morph Target Sync ---
  const morphMeshes = [bodyMesh, headMesh, outfitPastelMesh, outfitTrimMesh];
  const morphState: SofiaMorphPreset = { ...SOFIA_DEFAULT_MORPHS };

  const setMorph = (name: keyof SofiaMorphPreset, rawValue: number) => {
    const val = Math.max(0, Math.min(1, rawValue));
    morphState[name] = val;
    if (name === 'blink_L') {
      if (eyelidLeft.morphTargetInfluences) eyelidLeft.morphTargetInfluences[0] = val;
      return;
    }
    if (name === 'blink_R') {
      if (eyelidRight.morphTargetInfluences) eyelidRight.morphTargetInfluences[0] = val;
      return;
    }
    morphMeshes.forEach((m) => {
      const idx = m.morphTargetDictionary?.[name];
      if (idx !== undefined && m.morphTargetInfluences) {
        m.morphTargetInfluences[idx] = val;
      }
    });
  };

  // Apply initial default Sofia proportions
  (Object.keys(SOFIA_DEFAULT_MORPHS) as Array<keyof SofiaMorphPreset>).forEach((k) => {
    setMorph(k, SOFIA_DEFAULT_MORPHS[k]);
  });

  // --- VRM-style Spring Bone Runtime State ---
  const springStates = SOFIA_SPRING_BONES.map((cfg) => {
    const bone = boneByName.get(cfg.boneName);
    return {
      cfg,
      bone,
      restQuat: bone ? bone.quaternion.clone() : new THREE.Quaternion(),
      angleX: 0,
      angleZ: 0,
      velX: 0,
      velZ: 0,
    };
  });
  const headBone = bones[bHead];
  const prevHeadPos = new THREE.Vector3();
  headBone.getWorldPosition(prevHeadPos);
  const headVel = new THREE.Vector3();

  // Organic blink + warm emotional smile state (Idea #3!)
  let blinkTimer = 2.4;
  let blinkProgress = -1;

  const update = (dt: number, elapsed: number, closenessWeight = 0) => {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

    // 1) Update VRM-style Spring Bones from head world velocity + subtle breeze sway
    headBone.getWorldPosition(_tmpV);
    _tmpV2.subVectors(_tmpV, prevHeadPos).divideScalar(safeDt);
    headVel.lerp(_tmpV2, Math.min(1, safeDt * 14));
    prevHeadPos.copy(_tmpV);

    const breezeX = Math.sin(elapsed * 1.35) * 0.032 + Math.sin(elapsed * 2.9) * 0.012;
    const breezeZ = Math.cos(elapsed * 1.15) * 0.025;

    springStates.forEach((st, idx) => {
      if (!st.bone) return;
      const phase = idx * 0.85;
      const targetX = THREE.MathUtils.clamp(
        headVel.z * 0.14 + breezeX + Math.sin(elapsed * 1.8 + phase) * 0.016,
        -st.cfg.maxAngleRad,
        st.cfg.maxAngleRad,
      );
      const targetZ = THREE.MathUtils.clamp(
        -headVel.x * 0.14 + breezeZ + Math.cos(elapsed * 1.5 + phase) * 0.018,
        -st.cfg.maxAngleRad,
        st.cfg.maxAngleRad,
      );

      // Damped harmonic spring
      const accX = (targetX - st.angleX) * st.cfg.stiffness - st.velX * st.cfg.drag * 18;
      const accZ = (targetZ - st.angleZ) * st.cfg.stiffness - st.velZ * st.cfg.drag * 18;
      st.velX += accX * safeDt;
      st.velZ += accZ * safeDt;
      st.angleX = THREE.MathUtils.clamp(st.angleX + st.velX * safeDt, -st.cfg.maxAngleRad, st.cfg.maxAngleRad);
      st.angleZ = THREE.MathUtils.clamp(st.angleZ + st.velZ * safeDt, -st.cfg.maxAngleRad, st.cfg.maxAngleRad);

      _tmpEuler.set(st.angleX, 0, st.angleZ, 'XYZ');
      _tmpQ.setFromEuler(_tmpEuler);
      _tmpQ2.copy(st.restQuat).multiply(_tmpQ);
      st.bone.quaternion.copy(_tmpQ2);
    });

    // 2) Emotional presence: organic periodic blink + gentle living smile boost
    blinkTimer -= safeDt;
    if (blinkTimer <= 0 && blinkProgress < 0) {
      blinkProgress = 0;
      blinkTimer = 3.0 + Math.random() * 2.6;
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

    const warmSmile = THREE.MathUtils.clamp(
      0.28 + Math.sin(elapsed * 0.7) * 0.08 + closenessWeight * 0.42,
      0,
      1,
    );
    setMorph('smile_soft', warmSmile);
  };

  const setOutfit = (outfit: SofiaOutfitId) => {
    const showPastel = outfit === 'pastel';
    outfitPastelMesh.visible = showPastel;
    outfitTrimMesh.visible = showPastel;
  };

  const setAccessories = (opts: { glasses?: boolean; earrings?: boolean }) => {
    if (opts.glasses !== undefined) {
      glassesMesh.visible = opts.glasses;
      lensesMesh.visible = opts.glasses;
    }
    if (opts.earrings !== undefined) {
      earringsMesh.visible = opts.earrings;
      earringHooksMesh.visible = opts.earrings;
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return {
    loaded: {
      rootWrapper,
      modelScene,
      animations: [],
      meshes: allMeshes,
      bones,
      baseHeight: 1.5,
      meta: {
        name: 'Sofia (Base Estilizada)',
        fileUrl: 'procedural://sofia-stylized',
        meshCount: allMeshes.length,
        boneCount: bones.length,
        vertexCount,
        textureCount: [faceTex, hairTex, knitTex].filter(Boolean).length,
        animations: [],
        author: 'ENTRE LA NADA Y EL TODO (Propia)',
      },
    },
    rimUniforms,
    setOutfit,
    setMorph,
    setAccessories,
    update,
    dispose,
  };
}
