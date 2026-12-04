import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDING_MAP, GRID_SIZE, STAFF_ROLE_INFO } from '../data/catalog';
import {
  CameraMode,
  CharacterAnimAction,
  GraphicsQuality,
  HeatmapMode,
  PathNode,
  PlacedBuilding,
  WeatherType,
} from '../types/game';
import { AnimatedBuildingHandle, buildProceduralBuilding, getFinishProps } from './models';
import { applyWindSwayShader, createProceduralHdrEnv, ensureUv2, sharedShaderUniforms } from './assetPipeline';
import { createSkinnedCharacter, SkinnedCharacterHandle } from './characters';
import { getProceduralTextures } from './textures';
import { detectRecommendedQuality, isMobileOrTabletDevice } from './deviceDetect';
import { inputBridge } from './inputBridge';
import {
  getLiveTimeOfDay,
  isBuildingOperatingNow,
  MAX_LITTER,
  MAX_NPCS,
  MAX_PETS,
  MAX_STAFF,
  useParkStore,
} from '../store/useParkStore';

const ENCLOSED_BUILDING_IDS = new Set([
  'cinema_4d',
  'vr_dome',
  'arcade_hall',
  'haunted_house',
  'restroom',
  'restaurant',
  'cafe',
  'souvenir_shop',
  'medical_center',
  'first_aid',
  'park_hotel',
  'park_motel',
]);

const _vec3 = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();
const _seatPos = new THREE.Vector3();
const _seatQuat = new THREE.Quaternion();
const _partOffset = new THREE.Vector3();
const _partQuat = new THREE.Quaternion();

export function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

interface FireworkParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

