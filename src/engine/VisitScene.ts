import * as THREE from 'three';
import { BODY_BUILD_PRESETS, BodyBuildType, SKIN_TONE_PRESETS } from '../data/cosmetics';
import {
  findNearbyInteractableBuilding,
  resolveBuildingSlideMove,
} from '../data/worldCollision';
import {
  AgeGroup,
  CharacterAnimAction,
  GenderType,
  HeldItemType,
  NpcActionKind,
  OutfitStyle,
  PathNode,
  PeerEnterTuple,
  PetChoice,
  PlacedBuilding,
  RemotePeerState,
  SpatialSyncPacket,
  SyncWorldBuilding,
  SyncWorldState,
  WearableAccessoryId,
  WeatherType,
} from '../types/game';
import {
  applyHeldItemToCharacter,
  CharacterColors,
  createHeldPropGroup,
  createSkinnedCharacter,
  pickCharacterPresetId,
  SkinnedCharacterHandle,
} from './characters';
import { createCustomGlbCharacterHandle } from './customGlbCharacter';
import { isMobileOrTabletDevice } from './deviceDetect';
import { inputBridge } from './inputBridge';
import {
  AnimatedBuildingHandle,
  buildProceduralBuilding,
  getFinishProps,
} from './models';
import { getProceduralTextures } from './textures';

export interface VisitLocalProfile {
  viewerKey: string;
  displayName: string;
  gender: GenderType;
  ageGroup: AgeGroup;
  shirtColor: number;
  pantsColor: number;
  hairColor: number;
  skinColor: number;
  bodyBuild: BodyBuildType;
  outfitStyle: OutfitStyle;
  wearableAccessories: WearableAccessoryId[];
  hasHat: boolean;
  hatColor: number;
  customAvatarUrl: string | null;
  heldItem: HeldItemType;
  petSpecies: PetChoice;
}

