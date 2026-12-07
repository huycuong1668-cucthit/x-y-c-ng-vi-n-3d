import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinnedScene } from 'three/addons/utils/SkeletonUtils.js';
import { getProceduralTextures } from './textures';

export type AssetCategory = 'character' | 'attraction' | 'environment' | 'material' | 'audio';

export const sharedShaderUniforms = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3).normalize() },
  uNightFactor: { value: 0 },
};

const gltfCache = new Map<string, Promise<GLTF>>();
let sharedGltfLoader: GLTFLoader | null = null;

/**
 * Configures a shared high-performance GLTFLoader supporting Draco mesh compression,
 * Meshopt decoding, KTX2 GPU-compressed textures, and automatic in-memory caching.
 */
export function getOptimizedGLTFLoader(renderer?: THREE.WebGLRenderer): GLTFLoader {
  if (!sharedGltfLoader) {
    const loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    draco.preload();
    loader.setDRACOLoader(draco);
    loader.setMeshoptDecoder(MeshoptDecoder);
    if (renderer) {
      const ktx2 = new KTX2Loader();
      ktx2.setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/basis/');
      ktx2.detectSupport(renderer);
      loader.setKTX2Loader(ktx2);
    }
    sharedGltfLoader = loader;
  }
  return sharedGltfLoader;
}

export async function loadOptimizedGLTF(
  url: string,
  options: { renderer?: THREE.WebGLRenderer; castShadow?: boolean; receiveShadow?: boolean } = {},
): Promise<THREE.Object3D> {
  let promise = gltfCache.get(url);
  if (!promise) {
    const loader = getOptimizedGLTFLoader(options.renderer);
    promise = loader.loadAsync(url);
    gltfCache.set(url, promise);
  }
  const gltf = await promise;
  const cloned = cloneSkinnedScene(gltf.scene);
  cloned.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = options.castShadow ?? true;
      m.receiveShadow = options.receiveShadow ?? true;
    }
  });
  return cloned;
}

export function createDistanceLOD(
  highDetail: THREE.Object3D,
  lowDetail: THREE.Object3D,
  switchDistance = 58,
): THREE.LOD {
  const lod = new THREE.LOD();
  lod.addLevel(highDetail, 0);
  lod.addLevel(lowDetail, switchDistance);
  return lod;
}

/**
 * Ensures `uv2` attribute exists on BufferGeometry so `aoMap` samples properly in Three.js.
 */
export function ensureUv2<T extends THREE.BufferGeometry>(geo: T): T {
  const uv = geo.getAttribute('uv');
  if (uv && !geo.getAttribute('uv2')) {
    geo.setAttribute('uv2', uv.clone());
  }
  return geo;
}

/**
 * Generates a 100% local equirectangular HDR texture representing a physical
 * atmospheric sky dome, bright sun disc, warm horizon scattering, and ground bounce.
 * Uses HalfFloatType on mobile or GPUs without OES_texture_float_linear for fast Android compatibility.
 */
