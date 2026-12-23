import * as THREE from 'three';

export interface StudioTextureSet {
  clayBump: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  fabricRoughness: THREE.CanvasTexture;
  brushedMetalBump: THREE.CanvasTexture;
  toonGradient: THREE.DataTexture;
  floorLight: THREE.CanvasTexture;
  floorDark: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  rulerScale: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(size: number, height = size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureRepeatTexture(tex: THREE.CanvasTexture, repeatX: number, repeatY: number, anisotropy: number, isColor: boolean) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createStudioTextures(maxAnisotropy: number): StudioTextureSet {
  const rand = seededRandom(4207);

  // 1. Subtle architectural clay micro-grain bump map
  const [clayCanvas, clayCtx] = makeCanvas(256);
  const clayImg = clayCtx.createImageData(256, 256);
  for (let i = 0; i < clayImg.data.length; i += 4) {
    const n = Math.floor(118 + rand() * 28);
    clayImg.data[i] = n;
    clayImg.data[i + 1] = n;
    clayImg.data[i + 2] = n;
    clayImg.data[i + 3] = 255;
  }
  clayCtx.putImageData(clayImg, 0, 0);
  // Subtle sculpted thumb-stroke striations
  clayCtx.strokeStyle = 'rgba(255,255,255,0.06)';
  clayCtx.lineWidth = 2;
  for (let i = 0; i < 60; i++) {
    const y = rand() * 256;
    clayCtx.beginPath();
    clayCtx.moveTo(0, y);
    clayCtx.bezierCurveTo(85, y + (rand() - 0.5) * 16, 170, y + (rand() - 0.5) * 16, 256, y);
    clayCtx.stroke();
  }
  const clayBump = configureRepeatTexture(new THREE.CanvasTexture(clayCanvas), 3, 3, maxAnisotropy, false);

  // 2. Technical woven undersuit fabric bump & roughness maps
  const [fabBumpCanvas, fabBumpCtx] = makeCanvas(256);
  const [fabRoughCanvas, fabRoughCtx] = makeCanvas(256);
  fabBumpCtx.fillStyle = '#6e6e6e';
  fabBumpCtx.fillRect(0, 0, 256, 256);
  fabRoughCtx.fillStyle = '#c8c8c8';
  fabRoughCtx.fillRect(0, 0, 256, 256);

  const cell = 8;
  for (let y = 0; y < 256; y += cell) {
    for (let x = 0; x < 256; x += cell) {
      const alt = ((x / cell) + (y / cell)) % 2 === 0;
      fabBumpCtx.fillStyle = alt ? '#a2a2a2' : '#585858';
      fabBumpCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      fabBumpCtx.fillStyle = alt ? '#858585' : '#424242';
      fabBumpCtx.fillRect(x + 2, y + 2, cell - 4, cell - 4);

      fabRoughCtx.fillStyle = alt ? '#a8a8a8' : '#e0e0e0';
      fabRoughCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }
  // Micro hexagonal seam overlay for game armor feel
  fabBumpCtx.strokeStyle = 'rgba(255,255,255,0.12)';
  fabBumpCtx.lineWidth = 1;
  for (let y = 0; y < 256; y += 32) {
    fabBumpCtx.beginPath();
    fabBumpCtx.moveTo(0, y);
    fabBumpCtx.lineTo(256, y);
    fabBumpCtx.stroke();
  }
  const fabricBump = configureRepeatTexture(new THREE.CanvasTexture(fabBumpCanvas), 5, 5, maxAnisotropy, false);
  const fabricRoughness = configureRepeatTexture(new THREE.CanvasTexture(fabRoughCanvas), 5, 5, maxAnisotropy, false);

  // 3. Brushed satin titanium bump map
  const [metalCanvas, metalCtx] = makeCanvas(256);
  metalCtx.fillStyle = '#808080';
  metalCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const v = Math.floor(110 + rand() * 36);
    metalCtx.fillStyle = `rgb(${v},${v},${v})`;
    metalCtx.fillRect(0, y, 256, 1);
  }
  // Precision machined panel seam lines
  metalCtx.strokeStyle = 'rgba(30,30,30,0.45)';
  metalCtx.lineWidth = 1.5;
  metalCtx.beginPath();
  metalCtx.moveTo(0, 128);
  metalCtx.lineTo(256, 128);
  metalCtx.stroke();
  const brushedMetalBump = configureRepeatTexture(new THREE.CanvasTexture(metalCanvas), 2, 2, maxAnisotropy, false);

  // 4. Stepped cel-shading ramp DataTexture (for stylized indie-game mode)
  const toonSteps = new Uint8Array([
    72, 130, 198, 255,
  ]);
  const toonGradient = new THREE.DataTexture(toonSteps, toonSteps.length, 1, THREE.RedFormat);
  toonGradient.minFilter = THREE.NearestFilter;
  toonGradient.magFilter = THREE.NearestFilter;
  toonGradient.generateMipmaps = false;
  toonGradient.needsUpdate = true;

  // 5. Calibrated studio turntable floor grid textures (Light & Dark themes)
  const createFloorTex = (dark: boolean): THREE.CanvasTexture => {
    const [canvas, ctx] = makeCanvas(1024);
    ctx.fillStyle = dark ? '#1d222b' : '#dfe3ea';
    ctx.fillRect(0, 0, 1024, 1024);

    // Subtle radial vignette
    const grad = ctx.createRadialGradient(512, 512, 40, 512, 512, 512);
    if (dark) {
      grad.addColorStop(0, 'rgba(56, 66, 84, 0.35)');
      grad.addColorStop(0.7, 'rgba(26, 31, 40, 0.0)');
      grad.addColorStop(1, 'rgba(12, 15, 20, 0.55)');
    } else {
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
      grad.addColorStop(0.7, 'rgba(223, 227, 234, 0.0)');
      grad.addColorStop(1, 'rgba(180, 189, 204, 0.38)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 1024);

    // Fine 25cm grid subdivisions
    const minorStep = 64;
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(51, 65, 85, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 1024; i += minorStep) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 1024);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(1024, i);
      ctx.stroke();
    }

    // Major 1m lines
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(30, 41, 59, 0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 1024; i += 256) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 1024);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(1024, i);
      ctx.stroke();
    }

    // Center world axes crosshair (X = subtle red, Z = subtle blue)
    ctx.strokeStyle = dark ? 'rgba(239, 68, 68, 0.45)' : 'rgba(220, 38, 38, 0.38)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(512, 512);
    ctx.lineTo(1024, 512);
    ctx.stroke();

    ctx.strokeStyle = dark ? 'rgba(59, 130, 246, 0.5)' : 'rgba(37, 99, 235, 0.42)';
    ctx.beginPath();
    ctx.moveTo(512, 512);
    ctx.lineTo(512, 1024);
    ctx.stroke();

    // Concentric calibration rings
    ctx.strokeStyle = dark ? 'rgba(203, 213, 225, 0.16)' : 'rgba(30, 41, 59, 0.15)';
    ctx.lineWidth = 2;
    [130, 260, 410].forEach((r) => {
      ctx.beginPath();
      ctx.arc(512, 512, r, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Forward indicator arrow (+Z)
    ctx.fillStyle = dark ? 'rgba(59, 130, 246, 0.65)' : 'rgba(37, 99, 235, 0.55)';
    ctx.beginPath();
    ctx.moveTo(512, 656);
    ctx.lineTo(501, 636);
    ctx.lineTo(523, 636);
    ctx.closePath();
    ctx.fill();

    // Degree tick marks around outer calibration circle
    ctx.strokeStyle = dark ? 'rgba(203, 213, 225, 0.25)' : 'rgba(30, 41, 59, 0.22)';
    ctx.lineWidth = 2;
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = (deg * Math.PI) / 180;
      const rInner = deg % 45 === 0 ? 394 : 402;
      const rOuter = 410;
      ctx.beginPath();
      ctx.moveTo(512 + Math.cos(rad) * rInner, 512 + Math.sin(rad) * rInner);
      ctx.lineTo(512 + Math.cos(rad) * rOuter, 512 + Math.sin(rad) * rOuter);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = maxAnisotropy;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const floorLight = createFloorTex(false);
  const floorDark = createFloorTex(true);

  // 6. Soft radial contact shadow directly beneath the character
  const [shadowCanvas, shadowCtx] = makeCanvas(256);
  const sGrad = shadowCtx.createRadialGradient(128, 128, 8, 128, 128, 120);
  sGrad.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
  sGrad.addColorStop(0.42, 'rgba(15, 23, 42, 0.24)');
  sGrad.addColorStop(0.75, 'rgba(15, 23, 42, 0.06)');
  sGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  shadowCtx.fillStyle = sGrad;
  shadowCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;

  // 7. Vertical metric height ruler texture (0.0m - 2.2m)
  const [rulerCanvas, rulerCtx] = makeCanvas(160, 1024);
  rulerCtx.fillStyle = 'rgba(241, 245, 249, 0.0)';
  rulerCtx.clearRect(0, 0, 160, 1024);
  const maxMeters = 2.2;
  rulerCtx.font = '600 22px "JetBrains Mono", monospace';
  rulerCtx.textBaseline = 'middle';
  rulerCtx.textAlign = 'left';

  for (let cm = 0; cm <= 220; cm += 10) {
    const t = cm / (maxMeters * 100);
    const y = 1004 - t * 980;
    const major = cm % 50 === 0;
    rulerCtx.fillStyle = major ? '#334155' : '#64748b';
    rulerCtx.fillRect(10, y - 1.5, major ? 44 : 24, major ? 3 : 2);
    if (cm % 20 === 0) {
      rulerCtx.fillStyle = major ? '#0f172a' : '#475569';
      rulerCtx.fillText(`${(cm / 100).toFixed(1)}m`, 62, y);
    }
  }
  const rulerScale = new THREE.CanvasTexture(rulerCanvas);
  rulerScale.anisotropy = maxAnisotropy;
  rulerScale.colorSpace = THREE.SRGBColorSpace;
  rulerScale.needsUpdate = true;

  return {
    clayBump,
    fabricBump,
    fabricRoughness,
    brushedMetalBump,
    toonGradient,
    floorLight,
    floorDark,
    contactShadow,
    rulerScale,
    dispose: () => {
      clayBump.dispose();
      fabricBump.dispose();
      fabricRoughness.dispose();
      brushedMetalBump.dispose();
      toonGradient.dispose();
      floorLight.dispose();
      floorDark.dispose();
      contactShadow.dispose();
      rulerScale.dispose();
    },
  };
}
