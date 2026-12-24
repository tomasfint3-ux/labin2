import * as THREE from 'three';

export interface FirewatchRimUniforms {
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uRimPower: { value: number };
  uShadowTint: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uWarmGlow: { value: number };
}

export interface StylizedMaterialOptions {
  color: string;
  map?: THREE.Texture | null;
  roughness?: number;
  metalness?: number;
  rimColor?: string;
  rimStrength?: number;
  rimPower?: number;
  shadowTint?: string;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  side?: THREE.Side;
}

/**
 * Creates a soft-PBR stylized MeshStandardMaterial inspired by Firewatch + Kingdom Hearts / Kena:
 * - Preserves full Three.js PBR lighting, shadows, skinning, and morphTargets.
 * - Injects a warm/cool horizon Fresnel rim-light, Golden Hour Glow, and subtle warm shadow wrap
 *   via onBeforeCompile (no harsh black toon outlines).
 */
export function createFirewatchStylizedMaterial(
  options: StylizedMaterialOptions,
  sharedRimUniforms?: FirewatchRimUniforms,
): { material: THREE.MeshStandardMaterial; uniforms: FirewatchRimUniforms } {
  const uniforms: FirewatchRimUniforms = sharedRimUniforms ?? {
    uRimColor: { value: new THREE.Color(options.rimColor ?? '#ffcf9e') },
    uRimStrength: { value: options.rimStrength ?? 0.42 },
    uRimPower: { value: options.rimPower ?? 2.8 },
    uShadowTint: { value: new THREE.Color(options.shadowTint ?? '#d99a82') },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    uWarmGlow: { value: 0.22 },
  };

  const localRimStrength = options.rimStrength ?? 0.42;
  const localRimPower = options.rimPower ?? 2.8;
  const localShadowTint = new THREE.Color(options.shadowTint ?? '#d99a82');

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options.color),
    map: options.map ?? null,
    roughness: options.roughness ?? 0.68,
    metalness: options.metalness ?? 0.0,
    transparent: Boolean(options.transparent),
    opacity: options.opacity ?? 1,
    depthWrite: options.depthWrite ?? !options.transparent,
    side: options.side ?? THREE.FrontSide,
  });

  if (mat.map) {
    mat.map.colorSpace = THREE.SRGBColorSpace;
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFwRimColor = uniforms.uRimColor;
    shader.uniforms.uFwRimStrength = { value: localRimStrength };
    shader.uniforms.uFwRimPower = { value: localRimPower };
    shader.uniforms.uFwShadowTint = { value: localShadowTint };
    shader.uniforms.uFwSunDir = uniforms.uSunDir;
    shader.uniforms.uFwGlobalRimScale = uniforms.uRimStrength;
    shader.uniforms.uFwWarmGlow = uniforms.uWarmGlow;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uFwRimColor;
uniform float uFwRimStrength;
uniform float uFwRimPower;
uniform vec3 uFwShadowTint;
uniform vec3 uFwSunDir;
uniform float uFwGlobalRimScale;
uniform float uFwWarmGlow;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
  vec3 nView = normalize( normal );
  vec3 vDir = normalize( vViewPosition );
  float ndotv = clamp( dot( nView, vDir ), 0.0, 1.0 );
  float fresnel = pow( 1.0 - ndotv, uFwRimPower );
  float upBias = smoothstep( -0.45, 0.75, nView.y );
  vec3 rimGlow = uFwRimColor * fresnel * ( 0.45 + 0.55 * upBias ) * uFwRimStrength * uFwGlobalRimScale;

  // Golden Hour Glow: soft warm peach wrap + horizon translucency when sunset or close up
  float goldenFactor = clamp( uFwWarmGlow, 0.0, 1.15 );
  float softWrap = pow( 1.0 - ndotv, 1.65 );
  vec3 goldenPeach = vec3( 1.0, 0.72, 0.48 );
  vec3 goldenGlow = goldenPeach * softWrap * ( 0.08 + 0.14 * goldenFactor ) * goldenFactor;

  // Soft warm subsurface-like shadow lift (KH/Kena soft skin feel, zero harsh banding)
  float luma = dot( gl_FragColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
  float shadowMask = 1.0 - smoothstep( 0.08, 0.48, luma );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, gl_FragColor.rgb * ( vec3( 0.88 ) + uFwShadowTint * 0.42 ), shadowMask * ( 0.28 + 0.12 * goldenFactor ) );
  gl_FragColor.rgb += rimGlow + goldenGlow;
}
#include <dithering_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `fw-stylized-v2-${localRimStrength.toFixed(2)}-${localRimPower.toFixed(1)}`;

  return { material: mat, uniforms };
}