export interface VisitSceneCallbacks {
  onLocalTransform?: (x: number, z: number, yaw: number, action: CharacterAnimAction) => void;
  onNearbyBuildingChange?: (building: SyncWorldBuilding | null) => void;
  onInteractBuilding?: (building: SyncWorldBuilding) => void;
  onVisiblePeerCountChange?: (count: number) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

interface RemotePeerInstance {
  data: RemotePeerState;
  curX: number;
  curZ: number;
  curYaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  visualSig: string;
  heldItemRendered: HeldItemType;
  root: THREE.Group;
  handle: SkinnedCharacterHandle | null;
  heldProp: THREE.Group | null;
  shadowMesh: THREE.Mesh;
  nameSprite: THREE.Sprite | null;
  lastNameSig: string;
  lastDistSq: number;
}

const AGE_GROUPS: AgeGroup[] = ['child', 'teen', 'adult', 'senior'];
const HELD_CYCLE: HeldItemType[] = [
  'none',
  'ice_cream',
  'drink',
  'coffee',
  'popcorn',
  'food_tray',
  'camera',
  'gift_box',
  'laser_gun',
];

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function wrapAngleDelta(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function toPlacedBuildingStub(b: SyncWorldBuilding): PlacedBuilding {
  return {
    uid: b.uid,
    defId: b.defId,
    x: b.x,
    z: b.z,
    rotation: b.rotation,
    scale: b.scale,
    primaryColor: b.primaryColor,
    accentColor: b.accentColor,
    materialFinish: b.materialFinish,
    level: b.level,
    ticketPrice: b.ticketPrice,
    condition: 100,
    totalRevenue: 0,
    visitorsServed: 0,
    queueCount: b.queueCount,
    isOpen: b.isOpen,
  };
}

function createNameplateSprite(
  name: string,
  chatText: string | undefined,
  isSelf: boolean,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.8, 0.96, 1);
  sprite.userData = { canvas, ctx, tex };
  updateNameplateSprite(sprite, name, chatText, isSelf);
  return sprite;
}

function updateNameplateSprite(
  sprite: THREE.Sprite,
  name: string,
  chatText: string | undefined,
  isSelf: boolean,
) {
  const { canvas, ctx, tex } = sprite.userData as {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D | null;
    tex: THREE.CanvasTexture;
  };
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (chatText && chatText.trim()) {
    const trimmed = chatText.trim().slice(0, 44);
    ctx.font = 'bold 26px "Be Vietnam Pro", system-ui, sans-serif';
    const textW = Math.min(460, Math.max(120, ctx.measureText(trimmed).width + 38));
    const bx = (canvas.width - textW) * 0.5;
    const by = 8;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.strokeStyle = isSelf ? '#06b6d4' : '#fbbf24';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(bx, by, textW, 56, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(trimmed, canvas.width * 0.5, by + 29, textW - 22);
  }

  const label = name.trim().slice(0, 22) || 'Khách';
  ctx.font = 'bold 28px "Be Vietnam Pro", system-ui, sans-serif';
  const pillW = Math.min(440, Math.max(110, ctx.measureText(label).width + 42));
  const px = (canvas.width - pillW) * 0.5;
  const py = 96;
  ctx.fillStyle = isSelf ? 'rgba(6, 182, 212, 0.88)' : 'rgba(15, 23, 42, 0.84)';
  ctx.strokeStyle = isSelf ? 'rgba(255,255,255,0.9)' : 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(px, py, pillW, 52, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isSelf ? '#082f49' : '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, canvas.width * 0.5, py + 27, pillW - 24);
  tex.needsUpdate = true;
}

function disposeNameplateSprite(sprite: THREE.Sprite | null) {
  if (!sprite) return;
  const { tex } = sprite.userData as { tex?: THREE.CanvasTexture };
  tex?.dispose();
  (sprite.material as THREE.SpriteMaterial).dispose();
}

export class VisitSceneEngine {
  private container: HTMLElement;
  private callbacks: VisitSceneCallbacks;
  private isMobile: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private fog: THREE.Fog;
  private skyColor = new THREE.Color('#87ceeb');

  private pathGroup = new THREE.Group();
  private pathMeshes = new Map<string, THREE.Group>();
  private pathStyleByKey = new Map<string, PathNode['style']>();
  private sharedCurbGeo: THREE.BoxGeometry;
  private sharedSlabGeo: THREE.BoxGeometry;
  private sharedCurbMats: { stone: THREE.MeshStandardMaterial; wood: THREE.MeshStandardMaterial };
  private sharedPathMats: Record<PathNode['style'], THREE.MeshStandardMaterial>;

  private buildingHandles = new Map<string, AnimatedBuildingHandle>();
  private buildingDataMap = new Map<string, SyncWorldBuilding>();
  private worldBuildings: SyncWorldBuilding[] = [];
  private worldWeather: WeatherType = 'sunny';
  private worldTimeOfDay = 10;

  // Local controllable player
  private localProfile: VisitLocalProfile;
  private localVisualSig = '';
  private localRoot = new THREE.Group();
  private localHandle: SkinnedCharacterHandle | null = null;
  private localHeldProp: THREE.Group | null = null;
  private localHeldItemRendered: HeldItemType = 'none';
  private localShadowMesh: THREE.Mesh;
  private localSprite: THREE.Sprite;
  private localSpriteSig = '';
  private localX = 0;
  private localZ = 29;
  private localYaw = Math.PI;
  private localAction: CharacterAnimAction = 'idle';
  private localTimedAction: CharacterAnimAction | null = null;
  private localTimedUntil = 0;
  private localPostureAction: 'sit' | 'lie' | 'sleep' | null = null;
  private localChatText = '';
  private localChatExpiresAt = 0;
  private sprintToggle = false;
  private jumpOffsetY = 0;
  private jumpVelY = 0;

  // Camera follow / orbit / POV state
  private cameraMode: 'follow' | 'pov' = 'follow';
  private camYaw = Math.PI;
  private camPitch = -0.22;
  private camDist = 5.4;
  private lookVec = new THREE.Vector3(0, 1.3, 29);

  // Remote multiplayer peers
  private peers = new Map<string, RemotePeerInstance>();
  private shadowGeo = new THREE.CircleGeometry(0.36, 12);
  private shadowMat: THREE.MeshBasicMaterial;
  private maxVisiblePeerRigs: number;
  private lastReportedVisibleCount = -1;

  // Input listeners & loop
  private keys: Record<string, boolean> = {};
  private dragPointerId: number | null = null;
  private dragLastX = 0;
  private dragLastY = 0;
  private rafId = 0;
  private disposed = false;
  private prevTimeMs = performance.now();
  private elapsedSec = 0;
  private lastEmitTransformMs = 0;
  private lastEmittedX = 0;
  private lastEmittedZ = 0;
  private lastEmittedYaw = 0;
  private lastEmittedAction: CharacterAnimAction = 'idle';
  private lastNearbyUid: string | null = null;
  private nearbyBuilding: SyncWorldBuilding | null = null;
  private peerPoolAccum = 0;

  constructor(
    container: HTMLElement,
    initialProfile: VisitLocalProfile,
    callbacks: VisitSceneCallbacks = {},
  ) {
    this.container = container;
    this.localProfile = initialProfile;
    this.callbacks = callbacks;
    this.isMobile = isMobileOrTabletDevice();
    this.maxVisiblePeerRigs = this.isMobile ? 28 : 42;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isMobile,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.25 : 1.75),
    );
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );
    this.renderer.shadowMap.enabled = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.scene.background = this.skyColor;
    this.fog = new THREE.Fog('#93c5fd', 46, 175);
    this.scene.fog = this.fog;

    const cw = container.clientWidth || window.innerWidth;
    const ch = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(52, cw / ch, 0.25, 240);
    this.camera.position.set(0, 4.2, 34);

    // Lightweight dual-light rig (no shadows)
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x334155, 0.92);
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    this.sunLight.position.set(42, 68, 36);
    this.scene.add(this.sunLight);

    // Ground & perimeter
    const tex = getProceduralTextures();
    const lawnMat = new THREE.MeshStandardMaterial({
      map: tex.grassMap,
      roughness: 0.95,
      metalness: 0.0,
    });
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(164, 164), lawnMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(0, 0, -10);
    this.scene.add(lawn);

