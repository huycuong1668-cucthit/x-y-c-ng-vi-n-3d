import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDING_MAP, GRID_SIZE, STAFF_ROLE_INFO } from '../data/catalog';
import { BODY_BUILD_PRESETS } from '../data/cosmetics';
import {
  CameraMode,
  CharacterAnimAction,
  GraphicsQuality,
  HeatmapMode,
  HeldItemType,
  ParadeMemberRole,
  ParadeTransportMode,
  PathNode,
  PlacedBuilding,
  WeatherType,
} from '../types/game';
import { AnimatedBuildingHandle, buildProceduralBuilding, getFinishProps } from './models';
import { applyWindSwayShader, createProceduralHdrEnv, ensureUv2, sharedShaderUniforms } from './assetPipeline';
import { applyHeldItemToCharacter, createHeldPropGroup, createSkinnedCharacter, FaceExpression, SkinnedCharacterHandle } from './characters';
import { createCustomGlbCharacterHandle } from './customGlbCharacter';
import { getProceduralTextures } from './textures';
import { detectRecommendedQuality, isMobileOrTabletDevice } from './deviceDetect';
import { inputBridge } from './inputBridge';
import { soundEngine, SpatialAudioParams } from './sound';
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
  'restroom',
  'medical_center',
  'first_aid',
  'park_hotel',
  'park_motel',
  'security_hq',
  'water_filter_plant',
]);