export function createProceduralHdrEnv(renderer: THREE.WebGLRenderer, lowPower = false): THREE.Texture {
  const gl = renderer.getContext();
  const supportsFloatLinear = Boolean(gl.getExtension('OES_texture_float_linear'));
  const useHalfFloat = lowPower || !supportsFloatLinear;
  const width = useHalfFloat ? 128 : 256;
  const height = useHalfFloat ? 64 : 128;
  const floatData = new Float32Array(width * height * 4);

  const sunDir = new THREE.Vector3(0.52, 0.68, 0.45).normalize();
  const dir = new THREE.Vector3();

  for (let y = 0; y < height; y++) {
    const v = 1 - (y + 0.5) / height; // 1 = top (+Y), 0 = bottom (-Y)
    const theta = (1 - v) * Math.PI; // 0 = zenith, PI = nadir
    const sinTheta = Math.sin(theta);
    const cosTheta = Math.cos(theta);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const phi = u * Math.PI * 2;

      dir.set(
        -sinTheta * Math.sin(phi),
        cosTheta,
        -sinTheta * Math.cos(phi),
      );

      let r = 0;
      let g = 0;
      let b = 0;

      if (dir.y >= 0) {
        const elev = Math.pow(dir.y, 0.48);
        // Horizon warm haze -> deep azure zenith
        r = THREE.MathUtils.lerp(0.88, 0.16, elev);
        g = THREE.MathUtils.lerp(0.93, 0.44, elev);
        b = THREE.MathUtils.lerp(1.02, 0.96, elev);

        // Soft atmospheric sun halo + intense HDR sun core
        const sunDot = Math.max(0, dir.dot(sunDir));
        const halo = Math.pow(sunDot, 18) * 1.4;
        const disk = sunDot > 0.992 ? THREE.MathUtils.smoothstep(sunDot, 0.992, 0.9985) * 9.5 : 0;
        r += halo * 1.15 + disk * 1.1;
        g += halo * 0.95 + disk * 0.98;
        b += halo * 0.65 + disk * 0.82;
      } else {
        // Ground bounce (natural lush park green + warm plaza stone)
        const depth = Math.min(1, -dir.y * 2.5);
        r = THREE.MathUtils.lerp(0.45, 0.14, depth);
        g = THREE.MathUtils.lerp(0.50, 0.22, depth);
        b = THREE.MathUtils.lerp(0.46, 0.13, depth);
      }

      const idx = (y * width + x) * 4;
      floatData[idx] = r;
      floatData[idx + 1] = g;
      floatData[idx + 2] = b;
      floatData[idx + 3] = 1.0;
    }
  }

  let hdrTex: THREE.DataTexture;
  if (useHalfFloat) {
    const halfData = new Uint16Array(floatData.length);
    for (let i = 0; i < floatData.length; i++) {
      halfData[i] = THREE.DataUtils.toHalfFloat(floatData[i]);
    }
    hdrTex = new THREE.DataTexture(halfData, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  } else {
    hdrTex = new THREE.DataTexture(floatData, width, height, THREE.RGBAFormat, THREE.FloatType);
  }
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  hdrTex.colorSpace = THREE.LinearSRGBColorSpace;
  hdrTex.magFilter = THREE.LinearFilter;
  hdrTex.minFilter = THREE.LinearFilter;
  hdrTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(hdrTex).texture;
  hdrTex.dispose();
  pmrem.dispose();
  return envMap;
}

/**
 * Creates a physical PBR water material enhanced with animated Gerstner wave ripples,
 * Fresnel reflection sheen, and subtle foam rim highlights.
 */