    const outerGround = new THREE.Mesh(
      new THREE.RingGeometry(82, 195, 32),
      new THREE.MeshBasicMaterial({ color: 0x1e293b, side: THREE.DoubleSide }),
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.set(0, -0.02, -10);
    this.scene.add(outerGround);

    // Shared Path Geometries & Materials
    this.sharedCurbGeo = new THREE.BoxGeometry(4.02, 0.09, 4.02);
    this.sharedSlabGeo = new THREE.BoxGeometry(3.74, 0.095, 3.74);
    this.sharedCurbMats = {
      stone: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.88 }),
    };
    this.sharedPathMats = {
      stone: new THREE.MeshStandardMaterial({ map: tex.stonePathMap, roughness: 0.92 }),
      brick: new THREE.MeshStandardMaterial({ map: tex.brickPathMap, roughness: 0.92 }),
      wood: new THREE.MeshStandardMaterial({ map: tex.woodPathMap, roughness: 0.9 }),
    };
    this.scene.add(this.pathGroup);

    // Contact shadow material
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: tex.contactShadowMap,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    // Local Player Group
    this.localShadowMesh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.localShadowMesh.rotation.x = -Math.PI / 2;
    this.localShadowMesh.position.y = 0.03;
    this.localRoot.add(this.localShadowMesh);

    this.localSprite = createNameplateSprite(initialProfile.displayName, '', true);
    this.localSprite.position.set(0, 2.28, 0);
    this.localRoot.add(this.localSprite);

    this.rebuildLocalCharacterRig();
    this.localRoot.position.set(this.localX, 0, this.localZ);
    this.localRoot.rotation.y = this.localYaw;
    this.scene.add(this.localRoot);

    this.applyAtmosphere();
    this.attachEvents();
    this.prevTimeMs = performance.now();
    this.animate();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost?.();
  };

  private handleContextRestored = () => {
    this.callbacks.onContextRestored?.();
  };

  private attachEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private detachEvents() {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private onResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    this.keys[e.code] = true;
    if (e.code === 'Space') {
      e.preventDefault();
      this.triggerJump();
    } else if (e.code === 'KeyE') {
      if (this.nearbyBuilding && this.nearbyBuilding.isOpen) {
        this.callbacks.onInteractBuilding?.(this.nearbyBuilding);
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys[e.code] = false;
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.dragPointerId !== null) return;
    this.dragPointerId = e.pointerId;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.dragPointerId !== e.pointerId) return;
    const dx = e.clientX - this.dragLastX;
    const dy = e.clientY - this.dragLastY;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
    this.camYaw -= dx * 0.0068;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch - dy * 0.0052, -0.78, 0.35);
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.dragPointerId === e.pointerId) {
      this.dragPointerId = null;
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.0045, 2.5, 11.5);
  };

  public setLocalPosition(x: number, z: number, yaw: number) {
    this.localX = THREE.MathUtils.clamp(x, -77, 77);
    this.localZ = THREE.MathUtils.clamp(z, -77, 55);
    this.localYaw = yaw;
    this.camYaw = yaw;
    this.localRoot.position.set(this.localX, 0, this.localZ);
    this.localRoot.rotation.y = this.localYaw;
  }

  public setCameraMode(mode: 'follow' | 'pov') {
    this.cameraMode = mode;
    if (this.localHandle) {
      this.localHandle.group.visible = mode !== 'pov';
    }
    this.localSprite.visible = mode !== 'pov';
  }

  public setSprint(sprint: boolean) {
    this.sprintToggle = sprint;
  }

  public setLocalChat(text: string) {
    this.localChatText = text.trim().slice(0, 80);
    this.localChatExpiresAt = Date.now() + 6500;
    this.refreshLocalNameplate(true);
    this.triggerLocalTimedAction('talk', 1.8);
  }

  public triggerJump() {
    if (this.jumpOffsetY <= 0.02) {
      this.jumpVelY = 4.6;
      this.triggerLocalTimedAction('jump', 0.9);
    }
  }

  private triggerLocalTimedAction(act: CharacterAnimAction, durationSec: number) {
    this.localPostureAction = null;
    this.localTimedAction = act;
    this.localTimedUntil = performance.now() + durationSec * 1000;
  }

  public triggerLocalAction(action: NpcActionKind | CharacterAnimAction, heldItemOverride?: HeldItemType) {
    if (action === 'run') {
      this.sprintToggle = !this.sprintToggle;
      return;
    }
    if (action === 'sit' || action === 'lie' || action === 'sleep') {
      this.localPostureAction = this.localPostureAction === action ? null : action;
      this.localTimedAction = null;
      return;
    }
    if (action === 'jump') {
      this.triggerJump();
      return;
    }
    if (action === 'pickup') {
      this.triggerLocalTimedAction('pickup', 1.25);
      return;
    }
    if (action === 'hold_item') {
      const cur = this.localProfile.heldItem;
      const next =
        heldItemOverride ?? HELD_CYCLE[(HELD_CYCLE.indexOf(cur) + 1) % HELD_CYCLE.length];
      this.localProfile = { ...this.localProfile, heldItem: next };
      this.triggerLocalTimedAction(next === 'camera' ? 'take_photo' : 'talk', 1.1);
      return;
    }
    this.triggerLocalTimedAction(action as CharacterAnimAction, 2.2);
  }

  public setLocalProfile(profile: VisitLocalProfile) {
    this.localProfile = profile;
    this.rebuildLocalCharacterRig();
    this.refreshLocalNameplate(true);
  }

  private refreshLocalNameplate(force = false) {
    const activeChat =
      this.localChatText && Date.now() < this.localChatExpiresAt ? this.localChatText : '';
    const sig = `${this.localProfile.displayName}|${activeChat}`;
    if (!force && sig === this.localSpriteSig) return;
    this.localSpriteSig = sig;
    updateNameplateSprite(this.localSprite, this.localProfile.displayName, activeChat, true);
  }

  private computeProfileVisualSig(p: {
    gender: GenderType;
    ageGroup: AgeGroup;
    shirtColor: number;
    pantsColor: number;
    hairColor: number;
    skinColor: number;
    bodyBuild: BodyBuildType;
    outfitStyle: OutfitStyle;
    wearableAccessories: WearableAccessoryId[];
    hasHat: boolean;
    hatColor: number;
    customAvatarUrl: string | null;
    viewerKey: string;
  }): string {
    return `${p.gender}|${p.ageGroup}|${p.shirtColor}|${p.pantsColor}|${p.hairColor}|${p.skinColor}|${p.bodyBuild}|${p.outfitStyle}|${p.wearableAccessories.join(',')}|${p.hasHat ? 1 : 0}|${p.hatColor}|${p.customAvatarUrl || ''}`;
  }

  private buildCharacterHandleFromProfile(p: {
    viewerKey: string;
    gender: GenderType;
    ageGroup: AgeGroup;
    shirtColor: number;
    pantsColor: number;
    hairColor: number;
    skinColor: number;
    bodyBuild: BodyBuildType;
    outfitStyle: OutfitStyle;
    wearableAccessories: WearableAccessoryId[];
    hasHat: boolean;
    hatColor: number;
    customAvatarUrl: string | null;
  }): SkinnedCharacterHandle {
    const seed = hashString(p.viewerKey);
    const presetId = pickCharacterPresetId(p.gender, p.ageGroup, seed);
    const colors: CharacterColors = {
      skin: p.skinColor || SKIN_TONE_PRESETS[1].color,
      shirt: p.shirtColor,
      pants: p.pantsColor,
      hair: p.hairColor,
      hat: p.hasHat ? p.hatColor : undefined,
      explicitAppearance: true,
      bodyBuild: p.bodyBuild,
      outfitStyle: p.outfitStyle,
      wearableAccessories: p.wearableAccessories,
    };
    const buildCfg = BODY_BUILD_PRESETS[p.bodyBuild] ?? BODY_BUILD_PRESETS.normal;
    if (p.customAvatarUrl) {
      return createCustomGlbCharacterHandle(
        p.customAvatarUrl,
        1.68 * buildCfg.heightScale,
        false,
        presetId,
        colors,
      );
    }
    return createSkinnedCharacter(presetId, colors, false);
  }

  private rebuildLocalCharacterRig() {
    const sig = this.computeProfileVisualSig(this.localProfile);
    if (sig === this.localVisualSig && this.localHandle) return;
    this.localVisualSig = sig;
    if (this.localHandle) {
      this.localRoot.remove(this.localHandle.group);
      this.localHandle.dispose();
    }
    this.localHandle = this.buildCharacterHandleFromProfile(this.localProfile);
    this.localHandle.group.visible = this.cameraMode !== 'pov';
    this.localRoot.add(this.localHandle.group);
    if (this.localHeldProp) {
      this.localHeldProp.removeFromParent();
      this.localHeldProp = null;
      this.localHeldItemRendered = 'none';
    }
  }

  public setWorld(world: SyncWorldState) {
    this.worldWeather = world.weather;
    this.worldTimeOfDay = world.timeOfDay;
    this.worldBuildings = world.buildings;
    this.buildingDataMap.clear();
    const activeUids = new Set<string>();

    for (let i = 0; i < world.buildings.length; i++) {
      const b = world.buildings[i];
      activeUids.add(b.uid);
      this.buildingDataMap.set(b.uid, b);

      const existing = this.buildingHandles.get(b.uid);
      if (!existing) {
        const handle = buildProceduralBuilding(toPlacedBuildingStub(b), true);
        this.scene.add(handle.group);
        this.buildingHandles.set(b.uid, handle);
      } else if (existing.level !== b.level) {
        this.scene.remove(existing.group);
        existing.dispose();
        const rebuilt = buildProceduralBuilding(toPlacedBuildingStub(b), true);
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

    for (const [bUid, handle] of this.buildingHandles.entries()) {
      if (!activeUids.has(bUid)) {
        this.scene.remove(handle.group);
        handle.dispose();
        this.buildingHandles.delete(bUid);
      }
    }

    // Sync paths incrementally
    const pathKeys = new Set(world.paths.map((p) => p.key));
    for (const [k, grp] of this.pathMeshes.entries()) {
      if (!pathKeys.has(k)) {
        this.pathGroup.remove(grp);
        this.pathMeshes.delete(k);
        this.pathStyleByKey.delete(k);
      }
    }
    for (let i = 0; i < world.paths.length; i++) {
      const p = world.paths[i];
      const existing = this.pathMeshes.get(p.key);
      if (!existing) {
        const tile = new THREE.Group();
        tile.position.set(p.x, 0, p.z);
        const curb = new THREE.Mesh(
          this.sharedCurbGeo,
          p.style === 'wood' ? this.sharedCurbMats.wood : this.sharedCurbMats.stone,
        );
        curb.position.y = 0.045;
        const slab = new THREE.Mesh(this.sharedSlabGeo, this.sharedPathMats[p.style]);
        slab.position.y = 0.07;
        tile.add(curb, slab);
        this.pathGroup.add(tile);
        this.pathMeshes.set(p.key, tile);
        this.pathStyleByKey.set(p.key, p.style);
      } else if (this.pathStyleByKey.get(p.key) !== p.style) {
        const curb = existing.children[0] as THREE.Mesh;
        const slab = existing.children[1] as THREE.Mesh;
        if (curb) curb.material = p.style === 'wood' ? this.sharedCurbMats.wood : this.sharedCurbMats.stone;
        if (slab) slab.material = this.sharedPathMats[p.style];
        this.pathStyleByKey.set(p.key, p.style);
      }
    }

    this.applyAtmosphere();
  }

  private applyAtmosphere() {
    const h = this.worldTimeOfDay;
    const sunElev = Math.sin(((h - 6) / 12) * Math.PI);
    const dayFactor = THREE.MathUtils.clamp((sunElev + 0.25) / 1.1, 0, 1);

    const weatherDim =
      this.worldWeather === 'rain' ? 0.62 : this.worldWeather === 'fog' ? 0.72 : this.worldWeather === 'cloudy' ? 0.8 : 1.0;

    const daySky = new THREE.Color('#87ceeb');
    const nightSky = new THREE.Color('#0f172a');
    const fogTint =
      this.worldWeather === 'rain'
        ? new THREE.Color('#475569')
        : this.worldWeather === 'fog'
          ? new THREE.Color('#cbd5e1')
          : null;

    this.skyColor.copy(nightSky).lerp(daySky, dayFactor);
    if (fogTint) this.skyColor.lerp(fogTint, 0.55);
    this.scene.background = this.skyColor;
    this.fog.color.copy(this.skyColor);
    this.fog.near = this.worldWeather === 'fog' ? 18 : this.worldWeather === 'rain' ? 28 : 48;
    this.fog.far = this.worldWeather === 'fog' ? 92 : this.worldWeather === 'rain' ? 130 : 185;

    this.hemiLight.intensity = (0.35 + dayFactor * 0.65) * weatherDim;
    this.sunLight.intensity = (0.25 + dayFactor * 1.2) * weatherDim;
    const sunAngle = ((h - 6) / 12) * Math.PI;
    this.sunLight.position.set(
      Math.cos(sunAngle) * 60,
      Math.max(12, Math.sin(sunAngle) * 68),
      36,
    );
  }

  private decodeEnterTuple(t: PeerEnterTuple): RemotePeerState {
    const wearableStr = t[19] || '';
    return {
      viewerKey: t[0],
      displayName: t[1],
      gender: t[2] === 1 ? 'female' : 'male',
      ageGroup: AGE_GROUPS[t[3]] ?? 'adult',
      shirtColor: t[4],
      pantsColor: t[5],
      hairColor: t[6],
      skinColor: t[7],
      bodyBuild: t[8],
      outfitStyle: t[9],
      hasHat: t[10] === 1,
      hatColor: t[11],
      customAvatarUrl: t[12] ? t[12] : null,
      heldItem: t[13],
      petSpecies: t[14],
      x: t[15] / 100,
      z: t[16] / 100,
      yaw: t[17] / 100,
      action: t[18],
      wearableAccessories: wearableStr
        ? (wearableStr.split(',').filter(Boolean) as WearableAccessoryId[])
        : [],
      chatText: t[20] || '',
      chatExpiresAt: t[20] ? Date.now() + 6500 : 0,
    };
  }

  public applySpatialSync(packet: SpatialSyncPacket) {
    if (packet.l) {
      for (let i = 0; i < packet.l.length; i++) {
        this.removeRemotePeer(packet.l[i]);
      }
    }
    if (packet.e) {
      for (let i = 0; i < packet.e.length; i++) {
        const state = this.decodeEnterTuple(packet.e[i]);
        this.upsertRemotePeer(state, false);
      }
    }
    if (packet.u) {
      for (let i = 0; i < packet.u.length; i++) {
        const u = packet.u[i];
        const inst = this.peers.get(u[0]);
        if (!inst) continue;
        inst.targetX = u[1] / 100;
        inst.targetZ = u[2] / 100;
        inst.targetYaw = u[3] / 100;
        inst.data.action = u[4];
      }
    }
  }

  public applyPeerMeta(tuple: PeerEnterTuple) {
    const state = this.decodeEnterTuple(tuple);
    this.upsertRemotePeer(state, true);
  }

  private upsertRemotePeer(state: RemotePeerState, preservePosIfExisting: boolean) {
    const existing = this.peers.get(state.viewerKey);
    if (existing) {
      const oldChat = existing.data.chatText;
      const oldExp = existing.data.chatExpiresAt;
      existing.data = {
        ...state,
        chatText: state.chatText || (oldExp && oldExp > Date.now() ? oldChat : ''),
        chatExpiresAt: state.chatText ? Date.now() + 6500 : oldExp,
      };
      if (!preservePosIfExisting) {
        existing.targetX = state.x;
        existing.targetZ = state.z;
        existing.targetYaw = state.yaw;
      }
      const nextSig = this.computeProfileVisualSig(state);
      if (nextSig !== existing.visualSig) {
        existing.visualSig = nextSig;
        if (existing.handle) {
          existing.root.remove(existing.handle.group);
          existing.handle.dispose();
          existing.handle = null;
        }
        if (existing.heldProp) {
          existing.heldProp.removeFromParent();
          existing.heldProp = null;
          existing.heldItemRendered = 'none';
        }
      }
      return;
    }

    const root = new THREE.Group();
    root.position.set(state.x, 0, state.z);
    root.rotation.y = state.yaw;
    const shadowMesh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.03;
    root.add(shadowMesh);
    this.scene.add(root);

    this.peers.set(state.viewerKey, {
      data: state,
      curX: state.x,
      curZ: state.z,
      curYaw: state.yaw,
      targetX: state.x,
      targetZ: state.z,
      targetYaw: state.yaw,
      visualSig: this.computeProfileVisualSig(state),
      heldItemRendered: 'none',
      root,
      handle: null,
      heldProp: null,
      shadowMesh,
      nameSprite: null,
      lastNameSig: '',
      lastDistSq: 0,
    });
  }

  private removeRemotePeer(viewerKey: string) {
    const inst = this.peers.get(viewerKey);
    if (!inst) return;
    this.scene.remove(inst.root);
    if (inst.handle) inst.handle.dispose();
    if (inst.heldProp) inst.heldProp.removeFromParent();
    disposeNameplateSprite(inst.nameSprite);
    this.peers.delete(viewerKey);
  }

  private animate = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.prevTimeMs) / 1000));
    this.prevTimeMs = nowMs;
    this.elapsedSec += dt;

    // 1. Update Local Player Movement (WASD / Arrows / Touch Joystick)
    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

    const fwdInput =
      (isTyping
        ? 0
        : (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
          (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0)) + inputBridge.joystickMove.y;
    const strafeInput =
      (isTyping
        ? 0
        : (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
          (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0)) + inputBridge.joystickMove.x;

    const mag = Math.hypot(fwdInput, strafeInput);
    const isMoving = mag > 0.08;
    const sprinting =
      !isTyping &&
      (Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']) ||
        this.sprintToggle ||
        inputBridge.joystickRun);

    if (isMoving) {
      this.localPostureAction = null;
      const fwdX = Math.sin(this.camYaw);
      const fwdZ = Math.cos(this.camYaw);
      const rightX = -Math.cos(this.camYaw);
      const rightZ = Math.sin(this.camYaw);
      const moveDirX = (fwdX * fwdInput + rightX * strafeInput) / Math.max(1, mag);
      const moveDirZ = (fwdZ * fwdInput + rightZ * strafeInput) / Math.max(1, mag);
      const speed = sprinting ? 6.8 : 3.6;
      const stepDist = speed * dt * Math.min(1, mag);

      const resolved = resolveBuildingSlideMove(
        this.localX,
        this.localZ,
        moveDirX * stepDist,
        moveDirZ * stepDist,
        this.worldBuildings,
      );
      this.localX = resolved.x;
      this.localZ = resolved.z;

      const targetYaw = Math.atan2(moveDirX, moveDirZ);
      this.localYaw += wrapAngleDelta(targetYaw, this.localYaw) * Math.min(1, dt * 14);
    }

    // Jump vertical arc
    if (this.jumpVelY !== 0 || this.jumpOffsetY > 0) {
      this.jumpOffsetY += this.jumpVelY * dt;
      this.jumpVelY -= 15.5 * dt;
      if (this.jumpOffsetY <= 0) {
        this.jumpOffsetY = 0;
        this.jumpVelY = 0;
      }
    }

    // Determine active animation action
    if (this.localTimedAction && nowMs >= this.localTimedUntil) {
      this.localTimedAction = null;
    }
    let nextAct: CharacterAnimAction = 'idle';
    if (this.jumpOffsetY > 0.04) {
      nextAct = 'jump';
    } else if (this.localTimedAction) {
      nextAct = this.localTimedAction;
    } else if (isMoving) {
      nextAct = sprinting ? 'run' : 'walk';
    } else if (this.localPostureAction) {
      nextAct = this.localPostureAction;
    }
    this.localAction = nextAct;

    this.localRoot.position.set(this.localX, this.jumpOffsetY, this.localZ);
    this.localRoot.rotation.y = this.localYaw;
    this.localShadowMesh.position.y = 0.03 - this.jumpOffsetY;
    this.localShadowMesh.scale.setScalar(Math.max(0.55, 1 - this.jumpOffsetY * 0.45));

    if (this.localHandle) {
      this.localHandle.setAction(nextAct, nextAct === 'run' ? 1.25 : 1);
      this.localHandle.update(dt);
      if (this.localProfile.heldItem !== this.localHeldItemRendered) {
        if (this.localHeldProp) {
          this.localHeldProp.removeFromParent();
          this.localHeldProp = null;
        }
        if (this.localProfile.heldItem !== 'none') {
          this.localHeldProp = createHeldPropGroup(this.localProfile.heldItem);
        }
        this.localHeldItemRendered = this.localProfile.heldItem;
      }
      if (this.localHeldProp && this.localProfile.heldItem !== 'none') {
        applyHeldItemToCharacter(
          this.localHandle,
          this.localHeldProp,
          nextAct,
          this.localProfile.heldItem,
        );
      }
    }
    this.refreshLocalNameplate(false);

    // 2. Nearby Attraction Detection
    const near = findNearbyInteractableBuilding(this.localX, this.localZ, this.worldBuildings);
    const nearUid = near ? near.uid : null;
    if (nearUid !== this.lastNearbyUid) {
      this.lastNearbyUid = nearUid;
      this.nearbyBuilding = near;
      this.callbacks.onNearbyBuildingChange?.(near);
    }

    // 3. Emit Local Transform (~12 Hz when moved/changed, or 2s heartbeat)
    if (this.callbacks.onLocalTransform) {
      const movedDelta = Math.hypot(this.localX - this.lastEmittedX, this.localZ - this.lastEmittedZ);
      const yawDelta = Math.abs(wrapAngleDelta(this.localYaw, this.lastEmittedYaw));
      const actChanged = this.localAction !== this.lastEmittedAction;
      const elapsedEmit = nowMs - this.lastEmitTransformMs;
      if (
        (elapsedEmit >= 83 && (movedDelta > 0.025 || yawDelta > 0.04 || actChanged)) ||
        elapsedEmit >= 2000
      ) {
        this.lastEmitTransformMs = nowMs;
        this.lastEmittedX = this.localX;
        this.lastEmittedZ = this.localZ;
        this.lastEmittedYaw = this.localYaw;
        this.lastEmittedAction = this.localAction;
        this.callbacks.onLocalTransform(
          this.localX,
          this.localZ,
          this.localYaw,
          this.localAction,
        );
      }
    }

    // 4. Update Camera (Follow or 1st-Person POV)
    if (this.cameraMode === 'pov') {
      const eyeY = 1.62 + this.jumpOffsetY;
      this.camera.position.set(
        this.localX + Math.sin(this.camYaw) * 0.14,
        eyeY,
        this.localZ + Math.cos(this.camYaw) * 0.14,
      );
      const cosP = Math.cos(this.camPitch);
      this.lookVec.set(
        this.camera.position.x + Math.sin(this.camYaw) * cosP * 14,
        eyeY + Math.sin(this.camPitch) * 14,
        this.camera.position.z + Math.cos(this.camYaw) * cosP * 14,
      );
      this.camera.lookAt(this.lookVec);
    } else {
      const cosP = Math.cos(this.camPitch);
      const camH = 1.65 - Math.sin(this.camPitch) * this.camDist * 0.72;
      const desiredX = this.localX - Math.sin(this.camYaw) * this.camDist * cosP;
      const desiredY = Math.max(0.95, this.jumpOffsetY + camH);
      const desiredZ = this.localZ - Math.cos(this.camYaw) * this.camDist * cosP;
      this.camera.position.lerp(
        new THREE.Vector3(desiredX, desiredY, desiredZ),
        Math.min(1, dt * 16),
      );
      this.lookVec.lerp(
        new THREE.Vector3(
          this.localX + Math.sin(this.camYaw) * 1.4,
          1.32 + this.jumpOffsetY,
          this.localZ + Math.cos(this.camYaw) * 1.4,
        ),
        Math.min(1, dt * 18),
      );
      this.camera.lookAt(this.lookVec);
    }

    // 5. Distance-Culled Building Animations (rides spinning/moving only within 58m)
    const isNight = this.worldTimeOfDay < 6 || this.worldTimeOfDay >= 18.5;
    for (const [bUid, handle] of this.buildingHandles.entries()) {
      const b = this.buildingDataMap.get(bUid);
      if (!b) continue;
      const dx = b.x - this.localX;
      const dz = b.z - this.localZ;
      if (dx * dx + dz * dz <= 58 * 58) {
        handle.animate(this.elapsedSec, dt, isNight, false, false);
      }
    }

    // 6. Remote Multiplayer Peers Interpolation & Distance-Sorted Rig Budget
    const nowWall = Date.now();
    this.peerPoolAccum += dt;
    const runPoolPass = this.peerPoolAccum >= 0.25;
    if (runPoolPass) this.peerPoolAccum = 0;

    if (runPoolPass) {
      const sorted: RemotePeerInstance[] = [];
      for (const inst of this.peers.values()) {
        const dx = inst.targetX - this.localX;
        const dz = inst.targetZ - this.localZ;
        inst.lastDistSq = dx * dx + dz * dz;
        sorted.push(inst);
      }
      sorted.sort((a, b) => a.lastDistSq - b.lastDistSq);

      const rigMaxDistSq = 46 * 46;
      let activeVisible = 0;
      for (let i = 0; i < sorted.length; i++) {
        const inst = sorted[i];
        const allowRig = i < this.maxVisiblePeerRigs && inst.lastDistSq <= rigMaxDistSq;
        inst.root.visible = allowRig;
        if (allowRig) {
          activeVisible += 1;
          if (!inst.handle) {
            inst.handle = this.buildCharacterHandleFromProfile(inst.data);
            inst.root.add(inst.handle.group);
          }
          if (!inst.nameSprite) {
            inst.nameSprite = createNameplateSprite(inst.data.displayName, '', false);
            inst.nameSprite.position.set(0, 2.28, 0);
            inst.root.add(inst.nameSprite);
            inst.lastNameSig = '';
          }
        } else if (inst.handle && inst.lastDistSq > 58 * 58) {
          // Recycle far peer rigs cleanly to preserve mobile memory
          inst.root.remove(inst.handle.group);
          inst.handle.dispose();
          inst.handle = null;
          if (inst.heldProp) {
            inst.heldProp.removeFromParent();
            inst.heldProp = null;
            inst.heldItemRendered = 'none';
          }
        }
      }
      if (activeVisible !== this.lastReportedVisibleCount) {
        this.lastReportedVisibleCount = activeVisible;
        this.callbacks.onVisiblePeerCountChange?.(activeVisible);
      }
    }

    const lerpAlpha = Math.min(1, dt * 11);
    for (const inst of this.peers.values()) {
      inst.curX += (inst.targetX - inst.curX) * lerpAlpha;
      inst.curZ += (inst.targetZ - inst.curZ) * lerpAlpha;
      inst.curYaw += wrapAngleDelta(inst.targetYaw, inst.curYaw) * lerpAlpha;
      if (!inst.root.visible) continue;

      inst.root.position.set(inst.curX, 0, inst.curZ);
      inst.root.rotation.y = inst.curYaw;

      if (inst.handle) {
        const moveRemaining = Math.hypot(inst.targetX - inst.curX, inst.targetZ - inst.curZ);
        const effAction: CharacterAnimAction =
          inst.data.action === 'idle' && moveRemaining > 0.16 ? 'walk' : inst.data.action;
        inst.handle.setAction(effAction, effAction === 'run' ? 1.25 : 1);
        inst.handle.update(dt);
        if (inst.data.heldItem !== inst.heldItemRendered) {
          if (inst.heldProp) {
            inst.heldProp.removeFromParent();
            inst.heldProp = null;
          }
          if (inst.data.heldItem !== 'none') {
            inst.heldProp = createHeldPropGroup(inst.data.heldItem);
          }
          inst.heldItemRendered = inst.data.heldItem;
        }
        if (inst.heldProp && inst.data.heldItem !== 'none') {
          applyHeldItemToCharacter(inst.handle, inst.heldProp, effAction, inst.data.heldItem);
        }
      }

      if (inst.nameSprite) {
        const chatActive =
          inst.data.chatText && inst.data.chatExpiresAt && nowWall < inst.data.chatExpiresAt
            ? inst.data.chatText
            : '';
        const nameSig = `${inst.data.displayName}|${chatActive}`;
        if (nameSig !== inst.lastNameSig) {
          inst.lastNameSig = nameSig;
          updateNameplateSprite(inst.nameSprite, inst.data.displayName, chatActive, false);
        }
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.detachEvents();

    for (const handle of this.buildingHandles.values()) {
      this.scene.remove(handle.group);
      handle.dispose();
    }
    this.buildingHandles.clear();

    for (const inst of this.peers.values()) {
      this.scene.remove(inst.root);
      if (inst.handle) inst.handle.dispose();
      if (inst.heldProp) inst.heldProp.removeFromParent();
      disposeNameplateSprite(inst.nameSprite);
    }
    this.peers.clear();

    if (this.localHandle) {
      this.localHandle.dispose();
      this.localHandle = null;
    }
    if (this.localHeldProp) {
      this.localHeldProp.removeFromParent();
      this.localHeldProp = null;
    }
    disposeNameplateSprite(this.localSprite);

    this.shadowGeo.dispose();
    this.shadowMat.dispose();
    this.sharedCurbGeo.dispose();
    this.sharedSlabGeo.dispose();
    this.sharedCurbMats.stone.dispose();
    this.sharedCurbMats.wood.dispose();
    this.sharedPathMats.stone.dispose();
    this.sharedPathMats.brick.dispose();
    this.sharedPathMats.wood.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