const PARKING_LOT_IDS = new Set([
  'parking_lot',
  'parking_honda',
  'parking_moto',
  'parking_bus',
  'parking_tour_bus',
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
const _fwdVec = new THREE.Vector3();
const _chaseOffset = new THREE.Vector3();
const _eyePos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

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

interface FireworkShell {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuse: number;
  age: number;
  trailAcc: number;
  primaryHue: number;
  secondaryHue: number;
  pattern: 'chrysanthemum' | 'willow' | 'saturn' | 'palm';
}

interface FireworkParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  color: THREE.Color;
  drag: number;
  gravity: number;
  twinkle: boolean;
  emitTrail: boolean;
  trailTimer: number;
  crackleSplit?: boolean;
}

function createFireworkGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,250,235,0.92)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.36)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
  private npcHeldItemPool = new Map<number, { group: THREE.Group; itemType: Exclude<HeldItemType, 'none'> }>();
  private liveNameplatePool = new Map<
    number,
    { sprite: THREE.Sprite; tex: THREE.CanvasTexture; mat: THREE.SpriteMaterial; sig: string; canvas: HTMLCanvasElement }
  >();
  private staffSpeechPool = new Map<
    string,
    { sprite: THREE.Sprite; tex: THREE.CanvasTexture; mat: THREE.SpriteMaterial; sig: string; canvas: HTMLCanvasElement }
  >();
  private heroStaffPool = new Map<string, SkinnedCharacterHandle>();
  private clownGearPool = new Map<string, { group: THREE.Group; wheel: THREE.Group; balloons: THREE.Group }>();
  private circusClownPool = new Map<
    string,
    { group: THREE.Group; balls: THREE.Mesh[]; balloons: THREE.Group; stand: THREE.Group }
  >();
  private promoterPool = new Map<
    string,
    { group: THREE.Group; megaphone: THREE.Mesh; flyers: THREE.Mesh[]; baton: THREE.Group; sign: THREE.Group }
  >();
  private tramPool = new Map<string, { group: THREE.Group; wheels: THREE.Mesh[] }>();
  private paradePool = new Map<
    string,
    {
      group: THREE.Group;
      role: ParadeMemberRole;
      transportMode: ParadeTransportMode;
      legL: THREE.Mesh;
      legR: THREE.Mesh;
      armL: THREE.Mesh;
      armR: THREE.Mesh;
      baton?: THREE.Group;
      flag?: THREE.Mesh;
      drum?: THREE.Mesh;
      trumpet?: THREE.Mesh;
      floatDrum?: THREE.Mesh;
      wheels?: THREE.Mesh[];
      horseLegs?: THREE.Mesh[];
      horseTail?: THREE.Mesh;
      strobeRed?: THREE.Mesh;
      strobeBlue?: THREE.Mesh;
    }
  >();
  private vendorCartPool = new Map<
    string,
    { group: THREE.Group; wheels: THREE.Mesh[]; balloons?: THREE.Group; variant: number }
  >();
  private vietnamFlagTexture: THREE.CanvasTexture | null = null;
  private policeGunPool = new Map<string, THREE.Group>();
  private pickpocketPool = new Map<
    string,
    { group: THREE.Group; legL: THREE.Mesh; legR: THREE.Mesh; armL: THREE.Mesh; armR: THREE.Mesh; marker: THREE.Mesh }
  >();
  private firePool = new Map<
    string,
    { group: THREE.Group; flames: THREE.Mesh[]; smokes: THREE.Mesh[]; shockwave: THREE.Mesh; light: THREE.PointLight }
  >();
  private fireCordonPool = new Map<
    string,
    { group: THREE.Group; beacons: THREE.Mesh[]; hw: number; hd: number }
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
  private heroBudget = 16;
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
  private lastBuildingGeoSig = '';
  private lastPathsRef: PathNode[] | null = null;
  private lastSelectedUid: string | null = null;
  private lastSelectedStaffId: string | null = null;
  private lastSelectedNpcId: number | null = null;
  private lastFollowTargetKey = '';
  private lastFollowNpcId: number | null = null;
  private wasPlayerMoving = false;
  private lastToolMode = '';
  private lastWeather: WeatherType = 'sunny';
  private lastGraphicsQuality: GraphicsQuality | null = null;
  private lastHeatmapMode: HeatmapMode = 'none';

  // Reusable scratch collections to prevent per-frame GC allocations
  private scratchEnclosedUids = new Set<string>();
  private scratchUpdatedRideGroups = new Set<string>();
  private scratchHeroIds = new Set<number>();
  private scratchActiveHeldIds = new Set<number>();
  private scratchActiveLiveIds = new Set<number>();
  private scratchActiveSpeechIds = new Set<string>();
  private scratchHeroCandidates: { idx: number; distSq: number }[] = [];
  private scratchPriorityHeroCandidates: { idx: number; distSq: number }[] = [];
  private scratchHeroStaffIds = new Set<string>();
  private scratchStaffCandidates: { idx: number; d2: number }[] = [];
  private scratchActiveIdsA = new Set<string>();
  private scratchActiveIdsB = new Set<string>();
  private scratchActiveIdsC = new Set<string>();
  private scratchActiveIdsD = new Set<string>();
  private scratchActiveIdsE = new Set<string>();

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
  private mouseDraggingMoveUid: string | null = null;
  private moveDragOffset = new THREE.Vector2();
  private moveHadSelectionBeforeDown = false;
  private moveDragMoved = false;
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
  private followYawOffset = 0;
  private followPitchOffset = -0.06;
  private spatialAudioTimer = 0;
  private spatialAudioParams: SpatialAudioParams = {
    listenerX: 0,
    listenerY: 20,
    listenerZ: 40,
    forwardX: 0,
    forwardZ: -1,
    paused: false,
    crowdIntensity: 0,
    crowdX: 0,
    crowdZ: 0,
    crowdDistSq: 99999,
    waterIntensity: 0,
    waterX: 0,
    waterZ: 0,
    waterDistSq: 99999,
    rideIntensity: 0,
    rideX: 0,
    rideZ: 0,
    rideDistSq: 99999,
    musicIntensity: 0,
    musicX: 0,
    musicZ: 0,
    musicDistSq: 99999,
    sirenIntensity: 0,
    sirenX: 0,
    sirenZ: 0,
    sirenDistSq: 99999,
    hoseIntensity: 0,
    hoseX: 0,
    hoseZ: 0,
    hoseDistSq: 99999,
  };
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
  private fireworkTexture: THREE.CanvasTexture;
  private fireworkShells: FireworkShell[] = [];
  private fireworkParticles: FireworkParticle[] = [];
  private fireworkCooldown = 0;
  private cloudsGroup = new THREE.Group();

  // Unsubscribe listener
  private unsubscribeStore: () => void;

  constructor(container: HTMLElement, onContextLost?: () => void, onContextRestored?: () => void) {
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
      useParkStore.getState().saveAutoBackup();
      onContextLost?.();
    });

    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.lastBuildingsRef = null;
      this.lastBuildingGeoSig = '';
      this.lastPathsRef = null;
      this.syncWorldFromStore();
      onContextRestored?.();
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

    // Realistic Event/Manual Fireworks System (soft incandescent glow sprites + rocket trails + multi-burst shells)
    const maxFw = 1800;
    this.fireworkTexture = createFireworkGlowTexture();
    this.fireworkGeo = new THREE.BufferGeometry();
    this.fireworkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxFw * 3), 3));
    this.fireworkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(maxFw * 3), 3));
    this.fireworkPoints = new THREE.Points(
      this.fireworkGeo,
      new THREE.PointsMaterial({
        size: 1.75,
        map: this.fireworkTexture,
        vertexColors: true,
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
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
      ? (q === 'cinematic_ultra' ? 10 : q === 'ultra' ? 8 : q === 'high' ? 4 : 0)
      : (q === 'cinematic_ultra' ? 16 : q === 'ultra' ? 12 : q === 'high' ? 8 : 0);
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

    // 0b. Sync Audio Mixer Settings & Mute
    soundEngine.setSettings(state.audioSettings);
    soundEngine.setMuted(state.soundMuted);

    const followKey = state.followTarget
      ? `${state.followTarget.kind}:${state.followTarget.id}:${state.followTarget.mode}`
      : '';
    const followChanged = followKey !== this.lastFollowTargetKey;
    if (followChanged) {
      const followNpcId = state.followTarget?.kind === 'npc' ? Number(state.followTarget.id) : null;
      const samePlayerViewSwitch =
        state.activePlayerNpcId !== null &&
        followNpcId === state.activePlayerNpcId &&
        this.lastFollowNpcId === state.activePlayerNpcId;
      if (!samePlayerViewSwitch) {
        this.followYawOffset =
          state.activePlayerNpcId !== null && followNpcId === state.activePlayerNpcId ? Math.PI : 0;
        this.followPitchOffset = state.followTarget?.mode === 'follow' ? -0.16 : -0.05;
      }
      if (state.followTarget) {
        this.rideCamLook.copy(this.controls.target);
      }
      this.lastFollowTargetKey = followKey;
      this.lastFollowNpcId = followNpcId;
    }

    // 1. Sync Buildings only when visual structure or selection/toolMode actually change
    const buildingsArrayChanged = state.buildings !== this.lastBuildingsRef;
    let buildingGeoSig = this.lastBuildingGeoSig;
    if (buildingsArrayChanged) {
      let sig = '';
      for (let i = 0; i < state.buildings.length; i++) {
        const b = state.buildings[i];
        sig += `${b.uid}:${b.x.toFixed(2)}:${b.z.toFixed(2)}:${b.rotation.toFixed(2)}:${b.scale.toFixed(2)}:${b.level}:${b.primaryColor}:${b.accentColor}:${b.materialFinish}|`;
      }
      buildingGeoSig = sig;
    }
    const buildingGeoChanged = buildingGeoSig !== this.lastBuildingGeoSig;
    const buildingsDirty =
      buildingGeoChanged ||
      state.selectedBuildingUid !== this.lastSelectedUid ||
      state.selectedStaffId !== this.lastSelectedStaffId ||
      state.selectedNpcId !== this.lastSelectedNpcId ||
      followChanged ||
      state.toolMode !== this.lastToolMode;

    if (buildingsDirty) {
      if (buildingGeoChanged) {
        const currentUids = this.scratchActiveIdsA;
        currentUids.clear();
        for (let i = 0; i < state.buildings.length; i++) currentUids.add(state.buildings[i].uid);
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
        this.rebuildCinematicSpline(state.buildings);
        this.lastBuildingGeoSig = buildingGeoSig;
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
      } else if (state.selectedStaffId && !state.rideCameraUid && state.followTarget?.mode !== 'pov') {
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
      } else if (state.selectedNpcId !== null && !state.rideCameraUid && state.followTarget?.mode !== 'pov') {
        const selNpc = state.npcs.find((n) => n.id === state.selectedNpcId);
        if (selNpc) {
          this.selectionRing.position.set(selNpc.x, 0.06, selNpc.z);
          this.selectionRing.scale.setScalar(0.62);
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

      this.lastSelectedUid = state.selectedBuildingUid;
      this.lastSelectedStaffId = state.selectedStaffId;
      this.lastSelectedNpcId = state.selectedNpcId;
    }
    this.lastBuildingsRef = state.buildings;

    // 1b. Sync Heatmaps 3D Overlay
    if (buildingGeoChanged || state.heatmapMode !== this.lastHeatmapMode) {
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
      (state.toolMode === 'move' && (this.isMobileDevice || !!this.mouseDraggingMoveUid) && !!state.selectedBuildingUid);
    const modeChanged =
      state.toolMode !== this.lastToolMode || state.selectedCatalogId !== this.lastCatalogId;

    if (ghostModeActive) {
      if (modeChanged && state.toolMode === 'move' && state.selectedBuildingUid) {
        const selB = state.buildings.find((b) => b.uid === state.selectedBuildingUid);
        if (selB) {
          this.ghostPos.set(selB.x, 0, selB.z);
          this.refreshGhostPreview();
        }
      } else if (modeChanged && (this.isMobileDevice || !this.ghostGroup?.visible)) {
        this.positionGhostAtCameraTarget();
      } else if (
        state.buildRotation !== this.lastBuildRotation ||
        state.buildScale !== this.lastBuildScale
      ) {
        this.refreshGhostPreview();
      }
    } else {
      if (this.ghostGroup && !this.mouseDraggingMoveUid) {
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
      if (!def || def.category === 'decor' || PARKING_LOT_IDS.has(def.id)) continue;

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
      soundEngine.unlock();
      this.activePointers.add(e.pointerId);
      const isTouch = e.pointerType === 'touch';

      // If user starts a 2-finger pinch/dolly gesture, release ghost/path drag so OrbitControls handles zoom cleanly
      if (isTouch && this.activePointers.size >= 2) {
        this.touchDraggingGhost = false;
        this.mouseDraggingMoveUid = null;
        this.moveDragMoved = false;
        this.isPaintingPath = false;
        this.isFpLooking = false;
        this.gizmoDragAxis = null;
        const st = useParkStore.getState();
        if (st.cameraMode !== 'firstperson' && !st.rideCameraUid && !st.followTarget) {
          this.controls.enabled = true;
        }
        return;
      }

      if (!isTouch && e.button !== 0) return;

      this.pointerDownPos.set(e.clientX, e.clientY);
      this.lastPointer.set(e.clientX, e.clientY);
      const state = useParkStore.getState();

      if (state.cameraMode === 'firstperson' || state.followTarget) {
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

      // Hold-left-click (or touch) drag-to-move in 'move' tool mode
      if (state.toolMode === 'move') {
        updateMouse(e);
        this.raycaster.setFromCamera(this.mouse, this.camera);
        const groundHitOk = this.raycaster.ray.intersectPlane(this.groundPlane, _vec3);

        // 1. Grab building by hitbox raycast OR OBB ground footprint fallback
        this.raycaster.layers.set(1);
        const hitBoxes = Array.from(this.buildingHandles.values()).map((h) => h.hitBox);
        const hits = this.raycaster.intersectObjects(hitBoxes, false);
        this.raycaster.layers.set(0);

        let hitB: PlacedBuilding | undefined;
        if (hits.length > 0) {
          const hitUid = hits[0].object.userData.buildingUid as string;
          hitB = state.buildings.find((b) => b.uid === hitUid);
        }
        if (!hitB && groundHitOk) {
          hitB = this.findBuildingAtGround(state.buildings, _vec3.x, _vec3.z) ?? undefined;
        }

        if (hitB && groundHitOk) {
          this.moveHadSelectionBeforeDown = state.selectedBuildingUid === hitB.uid;
          if (!this.moveHadSelectionBeforeDown) {
            state.selectPlacedBuilding(hitB.uid);
          }
          this.mouseDraggingMoveUid = hitB.uid;
          this.moveDragMoved = false;
          this.moveDragOffset.set(hitB.x - _vec3.x, hitB.z - _vec3.z);
          this.ghostPos.set(hitB.x, 0, hitB.z);
          this.controls.enabled = false;
          this.refreshGhostPreview();
          canvas.style.cursor = 'grabbing';
          return;
        }
      }

      // Touch drag-and-drop when touching on/near active ghost building footprint (build mode)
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

      if ((state.cameraMode === 'firstperson' || state.followTarget) && this.isFpLooking) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        this.lastPointer.set(e.clientX, e.clientY);
        const sens = isTouch ? 0.0055 : 0.0045;
        if (state.followTarget) {
          this.followYawOffset -= dx * sens;
          this.followPitchOffset = Math.max(-0.88, Math.min(0.68, this.followPitchOffset - dy * sens));
        } else {
          this.fpYaw -= dx * sens;
          this.fpPitch = Math.max(-1.1, Math.min(1.0, this.fpPitch - dy * sens));
        }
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

      if (this.mouseDraggingMoveUid) {
        updateMouse(e);
        this.raycaster.setFromCamera(this.mouse, this.camera);
        if (this.raycaster.ray.intersectPlane(this.groundPlane, _vec3)) {
          if (Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y) > 4) {
            this.moveDragMoved = true;
          }
          this.ghostPos.set(_vec3.x + this.moveDragOffset.x, 0, _vec3.z + this.moveDragOffset.y);
          this.refreshGhostPreview();
          const dragHandle = this.buildingHandles.get(this.mouseDraggingMoveUid);
          if (dragHandle) {
            dragHandle.group.position.set(this.ghostPos.x, 0, this.ghostPos.z);
            this.selectionRing.position.set(this.ghostPos.x, 0.06, this.ghostPos.z);
            this.selectionFootprint.position.set(this.ghostPos.x, 0.08, this.ghostPos.z);
            this.gizmoGroup.position.x = this.ghostPos.x;
            this.gizmoGroup.position.z = this.ghostPos.z;
          }
        }
        canvas.style.cursor = 'grabbing';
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

      // Mouse Ghost preview for build mode only (move mode uses direct hold-left-click dragging)
      const { previewDefId, mode: ghostMode } = this.getGhostPreviewContext();
      if (previewDefId && ghostMode === 'build') {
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
        canvas.style.cursor =
          state.toolMode === 'demolish' ? 'not-allowed' : state.toolMode === 'move' ? 'grab' : 'pointer';
      } else {
        canvas.style.cursor = state.toolMode === 'demolish' ? 'crosshair' : 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      const isTouch = e.pointerType === 'touch';
      this.isFpLooking = false;
      const state = useParkStore.getState();

      if (this.mouseDraggingMoveUid) {
        const uid = this.mouseDraggingMoveUid;
        const didDrag = this.moveDragMoved;
        const hadSel = this.moveHadSelectionBeforeDown;
        this.mouseDraggingMoveUid = null;
        this.moveDragMoved = false;
        canvas.style.cursor = 'grab';
        if (state.cameraMode !== 'firstperson' && !state.rideCameraUid && !state.followTarget) {
          this.controls.enabled = true;
        }
        if (this.ghostGroup && !this.isMobileDevice) {
          this.ghostGroup.visible = false;
        }
        if (didDrag) {
          this.refreshGhostPreview();
          if (this.ghostGroup && !this.isMobileDevice) {
            this.ghostGroup.visible = false;
          }
          const moving = state.buildings.find((b) => b.uid === uid);
          const dragHandle = this.buildingHandles.get(uid);
          if (moving && this.ghostValid) {
            state.moveBuilding(uid, this.ghostPos.x, this.ghostPos.z, moving.rotation);
            if (!hadSel) {
              state.selectPlacedBuilding(null);
            }
          } else if (moving) {
            if (dragHandle) {
              dragHandle.group.position.set(moving.x, 0, moving.z);
              this.selectionRing.position.set(moving.x, 0.06, moving.z);
              this.selectionFootprint.position.set(moving.x, 0.08, moving.z);
              this.gizmoGroup.position.x = moving.x;
              this.gizmoGroup.position.z = moving.z;
            }
            state.pushNotification(
              'Vị trí chưa hợp lệ',
              'Hãy kéo công trình đến vùng đất trống trong khu vực đã mở khóa.',
              'warning',
            );
            if (!hadSel) {
              state.selectPlacedBuilding(null);
            }
          }
          return;
        }
        if (!hadSel) {
          // Simple click on a building in move mode without dragging -> keep it selected
          return;
        }
      }

      if (this.touchDraggingGhost) {
        this.touchDraggingGhost = false;
        if (state.cameraMode !== 'firstperson' && !state.rideCameraUid && !state.followTarget) {
          this.controls.enabled = true;
        }
        return;
      }

      if (this.gizmoDragAxis) {
        const uid = state.selectedBuildingUid;
        this.gizmoDragAxis = null;
        if (state.cameraMode !== 'firstperson' && !state.rideCameraUid && !state.followTarget) {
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
        if (state.cameraMode !== 'firstperson' && !state.rideCameraUid && !state.followTarget) {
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
      if (state.cameraMode === 'firstperson' || state.rideCameraUid || state.followTarget || state.toolMode !== 'select') return;
      updateMouse(e);
      this.raycaster.setFromCamera(this.mouse, this.camera);

      // Double-click any character to enter 1st-person POV directly
      const charHit = this.findCharacterUnderRay(state);
      if (charHit) {
        if (charHit.kind === 'staff') {
          state.selectStaffMember(String(charHit.id));
        } else {
          state.selectNpcVisitor(Number(charHit.id));
        }
        state.setFollowTarget({ kind: charHit.kind, id: charHit.id, mode: 'pov' });
        return;
      }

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
      this.mouseDraggingMoveUid = null;
      this.moveDragMoved = false;
      this.isFpLooking = false;
      this.isPaintingPath = false;
      this.gizmoDragAxis = null;
      this.keys = {};
      const state = useParkStore.getState();
      if (state.cameraMode !== 'firstperson' && !state.rideCameraUid && !state.followTarget) {
        this.controls.enabled = true;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      soundEngine.unlock();
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys[e.code] = true;
      const state = useParkStore.getState();

      if (e.key === 'r' || e.key === 'R') {
        state.rotateGhost();
      } else if (e.key === 'Escape') {
        if (state.followTarget) {
          state.setFollowTarget(null);
        } else if (state.rideCameraUid) {
          state.setRideCameraUid(null);
        } else if (state.toolMode !== 'select') {
          state.setToolMode('select');
        } else {
          state.selectPlacedBuilding(null);
          state.selectStaffMember(null);
          state.selectNpcVisitor(null);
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

    canvas.addEventListener('pointerdown', onPointerDown, true);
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
      canvas.removeEventListener('pointerdown', onPointerDown, true);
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

  private findBuildingAtGround(
    buildings: PlacedBuilding[],
    wx: number,
    wz: number,
  ): PlacedBuilding | null {
    for (let i = buildings.length - 1; i >= 0; i--) {
      const b = buildings[i];
      const def = BUILDING_MAP.get(b.defId);
      if (!def || def.isPath) continue;
      const hw = (def.size[0] * b.scale) * 0.5 + 0.35;
      const hd = (def.size[1] * b.scale) * 0.5 + 0.35;
      const dx = wx - b.x;
      const dz = wz - b.z;
      const cosR = Math.cos(-b.rotation);
      const sinR = Math.sin(-b.rotation);
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) {
        return b;
      }
    }
    return null;
  }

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

    if (state.toolMode === 'move') {
      // In move mode on desktop, clicking selects a building; holding & dragging moves it
      this.raycaster.setFromCamera(this.mouse, this.camera);
      this.raycaster.layers.set(1);
      const hitBoxes = Array.from(this.buildingHandles.values()).map((h) => h.hitBox);
      const intersects = this.raycaster.intersectObjects(hitBoxes, false);
      this.raycaster.layers.set(0);
      if (intersects.length > 0) {
        const bUid = intersects[0].object.userData.buildingUid as string;
        state.selectPlacedBuilding(bUid);
      } else if (this.raycaster.ray.intersectPlane(this.groundPlane, _vec3)) {
        const hitB = this.findBuildingAtGround(state.buildings, _vec3.x, _vec3.z);
        state.selectPlacedBuilding(hitB ? hitB.uid : null);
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
      const charHit = this.findCharacterUnderRay(state);
      if (charHit) {
        if (charHit.kind === 'staff') {
          state.selectStaffMember(String(charHit.id));
        } else {
          state.selectNpcVisitor(Number(charHit.id));
        }
        return;
      }
      state.selectPlacedBuilding(null);
      state.selectStaffMember(null);
      state.selectNpcVisitor(null);
    }
  }

  private getTramSeatWorldTransform(
    trams: ReturnType<typeof useParkStore.getState>['trams'],
    tramId: string,
    seatIndex: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
  ): boolean {
    let tram: (typeof trams)[number] | undefined;
    for (let i = 0; i < trams.length; i++) {
      if (trams[i].id === tramId) {
        tram = trams[i];
        break;
      }
    }
    if (!tram) return false;
    const clamped = Math.max(0, Math.min(5, seatIndex));
    const row = Math.floor(clamped / 2);
    const lx = clamped % 2 === 0 ? -0.44 : 0.44;
    const lz = 0.48 - row * 0.96;
    const cosH = Math.cos(tram.heading);
    const sinH = Math.sin(tram.heading);
    outPos.set(
      tram.x + cosH * lx + sinH * lz,
      0.56,
      tram.z - sinH * lx + cosH * lz,
    );
    outQuat.setFromEuler(_euler.set(0, tram.heading, 0, 'YXZ'));
    return true;
  }

  private findCharacterUnderRay(
    state: ReturnType<typeof useParkStore.getState>,
  ): { kind: 'staff' | 'npc'; id: string | number } | null {
    let bestHit: { kind: 'staff' | 'npc'; id: string | number } | null = null;
    let bestCamDist = Infinity;

    for (const m of state.staff) {
      const sx = m.x ?? 0;
      const sz = m.z ?? 30;
      const sy = m.role === 'clown' ? 1.08 : 0.88;
      _vec3.set(sx, sy, sz);
      const rayDist = this.raycaster.ray.distanceToPoint(_vec3);
      if (rayDist < 0.95) {
        const camDist = this.camera.position.distanceToSquared(_vec3);
        if (camDist < bestCamDist) {
          bestCamDist = camDist;
          bestHit = { kind: 'staff', id: m.id };
        }
      }
    }

    const enclosedUids = this.scratchEnclosedUids;
    enclosedUids.clear();
    for (const b of state.buildings) {
      if (ENCLOSED_BUILDING_IDS.has(b.defId)) {
        enclosedUids.add(b.uid);
      }
    }

    for (const n of state.npcs) {
      const inside =
        (n.state === 'riding' ||
          n.state === 'eating' ||
          n.state === 'shopping' ||
          n.state === 'resting' ||
          n.state === 'photo') &&
        !!n.targetBuildingUid &&
        enclosedUids.has(n.targetBuildingUid);
      if (inside) continue;

      let px = n.x;
      let py = n.ageGroup === 'child' ? 0.62 : 0.85;
      let pz = n.z;
      if (n.ridingTramId && n.tramSeatIndex !== undefined) {
        if (this.getTramSeatWorldTransform(state.trams, n.ridingTramId, n.tramSeatIndex, _seatPos, _seatQuat)) {
          px = _seatPos.x;
          py = _seatPos.y + 0.55;
          pz = _seatPos.z;
        }
      } else if (
        (n.state === 'riding' ||
          ((n.state === 'eating' || n.state === 'shopping' || n.state === 'resting' || n.state === 'photo') &&
            n.seatIndex !== undefined)) &&
        n.targetBuildingUid
      ) {
        const h = this.buildingHandles.get(n.targetBuildingUid);
        if (h?.getRideSeatWorldTransform?.(n.seatIndex ?? n.id, _seatPos, _seatQuat)) {
          px = _seatPos.x;
          py = _seatPos.y + 0.55;
          pz = _seatPos.z;
        }
      }

      _vec3.set(px, py, pz);
      const rayDist = this.raycaster.ray.distanceToPoint(_vec3);
      if (rayDist < 0.92) {
        const camDist = this.camera.position.distanceToSquared(_vec3);
        if (camDist < bestCamDist) {
          bestCamDist = camDist;
          bestHit = { kind: 'npc', id: n.id };
        }
      }
    }

    return bestHit;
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

    // Fireworks launch ONLY during a scheduled festival event or when user toggles Fireworks Show
    const storeState = useParkStore.getState();
    this.updateFireworks(storeState.fireworksActive, storeState.buildings, dt);
  }

  private detonateFireworkShell(shell: FireworkShell) {
    const cx = shell.pos.x;
    const cy = shell.pos.y;
    const cz = shell.pos.z;
    const c1 = new THREE.Color().setHSL(shell.primaryHue, 0.96, 0.62);
    const c2 = new THREE.Color().setHSL(shell.secondaryHue, 0.96, 0.66);
    const coreWhite = new THREE.Color(0xfffbeb);

    soundEngine.playFireworkBurst(shell.pattern === 'chrysanthemum' || shell.pattern === 'palm');

    // Bright incandescent flash core
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * Math.PI * 2;
      const p = Math.acos(2 * Math.random() - 1);
      const spd = 1.5 + Math.random() * 3.0;
      this.fireworkParticles.push({
        pos: new THREE.Vector3(cx, cy, cz),
        vel: new THREE.Vector3(Math.sin(p) * Math.cos(a) * spd, Math.cos(p) * spd, Math.sin(p) * Math.sin(a) * spd),
        life: 0,
        maxLife: 0.35 + Math.random() * 0.2,
        color: coreWhite.clone(),
        drag: 2.8,
        gravity: 2.2,
        twinkle: true,
        emitTrail: false,
        trailTimer: 0,
      });
    }

    if (shell.pattern === 'chrysanthemum') {
      // Spherical double-layer chrysanthemum with glowing comet trails
      for (let i = 0; i < 96; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const isInner = i < 32;
        const spd = (isInner ? 7.5 : 14.5) + Math.random() * 4.2;
        this.fireworkParticles.push({
          pos: new THREE.Vector3(cx, cy, cz),
          vel: new THREE.Vector3(
            Math.sin(phi) * Math.cos(theta) * spd,
            Math.cos(phi) * spd,
            Math.sin(phi) * Math.sin(theta) * spd,
          ),
          life: 0,
          maxLife: isInner ? 1.35 + Math.random() * 0.3 : 1.85 + Math.random() * 0.55,
          color: (isInner ? c2 : c1).clone(),
          drag: 1.55,
          gravity: 4.8,
          twinkle: !isInner && i % 3 === 0,
          emitTrail: !isInner && i % 2 === 0,
          trailTimer: Math.random() * 0.04,
        });
      }
    } else if (shell.pattern === 'willow') {
      // Shimmering gold/champagne weeping willow arcs
      const goldMain = new THREE.Color(0xfde68a);
      const goldTail = new THREE.Color(0xf59e0b);
      for (let i = 0; i < 88; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const spd = 8.5 + Math.random() * 5.2;
        this.fireworkParticles.push({
          pos: new THREE.Vector3(cx, cy, cz),
          vel: new THREE.Vector3(
            Math.sin(phi) * Math.cos(theta) * spd,
            Math.cos(phi) * spd + 1.5,
            Math.sin(phi) * Math.sin(theta) * spd,
          ),
          life: 0,
          maxLife: 2.35 + Math.random() * 0.75,
          color: (i % 3 === 0 ? goldMain : goldTail).clone(),
          drag: 1.95,
          gravity: 5.8,
          twinkle: true,
          emitTrail: i % 2 === 0,
          trailTimer: Math.random() * 0.03,
        });
      }
    } else if (shell.pattern === 'saturn') {
      // Core sphere + tilted luminous Saturn ring
      for (let i = 0; i < 40; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const spd = 6.2 + Math.random() * 2.5;
        this.fireworkParticles.push({
          pos: new THREE.Vector3(cx, cy, cz),
          vel: new THREE.Vector3(
            Math.sin(phi) * Math.cos(theta) * spd,
            Math.cos(phi) * spd,
            Math.sin(phi) * Math.sin(theta) * spd,
          ),
          life: 0,
          maxLife: 1.45 + Math.random() * 0.35,
          color: c2.clone(),
          drag: 1.6,
          gravity: 4.4,
          twinkle: false,
          emitTrail: i % 2 === 0,
          trailTimer: 0.02,
        });
      }
      const tiltX = (Math.random() - 0.5) * 0.9;
      const tiltZ = (Math.random() - 0.5) * 0.9;
      const ringQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, 0, tiltZ));
      for (let i = 0; i < 56; i++) {
        const ang = (i / 56) * Math.PI * 2;
        const spd = 15.2 + (Math.random() - 0.5) * 1.1;
        const v = new THREE.Vector3(Math.cos(ang) * spd, 0, Math.sin(ang) * spd).applyQuaternion(ringQuat);
        this.fireworkParticles.push({
          pos: new THREE.Vector3(cx, cy, cz),
          vel: v,
          life: 0,
          maxLife: 1.85 + Math.random() * 0.3,
          color: c1.clone(),
          drag: 1.48,
          gravity: 4.5,
          twinkle: i % 2 === 0,
          emitTrail: i % 2 === 0,
          trailTimer: 0.02,
        });
      }
    } else {
      // Palm tree thick bright streamers that crackle into glittering sub-stars
      for (let i = 0; i < 12; i++) {
        const theta = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
        const elev = 0.25 + Math.random() * 0.95;
        const spd = 14.5 + Math.random() * 3.5;
        const vx = Math.cos(theta) * Math.cos(elev) * spd;
        const vy = Math.sin(elev) * spd + 2.5;
        const vz = Math.sin(theta) * Math.cos(elev) * spd;
        this.fireworkParticles.push({
          pos: new THREE.Vector3(cx, cy, cz),
          vel: new THREE.Vector3(vx, vy, vz),
          life: 0,
          maxLife: 1.45 + Math.random() * 0.25,
          color: c1.clone(),
          drag: 1.35,
          gravity: 5.2,
          twinkle: false,
          emitTrail: true,
          trailTimer: 0,
          crackleSplit: true,
        });
      }
    }
  }

  private updateFireworks(active: boolean, buildings: PlacedBuilding[], dt: number) {
    if (active) {
      this.fireworkCooldown -= dt;
      if (this.fireworkCooldown <= 0 && this.fireworkShells.length < 7 && this.fireworkParticles.length < 1350) {
        this.fireworkCooldown = 0.55 + Math.random() * 0.85;
        const plazas = buildings.filter((b) => b.defId === 'firework_plaza' && b.isOpen);
        let lx = (Math.random() - 0.5) * 52;
        let lz = -24 - Math.random() * 14;
        let ly = 1.5;
        if (plazas.length > 0 && Math.random() < 0.72) {
          const pl = plazas[Math.floor(Math.random() * plazas.length)];
          lx = pl.x + (Math.random() - 0.5) * 1.4;
          lz = pl.z + (Math.random() - 0.5) * 1.4;
          ly = 7.6;
        }
        const patterns: FireworkShell['pattern'][] = ['chrysanthemum', 'willow', 'saturn', 'palm'];
        const pattern = patterns[Math.floor(Math.random() * patterns.length)];
        const primaryHue = Math.random();
        const secondaryHue = (primaryHue + 0.36 + Math.random() * 0.22) % 1;
        this.fireworkShells.push({
          pos: new THREE.Vector3(lx, ly, lz),
          vel: new THREE.Vector3((Math.random() - 0.5) * 6.5, 24 + Math.random() * 9.5, (Math.random() - 0.5) * 6.5),
          fuse: 1.05 + Math.random() * 0.42,
          age: 0,
          trailAcc: 0,
          primaryHue,
          secondaryHue,
          pattern,
        });
        soundEngine.playFireworkLaunch();
      }
    }

    // Advance ascending firework mortar shells with golden exhaust spark trail
    const nextShells: FireworkShell[] = [];
    for (const sh of this.fireworkShells) {
      sh.age += dt;
      sh.vel.y -= dt * 7.2;
      sh.pos.addScaledVector(sh.vel, dt);
      sh.trailAcc += dt;
      while (sh.trailAcc >= 0.022 && this.fireworkParticles.length < 1680) {
        sh.trailAcc -= 0.022;
        this.fireworkParticles.push({
          pos: sh.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.28, -0.2, (Math.random() - 0.5) * 0.28)),
          vel: new THREE.Vector3((Math.random() - 0.5) * 1.6, -2.5 - Math.random() * 2.0, (Math.random() - 0.5) * 1.6),
          life: 0,
          maxLife: 0.42 + Math.random() * 0.24,
          color: new THREE.Color(0xfde68a),
          drag: 2.2,
          gravity: 2.5,
          twinkle: true,
          emitTrail: false,
          trailTimer: 0,
        });
      }
      if (sh.age >= sh.fuse || sh.vel.y <= 1.2) {
        this.detonateFireworkShell(sh);
      } else {
        nextShells.push(sh);
      }
    }
    this.fireworkShells = nextShells;

    // Advance burst stars, trailing sparks, and secondary palm crackle bursts
    const posAttr = this.fireworkGeo.attributes.position as THREE.BufferAttribute;
    const colAttr = this.fireworkGeo.attributes.color as THREE.BufferAttribute;
    const alive: FireworkParticle[] = [];

    for (let i = 0; i < this.fireworkParticles.length; i++) {
      const p = this.fireworkParticles[i];
      p.life += dt;
      if (p.life < p.maxLife) {
        const dragMul = Math.exp(-p.drag * dt);
        p.vel.multiplyScalar(dragMul);
        p.vel.y -= dt * p.gravity;
        p.pos.addScaledVector(p.vel, dt);

        if (p.emitTrail && alive.length + (this.fireworkParticles.length - i) < 1720) {
          p.trailTimer += dt;
          if (p.trailTimer >= 0.045) {
            p.trailTimer = 0;
            alive.push({
              pos: p.pos.clone(),
              vel: p.vel.clone().multiplyScalar(0.18).add(new THREE.Vector3((Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9)),
              life: 0,
              maxLife: 0.36 + Math.random() * 0.22,
              color: p.color.clone().lerp(new THREE.Color(0xfef3c7), 0.35),
              drag: 2.6,
              gravity: 2.0,
              twinkle: true,
              emitTrail: false,
              trailTimer: 0,
            });
          }
        }
        alive.push(p);
      } else if (p.crackleSplit && alive.length < 1680) {
        // Secondary glittering strobe crackle stars
        for (let k = 0; k < 8; k++) {
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const spd = 3.2 + Math.random() * 3.0;
          alive.push({
            pos: p.pos.clone(),
            vel: new THREE.Vector3(
              Math.sin(phi) * Math.cos(theta) * spd,
              Math.cos(phi) * spd,
              Math.sin(phi) * Math.sin(theta) * spd,
            ),
            life: 0,
            maxLife: 0.45 + Math.random() * 0.3,
            color: new THREE.Color(0xffffff),
            drag: 2.4,
            gravity: 4.5,
            twinkle: true,
            emitTrail: false,
            trailTimer: 0,
          });
        }
      }
    }
    this.fireworkParticles = alive.length > 1800 ? alive.slice(alive.length - 1800) : alive;

    for (let i = 0; i < 1800; i++) {
      if (i < this.fireworkParticles.length) {
        const p = this.fireworkParticles[i];
        const tNorm = p.life / p.maxLife;
        let fade = Math.pow(Math.max(0, 1 - tNorm), 1.35);
        if (p.twinkle && tNorm > 0.38) {
          fade *= 0.4 + 0.6 * Math.abs(Math.sin(p.life * 28 + i * 1.7));
        }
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
    if (n.isFainted) return 'faint';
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

    // Track enclosed buildings so indoor guests tuck smoothly inside (zero-GC scratch sets)
    const enclosedUids = this.scratchEnclosedUids;
    enclosedUids.clear();
    for (const b of storeState.buildings) {
      if (ENCLOSED_BUILDING_IDS.has(b.defId)) {
        enclosedUids.add(b.uid);
      }
    }

    const updatedRideGroups = this.scratchUpdatedRideGroups;
    updatedRideGroups.clear();
    const seatMatricesPrepared = (uid: string) => {
      const h = this.buildingHandles.get(uid);
      if (!h) return null;
      if (!updatedRideGroups.has(uid)) {
        h.group.updateMatrixWorld(true);
        updatedRideGroups.add(uid);
      }
      return h;
    };

    // Select closest visible NPCs within LOD0 radius with hysteresis & spawn cap
    const heroMaxDistSq = this.isMobileDevice ? 784 : 1444;
    const heroExitDistSq = heroMaxDistSq * 1.45;
    const shadowCullDistSq = this.isMobileDevice ? 1600 : 2800;
    const cx = this.camera.position.x;
    const cz = this.camera.position.z;

    const followedNpcId = storeState.followTarget?.kind === 'npc' ? Number(storeState.followTarget.id) : null;
    const isFollowedNpcPov = followedNpcId !== null && storeState.followTarget?.mode === 'pov';

    const heroIds = this.scratchHeroIds;
    heroIds.clear();
    if (!this.isSoftwareGl) {
      const priorityCands = this.scratchPriorityHeroCandidates;
      const candidates = this.scratchHeroCandidates;
      priorityCands.length = 0;
      candidates.length = 0;
      for (let i = 0; i < count; i++) {
        const n = npcs[i];
        const inside =
          (n.state === 'riding' ||
            n.state === 'eating' ||
            n.state === 'shopping' ||
            n.state === 'resting' ||
            n.state === 'photo') &&
          !!n.targetBuildingUid &&
          enclosedUids.has(n.targetBuildingUid);
        if (inside) continue;
        let px = n.x;
        let pz = n.z;
        if (n.ridingTramId && n.tramSeatIndex !== undefined) {
          if (this.getTramSeatWorldTransform(storeState.trams, n.ridingTramId, n.tramSeatIndex, _seatPos, _seatQuat)) {
            px = _seatPos.x;
            pz = _seatPos.z;
          }
        } else if (
          (n.state === 'riding' ||
            ((n.state === 'eating' || n.state === 'shopping' || n.state === 'resting' || n.state === 'photo') &&
              n.seatIndex !== undefined)) &&
          n.targetBuildingUid
        ) {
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
        const activePlayerId = storeState.activePlayerNpcId;
        const isPriority = Boolean(
          n.id === activePlayerId || n.isLiveViewer || n.customAvatarUrl || (n.id === followedNpcId && !isFollowedNpcPov),
        );
        if (isPriority) {
          const priorityScore =
            n.id === activePlayerId ? -500000 : n.id === followedNpcId ? -200000 : n.isLiveViewer ? d2 - 50000 : d2;
          priorityCands.push({ idx: i, distSq: priorityScore });
        } else if (this.heroBudget > 0) {
          const maxD2 = this.heroNpcPool.has(n.id) ? heroExitDistSq : heroMaxDistSq;
          if (d2 <= maxD2) {
            candidates.push({ idx: i, distSq: d2 });
          }
        }
      }
      priorityCands.sort((a, b) => a.distSq - b.distSq);
      const priorityLimit = Math.min(12, priorityCands.length);
      for (let k = 0; k < priorityLimit; k++) {
        heroIds.add(npcs[priorityCands[k].idx].id);
      }
      if (this.heroBudget > 0) {
        candidates.sort((a, b) => a.distSq - b.distSq);
        const regularLimit = Math.min(this.heroBudget, candidates.length);
        for (let k = 0; k < regularLimit; k++) {
          heroIds.add(npcs[candidates[k].idx].id);
        }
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

    let heroSpawnsThisFrame = 0;
    const MAX_HERO_SPAWNS_PER_FRAME = 2;
    const activeHeldIds = this.scratchActiveHeldIds;
    activeHeldIds.clear();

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
        (n.state === 'riding' ||
          n.state === 'eating' ||
          n.state === 'shopping' ||
          n.state === 'resting' ||
          n.state === 'photo') &&
        !!n.targetBuildingUid &&
        enclosedUids.has(n.targetBuildingUid);

      let hasMountedSeat = false;
      let seatPose: 'ride' | 'sit' | 'stand' | 'swim' | 'celebrate' = 'ride';
      let mountScale = 1;
      if (!insideEnclosed && n.ridingTramId && n.tramSeatIndex !== undefined) {
        if (this.getTramSeatWorldTransform(storeState.trams, n.ridingTramId, n.tramSeatIndex, _seatPos, _seatQuat)) {
          hasMountedSeat = true;
          seatPose = 'sit';
          mountScale = 1;
        }
      } else if (
        !insideEnclosed &&
        (n.state === 'riding' ||
          ((n.state === 'eating' || n.state === 'shopping' || n.state === 'resting' || n.state === 'photo') &&
            n.seatIndex !== undefined)) &&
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

      const bCfg = BODY_BUILD_PRESETS[n.bodyBuild ?? 'normal'] ?? BODY_BUILD_PRESETS.normal;
      const s =
        (n.ageGroup === 'child'
          ? 0.68
          : n.ageGroup === 'teen'
            ? 0.90
            : n.ageGroup === 'senior'
              ? 0.95
              : 1.0) * bCfg.heightScale;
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
              : seatPose === 'swim'
                ? 'swim'
                : seatPose === 'celebrate'
                  ? 'celebrate'
                  : 'idle';
      }

      // Update live tracking selection ring when an NPC visitor is selected (including riding seats)
      if (
        !storeState.selectedBuildingUid &&
        !storeState.selectedStaffId &&
        storeState.selectedNpcId === n.id &&
        !storeState.rideCameraUid &&
        !(isFollowedNpcPov && n.id === followedNpcId)
      ) {
        const rx = hasMountedSeat ? _seatPos.x : n.x;
        const ry = hasMountedSeat ? _seatPos.y + 0.05 : 0.06;
        const rz = hasMountedSeat ? _seatPos.z : n.z;
        this.selectionRing.position.set(rx, ry, rz);
        this.selectionRing.scale.setScalar(0.62);
        this.selectionRing.visible = true;
      }

      const hideSelfForPov = isFollowedNpcPov && n.id === followedNpcId;
      let isHero = !insideEnclosed && heroIds.has(n.id);

      if (isHero) {
        const accSig = (n.wearableAccessories ?? []).join(',');
        const appearanceSig = `${n.characterVariant ?? n.id}:${n.gender ?? ''}:${n.ageGroup}:${n.isLiveViewer ? 1 : 0}:${n.skinColor}:${n.bodyBuild ?? 'normal'}:${n.outfitStyle ?? 'casual'}:${accSig}:${n.shirtColor}:${n.pantsColor}:${n.hairColor}:${n.hasHat ? 1 : 0}:${n.hatColor}:${n.customAvatarUrl ?? ''}`;
        let hero = this.heroNpcPool.get(n.id);
        let replacedExistingHero = false;
        if (hero && hero.group.userData.appearanceSig !== appearanceSig) {
          this.scene.remove(hero.group);
          hero.dispose();
          this.heroNpcPool.delete(n.id);
          hero = undefined;
          replacedExistingHero = true;
        }
        if (!hero) {
          if (!replacedExistingHero && heroSpawnsThisFrame >= MAX_HERO_SPAWNS_PER_FRAME) {
            isHero = false;
          } else {
            if (!replacedExistingHero) heroSpawnsThisFrame++;
            if (n.customAvatarUrl) {
              hero = createCustomGlbCharacterHandle(
                n.customAvatarUrl,
                1.68 * s,
                !this.isSoftwareGl,
                n.characterVariant ?? n.id,
                {
                  shirt: n.shirtColor,
                  pants: n.pantsColor,
                  hair: n.hairColor,
                  skin: n.skinColor,
                  hat: n.hasHat ? n.hatColor : undefined,
                  explicitAppearance: Boolean(n.isLiveViewer),
                  bodyBuild: n.bodyBuild,
                  outfitStyle: n.outfitStyle,
                  wearableAccessories: n.wearableAccessories,
                },
              );
            } else {
              hero = createSkinnedCharacter(
                n.characterVariant ?? n.id,
                {
                  shirt: n.shirtColor,
                  pants: n.pantsColor,
                  hair: n.hairColor,
                  skin: n.skinColor,
                  hat: n.hasHat ? n.hatColor : undefined,
                  explicitAppearance: Boolean(n.isLiveViewer),
                  bodyBuild: n.bodyBuild,
                  outfitStyle: n.outfitStyle,
                  wearableAccessories: n.wearableAccessories,
                },
                !this.isSoftwareGl,
              );
            }
            hero.group.userData.baseScale = hero.group.scale.x;
            hero.group.userData.appearanceSig = appearanceSig;
            this.scene.add(hero.group);
            this.heroNpcPool.set(n.id, hero);
          }
        }
        if (hero) {
          hero.group.visible = !hideSelfForPov;
          const baseScale = (hero.group.userData.baseScale as number) || hero.group.scale.x;
          hero.setAction(action, action === 'run' ? 1.25 : 1.0);
          const hygieneVal = n.hygiene ?? n.bladder;
          const livingScore = Math.max(
            0,
            Math.min(100, 100 - (n.hunger * 0.35 + n.thirst * 0.35 + ((n.bladder + hygieneVal) * 0.5) * 0.3)),
          );
          const expr: FaceExpression = n.isFainted
            ? 'faint'
            : livingScore < 25 || action === 'pain'
              ? 'pain'
              : n.energy < 25 || action === 'exhausted'
                ? 'tired'
                : 'normal';
          hero.setExpression?.(expr);
          hero.update(animDt);
          if (hasMountedSeat) {
            hero.group.position.copy(_seatPos);
            hero.group.quaternion.copy(_seatQuat);
            hero.group.scale.setScalar(baseScale * mountScale);
          } else {
            const heroSitOffset = action === 'sit' ? -0.18 * s : 0;
            hero.group.position.set(n.x, heroSitOffset, n.z);
            hero.group.quaternion.setFromEuler(_euler.set(0, n.heading, 0, 'YXZ'));
            hero.group.scale.setScalar(baseScale);
          }

          if (!hideSelfForPov && n.heldItem && n.heldItem !== 'none') {
            activeHeldIds.add(n.id);
            let heldEntry = this.npcHeldItemPool.get(n.id);
            if (!heldEntry || heldEntry.itemType !== n.heldItem) {
              if (heldEntry) {
                this.scene.remove(heldEntry.group);
                this.disposeObject3D(heldEntry.group);
              }
              const propGroup = createHeldPropGroup(n.heldItem);
              this.scene.add(propGroup);
              heldEntry = { group: propGroup, itemType: n.heldItem };
              this.npcHeldItemPool.set(n.id, heldEntry);
            }
            applyHeldItemToCharacter(
              hero,
              heldEntry.group,
              action,
              n.heldItem,
              hasMountedSeat ? mountScale : 1,
            );
          }
        }
      }

      if (insideEnclosed || isHero || hideSelfForPov) {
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

        if (insideEnclosed || hasMountedSeat || hideSelfForPov) {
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
      const isSupine = !hasMountedSeat && (action === 'lie' || action === 'sleep' || action === 'faint');
      const isCelebrating = action === 'celebrate' || action === 'laugh';
      const isJumping = !hasMountedSeat && action === 'jump';
      const isPickingUp = !hasMountedSeat && action === 'pickup';
      const isDisappointed = !hasMountedSeat && (action === 'disappointed' || action === 'exhausted' || action === 'pain');
      const hasHeldItem = Boolean(n.heldItem && n.heldItem !== 'none');
      const pickupBend = isPickingUp ? 0.45 + 0.55 * Math.abs(Math.sin(elapsed * 5.2 + n.id)) : 0;

      const bob = isMoving
        ? Math.abs(Math.sin(n.walkPhase)) * (action === 'run' ? 0.1 : 0.07) * effS
        : isJumping
          ? Math.abs(Math.sin(elapsed * 7.2 + n.id)) * 0.44 * effS
          : isCelebrating
            ? Math.abs(Math.sin(elapsed * 5 + n.id)) * 0.08 * effS
            : 0;
      const sitY = isSeated
        ? (hasMountedSeat ? -0.04 : -0.22) * effS
        : isPickingUp
          ? -0.28 * pickupBend * effS
          : 0;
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
        if (isSupine) {
          _seatPos.y += 0.14 * effS;
          const supineRoll = action === 'sleep' ? 0.42 : action === 'faint' ? 0.22 : 0;
          _partQuat.setFromEuler(_euler.set(-Math.PI * 0.5, 0, supineRoll, 'YXZ'));
          _seatQuat.multiply(_partQuat);
        }
      } else if (isSwimming) {
        const swimRoll = Math.sin(elapsed * 6.0 + n.id * 1.3) * 0.16;
        _seatPos.y += (0.03 + Math.sin(elapsed * 5.8 + n.id) * 0.015) * effS;
        _partQuat.setFromEuler(_euler.set(1.36, 0, swimRoll, 'YXZ'));
        _seatQuat.multiply(_partQuat);
      }

      const swimPivotY = isSwimming || isSupine ? -0.72 * effS : 0;
      const composeSeatedPart = (lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, ps: number) => {
        _partOffset.set(lx, ly + swimPivotY, lz).applyQuaternion(_seatQuat).add(_seatPos);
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

      const spinePitch = isDisappointed ? 0.16 : isRiding ? -0.1 : isPickingUp ? 0.82 * pickupBend : 0;
      const swimPhase = elapsed * 6.0 + n.id * 1.3;
      const headPitch = isSwimming ? -1.02 : spinePitch * 0.5;
      const headYaw = isSwimming ? Math.sin(swimPhase * 0.5) * 0.24 : 0;

      // Hips / Pelvis
      composeSeatedPart(0, 0.53 * effS + bob * 0.5 + sitY, 0, spinePitch, 0, 0, effS);
      _scale.set(effS * bCfg.hipScale, effS, effS * bCfg.widthZ);
      _mat4.compose(_partOffset, _partQuat, _scale);
      this.npcHipsMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.outfitStyle === 'female_dress' ? n.shirtColor : n.pantsColor);
      this.npcHipsMesh.setColorAt(i, _color);

      // Torso (Shirt or bare skin for shirtless_tattoo)
      composeSeatedPart(0, 0.84 * effS + bob + sitY, 0, spinePitch, 0, 0, effS);
      _scale.set(effS * bCfg.shoulderScale, effS, effS * bCfg.widthZ);
      _mat4.compose(_partOffset, _partQuat, _scale);
      this.npcBodyMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.outfitStyle === 'male_shirtless_tattoo' ? n.skinColor : n.shirtColor);
      this.npcBodyMesh.setColorAt(i, _color);

      // Head with full eyes/brows/cheeks/mouth texture
      const headY = 1.13 * effS + 0.16 * effHead + bob + sitY;
      composeSeatedPart(0, headY, 0, headPitch, headYaw, 0, effHead);
      this.npcHeadMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.skinColor);
      this.npcHeadMesh.setColorAt(i, _color);

      // 3D Nose protruding cleanly along +Z facing
      composeSeatedPart(0, headY - 0.012 * effHead, 0.16 * effHead, headPitch, headYaw, 0, effHead);
      this.npcNoseMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.skinColor).multiplyScalar(0.92);
      this.npcNoseMesh.setColorAt(i, _color);

      // Hair cap
      composeSeatedPart(0, headY + 0.015 * effHead, 0, headPitch, headYaw, 0, effHead);
      this.npcHairMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.hairColor);
      this.npcHairMesh.setColorAt(i, _color);

      // Optional Cap/Hat
      if (n.hasHat) {
        composeSeatedPart(0, headY + 0.11 * effHead, 0, headPitch, headYaw, 0, effHead);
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

      const lArmPitch =
        isCelebrating || isJumping
          ? -2.35
          : isRiding
            ? -1.55 - Math.sin(elapsed * 4.5 + n.id) * 0.28
            : isSwimming
              ? -swimPhase
              : isPickingUp
                ? 0.28 * pickupBend
                : isPhoto
                  ? -1.15
                  : -armSwing;
      const lArmRoll = isCelebrating || isRiding || isJumping ? -0.26 : isSwimming ? -0.22 : -0.06;
      composeSeatedPart(-shoulderOffset, shoulderY, 0, lArmPitch, 0, lArmRoll, effS);
      this.npcArmLMesh.setMatrixAt(i, _mat4);
      this.npcHandLMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.shirtColor);
      this.npcArmLMesh.setColorAt(i, _color);
      _color.setHex(n.skinColor);
      this.npcHandLMesh.setColorAt(i, _color);

      const rArmPitch =
        isSwimming
          ? -swimPhase - Math.PI
          : isPickingUp
            ? -1.18 * pickupBend
            : isPhoto
              ? -1.25
              : n.heldItem === 'laser_gun'
                ? -1.35 + Math.sin(elapsed * 5.0 + n.id) * 0.12
                : hasHeldItem && !isJumping
                  ? n.state === 'eating'
                    ? -0.68 - Math.abs(Math.sin(elapsed * 3.0 + n.id)) * 0.28
                    : -0.68
                  : isCelebrating || isJumping
                    ? -2.35
                    : isRiding
                      ? -1.55 - Math.cos(elapsed * 4.5 + n.id) * 0.28
                      : isEatingOrShop
                        ? -0.68 - Math.abs(Math.sin(elapsed * 3.4 + n.id)) * 0.35
                        : n.hasBalloon && !hasMountedSeat
                          ? -0.58
                          : armSwing;
      const rArmRoll = isCelebrating || isRiding || isJumping ? 0.26 : isSwimming ? 0.22 : 0.06;
      composeSeatedPart(shoulderOffset, shoulderY, 0, rArmPitch, 0, rArmRoll, effS);
      this.npcArmRMesh.setMatrixAt(i, _mat4);
      this.npcHandRMesh.setMatrixAt(i, _mat4);
      _color.setHex(n.shirtColor);
      this.npcArmRMesh.setColorAt(i, _color);
      _color.setHex(n.skinColor);
      this.npcHandRMesh.setColorAt(i, _color);

      if (hasHeldItem && n.heldItem && n.heldItem !== 'none' && !isSwimming) {
        activeHeldIds.add(n.id);
        let heldEntry = this.npcHeldItemPool.get(n.id);
        if (!heldEntry || heldEntry.itemType !== n.heldItem) {
          if (heldEntry) {
            this.scene.remove(heldEntry.group);
            this.disposeObject3D(heldEntry.group);
          }
          const propGroup = createHeldPropGroup(n.heldItem);
          this.scene.add(propGroup);
          heldEntry = { group: propGroup, itemType: n.heldItem };
          this.npcHeldItemPool.set(n.id, heldEntry);
        }
        const propYOff = n.heldItem === 'laser_gun' ? -0.02 * effS : -0.16 * effS;
        const propZOff = n.heldItem === 'laser_gun' ? 0.34 * effS : 0.28 * effS;
        _partOffset
          .set(shoulderOffset + 0.02 * effS, shoulderY + propYOff, propZOff)
          .applyQuaternion(_seatQuat)
          .add(_seatPos);
        heldEntry.group.position.copy(_partOffset);
        heldEntry.group.quaternion.copy(_seatQuat);
        heldEntry.group.scale.setScalar(effS);
      }

      // Left & Right Legs + Shoes (hip pivot at y = 0.50 * effS)
      const hipY = 0.50 * effS + sitY;
      const hipOffset = 0.085 * effS;
      const swimKick = isSwimming ? Math.sin(elapsed * 13.0 + n.id) * 0.36 : 0;
      const legPitchL = isSwimming
        ? swimKick
        : isSeated
          ? -1.35
          : isJumping
            ? -0.58
            : isPickingUp
              ? -0.95 * pickupBend
              : swing;
      const legPitchR = isSwimming
        ? -swimKick
        : isSeated
          ? -1.35
          : isJumping
            ? -0.58
            : isPickingUp
              ? -0.82 * pickupBend
              : -swing;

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

    for (const [id, entry] of this.npcHeldItemPool.entries()) {
      if (!activeHeldIds.has(id)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.npcHeldItemPool.delete(id);
      }
    }

    // --- OVERHEAD 3D NAMEPLATES & CHAT BUBBLES FOR TIKTOK LIVE VIEWERS ---
    const activeLiveIds = this.scratchActiveLiveIds;
    activeLiveIds.clear();
    const nowMs = Date.now();
    for (let i = 0; i < count; i++) {
      const n = npcs[i];
      if (!n.isLiveViewer || !n.displayName) continue;
      activeLiveIds.add(n.id);

      const hideSelfForPov = isFollowedNpcPov && n.id === followedNpcId;
      const activeChat = n.lastChatText && n.lastChatExpiresAt && nowMs < n.lastChatExpiresAt ? n.lastChatText : '';
      const giftVal = Math.floor(n.totalGiftsValue ?? 0);
      const sig = `${n.displayName}|${giftVal > 0 ? 1 : 0}|${activeChat}`;

      let entry = this.liveNameplatePool.get(n.id);
      if (!entry) {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 192;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: true,
          depthWrite: false,
          sizeAttenuation: true,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(3.2, 1.2, 1);
        sprite.renderOrder = 18;
        this.scene.add(sprite);
        entry = { sprite, tex, mat, sig: '', canvas };
        this.liveNameplatePool.set(n.id, entry);
      }

      if (entry.sig !== sig) {
        entry.sig = sig;
        this.redrawNameplateCanvas(entry.canvas, n.displayName, giftVal, activeChat);
        entry.tex.needsUpdate = true;
      }

      const insideEnclosed =
        (n.state === 'riding' ||
          n.state === 'eating' ||
          n.state === 'shopping' ||
          n.state === 'resting' ||
          n.state === 'photo') &&
        !!n.targetBuildingUid &&
        enclosedUids.has(n.targetBuildingUid);

      let labelX = n.x;
      let labelY =
        (n.ageGroup === 'child' ? 1.52 : n.ageGroup === 'teen' ? 1.86 : 2.04) + 0.42;
      let labelZ = n.z;

      if (!insideEnclosed && n.ridingTramId && n.tramSeatIndex !== undefined) {
        if (this.getTramSeatWorldTransform(storeState.trams, n.ridingTramId, n.tramSeatIndex, _seatPos, _seatQuat)) {
          labelX = _seatPos.x;
          labelY = _seatPos.y + 1.85;
          labelZ = _seatPos.z;
        }
      } else if (
        !insideEnclosed &&
        (n.state === 'riding' ||
          ((n.state === 'eating' || n.state === 'shopping' || n.state === 'resting' || n.state === 'photo') &&
            n.seatIndex !== undefined)) &&
        n.targetBuildingUid
      ) {
        const rideHandle = this.buildingHandles.get(n.targetBuildingUid);
        if (rideHandle?.getRideSeatWorldTransform?.(n.seatIndex ?? n.id, _seatPos, _seatQuat)) {
          const ms = rideHandle.group.scale.x;
          labelX = _seatPos.x;
          labelY = _seatPos.y + 1.88 * ms;
          labelZ = _seatPos.z;
        }
      } else if (insideEnclosed) {
        labelY = 2.65;
      }

      entry.sprite.position.set(labelX, labelY, labelZ);
      entry.sprite.visible = !hideSelfForPov;
    }

    for (const [id, entry] of this.liveNameplatePool.entries()) {
      if (!activeLiveIds.has(id)) {
        this.scene.remove(entry.sprite);
        entry.tex.dispose();
        entry.mat.dispose();
        this.liveNameplatePool.delete(id);
      }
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

  private redrawNameplateCanvas(
    canvas: HTMLCanvasElement,
    displayName: string,
    giftsDiamonds: number,
    chatText: string,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Optional speech bubble on upper band
    if (chatText) {
      const bubbleText = chatText.length > 34 ? `${chatText.slice(0, 32)}…` : chatText;
      ctx.font = 'bold 23px Inter, system-ui, sans-serif';
      const tw = Math.min(w - 36, ctx.measureText(bubbleText).width + 38);
      const bx = (w - tw) / 2;
      const by = 8;
      const bh = 54;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, bh, 18);
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.3)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Tail
      ctx.beginPath();
      ctx.moveTo(w / 2 - 9, by + bh);
      ctx.lineTo(w / 2 + 9, by + bh);
      ctx.lineTo(w / 2, by + bh + 12);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bubbleText, w / 2, by + bh / 2 + 1, tw - 24);
    }

    // Player / Viewer nameplate badge (name only, no gender or cash)
    const shortName = displayName.length > 22 ? `${displayName.slice(0, 21)}…` : displayName;

    ctx.font = 'bold 27px Inter, system-ui, sans-serif';
    const textW = ctx.measureText(shortName).width;
    const pillW = Math.min(w - 16, Math.max(170, textW + 46));
    const pillH = 60;
    const px = (w - pillW) / 2;
    const py = 114;

    ctx.fillStyle = giftsDiamonds > 0 ? 'rgba(30, 18, 8, 0.9)' : 'rgba(9, 14, 26, 0.88)';
    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, 24);
    ctx.fill();

    ctx.strokeStyle = giftsDiamonds > 0 ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = giftsDiamonds > 0 ? 4 : 3;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(shortName, w / 2, py + pillH / 2 + 1, pillW - 28);
  }

  private redrawStaffSpeechCanvas(canvas: HTMLCanvasElement, text: string) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const label = text.length > 36 ? `${text.slice(0, 34)}…` : text;
    ctx.font = 'bold 26px Inter, system-ui, sans-serif';
    const textW = ctx.measureText(label).width;
    const boxW = Math.min(w - 24, Math.max(220, textW + 52));
    const boxH = 74;
    const bx = (w - boxW) / 2;
    const by = 22;

    ctx.fillStyle = 'rgba(255, 251, 235, 0.97)';
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 22);
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Pointer triangle
    ctx.beginPath();
    ctx.moveTo(w / 2 - 12, by + boxH - 1);
    ctx.lineTo(w / 2 + 12, by + boxH - 1);
    ctx.lineTo(w / 2, by + boxH + 16);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, by + boxH / 2 + 1, boxW - 28);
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

  private createVendorCartGroup(variant: number) {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    let balloons: THREE.Group | undefined;

    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.15 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.6 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.65 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.75 });
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.7 });

    const bodyColors = [0xf472b6, 0x38bdf8, 0xf59e0b];
    const stripeColors = [0xffffff, 0xfef08a, 0xef4444];
    const bodyColor = bodyColors[variant % 3];
    const stripeColor = stripeColors[variant % 3];

    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.45, metalness: 0.08 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: stripeColor, roughness: 0.45 });

    // Cart base frame & main counter box
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 1.34), handleMat);
    base.position.set(0, 0.24, 0);
    group.add(base);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.62, 1.18), bodyMat);
    body.position.set(0, 0.58, 0.04);
    body.castShadow = !this.isSoftwareGl;
    group.add(body);

    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.07, 1.28), woodMat);
    counterTop.position.set(0, 0.92, 0.04);
    group.add(counterTop);

    // Push handlebar facing -Z (toward the vendor pushing from behind)
    [-0.36, 0.36].forEach((hx) => {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.42, 8), handleMat);
      arm.rotation.x = Math.PI / 2 - 0.25;
      arm.position.set(hx, 0.94, -0.74);
      group.add(arm);
    });
    const pushBar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.78, 8), poleMat);
    pushBar.rotation.z = Math.PI / 2;
    pushBar.position.set(0, 0.99, -0.92);
    group.add(pushBar);

    // 4 Spinning Cart Wheels
    const tireGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.07, 14);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.10, 0.10, 0.085, 10);
    hubGeo.rotateZ(Math.PI / 2);
    [
      [-0.48, 0.21, 0.42],
      [0.48, 0.21, 0.42],
      [-0.48, 0.21, -0.42],
      [0.48, 0.21, -0.42],
    ].forEach(([wx, wy, wz]) => {
      const w = new THREE.Mesh(tireGeo, wheelMat);
      w.position.set(wx, wy, wz);
      const hub = new THREE.Mesh(hubGeo, rimMat);
      w.add(hub);
      wheels.push(w);
      group.add(w);
    });

    // 4 Canopy Support Poles + Striped Awning Roof
    [
      [-0.41, 0.56],
      [0.41, 0.56],
      [-0.41, -0.48],
      [0.41, -0.48],
    ].forEach(([px, pz]) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.15, 8), poleMat);
      pole.position.set(px, 1.50, pz);
      group.add(pole);
    });

    // Striped canopy roof segments
    for (let sIdx = 0; sIdx < 5; sIdx++) {
      const zOff = -0.52 + sIdx * 0.28;
      const seg = new THREE.Mesh(
        new THREE.BoxGeometry(1.12, 0.08, 0.28),
        sIdx % 2 === 0 ? bodyMat : stripeMat,
      );
      seg.position.set(0, 2.08 - Math.abs(sIdx - 2) * 0.03, zOff + 0.04);
      seg.castShadow = !this.isSoftwareGl;
      group.add(seg);
    }

    // Variant-specific street-vendor merchandise!
    if (variant % 3 === 0) {
      // Variant 0: Balloon & Cotton Candy Cart
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.48,
        roughness: 0.12,
      });
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.34, 12), glassMat);
      dome.position.set(-0.14, 1.12, 0.14);
      const candyFluff = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xf9a8d4, roughness: 0.85 }),
      );
      candyFluff.position.set(-0.14, 1.12, 0.14);
      group.add(dome, candyFluff);

      balloons = new THREE.Group();
      balloons.position.set(0.38, 1.48, 0.46);
      const stringMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      const bColors = [0xef4444, 0xfacc15, 0x38bdf8, 0x22c55e, 0xa855f7, 0xf43f5e];
      bColors.forEach((hex, idx) => {
        const ang = (idx / bColors.length) * Math.PI * 2;
        const bx = Math.cos(ang) * 0.22;
        const by = 0.72 + (idx % 2) * 0.18;
        const bz = Math.sin(ang) * 0.20;
        const len = Math.hypot(bx, by, bz);
        const str = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 4), stringMat);
        str.position.set(bx * 0.5, by * 0.5, bz * 0.5);
        str.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bx, by, bz).normalize());
        const bMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.145, 10, 8),
          new THREE.MeshStandardMaterial({ color: hex, roughness: 0.22, metalness: 0.08 }),
        );
        bMesh.scale.set(1, 1.18, 1);
        bMesh.position.set(bx, by, bz);
        balloons!.add(str, bMesh);
      });
      group.add(balloons);
    } else if (variant % 3 === 1) {
      // Variant 1: Gelato & Ice Cream Freezer Pushcart with giant roof ice-cream cone topper!
      const tubColors = [0xf9a8d4, 0xfde047, 0x86efac, 0x93c5fd];
      tubColors.forEach((tc, idx) => {
        const gx = idx % 2 === 0 ? -0.18 : 0.18;
        const gz = idx < 2 ? -0.15 : 0.24;
        const tub = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.14, 0.32),
          new THREE.MeshStandardMaterial({ color: tc, roughness: 0.4 }),
        );
        tub.position.set(gx, 1.0, gz);
        group.add(tub);
      });
      // Roof Giant Ice Cream Cone Emblem
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.44, 12),
        new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 }),
      );
      cone.rotation.x = Math.PI;
      cone.position.set(0, 2.34, 0.04);
      const scoop1 = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.35 }),
      );
      scoop1.position.set(0, 2.58, 0.04);
      const scoop2 = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.35 }),
      );
      scoop2.position.set(0, 2.77, 0.04);
      group.add(cone, scoop1, scoop2);
    } else {
      // Variant 2: Popcorn & Cold Drinks Cart
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.45,
        roughness: 0.12,
      });
      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.48, 0.56), glassMat);
      cabinet.position.set(0, 1.20, 0.12);
      const cornPile = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.22, 1),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.78 }),
      );
      cornPile.position.set(0, 1.12, 0.12);
      const juiceJar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.34, 10),
        new THREE.MeshStandardMaterial({ color: 0xfb923c, roughness: 0.22 }),
      );
      juiceJar.position.set(-0.24, 1.13, -0.30);
      const jar2 = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.34, 10),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.22 }),
      );
      jar2.position.set(0.24, 1.13, -0.30);
      group.add(cabinet, cornPile, juiceJar, jar2);
    }

    return { group, wheels, balloons, variant };
  }

  private createFireIncidentGroup() {
    const group = new THREE.Group();
    const flames: THREE.Mesh[] = [];
    const smokes: THREE.Mesh[] = [];

    // Multi-ring raging inferno (12 large layered flame cones + inner blazing core)
    const flameColors = [0xff4500, 0xff7b00, 0xfacc15, 0xf97316, 0xef4444, 0xfef08a];
    for (let i = 0; i < 12; i++) {
      const isInner = i < 4;
      const mat = new THREE.MeshBasicMaterial({
        color: flameColors[i % flameColors.length],
        transparent: true,
        opacity: isInner ? 0.95 : 0.88,
      });
      const radius = isInner ? 0.85 : 0.68 - (i % 3) * 0.08;
      const height = isInner ? 3.8 + (i % 2) * 0.9 : 2.9 + (i % 3) * 0.75;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 7), mat);
      const ang = (i / 12) * Math.PI * 2;
      const rad = i === 0 ? 0 : isInner ? 0.55 : 1.15;
      cone.position.set(Math.cos(ang) * rad, height * 0.45, Math.sin(ang) * rad);
      flames.push(cone);
      group.add(cone);
    }

    // Thick rising dark smoke column (10 large puffs)
    for (let i = 0; i < 10; i++) {
      const smokeMat = new THREE.MeshStandardMaterial({
        color: i % 3 === 0 ? 0x1e293b : 0x334155,
        roughness: 0.96,
        transparent: true,
        opacity: 0.68,
      });
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85 + (i % 3) * 0.28, 1), smokeMat);
      puff.position.set(((i % 3) - 1) * 0.85, 2.4 + i * 0.85, ((i % 2) - 0.5) * 0.75);
      smokes.push(puff);
      group.add(puff);
    }

    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    });
    const shockwave = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.85, 28), shockMat);
    shockwave.rotation.x = -Math.PI / 2;
    shockwave.position.y = 0.22;
    group.add(shockwave);

    const light = new THREE.PointLight(0xff6b1a, 14, 28, 1.4);
    light.position.set(0, 3.2, 0);
    group.add(light);

    return { group, flames, smokes, shockwave, light };
  }

  private createFireCordonGroup(hw: number, hd: number) {
    const group = new THREE.Group();
    const beacons: THREE.Mesh[] = [];

    const postMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.2 });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
    const redTapeMat = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide });
    const yellowTapeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide });

    // Generate stanchion perimeter vertices clockwise around [-hw..hw] x [-hd..hd]
    const perimeter: [number, number, boolean][] = [];
    const corners: [number, number][] = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ];
    for (let s = 0; s < 4; s++) {
      const [x1, z1] = corners[s];
      const [x2, z2] = corners[(s + 1) % 4];
      const sideLen = Math.hypot(x2 - x1, z2 - z1);
      const segs = Math.max(2, Math.round(sideLen / 3.4));
      for (let k = 0; k < segs; k++) {
        const t = k / segs;
        perimeter.push([x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, k === 0]);
      }
    }

    const postGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.02, 8);
    const footGeo = new THREE.CylinderGeometry(0.2, 0.24, 0.08, 10);
    const beaconGeo = new THREE.ConeGeometry(0.12, 0.22, 8);

    for (let i = 0; i < perimeter.length; i++) {
      const [px, pz, isCorner] = perimeter[i];
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, 0.51, pz);
      const foot = new THREE.Mesh(footGeo, baseMat);
      foot.position.set(px, 0.04, pz);
      group.add(post, foot);

      if (isCorner) {
        const beacon = new THREE.Mesh(
          beaconGeo,
          new THREE.MeshBasicMaterial({ color: 0xf97316 }),
        );
        beacon.position.set(px, 1.12, pz);
        beacons.push(beacon);
        group.add(beacon);
      }

      // Connect striped safety caution tape ribbons to next stanchion (upper & lower bands)
      const [nx, nz] = perimeter[(i + 1) % perimeter.length];
      const dx = nx - px;
      const dz = nz - pz;
      const span = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const stripes = Math.max(3, Math.round(span / 0.55));
      const stripeLen = span / stripes;

      for (let st = 0; st < stripes; st++) {
        const tMid = (st + 0.5) / stripes;
        const mx = px + dx * tMid;
        const mz = pz + dz * tMid;
        const tapeMat = st % 2 === 0 ? yellowTapeMat : redTapeMat;

        const topRibbon = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.11, stripeLen * 0.98), tapeMat);
        topRibbon.position.set(mx, 0.88, mz);
        topRibbon.rotation.y = yaw;

        const midRibbon = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, stripeLen * 0.98), st % 2 === 0 ? redTapeMat : yellowTapeMat);
        midRibbon.position.set(mx, 0.48, mz);
        midRibbon.rotation.y = yaw;

        group.add(topRibbon, midRibbon);
      }
    }

    return { group, beacons, hw, hd };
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
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0x334155 : 0x475569,
        roughness: 0.96,
        transparent: true,
        opacity: 0.55,
      });
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + (i % 2) * 0.22, 1), mat);
      puff.position.set(((i % 3) - 1) * 0.65, 1.6 + i * 0.7, ((i % 2) - 0.5) * 0.55);
      puffs.push(puff);
      group.add(puff);
    }
    return { group, puffs };
  }

  private createCircusClownProps() {
    const group = new THREE.Group();
    const balls: THREE.Mesh[] = [];

    // Colorful balloon rack / gift stand beside stationary circus clown
    const stand = new THREE.Group();
    stand.position.set(-0.72, 0, 0.25);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.6 });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0xec4899, roughness: 0.45 });
    const standBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.1, 12), baseMat);
    standBase.position.y = 0.05;
    const standPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.35, 8), poleMat);
    standPole.position.y = 0.72;
    stand.add(standBase, standPole);

    const balloons = new THREE.Group();
    balloons.position.set(-0.72, 1.38, 0.25);
    const stringMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const bColors = [0xef4444, 0xfacc15, 0x38bdf8, 0x22c55e, 0xa855f7, 0xf43f5e];
    bColors.forEach((hex, idx) => {
      const ang = (idx / bColors.length) * Math.PI * 2;
      const bx = Math.cos(ang) * 0.22;
      const by = 0.56 + (idx % 2) * 0.18;
      const bz = Math.sin(ang) * 0.22;
      const len = Math.hypot(bx, by, bz);
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 4), stringMat);
      str.position.set(bx * 0.5, by * 0.5, bz * 0.5);
      str.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bx, by, bz).normalize());
      const bMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 10, 8),
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.2, metalness: 0.08 }),
      );
      bMesh.scale.set(1, 1.18, 1);
      bMesh.position.set(bx, by, bz);
      balloons.add(str, bMesh);
    });
    group.add(stand, balloons);

    // 3 Glowing juggling balls animated in cascade arcs in front of clown
    const ballColors = [0xef4444, 0xfacc15, 0x38bdf8];
    const ballGeo = new THREE.SphereGeometry(0.095, 10, 8);
    ballColors.forEach((hex) => {
      const mat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.28,
        roughness: 0.22,
      });
      const b = new THREE.Mesh(ballGeo, mat);
      balls.push(b);
      group.add(b);
    });

    return { group, balls, balloons, stand };
  }

  private createPromoterProps() {
    const group = new THREE.Group();
    const flyers: THREE.Mesh[] = [];

    // 1. Handheld Megaphone
    const hornMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.35 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });
    const megaphone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 12, 1, true), hornMat);
    megaphone.rotation.x = -Math.PI / 2;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.09, 0.04), gripMat);
    handle.position.set(0, -0.06, -0.04);
    megaphone.add(handle);
    megaphone.position.set(0.24, 1.38, 0.28);
    group.add(megaphone);

    // 2. Fluttering Flyer Stack / Leaflets
    const flyerColors = [0xfef08a, 0x7dd3fc, 0xf9a8d4, 0x86efac];
    const flyerGeo = new THREE.BoxGeometry(0.14, 0.01, 0.19);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(
        flyerGeo,
        new THREE.MeshBasicMaterial({ color: flyerColors[i], side: THREE.DoubleSide }),
      );
      f.position.set(-0.24, 1.15 + i * 0.04, 0.34);
      flyers.push(f);
      group.add(f);
    }

    // 3. Twirling Star Trick Baton
    const baton = new THREE.Group();
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.62, 8),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.2 }),
    );
    rod.rotation.z = Math.PI / 2;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const starL = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), starMat);
    starL.position.x = -0.32;
    const starR = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), starMat);
    starR.position.x = 0.32;
    baton.add(rod, starL, starR);
    baton.position.set(0, 1.65, 0.38);
    baton.visible = false;
    group.add(baton);

    // 4. Bouncing Neon Promo Arrow Sign above head
    const sign = new THREE.Group();
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.24, 0.05),
      new THREE.MeshBasicMaterial({ color: 0x10b981 }),
    );
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.22, 4),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    );
    arrow.rotation.z = Math.PI;
    arrow.position.y = -0.22;
    sign.add(board, arrow);
    sign.position.set(0, 2.38, 0);
    sign.visible = false;
    group.add(sign);

    return { group, megaphone, flyers, baton, sign };
  }

  private createTramGroup() {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.32, metalness: 0.22 });
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.42, metalness: 0.08 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.55 });
    const chassisMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, metalness: 0.25 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.65 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.46, roughness: 0.1 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.85 });

    // Lower deck chassis + front/rear bumpers
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.24, 4.4), chassisMat);
    deck.position.set(0, 0.42, 0);
    deck.castShadow = !this.isSoftwareGl;
    group.add(deck);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.08, 4.28), creamMat);
    floor.position.set(0, 0.54, 0);
    group.add(floor);

    // Front cab cowl (+Z)
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.85, 0.95), bodyMat);
    nose.position.set(0, 0.96, 1.72);
    nose.castShadow = !this.isSoftwareGl;
    group.add(nose);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.68, 0.08), glassMat);
    windshield.position.set(0, 1.65, 2.08);
    windshield.rotation.x = -0.14;
    group.add(windshield);

    const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    [-0.64, 0.64].forEach((hx) => {
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), headlightMat);
      hl.position.set(hx, 0.84, 2.21);
      group.add(hl);
    });

    // Side rails & rear tailgate
    [-0.87, 0.87].forEach((sx) => {
      const sideSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 3.25), bodyMat);
      sideSkirt.position.set(sx, 0.78, -0.35);
      group.add(sideSkirt);
    });
    const rearWall = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.72, 0.14), bodyMat);
    rearWall.position.set(0, 0.92, -2.12);
    group.add(rearWall);

    // 3 Passenger bench rows matching tramSeatIndex 0..5 (local z: 0.48, -0.48, -1.44)
    [0.48, -0.48, -1.44].forEach((rz) => {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.18, 0.44), seatMat);
      bench.position.set(0, 0.66, rz);
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.36, 0.1), seatMat);
      back.position.set(0, 0.88, rz - 0.18);
      group.add(bench, back);
    });

    // Driver cab seat & driver figure
    const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.18, 0.42), seatMat);
    driverSeat.position.set(0, 0.72, 1.38);
    const driverTorso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.15, 0.44, 8),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.7 }),
    );
    driverTorso.position.set(0, 1.04, 1.38);
    const driverHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.65 }),
    );
    driverHead.position.set(0, 1.38, 1.38);
    const driverCap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.08, 10), goldMat);
    driverCap.position.set(0, 1.48, 1.38);
    group.add(driverSeat, driverTorso, driverHead, driverCap);

    // Solar canopy roof + 6 chrome pillars + gold tour sign
    [
      [-0.84, 1.98],
      [0.84, 1.98],
      [-0.84, 0.0],
      [0.84, 0.0],
      [-0.84, -2.02],
      [0.84, -2.02],
    ].forEach(([px, pz]) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.56, 8), chromeMat);
      p.position.set(px, 1.42, pz);
      group.add(p);
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.1, 4.35), creamMat);
    canopy.position.set(0, 2.22, -0.02);
    canopy.castShadow = !this.isSoftwareGl;
    const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.06, 4.38), bodyMat);
    roofStripe.position.set(0, 2.27, -0.02);
    const tourSign = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.2, 0.12), goldMat);
    tourSign.position.set(0, 2.40, 2.02);
    group.add(canopy, roofStripe, tourSign);

    // 4 Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.2, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.22, 10);
    hubGeo.rotateZ(Math.PI / 2);
    [
      [-0.92, 1.42],
      [0.92, 1.42],
      [-0.92, -1.42],
      [0.92, -1.42],
    ].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(wheelGeo, chassisMat);
      w.position.set(wx, 0.32, wz);
      w.add(new THREE.Mesh(hubGeo, chromeMat));
      wheels.push(w);
      group.add(w);
    });

    return { group, wheels };
  }

  private getVietnamFlagTexture(): THREE.CanvasTexture {
    if (this.vietnamFlagTexture) return this.vietnamFlagTexture;
    const w = 512;
    const h = 342;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // Classic Vietnam crimson red field with subtle silk sheen
    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    bgGrad.addColorStop(0, '#e0241b');
    bgGrad.addColorStop(0.5, '#da251d');
    bgGrad.addColorStop(1, '#c81e17');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle vertical cloth ripples
    for (let i = 0; i < 6; i++) {
      const gx = (i + 0.5) * (w / 6);
      const rg = ctx.createLinearGradient(gx - 28, 0, gx + 28, 0);
      rg.addColorStop(0, 'rgba(0,0,0,0)');
      rg.addColorStop(0.5, i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }

    // Centered 5-point golden star (exact geometric outer/inner ratio 0.381966)
    const cx = w * 0.5;
    const cy = h * 0.5;
    const outerR = h * 0.31;
    const innerR = outerR * 0.381966;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffdf00';
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.vietnamFlagTexture = tex;
    return tex;
  }

  private createParadeMemberGroup(role: ParadeMemberRole, transportMode: ParadeTransportMode = 'march') {
    const group = new THREE.Group();
    const legGeo = new THREE.CylinderGeometry(0.062, 0.052, 0.56, 8);
    legGeo.translate(0, -0.28, 0);
    const armGeo = new THREE.CylinderGeometry(0.048, 0.04, 0.44, 8);
    armGeo.translate(0, -0.22, 0);

    const isCommander = role === 'commander_flag' || role === 'drum_major' || role === 'flag_bearer';
    const tunicMat = new THREE.MeshStandardMaterial({
      color: isCommander ? 0x0b2239 : 0x102a48,
      roughness: 0.48,
      metalness: 0.14,
    });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x0a1322, roughness: 0.65 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x070a12, roughness: 0.3, metalness: 0.25 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.22, metalness: 0.78 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.65 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42 });

    const wheels: THREE.Mesh[] = [];
    const horseLegs: THREE.Mesh[] = [];
    let horseTail: THREE.Mesh | undefined;
    let strobeRed: THREE.Mesh | undefined;
    let strobeBlue: THREE.Mesh | undefined;
    let riderRootY = 0;

    if (transportMode === 'cavalry') {
      riderRootY = 0.92;
      const horseCoat = new THREE.MeshStandardMaterial({
        color: isCommander ? 0xf1f5f9 : 0x7c3f16,
        roughness: 0.68,
      });
      const maneMat = new THREE.MeshStandardMaterial({
        color: isCommander ? 0xe2e8f0 : 0x1c1917,
        roughness: 0.78,
      });
      const saddleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });

      // Sculpted police horse body, chest, rump, arched neck, head & muzzle
      const barrel = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.98, 6, 12), horseCoat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 1.05, 0);
      barrel.castShadow = !this.isSoftwareGl;

      const saddleCloth = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.16, 0.66), tunicMat);
      saddleCloth.position.set(0, 1.32, -0.04);
      const saddleTrim = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.04, 0.68), goldMat);
      saddleTrim.position.set(0, 1.24, -0.04);
      const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.52), saddleMat);
      saddle.position.set(0, 1.4, -0.06);

      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.68, 10), horseCoat);
      neck.position.set(0, 1.42, 0.62);
      neck.rotation.x = 0.58;
      neck.castShadow = !this.isSoftwareGl;

      const mane = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.54, 0.12), maneMat);
      mane.position.set(0, 1.48, 0.52);
      mane.rotation.x = 0.58;

      const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.44), horseCoat);
      head.position.set(0, 1.68, 0.88);
      head.rotation.x = 0.46;
      const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.24), maneMat);
      muzzle.position.set(0, 1.56, 1.05);
      muzzle.rotation.x = 0.46;

      [-0.08, 0.08].forEach((ex) => {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 6), horseCoat);
        ear.position.set(ex, 1.84, 0.78);
        group.add(ear);
      });

      const hLegGeo = new THREE.CylinderGeometry(0.075, 0.05, 0.88, 8);
      hLegGeo.translate(0, -0.44, 0);
      const hoofGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.1, 8);
      [
        [-0.2, 0.46],
        [0.2, 0.46],
        [-0.2, -0.48],
        [0.2, -0.48],
      ].forEach(([lx, lz]) => {
        const hl = new THREE.Mesh(hLegGeo, horseCoat);
        hl.position.set(lx, 0.92, lz);
        hl.castShadow = !this.isSoftwareGl;
        const hoof = new THREE.Mesh(hoofGeo, bootMat);
        hoof.position.y = -0.84;
        hl.add(hoof);
        horseLegs.push(hl);
        group.add(hl);
      });

      const tailGeo = new THREE.ConeGeometry(0.08, 0.62, 8);
      tailGeo.translate(0, -0.31, 0);
      horseTail = new THREE.Mesh(tailGeo, maneMat);
      horseTail.position.set(0, 1.15, -0.68);
      horseTail.rotation.x = -0.35;

      group.add(barrel, saddleCloth, saddleTrim, saddle, neck, mane, head, muzzle, horseTail);
    } else if (transportMode === 'moto') {
      riderRootY = 0.56;
      const fairingMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.25 });
      const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.18, metalness: 0.9 });
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.65,
        roughness: 0.1,
      });

      const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 1.56), pantsMat);
      chassis.position.set(0, 0.46, 0);
      chassis.castShadow = !this.isSoftwareGl;

      const fuelTank = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.62), fairingMat);
      fuelTank.position.set(0, 0.72, 0.24);
      const policeStripe = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.64), tunicMat);
      policeStripe.position.set(0, 0.68, 0.24);

      const frontCowling = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.34, 0.36), fairingMat);
      frontCowling.position.set(0, 0.84, 0.66);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.04), glassMat);
      windshield.position.set(0, 1.08, 0.64);
      windshield.rotation.x = -0.45;

      const headlight = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.08, 10),
        new THREE.MeshBasicMaterial({ color: 0xfef08a }),
      );
      headlight.rotation.x = Math.PI / 2;
      headlight.position.set(0, 0.84, 0.85);

      const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.68, 8), chromeMat);
      handlebar.rotation.z = Math.PI / 2;
      handlebar.position.set(0, 0.98, 0.52);

      // Saddlebags & rear police beacon mast
      [-0.31, 0.31].forEach((sx) => {
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.5), fairingMat);
        bag.position.set(sx, 0.56, -0.48);
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.75, 8), chromeMat);
        pipe.rotation.x = Math.PI / 2;
        pipe.position.set(sx * 0.72, 0.26, -0.42);
        group.add(bag, pipe);
      });

      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.58), bootMat);
      seat.position.set(0, 0.74, -0.16);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.58, 8), chromeMat);
      mast.position.set(0, 1.05, -0.68);
      strobeRed = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.1, 0.1),
        new THREE.MeshBasicMaterial({ color: 0xef4444 }),
      );
      strobeRed.position.set(-0.08, 1.35, -0.68);
      strobeBlue = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.1, 0.1),
        new THREE.MeshBasicMaterial({ color: 0x3b82f6 }),
      );
      strobeBlue.position.set(0.08, 1.35, -0.68);

      const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.14, 14);
      wheelGeo.rotateZ(Math.PI / 2);
      const rimGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.16, 10);
      rimGeo.rotateZ(Math.PI / 2);
      [0.68, -0.66].forEach((wz) => {
        const w = new THREE.Mesh(wheelGeo, bootMat);
        w.position.set(0, 0.28, wz);
        w.add(new THREE.Mesh(rimGeo, chromeMat));
        wheels.push(w);
        group.add(w);
      });

      group.add(chassis, fuelTank, policeStripe, frontCowling, windshield, headlight, handlebar, seat, mast, strobeRed, strobeBlue);
    }

    // Officer Figure wearing Military Police Dress Uniform ("quân phục cảnh sát")
    const officer = new THREE.Group();
    officer.position.y = riderRootY;

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.54, 10), tunicMat);
    torso.position.y = 0.88;
    torso.castShadow = !this.isSoftwareGl;

    // Gold epaulettes, diagonal white/gold ceremonial belt & waist belt
    [-0.19, 0.19].forEach((ex) => {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.14), goldMat);
      ep.position.set(ex, 1.13, 0);
      officer.add(ep);
    });
    const waistBelt = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.195, 0.07, 10), bootMat);
    waistBelt.position.y = 0.65;
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.04), goldMat);
    buckle.position.set(0, 0.65, 0.19);
    const crossBelt = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.23), isCommander ? goldMat : whiteMat);
    crossBelt.position.y = 0.9;
    crossBelt.rotation.z = 0.42;

    const collarRed = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.06, 10), redMat);
    collarRed.position.y = 1.15;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), skinMat);
    head.position.y = 1.29;

    // Peaked Police Military Kepi Cap ("mũ kê-pi cảnh sát") with glossy visor & gold star crest
    const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.144, 0.08, 12), redMat);
    capBand.position.y = 1.38;
    const capCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.146, 0.11, 12), tunicMat);
    capCrown.position.set(0, 1.46, -0.02);
    const capVisor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.14), bootMat);
    capVisor.position.set(0, 1.35, 0.14);
    capVisor.rotation.x = 0.22;
    const capCrest = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), goldMat);
    capCrest.position.set(0, 1.44, 0.155);

    officer.add(torso, waistBelt, buckle, crossBelt, collarRed, head, capBand, capCrown, capVisor, capCrest);

    const legL = new THREE.Mesh(legGeo, pantsMat);
    const legR = new THREE.Mesh(legGeo, pantsMat);
    const bootGeo = new THREE.BoxGeometry(0.11, 0.18, 0.16);
    const bootL = new THREE.Mesh(bootGeo, bootMat);
    bootL.position.set(0, -0.49, 0.03);
    const bootR = new THREE.Mesh(bootGeo, bootMat);
    bootR.position.set(0, -0.49, 0.03);
    legL.add(bootL);
    legR.add(bootR);

    if (transportMode === 'cavalry') {
      legL.position.set(-0.26, 0.52, -0.02);
      legR.position.set(0.26, 0.52, -0.02);
      legL.rotation.set(-0.35, 0, -0.38);
      legR.rotation.set(-0.35, 0, 0.38);
    } else if (transportMode === 'moto') {
      legL.position.set(-0.22, 0.54, 0.04);
      legR.position.set(0.22, 0.54, 0.04);
      legL.rotation.set(-0.78, 0, -0.2);
      legR.rotation.set(-0.78, 0, 0.2);
    } else {
      legL.position.set(-0.095, 0.6, 0);
      legR.position.set(0.095, 0.6, 0);
    }

    const armL = new THREE.Mesh(armGeo, tunicMat);
    armL.position.set(-0.23, 1.09, 0);
    const armR = new THREE.Mesh(armGeo, tunicMat);
    armR.position.set(0.23, 1.09, 0);
    const gloveGeo = new THREE.SphereGeometry(0.052, 8, 8);
    const gloveL = new THREE.Mesh(gloveGeo, whiteMat);
    gloveL.position.y = -0.43;
    const gloveR = new THREE.Mesh(gloveGeo, whiteMat);
    gloveR.position.y = -0.43;
    armL.add(gloveL);
    armR.add(gloveR);
    officer.add(legL, legR, armL, armR);

    let flag: THREE.Mesh | undefined;
    if (isCommander) {
      // Tall golden command pole + fluttering Vietnam National Flag ("Cờ đỏ sao vàng Việt Nam")
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.45, 8), goldMat);
      pole.position.set(0.26, 1.52, 0.28);
      const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 6), goldMat);
      spearTip.position.set(0.26, 2.79, 0.28);

      const vnFlagTex = this.getVietnamFlagTexture();
      const flagGeo = new THREE.PlaneGeometry(1.2, 0.8, 14, 4);
      flagGeo.rotateY(Math.PI / 2);
      flagGeo.translate(0, 0, -0.6);
      const fPos = flagGeo.attributes.position;
      for (let k = 0; k < fPos.count; k++) {
        const distRatio = Math.abs(fPos.getZ(k)) / 1.2;
        fPos.setX(k, Math.sin(distRatio * Math.PI * 2.5) * 0.055 * distRatio);
      }
      flagGeo.computeVertexNormals();

      flag = new THREE.Mesh(
        flagGeo,
        new THREE.MeshStandardMaterial({
          map: vnFlagTex,
          emissive: 0x991b1b,
          emissiveMap: vnFlagTex,
          emissiveIntensity: 0.22,
          roughness: 0.62,
          metalness: 0.04,
          side: THREE.DoubleSide,
        }),
      );
      flag.position.set(0.26, 2.3, 0.28);
      flag.castShadow = !this.isSoftwareGl;
      officer.add(pole, spearTip, flag);
    }

    let drum: THREE.Mesh | undefined;
    let trumpet: THREE.Mesh | undefined;

    if (role === 'trumpeter') {
      const brassMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        roughness: 0.2,
        metalness: 0.86,
      });
      const hornBody = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.42, 10), brassMat);
      hornBody.rotation.x = Math.PI / 2;
      hornBody.position.set(0, 1.24, 0.36);

      const hornBell = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.16, 14, 1, true), brassMat);
      hornBell.rotation.x = -Math.PI / 2;
      hornBell.position.set(0, 0, 0.22);
      hornBody.add(hornBell);

      const valves = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.12), goldMat);
      valves.position.set(0, 0.04, 0);
      hornBody.add(valves);

      hornBody.rotation.z = -0.06;
      officer.add(hornBody);
      trumpet = hornBody;
    }

    if (role === 'drummer') {
      const drumShell = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.26, 16), redMat);
      drumShell.position.set(0, 0.82, 0.31);
      drumShell.rotation.x = 0.14;
      drumShell.castShadow = !this.isSoftwareGl;

      const drumRimTop = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 16), goldMat);
      drumRimTop.position.y = 0.13;
      const drumHeadTop = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.195, 0.02, 16), whiteMat);
      drumHeadTop.position.y = 0.135;
      const drumRimBot = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 16), goldMat);
      drumRimBot.position.y = -0.13;
      const drumStrap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.28), whiteMat);
      drumStrap.position.set(0, 1.0, 0.02);
      drumStrap.rotation.z = -0.45;
      drumShell.add(drumRimTop, drumHeadTop, drumRimBot);
      officer.add(drumShell, drumStrap);
      drum = drumShell;

      // Wooden drumsticks held by both gloves
      const stickMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.45 });
      const stickGeo = new THREE.CylinderGeometry(0.012, 0.015, 0.34, 8);
      stickGeo.rotateX(Math.PI / 2);
      stickGeo.translate(0, 0, 0.14);

      const stickL = new THREE.Mesh(stickGeo, stickMat);
      stickL.position.set(0.02, -0.43, 0.02);
      stickL.rotation.y = -0.25;
      const tipL = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), whiteMat);
      tipL.position.set(0, 0, 0.30);
      stickL.add(tipL);
      armL.add(stickL);

      const stickR = new THREE.Mesh(stickGeo, stickMat);
      stickR.position.set(-0.02, -0.43, 0.02);
      stickR.rotation.y = 0.25;
      const tipR = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), whiteMat);
      tipR.position.set(0, 0, 0.30);
      stickR.add(tipR);
      armR.add(stickR);
    }

    group.add(officer);
    return {
      group,
      role,
      transportMode,
      legL,
      legR,
      armL,
      armR,
      flag,
      drum,
      trumpet,
      wheels,
      horseLegs,
      horseTail,
      strobeRed,
      strobeBlue,
    };
  }

  private updateStaffAndLitterInstances(elapsed: number, animDt: number) {
    const storeState = useParkStore.getState();
    const staffList = storeState.staff;
    const litterList = storeState.litterSpots;
    const staffCount = Math.min(staffList.length, MAX_STAFF);
    const litterCount = Math.min(litterList.length, MAX_LITTER);
    const activePickpocketExists = storeState.pickpockets.some((t) => t.status !== 'arrested');

    const followedStaffId = storeState.followTarget?.kind === 'staff' ? String(storeState.followTarget.id) : null;
    const isFollowedStaffPov = followedStaffId !== null && storeState.followTarget?.mode === 'pov';

    // Closest staff within 34m upgrade to full SkinnedMesh + AnimationMixer LOD0 (with hysteresis)
    const heroStaffIds = this.scratchHeroStaffIds;
    heroStaffIds.clear();
    const staffBudget = Math.min(6, Math.ceil(this.heroBudget / 3));
    if (staffBudget > 0 && !this.isSoftwareGl) {
      const cands = this.scratchStaffCandidates;
      cands.length = 0;
      const cx = this.camera.position.x;
      const cz = this.camera.position.z;
      for (let i = 0; i < staffCount; i++) {
        const m = staffList[i];
        const dx = (m.x ?? 0) - cx;
        const dz = (m.z ?? 30) - cz;
        const d2 = dx * dx + dz * dz;
        const maxD2 = this.heroStaffPool.has(m.id) ? 1680 : 1156;
        if (d2 <= maxD2 || (m.id === followedStaffId && !isFollowedStaffPov)) {
          cands.push({ idx: i, d2: m.id === followedStaffId ? -1 : d2 });
        }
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

    const activeClownIds = this.scratchActiveIdsA;
    const activeCircusClownIds = this.scratchActiveIdsB;
    const activeVendorIds = this.scratchActiveIdsC;
    const activePoliceIds = this.scratchActiveIdsD;
    const activePromoterIds = this.scratchActiveIdsE;
    activeClownIds.clear();
    activeCircusClownIds.clear();
    activeVendorIds.clear();
    activePoliceIds.clear();
    activePromoterIds.clear();
    for (let i = 0; i < staffCount; i++) {
      const m = staffList[i];
      if (m.role === 'clown') activeClownIds.add(m.id);
      else if (m.role === 'circus_clown') activeCircusClownIds.add(m.id);
      else if (m.role === 'vendor') activeVendorIds.add(m.id);
      else if (m.role === 'police') activePoliceIds.add(m.id);
      else if (m.role === 'promoter') activePromoterIds.add(m.id);
    }
    for (const [id, gear] of this.clownGearPool.entries()) {
      if (!activeClownIds.has(id)) {
        this.scene.remove(gear.group);
        this.disposeObject3D(gear.group);
        this.clownGearPool.delete(id);
      }
    }
    for (const [id, cProps] of this.circusClownPool.entries()) {
      if (!activeCircusClownIds.has(id)) {
        this.scene.remove(cProps.group);
        this.disposeObject3D(cProps.group);
        this.circusClownPool.delete(id);
      }
    }
    for (const [id, cart] of this.vendorCartPool.entries()) {
      if (!activeVendorIds.has(id)) {
        this.scene.remove(cart.group);
        this.disposeObject3D(cart.group);
        this.vendorCartPool.delete(id);
      }
    }
    for (const [id, gun] of this.policeGunPool.entries()) {
      if (!activePoliceIds.has(id)) {
        this.scene.remove(gun);
        this.disposeObject3D(gun);
        this.policeGunPool.delete(id);
      }
    }
    for (const [id, promo] of this.promoterPool.entries()) {
      if (!activePromoterIds.has(id)) {
        this.scene.remove(promo.group);
        this.disposeObject3D(promo.group);
        this.promoterPool.delete(id);
      }
    }

    let staffHeroSpawnsThisFrame = 0;
    const MAX_STAFF_HERO_SPAWNS = 2;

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
      circus_clown: '#ec4899',
      vendor: '#334155',
      promoter: '#064e3b',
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
      const isCircusClown = m.role === 'circus_clown';
      const isVendor = m.role === 'vendor';
      const isPolice = m.role === 'police';
      const isPromoter = m.role === 'promoter';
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

      // Update live tracking ring if this staff member is selected (hide when in 1st-person POV)
      if (
        !storeState.selectedBuildingUid &&
        storeState.selectedStaffId === m.id &&
        !storeState.rideCameraUid &&
        !(isFollowedStaffPov && m.id === followedStaffId)
      ) {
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

      // Dedicated 3D Mobile Balloon Carrier + Juggling Props for Crowd-Roaming Circus Clown
      if (isCircusClown) {
        let cProps = this.circusClownPool.get(m.id);
        if (!cProps) {
          cProps = this.createCircusClownProps();
          this.scene.add(cProps.group);
          this.circusClownPool.set(m.id, cProps);
        }
        cProps.group.position.set(sx, 0, sz);
        cProps.group.rotation.y = heading;
        cProps.stand.visible = !isMoving;
        if (isMoving) {
          cProps.balloons.position.set(-0.26, 1.08 + bob * 0.6, 0.24);
        } else {
          cProps.balloons.position.set(-0.72, 1.38, 0.25);
        }
        cProps.balloons.rotation.z = Math.sin(elapsed * 2.1 + i) * 0.08;
        cProps.balloons.rotation.x = Math.cos(elapsed * 1.7 + i) * 0.06;
        cProps.balls.forEach((b, bi) => {
          if (isMoving) {
            b.visible = bi === 0;
            if (bi === 0) {
              b.position.set(0.24, 0.92 + Math.abs(Math.sin(elapsed * 5.4 + i)) * 0.28, 0.26);
            }
          } else {
            b.visible = true;
            const t = elapsed * 3.6 + (bi * Math.PI * 2) / 3 + i;
            b.position.set(Math.sin(t) * 0.34, 1.48 + Math.abs(Math.cos(t)) * 0.62, 0.42 + Math.cos(t * 0.5) * 0.06);
          }
        });
      }

      // Dedicated 3D Rolling Pushcart for Street Vendor (Balloons / Ice Cream / Popcorn)
      if (isVendor) {
        let cart = this.vendorCartPool.get(m.id);
        if (!cart) {
          cart = this.createVendorCartGroup(i);
          this.scene.add(cart.group);
          this.vendorCartPool.set(m.id, cart);
        }
        cart.group.position.set(sx + fwdX * 1.24, 0, sz + fwdZ * 1.24);
        cart.group.rotation.y = heading;
        if (isMoving) {
          for (const w of cart.wheels) {
            w.rotation.x = walkPhase * 0.72;
          }
        }
        if (cart.balloons) {
          cart.balloons.rotation.z = Math.sin(elapsed * 2.2 + i) * 0.08;
          cart.balloons.rotation.x = Math.cos(elapsed * 1.7 + i) * 0.06;
        }
      }

      // Dedicated 3D Promoter Props (Megaphone / Flyers / Trick Baton / Cheer Sign)
      if (isPromoter) {
        let promo = this.promoterPool.get(m.id);
        if (!promo) {
          promo = this.createPromoterProps();
          this.scene.add(promo.group);
          this.promoterPool.set(m.id, promo);
        }
        promo.group.position.set(sx, 0, sz);
        promo.group.rotation.y = heading;
        const pMode = m.promoMode ?? 'flyer';
        promo.megaphone.visible = isWorking && (pMode === 'cheer' || pMode === 'flyer');
        promo.flyers.forEach((f, fi) => {
          f.visible = isWorking && pMode === 'flyer';
          if (f.visible) {
            const ph = elapsed * 4.5 + fi * 0.9;
            f.position.set(-0.24 + Math.sin(ph) * 0.14, 1.18 + ((ph * 0.25) % 0.45), 0.36 + fi * 0.08);
            f.rotation.set(Math.sin(ph) * 0.4, ph * 0.6, Math.cos(ph) * 0.3);
          }
        });
        promo.baton.visible = isWorking && pMode === 'trick';
        if (promo.baton.visible) {
          promo.baton.rotation.z = elapsed * 8.5;
          promo.baton.position.y = 1.65 + Math.abs(Math.sin(elapsed * 4.2)) * 0.45;
        }
        promo.sign.visible = isWorking && pMode === 'cheer';
        if (promo.sign.visible) {
          promo.sign.position.y = 2.35 + Math.sin(elapsed * 5.2) * 0.12;
          promo.sign.rotation.y = Math.sin(elapsed * 2.6) * 0.25;
        }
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
      let isHeroStaff = heroStaffIds.has(m.id);
      const hideStaffSelfForPov = isFollowedStaffPov && m.id === followedStaffId;
      const isBowingStaff = m.animAction === 'bow' && (m.animTimer ?? 0) > 0;
      const isTicketTalking =
        (m.role === 'ticket_seller' || m.role === 'restaurant_staff' || m.role === 'promoter') &&
        Boolean(m.speechText && m.speechExpiresAt && Date.now() < m.speechExpiresAt);

      if (isHeroStaff) {
        let hero = this.heroStaffPool.get(m.id);
        if (!hero) {
          if (staffHeroSpawnsThisFrame >= MAX_STAFF_HERO_SPAWNS) {
            isHeroStaff = false;
          } else {
            staffHeroSpawnsThisFrame++;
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
        }
        if (hero) {
          hero.group.visible = !hideStaffSelfForPov;
          const staffAction: CharacterAnimAction = isPoliceChasing
            ? 'run'
            : isBowingStaff
              ? 'bow'
              : isClown || isCircusClown
                ? isMoving
                  ? 'walk'
                  : 'laugh'
                : (isPromoter && isWorking) || isTicketTalking
                  ? isTicketTalking
                    ? 'talk'
                    : 'celebrate'
                  : isMoving
                    ? 'walk'
                    : isWorking
                      ? 'talk'
                      : 'idle';
          hero.setAction(staffAction, isClown ? 1.15 : isPoliceChasing ? 1.1 : isBowingStaff ? 1.0 : isTicketTalking ? 1.18 : 1.0);
          hero.update(animDt);
          hero.group.position.set(sx, riderLiftY, sz);
          hero.group.rotation.y = heading;
        }
      }

      if (isHeroStaff || hideStaffSelfForPov) {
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

        const bowPitch = isBowingStaff ? Math.sin(Math.min(1, (2.1 - (m.animTimer ?? 0)) / 2.1) * Math.PI) * 0.44 : 0;

        // Uniform Torso
        _euler.set(bowPitch, heading, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx + fwdX * bowPitch * 0.14, 0.84 * s + bob + riderLiftY - bowPitch * 0.04, sz + fwdZ * bowPitch * 0.14);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffBodyMesh.setMatrixAt(i, _mat4);
        _color.set(info.color);
        this.staffBodyMesh.setColorAt(i, _color);

        // Head & Nose & Hair
        const headFwdShift = bowPitch * 0.34;
        const headY = 1.13 * s + 0.16 + bob + riderLiftY - bowPitch * 0.14;
        _euler.set(bowPitch * 1.15, heading, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx + fwdX * headFwdShift, headY, sz + fwdZ * headFwdShift);
        _scale.set(1, 1, 1);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffHeadMesh.setMatrixAt(i, _mat4);
        _color.setHex(skinHex);
        this.staffHeadMesh.setColorAt(i, _color);

        _vec3.set(sx + fwdX * (0.16 + headFwdShift), headY - 0.012 - bowPitch * 0.04, sz + fwdZ * (0.16 + headFwdShift));
        _mat4.compose(_vec3, _quat, _scale);
        this.staffNoseMesh.setMatrixAt(i, _mat4);
        if (isClown || isCircusClown) _color.set('#ef4444');
        else _color.setHex(skinHex).multiplyScalar(0.92);
        this.staffNoseMesh.setColorAt(i, _color);

        _vec3.set(sx + fwdX * headFwdShift, headY + 0.015, sz + fwdZ * headFwdShift);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffHairMesh.setMatrixAt(i, _mat4);
        _color.setHex(isClown ? 0x06b6d4 : isCircusClown ? 0xec4899 : hairHex);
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
          } else if (m.role === 'circus_clown') {
            _scale.set(0.92, 1.95, 0.92);
            _color.set('#f59e0b');
          } else if (m.role === 'vendor') {
            _scale.set(1.36, 0.72, 1.36);
            _color.set('#fde68a');
          } else if (m.role === 'promoter') {
            _scale.set(1.16, 1.15, 1.12);
            _color.set('#10b981');
          } else {
            _scale.set(1.02, 1.05, 1.02);
            _color.set(info.color);
          }
          _vec3.set(sx + fwdX * headFwdShift, headY + 0.11, sz + fwdZ * headFwdShift);
          _mat4.compose(_vec3, _quat, _scale);
          this.staffHatMesh.setMatrixAt(i, _mat4);
          this.staffHatMesh.setColorAt(i, _color);
        }

        // Arms & Hands
        _scale.set(s, s, s);
        const lArmPitch = isBowingStaff
          ? -0.45
          : isClown
            ? -0.62
            : isCircusClown
              ? isMoving
                ? -0.82
                : -0.82 + Math.sin(elapsed * 5.2 + i) * 0.45
              : isPromoter && isWorking
                ? -1.05 + workMotion * 0.4
                : isVendor
                  ? -0.85
                  : -armSwing;
        _euler.set(lArmPitch, heading, -0.06, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx - rightX * shoulderOffset + fwdX * bowPitch * 0.18, shoulderY - bowPitch * 0.08, sz - rightZ * shoulderOffset + fwdZ * bowPitch * 0.18);
        _mat4.compose(_vec3, _quat, _scale);
        this.staffArmLMesh.setMatrixAt(i, _mat4);
        this.staffHandLMesh.setMatrixAt(i, _mat4);
        _color.set(info.color);
        this.staffArmLMesh.setColorAt(i, _color);
        _color.setHex(skinHex);
        this.staffHandLMesh.setColorAt(i, _color);

        // Right arm holds role tool & animates work action
        const rArmPitch = isBowingStaff
          ? -0.45
          : isPoliceChasing || (isPolice && isWorking)
            ? -1.25
            : isPolice
              ? -0.65
              : isCircusClown
                ? isMoving
                  ? -0.35 + armSwing * 0.4
                  : -0.82 - Math.sin(elapsed * 5.2 + i) * 0.45
                : isPromoter && isWorking
                  ? -1.18 + workMotion * 0.3
                  : isVendor
                    ? -0.85
                    : m.role === 'janitor' && isWorking
                      ? -0.75 + workMotion * 0.35
                      : m.role === 'technician' && isWorking
                        ? -1.05 + workMotion * 0.45
                        : m.role === 'restaurant_staff'
                          ? -0.82
                          : isTicketTalking
                            ? -1.05 + Math.sin(elapsed * 7.5 + i) * 0.35
                            : m.role === 'manager' || m.role === 'ticket_seller'
                              ? -0.68
                              : isWorking
                                ? -0.58 + workMotion * 0.2
                                : -0.35 + armSwing * 0.35;

        _euler.set(rArmPitch, heading, 0.06, 'YXZ');
        _quat.setFromEuler(_euler);
        _vec3.set(sx + rightX * shoulderOffset + fwdX * bowPitch * 0.18, shoulderY - bowPitch * 0.08, sz + rightZ * shoulderOffset + fwdZ * bowPitch * 0.18);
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

      // Role Tool Prop positioned in front of right hand (dedicated 3D groups handle clowns, vendors, police, promoters)
      if (isClown || isCircusClown || isVendor || isPolice || isPromoter) {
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

    // --- 3D STAFF TICKET-SELLER SPEECH BUBBLES ---
    const activeSpeechIds = this.scratchActiveSpeechIds;
    activeSpeechIds.clear();
    const nowSpeechMs = Date.now();
    for (let i = 0; i < staffCount; i++) {
      const m = staffList[i];
      if (!m.speechText || !m.speechExpiresAt || nowSpeechMs >= m.speechExpiresAt) continue;
      if (isFollowedStaffPov && m.id === followedStaffId) continue;
      activeSpeechIds.add(m.id);
      let entry = this.staffSpeechPool.get(m.id);
      if (!entry) {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 144;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: true,
          depthWrite: false,
          sizeAttenuation: true,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(2.95, 0.84, 1);
        sprite.renderOrder = 19;
        this.scene.add(sprite);
        entry = { sprite, tex, mat, sig: '', canvas };
        this.staffSpeechPool.set(m.id, entry);
      }
      if (entry.sig !== m.speechText) {
        entry.sig = m.speechText;
        this.redrawStaffSpeechCanvas(entry.canvas, m.speechText);
        entry.tex.needsUpdate = true;
      }
      entry.sprite.position.set(m.x ?? 0, 2.48, m.z ?? 30);
      entry.sprite.visible = true;
    }
    for (const [id, entry] of this.staffSpeechPool.entries()) {
      if (!activeSpeechIds.has(id)) {
        this.scene.remove(entry.sprite);
        entry.tex.dispose();
        entry.mat.dispose();
        this.staffSpeechPool.delete(id);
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

    // 2. Fire, Explosion Shockwave & Safety Cordon Perimeter 3D Sync
    const activeFireIds = new Set<string>();
    const activeCordonIds = new Set<string>();
    const buildingLookup = new Map(state.buildings.map((b) => [b.uid, b]));
    for (const fire of state.fires) {
      activeFireIds.add(fire.id);
      const b = buildingLookup.get(fire.buildingUid);
      const bDef = b ? BUILDING_MAP.get(b.defId) : null;
      const fireSpanScale = b && bDef ? Math.max(1.25, Math.min(2.6, Math.max(bDef.size[0], bDef.size[1]) * b.scale * 0.17)) : 1.4;
      const fireHeightScale = b && bDef ? Math.max(1.35, Math.min(2.8, bDef.height * b.scale * 0.25)) : 1.5;

      let entry = this.firePool.get(fire.id);
      if (!entry) {
        entry = this.createFireIncidentGroup();
        this.scene.add(entry.group);
        this.firePool.set(fire.id, entry);
      }
      entry.group.position.set(fire.x, 0, fire.z);
      const inten = Math.max(0.12, fire.intensity);
      entry.flames.forEach((cone, idx) => {
        const flicker = 0.82 + 0.42 * Math.sin(elapsed * 14 + idx * 1.9);
        cone.scale.set(inten * fireSpanScale, inten * fireHeightScale * flicker, inten * fireSpanScale);
        cone.rotation.y = elapsed * 2.5 + idx;
      });
      entry.smokes.forEach((puff, idx) => {
        const cycle = (elapsed * 0.58 + idx * 0.12) % 1;
        puff.position.y = 2.0 * fireHeightScale * 0.65 + cycle * (4.8 + fireHeightScale * 1.8);
        const s = (0.8 + cycle * 1.45) * Math.max(0.45, inten) * Math.min(1.85, fireSpanScale);
        puff.scale.setScalar(s);
        (puff.material as THREE.MeshStandardMaterial).opacity = (1 - cycle) * 0.68;
      });
      if (fire.age < 1.2) {
        entry.shockwave.visible = true;
        const t = fire.age / 1.2;
        entry.shockwave.scale.setScalar((1 + t * 5.8) * fireSpanScale);
        (entry.shockwave.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.88;
      } else {
        entry.shockwave.visible = false;
      }
      entry.light.intensity = inten * (12 + Math.sin(elapsed * 18) * 3.5);

      // Erect red/yellow hazard safety cordon tape when fire truck arrives near scene / is spraying
      const truckOnScene = state.fireTrucks.some(
        (tr) =>
          tr.fireId === fire.id &&
          (tr.state === 'spraying' ||
            (tr.state === 'arriving' && Math.hypot(tr.x - fire.x, tr.z - fire.z) < 26)),
      );
      const ffOnScene = state.firefighters.some((ff) => ff.fireId === fire.id);
      if (b && bDef && (truckOnScene || ffOnScene)) {
        activeCordonIds.add(fire.id);
        const hw = (bDef.size[0] * b.scale) * 0.5 + 2.4;
        const hd = (bDef.size[1] * b.scale) * 0.5 + 2.4;
        let cordon = this.fireCordonPool.get(fire.id);
        if (!cordon || Math.abs(cordon.hw - hw) > 0.25 || Math.abs(cordon.hd - hd) > 0.25) {
          if (cordon) {
            this.scene.remove(cordon.group);
            this.disposeObject3D(cordon.group);
          }
          cordon = this.createFireCordonGroup(hw, hd);
          this.scene.add(cordon.group);
          this.fireCordonPool.set(fire.id, cordon);
        }
        cordon.group.position.set(b.x, 0, b.z);
        cordon.group.rotation.y = b.rotation;
        const beaconOn = Math.sin(elapsed * 14) > 0;
        for (const bc of cordon.beacons) {
          (bc.material as THREE.MeshBasicMaterial).color.setHex(beaconOn ? 0xfacc15 : 0xef4444);
        }
      }
    }
    for (const [id, entry] of this.firePool.entries()) {
      if (!activeFireIds.has(id)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.firePool.delete(id);
      }
    }
    for (const [id, cordon] of this.fireCordonPool.entries()) {
      if (!activeCordonIds.has(id)) {
        this.scene.remove(cordon.group);
        this.disposeObject3D(cordon.group);
        this.fireCordonPool.delete(id);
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
      if (!def || def.category === 'decor' || def.isPath || PARKING_LOT_IDS.has(def.id)) continue;
      activeSmokeUids.add(b.uid);
      let entry = this.damageSmokePool.get(b.uid);
      if (!entry) {
        entry = this.createDamageSmokeGroup();
        this.scene.add(entry.group);
        this.damageSmokePool.set(b.uid, entry);
      }
      const topY = Math.min(def.height * b.scale * 0.72, 9);
      entry.group.position.set(b.x, topY, b.z);
      entry.puffs.forEach((puff, idx) => {
        const cycle = (elapsed * 0.6 + idx * 0.16) % 1;
        puff.position.y = cycle * 4.5;
        puff.scale.setScalar(0.85 + cycle * 1.35);
        (puff.material as THREE.MeshStandardMaterial).opacity = (1 - cycle) * 0.58;
      });
    }
    for (const [bUid, entry] of this.damageSmokePool.entries()) {
      if (!activeSmokeUids.has(bUid)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.damageSmokePool.delete(bUid);
      }
    }

    // 6. Electric Sightseeing Trams 3D Sync
    const activeTramIds = this.scratchActiveIdsA;
    activeTramIds.clear();
    for (const tram of state.trams) {
      activeTramIds.add(tram.id);
      let entry = this.tramPool.get(tram.id);
      if (!entry) {
        entry = this.createTramGroup();
        this.scene.add(entry.group);
        this.tramPool.set(tram.id, entry);
      }
      entry.group.position.set(tram.x, 0, tram.z);
      entry.group.rotation.y = tram.heading;
      for (const w of entry.wheels) {
        w.rotation.x = tram.wheelSpin;
      }
    }
    for (const [id, entry] of this.tramPool.entries()) {
      if (!activeTramIds.has(id)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.tramPool.delete(id);
      }
    }

    // 7. Police Military Parade (1 Flag Commander + 6 Soldiers) 3D Sync
    const activeParadeIds = this.scratchActiveIdsB;
    activeParadeIds.clear();
    if (state.parade?.active) {
      const mode: ParadeTransportMode = state.parade.transportMode ?? 'march';
      for (const mem of state.parade.members) {
        activeParadeIds.add(mem.id);
        let entry = this.paradePool.get(mem.id);
        if (entry && (entry.transportMode !== mode || entry.role !== mem.role)) {
          this.scene.remove(entry.group);
          this.disposeObject3D(entry.group);
          this.paradePool.delete(mem.id);
          entry = undefined;
        }
        if (!entry) {
          entry = this.createParadeMemberGroup(mem.role, mode);
          this.scene.add(entry.group);
          this.paradePool.set(mem.id, entry);
        }
        entry.group.position.set(mem.x, 0, mem.z);
        entry.group.rotation.y = mem.heading;

        const isCommander = mem.role === 'commander_flag' || mem.role === 'drum_major' || mem.role === 'flag_bearer';
        const isTrumpeter = mem.role === 'trumpeter';
        const isDrummer = mem.role === 'drummer';
        if (entry.flag) {
          entry.flag.rotation.y = Math.sin(elapsed * 5.6 + mem.walkPhase) * 0.24;
        }
        const drumBeat = Math.sin(elapsed * 11 + mem.walkPhase * 1.4);

        if (mode === 'cavalry') {
          const gallop = mem.walkPhase * 1.15;
          if (entry.horseLegs && entry.horseLegs.length >= 4) {
            entry.horseLegs[0].rotation.x = Math.sin(gallop) * 0.48;
            entry.horseLegs[1].rotation.x = Math.sin(gallop + Math.PI * 0.85) * 0.48;
            entry.horseLegs[2].rotation.x = Math.sin(gallop + Math.PI) * 0.48;
            entry.horseLegs[3].rotation.x = Math.sin(gallop + Math.PI * 1.85) * 0.48;
          }
          if (entry.horseTail) {
            entry.horseTail.rotation.z = Math.sin(elapsed * 4.2 + mem.walkPhase) * 0.14;
          }
          entry.group.position.y = Math.abs(Math.sin(gallop)) * 0.05;
          entry.armL.rotation.set(-0.78, 0, 0);
          entry.armR.rotation.set(
            isCommander ? -1.18 : isTrumpeter ? -1.32 : isDrummer ? -1.05 + drumBeat * 0.26 : -0.78,
            0,
            isTrumpeter ? -0.22 : 0,
          );
        } else if (mode === 'moto') {
          if (entry.wheels) {
            for (const w of entry.wheels) w.rotation.x = mem.walkPhase * 1.5;
          }
          const flash = Math.floor(elapsed * 7) % 2 === 0;
          if (entry.strobeRed) entry.strobeRed.visible = flash;
          if (entry.strobeBlue) entry.strobeBlue.visible = !flash;
          entry.armL.rotation.set(-0.95, 0, 0);
          entry.armR.rotation.set(
            isCommander ? -1.15 : isTrumpeter ? -1.32 : isDrummer ? -1.05 + drumBeat * 0.26 : -0.95,
            0,
            isTrumpeter ? -0.22 : 0,
          );
        } else {
          const swing = Math.sin(mem.walkPhase) * 0.68;
          entry.legL.rotation.x = swing;
          entry.legR.rotation.x = -swing;
          if (isTrumpeter) {
            entry.armL.rotation.set(-1.32 + Math.sin(elapsed * 4) * 0.04, 0, 0.24);
            entry.armR.rotation.set(-1.32 - Math.sin(elapsed * 4) * 0.04, 0, -0.24);
          } else if (isDrummer) {
            entry.armL.rotation.set(-1.02 + drumBeat * 0.30, 0, 0.12);
            entry.armR.rotation.set(-1.02 - drumBeat * 0.30, 0, -0.12);
          } else {
            entry.armL.rotation.set(-swing * 0.55, 0, 0);
            entry.armR.rotation.set(isCommander ? -1.12 : swing * 0.55, 0, 0);
          }
        }
      }
    }
    for (const [id, entry] of this.paradePool.entries()) {
      if (!activeParadeIds.has(id)) {
        this.scene.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.paradePool.delete(id);
      }
    }
  }

  private isPointBlockedByBuilding(px: number, pz: number, buildings: PlacedBuilding[]): boolean {
    for (const b of buildings) {
      const def = BUILDING_MAP.get(b.defId);
      if (!def || b.defId === 'main_gate' || PARKING_LOT_IDS.has(b.defId)) continue;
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
    }

    // Character POV / Follow Camera Mode ("Góc nhìn từ nhân vật")
    if (state.followTarget) {
      let baseX = 0;
      let baseY = 0;
      let baseZ = 30;
      let baseYaw = 0;
      let eyeHeight = 1.56;
      let foundTarget = false;
      let isNpcMounted = false;

      if (state.followTarget.kind === 'npc') {
        const npcId = Number(state.followTarget.id);
        const npc = state.npcs.find((n) => n.id === npcId);
        if (npc) {
          foundTarget = true;
          baseX = npc.x;
          baseZ = npc.z;
          baseYaw = npc.heading;
          const ageScale =
            npc.ageGroup === 'child'
              ? 0.68
              : npc.ageGroup === 'teen'
                ? 0.9
                : npc.ageGroup === 'senior'
                  ? 0.95
                  : 1.0;
          eyeHeight = 1.56 * ageScale;

          if (npc.ridingTramId && npc.tramSeatIndex !== undefined) {
            if (this.getTramSeatWorldTransform(state.trams, npc.ridingTramId, npc.tramSeatIndex, _seatPos, _seatQuat)) {
              isNpcMounted = true;
              baseX = _seatPos.x;
              baseY = _seatPos.y;
              baseZ = _seatPos.z;
              _fwdVec.set(0, 0, 1).applyQuaternion(_seatQuat);
              baseYaw = Math.atan2(_fwdVec.x, _fwdVec.z);
              eyeHeight = 1.08 * ageScale;
            }
          } else if (
            (npc.state === 'riding' ||
              ((npc.state === 'eating' ||
                npc.state === 'shopping' ||
                npc.state === 'resting' ||
                npc.state === 'photo') &&
                npc.seatIndex !== undefined)) &&
            npc.targetBuildingUid
          ) {
            const handle = this.buildingHandles.get(npc.targetBuildingUid);
            const pose = handle?.getRideSeatWorldTransform?.(npc.seatIndex ?? npc.id, _seatPos, _seatQuat);
            if (handle && pose) {
              isNpcMounted = true;
              baseX = _seatPos.x;
              baseY = _seatPos.y;
              baseZ = _seatPos.z;
              _fwdVec.set(0, 0, 1).applyQuaternion(_seatQuat);
              baseYaw = Math.atan2(_fwdVec.x, _fwdVec.z);
              eyeHeight = (pose === 'swim' ? 0.28 : 1.06) * ageScale * (handle.group.scale.x || 1);
            }
          }
          if (!isNpcMounted && (npc.state === 'walking' || npc.state === 'leaving' || npc.state === 'entering')) {
            eyeHeight += Math.abs(Math.sin(npc.walkPhase)) * 0.045;
          }
        }
      } else {
        const staffId = String(state.followTarget.id);
        const member = state.staff.find((m) => m.id === staffId);
        if (member) {
          foundTarget = true;
          baseX = member.x ?? 0;
          baseZ = member.z ?? 30;
          baseYaw = member.heading ?? 0;
          const liftY = member.role === 'clown' ? 0.24 : 0;
          const walkBob =
            member.taskState === 'moving' || member.taskState === 'patrolling'
              ? Math.abs(Math.sin(member.walkPhase ?? 0)) * 0.04
              : 0;
          eyeHeight = 1.62 + liftY + walkBob;
        }
      }

      if (foundTarget) {
        this.controls.enabled = false;
        const isPlayerDirect =
          state.activePlayerNpcId !== null &&
          state.followTarget.kind === 'npc' &&
          Number(state.followTarget.id) === state.activePlayerNpcId &&
          !isNpcMounted;
        const yaw = isPlayerDirect ? this.followYawOffset : baseYaw + this.followYawOffset;

        if (isPlayerDirect) {
          const activeTag = document.activeElement?.tagName;
          const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
          const joyX = inputBridge.joystickMove.x;
          const joyY = inputBridge.joystickMove.y;
          const fwdInput =
            (isTyping
              ? 0
              : (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
                (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0)) + joyY;
          const strafeInput =
            (isTyping
              ? 0
              : (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
                (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0)) + joyX;
          const sprint =
            !isTyping &&
            (Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']) || inputBridge.joystickRun);

          if (Math.abs(fwdInput) > 0.05 || Math.abs(strafeInput) > 0.05) {
            const fwdX = Math.sin(yaw);
            const fwdZ = Math.cos(yaw);
            const rightX = -Math.cos(yaw);
            const rightZ = Math.sin(yaw);
            const moveX = fwdX * fwdInput + rightX * strafeInput;
            const moveZ = fwdZ * fwdInput + rightZ * strafeInput;
            state.applyPlayerMove(moveX, moveZ, sprint);
            this.wasPlayerMoving = true;
          } else if (this.wasPlayerMoving) {
            state.applyPlayerMove(0, 0, false);
            this.wasPlayerMoving = false;
          }
        }

        const pitch = this.followPitchOffset;
        const cosP = Math.cos(pitch);
        const dirX = Math.sin(yaw) * cosP;
        const dirY = Math.sin(pitch);
        const dirZ = Math.cos(yaw) * cosP;

        if (state.followTarget.mode === 'pov') {
          _eyePos.set(baseX + Math.sin(yaw) * 0.14, baseY + eyeHeight, baseZ + Math.cos(yaw) * 0.14);
          _lookTarget.set(_eyePos.x + dirX * 16, _eyePos.y + dirY * 16, _eyePos.z + dirZ * 16);
          const posAlpha = Math.min(1, dt * 20);
          this.camera.position.lerp(_eyePos, posAlpha);
          this.rideCamLook.lerp(_lookTarget, Math.min(1, dt * 22));
          this.camera.lookAt(this.rideCamLook);
        } else {
          const chaseDist = isPlayerDirect ? 4.5 : 4.1;
          const chaseH = (isPlayerDirect ? 2.45 : 2.35) - Math.sin(pitch) * 1.45;
          _chaseOffset.set(
            baseX - Math.sin(yaw) * chaseDist,
            Math.max(this.groundHeightAt(baseX, baseZ) + 0.85, baseY + chaseH),
            baseZ - Math.cos(yaw) * chaseDist,
          );
          _lookTarget.set(
            baseX + Math.sin(yaw) * 3.0,
            baseY + eyeHeight * 0.78 + dirY * 4.0,
            baseZ + Math.cos(yaw) * 3.0,
          );
          this.camera.position.lerp(_chaseOffset, Math.min(1, dt * 11));
          this.rideCamLook.lerp(_lookTarget, Math.min(1, dt * 13));
          this.camera.lookAt(this.rideCamLook);
        }
        return;
      }
    }

    if (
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
      this.updateSpatialAudioFeed(dt, updated, liveHour);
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

  private updateSpatialAudioFeed(
    dt: number,
    state: ReturnType<typeof useParkStore.getState>,
    liveHour: number,
  ) {
    if (state.soundMuted) return;
    this.spatialAudioTimer += dt;
    if (this.spatialAudioTimer < 0.05) return;
    const stepDt = this.spatialAudioTimer;
    this.spatialAudioTimer = 0;

    const lx = this.camera.position.x;
    const ly = this.camera.position.y;
    const lz = this.camera.position.z;
    this.camera.getWorldDirection(_fwdVec);
    let fx = _fwdVec.x;
    let fz = _fwdVec.z;
    const fLen = Math.hypot(fx, fz);
    if (fLen > 0.001) {
      fx /= fLen;
      fz /= fLen;
    } else {
      fx = 0;
      fz = -1;
    }

    // 1. Crowd chatter centroid near listener
    let crowdCount = 0;
    let crowdSumX = 0;
    let crowdSumZ = 0;
    let bestCrowdDistSq = 99999;
    const npcs = state.npcs;
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      const dx = n.x - lx;
      const dz = n.z - lz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 900) {
        crowdCount++;
        crowdSumX += n.x;
        crowdSumZ += n.z;
        if (d2 < bestCrowdDistSq) bestCrowdDistSq = d2;
      }
    }

    // 2. Water features, rides, and music/circus attractions
    let bestWaterD2 = 99999;
    let waterX = lx;
    let waterZ = lz;
    let waterActive = 0;

    let bestRideD2 = 99999;
    let rideX = lx;
    let rideZ = lz;
    let rideActive = 0;

    let bestMusicD2 = 99999;
    let musicX = lx;
    let musicZ = lz;
    let musicActive = 0;

    // Parade marching band spatial audio boost
    if (state.parade?.active) {
      const dx = state.parade.x - lx;
      const dz = state.parade.z - lz;
      const d2 = dx * dx + dz * dz + ly * ly * 0.2;
      if (d2 < bestMusicD2) {
        bestMusicD2 = d2;
        musicX = state.parade.x;
        musicZ = state.parade.z;
        musicActive = 1.0;
      }
    }

    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      const def = BUILDING_MAP.get(b.defId);
      if (!def) continue;
      const operating = b.isOpen && b.condition > 15 && isBuildingOperatingNow(b, liveHour, def);
      if (!operating) continue;

      const dx = b.x - lx;
      const dz = b.z - lz;
      const d2 = dx * dx + dz * dz + ly * ly * 0.25;

      if (
        b.defId === 'fountain' ||
        b.defId === 'lake_pond' ||
        b.defId === 'pool_slide' ||
        b.defId === 'splash_flume' ||
        b.defId === 'dolphin_bay' ||
        b.defId === 'water_filter_plant'
      ) {
        if (d2 < bestWaterD2) {
          bestWaterD2 = d2;
          waterX = b.x;
          waterZ = b.z;
          waterActive = b.defId === 'fountain' || b.defId === 'splash_flume' ? 1.0 : 0.75;
        }
      }
      if (def.category === 'rides') {
        if (d2 < bestRideD2) {
          bestRideD2 = d2;
          rideX = b.x;
          rideZ = b.z;
          rideActive = b.queueCount > 0 || state.npcs.length > 0 ? 0.9 : 0.55;
        }
      }
      if (
        b.defId === 'animal_circus' ||
        b.defId === 'music_stage' ||
        b.defId === 'carousel' ||
        b.defId === 'show_arena'
      ) {
        if (d2 < bestMusicD2) {
          bestMusicD2 = d2;
          musicX = b.x;
          musicZ = b.z;
          musicActive = 0.85;
        }
      }
    }

    // 3. Fire truck sirens & active firefighter hose spray
    let bestSirenD2 = 99999;
    let sirenX = lx;
    let sirenZ = lz;
    let sirenActive = 0;
    for (let i = 0; i < state.fireTrucks.length; i++) {
      const t = state.fireTrucks[i];
      const dx = t.x - lx;
      const dz = t.z - lz;
      const d2 = dx * dx + dz * dz + ly * ly * 0.2;
      if (d2 < bestSirenD2) {
        bestSirenD2 = d2;
        sirenX = t.x;
        sirenZ = t.z;
        sirenActive = t.state === 'arriving' || t.state === 'leaving' ? 1.0 : 0.45;
      }
    }

    let bestHoseD2 = 99999;
    let hoseX = lx;
    let hoseZ = lz;
    let hoseActive = 0;
    for (let i = 0; i < state.firefighters.length; i++) {
      const ff = state.firefighters[i];
      if (ff.state !== 'spraying') continue;
      const dx = ff.x - lx;
      const dz = ff.z - lz;
      const d2 = dx * dx + dz * dz + ly * ly * 0.2;
      if (d2 < bestHoseD2) {
        bestHoseD2 = d2;
        hoseX = ff.x;
        hoseZ = ff.z;
        hoseActive = 1.0;
      }
    }

    const p = this.spatialAudioParams;
    p.listenerX = lx;
    p.listenerY = ly;
    p.listenerZ = lz;
    p.forwardX = fx;
    p.forwardZ = fz;
    p.paused = state.gameSpeed === 0;

    p.crowdIntensity = Math.min(1, crowdCount / 14);
    p.crowdX = crowdCount > 0 ? crowdSumX / crowdCount : lx;
    p.crowdZ = crowdCount > 0 ? crowdSumZ / crowdCount : lz;
    p.crowdDistSq = crowdCount > 0 ? bestCrowdDistSq + ly * ly * 0.25 : 99999;

    p.waterIntensity = waterActive;
    p.waterX = waterX;
    p.waterZ = waterZ;
    p.waterDistSq = bestWaterD2;

    p.rideIntensity = rideActive;
    p.rideX = rideX;
    p.rideZ = rideZ;
    p.rideDistSq = bestRideD2;

    p.musicIntensity = musicActive;
    p.musicX = musicX;
    p.musicZ = musicZ;
    p.musicDistSq = bestMusicD2;

    p.sirenIntensity = sirenActive;
    p.sirenX = sirenX;
    p.sirenZ = sirenZ;
    p.sirenDistSq = bestSirenD2;

    p.hoseIntensity = hoseActive;
    p.hoseX = hoseX;
    p.hoseZ = hoseZ;
    p.hoseDistSq = bestHoseD2;

    soundEngine.updateSpatialAudio(stepDt, p);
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
    for (const entry of this.npcHeldItemPool.values()) {
      this.scene.remove(entry.group);
      this.disposeObject3D(entry.group);
    }
    this.npcHeldItemPool.clear();
    for (const entry of this.liveNameplatePool.values()) {
      this.scene.remove(entry.sprite);
      entry.tex.dispose();
      entry.mat.dispose();
    }
    this.liveNameplatePool.clear();
    for (const entry of this.staffSpeechPool.values()) {
      this.scene.remove(entry.sprite);
      entry.tex.dispose();
      entry.mat.dispose();
    }
    this.staffSpeechPool.clear();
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
    for (const cp of this.circusClownPool.values()) {
      this.scene.remove(cp.group);
      this.disposeObject3D(cp.group);
    }
    this.circusClownPool.clear();
    for (const pr of this.promoterPool.values()) {
      this.scene.remove(pr.group);
      this.disposeObject3D(pr.group);
    }
    this.promoterPool.clear();
    for (const tr of this.tramPool.values()) {
      this.scene.remove(tr.group);
      this.disposeObject3D(tr.group);
    }
    this.tramPool.clear();
    for (const pm of this.paradePool.values()) {
      this.scene.remove(pm.group);
      this.disposeObject3D(pm.group);
    }
    this.paradePool.clear();
    for (const cart of this.vendorCartPool.values()) {
      this.scene.remove(cart.group);
      this.disposeObject3D(cart.group);
    }
    this.vendorCartPool.clear();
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
    for (const cordon of this.fireCordonPool.values()) {
      this.scene.remove(cordon.group);
      this.disposeObject3D(cordon.group);
    }
    this.fireCordonPool.clear();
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
    this.fireworkGeo.dispose();
    (this.fireworkPoints.material as THREE.Material).dispose();
    this.fireworkTexture.dispose();
    this.vietnamFlagTexture?.dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