export class ParkSceneEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;
  private clock = new THREE.Clock();

  // Lighting, Sky & Post-Processing
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private colorGradePass: ShaderPass | null = null;
  private hdrEnvMap: THREE.Texture | null = null;
  private skyDome: THREE.Mesh;
  private skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uNightFactor: { value: number };
  };
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private skyColor = new THREE.Color('#87ceeb');
  private skyTopColor = new THREE.Color('#1d4ed8');
  private fog: THREE.FogExp2;

  // Ground & Grid & Zones
  private groundMesh: THREE.Mesh;
  private gridHelper: THREE.GridHelper;
  private zoneGroup = new THREE.Group();
  private zoneSignature = '';

  // Dynamic Entities & Shared Path Resources
  private buildingHandles = new Map<string, AnimatedBuildingHandle>();
  private heroNpcPool = new Map<number, SkinnedCharacterHandle>();
  private heroStaffPool = new Map<string, SkinnedCharacterHandle>();
  private clownGearPool = new Map<string, { group: THREE.Group; wheel: THREE.Group; balloons: THREE.Group }>();
  private policeGunPool = new Map<string, THREE.Group>();
  private pickpocketPool = new Map<
    string,
    { group: THREE.Group; legL: THREE.Mesh; legR: THREE.Mesh; armL: THREE.Mesh; armR: THREE.Mesh; marker: THREE.Mesh }
  >();
  private firePool = new Map<
    string,
    { group: THREE.Group; flames: THREE.Mesh[]; smokes: THREE.Mesh[]; shockwave: THREE.Mesh; light: THREE.PointLight }
  >();
  private fireTruckPool = new Map<
    string,
    {
      group: THREE.Group;
      wheels: THREE.Mesh[];
      beaconRed: THREE.Mesh;
      beaconBlue: THREE.Mesh;
      turret: THREE.Group;
      waterStream: THREE.Mesh[];
      pointLight: THREE.PointLight;
    }
  >();
  private firefighterPool = new Map<
    string,
    {
      group: THREE.Group;
      legL: THREE.Mesh;
      legR: THREE.Mesh;
      armL: THREE.Mesh;
      armR: THREE.Mesh;
      waterStream: THREE.Mesh[];
    }
  >();
  private damageSmokePool = new Map<string, { group: THREE.Group; puffs: THREE.Mesh[] }>();
  private heroBudget = 30;
  private pathGroup = new THREE.Group();
  private pathMeshes = new Map<string, THREE.Object3D>();
  private pathStyleByKey = new Map<string, 'stone' | 'brick' | 'wood'>();
  private sharedCurbGeo: THREE.BoxGeometry;
  private sharedSlabGeo: THREE.BoxGeometry;
  private sharedCurbMats: { stone: THREE.MeshStandardMaterial; wood: THREE.MeshStandardMaterial };
  private sharedPathMats: {
    stone: THREE.MeshStandardMaterial;
    brick: THREE.MeshStandardMaterial;
    wood: THREE.MeshStandardMaterial;
  };

  // Store slice reference caches for O(1) skip
  private lastBuildingsRef: PlacedBuilding[] | null = null;
  private lastPathsRef: PathNode[] | null = null;
  private lastSelectedUid: string | null = null;
  private lastSelectedStaffId: string | null = null;
  private lastToolMode = '';
  private lastWeather: WeatherType = 'sunny';
  private lastGraphicsQuality: GraphicsQuality | null = null;
  private lastHeatmapMode: HeatmapMode = 'none';

  // Selection, 3D Transform Gizmo, Heatmaps & Ghost Preview
  private selectionRing: THREE.Mesh;
  private selectionFootprint: THREE.LineSegments;
  private gizmoGroup: THREE.Group;
  private gizmoHandles: THREE.Mesh[] = [];
  private gizmoDragAxis: 'x' | 'z' | null = null;
  private gizmoDragStartWorld = new THREE.Vector3();
  private gizmoOrigBuildingPos = new THREE.Vector2();
  private gizmoPreviewPos = new THREE.Vector2();
  private heatmapGroup = new THREE.Group();
  private ghostGroup: THREE.Group | null = null;
  private ghostDefId: string | null = null;
  private ghostOutlineMat: THREE.LineBasicMaterial | null = null;
  private ghostArrowMat: THREE.MeshBasicMaterial | null = null;
  private ghostValid = true;
  private ghostPos = new THREE.Vector3();

  // Night City Skyline
  private skylineWindowMats: THREE.MeshStandardMaterial[] = [];

  // Raycasting, Input & Adaptive Mobile Performance
  private isMobileDevice = isMobileOrTabletDevice();
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private pointerDownPos = new THREE.Vector2();
  private activePointers = new Set<number>();
  private touchDraggingGhost = false;
  private isPaintingPath = false;
  private lastRaycastTime = 0;
  private lastBuildRotation = 0;
  private lastBuildScale = 1;
  private lastCatalogId: string | null = null;
  private frameCount = 0;
  private fpsFrames = 0;
  private fpsWindowStart = performance.now();
  private lowFpsStrikes = 0;
  private highFpsStrikes = 0;
  private dynamicShadowDisabled = false;

  // Camera & Walkthrough State
  private keys: Record<string, boolean> = {};
  private fpYaw = 0;
  private fpPitch = -0.05;
  private isFpLooking = false;
  private lastPointer = new THREE.Vector2();
  private lastCameraMode: CameraMode = 'orbit';
  private cameraTransitionActive = false;
  private targetCamPos = new THREE.Vector3(38, 30, 56);
  private targetCamLook = new THREE.Vector3(0, 0, 12);
  private rideCamPos = new THREE.Vector3();
  private rideCamLook = new THREE.Vector3();
  private cinematicSpline: THREE.CatmullRomCurve3 | null = null;
  private cinematicProgress = 0;

  // Articulated Instanced Humans (Adults + Children)
  private npcBodyMesh: THREE.InstancedMesh;
  private npcHipsMesh: THREE.InstancedMesh;
  private npcHeadMesh: THREE.InstancedMesh;
  private npcNoseMesh: THREE.InstancedMesh;
  private npcHairMesh: THREE.InstancedMesh;
  private npcHatMesh: THREE.InstancedMesh;
  private npcArmLMesh: THREE.InstancedMesh;
  private npcArmRMesh: THREE.InstancedMesh;
  private npcHandLMesh: THREE.InstancedMesh;
  private npcHandRMesh: THREE.InstancedMesh;
  private npcLegLMesh: THREE.InstancedMesh;
  private npcLegRMesh: THREE.InstancedMesh;
  private npcShoeLMesh: THREE.InstancedMesh;
  private npcShoeRMesh: THREE.InstancedMesh;
  private npcBalloonMesh: THREE.InstancedMesh;
  private npcUmbrellaMesh: THREE.InstancedMesh;
  private npcShadowMesh: THREE.InstancedMesh;

  // Articulated Instanced Companion Pets
  private petBodyMesh: THREE.InstancedMesh;
  private petHeadMesh: THREE.InstancedMesh;
  private petSnoutMesh: THREE.InstancedMesh;
  private petEarLMesh: THREE.InstancedMesh;
  private petEarRMesh: THREE.InstancedMesh;
  private petCollarMesh: THREE.InstancedMesh;
  private petLegFLMesh: THREE.InstancedMesh;
  private petLegFRMesh: THREE.InstancedMesh;
  private petLegBLMesh: THREE.InstancedMesh;
  private petLegBRMesh: THREE.InstancedMesh;
  private petTailMesh: THREE.InstancedMesh;
  private petShadowMesh: THREE.InstancedMesh;

  // Articulated Instanced 3D Staff (7 Roles + Uniforms + Tools) & Litter
  private staffBodyMesh: THREE.InstancedMesh;
  private staffHipsMesh: THREE.InstancedMesh;
  private staffHeadMesh: THREE.InstancedMesh;
  private staffNoseMesh: THREE.InstancedMesh;
  private staffHairMesh: THREE.InstancedMesh;
  private staffHatMesh: THREE.InstancedMesh;
  private staffArmLMesh: THREE.InstancedMesh;
  private staffArmRMesh: THREE.InstancedMesh;
  private staffHandLMesh: THREE.InstancedMesh;
  private staffHandRMesh: THREE.InstancedMesh;
  private staffLegLMesh: THREE.InstancedMesh;
  private staffLegRMesh: THREE.InstancedMesh;
  private staffShoeLMesh: THREE.InstancedMesh;
  private staffShoeRMesh: THREE.InstancedMesh;
  private staffToolMesh: THREE.InstancedMesh;
  private staffShadowMesh: THREE.InstancedMesh;
  private litterMesh: THREE.InstancedMesh;

  // Weather & Fireworks
  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;
  private fireworkPoints: THREE.Points;
  private fireworkGeo: THREE.BufferGeometry;
  private fireworkParticles: FireworkParticle[] = [];
  private fireworkCooldown = 0;
  private cloudsGroup = new THREE.Group();

  // Unsubscribe listener
  private unsubscribeStore: () => void;

  constructor(container: HTMLElement, onContextLost?: () => void) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobileDevice,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, this.isMobileDevice ? 1.5 : 2),
    );
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      onContextLost?.();
    });

    this.scene = new THREE.Scene();
    this.scene.background = this.skyColor;
    this.fog = new THREE.FogExp2('#87ceeb', 0.0036);
    this.scene.fog = this.fog;

    // Atmospheric Gradient Sky Dome with Sun Halo & Twinkling Stars
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color('#1d4ed8') },
      uHorizonColor: { value: new THREE.Color('#bae6fd') },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3).normalize() },
      uNightFactor: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform float uNightFactor;
        varying vec3 vWorldPos;
        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.55));
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          col += vec3(1.0, 0.88, 0.65) * pow(sunDot, 28.0) * 0.45 * (1.0 - uNightFactor * 0.85);
          col += vec3(1.0, 0.96, 0.85) * smoothstep(0.997, 0.9995, sunDot) * (1.0 - uNightFactor * 0.7);
          if (uNightFactor > 0.05 && dir.y > 0.06) {
            float starVal = hash(floor(dir * 260.0));
            if (starVal > 0.9945) {
              col += vec3(0.9, 0.95, 1.0) * uNightFactor * ((starVal - 0.9945) * 180.0);
            }
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(280, 28, 18), skyMat);
    this.scene.add(this.skyDome);

    // Procedural Physical Atmospheric HDRI Environment (100% local, zero external fetches)
    this.hdrEnvMap = createProceduralHdrEnv(this.renderer, this.isMobileDevice || this.isSoftwareGl);
    this.scene.environment = this.hdrEnvMap;
    this.scene.environmentIntensity = 0.46;

    // Camera
    const cw = container.clientWidth || window.innerWidth;
    const ch = container.clientHeight || window.innerHeight;
    const aspect = cw / ch;
    this.camera = new THREE.PerspectiveCamera(46, aspect, 0.25, 480);
    this.camera.position.set(34, 26, 52);

    // Post-Processing: Subtle Bloom + Filmic Color Grading & Soft Vignette
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(cw, ch), 0.04, 0.25, 1.05);
      this.composer.addPass(this.bloomPass);
      this.colorGradePass = new ShaderPass({
        uniforms: {
          tDiffuse: { value: null },
          uNightFactor: { value: 0.0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform float uNightFactor;
          varying vec2 vUv;
          void main() {
            vec4 texel = texture2D(tDiffuse, vUv);
            vec3 col = texel.rgb;
            // Subtle S-curve contrast & natural saturation balance
            col = mix(col, col * col * (3.0 - 2.0 * col), 0.14);
            vec3 warmTint = mix(vec3(1.02, 1.0, 0.97), vec3(0.95, 0.98, 1.06), uNightFactor);
            col *= warmTint;
            // Gentle radial vignette so edges frame the park naturally
            float dist = distance(vUv, vec2(0.5));
            float vig = 1.0 - smoothstep(0.52, 1.25, dist) * 0.14;
            gl_FragColor = vec4(col * vig, texel.a);
          }
        `,
      });
      this.composer.addPass(this.colorGradePass);
      this.composer.addPass(new OutputPass());
    }

    // Orbit Controls (ground-parallel panning + responsive Android touch gestures)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.085;
    this.controls.screenSpacePanning = false;
    this.controls.panSpeed = 1.05;
    this.controls.rotateSpeed = this.isMobileDevice ? 0.72 : 0.85;
    this.controls.zoomSpeed = 1.1;
    this.controls.enableRotate = true;
    this.controls.enableZoom = true;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 155;
    this.controls.target.set(0, 0, 14);
    this.controls.addEventListener('start', () => {
      this.cameraTransitionActive = false;
    });

    // 3-Point Outdoor Lighting Rig (balanced natural daylight without harsh glare)
    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x3f6212, 0.62);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 1.56);
    this.sunLight.position.set(45, 65, 35);
    this.sunLight.castShadow = !this.isSoftwareGl;
    const initShadowRes = this.isMobileDevice ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(initShadowRes, initShadowRes);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 195;
    const d = this.isMobileDevice ? 44 : 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.024;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0xc7d2fe, 0.28);
    this.rimLight.position.set(-40, 28, -45);
    this.scene.add(this.rimLight);

    // Sculpted PBR Terrain (flat inside park zones, rolling perimeter hills with slope rock/soil tint)
    const tex = getProceduralTextures({
      maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy(),
      isMobile: this.isMobileDevice,
    });
    const groundGeo = new THREE.PlaneGeometry(380, 380, 96, 96);
    groundGeo.rotateX(-Math.PI / 2);
    const gPos = groundGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < gPos.count; i++) {
      const gx = gPos.getX(i);
      const gz = gPos.getZ(i);
      gPos.setY(i, this.groundHeightAt(gx, gz));
    }
    groundGeo.computeVertexNormals();
    ensureUv2(groundGeo);
    const gNorm = groundGeo.attributes.normal as THREE.BufferAttribute;
    const gColors = new Float32Array(gPos.count * 3);
    for (let i = 0; i < gPos.count; i++) {
      const gy = gPos.getY(i);
      const ny = gNorm.getY(i);
      const rockBlend = THREE.MathUtils.clamp((1 - ny) * 3.8 + Math.max(0, gy - 2.6) * 0.14, 0, 0.85);
      // Flat park grass stays true white so grassMap shines; outer hills blend warm granite/soil
      gColors[i * 3] = THREE.MathUtils.lerp(1.0, 0.72, rockBlend);
      gColors[i * 3 + 1] = THREE.MathUtils.lerp(1.0, 0.64, rockBlend);
      gColors[i * 3 + 2] = THREE.MathUtils.lerp(1.0, 0.54, rockBlend);
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(gColors, 3));

    this.groundMesh = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: tex.grassMap,
        normalMap: tex.grassNormalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: tex.grassRoughnessMap,
        aoMap: tex.grassAoMap,
        aoMapIntensity: 0.45,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.16,
      }),
    );
    this.groundMesh.receiveShadow = true;
    this.scene.add(this.groundMesh);

    // Subtle Grid Overlay (offset slightly above ground to prevent Z-fighting)
    this.gridHelper = new THREE.GridHelper(160, 40, 0xffffff, 0xffffff);
    this.gridHelper.position.y = 0.025;
    const gridMat = this.gridHelper.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.09;
    this.scene.add(this.gridHelper);

    // Entry road outside main gate with PBR asphalt
    const roadMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      normalMap: tex.parkingNormalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.92,
      metalness: 0.0,
    });
    const entryRoad = new THREE.Mesh(new THREE.BoxGeometry(10, 0.08, 45), roadMat);
    entryRoad.position.set(0, 0.04, 62);
    entryRoad.receiveShadow = true;
    this.scene.add(entryRoad);

    // Natural Perimeter Forest, Wildflowers & Hills (InstancedMesh)
    this.buildNaturalPerimeter();

    this.scene.add(this.zoneGroup);
    this.scene.add(this.pathGroup);
    this.scene.add(this.cloudsGroup);
    this.buildClouds();

    // Shared Path Geometries & PBR Materials (dramatically reduces draw calls & memory)
    this.sharedCurbGeo = ensureUv2(new THREE.BoxGeometry(GRID_SIZE + 0.16, 0.09, GRID_SIZE + 0.16));
    this.sharedSlabGeo = ensureUv2(new THREE.BoxGeometry(GRID_SIZE - 0.04, 0.14, GRID_SIZE - 0.04));
    this.sharedCurbMats = {
      stone: new THREE.MeshStandardMaterial({
        color: '#94a3b8',
        normalMap: tex.stoneNormalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.15,
      }),
      wood: new THREE.MeshStandardMaterial({
        color: '#451a03',
        normalMap: tex.woodNormalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.15,
      }),
    };
    this.sharedPathMats = {
      stone: new THREE.MeshStandardMaterial({
        map: tex.stonePathMap,
        normalMap: tex.stoneNormalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: tex.stoneRoughnessMap,
        aoMap: tex.stoneAoMap,
        aoMapIntensity: 0.45,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.18,
      }),
      brick: new THREE.MeshStandardMaterial({
        map: tex.brickPathMap,
        normalMap: tex.brickNormalMap,
        normalScale: new THREE.Vector2(0.6, 0.6),
        roughnessMap: tex.brickRoughnessMap,
        aoMap: tex.brickAoMap,
        aoMapIntensity: 0.45,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.16,
      }),
      wood: new THREE.MeshStandardMaterial({
        map: tex.woodPathMap,
        normalMap: tex.woodNormalMap,
        normalScale: new THREE.Vector2(0.6, 0.6),
        roughnessMap: tex.woodRoughnessMap,
        aoMap: tex.woodAoMap,
        aoMapIntensity: 0.45,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.16,
      }),
    };

    // Selection Ring + Oriented Rectangular Footprint Outline
    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(1, 1.12, 48),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.06;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    const footprintGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.14, 1));
    this.selectionFootprint = new THREE.LineSegments(
      footprintGeo,
      new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.92 }),
    );
    this.selectionFootprint.visible = false;
    this.scene.add(this.selectionFootprint);

    // Interactive 3D Transform Axis Gizmo (X red, Z green, Y-rotate sky-blue ring)
    this.gizmoGroup = new THREE.Group();
    this.gizmoGroup.visible = false;
    const axisShaftGeo = new THREE.CylinderGeometry(0.11, 0.11, 3.0, 8);
    const axisConeGeo = new THREE.ConeGeometry(0.34, 0.85, 10);

    const xMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const xShaft = new THREE.Mesh(axisShaftGeo, xMat);
    xShaft.rotation.z = -Math.PI / 2;
    xShaft.position.x = 1.6;
    xShaft.userData.gizmoAxis = 'x';
    const xCone = new THREE.Mesh(axisConeGeo, xMat);
    xCone.rotation.z = -Math.PI / 2;
    xCone.position.x = 3.25;
    xCone.userData.gizmoAxis = 'x';

    const zMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });
    const zShaft = new THREE.Mesh(axisShaftGeo, zMat);
    zShaft.rotation.x = Math.PI / 2;
    zShaft.position.z = 1.6;
    zShaft.userData.gizmoAxis = 'z';
    const zCone = new THREE.Mesh(axisConeGeo, zMat);
    zCone.rotation.x = Math.PI / 2;
    zCone.position.z = 3.25;
    zCone.userData.gizmoAxis = 'z';

    const rotMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', side: THREE.DoubleSide });
    const rotRing = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.09, 8, 28), rotMat);
    rotRing.rotation.x = Math.PI / 2;
    rotRing.userData.gizmoAxis = 'rot';

    const centerSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#f8fafc' }),
    );

    // Invisible expanded touch hitboxes on Layer 2 for effortless finger dragging on phones/tablets
    const touchHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const xTouchHit = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.35, 1.35), touchHitMat);
    xTouchHit.position.x = 2.0;
    xTouchHit.userData.gizmoAxis = 'x';
    const zTouchHit = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.35, 3.8), touchHitMat);
    zTouchHit.position.z = 2.0;
    zTouchHit.userData.gizmoAxis = 'z';
    const rotTouchHit = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.4, 6, 18), touchHitMat);
    rotTouchHit.rotation.x = Math.PI / 2;
    rotTouchHit.userData.gizmoAxis = 'rot';

    this.gizmoHandles.push(xShaft, xCone, zShaft, zCone, rotRing, xTouchHit, zTouchHit, rotTouchHit);
    this.gizmoHandles.forEach((h) => h.layers.enable(2));
    this.gizmoGroup.add(xShaft, xCone, zShaft, zCone, rotRing, centerSphere, xTouchHit, zTouchHit, rotTouchHit);
    this.scene.add(this.gizmoGroup);

    // Park Heatmaps 3D Overlay Group
    this.scene.add(this.heatmapGroup);

    // --- ARTICULATED HUMAN INSTANCED MESHES (Adults & Children) ---
    const torsoGeo = new THREE.CapsuleGeometry(0.155, 0.30, 5, 10);
    torsoGeo.scale(1.12, 1.0, 0.72);
    const hipsGeo = new THREE.BoxGeometry(0.28, 0.14, 0.18);
    const headGeo = new THREE.SphereGeometry(0.165, 16, 14);
    headGeo.rotateY(-Math.PI / 2); // Align face texture u=0.5 squarely toward +Z
    const noseGeo = new THREE.SphereGeometry(0.028, 8, 8);
    noseGeo.scale(0.85, 0.8, 1.15);
    const hairGeo = new THREE.SphereGeometry(0.176, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
    hairGeo.rotateX(-0.36);

    const hatCrown = new THREE.CylinderGeometry(0.155, 0.175, 0.10, 12);
    hatCrown.translate(0, 0.05, 0);
    const hatVisor = new THREE.BoxGeometry(0.20, 0.024, 0.15);
    hatVisor.translate(0, 0.01, 0.14);
    const hatGeo = mergeGeometries([hatCrown, hatVisor]);

    // Upper sleeve & lower forearm+hand pivoted at shoulder (0, 0, 0)
    const armGeo = new THREE.CylinderGeometry(0.052, 0.044, 0.22, 8);
    armGeo.translate(0, -0.11, 0);
    const forearmPart = new THREE.CylinderGeometry(0.04, 0.034, 0.20, 8);
    forearmPart.translate(0, -0.31, 0);
    const palmPart = new THREE.SphereGeometry(0.046, 8, 8);
    palmPart.translate(0, -0.43, 0);
    const handGeo = mergeGeometries([forearmPart, palmPart]);

    // Leg pivoted at hip (0, 0, 0) + Shoe at bottom
    const legGeo = new THREE.CylinderGeometry(0.062, 0.05, 0.44, 8);
    legGeo.translate(0, -0.22, 0);
    const shoeGeo = new THREE.BoxGeometry(0.10, 0.08, 0.18);
    shoeGeo.translate(0, -0.47, 0.035);

    // Child Balloon (sphere + thin string)
    const bOrb = new THREE.SphereGeometry(0.18, 12, 10);
    bOrb.scale(0.92, 1.15, 0.92);
    bOrb.translate(0, 0.65, 0);
    const bString = new THREE.CylinderGeometry(0.008, 0.008, 0.52, 4);
    bString.translate(0, 0.26, 0);
    const balloonGeo = mergeGeometries([bOrb, bString]);

    const umbGeo = new THREE.ConeGeometry(0.45, 0.22, 10);
    const shadowGeo = new THREE.PlaneGeometry(0.7, 0.7);
    shadowGeo.rotateX(-Math.PI / 2);

    const shirtMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.0 });
    const pantsMat = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0.0 });
    const faceMat = new THREE.MeshStandardMaterial({ map: tex.npcFaceMap, roughness: 0.84, metalness: 0.0 });
    const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.0 });
    const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0.0 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.78 });
    const balloonMat = new THREE.MeshPhysicalMaterial({ roughness: 0.34, clearcoat: 0.35, clearcoatRoughness: 0.25 });
    const umbMat = new THREE.MeshStandardMaterial({ color: '#f43f5e', roughness: 0.65 });
    const charShadowMat = new THREE.MeshBasicMaterial({
      map: tex.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.42,
    });

    this.npcBodyMesh = new THREE.InstancedMesh(torsoGeo, shirtMat, MAX_NPCS);
    this.npcHipsMesh = new THREE.InstancedMesh(hipsGeo, pantsMat, MAX_NPCS);
    this.npcHeadMesh = new THREE.InstancedMesh(headGeo, faceMat, MAX_NPCS);
    this.npcNoseMesh = new THREE.InstancedMesh(noseGeo, skinMat, MAX_NPCS);
    this.npcHairMesh = new THREE.InstancedMesh(hairGeo, hairMat, MAX_NPCS);
    this.npcHatMesh = new THREE.InstancedMesh(hatGeo, shirtMat.clone(), MAX_NPCS);
    this.npcArmLMesh = new THREE.InstancedMesh(armGeo, shirtMat.clone(), MAX_NPCS);
    this.npcArmRMesh = new THREE.InstancedMesh(armGeo, shirtMat.clone(), MAX_NPCS);
    this.npcHandLMesh = new THREE.InstancedMesh(handGeo, skinMat.clone(), MAX_NPCS);
    this.npcHandRMesh = new THREE.InstancedMesh(handGeo, skinMat.clone(), MAX_NPCS);
    this.npcLegLMesh = new THREE.InstancedMesh(legGeo, pantsMat.clone(), MAX_NPCS);
    this.npcLegRMesh = new THREE.InstancedMesh(legGeo, pantsMat.clone(), MAX_NPCS);
    this.npcShoeLMesh = new THREE.InstancedMesh(shoeGeo, shoeMat, MAX_NPCS);
    this.npcShoeRMesh = new THREE.InstancedMesh(shoeGeo, shoeMat, MAX_NPCS);
    this.npcBalloonMesh = new THREE.InstancedMesh(balloonGeo, balloonMat, MAX_NPCS);
    this.npcUmbrellaMesh = new THREE.InstancedMesh(umbGeo, umbMat, MAX_NPCS);
    this.npcShadowMesh = new THREE.InstancedMesh(shadowGeo, charShadowMat, MAX_NPCS);

    [
      this.npcBodyMesh,
      this.npcHipsMesh,
      this.npcHeadMesh,
      this.npcNoseMesh,
      this.npcHairMesh,
      this.npcHatMesh,
      this.npcArmLMesh,
      this.npcArmRMesh,
      this.npcHandLMesh,
      this.npcHandRMesh,
      this.npcLegLMesh,
      this.npcLegRMesh,
      this.npcShoeLMesh,
      this.npcShoeRMesh,
      this.npcBalloonMesh,
      this.npcUmbrellaMesh,
    ].forEach((im) => {
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.castShadow = !this.isSoftwareGl;
      this.scene.add(im);
    });
    this.npcShadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.npcShadowMesh.frustumCulled = false;
    this.scene.add(this.npcShadowMesh);

    // --- ARTICULATED COMPANION PETS (Dogs/Corgis/Poodles) ---
    const petBodyGeo = new THREE.CapsuleGeometry(0.135, 0.30, 5, 10);
    petBodyGeo.rotateX(Math.PI / 2);
    const petHeadGeo = new THREE.SphereGeometry(0.135, 12, 10);
    petHeadGeo.rotateY(-Math.PI / 2);
    const petMuzzle = new THREE.BoxGeometry(0.10, 0.075, 0.11);
    petMuzzle.translate(0, 0, 0.04);
    const petNoseTip = new THREE.SphereGeometry(0.025, 6, 6);
    petNoseTip.translate(0, 0.02, 0.10);
    const petSnoutGeo = mergeGeometries([petMuzzle, petNoseTip]);
    const petEarGeo = new THREE.ConeGeometry(0.052, 0.125, 6);
    const petCollarGeo = new THREE.TorusGeometry(0.12, 0.024, 6, 14);
    const petLegGeo = new THREE.CylinderGeometry(0.036, 0.028, 0.21, 6);
    petLegGeo.translate(0, -0.105, 0);
    const petTailGeo = new THREE.CylinderGeometry(0.022, 0.038, 0.20, 6);
    petTailGeo.translate(0, 0.10, 0);

    const petCoatMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.0 });
    const petFaceMat = new THREE.MeshStandardMaterial({ map: tex.petFaceMap, roughness: 0.88 });
    const petSnoutMat = new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.65 });

    this.petBodyMesh = new THREE.InstancedMesh(petBodyGeo, petCoatMat, MAX_PETS);
    this.petHeadMesh = new THREE.InstancedMesh(petHeadGeo, petFaceMat, MAX_PETS);
    this.petSnoutMesh = new THREE.InstancedMesh(petSnoutGeo, petSnoutMat, MAX_PETS);
    this.petEarLMesh = new THREE.InstancedMesh(petEarGeo, petCoatMat.clone(), MAX_PETS);
    this.petEarRMesh = new THREE.InstancedMesh(petEarGeo, petCoatMat.clone(), MAX_PETS);
    this.petCollarMesh = new THREE.InstancedMesh(petCollarGeo, shirtMat.clone(), MAX_PETS);
    this.petLegFLMesh = new THREE.InstancedMesh(petLegGeo, petCoatMat.clone(), MAX_PETS);
    this.petLegFRMesh = new THREE.InstancedMesh(petLegGeo, petCoatMat.clone(), MAX_PETS);
    this.petLegBLMesh = new THREE.InstancedMesh(petLegGeo, petCoatMat.clone(), MAX_PETS);
    this.petLegBRMesh = new THREE.InstancedMesh(petLegGeo, petCoatMat.clone(), MAX_PETS);
    this.petTailMesh = new THREE.InstancedMesh(petTailGeo, petCoatMat.clone(), MAX_PETS);
    this.petShadowMesh = new THREE.InstancedMesh(shadowGeo, charShadowMat, MAX_PETS);

    [
      this.petBodyMesh,
      this.petHeadMesh,
      this.petSnoutMesh,
      this.petEarLMesh,
      this.petEarRMesh,
      this.petCollarMesh,
      this.petLegFLMesh,
      this.petLegFRMesh,
      this.petLegBLMesh,
      this.petLegBRMesh,
      this.petTailMesh,
    ].forEach((im) => {
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.castShadow = !this.isSoftwareGl;
      this.scene.add(im);
    });
    this.petShadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.petShadowMesh.frustumCulled = false;
    this.scene.add(this.petShadowMesh);

    // --- ARTICULATED 3D STAFF (7 ROLES WITH UNIFORMS, HEADGEAR & TOOLS) ---
    const staffToolGeo = new THREE.BoxGeometry(1, 1, 1);
    const staffToolMat = new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.15 });
    const staffCapMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.06 });

    this.staffBodyMesh = new THREE.InstancedMesh(torsoGeo, shirtMat.clone(), MAX_STAFF);
    this.staffHipsMesh = new THREE.InstancedMesh(hipsGeo, pantsMat.clone(), MAX_STAFF);
    this.staffHeadMesh = new THREE.InstancedMesh(headGeo, faceMat, MAX_STAFF);
    this.staffNoseMesh = new THREE.InstancedMesh(noseGeo, skinMat.clone(), MAX_STAFF);
    this.staffHairMesh = new THREE.InstancedMesh(hairGeo, hairMat.clone(), MAX_STAFF);
    this.staffHatMesh = new THREE.InstancedMesh(hatGeo, staffCapMat, MAX_STAFF);
    this.staffArmLMesh = new THREE.InstancedMesh(armGeo, shirtMat.clone(), MAX_STAFF);
    this.staffArmRMesh = new THREE.InstancedMesh(armGeo, shirtMat.clone(), MAX_STAFF);
    this.staffHandLMesh = new THREE.InstancedMesh(handGeo, skinMat.clone(), MAX_STAFF);
    this.staffHandRMesh = new THREE.InstancedMesh(handGeo, skinMat.clone(), MAX_STAFF);
    this.staffLegLMesh = new THREE.InstancedMesh(legGeo, pantsMat.clone(), MAX_STAFF);
    this.staffLegRMesh = new THREE.InstancedMesh(legGeo, pantsMat.clone(), MAX_STAFF);
    this.staffShoeLMesh = new THREE.InstancedMesh(shoeGeo, shoeMat, MAX_STAFF);
    this.staffShoeRMesh = new THREE.InstancedMesh(shoeGeo, shoeMat, MAX_STAFF);
    this.staffToolMesh = new THREE.InstancedMesh(staffToolGeo, staffToolMat, MAX_STAFF);
    this.staffShadowMesh = new THREE.InstancedMesh(shadowGeo, charShadowMat, MAX_STAFF);

    [
      this.staffBodyMesh,
      this.staffHipsMesh,
      this.staffHeadMesh,
      this.staffNoseMesh,
      this.staffHairMesh,
      this.staffHatMesh,
      this.staffArmLMesh,
      this.staffArmRMesh,
      this.staffHandLMesh,
      this.staffHandRMesh,
      this.staffLegLMesh,
      this.staffLegRMesh,
      this.staffShoeLMesh,
      this.staffShoeRMesh,
      this.staffToolMesh,
    ].forEach((im) => {
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.castShadow = !this.isSoftwareGl;
      this.scene.add(im);
    });
    this.staffShadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.staffShadowMesh.frustumCulled = false;
    this.scene.add(this.staffShadowMesh);

    // --- 3D LITTER PROPS ---
    const litterGeo = new THREE.CylinderGeometry(0.095, 0.075, 0.22, 7);
    const litterMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.08 });
    this.litterMesh = new THREE.InstancedMesh(litterGeo, litterMat, MAX_LITTER);
    this.litterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.litterMesh.frustumCulled = false;
    this.litterMesh.castShadow = !this.isSoftwareGl;
    this.scene.add(this.litterMesh);

    // Rain Particles (streaks using procedural sprite)
    const rainCount = 1350;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 140;
      this.rainPositions[i * 3 + 1] = Math.random() * 45;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainPoints = new THREE.Points(
      rainGeo,
      new THREE.PointsMaterial({
        map: tex.rainStreakMap,
        color: '#dbeafe',
        size: 1.05,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        alphaTest: 0.04,
      }),
    );
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    // Night Fireworks Particles (multi-ring starbursts & fan flares)
    const maxFw = 480;
    this.fireworkGeo = new THREE.BufferGeometry();
    this.fireworkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxFw * 3), 3));
    this.fireworkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(maxFw * 3), 3));
    this.fireworkPoints = new THREE.Points(
      this.fireworkGeo,
      new THREE.PointsMaterial({ size: 0.95, vertexColors: true, transparent: true, opacity: 0.96, depthWrite: false }),
    );
    this.fireworkPoints.frustumCulled = false;
    this.scene.add(this.fireworkPoints);

    // Initial sync with store
    this.syncWorldFromStore();
    this.unsubscribeStore = useParkStore.subscribe(() => {
      this.syncWorldFromStore();
    });

    this.bindEvents();

    inputBridge.confirmTouchPlacement = () => this.confirmCurrentGhostPlacement();
    inputBridge.cancelTouchPlacement = () => {
      useParkStore.getState().setToolMode('select');
    };
    inputBridge.recenterGhostToView = () => this.positionGhostAtCameraTarget();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.startLoop();
  }

  private groundHeightAt(x: number, z: number): number {
    if (Math.abs(x) <= 88 && Math.abs(z) <= 88) return 0;
    if (Math.abs(x) < 16 && z >= 40) return 0;
    const dx = Math.max(0, Math.abs(x) - 88);
    const dz = Math.max(0, Math.abs(z) - 88);
    const edgeDist = Math.hypot(dx, dz);
    const blend = THREE.MathUtils.smoothstep(edgeDist, 0, 52);
    const ridge =
      Math.sin(x * 0.038) * Math.cos(z * 0.034) * 5.2 +
      Math.sin(x * 0.085 + z * 0.065) * 2.1 +
      3.4;
    return Math.max(0, ridge * blend);
  }

  private buildNaturalPerimeter() {
    const tex = getProceduralTextures();
    // Rich multi-tiered forest groves (oaks, cypresses, ornamentals) with wind sway & foliage alpha cutouts
    const treeCount = 220;
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.44, 2.8, 8);
    const crownLowerGeo = new THREE.IcosahedronGeometry(1.85, 1);
    const crownUpperGeo = new THREE.IcosahedronGeometry(1.38, 1);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#5c3d24',
      normalMap: tex.woodNormalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.94,
      metalness: 0.0,
    });
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: tex.foliageLeafMap,
      alphaMap: tex.foliageLeafAlphaMap,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.22,
    });
    applyWindSwayShader(crownMat, 0.075);

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crownsLower = new THREE.InstancedMesh(crownLowerGeo, crownMat, treeCount);
    const crownsUpper = new THREE.InstancedMesh(crownUpperGeo, crownMat, treeCount);
    trunks.castShadow = !this.isSoftwareGl;
    crownsLower.castShadow = !this.isSoftwareGl;
    crownsUpper.castShadow = !this.isSoftwareGl;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < treeCount; i++) {
      let x = 0;
      let z = 0;
      const side = i % 4;
      if (side === 0) {
        x = -90 - Math.random() * 54;
        z = (Math.random() - 0.5) * 240;
      } else if (side === 1) {
        x = 90 + Math.random() * 54;
        z = (Math.random() - 0.5) * 240;
      } else if (side === 2) {
        x = (Math.random() - 0.5) * 240;
        z = -90 - Math.random() * 54;
      } else {
        x = (Math.random() > 0.5 ? 1 : -1) * (16 + Math.random() * 105);
        z = 72 + Math.random() * 52;
      }
      const gy = this.groundHeightAt(x, z);
      const s = 0.85 + Math.random() * 0.55;
      const yaw = Math.random() * Math.PI * 2;
      dummy.position.set(x, gy + 1.35 * s, z);
      dummy.scale.set(s, s, s);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      const species = i % 3;
      const isCypress = species === 0;
      const isOrnamental = species === 2;
      dummy.position.set(x, gy + (isCypress ? 3.9 : 3.4) * s, z);
      dummy.scale.set(
        s * (isCypress ? 0.72 : isOrnamental ? 1.18 : 1.05),
        s * (isCypress ? 1.48 : isOrnamental ? 0.82 : 0.96),
        s * (isCypress ? 0.72 : isOrnamental ? 1.18 : 1.05),
      );
      dummy.updateMatrix();
      crownsLower.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x + (isCypress ? 0 : 0.35 * s), gy + (isCypress ? 5.6 : 4.7) * s, z + (isCypress ? 0 : 0.25 * s));
      dummy.scale.set(
        s * (isCypress ? 0.52 : 0.95),
        s * (isCypress ? 1.25 : 0.88),
        s * (isCypress ? 0.52 : 0.95),
      );
      dummy.updateMatrix();
      crownsUpper.setMatrixAt(i, dummy.matrix);

      _color.setHSL(
        isOrnamental ? 0.26 + Math.random() * 0.08 : 0.30 + (Math.random() - 0.5) * 0.06,
        0.5,
        0.38 + Math.random() * 0.16,
      );
      crownsLower.setColorAt(i, _color);
      _color.offsetHSL(0.01, 0.02, 0.06);
      crownsUpper.setColorAt(i, _color);
    }
    trunks.computeBoundingSphere();
    crownsLower.computeBoundingSphere();
    crownsUpper.computeBoundingSphere();
    this.scene.add(trunks, crownsLower, crownsUpper);

    // Decorative natural boulders around outer park edges with PBR rock normal map
    const rockCount = 48;
    const rockGeo = new THREE.DodecahedronGeometry(1.1, 1);
    const rockMat = new THREE.MeshStandardMaterial({
      map: tex.soilRockMap,
      normalMap: tex.soilRockNormalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.soilRockRoughnessMap,
      roughness: 0.92,
      metalness: 0.04,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = !this.isSoftwareGl;
    rocks.receiveShadow = true;
    for (let i = 0; i < rockCount; i++) {
      const ang = (i / rockCount) * Math.PI * 2 + Math.random() * 0.1;
      const dist = 84 + Math.random() * 38;
      const rx = Math.cos(ang) * dist;
      const rz = Math.sin(ang) * dist;
      if (Math.abs(rx) < 12 && rz > 40) continue;
      const gy = this.groundHeightAt(rx, rz);
      dummy.position.set(rx, gy + 0.35, rz);
      dummy.rotation.set(Math.random(), Math.random() * 3, Math.random());
      dummy.scale.set(0.8 + Math.random() * 1.4, 0.5 + Math.random() * 0.7, 0.8 + Math.random() * 1.3);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    rocks.computeBoundingSphere();
    this.scene.add(rocks);

    // Scattered grass tufts & wildflowers on outer park meadows
    const flowerCount = 260;
    const flowerGeo = new THREE.ConeGeometry(0.18, 0.28, 5);
    flowerGeo.rotateX(Math.PI);
    const flowerMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 });
    const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    const flowerPalette = [0xf472b6, 0xfacc15, 0xa855f7, 0xf8fafc, 0xfb923c, 0x38bdf8];
    for (let i = 0; i < flowerCount; i++) {
      let fx = (Math.random() - 0.5) * 165;
      let fz = (Math.random() - 0.5) * 165;
      if (Math.abs(fx) < 38 && fz > -24 && fz < 48) {
        fx += fx >= 0 ? 42 : -42;
      }
      const gy = this.groundHeightAt(fx, fz);
      const fs = 0.7 + Math.random() * 0.7;
      dummy.position.set(fx, gy + 0.14 * fs, fz);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.set(fs, fs, fs);
      dummy.updateMatrix();
      flowers.setMatrixAt(i, dummy.matrix);
      _color.setHex(flowerPalette[i % flowerPalette.length]);
      flowers.setColorAt(i, _color);
    }
    flowers.computeBoundingSphere();
    this.scene.add(flowers);

    // Distant rolling hills on the horizon
    const hillMat = new THREE.MeshStandardMaterial({
      color: '#2b5938',
      normalMap: tex.grassNormalMap,
      roughness: 0.95,
    });
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const dist = 152 + (i % 3) * 14;
      const hx = Math.cos(ang) * dist;
      const hz = Math.sin(ang) * dist;
      const hill = new THREE.Mesh(
        new THREE.SphereGeometry(26 + (i % 4) * 6, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        hillMat,
      );
      hill.scale.set(1.6, 0.48, 1.3);
      hill.position.set(hx, this.groundHeightAt(hx, hz) - 2, hz);
      this.scene.add(hill);
    }

    // Distant Illuminated City Skyline along the northern horizon
    const towerBodyMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.85, metalness: 0.25 });
    const winPalette = ['#fbbf24', '#38bdf8', '#f472b6'];
    const winMats = winPalette.map((col) => {
      const m = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.0,
        roughness: 0.4,
      });
      this.skylineWindowMats.push(m);
      return m;
    });
    for (let i = 0; i < 26; i++) {
      const bx = -175 + i * 14 + ((i % 3) - 1) * 2.5;
      const bz = -168 - (i % 4) * 12;
      const bh = 18 + (i % 5) * 9;
      const bw = 6 + (i % 3) * 2.5;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.85), towerBodyMat);
      tower.position.set(bx, bh / 2 - 1, bz);
      this.scene.add(tower);

      const bandCount = Math.floor(bh / 5);
      const wMat = winMats[i % winMats.length];
      for (let b = 1; b <= bandCount; b++) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.14, 0.55, bw * 0.85 + 0.14), wMat);
        band.position.set(bx, b * 4.4, bz);
        this.scene.add(band);
      }
    }
  }

  private buildClouds() {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.9,
      transparent: true,
      opacity: 0.82,
    });
    for (let i = 0; i < 12; i++) {
      const cGroup = new THREE.Group();
      for (let b = 0; b < 3; b++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(4 + b * 1.2, 10, 10), cloudMat);
        puff.scale.set(1.5, 0.55, 1.1);
        puff.position.set((b - 1) * 4.5, (b % 2) * 1.2, 0);
        cGroup.add(puff);
      }
      cGroup.position.set((Math.random() - 0.5) * 200, 48 + Math.random() * 16, (Math.random() - 0.5) * 200);
      this.cloudsGroup.add(cGroup);
    }
  }

  private applyGraphicsQuality(quality: GraphicsQuality | string) {
    if (this.isSoftwareGl) {
      this.heroBudget = 0;
      return;
    }
    const q = quality === 'balanced' ? 'medium' : quality;
    const dprMax = this.isMobileDevice
      ? (q === 'cinematic_ultra' ? 1.5 : q === 'ultra' ? 1.35 : q === 'high' ? 1.2 : 1.0)
      : (q === 'cinematic_ultra' ? 2 : q === 'ultra' ? 1.75 : q === 'high' ? 1.5 : 1.2);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, dprMax));

    const shadowSize = this.isMobileDevice
      ? (q === 'cinematic_ultra' || q === 'ultra' ? 1024 : q === 'high' ? 768 : 512)
      : (q === 'cinematic_ultra' || q === 'ultra' ? 2048 : q === 'high' ? 1536 : 1024);
    if (!this.dynamicShadowDisabled) {
      this.sunLight.castShadow = !this.isMobileDevice || q !== 'medium';
    }
    if (this.sunLight.shadow.mapSize.x !== shadowSize) {
      this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    this.heroBudget = this.isMobileDevice
      ? (q === 'cinematic_ultra' ? 14 : q === 'ultra' ? 10 : q === 'high' ? 5 : 0)
      : (q === 'cinematic_ultra' ? 30 : q === 'ultra' ? 22 : q === 'high' ? 14 : 6);
    if (this.bloomPass) {
      this.bloomPass.enabled = this.isMobileDevice ? (q === 'cinematic_ultra' || q === 'ultra') : q !== 'medium';
    }
    if (this.colorGradePass) {
      this.colorGradePass.enabled = q === 'cinematic_ultra' || q === 'ultra';
    }
  }

  private syncWorldFromStore() {
    const state = useParkStore.getState();

    // 0. Sync Graphics Quality & Weather Roughness
    if (state.graphicsQuality !== this.lastGraphicsQuality) {
      this.lastGraphicsQuality = state.graphicsQuality;
      this.applyGraphicsQuality(state.graphicsQuality);
    }

    if (state.weather !== this.lastWeather) {
      this.lastWeather = state.weather;
      const wetRoughness = state.weather === 'rain' ? 0.36 : 0.94;
      this.sharedPathMats.stone.roughness = wetRoughness;
      this.sharedPathMats.brick.roughness = wetRoughness;
      this.sharedPathMats.wood.roughness = state.weather === 'rain' ? 0.42 : 0.92;
    }

    // 1. Sync Buildings only when buildings / selection / toolMode actually change
    const buildingsDirty =
      state.buildings !== this.lastBuildingsRef ||
      state.selectedBuildingUid !== this.lastSelectedUid ||
      state.selectedStaffId !== this.lastSelectedStaffId ||
      state.toolMode !== this.lastToolMode;

    if (buildingsDirty) {
      if (state.buildings !== this.lastBuildingsRef) {
        const currentUids = new Set(state.buildings.map((b) => b.uid));
        for (const [bUid, handle] of this.buildingHandles.entries()) {
          if (!currentUids.has(bUid)) {
            this.scene.remove(handle.group);
            handle.dispose();
            this.buildingHandles.delete(bUid);
          }
        }

        for (const b of state.buildings) {
          const existing = this.buildingHandles.get(b.uid);
          if (!existing) {
            const handle = buildProceduralBuilding(b, this.isSoftwareGl);
            this.scene.add(handle.group);
            this.buildingHandles.set(b.uid, handle);
          } else if (existing.level !== b.level) {
            // Rebuild mesh cleanly to reveal new level trims/finials
            this.scene.remove(existing.group);
            existing.dispose();
            const rebuilt = buildProceduralBuilding(b, this.isSoftwareGl);
            this.scene.add(rebuilt.group);
            this.buildingHandles.set(b.uid, rebuilt);
          } else {
            existing.group.position.set(b.x, 0, b.z);
            existing.group.rotation.y = b.rotation;
            existing.group.scale.setScalar(b.scale);
            const finishChanged = existing.materialFinish !== b.materialFinish;
            const fin = getFinishProps(b.materialFinish);
            existing.primaryMeshes.forEach((m) => {
              const mat = m.material as THREE.MeshPhysicalMaterial;
              if (mat && mat.color) mat.color.set(b.primaryColor);
              if (finishChanged && mat) {
                mat.roughness = fin.roughness;
                mat.metalness = fin.metalness;
                mat.clearcoat = fin.clearcoat;
                mat.needsUpdate = true;
              }
            });
            existing.accentMeshes.forEach((m) => {
              const mat = m.material as THREE.MeshPhysicalMaterial;
              if (mat && mat.color) mat.color.set(b.accentColor);
              if (finishChanged && mat) {
                mat.roughness = fin.roughness;
                mat.metalness = fin.metalness;
                mat.clearcoat = fin.clearcoat;
                mat.needsUpdate = true;
              }
            });
            if (finishChanged) existing.materialFinish = b.materialFinish;
          }
        }
      }

      // Hide active building while moving so it doesn't double-render under the ghost
      for (const b of state.buildings) {
        const handle = this.buildingHandles.get(b.uid);
        if (handle) {
          handle.group.visible = !(state.toolMode === 'move' && state.selectedBuildingUid === b.uid);
        }
      }

      // Sync Selection Ring, Oriented Footprint Outline & 3D Transform Axis Gizmo
      if (state.selectedBuildingUid) {
        const sel = state.buildings.find((b) => b.uid === state.selectedBuildingUid);
        const def = sel ? BUILDING_MAP.get(sel.defId) : null;
        if (sel && def) {
          const rad = Math.max(def.size[0], def.size[1]) * sel.scale * 0.62;
          this.selectionRing.position.set(sel.x, 0.06, sel.z);
          this.selectionRing.scale.setScalar(rad);
          this.selectionRing.visible = state.toolMode !== 'move' && !state.rideCameraUid;

          this.selectionFootprint.position.set(sel.x, 0.08, sel.z);
          this.selectionFootprint.rotation.y = sel.rotation;
          this.selectionFootprint.scale.set(def.size[0] * sel.scale + 0.4, 1, def.size[1] * sel.scale + 0.4);
          this.selectionFootprint.visible = state.toolMode !== 'move' && !state.rideCameraUid;

          const showGizmo =
            state.toolMode === 'select' &&
            !state.rideCameraUid &&
            def.id !== 'main_gate';
          this.gizmoGroup.visible = showGizmo;
          if (showGizmo) {
            this.gizmoGroup.position.set(sel.x, Math.min(def.height * sel.scale + 1.35, 13.5), sel.z);
          }
        } else {
          this.selectionRing.visible = false;
          this.selectionFootprint.visible = false;
          this.gizmoGroup.visible = false;
        }
      } else if (state.selectedStaffId && !state.rideCameraUid) {
        const selStaff = state.staff.find((m) => m.id === state.selectedStaffId);
        if (selStaff) {
          this.selectionRing.position.set(selStaff.x ?? 0, 0.06, selStaff.z ?? 30);
          this.selectionRing.scale.setScalar(0.75);
          this.selectionRing.visible = true;
        } else {
          this.selectionRing.visible = false;
        }
        this.selectionFootprint.visible = false;
        this.gizmoGroup.visible = false;
      } else {
        this.selectionRing.visible = false;
        this.selectionFootprint.visible = false;
        this.gizmoGroup.visible = false;
      }

      if (state.buildings !== this.lastBuildingsRef) {
        this.rebuildCinematicSpline(state.buildings);
      }

      this.lastBuildingsRef = state.buildings;
      this.lastSelectedUid = state.selectedBuildingUid;
      this.lastSelectedStaffId = state.selectedStaffId;
    }

    // 1b. Sync Heatmaps 3D Overlay
    if (buildingsDirty || state.heatmapMode !== this.lastHeatmapMode) {
      this.lastHeatmapMode = state.heatmapMode;
      this.rebuildHeatmapOverlays(state);
    }

    // 2. Sync Paths using shared geometries & materials
    if (state.paths !== this.lastPathsRef) {
      const pathKeys = new Set(state.paths.map((p) => p.key));
      for (const [key, obj] of this.pathMeshes.entries()) {
        if (!pathKeys.has(key)) {
          this.pathGroup.remove(obj);
          this.pathMeshes.delete(key);
          this.pathStyleByKey.delete(key);
        }
      }
      for (const p of state.paths) {
        const existingGroup = this.pathMeshes.get(p.key) as THREE.Group | undefined;
        if (!existingGroup) {
          const tileGroup = new THREE.Group();
          tileGroup.position.set(p.x, 0, p.z);
          tileGroup.userData.pathKey = p.key;

          const curbMesh = new THREE.Mesh(
            this.sharedCurbGeo,
            p.style === 'wood' ? this.sharedCurbMats.wood : this.sharedCurbMats.stone,
          );
          curbMesh.position.y = 0.045;
          curbMesh.receiveShadow = true;
          curbMesh.userData.pathKey = p.key;

          const slabMesh = new THREE.Mesh(this.sharedSlabGeo, this.sharedPathMats[p.style]);
          slabMesh.position.y = 0.07;
          slabMesh.receiveShadow = true;
          slabMesh.userData.pathKey = p.key;

          tileGroup.add(curbMesh, slabMesh);
          this.pathGroup.add(tileGroup);
          this.pathMeshes.set(p.key, tileGroup);
          this.pathStyleByKey.set(p.key, p.style);
        } else if (this.pathStyleByKey.get(p.key) !== p.style) {
          const curbMesh = existingGroup.children[0] as THREE.Mesh;
          const slabMesh = existingGroup.children[1] as THREE.Mesh;
          if (curbMesh) curbMesh.material = p.style === 'wood' ? this.sharedCurbMats.wood : this.sharedCurbMats.stone;
          if (slabMesh) slabMesh.material = this.sharedPathMats[p.style];
          this.pathStyleByKey.set(p.key, p.style);
        }
      }
      this.lastPathsRef = state.paths;
    }

    // 3. Sync Zone Boundaries
    const zSig = state.zones.map((z) => `${z.id}:${z.unlocked}`).join('|');
    if (zSig !== this.zoneSignature) {
      this.zoneSignature = zSig;
      this.rebuildZoneOverlays(state);
    }

    // 4. Sync Camera Mode transitions & Minimap pan
    if (state.cameraPanTarget) {
      const [px, pz] = state.cameraPanTarget;
      this.targetCamLook.set(px, 0, pz);
      this.targetCamPos.set(px + 28, 28, pz + 36);
      this.cameraTransitionActive = true;
      useParkStore.getState().clearCameraPan();
    }

    if (state.cameraMode !== this.lastCameraMode) {
      const prevMode = this.lastCameraMode;
      this.lastCameraMode = state.cameraMode;
      if (state.cameraMode === 'topdown') {
        this.targetCamLook.copy(this.controls.target);
        this.targetCamPos.set(this.controls.target.x, 82, this.controls.target.z + 8);
        this.cameraTransitionActive = true;
        this.controls.maxPolarAngle = 0.42;
        this.controls.enabled = true;
      } else if (state.cameraMode === 'cinematic') {
        this.controls.enabled = false;
        this.cameraTransitionActive = false;
        this.rebuildCinematicSpline(state.buildings);
      } else if (state.cameraMode === 'orbit') {
        if (prevMode === 'firstperson') {
          const fwdX = -Math.sin(this.fpYaw);
          const fwdZ = -Math.cos(this.fpYaw);
          const lookX = THREE.MathUtils.clamp(this.camera.position.x + fwdX * 12, -75, 75);
          const lookZ = THREE.MathUtils.clamp(this.camera.position.z + fwdZ * 12, -75, 75);
          this.targetCamLook.set(lookX, 0, lookZ);
          this.targetCamPos.set(lookX - fwdX * 26 + 10, 24, lookZ - fwdZ * 26 + 10);
        } else {
          this.targetCamLook.set(this.controls.target.x, 0, this.controls.target.z);
          this.targetCamPos.set(this.controls.target.x + 34, 28, this.controls.target.z + 40);
        }
        this.cameraTransitionActive = true;
        this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
        this.controls.enabled = true;
      } else if (state.cameraMode === 'firstperson') {
        this.controls.enabled = false;
        this.cameraTransitionActive = false;
        this.camera.position.set(0, 1.78, 30);
        this.fpYaw = 0;
        this.fpPitch = 0;
      }
    }

    // 5. Grid visibility, touch ghost auto-spawn, and live ghost transform sync
    this.gridHelper.visible =
      state.toolMode === 'build' || state.toolMode === 'path' || state.toolMode === 'move';

    const ghostModeActive =
      (state.toolMode === 'build' && !!state.selectedCatalogId) ||
      (state.toolMode === 'move' && !!state.selectedBuildingUid);
    const modeChanged =
      state.toolMode !== this.lastToolMode || state.selectedCatalogId !== this.lastCatalogId;

    if (ghostModeActive) {
      if (modeChanged && (this.isMobileDevice || !this.ghostGroup?.visible)) {
        this.positionGhostAtCameraTarget();
      } else if (
        state.buildRotation !== this.lastBuildRotation ||
        state.buildScale !== this.lastBuildScale
      ) {
        this.refreshGhostPreview();
      }
    } else {
      if (this.ghostGroup) {
        this.ghostGroup.visible = false;
      }
      inputBridge.setTouchGhost({ active: false, mode: null, defId: null });
    }

    this.lastToolMode = state.toolMode;
    this.lastCatalogId = state.selectedCatalogId;
    this.lastBuildRotation = state.buildRotation;
    this.lastBuildScale = state.buildScale;
  }

  private rebuildCinematicSpline(buildings: PlacedBuilding[]) {
    const scenic = buildings
      .filter((b) => {
        const def = BUILDING_MAP.get(b.defId);
        return def && !def.isPath && def.category !== 'decor';
      })
      .slice(0, 6);

    const pts: THREE.Vector3[] = [];
    if (scenic.length >= 3) {
      scenic.forEach((b, idx) => {
        const angle = (idx / scenic.length) * Math.PI * 2;
        const r = 20 + (idx % 2) * 8;
        pts.push(new THREE.Vector3(b.x + Math.cos(angle) * r, 15 + (idx % 3) * 4, b.z + Math.sin(angle) * r));
      });
    } else {
      pts.push(
        new THREE.Vector3(38, 18, 42),
        new THREE.Vector3(44, 22, -16),
        new THREE.Vector3(0, 26, -38),
        new THREE.Vector3(-42, 20, -12),
        new THREE.Vector3(-34, 16, 38),
        new THREE.Vector3(0, 14, 52),
      );
    }
    this.cinematicSpline = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  }

  private rebuildHeatmapOverlays(state: ReturnType<typeof useParkStore.getState>) {
    while (this.heatmapGroup.children.length > 0) {
      const child = this.heatmapGroup.children.pop() as THREE.Mesh;
      this.heatmapGroup.remove(child);
      child.geometry?.dispose();
      (child.material as THREE.Material)?.dispose();
    }
    if (state.heatmapMode === 'none') return;

    for (const b of state.buildings) {
      const def = BUILDING_MAP.get(b.defId);
      if (!def || def.category === 'decor' || def.id === 'parking_lot') continue;

      let ratio = 0.5;
      if (state.heatmapMode === 'excitement') {
        ratio = def.excitement / 100;
      } else if (state.heatmapMode === 'crowd') {
        ratio = Math.min(1, (b.queueCount * 2.5 + b.visitorsServed * 0.05) / Math.max(8, def.capacity));
      } else if (state.heatmapMode === 'revenue') {
        ratio = Math.min(1, b.totalRevenue / 450);
      }

      const hex = ratio >= 0.7 ? '#10b981' : ratio >= 0.35 ? '#f59e0b' : '#ef4444';
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(def.size[0] * b.scale + 1.4, def.size[1] * b.scale + 1.4),
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.rotation.z = -b.rotation;
      pad.position.set(b.x, 0.16, b.z);
      this.heatmapGroup.add(pad);
    }
  }

  private rebuildZoneOverlays(state: ReturnType<typeof useParkStore.getState>) {
    while (this.zoneGroup.children.length > 0) {
      const child = this.zoneGroup.children.pop()!;
      this.zoneGroup.remove(child);
    }

    for (const z of state.zones) {
      const w = z.maxX - z.minX;
      const d = z.maxZ - z.minZ;
      const cx = (z.minX + z.maxX) / 2;
      const cz = (z.minZ + z.maxZ) / 2;

      if (!z.unlocked) {
        const plane = new THREE.Mesh(
          new THREE.PlaneGeometry(w - 0.6, d - 0.6),
          new THREE.MeshBasicMaterial({
            color: '#0f172a',
            transparent: true,
            opacity: 0.36,
            depthWrite: false,
          }),
        );
        plane.rotation.x = -Math.PI / 2;
        plane.position.set(cx, 0.03, cz);
        this.zoneGroup.add(plane);

        const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w - 0.6, 0.2, d - 0.6));
        const border = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.5 }),
        );
        border.position.set(cx, 0.12, cz);
        this.zoneGroup.add(border);
      } else {
        const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.1, d));
        const border = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: '#10b981', transparent: true, opacity: 0.22 }),
        );
        border.position.set(cx, 0.04, cz);
        this.zoneGroup.add(border);
      }
    }
  }

  private ensureGhostMesh(defId: string | null) {
    if (this.ghostDefId === defId && this.ghostGroup) return;
    if (this.ghostGroup) {
      this.scene.remove(this.ghostGroup);
      this.ghostGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          const item = obj as THREE.Mesh | THREE.LineSegments;
          item.geometry.dispose();
          if (Array.isArray(item.material)) item.material.forEach((m) => m.dispose());
          else item.material.dispose();
        }
      });
      this.ghostGroup = null;
      this.ghostOutlineMat = null;
      this.ghostArrowMat = null;
    }
    this.ghostDefId = defId;
    if (!defId) return;

    const state = useParkStore.getState();
    const def = BUILDING_MAP.get(defId);
    if (!def) return;

    const dummyBuilding: PlacedBuilding = {
      uid: 'ghost',
      defId,
      x: 0,
      z: 0,
      rotation: state.buildRotation,
      scale: state.buildScale,
      primaryColor: state.buildColor,
      accentColor: def.accentColor,
      materialFinish: state.buildFinish,
      level: 1,
      ticketPrice: 0,
      condition: 100,
      totalRevenue: 0,
      visitorsServed: 0,
      queueCount: 0,
      isOpen: true,
    };

    const built = buildProceduralBuilding(dummyBuilding, true);
    built.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = false;
        m.receiveShadow = false;
        const ghostMat = new THREE.MeshStandardMaterial({
          color: '#10b981',
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        });
        m.material = ghostMat;
      }
    });

    // Oriented footprint rectangle & front entrance arrow indicator
    const fpGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(def.size[0], 0.18, def.size[1]));
    this.ghostOutlineMat = new THREE.LineBasicMaterial({ color: '#10b981', transparent: true, opacity: 0.95 });
    const fpLines = new THREE.LineSegments(fpGeo, this.ghostOutlineMat);
    fpLines.position.y = 0.1;
    built.group.add(fpLines);

    const arrowGeo = new THREE.ConeGeometry(0.55, 1.15, 4);
    arrowGeo.rotateX(Math.PI / 2);
    this.ghostArrowMat = new THREE.MeshBasicMaterial({ color: '#10b981', transparent: true, opacity: 0.9 });
    const arrowMesh = new THREE.Mesh(arrowGeo, this.ghostArrowMat);
    arrowMesh.position.set(0, 0.25, def.size[1] / 2 + 0.85);
    built.group.add(arrowMesh);

    this.ghostGroup = built.group;
    this.ghostGroup.visible = false;
    this.scene.add(this.ghostGroup);
  }

  private getGhostPreviewContext() {
    const state = useParkStore.getState();
    let previewDefId: string | null = null;
    let ignoreUid: string | undefined;
    let mode: 'build' | 'move' | null = null;
    if (state.toolMode === 'build' && state.selectedCatalogId) {
      previewDefId = state.selectedCatalogId;
      mode = 'build';
    } else if (state.toolMode === 'move' && state.selectedBuildingUid) {
      const b = state.buildings.find((item) => item.uid === state.selectedBuildingUid);
      if (b) {
        previewDefId = b.defId;
        ignoreUid = b.uid;
        mode = 'move';
      }
    }
    return { state, previewDefId, ignoreUid, mode };
  }

  private refreshGhostPreview() {
    const { state, previewDefId, ignoreUid, mode } = this.getGhostPreviewContext();
    if (!previewDefId || !mode) {
      if (this.ghostGroup) this.ghostGroup.visible = false;
      inputBridge.setTouchGhost({ active: false, mode: null, defId: null });
      return;
    }

    this.ensureGhostMesh(previewDefId);
    const snapX = state.gridSnap ? Math.round(this.ghostPos.x / GRID_SIZE) * GRID_SIZE : this.ghostPos.x;
    const snapZ = state.gridSnap ? Math.round(this.ghostPos.z / GRID_SIZE) * GRID_SIZE : this.ghostPos.z;
    this.ghostPos.set(snapX, 0, snapZ);

    const movingBuilding =
      mode === 'move' && ignoreUid ? state.buildings.find((b) => b.uid === ignoreUid) : undefined;
    const scale = movingBuilding ? movingBuilding.scale : state.buildScale;
    const rot = movingBuilding ? movingBuilding.rotation : state.buildRotation;

    this.ghostValid = state.isPlacementValid(previewDefId, snapX, snapZ, scale, ignoreUid, rot);
    if (this.ghostGroup) {
      this.ghostGroup.visible = true;
      this.ghostGroup.position.set(snapX, 0.05, snapZ);
      this.ghostGroup.rotation.y = rot;
      this.ghostGroup.scale.setScalar(scale);
      const tint = this.ghostValid ? '#10b981' : '#ef4444';
      this.ghostGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (mat && mat.color) mat.color.set(tint);
        }
      });
      if (this.ghostOutlineMat) this.ghostOutlineMat.color.set(tint);
      if (this.ghostArrowMat) this.ghostArrowMat.color.set(tint);
    }

    const def = BUILDING_MAP.get(previewDefId);
    inputBridge.setTouchGhost({
      active: true,
      valid: this.ghostValid,
      mode,
      defId: previewDefId,
      cost: mode === 'build' ? (def?.cost ?? 0) : 0,
      x: snapX,
      z: snapZ,
    });
  }

  private positionGhostAtCameraTarget() {
    const { mode } = this.getGhostPreviewContext();
    if (!mode) return;
    this.ghostPos.set(this.controls.target.x, 0, this.controls.target.z);
    this.refreshGhostPreview();
  }

  private confirmCurrentGhostPlacement(): boolean {
    const { state, previewDefId, mode } = this.getGhostPreviewContext();
    if (!previewDefId || !mode) return false;
    this.refreshGhostPreview();
    if (!this.ghostValid) {
      state.pushNotification(
        'Vị trí chưa hợp lệ',
        'Hãy kéo hoặc di chuyển công trình đến vùng đất trống trong khu vực đã mở khóa.',
        'warning',
      );
      return false;
    }
    if (mode === 'build') {
      const ok = state.placeBuilding(
        previewDefId,
        this.ghostPos.x,
        this.ghostPos.z,
        state.buildRotation,
        state.buildScale,
      );
      if (ok) {
        this.refreshGhostPreview();
      }
      return ok;
    }
    if (mode === 'move' && state.selectedBuildingUid) {
      const moving = state.buildings.find((b) => b.uid === state.selectedBuildingUid);
      if (moving) {
        const ok = state.moveBuilding(
          state.selectedBuildingUid,
          this.ghostPos.x,
          this.ghostPos.z,
          moving.rotation,
        );
        if (ok) state.setToolMode('select');
        return ok;
      }
    }
    return false;
  }

  private bindEvents() {
    const canvas = this.renderer.domElement;

    const updateMouse = (e: PointerEvent | MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      this.activePointers.add(e.pointerId);
      const isTouch = e.pointerType === 'touch';

      // If user starts a 2-finger pinch/dolly gesture, release ghost/path drag so OrbitControls handles zoom cleanly
      if (isTouch && this.activePointers.size >= 2) {
        this.touchDraggingGhost = false;
        this.isPaintingPath = false;
        this.isFpLooking = false;
        this.gizmoDragAxis = null;
        const st = useParkStore.getState();
        if (st.cameraMode !== 'firstperson' && !st.rideCameraUid) {
          this.controls.enabled = true;
        }
        return;
      }

      if (!isTouch && e.button !== 0) return;

      this.pointerDownPos.set(e.clientX, e.clientY);
      this.lastPointer.set(e.clientX, e.clientY);
      const state = useParkStore.getState();

      if (state.cameraMode === 'firstperson') {
        this.isFpLooking = true;
      }

      // Check 3D Transform Axis Gizmo interaction first
      if (this.gizmoGroup.visible && state.selectedBuildingUid) {
        updateMouse(e);
        this.raycaster.setFromCamera(this.mouse, this.camera);
        this.raycaster.layers.set(2);
        const gizmoHits = this.raycaster.intersectObjects(this.gizmoHandles, false);
        this.raycaster.layers.set(0);
        if (gizmoHits.length > 0) {
          const axis = gizmoHits[0].object.userData.gizmoAxis as 'x' | 'z' | 'rot' | undefined;
          if (axis === 'rot') {
            state.rotateGhost(Math.PI / 4);
            return;
          }
          if (axis === 'x' || axis === 'z') {
            const sel = state.buildings.find((b) => b.uid === state.selectedBuildingUid);
            if (sel && this.raycaster.ray.intersectPlane(this.groundPlane, this.gizmoDragStartWorld)) {
              this.gizmoDragAxis = axis;
              this.gizmoOrigBuildingPos.set(sel.x, sel.z);
              this.gizmoPreviewPos.set(sel.x, sel.z);
              this.controls.enabled = false;
              canvas.style.cursor = axis === 'x' ? 'ew-resize' : 'ns-resize';
              return;
            }
          }
        }
      }

      // Touch drag-and-drop when touching on/near active ghost building footprint
      if (isTouch && (state.toolMode === 'build' || state.toolMode === 'move') && this.ghostGroup?.visible) {
        updateMouse(e);
        this.raycaster.setFromCamera(this.mouse, this.camera);
        if (this.raycaster.ray.intersectPlane(this.groundPlane, _vec3)) {
          const { previewDefId } = this.getGhostPreviewContext();
          const def = previewDefId ? BUILDING_MAP.get(previewDefId) : null;
          const grabRadius = def ? Math.max(4.5, Math.max(def.size[0], def.size[1]) * 0.72) : 5;
          if (Math.hypot(_vec3.x - this.ghostPos.x, _vec3.z - this.ghostPos.z) <= grabRadius) {
            this.touchDraggingGhost = true;
            this.controls.enabled = false;
            return;
          }
        }
      }

      if (state.toolMode === 'path') {
        this.isPaintingPath = true;
        this.controls.enabled = false;
        updateMouse(e);
        this.paintPathAtCursor();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const state = useParkStore.getState();
      const isTouch = e.pointerType === 'touch';

      if (state.cameraMode === 'firstperson' && this.isFpLooking) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        this.lastPointer.set(e.clientX, e.clientY);
        this.fpYaw -= dx * (isTouch ? 0.0055 : 0.0045);
        this.fpPitch = Math.max(-1.1, Math.min(1.0, this.fpPitch - dy * (isTouch ? 0.0055 : 0.0045)));
        return;
      }

      if (this.gizmoDragAxis && state.selectedBuildingUid) {
        updateMouse(e);
        this.raycaster.setFromCamera(this.mouse, this.camera);
        if (this.raycaster.ray.intersectPlane(this.groundPlane, _vec3)) {
          const sel = state.buildings.find((b) => b.uid === state.selectedBuildingUid);
          const handle = this.buildingHandles.get(state.selectedBuildingUid);
          if (sel && handle) {
            let nx = this.gizmoOrigBuildingPos.x;
            let nz = this.gizmoOrigBuildingPos.y;
            if (this.gizmoDragAxis === 'x') {
              const rawX = nx + (_vec3.x - this.gizmoDragStartWorld.x);
              nx = state.gridSnap ? Math.round(rawX / GRID_SIZE) * GRID_SIZE : rawX;
            } else {
              const rawZ = nz + (_vec3.z - this.gizmoDragStartWorld.z);
              nz = state.gridSnap ? Math.round(rawZ / GRID_SIZE) * GRID_SIZE : rawZ;
            }
            const valid = state.isPlacementValid(sel.defId, nx, nz, sel.scale, sel.uid, sel.rotation);
            if (valid) {
              this.gizmoPreviewPos.set(nx, nz);
              handle.group.position.set(nx, 0, nz);
              this.gizmoGroup.position.x = nx;
              this.gizmoGroup.position.z = nz;
              this.selectionRing.position.set(nx, 0.06, nz);
              this.selectionFootprint.position.set(nx, 0.08, nz);
            }
          }
        }
        return;
      }

      if (this.touchDraggingGhost && this.activePointers.size === 1) {
        updateMouse(e);
        this.raycaster.setFromCamera(this.mouse, this.camera);
        if (this.raycaster.ray.intersectPlane(this.groundPlane, this.ghostPos)) {
          this.refreshGhostPreview();
        }
        return;
      }

      const now = performance.now();
      if (now - this.lastRaycastTime < 26) return;
      this.lastRaycastTime = now;
      updateMouse(e);

      if (this.isPaintingPath && state.toolMode === 'path' && this.activePointers.size <= 1) {
        this.paintPathAtCursor();
        return;
      }

      if (isTouch) return;

      // Mouse Ghost preview for build or move (PC hover)
      const { previewDefId } = this.getGhostPreviewContext();
      if (previewDefId) {
        canvas.style.cursor = 'crosshair';
        this.raycaster.setFromCamera(this.mouse, this.camera);
        if (this.raycaster.ray.intersectPlane(this.groundPlane, this.ghostPos)) {
          this.refreshGhostPreview();
        }
        return;
      } else if (this.ghostGroup) {
        this.ghostGroup.visible = false;
      }

      // Hover cursor feedback in select / demolish / paint / path modes
      if (state.toolMode === 'path') {
        canvas.style.cursor = 'crosshair';
        return;
      }
      this.raycaster.setFromCamera(this.mouse, this.camera);
      if (this.gizmoGroup.visible) {
        this.raycaster.layers.set(2);
        const gizmoHits = this.raycaster.intersectObjects(this.gizmoHandles, false);
        this.raycaster.layers.set(0);
        if (gizmoHits.length > 0) {
          const axis = gizmoHits[0].object.userData.gizmoAxis;
          canvas.style.cursor = axis === 'x' ? 'ew-resize' : axis === 'z' ? 'ns-resize' : 'pointer';
          return;
        }
      }

      this.raycaster.layers.set(1);
      const hitBoxes = Array.from(this.buildingHandles.values()).map((h) => h.hitBox);
      const hits = this.raycaster.intersectObjects(hitBoxes, false);
      this.raycaster.layers.set(0);
      if (hits.length > 0) {
        canvas.style.cursor = state.toolMode === 'demolish' ? 'not-allowed' : 'pointer';
      } else {
        canvas.style.cursor = state.toolMode === 'demolish' ? 'crosshair' : 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      const isTouch = e.pointerType === 'touch';
      this.isFpLooking = false;
      const state = useParkStore.getState();

      if (this.touchDraggingGhost) {
        this.touchDraggingGhost = false;
        if (state.cameraMode !== 'firstperson' && !state.rideCameraUid) {
          this.controls.enabled = true;
        }
        return;
      }

      if (this.gizmoDragAxis) {
        const uid = state.selectedBuildingUid;
        this.gizmoDragAxis = null;
        if (state.cameraMode !== 'firstperson' && !state.rideCameraUid) {
          this.controls.enabled = true;
        }
        if (uid) {
          const moved =
            Math.abs(this.gizmoPreviewPos.x - this.gizmoOrigBuildingPos.x) > 0.05 ||
            Math.abs(this.gizmoPreviewPos.y - this.gizmoOrigBuildingPos.y) > 0.05;
          if (moved) {
            state.moveBuilding(uid, this.gizmoPreviewPos.x, this.gizmoPreviewPos.y);
          }
        }
        return;
      }

      if (this.isPaintingPath) {
        this.isPaintingPath = false;
        if (state.cameraMode !== 'firstperson' && !state.rideCameraUid) {
          this.controls.enabled = true;
        }
        return;
      }

      if (!isTouch && e.button !== 0) return;
      if (isTouch && this.activePointers.size > 0) return;

      const dragDist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dragDist > (isTouch ? 12 : 6)) return;

      updateMouse(e);
      if (isTouch && (state.toolMode === 'build' || state.toolMode === 'move')) {
        // Tapping ground on mobile relocates the ghost preview safely; confirm button places it
        this.raycaster.setFromCamera(this.mouse, this.camera);
        if (this.raycaster.ray.intersectPlane(this.groundPlane, this.ghostPos)) {
          this.refreshGhostPreview();
        }
        return;
      }

      this.handleCanvasClick();
    };

    const onDoubleClick = (e: MouseEvent) => {
      const state = useParkStore.getState();
      if (state.cameraMode === 'firstperson' || state.rideCameraUid || state.toolMode !== 'select') return;
      updateMouse(e);
      this.raycaster.setFromCamera(this.mouse, this.camera);
      this.raycaster.layers.set(1);
      const hitBoxes = Array.from(this.buildingHandles.values()).map((h) => h.hitBox);
      const intersects = this.raycaster.intersectObjects(hitBoxes, false);
      this.raycaster.layers.set(0);
      if (intersects.length > 0) {
        const bUid = intersects[0].object.userData.buildingUid as string;
        const b = state.buildings.find((item) => item.uid === bUid);
        if (b) {
          state.selectPlacedBuilding(bUid);
          this.targetCamLook.set(b.x, 0, b.z);
          this.targetCamPos.set(b.x + 22, 20, b.z + 26);
          this.cameraTransitionActive = true;
        }
      }
    };

    const resetInputState = () => {
      this.activePointers.clear();
      this.touchDraggingGhost = false;
      this.isFpLooking = false;
      this.isPaintingPath = false;
      this.gizmoDragAxis = null;
      this.keys = {};
      const state = useParkStore.getState();
      if (state.cameraMode !== 'firstperson' && !state.rideCameraUid) {
        this.controls.enabled = true;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys[e.code] = true;
      const state = useParkStore.getState();

      if (e.key === 'r' || e.key === 'R') {
        state.rotateGhost();
      } else if (e.key === 'Escape') {
        if (state.rideCameraUid) {
          state.setRideCameraUid(null);
        } else if (state.toolMode !== 'select') {
          state.setToolMode('select');
        } else {
          state.selectPlacedBuilding(null);
          state.selectStaffMember(null);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        state.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        state.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        state.copySelectedBuilding();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        state.pasteBuilding();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys[e.code] = false;
    };

    const onResize = () => {
      if (!this.container) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer?.setSize(w, h);
      this.bloomPass?.setSize(w, h);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', resetInputState);
    window.addEventListener('blur', resetInputState);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);

    // Store cleanup helper on instance
    this.cleanupEvents = () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', resetInputState);
      window.removeEventListener('blur', resetInputState);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
    };
  }

  private cleanupEvents: () => void = () => {};

  private paintPathAtCursor() {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    if (this.raycaster.ray.intersectPlane(this.groundPlane, _vec3)) {
      const gx = Math.round(_vec3.x / GRID_SIZE);
      const gz = Math.round(_vec3.z / GRID_SIZE);
      useParkStore.getState().addPathTile(gx, gz);
    }
  }

  private handleCanvasClick() {
    const state = useParkStore.getState();

    if (state.toolMode === 'build' && state.selectedCatalogId) {
      if (this.ghostValid) {
        state.placeBuilding(
          state.selectedCatalogId,
          this.ghostPos.x,
          this.ghostPos.z,
          state.buildRotation,
          state.buildScale,
        );
      }
      return;
    }

    if (state.toolMode === 'move' && state.selectedBuildingUid) {
      const moving = state.buildings.find((b) => b.uid === state.selectedBuildingUid);
      if (this.ghostValid && moving) {
        state.moveBuilding(state.selectedBuildingUid, this.ghostPos.x, this.ghostPos.z, moving.rotation);
        state.setToolMode('select');
      }
      return;
    }

    // Raycast against Layer 1 hitboxes for fast selection / demolish / paint
    this.raycaster.setFromCamera(this.mouse, this.camera);
    this.raycaster.layers.set(1);
    const hitBoxes = Array.from(this.buildingHandles.values()).map((h) => h.hitBox);
    const intersects = this.raycaster.intersectObjects(hitBoxes, false);
    this.raycaster.layers.set(0);

    if (intersects.length > 0) {
      const bUid = intersects[0].object.userData.buildingUid as string;
      if (state.toolMode === 'demolish') {
        state.demolishBuilding(bUid);
      } else if (state.toolMode === 'paint') {
        state.updateBuilding(bUid, {
          primaryColor: state.buildColor,
          materialFinish: state.buildFinish,
        });
      } else {
        state.selectPlacedBuilding(bUid);
      }
      return;
    }

    // Check path demolish
    if (state.toolMode === 'demolish') {
      const pathHits = this.raycaster.intersectObjects(Array.from(this.pathMeshes.values()), true);
      if (pathHits.length > 0) {
        const hitObj = pathHits[0].object;
        const key = (hitObj.userData.pathKey ?? hitObj.parent?.userData.pathKey) as string | undefined;
        if (key) state.removePathTile(key);
        return;
      }
    }

    if (state.toolMode === 'select') {
      // Check 3D Staff hit via ray proximity so any staff member is directly inspectable
      let bestStaffId: string | null = null;
      let bestCamDist = Infinity;
      for (const m of state.staff) {
        const sx = m.x ?? 0;
        const sz = m.z ?? 30;
        _vec3.set(sx, 0.85, sz);
        const rayDist = this.raycaster.ray.distanceToPoint(_vec3);
        if (rayDist < 0.95) {
          const camDist = this.camera.position.distanceToSquared(_vec3);
          if (camDist < bestCamDist) {
            bestCamDist = camDist;
            bestStaffId = m.id;
          }
        }
      }
      if (bestStaffId) {
        state.selectStaffMember(bestStaffId);
        return;
      }
      state.selectPlacedBuilding(null);
      state.selectStaffMember(null);
    }
  }

  private updateAtmosphere(timeOfDay: number, weather: WeatherType, dt: number) {
    // Sun arc from 5:30 to 19:00, centered around camera target snapped to texel grid
    const sunAngle = ((timeOfDay - 6) / 12) * Math.PI;
    const isNight = timeOfDay >= 19.5 || timeOfDay < 5.5;
    const isDawn = timeOfDay >= 5.5 && timeOfDay < 7.5;
    const isSunset = timeOfDay >= 17.0 && timeOfDay < 19.5;

    const snapStep = 116 / 1024;
    const tx = Math.round(this.controls.target.x / snapStep) * snapStep;
    const tz = Math.round(this.controls.target.z / snapStep) * snapStep;
    this.sunLight.target.position.set(tx, 0, tz);

    if (!isNight) {
      this.sunLight.position.set(
        tx + Math.cos(sunAngle) * 75,
        Math.max(12, Math.sin(sunAngle) * 80),
        tz + 32,
      );
    } else {
      this.sunLight.position.set(tx - 35, 55, tz - 25);
    }

    let targetNightFactor = 0;
    if (isNight) {
      _color.set('#0b132b');
      this.skyTopColor.set('#030712');
      targetNightFactor = 1.0;
      this.sunLight.color.set('#93c5fd');
      this.sunLight.intensity = 0.48;
      this.hemiLight.color.set('#1e3a8a');
      this.hemiLight.groundColor.set('#0f172a');
      this.hemiLight.intensity = 0.36;
    } else if (isDawn) {
      _color.set('#fda4af');
      this.skyTopColor.set('#312e81');
      targetNightFactor = 0.18;
      this.sunLight.color.set('#fed7aa');
      this.sunLight.intensity = 1.1;
      this.hemiLight.color.set('#fbcfe8');
      this.hemiLight.groundColor.set('#365314');
      this.hemiLight.intensity = 0.54;
    } else if (isSunset) {
      _color.set('#fb923c');
      this.skyTopColor.set('#3730a3');
      targetNightFactor = 0.24;
      this.sunLight.color.set('#fdba74');
      this.sunLight.intensity = 1.15;
      this.hemiLight.color.set('#fed7aa');
      this.hemiLight.groundColor.set('#3f6212');
      this.hemiLight.intensity = 0.5;
    } else {
      _color.set('#93c5fd');
      this.skyTopColor.set('#1d4ed8');
      targetNightFactor = 0.0;
      this.sunLight.color.set('#fff7ed');
      this.sunLight.intensity = 1.52;
      this.hemiLight.color.set('#bae6fd');
      this.hemiLight.groundColor.set('#3f6212');
      this.hemiLight.intensity = 0.6;
    }

    // Weather overrides
    let targetFogDensity = 0.0036;
    if (weather === 'cloudy') {
      _color.lerp(new THREE.Color('#64748b'), 0.45);
      this.skyTopColor.lerp(new THREE.Color('#475569'), 0.55);
      this.sunLight.intensity *= 0.68;
      targetFogDensity = 0.0052;
      targetNightFactor *= 0.35;
    } else if (weather === 'rain') {
      _color.lerp(new THREE.Color('#334155'), 0.62);
      this.skyTopColor.lerp(new THREE.Color('#1e293b'), 0.7);
      this.sunLight.intensity *= 0.55;
      targetFogDensity = 0.0072;
      targetNightFactor *= 0.2;
    } else if (weather === 'fog') {
      _color.lerp(new THREE.Color('#cbd5e1'), isNight ? 0.25 : 0.65);
      this.skyTopColor.lerp(new THREE.Color('#94a3b8'), isNight ? 0.3 : 0.65);
      this.sunLight.intensity *= 0.62;
      targetFogDensity = 0.0155;
      targetNightFactor *= 0.2;
    }

    const lerpAmt = Math.min(1, dt * 2.5);
    this.skyColor.lerp(_color, lerpAmt);
    this.fog.color.copy(this.skyColor);
    this.fog.density = THREE.MathUtils.damp(this.fog.density, targetFogDensity, 2.5, dt);

    this.skyUniforms.uHorizonColor.value.copy(this.skyColor);
    this.skyUniforms.uTopColor.value.lerp(this.skyTopColor, lerpAmt);
    this.skyUniforms.uSunDir.value.copy(this.sunLight.position).sub(this.sunLight.target.position).normalize();
    this.skyUniforms.uNightFactor.value = THREE.MathUtils.damp(
      this.skyUniforms.uNightFactor.value,
      targetNightFactor,
      2.5,
      dt,
    );
    sharedShaderUniforms.uSunDir.value.copy(this.skyUniforms.uSunDir.value);
    sharedShaderUniforms.uNightFactor.value = this.skyUniforms.uNightFactor.value;
    if (this.colorGradePass) {
      this.colorGradePass.uniforms.uNightFactor.value = this.skyUniforms.uNightFactor.value;
    }

    const targetEnvIntensity = isNight ? 0.22 : isDawn || isSunset ? 0.38 : 0.46;
    this.scene.environmentIntensity = THREE.MathUtils.damp(this.scene.environmentIntensity, targetEnvIntensity, 2.5, dt);
    const targetExposure = isNight ? 1.04 : isDawn || isSunset ? 0.98 : 0.94;
    this.renderer.toneMappingExposure = THREE.MathUtils.damp(this.renderer.toneMappingExposure, targetExposure, 2.5, dt);

    if (this.bloomPass) {
      this.bloomPass.strength = THREE.MathUtils.damp(this.bloomPass.strength, isNight ? 0.26 : 0.025, 3, dt);
    }

    // Rain particles centered around view target with wind slant
    this.rainPoints.visible = weather === 'rain';
    if (weather === 'rain') {
      this.rainPoints.position.set(this.controls.target.x, 0, this.controls.target.z);
      const pos = this.rainPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * 36;
        let x = pos.getX(i) + dt * 2.4;
        if (y < 0) y = 42;
        if (x > 70) x = -70;
        pos.setXY(i, x, y);
      }
      pos.needsUpdate = true;
    }

    // Drifting clouds
    this.cloudsGroup.visible = !isNight || weather === 'cloudy';
    this.cloudsGroup.children.forEach((c, idx) => {
      c.position.x += dt * (0.8 + (idx % 3) * 0.35);
      if (c.position.x > 110) c.position.x = -110;
    });

    // Night skyline window glow
    const skylineGlow = isNight ? 0.92 : isSunset || isDawn ? 0.28 : 0.0;
    for (const wm of this.skylineWindowMats) {
      wm.emissiveIntensity = skylineGlow;
    }

    // Night fireworks
    this.updateFireworks(isNight, dt);
  }

  private updateFireworks(isNight: boolean, dt: number) {
    if (isNight) {
      this.fireworkCooldown -= dt;
      if (this.fireworkCooldown <= 0 && this.fireworkParticles.length < 320) {
        this.fireworkCooldown = 0.85 + Math.random() * 1.4;
        const cx = (Math.random() - 0.5) * 70;
        const cy = 26 + Math.random() * 18;
        const cz = -22 + (Math.random() - 0.5) * 45;
        const outerColor = new THREE.Color().setHSL(Math.random(), 0.95, 0.62);
        const innerColor = new THREE.Color().setHSL((Math.random() + 0.4) % 1, 0.95, 0.68);
        // Dual-ring chrysanthemum burst
        for (let i = 0; i < 48; i++) {
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const isInner = i < 16;
          const spd = isInner ? 4.2 + Math.random() * 2.5 : 8.5 + Math.random() * 5.0;
          this.fireworkParticles.push({
            pos: new THREE.Vector3(cx, cy, cz),
            vel: new THREE.Vector3(
              Math.sin(phi) * Math.cos(theta) * spd,
              Math.cos(phi) * spd,
              Math.sin(phi) * Math.sin(theta) * spd,
            ),
            life: 0,
            maxLife: isInner ? 1.15 : 1.55 + Math.random() * 0.45,
            color: isInner ? innerColor : outerColor,
          });
        }
        // Occasional ground fan flare fountain
        if (Math.random() < 0.45) {
          const fanX = (Math.random() - 0.5) * 32;
          const fanCol = new THREE.Color().setHSL(Math.random(), 0.95, 0.6);
          for (let f = -3; f <= 3; f++) {
            this.fireworkParticles.push({
              pos: new THREE.Vector3(fanX, 2.5, -18),
              vel: new THREE.Vector3(f * 2.2, 16 + Math.random() * 4, (Math.random() - 0.5) * 2),
              life: 0,
              maxLife: 1.05,
              color: fanCol,
            });
          }
        }
      }
    }

    const posAttr = this.fireworkGeo.attributes.position as THREE.BufferAttribute;
    const colAttr = this.fireworkGeo.attributes.color as THREE.BufferAttribute;
    const alive: FireworkParticle[] = [];

    for (const p of this.fireworkParticles) {
      p.life += dt;
      if (p.life < p.maxLife) {
        p.vel.y -= dt * 5.2;
        p.pos.addScaledVector(p.vel, dt);
        alive.push(p);
      }
    }
    this.fireworkParticles = alive;

    for (let i = 0; i < 480; i++) {
      if (i < alive.length) {
        const p = alive[i];
        const fade = 1 - p.life / p.maxLife;
        posAttr.setXYZ(i, p.pos.x, p.pos.y, p.pos.z);
        colAttr.setXYZ(i, p.color.r * fade, p.color.g * fade, p.color.b * fade);
      } else {
        posAttr.setXYZ(i, 0, -50, 0);
        colAttr.setXYZ(i, 0, 0, 0);
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  private resolveNpcAnimAction(n: ReturnType<typeof useParkStore.getState>['npcs'][number]): CharacterAnimAction {
    if (n.animAction) return n.animAction;
    switch (n.state) {
      case 'resting':
        return 'sit';
      case 'eating':
        return 'eat';
      case 'photo':
        return 'take_photo';
      case 'queuing':
        return 'queue';
      case 'riding':
        return 'ride';
      case 'walking':
      case 'entering':
      case 'leaving':
        return 'walk';
      default:
        return 'idle';
    }
  }

  private updateNpcInstances(elapsed: number, animDt: number) {
    const storeState = useParkStore.getState();
    const npcs = storeState.npcs;
    const pets = storeState.pets;
    const count = Math.min(npcs.length, MAX_NPCS);
    const petCount = Math.min(pets.length, MAX_PETS);

    // Track enclosed buildings so indoor guests tuck smoothly inside
    const enclosedUids = new Set<string>();
    for (const b of storeState.buildings) {
      if (ENCLOSED_BUILDING_IDS.has(b.defId)) {
        enclosedUids.add(b.uid);
      }
    }

    const updatedRideGroups = new Set<string>();
    const seatMatricesPrepared = (uid: string) => {
      const h = this.buildingHandles.get(uid);
      if (!h) return null;
      if (!updatedRideGroups.has(uid)) {
        h.group.updateMatrixWorld(true);
        updatedRideGroups.add(uid);
      }
      return h;
    };

    // Select closest visible NPCs within LOD0 radius for full Skeletal SkinnedMesh + AnimationMixer
    const heroMaxDistSq = this.isMobileDevice ? 900 : 1764;
    const shadowCullDistSq = this.isMobileDevice ? 4096 : 8100;
    const cx = this.camera.position.x;
    const cz = this.camera.position.z;

    const heroIds = new Set<number>();
    if (this.heroBudget > 0 && !this.isSoftwareGl) {
      const candidates: { idx: number; distSq: number }[] = [];
      for (let i = 0; i < count; i++) {
        const n = npcs[i];
        const inside =
          (n.state === 'riding' || n.state === 'eating' || n.state === 'shopping' || n.state === 'resting') &&
          !!n.targetBuildingUid &&
          enclosedUids.has(n.targetBuildingUid);
        if (inside) continue;
        let px = n.x;
        let pz = n.z;
        if ((n.state === 'riding' || (n.state === 'resting' && n.seatIndex !== undefined)) && n.targetBuildingUid) {
          const h = seatMatricesPrepared(n.targetBuildingUid);
          if (h?.getRideSeatWorldTransform) {
            h.getRideSeatWorldTransform(n.seatIndex ?? n.id, _seatPos, _seatQuat);
            px = _seatPos.x;
            pz = _seatPos.z;
          }
        }
        const dx = px - cx;
        const dz = pz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 <= heroMaxDistSq) {
          candidates.push({ idx: i, distSq: d2 });
        }
      }
      candidates.sort((a, b) => a.distSq - b.distSq);
      const limit = Math.min(this.heroBudget, candidates.length);
      for (let k = 0; k < limit; k++) {
        heroIds.add(npcs[candidates[k].idx].id);
      }
    }

    // Evict out-of-range hero rigs
    for (const [id, handle] of this.heroNpcPool.entries()) {
      if (!heroIds.has(id)) {
        this.scene.remove(handle.group);
        handle.dispose();
        this.heroNpcPool.delete(id);
      }
    }

    this.npcBodyMesh.count = count;
    this.npcHipsMesh.count = count;
    this.npcHeadMesh.count = count;
    this.npcNoseMesh.count = count;
    this.npcHairMesh.count = count;
    this.npcHatMesh.count = count;
    this.npcArmLMesh.count = count;
    this.npcArmRMesh.count = count;
    this.npcHandLMesh.count = count;
    this.npcHandRMesh.count = count;
    this.npcLegLMesh.count = count;
    this.npcLegRMesh.count = count;
    this.npcShoeLMesh.count = count;
    this.npcShoeRMesh.count = count;
    this.npcBalloonMesh.count = count;
    this.npcUmbrellaMesh.count = count;
    this.npcShadowMesh.count = count;

    for (let i = 0; i < count; i++) {
      const n = npcs[i];
      const insideEnclosed =
        (n.state === 'riding' || n.state === 'eating' || n.state === 'shopping' || n.state === 'resting') &&
        !!n.targetBuildingUid &&
        enclosedUids.has(n.targetBuildingUid);
      const isHero = !insideEnclosed && heroIds.has(n.id);

      let hasMountedSeat = false;
      let seatPose: 'ride' | 'sit' | 'stand' | 'swim' | 'celebrate' = 'ride';
      let mountScale = 1;
      if (
        !insideEnclosed &&
        (n.state === 'riding' || (n.state === 'resting' && n.seatIndex !== undefined)) &&
        n.targetBuildingUid
      ) {
        const rideHandle = seatMatricesPrepared(n.targetBuildingUid);
        if (rideHandle?.getRideSeatWorldTransform) {
          const resolved = rideHandle.getRideSeatWorldTransform(n.seatIndex ?? n.id, _seatPos, _seatQuat);
          if (resolved) {
            hasMountedSeat = true;
            seatPose = resolved;
            mountScale = rideHandle.group.scale.x;
          }
        }
      }

      const s =
        n.ageGroup === 'child'
          ? 0.68
          : n.ageGroup === 'teen'
            ? 0.90
            : n.ageGroup === 'senior'
              ? 0.95
              : 1.0;
      const headScale =
        n.ageGroup === 'child'
          ? 0.82
          : n.ageGroup === 'teen'
            ? 0.95
            : n.ageGroup === 'senior'
              ? 0.99
              : 1.0;

      let action = this.resolveNpcAnimAction(n);
      if (hasMountedSeat) {
        action =
          seatPose === 'ride'
            ? 'ride'
            : seatPose === 'sit'
              ? 'sit'
              : seatPose === 'celebrate'
                ? 'celebrate'
                : 'idle';
      }

      if (isHero) {
        let hero = this.heroNpcPool.get(n.id);
        if (!hero) {
          hero = createSkinnedCharacter(
            n.characterVariant ?? n.id,
            {
              shirt: n.shirtColor,
              pants: n.pantsColor,
              hair: n.hairColor,
              skin: n.skinColor,
              hat: n.hatColor,
            },
            !this.isSoftwareGl,
          );
          hero.group.userData.baseScale = hero.group.scale.x;
          this.scene.add(hero.group);
          this.heroNpcPool.set(n.id, hero);
        }
        const baseScale = (hero.group.userData.baseScale as number) || hero.group.scale.x;
        hero.setAction(action, action === 'run' ? 1.25 : 1.0);
        hero.update(animDt);
        if (hasMountedSeat) {
          hero.group.position.copy(_seatPos);
          hero.group.quaternion.copy(_seatQuat);
          hero.group.scale.setScalar(baseScale * mountScale);
        } else {
          hero.group.position.set(n.x, 0, n.z);
          hero.group.quaternion.setFromEuler(_euler.set(0, n.heading, 0, 'YXZ'));
          hero.group.scale.setScalar(baseScale);
        }
      }

      if (insideEnclosed || isHero) {
        _euler.set(0, 0, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(0, -30, 0);
        _scale.set(0.0001, 0.0001, 0.0001);
        _mat4.compose(_vec3, _quat, _scale);
        this.npcShadowMesh.setMatrixAt(i, _mat4);
        this.npcHipsMesh.setMatrixAt(i, _mat4);
        this.npcBodyMesh.setMatrixAt(i, _mat4);
        this.npcHeadMesh.setMatrixAt(i, _mat4);
        this.npcNoseMesh.setMatrixAt(i, _mat4);
        this.npcHairMesh.setMatrixAt(i, _mat4);
        this.npcHatMesh.setMatrixAt(i, _mat4);
        this.npcArmLMesh.setMatrixAt(i, _mat4);
        this.npcHandLMesh.setMatrixAt(i, _mat4);
        this.npcArmRMesh.setMatrixAt(i, _mat4);
        this.npcHandRMesh.setMatrixAt(i, _mat4);
        this.npcLegLMesh.setMatrixAt(i, _mat4);
        this.npcShoeLMesh.setMatrixAt(i, _mat4);
        this.npcLegRMesh.setMatrixAt(i, _mat4);
        this.npcShoeRMesh.setMatrixAt(i, _mat4);

        if (insideEnclosed || hasMountedSeat) {
          this.npcBalloonMesh.setMatrixAt(i, _mat4);
          this.npcUmbrellaMesh.setMatrixAt(i, _mat4);
          continue;
        }

        // Render hero balloon / umbrella seamlessly using instanced props
        const cosH = Math.cos(n.heading);
        const sinH = Math.sin(n.heading);
        const rightX = cosH;
        const rightZ = -sinH;
        const fwdX = sinH;
        const fwdZ = cosH;
        const shoulderY = 1.38 * s;
        const shoulderOffset = 0.22 * s;
        const headY = 1.46 * s + 0.16 * headScale * s;

        if (n.hasBalloon && !n.hasUmbrella) {
          _euler.set(0.06 * Math.sin(n.walkPhase * 0.7), n.heading, 0.05 * Math.cos(n.walkPhase * 0.5), 'YXZ');
          _quat.setFromEuler(_euler);
          _vec3.set(
            n.x + rightX * (shoulderOffset + 0.04) + fwdX * 0.22 * s,
            shoulderY - 0.18 * s + Math.sin(n.walkPhase * 0.4) * 0.04,
            n.z + rightZ * (shoulderOffset + 0.04) + fwdZ * 0.22 * s,
          );
          _scale.set(0.95, 0.95, 0.95);
          _mat4.compose(_vec3, _quat, _scale);
          this.npcBalloonMesh.setMatrixAt(i, _mat4);
          _color.setHex(n.balloonColor);
          this.npcBalloonMesh.setColorAt(i, _color);
        } else {
          _euler.set(0, 0, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          _vec3.set(0, -30, 0);
          _scale.set(0.0001, 0.0001, 0.0001);
          _mat4.compose(_vec3, _quat, _scale);
          this.npcBalloonMesh.setMatrixAt(i, _mat4);
        }

        if (n.hasUmbrella) {
          _euler.set(0, n.heading, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          _vec3.set(n.x, headY + 0.44 * headScale, n.z);
          _scale.set(s, s, s);
          _mat4.compose(_vec3, _quat, _scale);
          this.npcUmbrellaMesh.setMatrixAt(i, _mat4);
        } else {
          _euler.set(0, 0, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          _vec3.set(0, -30, 0);
          _scale.set(0.0001, 0.0001, 0.0001);
          _mat4.compose(_vec3, _quat, _scale);
          this.npcUmbrellaMesh.setMatrixAt(i, _mat4);
        }
        continue;
      }

      const effS = hasMountedSeat ? s * mountScale : s;
      const effHead = hasMountedSeat ? headScale * mountScale : headScale;

      const isMoving = !hasMountedSeat && (action === 'walk' || action === 'run');
      const isQueuing = !hasMountedSeat && action === 'queue';
      const isPhoto = !hasMountedSeat && action === 'take_photo';
      const isEatingOrShop = !hasMountedSeat && (action === 'eat' || n.state === 'shopping');
      const isRiding = action === 'ride';
      const isSeated = action === 'sit' || isRiding;
      const isSwimming = hasMountedSeat && seatPose === 'swim';
      const isCelebrating = action === 'celebrate' || action === 'laugh';
      const isDisappointed = !hasMountedSeat && action === 'disappointed';

      const bob = isMoving
        ? Math.abs(Math.sin(n.walkPhase)) * (action === 'run' ? 0.1 : 0.07) * effS
        : isCelebrating
          ? Math.abs(Math.sin(elapsed * 5 + n.id)) * 0.08 * effS
          : 0;
      const sitY = isSeated ? -0.04 * effS : 0;
      const swing = isMoving ? Math.sin(n.walkPhase) * (action === 'run' ? 0.72 : 0.52) : 0;
      const armSwing = isMoving
        ? Math.sin(n.walkPhase) * (action === 'run' ? 0.65 : 0.46)
        : isQueuing
          ? Math.sin(elapsed * 2.2 + n.id) * 0.08
          : action === 'talk'
            ? Math.sin(elapsed * 4.5 + n.id) * 0.28
            : 0;
      const swayYaw = isQueuing ? Math.sin(elapsed * 1.4 + n.id * 1.3) * 0.14 : 0;
      const heading = n.heading + swayYaw;

      if (!hasMountedSeat) {
        _seatPos.set(n.x, 0, n.z);
        _seatQuat.setFromEuler(_euler.set(0, heading, 0, 'YXZ'));
      }

      const composeSeatedPart = (lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, ps: number) => {
        _partOffset.set(lx, ly, lz).applyQuaternion(_seatQuat).add(_seatPos);
        _partQuat.setFromEuler(_euler.set(rx, ry, rz, 'YXZ')).premultiply(_seatQuat);
        _scale.set(ps, ps, ps);
        _mat4.compose(_partOffset, _partQuat, _scale);
      };

      // Ground contact shadow (hidden on rides or beyond shadowCullDistSq)
      const camD2 = (_seatPos.x - cx) * (_seatPos.x - cx) + (_seatPos.z - cz) * (_seatPos.z - cz);
      _euler.set(0, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      if (hasMountedSeat || camD2 > shadowCullDistSq) {
        _vec3.set(0, -30, 0);
        _scale.set(0.0001, 0.0001, 0.0001);
      } else {
        _vec3.set(_seatPos.x, 0.02, _seatPos.z);
        _scale.set(0.85 * effS, 1, 0.85 * effS);
      }
      _mat4.compose(_vec3, _quat, _scale);
      this.npcShadowMesh.setMatrixAt(i, _mat4);

      const spinePitch = isDisappointed ? 0.16 : isRiding ? -0.1 : 0;

      // Hips / Pelvis
      composeSeatedPart(0, 0.53 * effS + bob * 0.5 + sitY, 0, spinePitch, 0, 0, effS);
      this.npcHipsMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.pantsColor);
      this.npcHipsMesh.setColorAt(i, _color);

      // Torso (Shirt)
      composeSeatedPart(0, 0.84 * effS + bob + sitY, 0, spinePitch, 0, 0, effS);
      this.npcBodyMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.shirtColor);
      this.npcBodyMesh.setColorAt(i, _color);

      // Head with full eyes/brows/cheeks/mouth texture
      const headY = 1.13 * effS + 0.16 * effHead + bob + sitY;
      composeSeatedPart(0, headY, 0, spinePitch * 0.5, 0, 0, effHead);
      this.npcHeadMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.skinColor);
      this.npcHeadMesh.setColorAt(i, _color);

      // 3D Nose protruding cleanly along +Z facing
      composeSeatedPart(0, headY - 0.012 * effHead, 0.16 * effHead, spinePitch * 0.5, 0, 0, effHead);
      this.npcNoseMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.skinColor).multiplyScalar(0.92);
      this.npcNoseMesh.setColorAt(i, _color);

      // Hair cap
      composeSeatedPart(0, headY + 0.015 * effHead, 0, spinePitch * 0.5, 0, 0, effHead);
      this.npcHairMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.hairColor);
      this.npcHairMesh.setColorAt(i, _color);

      // Optional Cap/Hat
      if (n.hasHat) {
        composeSeatedPart(0, headY + 0.11 * effHead, 0, spinePitch * 0.5, 0, 0, effHead);
        this.npcHatMesh.setMatrixAt(i, _mat4);
        _color.setHex(n.hatColor);
        this.npcHatMesh.setColorAt(i, _color);
      } else {
        _vec3.set(0, -30, 0);
        _scale.set(0.0001, 0.0001, 0.0001);
        _mat4.compose(_vec3, _quat, _scale);
        this.npcHatMesh.setMatrixAt(i, _mat4);
      }

      // Left & Right Arms (Sleeves + Forearms/Hands)
      const shoulderY = 1.05 * effS + bob + sitY;
      const shoulderOffset = 0.21 * effS;

      const lArmPitch = isCelebrating
        ? -2.45
        : isRiding
          ? -1.55 - Math.sin(elapsed * 4.5 + n.id) * 0.28
          : isSwimming
            ? -0.95 - Math.sin(elapsed * 5 + n.id) * 0.45
            : isPhoto
              ? -1.15
              : -armSwing;
      const lArmRoll = isCelebrating || isRiding ? -0.26 : -0.06;
      composeSeatedPart(-shoulderOffset, shoulderY, 0, lArmPitch, 0, lArmRoll, effS);
      this.npcArmLMesh.setMatrixAt(i, _mat4);
      this.npcHandLMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.shirtColor);
      this.npcArmLMesh.setColorAt(i, _color);
      _color.setHex(n.skinColor);
      this.npcHandLMesh.setColorAt(i, _color);

      const rArmPitch = isCelebrating
        ? -2.45
        : isRiding
          ? -1.55 - Math.cos(elapsed * 4.5 + n.id) * 0.28
          : isSwimming
            ? -0.95 + Math.sin(elapsed * 5 + n.id) * 0.45
            : isPhoto
              ? -1.25
              : isEatingOrShop
                ? -0.68 - Math.abs(Math.sin(elapsed * 3.4 + n.id)) * 0.35
                : n.hasBalloon && !hasMountedSeat
                  ? -0.58
                  : armSwing;
      const rArmRoll = isCelebrating || isRiding ? 0.26 : 0.06;
      composeSeatedPart(shoulderOffset, shoulderY, 0, rArmPitch, 0, rArmRoll, effS);
      this.npcArmRMesh.setMatrixAt(i, _mat4);
      this.npcHandRMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.shirtColor);
      this.npcArmRMesh.setColorAt(i, _color);
      _color.setHex(n.skinColor);
      this.npcHandRMesh.setColorAt(i, _color);

      // Left & Right Legs + Shoes (hip pivot at y = 0.50 * effS)
      const hipY = 0.50 * effS + sitY;
      const hipOffset = 0.085 * effS;
      const legPitchL = isSeated ? -1.35 : swing;
      const legPitchR = isSeated ? -1.35 : -swing;

      composeSeatedPart(-hipOffset, hipY, 0, legPitchL, 0, 0, effS);
      this.npcLegLMesh.setMatrixAt(i, _mat4);
      this.npcShoeLMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.pantsColor);
      this.npcLegLMesh.setColorAt(i, _color);

      composeSeatedPart(hipOffset, hipY, 0, legPitchR, 0, 0, effS);
      this.npcLegRMesh.setMatrixAt(i, _mat4);
      this.npcShoeRMesh.setMatrixAt(i, _mat4);
      this.npcLegRMesh.setColorAt(i, _color);

      // Child Balloon floating above right hand (hidden on rides)
      if (n.hasBalloon && !n.hasUmbrella && !hasMountedSeat) {
        composeSeatedPart(
          shoulderOffset + 0.04,
          shoulderY - 0.18 * effS + Math.sin(n.walkPhase * 0.4) * 0.04,
          0.22 * effS,
          0.06 * Math.sin(n.walkPhase * 0.7),
          0,
          0.05 * Math.cos(n.walkPhase * 0.5),
          0.95,
        );
        this.npcBalloonMesh.setMatrixAt(i, _mat4);
        _color.setHex(n.balloonColor);
        this.npcBalloonMesh.setColorAt(i, _color);
      } else {
        _vec3.set(0, -30, 0);
        _scale.set(0.0001, 0.0001, 0.0001);
        _mat4.compose(_vec3, _quat, _scale);
        this.npcBalloonMesh.setMatrixAt(i, _mat4);
      }

      // Umbrella when raining (hidden on rides)
      if (n.hasUmbrella && !hasMountedSeat) {
        composeSeatedPart(0, headY + 0.44 * effHead, 0, 0, 0, 0, effS);
      } else {
        _vec3.set(0, -30, 0);
        _scale.set(0.0001, 0.0001, 0.0001);
        _mat4.compose(_vec3, _quat, _scale);
      }
      this.npcUmbrellaMesh.setMatrixAt(i, _mat4);
    }

    // --- COMPANION PETS ---
    this.petBodyMesh.count = petCount;
    this.petHeadMesh.count = petCount;
    this.petSnoutMesh.count = petCount;
    this.petEarLMesh.count = petCount;
    this.petEarRMesh.count = petCount;
    this.petCollarMesh.count = petCount;
    this.petLegFLMesh.count = petCount;
    this.petLegFRMesh.count = petCount;
    this.petLegBLMesh.count = petCount;
    this.petLegBRMesh.count = petCount;
    this.petTailMesh.count = petCount;
    this.petShadowMesh.count = petCount;

    for (let i = 0; i < petCount; i++) {
      const p = pets[i];
      const ps = p.scale;
      const petBob = Math.abs(Math.sin(p.walkPhase)) * 0.03 * ps;
      const trot = Math.sin(p.walkPhase) * 0.48;

      const cosH = Math.cos(p.heading);
      const sinH = Math.sin(p.heading);
      const rightX = cosH;
      const rightZ = -sinH;
      const fwdX = sinH;
      const fwdZ = cosH;

      // Pet ground shadow
      _euler.set(0, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(p.x, 0.02, p.z);
      _scale.set(0.62 * ps, 1, 0.62 * ps);
      _mat4.compose(_vec3, _quat, _scale);
      this.petShadowMesh.setMatrixAt(i, _mat4);

      // Pet Body
      _euler.set(0, p.heading, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(p.x, 0.27 * ps + petBob, p.z);
      _scale.set(ps, ps, ps);
      _mat4.compose(_vec3, _quat, _scale);
      this.petBodyMesh.setMatrixAt(i, _mat4);
      _color.setHex(p.coatColor);
      this.petBodyMesh.setColorAt(i, _color);

      // Pet Head + Face Texture
      const pHeadX = p.x + fwdX * 0.25 * ps;
      const pHeadY = 0.41 * ps + petBob;
      const pHeadZ = p.z + fwdZ * 0.25 * ps;
      _vec3.set(pHeadX, pHeadY, pHeadZ);
      _mat4.compose(_vec3, _quat, _scale);
      this.petHeadMesh.setMatrixAt(i, _mat4);
      this.petHeadMesh.setColorAt(i, _color);

      // Snout + Dark Nose
      _vec3.set(p.x + fwdX * 0.36 * ps, pHeadY - 0.035 * ps, p.z + fwdZ * 0.36 * ps);
      _mat4.compose(_vec3, _quat, _scale);
      this.petSnoutMesh.setMatrixAt(i, _mat4);

      // Collar
      _euler.set(0.42, p.heading, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(p.x + fwdX * 0.18 * ps, 0.34 * ps + petBob, p.z + fwdZ * 0.18 * ps);
      _mat4.compose(_vec3, _quat, _scale);
      this.petCollarMesh.setMatrixAt(i, _mat4);
      _color.setHex(p.collarColor);
      this.petCollarMesh.setColorAt(i, _color);

      // Left & Right Ears
      const earSide = 0.088 * ps;
      const earY = pHeadY + 0.12 * ps;
      _color.setHex(p.earColor);

      _euler.set(0, p.heading, 0.28, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(pHeadX - rightX * earSide, earY, pHeadZ - rightZ * earSide);
      _mat4.compose(_vec3, _quat, _scale);
      this.petEarLMesh.setMatrixAt(i, _mat4);
      this.petEarLMesh.setColorAt(i, _color);

      _euler.set(0, p.heading, -0.28, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(pHeadX + rightX * earSide, earY, pHeadZ + rightZ * earSide);
      _mat4.compose(_vec3, _quat, _scale);
      this.petEarRMesh.setMatrixAt(i, _mat4);
      this.petEarRMesh.setColorAt(i, _color);

      // 4 Trotting Legs
      const legY = 0.20 * ps;
      const legSide = 0.082 * ps;
      const legFB = 0.155 * ps;
      _color.setHex(p.coatColor);

      _euler.set(trot, p.heading, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(p.x - rightX * legSide + fwdX * legFB, legY, p.z - rightZ * legSide + fwdZ * legFB);
      _mat4.compose(_vec3, _quat, _scale);
      this.petLegFLMesh.setMatrixAt(i, _mat4);
      this.petLegFLMesh.setColorAt(i, _color);

      _vec3.set(p.x + rightX * legSide - fwdX * legFB, legY, p.z + rightZ * legSide - fwdZ * legFB);
      _mat4.compose(_vec3, _quat, _scale);
      this.petLegBRMesh.setMatrixAt(i, _mat4);
      this.petLegBRMesh.setColorAt(i, _color);

      _euler.set(-trot, p.heading, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(p.x + rightX * legSide + fwdX * legFB, legY, p.z + rightZ * legSide + fwdZ * legFB);
      _mat4.compose(_vec3, _quat, _scale);
      this.petLegFRMesh.setMatrixAt(i, _mat4);
      this.petLegFRMesh.setColorAt(i, _color);

      _vec3.set(p.x - rightX * legSide - fwdX * legFB, legY, p.z - rightZ * legSide - fwdZ * legFB);
      _mat4.compose(_vec3, _quat, _scale);
      this.petLegBLMesh.setMatrixAt(i, _mat4);
      this.petLegBLMesh.setColorAt(i, _color);

      // Wagging Tail
      _euler.set(-0.62, p.heading, Math.sin(p.tailPhase) * 0.5, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(p.x - fwdX * 0.24 * ps, 0.32 * ps + petBob, p.z - fwdZ * 0.24 * ps);
      _mat4.compose(_vec3, _quat, _scale);
      this.petTailMesh.setMatrixAt(i, _mat4);
      this.petTailMesh.setColorAt(i, _color);
    }

    // Flag all human & pet instance buffers dirty
    [
      this.npcBodyMesh,
      this.npcHipsMesh,
      this.npcHeadMesh,
      this.npcNoseMesh,
      this.npcHairMesh,
      this.npcHatMesh,
      this.npcArmLMesh,
      this.npcArmRMesh,
      this.npcHandLMesh,
      this.npcHandRMesh,
      this.npcLegLMesh,
      this.npcLegRMesh,
      this.npcShoeLMesh,
      this.npcShoeRMesh,
      this.npcBalloonMesh,
      this.npcUmbrellaMesh,
      this.npcShadowMesh,
      this.petBodyMesh,
      this.petHeadMesh,
      this.petSnoutMesh,
      this.petEarLMesh,
      this.petEarRMesh,
      this.petCollarMesh,
      this.petLegFLMesh,
      this.petLegFRMesh,
      this.petLegBLMesh,
      this.petLegBRMesh,
      this.petTailMesh,
      this.petShadowMesh,
    ].forEach((im) => {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
  }

  private disposeObject3D(obj: THREE.Object3D) {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose();
        }
      }
    });
  }

  private createUnicycleBalloonGear(): { group: THREE.Group; wheel: THREE.Group; balloons: THREE.Group } {
    const group = new THREE.Group();

    // Unicycle wheel assembly (hub centered at y = 0.28 -> rubber outer radius 0.28 touches y = 0)
    const wheel = new THREE.Group();
    wheel.position.set(0, 0.28, 0);

    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85, metalness: 0.08 });
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.05, 10, 22), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = !this.isSoftwareGl;
    wheel.add(tire);

    const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.82 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.018, 8, 18), rimMat);
    rim.rotation.y = Math.PI / 2;
    wheel.add(rim);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.14, 10), rimMat);
    hub.rotation.z = Math.PI / 2;
    wheel.add(hub);

    // Spokes
    const spokeGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.37, 6);
    for (let s = 0; s < 4; s++) {
      const sp = new THREE.Mesh(spokeGeo, rimMat);
      sp.rotation.x = (s * Math.PI) / 4;
      wheel.add(sp);
    }

    // Cranks & bright yellow pedals
    const pedalMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.2 });
    [-1, 1].forEach((side) => {
      const crank = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 0.025), rimMat);
      crank.position.set(side * 0.085, side * 0.05, 0);
      wheel.add(crank);
      const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.025, 0.055), pedalMat);
      pedal.position.set(side * 0.125, side * 0.1, 0);
      wheel.add(pedal);
    });
    group.add(wheel);

    // Fork frame + seat post + red saddle
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35, metalness: 0.35 });
    [-1, 1].forEach((side) => {
      const forkLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.36, 8), frameMat);
      forkLeg.position.set(side * 0.07, 0.44, 0);
      forkLeg.rotation.z = side * 0.12;
      group.add(forkLeg);
    });
    const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.22, 8), rimMat);
    seatPost.position.set(0, 0.67, 0);
    group.add(seatPost);

    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.27), frameMat);
    saddle.position.set(0, 0.78, -0.02);
    group.add(saddle);

    // Balloon Cluster held in left hand (local x = -0.26, y = 1.25..2.35)
    const balloons = new THREE.Group();
    balloons.position.set(-0.26, 1.24, 0.18);
    const stringMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const palette = [0xef4444, 0xfacc15, 0x3b82f6, 0x10b981, 0xec4899];
    const offsets: [number, number, number][] = [
      [0, 0.76, 0],
      [-0.18, 0.66, 0.11],
      [0.18, 0.68, 0.08],
      [-0.1, 0.56, -0.13],
      [0.14, 0.58, -0.11],
    ];
    offsets.forEach(([bx, by, bz], idx) => {
      const len = Math.hypot(bx, by, bz);
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 4), stringMat);
      str.position.set(bx * 0.5, by * 0.5, bz * 0.5);
      str.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bx, by, bz).normalize());
      balloons.add(str);

      const bMat = new THREE.MeshStandardMaterial({
        color: palette[idx % palette.length],
        roughness: 0.18,
        metalness: 0.08,
      });
      const balloon = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), bMat);
      balloon.scale.set(1, 1.18, 1);
      balloon.position.set(bx, by, bz);
      balloon.castShadow = !this.isSoftwareGl;
      balloons.add(balloon);
    });
    group.add(balloons);

    return { group, wheel, balloons };
  }

  private createPoliceHandgunMesh(): THREE.Group {
    const gun = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.28, metalness: 0.82 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.78, metalness: 0.1 });

    // Slide & barrel pointing forward along +Z
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.052, 0.24), steelMat);
    slide.position.set(0, 0.04, 0.09);
    gun.add(slide);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.06, 8), steelMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.04, 0.22);
    gun.add(barrel);

    // Angled pistol grip
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.11, 0.052), gripMat);
    grip.position.set(0, -0.025, 0.005);
    grip.rotation.x = -0.22;
    gun.add(grip);

    // Trigger guard
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.035, 0.055), steelMat);
    guard.position.set(0, 0.002, 0.065);
    gun.add(guard);

    return gun;
  }

  private createPickpocketGroup() {
    const group = new THREE.Group();
    const hoodieMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, metalness: 0.05 });
    const maskMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.85, metalness: 0.05 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe5b887, roughness: 0.68, metalness: 0.0 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.82, metalness: 0.04 });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.48, 10), hoodieMat);
    torso.position.y = 0.86;
    torso.castShadow = !this.isSoftwareGl;
    group.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), skinMat);
    head.position.y = 1.24;
    head.castShadow = !this.isSoftwareGl;
    group.add(head);

    // Dark robber beanie & face mask
    const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), maskMat);
    beanie.position.y = 1.25;
    group.add(beanie);
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.065, 0.12), maskMat);
    mask.position.set(0, 1.25, 0.09);
    group.add(mask);

    const armGeo = new THREE.CylinderGeometry(0.045, 0.038, 0.42, 8);
    armGeo.translate(0, -0.21, 0);
    const armL = new THREE.Mesh(armGeo, hoodieMat);
    armL.position.set(-0.21, 1.06, 0);
    const armR = new THREE.Mesh(armGeo, hoodieMat);
    armR.position.set(0.21, 1.06, 0);
    group.add(armL, armR);

    const legGeo = new THREE.CylinderGeometry(0.06, 0.048, 0.56, 8);
    legGeo.translate(0, -0.28, 0);
    const legL = new THREE.Mesh(legGeo, pantsMat);
    legL.position.set(-0.085, 0.6, 0);
    const legR = new THREE.Mesh(legGeo, pantsMat);
    legR.position.set(0.085, 0.6, 0);
    group.add(legL, legR);

    // Floating red alert marker above thief head
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), markerMat);
    marker.position.set(0, 1.68, 0);
    group.add(marker);

    return { group, legL, legR, armL, armR, marker };
  }

  private createFireIncidentGroup() {
    const group = new THREE.Group();
    const flames: THREE.Mesh[] = [];
    const smokes: THREE.Mesh[] = [];

    const flameColors = [0xff4500, 0xff7b00, 0xfacc15, 0xf97316, 0xef4444];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: flameColors[i % flameColors.length],
        transparent: true,
        opacity: 0.9,
      });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.62 - (i % 3) * 0.12, 1.9 + (i % 2) * 0.6, 7), mat);
      const ang = (i / 6) * Math.PI * 2;
      const rad = i === 0 ? 0 : 0.72;
      cone.position.set(Math.cos(ang) * rad, 0.95, Math.sin(ang) * rad);
      flames.push(cone);
      group.add(cone);
    }

    for (let i = 0; i < 6; i++) {
      const smokeMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.95,
        transparent: true,
        opacity: 0.58,
      });
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55 + (i % 2) * 0.2, 1), smokeMat);
      puff.position.set(((i % 3) - 1) * 0.55, 1.8 + i * 0.7, ((i % 2) - 0.5) * 0.5);
      smokes.push(puff);
      group.add(puff);
    }

    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const shockwave = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.35, 24), shockMat);
    shockwave.rotation.x = -Math.PI / 2;
    shockwave.position.y = 0.18;
    group.add(shockwave);

    const light = new THREE.PointLight(0xff6b1a, 8, 18, 1.6);
    light.position.set(0, 2.2, 0);
    group.add(light);

    return { group, flames, smokes, shockwave, light };
  }

  private createFireTruckGroup() {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const waterStream: THREE.Mesh[] = [];

    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28, metalness: 0.35 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.32, metalness: 0.15 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.88 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.12, metalness: 0.6 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.88, metalness: 0.08 });

    // Chassis base
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.34, 5.4), tireMat);
    chassis.position.set(0, 0.55, 0);
    group.add(chassis);

    // Front Cab (+Z)
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.55, 1.75), redMat);
    cab.position.set(0, 1.48, 1.68);
    cab.castShadow = !this.isSoftwareGl;
    group.add(cab);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.62, 0.08), glassMat);
    windshield.position.set(0, 1.74, 2.55);
    group.add(windshield);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.52, 0.12), chromeMat);
    grille.position.set(0, 1.05, 2.56);
    group.add(grille);

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.24, 0.24), chromeMat);
    bumper.position.set(0, 0.62, 2.68);
    group.add(bumper);

    // Headlights
    const headLightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    [-0.78, 0.78].forEach((hx) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), headLightMat);
      hl.position.set(hx, 0.98, 2.57);
      group.add(hl);
    });

    // Rear Pump & Water Tank Body
    const tankBody = new THREE.Mesh(new THREE.BoxGeometry(2.12, 1.5, 3.35), redMat);
    tankBody.position.set(0, 1.45, -0.95);
    tankBody.castShadow = !this.isSoftwareGl;
    group.add(tankBody);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.22, 5.18), whiteMat);
    stripe.position.set(0, 1.15, 0);
    group.add(stripe);

    // Roof Extension Ladder
    [-0.32, 0.32].forEach((lx) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 3.2), chromeMat);
      rail.position.set(lx, 2.28, -0.95);
      group.add(rail);
    });
    for (let r = 0; r < 7; r++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.05, 0.06), chromeMat);
      rung.position.set(0, 2.28, -2.3 + r * 0.44);
      group.add(rung);
    }

    // Emergency Red & Blue Lightbar
    const beaconRedMat = new THREE.MeshBasicMaterial({ color: 0xff1e42 });
    const beaconBlueMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const beaconRed = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.26), beaconRedMat);
    beaconRed.position.set(-0.46, 2.34, 1.85);
    const beaconBlue = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.26), beaconBlueMat);
    beaconBlue.position.set(0.46, 2.34, 1.85);
    group.add(beaconRed, beaconBlue);

    const pointLight = new THREE.PointLight(0xff2244, 4, 14);
    pointLight.position.set(0, 2.75, 1.85);
    group.add(pointLight);

    // 6 Heavy Fire Engine Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.34, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.37, 10);
    hubGeo.rotateZ(Math.PI / 2);
    const wheelZ = [1.65, -0.55, -1.85];
    wheelZ.forEach((wz) => {
      [-1.08, 1.08].forEach((wx) => {
        const w = new THREE.Mesh(wheelGeo, tireMat);
        w.position.set(wx, 0.45, wz);
        w.castShadow = !this.isSoftwareGl;
        const h = new THREE.Mesh(hubGeo, chromeMat);
        w.add(h);
        wheels.push(w);
        group.add(w);
      });
    });

    // Swiveling Roof Water Cannon Turret
    const turret = new THREE.Group();
    turret.position.set(0, 2.34, 0.65);
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.26, 12), chromeMat);
    turret.add(turretBase);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, 0.85, 10), chromeMat);
    barrel.rotation.x = Math.PI / 2 - 0.18;
    barrel.position.set(0, 0.26, 0.36);
    turret.add(barrel);
    group.add(turret);

    // Pressurized Water Jet Droplets (rendered in world space inside turret/group)
    const waterMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.82 });
    const waterGeo = new THREE.SphereGeometry(0.22, 8, 6);
    for (let i = 0; i < 12; i++) {
      const drop = new THREE.Mesh(waterGeo, waterMat);
      drop.visible = false;
      waterStream.push(drop);
      group.add(drop);
    }

    return { group, wheels, beaconRed, beaconBlue, turret, waterStream, pointLight };
  }

  private createFirefighterGroup() {
    const group = new THREE.Group();
    const waterStream: THREE.Mesh[] = [];

    const coatMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.72, metalness: 0.06 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45, metalness: 0.25 });
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.28, metalness: 0.35 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.68, metalness: 0.0 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.78, metalness: 0.05 });
    const gearMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.65 });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.52, 10), coatMat);
    torso.position.y = 0.88;
    torso.castShadow = !this.isSoftwareGl;
    group.add(torso);

    const hiVis = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.185, 0.11, 10), stripeMat);
    hiVis.position.y = 0.82;
    group.add(hiVis);

    // Oxygen air tank pack on back
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.38, 8), stripeMat);
    tank.position.set(0, 0.92, -0.2);
    group.add(tank);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), skinMat);
    head.position.y = 1.28;
    group.add(head);

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      helmetMat,
    );
    helmet.position.y = 1.31;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.04, 12), helmetMat);
    brim.position.set(0, 1.30, -0.02);
    group.add(helmet, brim);

    const armGeo = new THREE.CylinderGeometry(0.048, 0.04, 0.44, 8);
    armGeo.translate(0, -0.22, 0);
    const armL = new THREE.Mesh(armGeo, coatMat);
    armL.position.set(-0.22, 1.08, 0);
    const armR = new THREE.Mesh(armGeo, coatMat);
    armR.position.set(0.22, 1.08, 0);
    group.add(armL, armR);

    // Hose nozzle carried in right hand
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.048, 0.34, 8), gearMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, -0.36, 0.16);
    armR.add(nozzle);

    const legGeo = new THREE.CylinderGeometry(0.062, 0.05, 0.56, 8);
    legGeo.translate(0, -0.28, 0);
    const legL = new THREE.Mesh(legGeo, pantsMat);
    legL.position.set(-0.09, 0.6, 0);
    const legR = new THREE.Mesh(legGeo, pantsMat);
    legR.position.set(0.09, 0.6, 0);
    group.add(legL, legR);

    // Pressurized handheld water stream droplets (local +Z space)
    const dropMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.85 });
    const dropGeo = new THREE.SphereGeometry(0.14, 7, 6);
    for (let i = 0; i < 8; i++) {
      const drop = new THREE.Mesh(dropGeo, dropMat);
      drop.visible = false;
      waterStream.push(drop);
      group.add(drop);
    }

    return { group, legL, legR, armL, armR, waterStream };
  }

  private createDamageSmokeGroup() {
    const group = new THREE.Group();
    const puffs: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.96,
        transparent: true,
        opacity: 0.45,
      });
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46 + (i % 2) * 0.16, 1), mat);
      puff.position.set(((i % 2) - 0.5) * 0.5, 1.5 + i * 0.6, ((i % 3) - 1) * 0.4);
      puffs.push(puff);
      group.add(puff);
    }
    return { group, puffs };
  }

  private updateStaffAndLitterInstances(elapsed: number, animDt: number) {
    const storeState = useParkStore.getState();
    const staffList = storeState.staff;
    const litterList = storeState.litterSpots;
    const staffCount = Math.min(staffList.length, MAX_STAFF);
    const litterCount = Math.min(litterList.length, MAX_LITTER);
    const activePickpocketExists = storeState.pickpockets.some((t) => t.status !== 'arrested');

    // Closest staff within 38m upgrade to full SkinnedMesh + AnimationMixer LOD0
    const heroStaffIds = new Set<string>();
    const staffBudget = Math.min(8, Math.ceil(this.heroBudget / 3));
    if (staffBudget > 0 && !this.isSoftwareGl) {
      const cands: { idx: number; d2: number }[] = [];
      const cx = this.camera.position.x;
      const cz = this.camera.position.z;
      for (let i = 0; i < staffCount; i++) {
        const m = staffList[i];
        const dx = (m.x ?? 0) - cx;
        const dz = (m.z ?? 30) - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 <= 1444) cands.push({ idx: i, d2 });
      }
      cands.sort((a, b) => a.d2 - b.d2);
      for (let k = 0; k < Math.min(staffBudget, cands.length); k++) {
        heroStaffIds.add(staffList[cands[k].idx].id);
      }
    }

    for (const [id, handle] of this.heroStaffPool.entries()) {
      if (!heroStaffIds.has(id)) {
        this.scene.remove(handle.group);
        handle.dispose();
        this.heroStaffPool.delete(id);
      }
    }

    const activeClownIds = new Set<string>();
    const activePoliceIds = new Set<string>();
    for (let i = 0; i < staffCount; i++) {
      if (staffList[i].role === 'clown') activeClownIds.add(staffList[i].id);
      else if (staffList[i].role === 'police') activePoliceIds.add(staffList[i].id);
    }
    for (const [id, gear] of this.clownGearPool.entries()) {
      if (!activeClownIds.has(id)) {
        this.scene.remove(gear.group);
        this.disposeObject3D(gear.group);
        this.clownGearPool.delete(id);
      }
    }
    for (const [id, gun] of this.policeGunPool.entries()) {
      if (!activePoliceIds.has(id)) {
        this.scene.remove(gun);
        this.disposeObject3D(gun);
        this.policeGunPool.delete(id);
      }
    }

    this.staffBodyMesh.count = staffCount;
    this.staffHipsMesh.count = staffCount;
    this.staffHeadMesh.count = staffCount;
    this.staffNoseMesh.count = staffCount;
    this.staffHairMesh.count = staffCount;
    this.staffHatMesh.count = staffCount;
    this.staffArmLMesh.count = staffCount;
    this.staffArmRMesh.count = staffCount;
    this.staffHandLMesh.count = staffCount;
    this.staffHandRMesh.count = staffCount;
    this.staffLegLMesh.count = staffCount;
    this.staffLegRMesh.count = staffCount;
    this.staffShoeLMesh.count = staffCount;
    this.staffShoeRMesh.count = staffCount;
    this.staffToolMesh.count = staffCount;
    this.staffShadowMesh.count = staffCount;

    const pantsPalette: Record<string, string> = {
      lifeguard: '#dc2626',
      manager: '#312e81',
      security: '#0f172a',
      police: '#0f172a',
      clown: '#facc15',
      restaurant_staff: '#334155',
      technician: '#1e293b',
      janitor: '#1e3a5f',
      ticket_seller: '#1e293b',
    };

    for (let i = 0; i < staffCount; i++) {
      const m = staffList[i];
      const info = STAFF_ROLE_INFO[m.role];
      const sx = m.x ?? 0;
      const sz = m.z ?? 30;
      const heading = m.heading ?? 0;
      const walkPhase = m.walkPhase ?? 0;
      const isWorking = m.taskState === 'working';
      const isMoving = m.taskState === 'moving' || m.taskState === 'patrolling';
      const skinHex = m.skinColor ?? 0xf1c27d;
      const hairHex = m.hairColor ?? 0x1c1917;

      const isClown = m.role === 'clown';
      const isPolice = m.role === 'police';
      const isPoliceChasing = isPolice && activePickpocketExists;
      const riderLiftY = isClown ? 0.24 : 0;

      const s = 1.04;
      const bob = isClown
        ? 0.02 * Math.sin(walkPhase)
        : isMoving
          ? Math.abs(Math.sin(walkPhase)) * 0.065
          : isWorking
            ? Math.sin(elapsed * 4.5 + i) * 0.025
            : 0;
      const swing = isMoving ? Math.sin(walkPhase) * (isClown ? 0.65 : 0.5) : 0;
      const armSwing = isMoving ? Math.sin(walkPhase) * 0.42 : 0;

      const cosH = Math.cos(heading);
      const sinH = Math.sin(heading);
      const rightX = cosH;
      const rightZ = -sinH;
      const fwdX = sinH;
      const fwdZ = cosH;

      // Update live tracking ring if this staff member is selected
      if (!storeState.selectedBuildingUid && storeState.selectedStaffId === m.id && !storeState.rideCameraUid) {
        this.selectionRing.position.set(sx, 0.06, sz);
        this.selectionRing.scale.setScalar(0.75);
        this.selectionRing.visible = true;
      }

      // Dedicated 3D Unicycle + Balloon Cluster for Clown
      if (isClown) {
        let gear = this.clownGearPool.get(m.id);
        if (!gear) {
          gear = this.createUnicycleBalloonGear();
          this.scene.add(gear.group);
          this.clownGearPool.set(m.id, gear);
        }
        gear.group.position.set(sx, 0, sz);
        gear.group.rotation.y = heading;
        gear.wheel.rotation.x = walkPhase * 1.15;
        gear.balloons.rotation.z = Math.sin(elapsed * 2.4 + i) * 0.09;
        gear.balloons.rotation.x = Math.cos(elapsed * 1.9 + i) * 0.07;
      }

      // Dedicated 3D Tactical Handgun for Police Officer
      if (isPolice) {
        let gun = this.policeGunPool.get(m.id);
        if (!gun) {
          gun = this.createPoliceHandgunMesh();
          this.scene.add(gun);
          this.policeGunPool.set(m.id, gun);
        }
        const handFwd = isPoliceChasing || isWorking ? 0.34 : 0.22;
        const handUp = isPoliceChasing || isWorking ? 1.03 : 0.90;
        const handRight = 0.22;
        gun.position.set(sx + rightX * handRight + fwdX * handFwd, handUp, sz + rightZ * handRight + fwdZ * handFwd);
        gun.rotation.set(isPoliceChasing || isWorking ? 0.04 : 0.42, heading, 0, 'YXZ');
      }

      const workMotion = isWorking ? Math.sin(elapsed * 6.5 + i) : 0;
      const shoulderY = 1.05 * s + bob + riderLiftY;
      const shoulderOffset = 0.21 * s;
      const isHeroStaff = heroStaffIds.has(m.id);

      if (isHeroStaff) {
        let hero = this.heroStaffPool.get(m.id);
        if (!hero) {
          hero = createSkinnedCharacter(
            7 + (i % 6),
            {
              shirt: new THREE.Color(info.color).getHex(),
              pants: new THREE.Color(pantsPalette[m.role] ?? '#1e293b').getHex(),
              hair: hairHex,
              skin: skinHex,
            },
            !this.isSoftwareGl,
            m.role,
          );
          this.scene.add(hero.group);
          this.heroStaffPool.set(m.id, hero);
        }
        const staffAction: CharacterAnimAction = isPoliceChasing
          ? 'run'
          : isClown
            ? isMoving
              ? 'walk'
              : 'laugh'
            : isMoving
              ? 'walk'
              : isWorking
                ? 'talk'
                : 'idle';
        hero.setAction(staffAction, isClown ? 1.15 : isPoliceChasing ? 1.1 : 1.0);
        hero.update(animDt);
        hero.group.position.set(sx, riderLiftY, sz);
        hero.group.rotation.y = heading;

        // Hide LOD1 instanced body parts while keeping tool prop visible
        _euler.set(0, 0, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(0, -30, 0);
        _scale.set(0.0001, 0.0001, 0.0001);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffShadowMesh.setMatrixAt(i, _mat4);
        this.staffHipsMesh.setMatrixAt(i, _mat4);
        this.staffBodyMesh.setMatrixAt(i, _mat4);
        this.staffHeadMesh.setMatrixAt(i, _mat4);
        this.staffNoseMesh.setMatrixAt(i, _mat4);
        this.staffHairMesh.setMatrixAt(i, _mat4);
        this.staffHatMesh.setMatrixAt(i, _mat4);
        this.staffArmLMesh.setMatrixAt(i, _mat4);
        this.staffHandLMesh.setMatrixAt(i, _mat4);
        this.staffArmRMesh.setMatrixAt(i, _mat4);
        this.staffHandRMesh.setMatrixAt(i, _mat4);
        this.staffLegLMesh.setMatrixAt(i, _mat4);
        this.staffShoeLMesh.setMatrixAt(i, _mat4);
        this.staffLegRMesh.setMatrixAt(i, _mat4);
        this.staffShoeRMesh.setMatrixAt(i, _mat4);
      } else {
        // Ground contact shadow
        _euler.set(0, 0, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx, 0.02, sz);
        _scale.set(0.9, 1, 0.9);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffShadowMesh.setMatrixAt(i, _mat4);

        _euler.set(0, heading, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.set(s, s, s);

        // Hips / Pants
        _vec3.set(sx, 0.53 * s + bob * 0.5 + riderLiftY, sz);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffHipsMesh.setMatrixAt(i, _mat4);
        _color.set(pantsPalette[m.role] ?? '#1e293b');
        this.staffHipsMesh.setColorAt(i, _color);

        // Uniform Torso
        _vec3.set(sx, 0.84 * s + bob + riderLiftY, sz);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffBodyMesh.setMatrixAt(i, _mat4);
        _color.set(info.color);
        this.staffBodyMesh.setColorAt(i, _color);

        // Head & Nose & Hair
        const headY = 1.13 * s + 0.16 + bob + riderLiftY;
        _vec3.set(sx, headY, sz);
        _scale.set(1, 1, 1);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffHeadMesh.setMatrixAt(i, _mat4);
        _color.setHex(skinHex);
        this.staffHeadMesh.setColorAt(i, _color);

        _vec3.set(sx + fwdX * 0.16, headY - 0.012, sz + fwdZ * 0.16);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffNoseMesh.setMatrixAt(i, _mat4);
        if (isClown) _color.set('#ef4444');
        else _color.setHex(skinHex).multiplyScalar(0.92);
        this.staffNoseMesh.setColorAt(i, _color);

        _vec3.set(sx, headY + 0.015, sz);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffHairMesh.setMatrixAt(i, _mat4);
        _color.setHex(isClown ? 0x06b6d4 : hairHex);
        this.staffHairMesh.setColorAt(i, _color);

        // Role-specific Uniform Headgear
        if (m.role === 'manager') {
          _vec3.set(0, -30, 0);
          _scale.set(0.0001, 0.0001, 0.0001);
          _mat4.compose(_vec3, _quat, _scale);
          this.staffHatMesh.setMatrixAt(i, _mat4);
        } else {
          if (m.role === 'restaurant_staff') {
            _scale.set(1.05, 2.15, 0.95);
            _color.set('#ffffff');
          } else if (m.role === 'lifeguard') {
            _scale.set(1.38, 0.72, 1.38);
            _color.set('#fef08a');
          } else if (m.role === 'technician') {
            _scale.set(1.12, 1.32, 1.06);
            _color.set('#facc15');
          } else if (m.role === 'security' || m.role === 'police') {
            _scale.set(1.12, 1.24, 1.08);
            _color.set('#1e3a8a');
          } else if (m.role === 'clown') {
            _scale.set(0.85, 1.85, 0.85);
            _color.set('#3b82f6');
          } else {
            _scale.set(1.02, 1.05, 1.02);
            _color.set(info.color);
          }
          _vec3.set(sx, headY + 0.11, sz);
          _mat4.compose(_vec3, _quat, _scale);
          this.staffHatMesh.setMatrixAt(i, _mat4);
          this.staffHatMesh.setColorAt(i, _color);
        }

        // Arms & Hands
        _scale.set(s, s, s);
        _euler.set(isClown ? -0.62 : -armSwing, heading, -0.06, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx - rightX * shoulderOffset, shoulderY, sz - rightZ * shoulderOffset);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffArmLMesh.setMatrixAt(i, _mat4);
        this.staffHandLMesh.setMatrixAt(i, _mat4);
        _color.set(info.color);
        this.staffArmLMesh.setColorAt(i, _color);
        _color.setHex(skinHex);
        this.staffHandLMesh.setColorAt(i, _color);

        // Right arm holds role tool & animates work action
        const rArmPitch =
          isPoliceChasing || (isPolice && isWorking)
            ? -1.25
            : isPolice
              ? -0.65
              : m.role === 'janitor' && isWorking
                ? -0.75 + workMotion * 0.35
                : m.role === 'technician' && isWorking
                  ? -1.05 + workMotion * 0.45
                  : m.role === 'restaurant_staff'
                    ? -0.82
                    : m.role === 'manager' || m.role === 'ticket_seller'
                      ? -0.68
                      : isWorking
                        ? -0.58 + workMotion * 0.2
                        : -0.35 + armSwing * 0.35;

        _euler.set(rArmPitch, heading, 0.06, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx + rightX * shoulderOffset, shoulderY, sz + rightZ * shoulderOffset);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffArmRMesh.setMatrixAt(i, _mat4);
        this.staffHandRMesh.setMatrixAt(i, _mat4);
        _color.set(info.color);
        this.staffArmRMesh.setColorAt(i, _color);
        _color.setHex(skinHex);
        this.staffHandRMesh.setColorAt(i, _color);

        // Legs & Shoes
        const hipY = 0.50 * s + bob * 0.3 + riderLiftY;
        const hipOffset = 0.085 * s;
        _scale.set(s, s, s);
        _color.set(pantsPalette[m.role] ?? '#1e293b');

        _euler.set(swing, heading, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx - rightX * hipOffset, hipY, sz - rightZ * hipOffset);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffLegLMesh.setMatrixAt(i, _mat4);
        this.staffShoeLMesh.setMatrixAt(i, _mat4);
        this.staffLegLMesh.setColorAt(i, _color);

        _euler.set(-swing, heading, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx + rightX * hipOffset, hipY, sz + rightZ * hipOffset);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffLegRMesh.setMatrixAt(i, _mat4);
        this.staffShoeRMesh.setMatrixAt(i, _mat4);
        this.staffLegRMesh.setColorAt(i, _color);
      }

      // Role Tool Prop positioned in front of right hand (clown & police use dedicated 3D groups)
      if (isClown || isPolice) {
        _euler.set(0, 0, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(0, -30, 0);
        _scale.set(0.0001, 0.0001, 0.0001);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffToolMesh.setMatrixAt(i, _mat4);
      } else {
        const toolFwd = m.role === 'restaurant_staff' ? 0.36 : 0.32;
        const toolUp = (isHeroStaff ? 0.14 : 0) + (m.role === 'janitor' ? -0.16 : -0.18);
        if (m.role === 'janitor') {
          _scale.set(0.07, 0.95, 0.16);
          _euler.set(-0.32 + (isWorking ? workMotion * 0.35 : 0), heading, isWorking ? workMotion * 0.25 : 0.1, 'YXZ');
          _color.set('#f59e0b');
        } else if (m.role === 'technician') {
          _scale.set(0.06, 0.42, 0.09);
          _euler.set(0.55 + (isWorking ? workMotion * 0.5 : 0), heading, 0.2, 'YXZ');
          _color.set('#cbd5e1');
        } else if (m.role === 'restaurant_staff') {
          _scale.set(0.36, 0.04, 0.36);
          _euler.set(0, heading, 0, 'YXZ');
          _color.set('#f8fafc');
        } else if (m.role === 'lifeguard') {
          _scale.set(0.11, 0.46, 0.12);
          _euler.set(0.4, heading, 0.35, 'YXZ');
          _color.set('#ef4444');
        } else if (m.role === 'security') {
          _scale.set(0.06, 0.28, 0.06);
          _euler.set(0.35, heading, 0, 'YXZ');
          _color.set('#facc15');
        } else if (m.role === 'ticket_seller') {
          _scale.set(0.16, 0.22, 0.04);
          _euler.set(-0.45, heading, 0, 'YXZ');
          _color.set('#fef08a');
        } else {
          // Manager tablet
          _scale.set(0.24, 0.03, 0.30);
          _euler.set(0.42, heading, 0, 'YXZ');
          _color.set('#38bdf8');
        }
        _quat.setFromEuler(_euler);
        _vec3.set(sx + rightX * (shoulderOffset + 0.04) + fwdX * toolFwd, shoulderY + toolUp, sz + rightZ * (shoulderOffset + 0.04) + fwdZ * toolFwd);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffToolMesh.setMatrixAt(i, _mat4);
        this.staffToolMesh.setColorAt(i, _color);
      }
    }

    // --- 3D LITTER SPOTS ---
    this.litterMesh.count = litterCount;
    const litterColors = [0xf43f5e, 0x38bdf8, 0xfacc15, 0xe2e8f0];
    for (let i = 0; i < litterCount; i++) {
      const spot = litterList[i];
      _euler.set(1.38, spot.variant * 1.9, 0.35, 'YXZ');
      _quat.setFromEuler(_euler);
      _vec3.set(spot.x, 0.21, spot.z);
      _scale.set(1, 1, 1);
      _mat4.compose(_vec3, _quat, _scale);
      this.litterMesh.setMatrixAt(i, _mat4);
      _color.setHex(litterColors[spot.variant % litterColors.length]);
      this.litterMesh.setColorAt(i, _color);
    }

    [
      this.staffBodyMesh,
      this.staffHipsMesh,
      this.staffHeadMesh,
      this.staffNoseMesh,
      this.staffHairMesh,
      this.staffHatMesh,
      this.staffArmLMesh,
      this.staffArmRMesh,
      this.staffHandLMesh,
      this.staffHandRMesh,
      this.staffLegLMesh,
      this.staffLegRMesh,
      this.staffShoeLMesh,
      this.staffShoeRMesh,
      this.staffToolMesh,
      this.staffShadowMesh,
      this.litterMesh,
    ].forEach((im) => {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
  }

  private updateEvents3D(elapsed: number) {
    const state = useParkStore.getState();

    // 1. Pickpocket Thieves 3D Sync
    const activeThiefIds = new Set<string>();
    for (const thief of state.pickpockets) {
      activeThiefIds.add(thief.id);
      let entry = this.pickpocketPool.get(thief.id);
      if (!entry) {
        entry = this.createPickpocketGroup();
        this.scene.add(entry.group);
        this.pickpocketPool.set(thief.id, entry);
      }
      entry.group.position.set(thief.x, 0, thief.z);
      entry.group.rotation.y = thief.heading;
      if (thief.status === 'arrested') {
        entry.armL.rotation.x = 0.5;
        entry.armR.rotation.x = 0.5;
        entry.legL.rotation.x = 0;
        entry.legR.rotation.x = 0;
        entry.marker.visible = false;
      } else {
        const swing = Math.sin(thief.walkPhase) * 0.65;
        entry.legL.rotation.x = swing;
        entry.legR.rotation.x = -swing;
        entry.armL.rotation.x = -swing * 0.75;
        entry.armR.rotation.x = swing * 0.75;
        entry.marker.visible = true;
        entry.marker.rotation.y = elapsed * 3.2;
        entry.marker.position.y = 1.68 + Math.sin(elapsed * 5.0) * 0.08;
      }
    }
    for (const [id, entry] of this.pickpocketPool.entries()) {
      if (!activeThiefIds.has(id)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.pickpocketPool.delete(id);
      }
    }

    // 2. Fire & Explosion Shockwave 3D Sync
    const activeFireIds = new Set<string>();
    for (const fire of state.fires) {
      activeFireIds.add(fire.id);
      let entry = this.firePool.get(fire.id);
      if (!entry) {
        entry = this.createFireIncidentGroup();
        this.scene.add(entry.group);
        this.firePool.set(fire.id, entry);
      }
      entry.group.position.set(fire.x, 0, fire.z);
      const inten = Math.max(0.08, fire.intensity);
      entry.flames.forEach((cone, idx) => {
        const flicker = 0.8 + 0.38 * Math.sin(elapsed * 14 + idx * 1.9);
        cone.scale.set(inten, inten * flicker, inten);
        cone.rotation.y = elapsed * 2.5 + idx;
      });
      entry.smokes.forEach((puff, idx) => {
        const cycle = (elapsed * 0.65 + idx * 0.18) % 1;
        puff.position.y = 1.4 + cycle * 4.2;
        const s = (0.65 + cycle * 1.1) * Math.max(0.35, inten);
        puff.scale.setScalar(s);
        (puff.material as THREE.MeshStandardMaterial).opacity = (1 - cycle) * 0.55;
      });
      if (fire.age < 1.2) {
        entry.shockwave.visible = true;
        const t = fire.age / 1.2;
        entry.shockwave.scale.setScalar(1 + t * 5.5);
        (entry.shockwave.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
      } else {
        entry.shockwave.visible = false;
      }
      entry.light.intensity = inten * (7 + Math.sin(elapsed * 18) * 2.2);
    }
    for (const [id, entry] of this.firePool.entries()) {
      if (!activeFireIds.has(id)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.firePool.delete(id);
      }
    }

    // 3. Fire Truck & Pressurized Water Stream 3D Sync
    const activeTruckIds = new Set<string>();
    for (const truck of state.fireTrucks) {
      activeTruckIds.add(truck.id);
      let entry = this.fireTruckPool.get(truck.id);
      if (!entry) {
        entry = this.createFireTruckGroup();
        this.scene.add(entry.group);
        this.fireTruckPool.set(truck.id, entry);
      }
      entry.group.position.set(truck.x, 0, truck.z);
      entry.group.rotation.y = truck.heading;
      for (const w of entry.wheels) {
        w.rotation.x = truck.wheelSpin;
      }

      // Alternating red/blue emergency beacons
      const flashRed = Math.sin(elapsed * 16) > 0;
      (entry.beaconRed.material as THREE.MeshBasicMaterial).color.setHex(flashRed ? 0xff1e42 : 0x550914);
      (entry.beaconBlue.material as THREE.MeshBasicMaterial).color.setHex(!flashRed ? 0x38bdf8 : 0x0c3452);
      entry.pointLight.color.setHex(flashRed ? 0xff2244 : 0x38bdf8);

      // Swivel water turret toward target fire
      entry.turret.rotation.y = truck.turretYaw;

      if (truck.state === 'spraying') {
        const dx = truck.firePosX - truck.x;
        const dz = truck.firePosZ - truck.z;
        const distToFire = Math.max(2.5, Math.hypot(dx, dz));
        const sinT = Math.sin(truck.turretYaw);
        const cosT = Math.cos(truck.turretYaw);
        entry.waterStream.forEach((drop, idx) => {
          drop.visible = true;
          const t = ((elapsed * 1.9 + idx / entry!.waterStream.length) % 1);
          const horiz = 0.7 + t * distToFire;
          const arcY = 2.6 + Math.sin(t * Math.PI) * 1.45 - t * 1.5;
          drop.position.set(sinT * horiz, arcY, 0.65 + cosT * horiz);
          drop.scale.setScalar(0.65 + t * 0.9);
        });
      } else {
        for (const drop of entry.waterStream) drop.visible = false;
      }
    }
    for (const [id, entry] of this.fireTruckPool.entries()) {
      if (!activeTruckIds.has(id)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.fireTruckPool.delete(id);
      }
    }

    // 4. Disembarked Firefighters 3D Sync + Handheld Hose Spray
    const activeFfIds = new Set<string>();
    for (const ff of state.firefighters) {
      activeFfIds.add(ff.id);
      let entry = this.firefighterPool.get(ff.id);
      if (!entry) {
        entry = this.createFirefighterGroup();
        this.scene.add(entry.group);
        this.firefighterPool.set(ff.id, entry);
      }
      entry.group.position.set(ff.x, 0, ff.z);
      entry.group.rotation.y = ff.heading;

      if (ff.state === 'spraying') {
        entry.legL.rotation.x = 0.16;
        entry.legR.rotation.x = -0.16;
        entry.armL.rotation.x = -1.1;
        entry.armR.rotation.x = -1.15;
        const distFire = Math.max(1.8, Math.hypot(ff.firePosX - ff.x, ff.firePosZ - ff.z));
        entry.waterStream.forEach((drop, idx) => {
          drop.visible = true;
          const t = (elapsed * 2.1 + idx / entry!.waterStream.length) % 1;
          drop.position.set(0.18 * (1 - t), 1.05 + Math.sin(t * Math.PI) * 0.65, 0.38 + t * distFire);
          drop.scale.setScalar(0.55 + t * 0.75);
        });
      } else {
        const swing = Math.sin(ff.walkPhase) * 0.65;
        entry.legL.rotation.x = swing;
        entry.legR.rotation.x = -swing;
        entry.armL.rotation.x = -swing * 0.65;
        entry.armR.rotation.x = -0.75 + swing * 0.25;
        for (const drop of entry.waterStream) drop.visible = false;
      }
    }
    for (const [id, entry] of this.firefighterPool.entries()) {
      if (!activeFfIds.has(id)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.firefighterPool.delete(id);
      }
    }

    // 5. Light Warning Smoke Above Severely Worn Buildings (condition <= 32, before/during fire)
    const activeSmokeUids = new Set<string>();
    const activeFireBuildingUids = new Set(state.fires.map((f) => f.buildingUid));
    for (const b of state.buildings) {
      if (b.condition > 32 || activeFireBuildingUids.has(b.uid)) continue;
      const def = BUILDING_MAP.get(b.defId);
      if (!def || def.category === 'decor' || def.isPath || def.id === 'parking_lot') continue;
      activeSmokeUids.add(b.uid);
      let entry = this.damageSmokePool.get(b.uid);
      if (!entry) {
        entry = this.createDamageSmokeGroup();
        this.scene.add(entry.group);
        this.damageSmokePool.set(b.uid, entry);
      }
      const topY = Math.min(def.height * b.scale * 0.75, 9);
      entry.group.position.set(b.x, topY, b.z);
      entry.puffs.forEach((puff, idx) => {
        const cycle = (elapsed * 0.55 + idx * 0.25) % 1;
        puff.position.y = cycle * 3.2;
        puff.scale.setScalar(0.55 + cycle * 0.95);
        (puff.material as THREE.MeshStandardMaterial).opacity = (1 - cycle) * 0.45;
      });
    }
    for (const [bUid, entry] of this.damageSmokePool.entries()) {
      if (!activeSmokeUids.has(bUid)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.damageSmokePool.delete(bUid);
      }
    }
  }

  private isPointBlockedByBuilding(px: number, pz: number, buildings: PlacedBuilding[]): boolean {
    for (const b of buildings) {
      const def = BUILDING_MAP.get(b.defId);
      if (!def || b.defId === 'main_gate' || b.defId === 'parking_lot') continue;
      const dx = px - b.x;
      const dz = pz - b.z;
      const cosR = Math.cos(-b.rotation);
      const sinR = Math.sin(-b.rotation);
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      const hw = (def.size[0] * b.scale) * 0.5 + 0.65;
      const hd = (def.size[1] * b.scale) * 0.5 + 0.65;
      if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
        return true;
      }
    }
    return false;
  }

  private updateCamera(dt: number) {
    const state = useParkStore.getState();

    // On-Ride POV Camera Mode ("Ngồi trên trò chơi")
    if (state.rideCameraUid) {
      const handle = this.buildingHandles.get(state.rideCameraUid);
      if (handle?.getRideCameraTransform) {
        if (handle.getRideCameraTransform(this.rideCamPos, this.rideCamLook)) {
          this.controls.enabled = false;
          this.camera.position.lerp(this.rideCamPos, Math.min(1, dt * 18));
          this.camera.lookAt(this.rideCamLook);
          return;
        }
      }
    } else if (
      state.cameraMode !== 'firstperson' &&
      state.cameraMode !== 'cinematic' &&
      !this.gizmoDragAxis &&
      !this.isPaintingPath &&
      !this.touchDraggingGhost
    ) {
      this.controls.enabled = true;
    }

    if (state.cameraMode === 'cinematic' && this.cinematicSpline) {
      this.controls.enabled = false;
      this.cinematicProgress = (this.cinematicProgress + dt * 0.028) % 1;
      const nextT = (this.cinematicProgress + 0.06) % 1;
      const splinePos = this.cinematicSpline.getPointAt(this.cinematicProgress);
      const splineLook = this.cinematicSpline.getPointAt(nextT);
      splineLook.y = 3.2;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, splinePos.x, 3.2, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, splinePos.y, 3.2, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, splinePos.z, 3.2, dt);
      this.controls.target.lerp(splineLook, Math.min(1, dt * 3.0));
      this.camera.lookAt(this.controls.target);
      return;
    }

    const joyX = inputBridge.joystickMove.x;
    const joyY = inputBridge.joystickMove.y;

    if (state.cameraMode === 'firstperson') {
      const moveSpeed = (this.keys['ShiftLeft'] ? 16 : 9) * dt;
      const forwardX = -Math.sin(this.fpYaw);
      const forwardZ = -Math.cos(this.fpYaw);
      const rightX = Math.cos(this.fpYaw);
      const rightZ = -Math.sin(this.fpYaw);

      const keyFwd =
        (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
        (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0) +
        joyY;
      const keyStrafe =
        (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
        (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0) +
        joyX;

      const moveX = (forwardX * keyFwd + rightX * keyStrafe) * moveSpeed;
      const moveZ = (forwardZ * keyFwd + rightZ * keyStrafe) * moveSpeed;

      const candX = THREE.MathUtils.clamp(this.camera.position.x + moveX, -78, 78);
      if (!this.isPointBlockedByBuilding(candX, this.camera.position.z, state.buildings)) {
        this.camera.position.x = candX;
      }
      const candZ = THREE.MathUtils.clamp(this.camera.position.z + moveZ, -78, 65);
      if (!this.isPointBlockedByBuilding(this.camera.position.x, candZ, state.buildings)) {
        this.camera.position.z = candZ;
      }
      this.camera.position.y = 1.78;

      _euler.set(this.fpPitch, this.fpYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);
      return;
    }

    // WASD / Arrow keyboard + Virtual Joystick ground panning & Q / E yaw rotation
    const keyPanW =
      (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
      (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0) +
      joyY;
    const keyPanS =
      (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
      (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0) +
      joyX;
    if (Math.abs(keyPanW) > 0.01 || Math.abs(keyPanS) > 0.01) {
      this.cameraTransitionActive = false;
      this.camera.getWorldDirection(_vec3);
      _vec3.y = 0;
      if (_vec3.lengthSq() > 0.0001) _vec3.normalize();
      else _vec3.set(0, 0, -1);
      const rightX = -_vec3.z;
      const rightZ = _vec3.x;
      const spd = (this.keys['ShiftLeft'] ? 48 : 28) * dt;
      const dx = (_vec3.x * keyPanW + rightX * keyPanS) * spd;
      const dz = (_vec3.z * keyPanW + rightZ * keyPanS) * spd;
      this.controls.target.x += dx;
      this.controls.target.z += dz;
      this.camera.position.x += dx;
      this.camera.position.z += dz;
    }

    const yawSpin = (this.keys['KeyE'] ? 1 : 0) - (this.keys['KeyQ'] ? 1 : 0);
    if (yawSpin !== 0) {
      this.cameraTransitionActive = false;
      const offset = _vec3.copy(this.camera.position).sub(this.controls.target);
      offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, yawSpin * 1.45 * dt);
      this.camera.position.copy(this.controls.target).add(offset);
    }

    if (this.cameraTransitionActive) {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.targetCamPos.x, 5, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.targetCamPos.y, 5, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.targetCamPos.z, 5, dt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.targetCamLook.x, 5, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.targetCamLook.y, 5, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.targetCamLook.z, 5, dt);

      if (this.camera.position.distanceTo(this.targetCamPos) < 0.25) {
        this.cameraTransitionActive = false;
      }
    }

    // Clamp target within park bounds & keep camera above sculpted perimeter terrain
    this.controls.target.x = THREE.MathUtils.clamp(this.controls.target.x, -92, 92);
    this.controls.target.z = THREE.MathUtils.clamp(this.controls.target.z, -92, 92);
    this.controls.update();
    const minTerrainY = this.groundHeightAt(this.camera.position.x, this.camera.position.z) + 1.4;
    if (this.camera.position.y < minTerrainY) {
      this.camera.position.y = minTerrainY;
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop() {
    const tex = getProceduralTextures();
    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(this.clock.getDelta(), 0.1);
      const elapsed = this.clock.elapsedTime;
      sharedShaderUniforms.uTime.value = elapsed;

      const store = useParkStore.getState();
      store.tickSimulation(dt);

      const updated = useParkStore.getState();
      const liveHour = getLiveTimeOfDay();
      const isNight = liveHour >= 19.2 || liveHour < 5.5;
      this.updateAtmosphere(liveHour, updated.weather, dt);

      // Update shared water normal ripple once per frame instead of per building
      tex.waterNormalMap.offset.x = (elapsed * 0.03) % 1;
      tex.waterNormalMap.offset.y = (elapsed * 0.022) % 1;

      // Animate rides & buildings with camera-distance LOD throttling
      this.frameCount++;
      const animDt = dt * updated.gameSpeed;
      const camX = this.camera.position.x;
      const camZ = this.camera.position.z;
      const animCullDistSq = this.isMobileDevice ? 7225 : 10816; // 85m mobile / 104m PC
      for (const b of updated.buildings) {
        const handle = this.buildingHandles.get(b.uid);
        if (!handle) continue;
        const dx = b.x - camX;
        const dz = b.z - camZ;
        if (dx * dx + dz * dz > animCullDistSq && b.uid !== updated.rideCameraUid && this.frameCount % 3 !== 0) {
          continue;
        }
        const bDef = BUILDING_MAP.get(b.defId);
        const afterHours = !isBuildingOperatingNow(b, liveHour, bDef);
        handle.animate(elapsed, animDt, isNight, !b.isOpen || b.condition <= 15, afterHours);
      }

      if (this.selectionRing.visible) {
        this.selectionRing.rotation.z = elapsed * 0.7;
      }

      this.updateNpcInstances(elapsed, animDt);
      this.updateStaffAndLitterInstances(elapsed, animDt);
      this.updateEvents3D(elapsed);
      this.updateCamera(dt);
      if (this.composer && !this.isSoftwareGl && (updated.graphicsQuality as string) !== 'medium') {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      // Auto-FPS adaptive quality monitor (checks every 2.0 seconds)
      this.fpsFrames++;
      const nowPerf = performance.now();
      const fpsSpan = (nowPerf - this.fpsWindowStart) / 1000;
      if (fpsSpan >= 2.0) {
        const fps = this.fpsFrames / fpsSpan;
        inputBridge.setLiveFps(fps);
        this.fpsFrames = 0;
        this.fpsWindowStart = nowPerf;
        if (updated.autoQuality && !this.isSoftwareGl) {
          const ladder: GraphicsQuality[] = ['medium', 'high', 'ultra', 'cinematic_ultra'];
          const curIdx = ladder.indexOf(updated.graphicsQuality);
          const ceilingIdx = ladder.indexOf(detectRecommendedQuality());
          if (fps < 24) {
            this.lowFpsStrikes++;
            this.highFpsStrikes = 0;
            if (this.lowFpsStrikes >= 2) {
              this.lowFpsStrikes = 0;
              if (curIdx > 0) {
                updated.setGraphicsQuality(ladder[curIdx - 1]);
              } else if (!this.dynamicShadowDisabled) {
                this.dynamicShadowDisabled = true;
                this.sunLight.castShadow = false;
                this.renderer.setPixelRatio(1);
              }
            }
          } else if (fps >= 54) {
            this.highFpsStrikes++;
            this.lowFpsStrikes = 0;
            if (this.highFpsStrikes >= 4) {
              this.highFpsStrikes = 0;
              if (this.dynamicShadowDisabled) {
                this.dynamicShadowDisabled = false;
                this.applyGraphicsQuality(updated.graphicsQuality);
              } else if (curIdx < ceilingIdx) {
                updated.setGraphicsQuality(ladder[curIdx + 1]);
              }
            }
          } else {
            this.lowFpsStrikes = 0;
            this.highFpsStrikes = 0;
          }
        }
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    inputBridge.confirmTouchPlacement = null;
    inputBridge.cancelTouchPlacement = null;
    inputBridge.recenterGhostToView = null;
    this.unsubscribeStore();
    this.cleanupEvents();
    for (const h of this.buildingHandles.values()) {
      h.dispose();
    }
    this.buildingHandles.clear();
    for (const hero of this.heroNpcPool.values()) {
      this.scene.remove(hero.group);
      hero.dispose();
    }
    this.heroNpcPool.clear();
    for (const hero of this.heroStaffPool.values()) {
      this.scene.remove(hero.group);
      hero.dispose();
    }
    this.heroStaffPool.clear();
    for (const gear of this.clownGearPool.values()) {
      this.scene.remove(gear.group);
      this.disposeObject3D(gear.group);
    }
    this.clownGearPool.clear();
    for (const gun of this.policeGunPool.values()) {
      this.scene.remove(gun);
      this.disposeObject3D(gun);
    }
    this.policeGunPool.clear();
    for (const thief of this.pickpocketPool.values()) {
      this.scene.remove(thief.group);
      this.disposeObject3D(thief.group);
    }
    this.pickpocketPool.clear();
    for (const fire of this.firePool.values()) {
      this.scene.remove(fire.group);
      this.disposeObject3D(fire.group);
    }
    this.firePool.clear();
    for (const truck of this.fireTruckPool.values()) {
      this.scene.remove(truck.group);
      this.disposeObject3D(truck.group);
    }
    this.fireTruckPool.clear();
    for (const ff of this.firefighterPool.values()) {
      this.scene.remove(ff.group);
      this.disposeObject3D(ff.group);
    }
    this.firefighterPool.clear();
    for (const sm of this.damageSmokePool.values()) {
      this.scene.remove(sm.group);
      this.disposeObject3D(sm.group);
    }
    this.damageSmokePool.clear();
    this.sharedCurbGeo.dispose();
    this.sharedSlabGeo.dispose();
    Object.values(this.sharedCurbMats).forEach((m) => m.dispose());
    Object.values(this.sharedPathMats).forEach((m) => m.dispose());
    this.selectionRing.geometry.dispose();
    (this.selectionRing.material as THREE.Material).dispose();
    this.selectionFootprint.geometry.dispose();
    (this.selectionFootprint.material as THREE.Material).dispose();
    this.gizmoHandles.forEach((h) => {
      h.geometry.dispose();
      (h.material as THREE.Material).dispose();
    });
    this.staffToolMesh.geometry.dispose();
    (this.staffToolMesh.material as THREE.Material).dispose();
    (this.staffHatMesh.material as THREE.Material).dispose();
    this.litterMesh.geometry.dispose();
    (this.litterMesh.material as THREE.Material).dispose();
    this.skylineWindowMats.forEach((m) => m.dispose());
    this.hdrEnvMap?.dispose();
    this.colorGradePass?.dispose();
    this.composer?.dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