export function createRealisticWaterMaterial(tint = '#0369a1'): THREE.MeshPhysicalMaterial {
  const tex = getProceduralTextures();
  const mat = new THREE.MeshPhysicalMaterial({
    color: tint,
    roughness: 0.06,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.333,
    reflectivity: 0.96,
    envMapIntensity: 1.85,
    normalMap: tex.waterNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    transparent: true,
    opacity: 0.84,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = sharedShaderUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        varying vec3 vWaterWorldPos;
        varying vec3 vWaterLocalPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWaterLocalPos = position;
        vec4 wpTmp = modelMatrix * vec4(transformed, 1.0);
        float distC = length(position.xz);
        float w1 = sin(wpTmp.x * 1.55 + uWaterTime * 2.15) * cos(wpTmp.z * 1.35 - uWaterTime * 1.65);
        float w2 = sin((wpTmp.x * 0.8 + wpTmp.z * 1.1) * 2.75 - uWaterTime * 2.85);
        float w3 = cos((wpTmp.x * 1.3 - wpTmp.z * 0.9) * 3.8 + uWaterTime * 3.4);
        float radial = sin(distC * 5.2 - uWaterTime * 4.4) * exp(-distC * 0.26);
        transformed.y += (w1 * 0.022 + w2 * 0.012 + w3 * 0.007 + radial * 0.026);
        vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        varying vec3 vWaterWorldPos;
        varying vec3 vWaterLocalPos;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float rDist = length(vWaterLocalPos.xz);
        float rWave = sin(rDist * 6.5 - uWaterTime * 4.6) * exp(-rDist * 0.28);
        float c1 = sin(vWaterWorldPos.x * 3.4 + uWaterTime * 2.4 + sin(vWaterWorldPos.z * 2.6 - uWaterTime * 1.8));
        float c2 = cos(vWaterWorldPos.z * 3.8 - uWaterTime * 2.1 + cos(vWaterWorldPos.x * 2.9 + uWaterTime * 2.2));
        float caustic = pow(max(0.0, (c1 * c2) * 0.5 + 0.5), 4.5);
        float glint = pow(max(0.0, sin(vWaterWorldPos.x * 5.4 + uWaterTime * 3.2) * cos(vWaterWorldPos.z * 5.1 - uWaterTime * 2.7)), 8.0);
        float crestRing = smoothstep(0.18, 0.65, rWave);
        float depthFade = clamp(rDist * 0.14, 0.0, 0.35);
        gl_FragColor.rgb = mix(gl_FragColor.rgb * 0.88, vec3(0.04, 0.42, 0.62), depthFade * 0.45);
        gl_FragColor.rgb += vec3(0.11, 0.24, 0.30) * caustic;
        gl_FragColor.rgb += vec3(0.30, 0.44, 0.52) * (glint + crestRing * 0.24);
        #include <dithering_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'aaa-realistic-water-v2';
  return mat;
}

/**
 * Adds organic wind sway to foliage materials (supports InstancedMesh & normal Mesh).
 */
export function applyWindSwayShader(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  amplitude = 0.09,
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = sharedShaderUniforms.uTime;
    shader.uniforms.uWindAmp = { value: amplitude };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindAmp;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wPos = instanceMatrix * wPos;
        #endif
        wPos = modelMatrix * wPos;
        float swayWeight = clamp((transformed.y + 0.5) * 0.45, 0.0, 1.5);
        float gust = sin(uWindTime * 1.55 + wPos.x * 0.18 + wPos.z * 0.14);
        float flutter = cos(uWindTime * 3.1 + wPos.x * 0.45 - wPos.z * 0.38) * 0.35;
        transformed.x += (gust + flutter) * uWindAmp * swayWeight;
        transformed.z += (gust * 0.65 - flutter) * uWindAmp * swayWeight;`,
      );
  };
  mat.customProgramCacheKey = () => `aaa-wind-foliage-${amplitude.toFixed(2)}`;
}

/**
 * Creates a beveled extruded architectural facade/arch/panel cleanly centered on X/Z.
 */
export function createBeveledArchGeometry(
  width: number,
  height: number,
  depth: number,
  archWidthRatio = 0.52,
  archHeightRatio = 0.68,
  bevelSize = 0.06,
): THREE.ExtrudeGeometry {
  const hw = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height);
  shape.lineTo(-hw, height);
  shape.closePath();

  const aw = (width * archWidthRatio) / 2;
  const ah = height * archHeightRatio;
  if (aw > 0.15 && ah > 0.25) {
    const hole = new THREE.Path();
    hole.moveTo(-aw, 0);
    hole.lineTo(aw, 0);
    hole.lineTo(aw, ah * 0.65);
    hole.absarc(0, ah * 0.65, aw, 0, Math.PI, false);
    hole.lineTo(-aw, 0);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 14,
  });
  geo.translate(0, 0, -depth / 2);
  return ensureUv2(geo);
}

/**
 * Creates a beveled pitched gable / decorative pediment geometry.
 */
export function createBeveledGableGeometry(
  width: number,
  peakHeight: number,
  depth: number,
  bevelSize = 0.06,
): THREE.ExtrudeGeometry {
  const hw = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(0, peakHeight);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  return ensureUv2(geo);
}
