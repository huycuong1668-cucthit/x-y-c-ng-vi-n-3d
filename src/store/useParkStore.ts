import { create } from 'zustand';
import {
  AchievementItem,
  AgeGroup,
  AudioSettings,
  BodyBuildType,
  BuildingCategory,
  BuildingDefinition,
  CameraMode,
  CharacterAnimAction,
  CrowdLevel,
  CustomGlbAvatar,
  DailyEconomyRecord,
  FireIncident,
  FireTruckUnit,
  FirefighterUnit,
  FollowCharacterTarget,
  GenderType,
  GraphicsQuality,
  GuestProfile,
  HeatmapMode,
  HeldItemType,
  LandZone,
  LitterSpot,
  LiveViewerProfile,
  MaterialFinish,
  NpcActionKind,
  NpcMood,
  NpcPet,
  NpcVisitor,
  OutfitStyle,
  ParadeMarcherUnit,
  ParadeTransportMode,
  ParkNotification,
  ParkParadeState,
  ParkSnapshot,
  ParkTramUnit,
  PathNode,
  PeerUpdateTuple,
  PetChoice,
  PetSpecies,
  PickpocketThief,
  PlacedBuilding,
  QuestItem,
  SocialGroup,
  StaffMember,
  StaffRole,
  ToolMode,
  UndoAction,
  WearableAccessoryId,
  WeatherType,
} from '../types/game';
import { pickCharacterPresetId } from '../engine/characters';
import {
  ACCESSORY_CATALOG,
  BODY_BUILD_PRESETS,
  DEFAULT_COSMETIC_PRICES,
  normalizeCosmeticPrices,
  OUTFIT_CATALOG,
} from '../data/cosmetics';
import { buildStarterParkLayout } from '../data/starterPark';
import {
  BUILDING_MAP,
  GRID_SIZE,
  INITIAL_ACHIEVEMENTS,
  INITIAL_LAND_ZONES,
  INITIAL_QUESTS,
  STAFF_ROLE_INFO,
} from '../data/catalog';
import { soundEngine } from '../engine/sound';
import { detectRecommendedQuality } from '../engine/deviceDetect';

const AUDIO_STORAGE_KEY = 'park_empire_3d_audio_v1';
const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 0.78,
  ambience: 0.75,
  rides: 0.72,
  sirens: 0.85,
  ui: 0.7,
};

function loadInitialAudioSettings(): AudioSettings {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(AUDIO_STORAGE_KEY) : null;
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      master: typeof parsed.master === 'number' ? Math.max(0, Math.min(1, parsed.master)) : DEFAULT_AUDIO_SETTINGS.master,
      ambience: typeof parsed.ambience === 'number' ? Math.max(0, Math.min(1, parsed.ambience)) : DEFAULT_AUDIO_SETTINGS.ambience,
      rides: typeof parsed.rides === 'number' ? Math.max(0, Math.min(1, parsed.rides)) : DEFAULT_AUDIO_SETTINGS.rides,
      sirens: typeof parsed.sirens === 'number' ? Math.max(0, Math.min(1, parsed.sirens)) : DEFAULT_AUDIO_SETTINGS.sirens,
      ui: typeof parsed.ui === 'number' ? Math.max(0, Math.min(1, parsed.ui)) : DEFAULT_AUDIO_SETTINGS.ui,
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

let cloudSaveHook: ((snap: ParkSnapshot) => void) | null = null;
export function registerCloudSaveHook(hook: ((snap: ParkSnapshot) => void) | null) {
  cloudSaveHook = hook;
}

const SAVE_STORAGE_KEY = 'park_empire_3d_saves_v1';
const AUTO_SAVE_STORAGE_KEY = 'park_empire_3d_autosave_v1';
const AUTO_SAVE_SLOT = '__autosave__';
export const MAX_NPCS = 240;
export const MAX_PETS = 64;
export const MAX_STAFF = 72;
export const MAX_LITTER = 32;
export const MAX_TRAMS = 3;

const PARKING_BUILDING_IDS = new Set([
  'parking_lot',
  'parking_honda',
  'parking_moto',
  'parking_bus',
  'parking_tour_bus',
]);

const PARADE_MODES: ParadeTransportMode[] = ['march', 'cavalry', 'moto'];

const STAFF_NAMES = [
  'Minh Anh', 'Hoàng Nam', 'Thảo Vy', 'Quốc Bảo', 'Ngọc Linh',
  'Đức Thịnh', 'Phương Nhi', 'Gia Huy', 'Khánh Vân', 'Tuấn Kiệt',
  'Bảo Trâm', 'Hải Đăng', 'Thanh Tùng', 'Lan Hương', 'Văn Hùng',
];

const SHIRT_COLORS = [
  0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899,
  0x8b5cf6, 0x06b6d4, 0xf97316, 0xe2e8f0, 0x84cc16,
];

const PANTS_COLORS = [0x1e293b, 0x334155, 0x1d4ed8, 0x78350f, 0x3f3f46, 0x0f172a];
const HAIR_COLORS = [0x1c1917, 0x451a03, 0x78350f, 0xd97706, 0x92400e, 0x09090b];
const SKIN_COLORS = [0xf7d5b9, 0xf1c27d, 0xe0ac69, 0xc68642, 0xf5cba7];
const BALLOON_COLORS = [0xf43f5e, 0x38bdf8, 0xfacc15, 0xa855f7, 0x22c55e];

const PET_PALETTES: { species: PetSpecies; coat: number; ear: number; scale: number }[] = [
  { species: 'corgi', coat: 0xd97706, ear: 0x92400e, scale: 0.92 },
  { species: 'retriever', coat: 0xf59e0b, ear: 0xb45309, scale: 1.12 },
  { species: 'poodle', coat: 0xf8fafc, ear: 0xe2e8f0, scale: 0.85 },
  { species: 'corgi', coat: 0x78350f, ear: 0x451a03, scale: 0.95 },
];

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

function makeBuilding(
  defId: string,
  x: number,
  z: number,
  rotation = 0,
  overrides: Partial<PlacedBuilding> = {},
): PlacedBuilding {
  const def = BUILDING_MAP.get(defId)!;
  const defaultQueue =
    def.capacity > 0 && def.id !== 'park_bench' && def.id !== 'restroom'
      ? getDefaultMaxQueue(def, overrides.level ?? 1)
      : undefined;
  const defHours = getDefaultOperatingHours(defId, def);
  return {
    uid: uid('b'),
    defId,
    x,
    z,
    rotation,
    scale: 1,
    primaryColor: def.defaultColor,
    accentColor: def.accentColor,
    materialFinish: 'standard',
    level: 1,
    ticketPrice: def.ticketPrice,
    condition: 100,
    totalRevenue: 0,
    visitorsServed: 0,
    queueCount: 0,
    maxQueueLimit: defaultQueue,
    openHour: overrides.openHour ?? defHours.openHour,
    closeHour: overrides.closeHour ?? defHours.closeHour,
    isOpen: true,
    ...overrides,
  };
}

function makePath(gx: number, gz: number, style: 'stone' | 'brick' | 'wood' = 'stone'): PathNode {
  return {
    key: `${gx},${gz}`,
    gx,
    gz,
    x: gx * GRID_SIZE,
    z: gz * GRID_SIZE,
    style,
  };
}

function buildStarterPark() {
  return buildStarterParkLayout();
}

const SENIOR_HAIR_COLORS = [0xe2e8f0, 0xcbd5e1, 0x9ca3af, 0xd6d3d1];

function createNpcVisitor(id: number, overrides: Partial<NpcVisitor> = {}): NpcVisitor {
  const variant = id % 24;
  const ageGroup: AgeGroup =
    variant < 7 ? 'child' : variant < 12 ? 'teen' : variant < 17 ? 'adult' : 'senior';
  const isChild = ageGroup === 'child';
  const isSenior = ageGroup === 'senior';
  const socialGroups: SocialGroup[] = ['family', 'friends', 'solo'];
  const socialGroup: SocialGroup = isChild ? 'family' : socialGroups[id % socialGroups.length];
  const accessories = ['none', 'backpack', 'sunglasses', 'camera', 'sunhat'] as const;
  const accessoryType = accessories[id % accessories.length];

  const adultProfiles: GuestProfile[] = ['thrill_seeker', 'family', 'budget'];
  const guestProfile: GuestProfile =
    isChild
      ? 'child'
      : ageGroup === 'teen'
        ? (id % 2 === 0 ? 'thrill_seeker' : 'friends' === socialGroup ? 'thrill_seeker' : 'family')
        : isSenior
          ? 'family'
          : adultProfiles[id % adultProfiles.length];

  const patience =
    guestProfile === 'child'
      ? 40 + (id * 11) % 35
      : guestProfile === 'thrill_seeker'
        ? 45 + (id * 13) % 45
        : isSenior
          ? 64 + (id * 7) % 30
          : guestProfile === 'family'
            ? 55 + (id * 7) % 35
            : 60 + (id * 9) % 35;
  const thrillPreference =
    guestProfile === 'child'
      ? 35 + (id % 20)
      : guestProfile === 'thrill_seeker'
        ? 82 + (id % 16)
        : isSenior
          ? 38 + (id % 18)
          : guestProfile === 'family'
            ? 55 + (id % 20)
            : 50 + (id % 25);

  const baseHair = isSenior
    ? SENIOR_HAIR_COLORS[id % SENIOR_HAIR_COLORS.length]
    : HAIR_COLORS[(id * 5) % HAIR_COLORS.length];

  return {
    id,
    ageGroup,
    guestProfile,
    socialGroup,
    characterVariant: variant,
    animAction: 'walk',
    animTimer: 0,
    accessoryType,
    patience,
    thrillPreference,
    decisionCooldown: 0,
    x: (Math.random() - 0.5) * 6,
    z: 10 + Math.random() * 22,
    targetX: 0,
    targetZ: 12,
    speed:
      isChild
        ? 2.5 + Math.random() * 0.95
        : ageGroup === 'teen'
          ? 2.45 + Math.random() * 1.05
          : isSenior
            ? 1.55 + Math.random() * 0.55
            : 2.15 + Math.random() * 0.95,
    heading: Math.PI,
    state: 'walking',
    mood: 'happy',
    cash:
      guestProfile === 'budget'
        ? 55 + Math.floor(Math.random() * 65)
        : isChild
          ? 75 + Math.floor(Math.random() * 85)
          : isSenior
            ? 145 + Math.floor(Math.random() * 145)
            : 135 + Math.floor(Math.random() * 165),
    satisfaction: 74 + Math.random() * 14,
    hunger: Math.random() * 30,
    thirst: Math.random() * 30,
    energy: isChild ? 85 + Math.random() * 15 : isSenior ? 68 + Math.random() * 20 : 75 + Math.random() * 25,
    bladder: Math.random() * 25,
    hygiene: Math.random() * 20,
    isFainted: false,
    faintedReason: null,
    isYieldingVehicle: false,
    favoriteCategory: isChild
      ? (['rides', 'entertainment'] as BuildingCategory[])[id % 2]
      : isSenior
        ? (['entertainment', 'services', 'rides'] as BuildingCategory[])[id % 3]
        : guestProfile === 'thrill_seeker'
          ? 'rides'
          : guestProfile === 'family'
            ? (['entertainment', 'rides'] as BuildingCategory[])[id % 2]
            : (['rides', 'entertainment', 'services'] as BuildingCategory[])[id % 3],
    targetBuildingUid: null,
    stateTimer: 1 + Math.random() * 2,
    shirtColor: SHIRT_COLORS[id % SHIRT_COLORS.length],
    pantsColor: PANTS_COLORS[(id * 3) % PANTS_COLORS.length],
    skinColor: SKIN_COLORS[id % SKIN_COLORS.length],
    hairColor: baseHair,
    hasHat: isChild
      ? id % 2 === 0
      : isSenior
        ? id % 2 === 0 || accessoryType === 'sunhat'
        : accessoryType === 'sunhat' || id % 5 === 0,
    hatColor: SHIRT_COLORS[(id + 4) % SHIRT_COLORS.length],
    hasBalloon: isChild && id % 3 !== 0,
    balloonColor: BALLOON_COLORS[id % BALLOON_COLORS.length],
    walkPhase: Math.random() * Math.PI * 2,
    hasUmbrella: false,
    ...overrides,
  };
}

function hydrateStaffMember(m: StaffMember, index: number): StaffMember {
  const spawnX = m.x ?? ((index % 3) - 1) * 2.5;
  const spawnZ = m.z ?? (26 + (index % 4) * 1.8);
  return {
    ...m,
    assignedZoneId: m.assignedZoneId ?? 'all',
    assignedBuildingUid: m.assignedBuildingUid ?? null,
    taskState: m.taskState ?? 'patrolling',
    currentTask: m.currentTask ?? 'Sẵn sàng nhận nhiệm vụ',
    x: spawnX,
    z: spawnZ,
    targetX: m.targetX ?? spawnX,
    targetZ: m.targetZ ?? spawnZ,
    targetUid: m.targetUid ?? null,
    heading: m.heading ?? 0,
    walkPhase: m.walkPhase ?? index * 1.1,
    workTimer: m.workTimer ?? 0,
    skinColor: m.skinColor ?? SKIN_COLORS[index % SKIN_COLORS.length],
    hairColor: m.hairColor ?? HAIR_COLORS[(index * 3) % HAIR_COLORS.length],
  };
}

function getAttractionSellerSpot(b: PlacedBuilding): { x: number; z: number; heading: number } {
  const d = BUILDING_MAP.get(b.defId);
  const dist = d ? (d.size[1] * b.scale) * 0.5 + 1.15 : 3.0;
  const ex = b.x + Math.sin(b.rotation) * dist;
  const ez = b.z + Math.cos(b.rotation) * dist;
  return {
    x: ex + Math.cos(b.rotation) * 1.42,
    z: ez - Math.sin(b.rotation) * 1.42,
    heading: b.rotation,
  };
}

function reconcileAttractionTicketSellers(
  buildings: PlacedBuilding[],
  staff: StaffMember[],
): StaffMember[] {
  const attractions = buildings.filter((b) => {
    const d = BUILDING_MAP.get(b.defId);
    return !!d && (d.category === 'rides' || d.category === 'entertainment');
  });
  const attractionByUid = new Map(attractions.map((b) => [b.uid, b]));
  const gateBuildings = new Set(
    buildings.filter((b) => b.defId === 'main_gate' || b.defId === 'ticket_booth').map((b) => b.uid),
  );

  const coveredAttractionUids = new Set<string>();
  const orphanedSellerIds = new Set<string>();

  for (const m of staff) {
    if (m.role !== 'ticket_seller') continue;
    const assigned = m.assignedBuildingUid;
    if (assigned) {
      if (attractionByUid.has(assigned) && !coveredAttractionUids.has(assigned)) {
        coveredAttractionUids.add(assigned);
      } else if (!gateBuildings.has(assigned)) {
        orphanedSellerIds.add(m.id);
      }
    }
  }

  const missingAttractions = attractions.filter((b) => !coveredAttractionUids.has(b.uid));
  const nextStaff: StaffMember[] = [];
  const reassignQueue = staff.filter((m) => orphanedSellerIds.has(m.id));
  const reclaimedMap = new Map<string, PlacedBuilding>();
  while (reassignQueue.length > 0 && missingAttractions.length > 0) {
    const orphan = reassignQueue.shift()!;
    const targetB = missingAttractions.shift()!;
    reclaimedMap.set(orphan.id, targetB);
    coveredAttractionUids.add(targetB.uid);
  }
  const droppedOrphanIds = new Set(reassignQueue.map((m) => m.id));

  for (let i = 0; i < staff.length; i++) {
    const m = staff[i];
    if (droppedOrphanIds.has(m.id)) continue;
    const reassigned = reclaimedMap.get(m.id);
    if (reassigned) {
      const def = BUILDING_MAP.get(reassigned.defId);
      const spot = getAttractionSellerSpot(reassigned);
      nextStaff.push({
        ...m,
        assignedBuildingUid: reassigned.uid,
        targetUid: reassigned.uid,
        targetX: spot.x,
        targetZ: spot.z,
        waypoints: undefined,
        taskState: 'moving',
        speechText: undefined,
        speechExpiresAt: undefined,
        currentTask: `Di chuyển tới bán vé tại ${def?.name ?? 'Trò chơi'}`,
      });
    } else {
      nextStaff.push(m);
    }
  }

  for (const b of missingAttractions) {
    if (nextStaff.length >= MAX_STAFF) break;
    const def = BUILDING_MAP.get(b.defId);
    const spot = getAttractionSellerSpot(b);
    const idx = nextStaff.length;
    nextStaff.push(
      hydrateStaffMember(
        {
          id: uid('st'),
          name: STAFF_NAMES[(idx + Math.floor(Math.random() * 5)) % STAFF_NAMES.length],
          role: 'ticket_seller',
          salaryPerDay: STAFF_ROLE_INFO.ticket_seller.baseSalary,
          skill: 68 + ((idx * 7) % 24),
          efficiency: 1.0,
          hiredDay: 1,
          assignedZoneId: 'all',
          assignedBuildingUid: b.uid,
          x: spot.x,
          z: spot.z,
          targetX: spot.x,
          targetZ: spot.z,
          targetUid: b.uid,
          heading: spot.heading,
          taskState: 'working',
          workTimer: 0.6,
          currentTask: `Bán vé tại ${def?.name ?? 'Trò chơi'}`,
        },
        idx,
      ),
    );
  }

  return nextStaff;
}

function createPetForOwner(petId: number, owner: NpcVisitor): NpcPet {
  const pal = PET_PALETTES[petId % PET_PALETTES.length];
  return {
    id: petId,
    ownerId: owner.id,
    species: pal.species,
    coatColor: pal.coat,
    earColor: pal.ear,
    collarColor: BALLOON_COLORS[petId % BALLOON_COLORS.length],
    x: owner.x + 0.75,
    z: owner.z + 0.35,
    heading: owner.heading,
    walkPhase: Math.random() * Math.PI * 2,
    tailPhase: Math.random() * Math.PI * 2,
    scale: pal.scale,
  };
}

function createInitialNpcs(): NpcVisitor[] {
  const list: NpcVisitor[] = [];
  for (let i = 0; i < 20; i++) {
    list.push(createNpcVisitor(i + 1));
  }
  return list;
}

function createInitialPets(npcs: NpcVisitor[]): NpcPet[] {
  const pets: NpcPet[] = [];
  let pid = 1;
  for (let i = 0; i < npcs.length; i++) {
    if (npcs[i].ageGroup === 'adult' && i % 2 === 0 && pets.length < 8) {
      pets.push(createPetForOwner(pid++, npcs[i]));
    }
  }
  return pets;
}

export interface ParkState {
  parkName: string;
  money: number;
  xp: number;
  level: number;
  reputation: number; // 0..100
  satisfaction: number; // 0..100
  day: number;
  timeOfDay: number; // 0..24
  gameSpeed: 0 | 1 | 2 | 3;
  weather: WeatherType;
  autoWeather: boolean;
  parkTicketPrice: number;
  marketingBudget: number;

  // Tool & UI state
  toolMode: ToolMode;
  selectedCatalogId: string | null;
  selectedBuildingUid: string | null;
  selectedStaffId: string | null;
  selectedNpcId: number | null;
  activePlayerNpcId: number | null;
  playerHandsFree: boolean;
  isLiveRoomActive: boolean;
  virtualGuestQuota: number;
  followTarget: FollowCharacterTarget | null;
  clipboardDefId: string | null;
  clipboardConfig: Partial<PlacedBuilding> | null;
  gridSnap: boolean;
  buildRotation: number;
  buildScale: number;
  buildColor: string;
  buildFinish: MaterialFinish;
  pathStyle: 'stone' | 'brick' | 'wood';
  cameraMode: CameraMode;
  cameraPanTarget: [number, number] | null;
  rideCameraUid: string | null;
  heatmapMode: HeatmapMode;
  graphicsQuality: GraphicsQuality;
  autoQuality: boolean;
  soundMuted: boolean;
  audioSettings: AudioSettings;

  // World entities
  buildings: PlacedBuilding[];
  paths: PathNode[];
  staff: StaffMember[];
  litterSpots: LitterSpot[];
  pickpockets: PickpocketThief[];
  fires: FireIncident[];
  fireTrucks: FireTruckUnit[];
  firefighters: FirefighterUnit[];
  trams: ParkTramUnit[];
  parade: ParkParadeState | null;
  fireworksActive: boolean;
  fireworksTimer: number;
  zones: LandZone[];
  npcs: NpcVisitor[];
  pets: NpcPet[];
  nextNpcId: number;
  nextPetId: number;

  // Economy & Stats
  todayEconomy: DailyEconomyRecord;
  economyHistory: DailyEconomyRecord[];
  powerSupply: number;
  powerDemand: number;
  waterSupply: number;
  waterDemand: number;

  // Quests & Achievements & Notifications
  quests: QuestItem[];
  achievements: AchievementItem[];
  notifications: ParkNotification[];
  cosmeticPrices: Record<string, number>;

  // Undo/Redo
  undoStack: UndoAction[];
  redoStack: UndoAction[];

  // Actions
  setToolMode: (mode: ToolMode) => void;
  selectCatalogItem: (defId: string | null) => void;
  selectPlacedBuilding: (uid: string | null) => void;
  setGridSnap: (snap: boolean) => void;
  rotateGhost: (delta?: number) => void;
  setBuildScale: (scale: number) => void;
  setBuildColor: (color: string) => void;
  setBuildFinish: (finish: MaterialFinish) => void;
  setPathStyle: (style: 'stone' | 'brick' | 'wood') => void;
  setCameraMode: (mode: CameraMode) => void;
  setRideCameraUid: (uid: string | null) => void;
  setHeatmapMode: (mode: HeatmapMode) => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  setAutoQuality: (auto: boolean) => void;
  panCameraTo: (x: number, z: number) => void;
  clearCameraPan: () => void;
  setGameSpeed: (speed: 0 | 1 | 2 | 3) => void;
  setWeather: (weather: WeatherType) => void;
  setAutoWeather: (auto: boolean) => void;
  setTimeOfDay: (hour: number) => void;
  setParkTicketPrice: (price: number) => void;
  setMarketingBudget: (budget: number) => void;
  toggleMute: () => void;
  setAudioSettings: (patch: Partial<AudioSettings>) => void;

  // Building manipulation
  isPlacementValid: (defId: string, x: number, z: number, scale: number, ignoreUid?: string, rotation?: number) => boolean;
  placeBuilding: (defId: string, x: number, z: number, rotation: number, scale: number) => boolean;
  moveBuilding: (uid: string, x: number, z: number, rotation?: number) => boolean;
  updateBuilding: (uid: string, patch: Partial<PlacedBuilding>, recordUndo?: boolean) => void;
  upgradeBuilding: (uid: string) => boolean;
  repairBuilding: (uid: string) => boolean;
  demolishBuilding: (uid: string) => void;
  copySelectedBuilding: () => void;
  pasteBuilding: () => void;
  addPathTile: (gx: number, gz: number) => boolean;
  removePathTile: (key: string) => void;

  // Land expansion
  unlockZone: (zoneId: string) => boolean;

  // Staff & Characters / POV / Attractions
  selectStaffMember: (id: string | null) => void;
  selectNpcVisitor: (id: number | null) => void;
  triggerNpcAction: (npcId: number, action: NpcActionKind, options?: { heldItem?: HeldItemType }) => void;
  enterPlayerMode: (profile?: Partial<LiveViewerProfile>) => number;
  exitPlayerMode: () => void;
  updatePlayerAppearance: (patch: Partial<LiveViewerProfile>) => void;
  selectOrBuyPlayerCosmetic: (kind: 'outfit' | 'accessory', itemId: OutfitStyle | WearableAccessoryId) => boolean;
  setCosmeticPrice: (itemId: string, price: number) => void;
  setAllCosmeticPrices: (prices: Record<string, number>) => void;
  selectPlayerCustomAvatar: (avatar: CustomGlbAvatar | null) => boolean;
  applyPlayerMove: (dx: number, dz: number, run?: boolean) => void;
  togglePlayerHandsFree: (force?: boolean) => void;
  consumePlayerHeldItem: () => boolean;
  goToNearestNeedVenue: (kind: 'food' | 'restroom' | 'rest') => boolean;
  reviveFaintedPlayer: () => void;
  interactPlayerWithBuilding: (buildingUid: string) => boolean;
  exitPlayerActivity: () => void;
  sendPlayerChat: (text: string) => void;
  sendPlayerGift: (giftName: string, diamonds: number, gameCoinsEarned: number, parkCashEarned: number) => void;
  setFollowTarget: (target: FollowCharacterTarget | null) => void;
  cycleFollowCharacter: () => void;
  hireStaff: (role: StaffRole) => boolean;
  fireStaff: (id: string) => void;
  adjustStaffSalary: (id: string, salary: number) => void;
  assignStaffZone: (id: string, zoneId: string) => void;
  trainStaff: (id: string) => boolean;
  addSightseeingTram: () => boolean;
  launchParade: (modeOverride?: ParadeTransportMode) => boolean;
  toggleFireworks: (force?: boolean) => void;

  // Quests
  claimQuestReward: (questId: string) => void;
  dismissNotification: (id: string) => void;
  pushNotification: (
    title: string,
    message: string,
    type?: 'info' | 'success' | 'warning',
    focusX?: number,
    focusZ?: number,
  ) => void;

  // Undo / Redo
  undo: () => void;
  redo: () => void;

  // Simulation step
  tickSimulation: (dt: number) => void;

  // Live TikTok / Viewer Mode Integration
  setLiveRoomActive: (active: boolean) => void;
  addVirtualGuests: (count: number) => void;
  setVirtualGuestQuota: (quota: number) => void;
  upsertLiveViewer: (profile: LiveViewerProfile) => NpcVisitor | null;
  removeLiveViewer: (viewerKey: string) => void;
  applyLiveViewerMove: (viewerKey: string, dx: number, dz: number, run?: boolean, durationMs?: number) => void;
  syncLiveViewerPositions: (updates: PeerUpdateTuple[]) => void;
  applyLiveViewerCommand: (
    viewerKey: string,
    command: {
      kind: 'ride' | 'emote' | 'chat' | 'gift';
      buildingUid?: string;
      paidAmount?: number;
      emote?: string;
      heldItem?: HeldItemType;
      text?: string;
      giftName?: string;
      diamonds?: number;
      gameCoinsEarned?: number;
      parkCashEarned?: number;
    },
  ) => void;
  syncLiveViewerBalances: (
    updates: { viewerKey: string; coins: number; watchEarnings: number; watchSeconds?: number }[],
  ) => void;

  // Save / Load
  buildSnapshot: (slotName: string) => ParkSnapshot;
  applySnapshot: (snap: ParkSnapshot, label?: string) => boolean;
  saveAutoBackup: () => void;
  saveGame: (slotName: string) => ParkSnapshot;
  loadGame: (slotName: string) => boolean;
  listSaves: () => ParkSnapshot[];
  deleteSave: (slotName: string) => void;
  exportSaveJson: (slotName?: string) => string;
  importSaveJson: (raw: string) => boolean;
  resetPark: () => void;
}

function computeUtilities(buildings: PlacedBuilding[]) {
  let powerSupply = 40; // Base grid connection
  let powerDemand = 0;
  let waterSupply = 30;
  let waterDemand = 0;

  for (const b of buildings) {
    const def = BUILDING_MAP.get(b.defId);
    if (!def || !b.isOpen) continue;
    if (def.powerUsage < 0) powerSupply += Math.abs(def.powerUsage) * (1 + (b.level - 1) * 0.35);
    else powerDemand += def.powerUsage;
    if (def.waterUsage < 0) waterSupply += Math.abs(def.waterUsage) * (1 + (b.level - 1) * 0.35);
    else waterDemand += def.waterUsage;
  }

  return {
    powerSupply: Math.round(powerSupply),
    powerDemand: Math.round(powerDemand),
    waterSupply: Math.round(waterSupply),
    waterDemand: Math.round(waterDemand),
  };
}

function getLevelFromXp(xp: number): number {
  return Math.floor(Math.sqrt(xp / 100)) + 1;
}

function createDefaultToday(day: number): DailyEconomyRecord {
  return {
    day,
    ticketRevenue: 0,
    rideRevenue: 0,
    serviceRevenue: 0,
    staffCost: 0,
    utilityCost: 0,
    maintenanceCost: 0,
    marketingCost: 0,
    constructionCost: 0,
    netProfit: 0,
    visitors: 0,
    satisfaction: 75,
  };
}

function buildTramStops(buildings: PlacedBuilding[], paths: PathNode[]): [number, number][] {
  const candidates: [number, number][] = [
    [0, 29],
    [-8, 12],
    [0, 4],
    [8, 12],
    [0, 20],
  ];
  for (let i = 0; i < buildings.length && candidates.length < 9; i++) {
    const b = buildings[i];
    const d = BUILDING_MAP.get(b.defId);
    if (!d || (d.category !== 'rides' && d.category !== 'entertainment')) continue;
    const dist = Math.max(d.size[0], d.size[1]) * b.scale * 0.5 + 3.6;
    const sx = Math.max(-70, Math.min(70, b.x + Math.sin(b.rotation) * dist));
    const sz = Math.max(-70, Math.min(35, b.z + Math.cos(b.rotation) * dist));
    if (!isPointBlockedForVehicle(sx, sz, buildings, 1.45)) {
      if (candidates.every((c) => Math.hypot(c[0] - sx, c[1] - sz) >= 8.5)) {
        candidates.push([sx, sz]);
      }
    }
  }
  if (paths.length >= 6) {
    for (let i = 0; i < paths.length && candidates.length < 10; i += 5) {
      const p = paths[i];
      if (!isPointBlockedForVehicle(p.x, p.z, buildings, 1.45) && candidates.every((c) => Math.hypot(c[0] - p.x, c[1] - p.z) >= 10)) {
        candidates.push([p.x, p.z]);
      }
    }
  }
  const clearStops = candidates.filter(([x, z]) => !isPointBlockedForVehicle(x, z, buildings, 1.38));
  return clearStops.length >= 2 ? clearStops : [[0, 29], [0, 6]];
}

function createStarterTram(buildings: PlacedBuilding[], paths: PathNode[], index: number): ParkTramUnit {
  const stops = buildTramStops(buildings, paths);
  const start = stops[index % stops.length];
  const next = stops[(index + 1) % stops.length];
  const wps = computeVehicleWaypoints(start[0], start[1], next[0], next[1], buildings, paths, 1.85);
  const firstWp = wps.shift();
  const tx = firstWp ? firstWp[0] : next[0];
  const tz = firstWp ? firstWp[1] : next[1];
  return {
    id: uid('tram'),
    name: `Xe điện Tham Quan #${index + 1}`,
    x: start[0],
    z: start[1],
    targetX: tx,
    targetZ: tz,
    heading: Math.atan2(tx - start[0], tz - start[1]),
    wheelSpin: 0,
    state: 'cruising',
    stopTimer: 0,
    routeIdx: (index + 1) % stops.length,
    passengerIds: [],
    waypoints: wps,
  };
}

function createParadeMembers(startX: number, startZ: number, heading: number): ParadeMarcherUnit[] {
  // Strictly 1 Flag Commander in front + 6 Soldiers behind (7 members total)
  const specs: { role: ParadeMarcherUnit['role']; color: number; accentColor: number }[] = [
    { role: 'commander_flag', color: 0x0b2239, accentColor: 0xfacc15 },
    { role: 'police_escort', color: 0x102a48, accentColor: 0xf8fafc },
    { role: 'police_escort', color: 0x102a48, accentColor: 0xf8fafc },
    { role: 'police_escort', color: 0x102a48, accentColor: 0xf8fafc },
    { role: 'police_escort', color: 0x102a48, accentColor: 0xf8fafc },
    { role: 'police_escort', color: 0x102a48, accentColor: 0xf8fafc },
    { role: 'police_escort', color: 0x102a48, accentColor: 0xf8fafc },
  ];
  return specs.map((sp, idx) => ({
    id: `pm_${idx}`,
    role: sp.role,
    x: startX,
    z: startZ,
    heading,
    walkPhase: idx * 0.35,
    color: sp.color,
    accentColor: sp.accentColor,
  }));
}

function buildParadeRouteWaypoints(buildings: PlacedBuilding[], paths: PathNode[]): [number, number][] {
  interface RoadCell {
    key: string;
    gx: number;
    gz: number;
    x: number;
    z: number;
  }

  const roadMap = new Map<string, RoadCell>();
  for (const p of paths) {
    if (p.z > 35) continue; // Keep parade inside park road network north of parking apron
    if (!isPointBlockedForVehicle(p.x, p.z, buildings, 1.05)) {
      roadMap.set(p.key, { key: p.key, gx: p.gx, gz: p.gz, x: p.x, z: p.z });
    }
  }

  // Always include starter central boulevard axis if walkable
  for (let gz = 1; gz <= 8; gz++) {
    const key = `0,${gz}`;
    if (!roadMap.has(key)) {
      const wx = 0;
      const wz = gz * GRID_SIZE;
      if (!isPointBlockedForVehicle(wx, wz, buildings, 1.05)) {
        roadMap.set(key, { key, gx: 0, gz, x: wx, z: wz });
      }
    }
  }

  if (roadMap.size < 2) {
    return [[0, 31], [0, 16], [0, 31]];
  }

  // Pick starting road cell closest to main gate entry (0, 31)
  let startCell: RoadCell | null = null;
  let bestStartD = Infinity;
  for (const cell of roadMap.values()) {
    const d = Math.hypot(cell.x, cell.z - 31);
    if (d < bestStartD) {
      bestStartD = d;
      startCell = cell;
    }
  }
  if (!startCell) return [[0, 31], [0, 16], [0, 31]];

  const visited = new Set<string>([startCell.key]);
  const rawPts: [number, number][] = [[0, 31]];
  if (Math.hypot(startCell.x, startCell.z - 31) > 1.2) {
    rawPts.push([startCell.x, startCell.z]);
  }

  let cur = startCell;
  let dirX = 0;
  let dirZ = -1;
  const maxSteps = Math.max(40, roadMap.size * 3);
  let safety = 0;

  while (visited.size < roadMap.size && safety++ < maxSteps) {
    const neighborOffsets: [number, number][] = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];
    let nextCell: RoadCell | null = null;
    let bestScore = -Infinity;

    for (const [ox, oz] of neighborOffsets) {
      const nKey = `${cur.gx + ox},${cur.gz + oz}`;
      const cand = roadMap.get(nKey);
      if (!cand || visited.has(nKey)) continue;
      // Prefer continuing straight ahead along current street before turning into side roads
      const straightDot = ox * dirX + oz * dirZ;
      const score = straightDot * 10 - (ox === 0 && oz === 0 ? 5 : 0);
      if (score > bestScore) {
        bestScore = score;
        nextCell = cand;
      }
    }

    if (nextCell) {
      dirX = Math.sign(nextCell.gx - cur.gx);
      dirZ = Math.sign(nextCell.gz - cur.gz);
      visited.add(nextCell.key);
      rawPts.push([nextCell.x, nextCell.z]);
      cur = nextCell;
    } else {
      // Jump smoothly via road-aware vehicle pathfinding to nearest unvisited road tile
      let nearest: RoadCell | null = null;
      let nearestD2 = Infinity;
      for (const cand of roadMap.values()) {
        if (visited.has(cand.key)) continue;
        const d2 = (cand.x - cur.x) ** 2 + (cand.z - cur.z) ** 2;
        if (d2 < nearestD2) {
          nearestD2 = d2;
          nearest = cand;
        }
      }
      if (!nearest) break;

      const bridge = computeVehicleWaypoints(cur.x, cur.z, nearest.x, nearest.z, buildings, paths, 1.05);
      for (const wp of bridge) {
        rawPts.push(wp);
        const wGx = Math.round(wp[0] / GRID_SIZE);
        const wGz = Math.round(wp[1] / GRID_SIZE);
        const passed = roadMap.get(`${wGx},${wGz}`);
        if (passed) visited.add(passed.key);
      }
      dirX = Math.sign(nearest.gx - cur.gx);
      dirZ = Math.sign(nearest.gz - cur.gz);
      visited.add(nearest.key);
      cur = nearest;
    }
  }

  // Return parade smoothly back to Main Gate avenue (0, 31)
  if (Math.hypot(cur.x, cur.z - 31) > 1.8) {
    const returnSeg = computeVehicleWaypoints(cur.x, cur.z, 0, 31, buildings, paths, 1.05);
    for (const wp of returnSeg) rawPts.push(wp);
  } else {
    rawPts.push([0, 31]);
  }

  // Simplify collinear points along straight roads for smooth uninterrupted movement
  const simplified: [number, number][] = [];
  for (let i = 0; i < rawPts.length; i++) {
    const pt = rawPts[i];
    if (simplified.length > 0) {
      const prev = simplified[simplified.length - 1];
      if (Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 0.8) continue;
    }
    if (simplified.length >= 2) {
      const a = simplified[simplified.length - 2];
      const b = simplified[simplified.length - 1];
      const abx = b[0] - a[0];
      const abz = b[1] - a[1];
      const bcx = pt[0] - b[0];
      const bcz = pt[1] - b[1];
      const cross = Math.abs(abx * bcz - abz * bcx);
      const dot = abx * bcx + abz * bcz;
      if (cross < 0.08 && dot > 0) {
        simplified[simplified.length - 1] = pt;
        continue;
      }
    }
    simplified.push(pt);
  }

  return simplified.length >= 2 ? simplified : [[0, 31], [0, 16], [0, 31]];
}

function estimateParadeRouteLength(startX: number, startZ: number, route: [number, number][]): number {
  let total = 0;
  let px = startX;
  let pz = startZ;
  for (let i = 0; i < route.length; i++) {
    total += Math.hypot(route[i][0] - px, route[i][1] - pz);
    px = route[i][0];
    pz = route[i][1];
  }
  return total;
}

function readAutoBackupSnapshot(): ParkSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const primary = window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY);
    if (primary) {
      const parsed = JSON.parse(primary) as ParkSnapshot;
      if (parsed && Array.isArray(parsed.buildings) && Array.isArray(parsed.zones)) {
        return parsed;
      }
    }
    const rawMap = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (rawMap) {
      const map = JSON.parse(rawMap) as Record<string, ParkSnapshot>;
      const legacy = map[AUTO_SAVE_SLOT];
      if (legacy && Array.isArray(legacy.buildings) && Array.isArray(legacy.zones)) {
        return legacy;
      }
    }
  } catch {
    // ignore corrupted localStorage data
  }
  return null;
}

function buildInitialState(ignoreAutoBackup = false) {
  const savedSnap = !ignoreAutoBackup ? readAutoBackupSnapshot() : null;
  if (savedSnap) {
    const utils = computeUtilities(savedSnap.buildings);
    const savedTime = getRealLocalTimeHours();
    liveTimeOfDay = savedTime;
    lastRealDateKey = getRealDateKey();
    const restoredCount = Math.max(18, Math.min(90, Math.round((savedSnap.reputation ?? 55) * 0.72)));
    const loadedNpcs: NpcVisitor[] = [];
    let nid = 200;
    for (let i = 0; i < restoredCount; i++) {
      loadedNpcs.push(createNpcVisitor(nid++));
    }
    const loadedPets = createInitialPets(loadedNpcs);
    const savedPaths = savedSnap.paths ?? [];
    const savedStaff = reconcileAttractionTicketSellers(
      savedSnap.buildings,
      (savedSnap.staff ?? []).map((m, idx) => hydrateStaffMember(m, idx)),
    );

    return {
      parkName: savedSnap.parkName || 'Wonderland Empire',
      money: typeof savedSnap.money === 'number' ? savedSnap.money : 18500,
      xp: typeof savedSnap.xp === 'number' ? savedSnap.xp : 120,
      level: typeof savedSnap.level === 'number' ? savedSnap.level : 2,
      reputation: typeof savedSnap.reputation === 'number' ? savedSnap.reputation : 55,
      satisfaction: typeof savedSnap.satisfaction === 'number' ? savedSnap.satisfaction : 78,
      day: typeof savedSnap.day === 'number' ? savedSnap.day : 2,
      timeOfDay: savedTime,
      gameSpeed: 1 as const,
      weather: savedSnap.weather ?? ('sunny' as WeatherType),
      autoWeather: savedSnap.autoWeather ?? true,
      parkTicketPrice: savedSnap.parkTicketPrice ?? 25,
      marketingBudget: savedSnap.marketingBudget ?? 150,

      toolMode: 'select' as ToolMode,
      selectedCatalogId: null,
      selectedBuildingUid: null,
      selectedStaffId: null,
      selectedNpcId: null,
      activePlayerNpcId: null as number | null,
      playerHandsFree: true,
      isLiveRoomActive: false,
      virtualGuestQuota: 0,
      followTarget: null as FollowCharacterTarget | null,
      clipboardDefId: null,
      clipboardConfig: null,
      gridSnap: true,
      buildRotation: 0,
      buildScale: 1,
      buildColor: '#e11d48',
      buildFinish: 'standard' as MaterialFinish,
      pathStyle: 'stone' as const,
      cameraMode: 'orbit' as CameraMode,
      cameraPanTarget: null,
      rideCameraUid: null,
      heatmapMode: 'none' as HeatmapMode,
      graphicsQuality: detectRecommendedQuality(),
      autoQuality: true,
      soundMuted: false,
      audioSettings: loadInitialAudioSettings(),

      buildings: savedSnap.buildings,
      paths: savedPaths,
      staff: savedStaff,
      litterSpots: [] as LitterSpot[],
      pickpockets: [] as PickpocketThief[],
      fires: [] as FireIncident[],
      fireTrucks: [] as FireTruckUnit[],
      firefighters: [] as FirefighterUnit[],
      trams: [createStarterTram(savedSnap.buildings, savedPaths, 0)],
      parade: null as ParkParadeState | null,
      fireworksActive: false,
      fireworksTimer: 0,
      zones: savedSnap.zones,
      npcs: loadedNpcs,
      pets: loadedPets,
      nextNpcId: nid,
      nextPetId: 200,

      todayEconomy: createDefaultToday(savedSnap.day ?? 2),
      economyHistory: savedSnap.economyHistory ?? [],
      ...utils,

      quests: savedSnap.quests ?? INITIAL_QUESTS.map((q) => ({ ...q })),
      achievements: savedSnap.achievements ?? INITIAL_ACHIEVEMENTS.map((a) => ({ ...a })),
      cosmeticPrices: normalizeCosmeticPrices(savedSnap.cosmeticPrices),
      notifications: [
        {
          id: uid('notif'),
          title: 'Đã khôi phục công viên',
          message: `Tự động tải lại tiến trình Ngày ${savedSnap.day ?? 2} · ${savedSnap.buildings.length} công trình.`,
          type: 'success' as const,
          timestamp: Date.now(),
        },
      ],
      undoStack: [] as UndoAction[],
      redoStack: [] as UndoAction[],
    };
  }

  const starter = buildStarterPark();
  const starterNpcs = createInitialNpcs();
  const starterCarousel = starter.buildings.find((b) => b.defId === 'carousel');
  if (starterCarousel) {
    let seated = 0;
    for (let i = 0; i < starterNpcs.length && seated < 4; i++) {
      starterNpcs[i].state = 'riding';
      starterNpcs[i].targetBuildingUid = starterCarousel.uid;
      starterNpcs[i].seatIndex = seated;
      starterNpcs[i].stateTimer = 5.5 + seated * 1.4;
      starterNpcs[i].animAction = 'ride';
      starterNpcs[i].x = starterCarousel.x;
      starterNpcs[i].z = starterCarousel.z;
      seated++;
    }
    starterCarousel.activeGuests = seated;
  }
  const utils = computeUtilities(starter.buildings);
  const starterStaff: StaffMember[] = [
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Minh Anh',
        role: 'ticket_seller',
        salaryPerDay: STAFF_ROLE_INFO.ticket_seller.baseSalary,
        skill: 72,
        efficiency: 1.05,
        hiredDay: 1,
        x: -2.2,
        z: 33.5,
        currentTask: 'Đang soát vé tại Cổng chính',
        taskState: 'working',
      },
      0,
    ),
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Quốc Bảo',
        role: 'janitor',
        salaryPerDay: STAFF_ROLE_INFO.janitor.baseSalary,
        skill: 68,
        efficiency: 1.0,
        hiredDay: 1,
        x: 2.0,
        z: 20.0,
        currentTask: 'Tuần tra & vệ sinh Đại lộ Trung Tâm',
        taskState: 'patrolling',
      },
      1,
    ),
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Hoàng Nam',
        role: 'technician',
        salaryPerDay: STAFF_ROLE_INFO.technician.baseSalary,
        skill: 74,
        efficiency: 1.04,
        hiredDay: 1,
        x: -6.5,
        z: 14.5,
        currentTask: 'Kiểm tra kỹ thuật Đu quay ngựa gỗ',
        taskState: 'patrolling',
      },
      2,
    ),
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Tí Hon',
        role: 'clown',
        salaryPerDay: STAFF_ROLE_INFO.clown.baseSalary,
        skill: 75,
        efficiency: 1.06,
        hiredDay: 1,
        x: -3.2,
        z: 21.5,
        currentTask: 'Đi xe 1 bánh & phát bong bóng dọc Đại lộ',
        taskState: 'patrolling',
      },
      3,
    ),
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Suri',
        role: 'circus_clown',
        salaryPerDay: STAFF_ROLE_INFO.circus_clown.baseSalary,
        skill: 78,
        efficiency: 1.08,
        hiredDay: 1,
        x: -1.8,
        z: 12.6,
        currentTask: 'Làm xiếc tung hứng & tặng bóng bay cho trẻ em',
        taskState: 'working',
        workTimer: 32,
      },
      4,
    ),
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Tuấn Vũ',
        role: 'police',
        salaryPerDay: STAFF_ROLE_INFO.police.baseSalary,
        skill: 78,
        efficiency: 1.08,
        hiredDay: 1,
        x: 3.4,
        z: 26.5,
        currentTask: 'Tuần tra an ninh & sẵn sàng bắt cướp',
        taskState: 'patrolling',
      },
      5,
    ),
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Bé Na',
        role: 'vendor',
        salaryPerDay: STAFF_ROLE_INFO.vendor.baseSalary,
        skill: 72,
        efficiency: 1.04,
        hiredDay: 1,
        x: -1.6,
        z: 16.5,
        currentTask: 'Đẩy xe bán kem & bong bóng dọc Đại lộ',
        taskState: 'patrolling',
      },
      6,
    ),
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Hoàng Long',
        role: 'vendor',
        salaryPerDay: STAFF_ROLE_INFO.vendor.baseSalary,
        skill: 70,
        efficiency: 1.02,
        hiredDay: 1,
        x: 2.4,
        z: 24.5,
        currentTask: 'Đẩy xe bắp rang & nước mát phục vụ khách',
        taskState: 'patrolling',
      },
      7,
    ),
    hydrateStaffMember(
      {
        id: uid('st'),
        name: 'Khánh Vân',
        role: 'promoter',
        salaryPerDay: STAFF_ROLE_INFO.promoter.baseSalary,
        skill: 76,
        efficiency: 1.06,
        hiredDay: 1,
        x: -9.5,
        z: 18.8,
        promoMode: 'flyer',
        currentTask: 'Phát tờ rơi & hoạt náo thu hút khách tại Đu quay',
        taskState: 'working',
        workTimer: 26,
      },
      8,
    ),
  ];

  const seedHistory: DailyEconomyRecord[] = [
    {
      day: 1,
      ticketRevenue: 640,
      rideRevenue: 420,
      serviceRevenue: 310,
      staffCost: 175,
      utilityCost: 85,
      maintenanceCost: 160,
      marketingCost: 100,
      constructionCost: 0,
      netProfit: 850,
      visitors: 24,
      satisfaction: 76,
    },
  ];

  const realTimeNow = getRealLocalTimeHours();
  liveTimeOfDay = realTimeNow;
  lastRealDateKey = getRealDateKey();

  return {
    parkName: 'Wonderland Empire',
    money: 18500,
    xp: 120,
    level: 2,
    reputation: 52,
    satisfaction: 78,
    day: 2,
    timeOfDay: realTimeNow,
    gameSpeed: 1 as const,
    weather: 'sunny' as WeatherType,
    autoWeather: true,
    parkTicketPrice: 25,
    marketingBudget: 150,

    toolMode: 'select' as ToolMode,
    selectedCatalogId: null,
    selectedBuildingUid: null,
    selectedStaffId: null,
    selectedNpcId: null,
    activePlayerNpcId: null as number | null,
    playerHandsFree: true,
    isLiveRoomActive: false,
    virtualGuestQuota: 0,
    followTarget: null as FollowCharacterTarget | null,
    clipboardDefId: null,
    clipboardConfig: null,
    gridSnap: true,
    buildRotation: 0,
    buildScale: 1,
    buildColor: '#e11d48',
    buildFinish: 'standard' as MaterialFinish,
    pathStyle: 'stone' as const,
    cameraMode: 'orbit' as CameraMode,
    cameraPanTarget: null,
    rideCameraUid: null,
    heatmapMode: 'none' as HeatmapMode,
    graphicsQuality: detectRecommendedQuality(),
    autoQuality: true,
    soundMuted: false,
    audioSettings: loadInitialAudioSettings(),

    buildings: starter.buildings,
    paths: starter.paths,
    staff: reconcileAttractionTicketSellers(starter.buildings, starterStaff),
    litterSpots: [
      { id: uid('lit'), x: 1.1, z: 22.4, variant: 0 },
      { id: uid('lit'), x: -1.4, z: 14.2, variant: 1 },
    ] as LitterSpot[],
    pickpockets: [] as PickpocketThief[],
    fires: [] as FireIncident[],
    fireTrucks: [] as FireTruckUnit[],
    firefighters: [] as FirefighterUnit[],
    trams: [createStarterTram(starter.buildings, starter.paths, 0)],
    parade: null as ParkParadeState | null,
    fireworksActive: false,
    fireworksTimer: 0,
    zones: INITIAL_LAND_ZONES.map((z) => ({ ...z })),
    npcs: starterNpcs,
    pets: createInitialPets(starterNpcs),
    nextNpcId: 100,
    nextPetId: 100,

    todayEconomy: createDefaultToday(2),
    economyHistory: seedHistory,
    ...utils,

    quests: INITIAL_QUESTS.map((q) => ({ ...q })),
    achievements: INITIAL_ACHIEVEMENTS.map((a) => ({ ...a })),
    cosmeticPrices: { ...DEFAULT_COSMETIC_PRICES },
    notifications: [
      {
        id: uid('notif'),
        title: 'Chào mừng đến PARK EMPIRE 3D',
        message: 'Công viên khởi đầu đã mở cửa đón khách. Xe điện tham quan, chú hề làm xiếc & đoàn diễu binh đã sẵn sàng!',
        type: 'info' as const,
        timestamp: Date.now(),
      },
    ],
    undoStack: [] as UndoAction[],
    redoStack: [] as UndoAction[],
  };
}

function getRealLocalTimeHours(): number {
  const now = new Date();
  return (
    now.getHours() +
    now.getMinutes() / 60 +
    now.getSeconds() / 3600 +
    now.getMilliseconds() / 3600000
  );
}

function getRealDateKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

let simAccumulator = 0;
let uiTimeCommitAcc = 0;
let playerStayEarnAcc = 0;
let autoBackupAcc = 0;
let debouncedAutoSaveTimer: number | null = null;
let balloonSoundCooldown = 0;
let paradeAutoTimer = 5.0;
let lastParadeDayMark = '';
let paradeModeCycle = 0;
let lastFireworkNightDay = -1;
let liveTimeOfDay = getRealLocalTimeHours();
let lastRealDateKey = getRealDateKey();
let eventCooldown = 42;
let fireEventCooldown = 260;
let lastRandomEventKind: 'pickpocket' | 'fire' = 'fire';

function scheduleAutoBackup(getState: () => ParkState) {
  if (typeof window === 'undefined') return;
  if (debouncedAutoSaveTimer !== null) {
    window.clearTimeout(debouncedAutoSaveTimer);
  }
  debouncedAutoSaveTimer = window.setTimeout(() => {
    debouncedAutoSaveTimer = null;
    getState().saveAutoBackup();
  }, 900);
}

export function getLiveTimeOfDay(): number {
  return liveTimeOfDay;
}

export function getNpcLivingNeedsPercent(npc: Pick<NpcVisitor, 'hunger' | 'thirst' | 'bladder' | 'hygiene'>): number {
  const hygiene = npc.hygiene ?? npc.bladder;
  const drain = npc.hunger * 0.35 + npc.thirst * 0.35 + ((npc.bladder + hygiene) * 0.5) * 0.3;
  return Math.max(0, Math.min(100, Math.round(100 - drain)));
}

// Oriented Rectangle helpers for exact rotated footprint checks
function getObbCorners(cx: number, cz: number, hw: number, hd: number, rot: number): [number, number][] {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const dx1 = hw * c;
  const dz1 = -hw * s;
  const dx2 = hd * s;
  const dz2 = hd * c;
  return [
    [cx - dx1 - dx2, cz - dz1 - dz2],
    [cx + dx1 - dx2, cz + dz1 - dz2],
    [cx + dx1 + dx2, cz + dz1 + dz2],
    [cx - dx1 + dx2, cz - dz1 + dz2],
  ];
}

function obbOverlap(
  ax: number,
  az: number,
  ahw: number,
  ahd: number,
  aRot: number,
  bx: number,
  bz: number,
  bhw: number,
  bhd: number,
  bRot: number,
): boolean {
  const ca = Math.cos(aRot);
  const sa = Math.sin(aRot);
  const cb = Math.cos(bRot);
  const sb = Math.sin(bRot);
  const axes: [number, number][] = [
    [ca, -sa],
    [sa, ca],
    [cb, -sb],
    [sb, cb],
  ];
  const cornersA = getObbCorners(ax, az, ahw, ahd, aRot);
  const cornersB = getObbCorners(bx, bz, bhw, bhd, bRot);

  for (const [ux, uz] of axes) {
    let minA = Infinity;
    let maxA = -Infinity;
    for (const [px, pz] of cornersA) {
      const p = px * ux + pz * uz;
      if (p < minA) minA = p;
      if (p > maxA) maxA = p;
    }
    let minB = Infinity;
    let maxB = -Infinity;
    for (const [px, pz] of cornersB) {
      const p = px * ux + pz * uz;
      if (p < minB) minB = p;
      if (p > maxB) maxB = p;
    }
    if (maxA <= minB || maxB <= minA) return false;
  }
  return true;
}

// Fast precomputed pedestrian obstacle & path-preference grid (STEP=2.0m across [-80, 80])
const PED_STEP = 2.0;
const PED_MIN = -80;
const PED_DIM = 81; // covering [-80, 80] in 2m increments
const PED_CELLS = PED_DIM * PED_DIM;

let cachedPedBuildingsRef: PlacedBuilding[] | null = null;
let cachedPedCordonSig = '';
let cachedPedPathsRef: PathNode[] | null = null;
const pedBlockedGrid = new Uint8Array(PED_CELLS);
const pedPathBonusGrid = new Uint8Array(PED_CELLS);

// Reusable typed buffers for zero-GC flat-array A*
const pedGScore = new Float32Array(PED_CELLS);
const pedFScore = new Float32Array(PED_CELLS);
const pedParent = new Int16Array(PED_CELLS);
const pedClosed = new Uint8Array(PED_CELLS);
const pedInOpen = new Uint8Array(PED_CELLS);
const pedOpenList = new Int16Array(PED_CELLS);

// Transient runtime progress tracker to detect & reroute stuck NPCs / staff / pickpockets
const pedStallTracker = new Map<string | number, { lx: number; lz: number; stuck: number }>();

// O(1) Spatial Hash Grid for per-frame pedestrian/staff/thief building collision checks
interface CachedCollisionCollider {
  uid: string;
  x: number;
  z: number;
  hw: number;
  hd: number;
  cosNegR: number;
  sinNegR: number;
  cosR: number;
  sinR: number;
  hasCordon: boolean;
  isMainGate: boolean;
}

const COLLIDER_CELL = 8;
const COLLIDER_MIN = -84;
const COLLIDER_DIM = 21;
let cachedColliderBuildingsRef: PlacedBuilding[] | null = null;
let cachedColliderCordonSig = '';
const colliderBuckets: CachedCollisionCollider[][] = Array.from(
  { length: COLLIDER_DIM * COLLIDER_DIM },
  () => [],
);
const colliderDedupSeen = new Set<string>();

function ensureBuildingColliderGrid(
  buildings: PlacedBuilding[],
  activeCordonUids: Set<string>,
  cordonSig: string,
) {
  if (buildings === cachedColliderBuildingsRef && cordonSig === cachedColliderCordonSig) {
    return;
  }
  cachedColliderBuildingsRef = buildings;
  cachedColliderCordonSig = cordonSig;
  for (let i = 0; i < colliderBuckets.length; i++) {
    colliderBuckets[i].length = 0;
  }
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    const hasCordon = activeCordonUids.has(b.uid);
    if (!hasCordon && (b.defId === 'pathway' || PARKING_BUILDING_IDS.has(b.defId))) {
      continue;
    }
    const bDef = BUILDING_MAP.get(b.defId);
    if (!bDef) continue;
    const isMainGate = b.defId === 'main_gate';
    const margin = hasCordon ? 2.75 : b.defId === 'park_bench' ? 0.28 : 0.45;
    const hw = (bDef.size[0] * b.scale) * 0.5 + margin;
    const hd = (bDef.size[1] * b.scale) * 0.5 + margin;
    const cosR = Math.cos(b.rotation);
    const sinR = Math.sin(b.rotation);
    const cosNegR = cosR;
    const sinNegR = -sinR;
    const extX = hw * Math.abs(cosR) + hd * Math.abs(sinR) + 0.6;
    const extZ = hw * Math.abs(sinR) + hd * Math.abs(cosR) + 0.6;

    const collider: CachedCollisionCollider = {
      uid: b.uid,
      x: b.x,
      z: b.z,
      hw,
      hd,
      cosNegR,
      sinNegR,
      cosR,
      sinR,
      hasCordon,
      isMainGate,
    };

    const minCx = Math.max(0, Math.floor((b.x - extX - COLLIDER_MIN) / COLLIDER_CELL));
    const maxCx = Math.min(COLLIDER_DIM - 1, Math.floor((b.x + extX - COLLIDER_MIN) / COLLIDER_CELL));
    const minCz = Math.max(0, Math.floor((b.z - extZ - COLLIDER_MIN) / COLLIDER_CELL));
    const maxCz = Math.min(COLLIDER_DIM - 1, Math.floor((b.z + extZ - COLLIDER_MIN) / COLLIDER_CELL));

    for (let cz = minCz; cz <= maxCz; cz++) {
      const row = cz * COLLIDER_DIM;
      for (let cx = minCx; cx <= maxCx; cx++) {
        colliderBuckets[row + cx].push(collider);
      }
    }
  }
}

function resolveCharacterBuildingCollision(
  entity: { x: number; z: number },
  ignoreUid: string | null | undefined,
): boolean {
  const cx = Math.max(0, Math.min(COLLIDER_DIM - 1, Math.floor((entity.x - COLLIDER_MIN) / COLLIDER_CELL)));
  const cz = Math.max(0, Math.min(COLLIDER_DIM - 1, Math.floor((entity.z - COLLIDER_MIN) / COLLIDER_CELL)));
  const list = colliderBuckets[cz * COLLIDER_DIM + cx];
  if (list.length === 0) return false;
  let collided = false;
  colliderDedupSeen.clear();
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (colliderDedupSeen.has(c.uid)) continue;
    colliderDedupSeen.add(c.uid);
    if (c.uid === ignoreUid && !c.hasCordon) continue;
    const dxB = entity.x - c.x;
    const dzB = entity.z - c.z;
    const relX = dxB * c.cosNegR - dzB * c.sinNegR;
    const relZ = dxB * c.sinNegR + dzB * c.cosNegR;
    if (c.isMainGate && !c.hasCordon) {
      // Main gate has central archway opening [-2.05..2.05]; side pillars are solid
      if (Math.abs(relZ) < c.hd && Math.abs(relX) < c.hw && Math.abs(relX) > 2.05) {
        collided = true;
        const pushOuter = c.hw - Math.abs(relX);
        const pushInner = Math.abs(relX) - 2.05;
        const pushZ = c.hd - Math.abs(relZ);
        let lxPush = 0;
        let lzPush = 0;
        if (pushInner <= pushOuter && pushInner <= pushZ) {
          lxPush = (relX >= 0 ? -1 : 1) * Math.min(pushInner + 0.08, 0.55);
        } else if (pushOuter <= pushZ) {
          lxPush = (relX >= 0 ? 1 : -1) * Math.min(pushOuter + 0.08, 0.55);
        } else {
          lzPush = (relZ >= 0 ? 1 : -1) * Math.min(pushZ + 0.08, 0.55);
        }
        entity.x += lxPush * c.cosR - lzPush * c.sinR;
        entity.z += lxPush * c.sinR + lzPush * c.cosR;
      }
      continue;
    }
    if (Math.abs(relX) < c.hw && Math.abs(relZ) < c.hd) {
      collided = true;
      const pushX = c.hw - Math.abs(relX);
      const pushZ = c.hd - Math.abs(relZ);
      let lxPush = 0;
      let lzPush = 0;
      if (pushX < pushZ) lxPush = (relX >= 0 ? 1 : -1) * Math.min(pushX + 0.08, 0.65);
      else lzPush = (relZ >= 0 ? 1 : -1) * Math.min(pushZ + 0.08, 0.65);
      entity.x += lxPush * c.cosR - lzPush * c.sinR;
      entity.z += lxPush * c.sinR + lzPush * c.cosR;
    }
  }
  return collided;
}

function isPointBlockedForPedestrian(
  wx: number,
  wz: number,
  buildings: PlacedBuilding[],
  activeCordonUids: Set<string>,
  margin = 0.55,
  ignoreBuildingUid?: string,
): boolean {
  if (wx < -78 || wx > 78 || wz < -78 || wz > 56) return true;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const hasCordon = activeCordonUids.has(b.uid);
    if (b.uid === ignoreBuildingUid && !hasCordon) continue;
    if (!hasCordon && (b.defId === 'pathway' || PARKING_BUILDING_IDS.has(b.defId))) continue;
    const def = BUILDING_MAP.get(b.defId);
    if (!def) continue;
    const dx = wx - b.x;
    const dz = wz - b.z;
    const cosR = Math.cos(-b.rotation);
    const sinR = Math.sin(-b.rotation);
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;
    const extraMargin = hasCordon ? 2.65 : b.defId === 'park_bench' ? 0.25 : margin;
    const hw = (def.size[0] * b.scale) * 0.5 + extraMargin;
    const hd = (def.size[1] * b.scale) * 0.5 + extraMargin;
    if (b.defId === 'main_gate' && !hasCordon) {
      if (Math.abs(lz) < hd && Math.abs(lx) < hw && Math.abs(lx) > 2.15) {
        return true;
      }
      continue;
    }
    if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
      return true;
    }
  }
  return false;
}

function hasClearPedestrianSegment(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  buildings: PlacedBuilding[],
  activeCordonUids: Set<string>,
  margin = 0.52,
  ignoreBuildingUid?: string,
): boolean {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  if (dist < 0.1) return !isPointBlockedForPedestrian(x2, z2, buildings, activeCordonUids, margin, ignoreBuildingUid);
  const steps = Math.max(2, Math.ceil(dist / 0.95));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (
      isPointBlockedForPedestrian(
        x1 + (x2 - x1) * t,
        z1 + (z2 - z1) * t,
        buildings,
        activeCordonUids,
        margin,
        ignoreBuildingUid,
      )
    ) {
      return false;
    }
  }
  return true;
}

function ensurePedestrianGridCache(
  buildings: PlacedBuilding[],
  paths: PathNode[],
  activeCordonUids: Set<string>,
  cordonSig: string,
) {
  if (buildings !== cachedPedBuildingsRef || cordonSig !== cachedPedCordonSig) {
    cachedPedBuildingsRef = buildings;
    cachedPedCordonSig = cordonSig;
    pedBlockedGrid.fill(0);

    // Boundary walls outside playable zone [-78..78, -78..56]
    for (let iz = 0; iz < PED_DIM; iz++) {
      const wz = PED_MIN + iz * PED_STEP;
      const zOut = wz < -78 || wz > 56;
      const rowOff = iz * PED_DIM;
      for (let ix = 0; ix < PED_DIM; ix++) {
        const wx = PED_MIN + ix * PED_STEP;
        if (zOut || wx < -78 || wx > 78) {
          pedBlockedGrid[rowOff + ix] = 1;
        }
      }
    }

    // Stamp each building's rotated OBB (or active fire cordon perimeter) into pedBlockedGrid
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      const hasCordon = activeCordonUids.has(b.uid);
      if (!hasCordon && (b.defId === 'pathway' || PARKING_BUILDING_IDS.has(b.defId))) continue;
      const def = BUILDING_MAP.get(b.defId);
      if (!def) continue;

      const extraMargin = hasCordon ? 2.65 : b.defId === 'park_bench' ? 0.25 : 0.45;
      const hw = (def.size[0] * b.scale) * 0.5 + extraMargin;
      const hd = (def.size[1] * b.scale) * 0.5 + extraMargin;
      const cosR = Math.cos(-b.rotation);
      const sinR = Math.sin(-b.rotation);
      const absC = Math.abs(Math.cos(b.rotation));
      const absS = Math.abs(Math.sin(b.rotation));
      const extX = hw * absC + hd * absS + 0.5;
      const extZ = hw * absS + hd * absC + 0.5;

      const minIx = Math.max(0, Math.floor((b.x - extX - PED_MIN) / PED_STEP));
      const maxIx = Math.min(PED_DIM - 1, Math.ceil((b.x + extX - PED_MIN) / PED_STEP));
      const minIz = Math.max(0, Math.floor((b.z - extZ - PED_MIN) / PED_STEP));
      const maxIz = Math.min(PED_DIM - 1, Math.ceil((b.z + extZ - PED_MIN) / PED_STEP));

      for (let iz = minIz; iz <= maxIz; iz++) {
        const wz = PED_MIN + iz * PED_STEP;
        const dz = wz - b.z;
        const rowOff = iz * PED_DIM;
        for (let ix = minIx; ix <= maxIx; ix++) {
          const wx = PED_MIN + ix * PED_STEP;
          const dx = wx - b.x;
          const lx = dx * cosR - dz * sinR;
          const lz = dx * sinR + dz * cosR;
          if (b.defId === 'main_gate' && !hasCordon) {
            if (Math.abs(lz) < hd && Math.abs(lx) < hw && Math.abs(lx) > 2.15) {
              pedBlockedGrid[rowOff + ix] = 1;
            }
            continue;
          }
          if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
            pedBlockedGrid[rowOff + ix] = 1;
          }
        }
      }
    }
  }

  if (paths !== cachedPedPathsRef) {
    cachedPedPathsRef = paths;
    pedPathBonusGrid.fill(0);
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      const minIx = Math.max(0, Math.floor((p.x - 1.9 - PED_MIN) / PED_STEP));
      const maxIx = Math.min(PED_DIM - 1, Math.ceil((p.x + 1.9 - PED_MIN) / PED_STEP));
      const minIz = Math.max(0, Math.floor((p.z - 1.9 - PED_MIN) / PED_STEP));
      const maxIz = Math.min(PED_DIM - 1, Math.ceil((p.z + 1.9 - PED_MIN) / PED_STEP));
      for (let iz = minIz; iz <= maxIz; iz++) {
        const rowOff = iz * PED_DIM;
        for (let ix = minIx; ix <= maxIx; ix++) {
          pedPathBonusGrid[rowOff + ix] = 1;
        }
      }
    }
  }
}

const PED_DIRS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.414],
  [1, -1, 1.414],
  [-1, 1, 1.414],
  [-1, -1, 1.414],
];

// Fast Hybrid Obstacle-Avoiding A* over precomputed park grid + path preference + string-pull smoothing
function computePedestrianWaypoints(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  buildings: PlacedBuilding[],
  paths: PathNode[],
  activeCordonUids: Set<string>,
  cordonSig: string,
  tileCrowd?: Map<string, number>,
  ignoreBuildingUid?: string,
  maxExpansions = 760,
): [number, number][] {
  const straightDist = Math.hypot(endX - startX, endZ - startZ);
  if (straightDist < 1.8) return [];
  if (
    straightDist < 14 &&
    hasClearPedestrianSegment(startX, startZ, endX, endZ, buildings, activeCordonUids, 0.52, ignoreBuildingUid)
  ) {
    return [];
  }

  ensurePedestrianGridCache(buildings, paths, activeCordonUids, cordonSig);

  const clampCell = (v: number) => Math.max(1, Math.min(PED_DIM - 2, Math.round((v - PED_MIN) / PED_STEP)));
  const findNearestClear = (ix0: number, iz0: number): [number, number] => {
    if (pedBlockedGrid[iz0 * PED_DIM + ix0] === 0) return [ix0, iz0];
    for (let r = 1; r <= 6; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = ix0 + dx;
          const nz = iz0 + dz;
          if (nx < 1 || nx >= PED_DIM - 1 || nz < 1 || nz >= PED_DIM - 1) continue;
          if (pedBlockedGrid[nz * PED_DIM + nx] === 0) return [nx, nz];
        }
      }
    }
    return [ix0, iz0];
  };

  const [sIx, sIz] = findNearestClear(clampCell(startX), clampCell(startZ));
  const [eIx, eIz] = findNearestClear(clampCell(endX), clampCell(endZ));
  const startIdx = sIz * PED_DIM + sIx;
  const endIdx = eIz * PED_DIM + eIx;
  if (startIdx === endIdx) return [];

  pedGScore.fill(1e9);
  pedFScore.fill(1e9);
  pedParent.fill(-1);
  pedClosed.fill(0);
  pedInOpen.fill(0);

  let openLen = 1;
  pedOpenList[0] = startIdx;
  pedInOpen[startIdx] = 1;
  pedGScore[startIdx] = 0;
  pedFScore[startIdx] = Math.hypot(sIx - eIx, sIz - eIz) * 0.65;

  let found = false;
  let expansions = 0;

  while (openLen > 0 && expansions < maxExpansions) {
    expansions++;
    let bestPos = 0;
    let bestF = pedFScore[pedOpenList[0]];
    for (let i = 1; i < openLen; i++) {
      const f = pedFScore[pedOpenList[i]];
      if (f < bestF) {
        bestF = f;
        bestPos = i;
      }
    }
    const curIdx = pedOpenList[bestPos];
    pedOpenList[bestPos] = pedOpenList[--openLen];
    pedInOpen[curIdx] = 0;

    if (curIdx === endIdx) {
      found = true;
      break;
    }
    pedClosed[curIdx] = 1;

    const cx = curIdx % PED_DIM;
    const cz = (curIdx / PED_DIM) | 0;
    const curG = pedGScore[curIdx];

    for (let d = 0; d < 8; d++) {
      const dir = PED_DIRS[d];
      const nx = cx + dir[0];
      const nz = cz + dir[1];
      if (nx < 1 || nx >= PED_DIM - 1 || nz < 1 || nz >= PED_DIM - 1) continue;
      const nIdx = nz * PED_DIM + nx;
      if (pedClosed[nIdx]) continue;
      if (pedBlockedGrid[nIdx]) continue;
      if (dir[0] !== 0 && dir[1] !== 0) {
        if (pedBlockedGrid[cz * PED_DIM + nx] || pedBlockedGrid[nz * PED_DIM + cx]) continue;
      }

      const pathMult = pedPathBonusGrid[nIdx] ? 0.58 : 1.0;
      let crowdPen = 0;
      if (tileCrowd) {
        const wx = PED_MIN + nx * PED_STEP;
        const wz = PED_MIN + nz * PED_STEP;
        const tk = `${Math.round(wx / GRID_SIZE)},${Math.round(wz / GRID_SIZE)}`;
        const cnt = tileCrowd.get(tk);
        if (cnt) crowdPen = Math.min(1.6, cnt * 0.16);
      }

      const tentativeG = curG + dir[2] * pathMult + crowdPen;
      if (tentativeG < pedGScore[nIdx]) {
        pedParent[nIdx] = curIdx;
        pedGScore[nIdx] = tentativeG;
        pedFScore[nIdx] = tentativeG + Math.hypot(nx - eIx, nz - eIz) * 0.68;
        if (!pedInOpen[nIdx]) {
          pedOpenList[openLen++] = nIdx;
          pedInOpen[nIdx] = 1;
        }
      }
    }
  }

  if (!found) {
    // Fallback to direct if unobstructed, otherwise empty
    return [];
  }

  const raw: [number, number][] = [];
  let trace = endIdx;
  while (trace !== -1 && trace !== startIdx) {
    const ix = trace % PED_DIM;
    const iz = (trace / PED_DIM) | 0;
    raw.push([PED_MIN + ix * PED_STEP, PED_MIN + iz * PED_STEP]);
    trace = pedParent[trace];
  }
  raw.reverse();
  if (raw.length === 0) return [];

  // String-pull smoothing preserving strict obstacle clearance around buildings & fire cordons
  const smoothed: [number, number][] = [];
  let anchorX = startX;
  let anchorZ = startZ;
  let idx = 0;
  while (idx < raw.length) {
    let farthest = idx;
    for (let look = raw.length - 1; look > idx; look--) {
      if (
        hasClearPedestrianSegment(
          anchorX,
          anchorZ,
          raw[look][0],
          raw[look][1],
          buildings,
          activeCordonUids,
          0.5,
          ignoreBuildingUid,
        )
      ) {
        farthest = look;
        break;
      }
    }
    const chosen = raw[farthest];
    smoothed.push(chosen);
    anchorX = chosen[0];
    anchorZ = chosen[1];
    idx = farthest + 1;
  }

  if (smoothed.length > 1 && Math.hypot(smoothed[0][0] - startX, smoothed[0][1] - startZ) < 1.35) {
    smoothed.shift();
  }
  return smoothed;
}

const SCENIC_GARDEN_IDS = new Set([
  'flower_garden',
  'flower_garden_rose',
  'flower_garden_tulip',
  'flower_garden_lavender',
]);

const SCENIC_VIEW_IDS = new Set([
  'fountain',
  'park_statue',
  'flower_garden',
  'flower_garden_rose',
  'flower_garden_tulip',
  'flower_garden_lavender',
  'lake_pond',
  'park_bench',
  'gazebo_pavilion',
  'flower_arch',
  'firework_plaza',
  'clock_tower',
  'bamboo_grove',
  'neon_heart_arch',
  'flower_carousel_bed',
]);

function getScenicCap(defId: string): number {
  if (defId === 'lake_pond' || defId === 'gazebo_pavilion' || defId === 'firework_plaza') return 4;
  if (SCENIC_GARDEN_IDS.has(defId)) return 2;
  return 3;
}

function getScenicPhotoPos(b: PlacedBuilding): { x: number; z: number } {
  const d = BUILDING_MAP.get(b.defId);
  const rad = d ? Math.max(d.size[0], d.size[1]) * b.scale * 0.5 + 1.45 + Math.random() * 1.55 : 3.6;
  const ang = Math.random() * Math.PI * 2;
  return {
    x: Math.max(-76, Math.min(76, b.x + Math.cos(ang) * rad)),
    z: Math.max(-76, Math.min(39, b.z + Math.sin(ang) * rad)),
  };
}

function isPointBlockedForVehicle(
  wx: number,
  wz: number,
  buildings: PlacedBuilding[],
  margin = 1.85,
): boolean {
  if (wx < -78 || wx > 78 || wz < -78 || wz > 56) return true;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.defId === 'pathway' || PARKING_BUILDING_IDS.has(b.defId)) continue;
    const def = BUILDING_MAP.get(b.defId);
    if (!def) continue;
    const dx = wx - b.x;
    const dz = wz - b.z;
    const cosR = Math.cos(-b.rotation);
    const sinR = Math.sin(-b.rotation);
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;
    const hw = (def.size[0] * b.scale) * 0.5 + margin;
    const hd = (def.size[1] * b.scale) * 0.5 + margin;
    if (b.defId === 'main_gate') {
      // Allow vehicles through center gate archway while keeping stone gate towers solid
      if (Math.abs(lz) < hd && Math.abs(lx) < hw && Math.abs(lx) > 2.1) {
        return true;
      }
      continue;
    }
    if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
      return true;
    }
  }
  return false;
}

function resolveVehicleBuildingPush(
  unit: { x: number; z: number },
  buildings: PlacedBuilding[],
  margin = 1.85,
): boolean {
  let pushed = false;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.defId === 'pathway' || PARKING_BUILDING_IDS.has(b.defId)) continue;
      const def = BUILDING_MAP.get(b.defId);
      if (!def) continue;
      const dx = unit.x - b.x;
      const dz = unit.z - b.z;
      const cosR = Math.cos(-b.rotation);
      const sinR = Math.sin(-b.rotation);
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      const hw = (def.size[0] * b.scale) * 0.5 + margin;
      const hd = (def.size[1] * b.scale) * 0.5 + margin;
      if (b.defId === 'main_gate') {
        if (Math.abs(lz) < hd && Math.abs(lx) < hw && Math.abs(lx) > 2.1) {
          const pushSign = lx >= 0 ? 1 : -1;
          const penX = hw - Math.abs(lx);
          const penZ = hd - Math.abs(lz);
          let nlx = lx;
          let nlz = lz;
          if (penX < penZ) nlx = pushSign * (hw + 0.15);
          else nlz = (lz >= 0 ? 1 : -1) * (hd + 0.15);
          const invCos = Math.cos(b.rotation);
          const invSin = Math.sin(b.rotation);
          unit.x = b.x + nlx * invCos - nlz * invSin;
          unit.z = b.z + nlx * invSin + nlz * invCos;
          pushed = true;
        }
        continue;
      }
      if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
        const penX = hw - Math.abs(lx);
        const penZ = hd - Math.abs(lz);
        let nlx = lx;
        let nlz = lz;
        if (penX <= penZ) {
          nlx = (lx >= 0 ? 1 : -1) * (hw + 0.15);
        } else {
          nlz = (lz >= 0 ? 1 : -1) * (hd + 0.15);
        }
        const invCos = Math.cos(b.rotation);
        const invSin = Math.sin(b.rotation);
        unit.x = b.x + nlx * invCos - nlz * invSin;
        unit.z = b.z + nlx * invSin + nlz * invCos;
        pushed = true;
      }
    }
  }
  return pushed;
}

function hasClearVehicleSegment(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  buildings: PlacedBuilding[],
  margin = 1.75,
): boolean {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  if (dist < 0.1) return !isPointBlockedForVehicle(x2, z2, buildings, margin);
  const steps = Math.max(2, Math.ceil(dist / 0.85));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (isPointBlockedForVehicle(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, buildings, margin)) {
      return false;
    }
  }
  return true;
}

function computeVehicleWaypoints(
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  buildings: PlacedBuilding[],
  paths: PathNode[],
  margin = 1.85,
): [number, number][] {
  const effMargin = margin >= 1.0 ? Math.max(1.85, margin) : margin;
  if (hasClearVehicleSegment(startX, startZ, goalX, goalZ, buildings, effMargin)) {
    return [[goalX, goalZ]];
  }

  const STEP = 2.0;
  const toGrid = (v: number) => Math.round(v / STEP);
  const sGx0 = toGrid(startX);
  const sGz0 = toGrid(startZ);
  const eGx0 = toGrid(goalX);
  const eGz0 = toGrid(goalZ);

  const cellCache = new Map<string, boolean>();
  const isCellBlocked = (gx: number, gz: number) => {
    if (gx < -39 || gx > 39 || gz < -39 || gz > 28) return true;
    const key = `${gx},${gz}`;
    const cached = cellCache.get(key);
    if (cached !== undefined) return cached;
    const blocked = isPointBlockedForVehicle(gx * STEP, gz * STEP, buildings, effMargin);
    cellCache.set(key, blocked);
    return blocked;
  };

  const findNearestClearCell = (gx0: number, gz0: number): [number, number] => {
    if (!isCellBlocked(gx0, gz0)) return [gx0, gz0];
    for (let r = 1; r <= 9; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          if (!isCellBlocked(gx0 + dx, gz0 + dz)) return [gx0 + dx, gz0 + dz];
        }
      }
    }
    return [gx0, gz0];
  };

  const [sGx, sGz] = findNearestClearCell(sGx0, sGz0);
  const [eGx, eGz] = findNearestClearCell(eGx0, eGz0);
  const startKey = `${sGx},${sGz}`;
  const endKey = `${eGx},${eGz}`;

  const pathSet = new Set<string>();
  for (let i = 0; i < paths.length; i++) {
    pathSet.add(paths[i].key);
  }

  const gScore = new Map<string, number>();
  const fScore = new Map<string, number>();
  const parent = new Map<string, string | null>();
  const coordByKey = new Map<string, [number, number]>();
  const closed = new Set<string>();
  const open: string[] = [startKey];

  const heur = (gx: number, gz: number) => Math.hypot(gx - eGx, gz - eGz);
  coordByKey.set(startKey, [sGx, sGz]);
  gScore.set(startKey, 0);
  fScore.set(startKey, heur(sGx, sGz));
  parent.set(startKey, null);

  const dirs: [number, number, number][] = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [-1, -1, 1.414],
  ];

  let found = false;
  let bestVisitedKey = startKey;
  let bestVisitedHeur = heur(sGx, sGz);
  let expansions = 0;
  while (open.length > 0 && expansions < 5000) {
    expansions++;
    let bestIdx = 0;
    let bestF = fScore.get(open[0]) ?? Infinity;
    for (let i = 1; i < open.length; i++) {
      const f = fScore.get(open[i]) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        bestIdx = i;
      }
    }
    const curKey = open.splice(bestIdx, 1)[0];
    if (curKey === endKey) {
      found = true;
      bestVisitedKey = curKey;
      break;
    }
    closed.add(curKey);
    const [cx, cz] = coordByKey.get(curKey)!;
    const hCur = heur(cx, cz);
    if (hCur < bestVisitedHeur) {
      bestVisitedHeur = hCur;
      bestVisitedKey = curKey;
    }
    const curG = gScore.get(curKey) ?? 0;

    for (const [dx, dz, stepCost] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      const nk = `${nx},${nz}`;
      if (closed.has(nk) || isCellBlocked(nx, nz)) continue;
      if (dx !== 0 && dz !== 0) {
        if (isCellBlocked(cx + dx, cz) || isCellBlocked(cx, cz + dz)) continue;
      }
      const onPathTile = pathSet.has(`${Math.round((nx * STEP) / GRID_SIZE)},${Math.round((nz * STEP) / GRID_SIZE)}`);
      const tentativeG = curG + stepCost * (onPathTile ? 0.45 : 1.35);
      if (tentativeG < (gScore.get(nk) ?? Infinity)) {
        coordByKey.set(nk, [nx, nz]);
        parent.set(nk, curKey);
        gScore.set(nk, tentativeG);
        fScore.set(nk, tentativeG + heur(nx, nz));
        if (!open.includes(nk)) open.push(nk);
      }
    }
  }

  const targetTraceKey = found ? endKey : bestVisitedKey;
  if (targetTraceKey === startKey && !found) return [];

  const raw: [number, number][] = [];
  let trace: string | null = targetTraceKey;
  while (trace) {
    const pt = coordByKey.get(trace);
    if (pt) raw.push([pt[0] * STEP, pt[1] * STEP]);
    trace = parent.get(trace) ?? null;
  }
  raw.reverse();
  if (found && !isPointBlockedForVehicle(goalX, goalZ, buildings, effMargin * 0.9)) {
    raw.push([goalX, goalZ]);
  }

  // String-pull smoothing preserving strict obstacle clearance
  const smoothed: [number, number][] = [];
  let anchorX = startX;
  let anchorZ = startZ;
  let idx = 0;
  while (idx < raw.length) {
    let farthest = idx;
    for (let look = raw.length - 1; look > idx; look--) {
      if (hasClearVehicleSegment(anchorX, anchorZ, raw[look][0], raw[look][1], buildings, effMargin * 0.95)) {
        farthest = look;
        break;
      }
    }
    const chosen = raw[farthest];
    smoothed.push(chosen);
    anchorX = chosen[0];
    anchorZ = chosen[1];
    idx = farthest + 1;
  }
  return smoothed;
}

function findSafeFireTruckSpawn(buildings: PlacedBuilding[]): [number, number] {
  const candidates: [number, number][] = [
    [0, 52],
    [-8, 52],
    [8, 52],
    [-18, 50],
    [18, 50],
    [-32, 48],
    [32, 48],
  ];
  for (const [cx, cz] of candidates) {
    if (!isPointBlockedForVehicle(cx, cz, buildings, 1.55)) return [cx, cz];
  }
  return [12, 53];
}

function findSafeFireTruckStandoff(
  b: PlacedBuilding,
  buildings: PlacedBuilding[],
  paths: PathNode[],
  startX: number,
  startZ: number,
): { x: number; z: number; waypoints: [number, number][] } {
  const def = BUILDING_MAP.get(b.defId);
  const baseRadius = def ? Math.max(def.size[0], def.size[1]) * b.scale * 0.5 + 3.4 : 6.0;
  const radii = [baseRadius, baseRadius + 2.6, baseRadius + 5.4];
  const scored: { x: number; z: number; dist: number; wps: [number, number][] }[] = [];

  for (const rad of radii) {
    for (let k = 0; k < 16; k++) {
      const ang = b.rotation + (k / 16) * Math.PI * 2;
      const cx = Math.max(-72, Math.min(72, b.x + Math.sin(ang) * rad));
      const cz = Math.max(-72, Math.min(48, b.z + Math.cos(ang) * rad));
      if (isPointBlockedForVehicle(cx, cz, buildings, 1.65)) continue;
      const wps = computeVehicleWaypoints(startX, startZ, cx, cz, buildings, paths, 1.6);
      if (wps.length > 0) {
        const frontBias = k === 0 ? -1.5 : 0;
        scored.push({ x: cx, z: cz, dist: Math.hypot(cx - b.x, cz - b.z) + frontBias, wps });
      }
    }
    if (scored.length > 0) break;
  }

  if (scored.length > 0) {
    scored.sort((a, c) => a.dist - c.dist);
    return { x: scored[0].x, z: scored[0].z, waypoints: scored[0].wps };
  }

  return { x: startX, z: Math.max(38, startZ - 10), waypoints: [[startX, Math.max(38, startZ - 10)]] };
}

function findFirefighterStandSpots(
  b: PlacedBuilding,
  buildings: PlacedBuilding[],
  truckX: number,
  truckZ: number,
): [number, number][] {
  const def = BUILDING_MAP.get(b.defId);
  const rad = def ? Math.max(def.size[0], def.size[1]) * b.scale * 0.5 + 1.9 : 4.2;
  const baseAng = Math.atan2(truckX - b.x, truckZ - b.z);
  const offsets = [-0.42, 0.42, -0.85, 0.85, -1.35, 1.35, Math.PI];
  const spots: [number, number][] = [];

  for (const off of offsets) {
    const a = baseAng + off;
    const sx = Math.max(-75, Math.min(75, b.x + Math.sin(a) * rad));
    const sz = Math.max(-75, Math.min(48, b.z + Math.cos(a) * rad));
    if (!isPointBlockedForVehicle(sx, sz, buildings, 0.45)) {
      if (spots.every((p) => Math.hypot(p[0] - sx, p[1] - sz) >= 1.35)) {
        spots.push([sx, sz]);
      }
      if (spots.length >= 2) break;
    }
  }
  while (spots.length < 2) {
    const idx = spots.length;
    spots.push([
      b.x + Math.sin(baseAng + (idx === 0 ? -0.45 : 0.45)) * rad,
      b.z + Math.cos(baseAng + (idx === 0 ? -0.45 : 0.45)) * rad,
    ]);
  }
  return spots;
}

export function isLodgingBuilding(defId: string): boolean {
  return defId === 'park_hotel' || defId === 'park_motel';
}

export function getDefaultOperatingHours(
  _defId: string,
  _def?: BuildingDefinition,
): { openHour: number; closeHour: number } {
  return { openHour: 0, closeHour: 24 };
}

export function getBuildingOperatingHours(
  _b: PlacedBuilding,
  _def?: BuildingDefinition,
): { openHour: number; closeHour: number } {
  return { openHour: 0, closeHour: 24 };
}

export function isWithinOperatingHours(_hour: number, _openHour: number, _closeHour: number): boolean {
  return true;
}

export function isBuildingOperatingNow(
  _b: PlacedBuilding,
  _hour: number,
  def?: BuildingDefinition,
): boolean {
  const d = def ?? BUILDING_MAP.get(_b.defId);
  return Boolean(d);
}

export function formatOperatingWindow(openHour: number, closeHour: number): string {
  if ((openHour === 0 && closeHour === 24) || openHour === closeHour) return 'Cả ngày (24/7)';
  const fmt = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
  return `${fmt(openHour)} – ${closeHour === 24 ? '24:00' : fmt(closeHour)}`;
}

export function getDefaultMaxQueue(def: BuildingDefinition, level = 1): number {
  if (def.capacity <= 0 || def.id === 'park_bench' || def.id === 'restroom') return 0;
  if (def.category === 'services') {
    return Math.max(4, Math.min(16, Math.round(def.capacity * 0.55) + (level - 1) * 2));
  }
  return Math.max(4, Math.min(20, Math.round(def.capacity * 0.5) + (level - 1) * 2));
}

export function getEffectiveMaxQueue(b: PlacedBuilding, def?: BuildingDefinition): number {
  const d = def ?? BUILDING_MAP.get(b.defId);
  if (b.maxQueueLimit !== undefined && Number.isFinite(b.maxQueueLimit)) {
    return Math.max(0, Math.min(30, Math.round(b.maxQueueLimit)));
  }
  return d ? getDefaultMaxQueue(d, b.level) : 6;
}

export function getBuildingCrowdMetrics(b: PlacedBuilding) {
  const def = BUILDING_MAP.get(b.defId);
  const baseCap = def ? Math.max(4, def.capacity) : 10;
  const effCap = Math.max(4, Math.round(baseCap * (1 + (b.level - 1) * 0.25)));
  const active = b.activeGuests ?? 0;
  const queue = b.queueCount ?? 0;
  const maxQueue = getEffectiveMaxQueue(b, def);
  const utilization = Math.round(((active + queue) / effCap) * 100);
  const waitSeconds = queue > 0 ? Math.round(queue * 2.1 + (active >= effCap ? 3 : 0)) : 0;
  const crowdLevel: CrowdLevel =
    utilization >= 90 ? 'qua_tai' : utilization >= 70 ? 'dong' : utilization >= 40 ? 'binh_thuong' : 'thoang';
  return { effCap, active, queue, maxQueue, utilization, waitSeconds, crowdLevel };
}

export const useParkStore = create<ParkState>((set, get) => ({
  ...buildInitialState(),

  setToolMode: (mode) => {
    soundEngine.playClick();
    set({
      toolMode: mode,
      selectedCatalogId: mode === 'build' ? get().selectedCatalogId : null,
      selectedBuildingUid: mode === 'select' || mode === 'move' ? get().selectedBuildingUid : null,
    });
  },

  selectCatalogItem: (defId) => {
    soundEngine.playClick();
    if (!defId) {
      set({ selectedCatalogId: null, toolMode: 'select' });
      return;
    }
    const def = BUILDING_MAP.get(defId);
    if (!def) return;
    if (def.isPath) {
      set({ selectedCatalogId: defId, toolMode: 'path' });
    } else {
      set({
        selectedCatalogId: defId,
        toolMode: 'build',
        buildColor: def.defaultColor,
        buildScale: 1,
        selectedBuildingUid: null,
      });
    }
  },

  selectPlacedBuilding: (bUid) => {
    if (bUid) soundEngine.playClick();
    set({
      selectedBuildingUid: bUid,
      selectedStaffId: bUid ? null : get().selectedStaffId,
      selectedNpcId: bUid ? null : get().selectedNpcId,
    });
  },

  selectStaffMember: (id) => {
    if (id) soundEngine.playClick();
    set({
      selectedStaffId: id,
      selectedBuildingUid: id ? null : get().selectedBuildingUid,
      selectedNpcId: id ? null : get().selectedNpcId,
    });
  },

  selectNpcVisitor: (id) => {
    if (id !== null) soundEngine.playClick();
    set({
      selectedNpcId: id,
      selectedBuildingUid: id !== null ? null : get().selectedBuildingUid,
      selectedStaffId: id !== null ? null : get().selectedStaffId,
    });
  },

  setFollowTarget: (target) => {
    soundEngine.playClick();
    set((s) => ({
      followTarget: target,
      rideCameraUid: target ? null : s.rideCameraUid,
      cameraMode: target ? 'orbit' : s.cameraMode,
    }));
  },

  cycleFollowCharacter: () => {
    soundEngine.playClick();
    const s = get();
    const mode = s.followTarget?.mode ?? 'pov';
    const candidates: FollowCharacterTarget[] = [
      ...s.npcs.filter((n) => n.state !== 'leaving').map((n) => ({ kind: 'npc' as const, id: n.id, mode })),
      ...s.staff.map((m) => ({ kind: 'staff' as const, id: m.id, mode })),
    ];
    if (candidates.length === 0) return;
    const curIdx = s.followTarget
      ? candidates.findIndex((c) => c.kind === s.followTarget!.kind && c.id === s.followTarget!.id)
      : -1;
    const nextIdx =
      curIdx >= 0
        ? (curIdx + 1) % candidates.length
        : Math.floor(Math.random() * Math.min(candidates.length, 16));
    const pick = candidates[nextIdx];
    set({
      followTarget: pick,
      selectedNpcId: pick.kind === 'npc' ? (pick.id as number) : null,
      selectedStaffId: pick.kind === 'staff' ? (pick.id as string) : null,
      selectedBuildingUid: null,
      rideCameraUid: null,
      cameraMode: 'orbit',
    });
  },

  setGridSnap: (snap) => set({ gridSnap: snap }),

  rotateGhost: (delta = Math.PI / 4) => {
    soundEngine.playClick();
    const s = get();
    if (s.selectedBuildingUid && (s.toolMode === 'select' || s.toolMode === 'move')) {
      const b = s.buildings.find((item) => item.uid === s.selectedBuildingUid);
      if (b) {
        const nextRot = (b.rotation + delta) % (Math.PI * 2);
        if (s.toolMode === 'move' || s.isPlacementValid(b.defId, b.x, b.z, b.scale, b.uid, nextRot)) {
          get().updateBuilding(b.uid, { rotation: nextRot });
        } else {
          s.pushNotification('Không thể xoay', 'Công trình bị vướng không gian xung quanh khi xoay góc này.', 'warning');
        }
        return;
      }
    }
    set({ buildRotation: (s.buildRotation + delta) % (Math.PI * 2) });
  },

  setBuildScale: (scale) => set({ buildScale: Math.max(0.75, Math.min(1.4, scale)) }),
  setBuildColor: (color) => set({ buildColor: color }),
  setBuildFinish: (finish) => set({ buildFinish: finish }),
  setPathStyle: (style) => set({ pathStyle: style }),
  setCameraMode: (mode) => {
    soundEngine.playClick();
    set({ cameraMode: mode, rideCameraUid: null, followTarget: null });
  },
  setRideCameraUid: (uidVal) => {
    soundEngine.playClick();
    set((s) => ({
      rideCameraUid: uidVal,
      followTarget: uidVal ? null : s.followTarget,
      cameraMode: uidVal ? 'orbit' : s.cameraMode,
    }));
  },
  setHeatmapMode: (mode) => {
    soundEngine.playClick();
    set({ heatmapMode: mode });
  },
  setGraphicsQuality: (quality) => {
    soundEngine.playClick();
    set({ graphicsQuality: quality });
  },
  setAutoQuality: (auto) => {
    soundEngine.playClick();
    set({ autoQuality: auto });
  },
  panCameraTo: (x, z) => set({ cameraPanTarget: [x, z] }),
  clearCameraPan: () => set({ cameraPanTarget: null }),
  setGameSpeed: (speed) => {
    soundEngine.playClick();
    set({ gameSpeed: speed });
  },
  setWeather: (weather) => {
    soundEngine.playClick();
    set({ weather, autoWeather: false });
  },
  setAutoWeather: (auto) => set({ autoWeather: auto }),
  setTimeOfDay: (hour) => {
    liveTimeOfDay = ((hour % 24) + 24) % 24;
    set({ timeOfDay: liveTimeOfDay });
  },
  setParkTicketPrice: (price) => set({ parkTicketPrice: Math.max(0, Math.min(100, price)) }),
  setMarketingBudget: (budget) => set({ marketingBudget: Math.max(0, Math.min(2000, budget)) }),

  toggleMute: () => {
    const next = !get().soundMuted;
    soundEngine.muted = next;
    set({ soundMuted: next });
  },

  setAudioSettings: (patch) => {
    const next: AudioSettings = {
      ...get().audioSettings,
      ...patch,
    };
    (Object.keys(next) as (keyof AudioSettings)[]).forEach((k) => {
      next[k] = Math.max(0, Math.min(1, next[k]));
    });
    soundEngine.setSettings(next);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore storage quota errors
    }
    set({ audioSettings: next });
  },

  isPlacementValid: (defId, x, z, scale, ignoreUid, rotation = 0) => {
    const def = BUILDING_MAP.get(defId);
    if (!def) return false;
    const state = get();
    const hw = Math.max(0.4, (def.size[0] * scale) / 2 - 0.35);
    const hd = Math.max(0.4, (def.size[1] * scale) / 2 - 0.35);

    const corners = getObbCorners(x, z, hw, hd, rotation);
    // Special allowance for parking lots in front of main gate z <= 57
    const inParkingSouth =
      PARKING_BUILDING_IDS.has(defId) &&
      corners.every(([cx, cz]) => cx >= -48 && cx <= 48 && cz >= 36 && cz <= 57);

    if (!inParkingSouth) {
      for (const [cx, cz] of corners) {
        const insideUnlocked = state.zones.some(
          (zone) =>
            zone.unlocked &&
            cx >= zone.minX &&
            cx <= zone.maxX &&
            cz >= zone.minZ &&
            cz <= zone.maxZ,
        );
        if (!insideUnlocked) return false;
      }
    }

    // Exact Oriented Bounding Box (OBB) overlap check against existing buildings
    for (const b of state.buildings) {
      if (b.uid === ignoreUid) continue;
      const bDef = BUILDING_MAP.get(b.defId);
      if (!bDef) continue;
      const bhw = Math.max(0.4, (bDef.size[0] * b.scale) / 2 - 0.35);
      const bhd = Math.max(0.4, (bDef.size[1] * b.scale) / 2 - 0.35);
      if (obbOverlap(x, z, hw, hd, rotation, b.x, b.z, bhw, bhd, b.rotation)) {
        return false;
      }
    }
    return true;
  },

  placeBuilding: (defId, x, z, rotation, scale) => {
    const state = get();
    const def = BUILDING_MAP.get(defId);
    if (!def) return false;

    if (def.isUnique && state.buildings.some((b) => b.defId === defId)) {
      state.pushNotification('Không thể xây thêm', `${def.name} là công trình duy nhất trong công viên.`, 'warning');
      return false;
    }
    if (state.level < def.unlockLevel) {
      state.pushNotification('Chưa mở khóa', `Cần đạt Cấp ${def.unlockLevel} để xây ${def.name}.`, 'warning');
      return false;
    }
    if (state.money < def.cost) {
      state.pushNotification('Không đủ ngân sách', `Cần $${def.cost.toLocaleString()} để xây ${def.name}.`, 'warning');
      return false;
    }
    if (!state.isPlacementValid(defId, x, z, scale, undefined, rotation)) {
      return false;
    }

    const copiedQueue =
      state.clipboardDefId === defId && state.clipboardConfig?.maxQueueLimit !== undefined
        ? state.clipboardConfig.maxQueueLimit
        : undefined;
    const newBuilding = makeBuilding(defId, x, z, rotation, {
      scale,
      primaryColor: state.buildColor || def.defaultColor,
      accentColor: def.accentColor,
      materialFinish: state.buildFinish,
      ...(copiedQueue !== undefined ? { maxQueueLimit: copiedQueue } : {}),
    });

    const nextBuildings = [...state.buildings, newBuilding];
    const nextStaff = reconcileAttractionTicketSellers(nextBuildings, state.staff);
    const utils = computeUtilities(nextBuildings);
    const nextXp = state.xp + Math.round(def.cost / 25);
    const nextLevel = getLevelFromXp(nextXp);

    soundEngine.playBuild();
    set({
      money: state.money - def.cost,
      xp: nextXp,
      level: nextLevel,
      buildings: nextBuildings,
      staff: nextStaff,
      ...utils,
      todayEconomy: {
        ...state.todayEconomy,
        constructionCost: state.todayEconomy.constructionCost + def.cost,
      },
      undoStack: [
        ...state.undoStack.slice(-29),
        {
          type: 'place',
          building: newBuilding,
          moneyDelta: -def.cost,
          constructionCostDelta: def.cost,
        },
      ],
      redoStack: [],
    });

    if (nextLevel > state.level) {
      state.pushNotification('Thăng Cấp!', `Công viên đạt Cấp ${nextLevel} – Mở khóa thêm công trình mới!`, 'success');
      soundEngine.playQuestComplete();
    }
    scheduleAutoBackup(get);
    return true;
  },

  moveBuilding: (bUid, x, z, rotation) => {
    const state = get();
    const existing = state.buildings.find((b) => b.uid === bUid);
    if (!existing) return false;
    const nextRot = rotation ?? existing.rotation;
    if (!state.isPlacementValid(existing.defId, x, z, existing.scale, bUid, nextRot)) {
      return false;
    }
    soundEngine.playBuild();
    const updated = { ...existing, x, z, rotation: nextRot };
    set({
      buildings: state.buildings.map((b) => (b.uid === bUid ? updated : b)),
      undoStack: [
        ...state.undoStack.slice(-29),
        { type: 'modify', building: updated, previousBuilding: existing, moneyDelta: 0, constructionCostDelta: 0 },
      ],
      redoStack: [],
    });
    scheduleAutoBackup(get);
    return true;
  },

  updateBuilding: (bUid, patch, recordUndo = true) => {
    const state = get();
    const existing = state.buildings.find((b) => b.uid === bUid);
    if (!existing) return;
    const updated = { ...existing, ...patch };
    const nextBuildings = state.buildings.map((b) => (b.uid === bUid ? updated : b));
    const utils = computeUtilities(nextBuildings);
    set({
      buildings: nextBuildings,
      ...utils,
      undoStack: recordUndo
        ? [...state.undoStack.slice(-29), { type: 'modify', building: updated, previousBuilding: existing }]
        : state.undoStack,
      redoStack: recordUndo ? [] : state.redoStack,
    });
    scheduleAutoBackup(get);
  },

  upgradeBuilding: (bUid) => {
    const state = get();
    const existing = state.buildings.find((b) => b.uid === bUid);
    if (!existing || existing.level >= 3) return false;
    const def = BUILDING_MAP.get(existing.defId);
    if (!def) return false;
    const upgradeCost = Math.round(def.cost * 0.65 * existing.level);
    if (state.money < upgradeCost) {
      state.pushNotification('Không đủ tiền nâng cấp', `Cần $${upgradeCost.toLocaleString()} để nâng cấp ${def.name}.`, 'warning');
      return false;
    }
    soundEngine.playBuild();
    const updated: PlacedBuilding = {
      ...existing,
      level: existing.level + 1,
      condition: 100,
    };
    const nextBuildings = state.buildings.map((b) => (b.uid === bUid ? updated : b));
    const utils = computeUtilities(nextBuildings);
    set({
      money: state.money - upgradeCost,
      xp: state.xp + 60,
      level: getLevelFromXp(state.xp + 60),
      buildings: nextBuildings,
      ...utils,
      todayEconomy: {
        ...state.todayEconomy,
        constructionCost: state.todayEconomy.constructionCost + upgradeCost,
      },
    });
    state.pushNotification('Nâng cấp thành công', `${def.name} đã lên Cấp ${updated.level}!`, 'success');
    scheduleAutoBackup(get);
    return true;
  },

  repairBuilding: (bUid) => {
    const state = get();
    const existing = state.buildings.find((b) => b.uid === bUid);
    if (!existing) return false;
    const repairCost = Math.max(40, Math.round((100 - existing.condition) * 4));
    if (state.money < repairCost) {
      state.pushNotification('Không đủ tiền bảo trì', `Cần $${repairCost.toLocaleString()} để sửa chữa công trình.`, 'warning');
      return false;
    }
    soundEngine.playBuild();
    const resolvedFireIds = new Set(state.fires.filter((f) => f.buildingUid === bUid).map((f) => f.id));
    const nextFires = resolvedFireIds.size > 0 ? state.fires.filter((f) => !resolvedFireIds.has(f.id)) : state.fires;
    const nextFirefighters =
      resolvedFireIds.size > 0
        ? state.firefighters.map((ff) =>
            resolvedFireIds.has(ff.fireId) ? { ...ff, state: 'returning' as const } : ff,
          )
        : state.firefighters;
    const nextFireTrucks =
      resolvedFireIds.size > 0
        ? state.fireTrucks.map((t) => {
            if (!resolvedFireIds.has(t.fireId)) return t;
            const exitWps = computeVehicleWaypoints(t.x, t.z, 8, 53, state.buildings, state.paths, 1.55);
            return {
              ...t,
              state: 'leaving' as const,
              waypoints: exitWps,
              targetX: exitWps[0]?.[0] ?? 8,
              targetZ: exitWps[0]?.[1] ?? 53,
            };
          })
        : state.fireTrucks;

    set({
      money: state.money - repairCost,
      buildings: state.buildings.map((b) => (b.uid === bUid ? { ...b, condition: 100, isOpen: true } : b)),
      fires: nextFires,
      fireTrucks: nextFireTrucks,
      firefighters: nextFirefighters,
      todayEconomy: {
        ...state.todayEconomy,
        maintenanceCost: state.todayEconomy.maintenanceCost + repairCost,
      },
    });
    scheduleAutoBackup(get);
    return true;
  },

  demolishBuilding: (bUid) => {
    const state = get();
    const existing = state.buildings.find((b) => b.uid === bUid);
    if (!existing) return;
    const def = BUILDING_MAP.get(existing.defId);
    if (def?.id === 'main_gate') {
      state.pushNotification('Không thể tháo dỡ', 'Cổng chính là lối vào bắt buộc của công viên.', 'warning');
      return;
    }
    const refund = def ? Math.round(def.cost * 0.5) : 0;
    const nextBuildings = state.buildings.filter((b) => b.uid !== bUid);
    const nextStaff = reconcileAttractionTicketSellers(nextBuildings, state.staff);
    const utils = computeUtilities(nextBuildings);
    const resolvedFireIds = new Set(state.fires.filter((f) => f.buildingUid === bUid).map((f) => f.id));
    const nextFires = resolvedFireIds.size > 0 ? state.fires.filter((f) => !resolvedFireIds.has(f.id)) : state.fires;
    const nextFirefighters =
      resolvedFireIds.size > 0
        ? state.firefighters.map((ff) =>
            resolvedFireIds.has(ff.fireId) ? { ...ff, state: 'returning' as const } : ff,
          )
        : state.firefighters;
    const nextFireTrucks =
      resolvedFireIds.size > 0
        ? state.fireTrucks.map((t) => {
            if (!resolvedFireIds.has(t.fireId)) return t;
            const exitWps = computeVehicleWaypoints(t.x, t.z, 8, 53, nextBuildings, state.paths, 1.55);
            return {
              ...t,
              state: 'leaving' as const,
              waypoints: exitWps,
              targetX: exitWps[0]?.[0] ?? 8,
              targetZ: exitWps[0]?.[1] ?? 53,
            };
          })
        : state.fireTrucks;

    soundEngine.playDemolish();
    set({
      money: state.money + refund,
      buildings: nextBuildings,
      staff: nextStaff,
      fires: nextFires,
      fireTrucks: nextFireTrucks,
      firefighters: nextFirefighters,
      selectedBuildingUid: state.selectedBuildingUid === bUid ? null : state.selectedBuildingUid,
      rideCameraUid: state.rideCameraUid === bUid ? null : state.rideCameraUid,
      ...utils,
      undoStack: [
        ...state.undoStack.slice(-29),
        { type: 'remove', building: existing, moneyDelta: refund, constructionCostDelta: 0 },
      ],
      redoStack: [],
    });
    scheduleAutoBackup(get);
  },

  copySelectedBuilding: () => {
    const state = get();
    const b = state.buildings.find((item) => item.uid === state.selectedBuildingUid);
    if (!b) return;
    soundEngine.playClick();
    set({
      clipboardDefId: b.defId,
      clipboardConfig: {
        rotation: b.rotation,
        scale: b.scale,
        primaryColor: b.primaryColor,
        accentColor: b.accentColor,
        materialFinish: b.materialFinish,
        maxQueueLimit: b.maxQueueLimit,
      },
    });
    const def = BUILDING_MAP.get(b.defId);
    state.pushNotification('Đã sao chép', `Đã copy mẫu ${def?.name ?? 'công trình'}. Chọn vị trí để đặt!`, 'info');
  },

  pasteBuilding: () => {
    const state = get();
    if (!state.clipboardDefId) return;
    soundEngine.playClick();
    set({
      selectedCatalogId: state.clipboardDefId,
      toolMode: 'build',
      buildRotation: state.clipboardConfig?.rotation ?? 0,
      buildScale: state.clipboardConfig?.scale ?? 1,
      buildColor: state.clipboardConfig?.primaryColor ?? '#e11d48',
      buildFinish: state.clipboardConfig?.materialFinish ?? 'standard',
    });
  },

  addPathTile: (gx, gz) => {
    const state = get();
    const key = `${gx},${gz}`;
    if (state.paths.some((p) => p.key === key)) return false;
    const x = gx * GRID_SIZE;
    const z = gz * GRID_SIZE;
    const inZone = state.zones.some(
      (zone) => zone.unlocked && x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ,
    );
    if (!inZone) return false;
    if (state.money < 25) return false;
    const node = makePath(gx, gz, state.pathStyle);
    soundEngine.playClick();
    set({
      money: state.money - 25,
      paths: [...state.paths, node],
      todayEconomy: {
        ...state.todayEconomy,
        constructionCost: state.todayEconomy.constructionCost + 25,
      },
      undoStack: [
        ...state.undoStack.slice(-29),
        { type: 'path_add', pathNode: node, moneyDelta: -25, constructionCostDelta: 25 },
      ],
      redoStack: [],
    });
    scheduleAutoBackup(get);
    return true;
  },

  removePathTile: (key) => {
    const state = get();
    const node = state.paths.find((p) => p.key === key);
    if (!node) return;
    soundEngine.playDemolish();
    set({
      money: state.money + 15,
      paths: state.paths.filter((p) => p.key !== key),
      undoStack: [
        ...state.undoStack.slice(-29),
        { type: 'path_remove', pathNode: node, moneyDelta: 15, constructionCostDelta: 0 },
      ],
      redoStack: [],
    });
    scheduleAutoBackup(get);
  },

  unlockZone: (zoneId) => {
    const state = get();
    const zone = state.zones.find((z) => z.id === zoneId);
    if (!zone || zone.unlocked) return false;
    if (state.money < zone.cost) {
      state.pushNotification('Không đủ tiền', `Cần $${zone.cost.toLocaleString()} để mở rộng ${zone.name}.`, 'warning');
      return false;
    }
    soundEngine.playQuestComplete();
    set({
      money: state.money - zone.cost,
      xp: state.xp + 120,
      level: getLevelFromXp(state.xp + 120),
      zones: state.zones.map((z) => (z.id === zoneId ? { ...z, unlocked: true } : z)),
    });
    state.pushNotification('Mở rộng đất thành công!', `Đã mở khóa ${zone.name}.`, 'success');
    scheduleAutoBackup(get);
    return true;
  },

  hireStaff: (role) => {
    const state = get();
    if (state.staff.length >= MAX_STAFF) {
      state.pushNotification('Đạt giới hạn nhân sự', `Công viên hỗ trợ tối đa ${MAX_STAFF} nhân viên hoạt động trực tiếp.`, 'warning');
      return false;
    }
    const info = STAFF_ROLE_INFO[role];
    const hireFee = info.baseSalary * 2;
    if (state.money < hireFee) {
      state.pushNotification('Không đủ chi phí tuyển dụng', `Cần $${hireFee} phí tuyển ${info.label}.`, 'warning');
      return false;
    }
    const name = STAFF_NAMES[(state.staff.length + Math.floor(Math.random() * 10)) % STAFF_NAMES.length];
    const member = hydrateStaffMember(
      {
        id: uid('st'),
        name,
        role,
        salaryPerDay: info.baseSalary,
        skill: 65 + Math.floor(Math.random() * 25),
        efficiency: 0.95 + Math.random() * 0.25,
        hiredDay: state.day,
        x: (Math.random() - 0.5) * 4,
        z: 32 + Math.random() * 2,
        currentTask: `Nhận ca · ${info.label}`,
        taskState: 'moving',
      },
      state.staff.length,
    );
    soundEngine.playBuild();
    set({
      money: state.money - hireFee,
      staff: [...state.staff, member],
    });
    scheduleAutoBackup(get);
    return true;
  },

  fireStaff: (id) => {
    soundEngine.playClick();
    set((s) => ({
      staff: s.staff.filter((m) => m.id !== id),
      selectedStaffId: s.selectedStaffId === id ? null : s.selectedStaffId,
      followTarget: s.followTarget?.kind === 'staff' && s.followTarget.id === id ? null : s.followTarget,
    }));
    scheduleAutoBackup(get);
  },

  adjustStaffSalary: (id, salary) => {
    set((s) => ({
      staff: s.staff.map((m) => {
        if (m.id !== id) return m;
        const base = STAFF_ROLE_INFO[m.role].baseSalary;
        const eff = Math.max(0.6, Math.min(1.5, 0.8 + (salary / base) * 0.25 + (m.skill - 65) * 0.004));
        return { ...m, salaryPerDay: salary, efficiency: Number(eff.toFixed(2)) };
      }),
    }));
  },

  assignStaffZone: (id, zoneId) => {
    soundEngine.playClick();
    set((s) => ({
      staff: s.staff.map((m) =>
        m.id === id
          ? { ...m, assignedZoneId: zoneId, targetUid: null, waypoints: undefined, workTimer: 0 }
          : m,
      ),
    }));
  },

  trainStaff: (id) => {
    const state = get();
    const member = state.staff.find((m) => m.id === id);
    if (!member) return false;
    if (member.skill >= 100) {
      state.pushNotification('Kỹ năng tối đa', `${member.name} đã đạt kỹ năng chuyên môn cao nhất.`, 'info');
      return false;
    }
    const cost = 120;
    if (state.money < cost) {
      state.pushNotification('Không đủ ngân sách', `Cần $${cost} để đào tạo nâng cao kỹ năng cho ${member.name}.`, 'warning');
      return false;
    }
    soundEngine.playQuestComplete();
    set({
      money: state.money - cost,
      staff: state.staff.map((m) => {
        if (m.id !== id) return m;
        const nextSkill = Math.min(100, m.skill + 10);
        const nextEff = Number(Math.min(1.5, m.efficiency + 0.08).toFixed(2));
        return { ...m, skill: nextSkill, efficiency: nextEff };
      }),
    });
    scheduleAutoBackup(get);
    return true;
  },

  addSightseeingTram: () => {
    const state = get();
    if (state.trams.length >= MAX_TRAMS) {
      state.pushNotification('Đội xe điện đã tối đa', `Công viên hỗ trợ tối đa ${MAX_TRAMS} xe điện tham quan cùng lúc.`, 'info');
      return false;
    }
    const cost = 800;
    if (state.money < cost) {
      state.pushNotification('Không đủ ngân sách', `Cần $${cost} để bổ sung thêm xe điện tham quan.`, 'warning');
      return false;
    }
    soundEngine.playBuild();
    const newTram = createStarterTram(state.buildings, state.paths, state.trams.length);
    set({
      money: state.money - cost,
      trams: [...state.trams, newTram],
      todayEconomy: {
        ...state.todayEconomy,
        constructionCost: state.todayEconomy.constructionCost + cost,
      },
    });
    state.pushNotification('Thêm Xe điện Tham quan!', `${newTram.name} đã bắt đầu đón khách tham quan quanh công viên.`, 'success', newTram.x, newTram.z);
    scheduleAutoBackup(get);
    return true;
  },

  launchParade: (modeOverride) => {
    const state = get();
    if (state.parade?.active) {
      if (modeOverride && state.parade.transportMode !== modeOverride) {
        const modeLabels: Record<ParadeTransportMode, string> = {
          march: 'Đi bộ hành quân',
          cavalry: 'Cảnh sát kỵ binh (Cưỡi ngựa)',
          moto: 'Mô-tô tuần tra',
        };
        set({
          parade: {
            ...state.parade,
            transportMode: modeOverride,
          },
        });
        soundEngine.playClick();
        state.pushNotification('Đổi đội hình diễu binh', `Đoàn cảnh sát chuyển sang chế độ ${modeLabels[modeOverride]}.`, 'info', state.parade.x, state.parade.z);
        return true;
      }
      state.pushNotification('Đoàn diễu binh đang diễn ra', 'Đoàn 1 người cầm cờ + 6 chiến sĩ đang diễu hành trên đại lộ lớn!', 'info', state.parade.x, state.parade.z);
      return false;
    }
    const chosenMode = modeOverride ?? PARADE_MODES[paradeModeCycle % PARADE_MODES.length];
    paradeModeCycle++;
    const route = buildParadeRouteWaypoints(state.buildings, state.paths);
    const startX = 0;
    const startZ = 31;
    const first = route[0] ?? [0, 24];
    const heading = Math.atan2(first[0] - startX, first[1] - startZ);
    const estSpeed = chosenMode === 'moto' ? 5.4 : chosenMode === 'cavalry' ? 4.25 : 3.1;
    const estLen = estimateParadeRouteLength(startX, startZ, route);
    const lifeTimer = Math.max(75, Math.min(340, estLen / estSpeed + 28));
    const paradeObj: ParkParadeState = {
      active: true,
      transportMode: chosenMode,
      x: startX,
      z: startZ,
      targetX: first[0],
      targetZ: first[1],
      heading,
      walkPhase: 0,
      routeIdx: 0,
      lifeTimer,
      waypoints: route.slice(1),
      members: createParadeMembers(startX, startZ, heading),
    };
    soundEngine.playParadeFanfare();
    const shouldNightFireworks = (liveTimeOfDay >= 18.0 || liveTimeOfDay < 4.5) && !state.fireworksActive;
    set({
      parade: paradeObj,
      ...(shouldNightFireworks ? { fireworksActive: true, fireworksTimer: 32 } : {}),
    });
    const modeDesc =
      chosenMode === 'cavalry'
        ? 'Cưỡi ngựa kỵ binh'
        : chosenMode === 'moto'
          ? 'Xe mô-tô cảnh sát'
          : 'Đi bộ quân phục';
    state.pushNotification(
      'Đoàn diễu binh cảnh sát khởi hành!',
      `Đội hình 1 người cầm cờ Việt Nam + 6 chiến sĩ (${modeDesc}) đang diễu hành khắp các tuyến đường công viên.`,
      'success',
      startX,
      startZ,
    );
    return true;
  },

  toggleFireworks: (force) => {
    const state = get();
    const nextActive = force !== undefined ? force : !state.fireworksActive;
    soundEngine.playClick();
    if (nextActive) {
      const plaza = state.buildings.find((b) => b.defId === 'firework_plaza' && b.isOpen);
      set({ fireworksActive: true, fireworksTimer: 38 });
      state.pushNotification(
        'Bắn pháo hoa lễ hội!',
        'Màn trình diễn pháo hoa nghệ thuật rực rỡ đã được kích hoạt trên bầu trời công viên.',
        'success',
        plaza ? plaza.x : 0,
        plaza ? plaza.z : 12,
      );
    } else {
      set({ fireworksActive: false, fireworksTimer: 0 });
    }
  },

  claimQuestReward: (questId) => {
    const state = get();
    const q = state.quests.find((item) => item.id === questId);
    if (!q || !q.completed || q.claimed) return;
    soundEngine.playQuestComplete();
    const nextXp = state.xp + q.rewardXp;
    set({
      money: state.money + q.rewardCash,
      xp: nextXp,
      level: getLevelFromXp(nextXp),
      quests: state.quests.map((item) => (item.id === questId ? { ...item, claimed: true } : item)),
    });
    state.pushNotification('Nhận thưởng nhiệm vụ', `+ $${q.rewardCash.toLocaleString()} & +${q.rewardXp} XP`, 'success');
  },

  dismissNotification: (id) => {
    set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) }));
  },

  pushNotification: (title, message, type = 'info', focusX, focusZ) => {
    const now = Date.now();
    const notif: ParkNotification = {
      id: uid('n'),
      title,
      message,
      type,
      timestamp: now,
      focusX,
      focusZ,
    };
    set((s) => {
      const hasDup = s.notifications.some(
        (existing) => existing.title === title && existing.message === message && now - existing.timestamp < 3000,
      );
      if (hasDup) return s;
      return { notifications: [...s.notifications, notif].slice(-6) };
    });
  },

  undo: () => {
    const state = get();
    const last = state.undoStack[state.undoStack.length - 1];
    if (!last) return;
    const mDelta = last.moneyDelta ?? 0;
    const cDelta = last.constructionCostDelta ?? 0;
    if (state.money - mDelta < 0) {
      state.pushNotification('Không đủ ngân sách hoàn tác', 'Số dư không đủ để hoàn lại khoản tiền đã nhận trước đó.', 'warning');
      return;
    }

    soundEngine.playClick();
    let buildings = [...state.buildings];
    let paths = [...state.paths];

    if (last.type === 'place' && last.building) {
      buildings = buildings.filter((b) => b.uid !== last.building!.uid);
    } else if (last.type === 'remove' && last.building) {
      buildings = [...buildings, last.building];
    } else if (last.type === 'modify' && last.previousBuilding) {
      buildings = buildings.map((b) => (b.uid === last.previousBuilding!.uid ? last.previousBuilding! : b));
    } else if (last.type === 'path_add' && last.pathNode) {
      paths = paths.filter((p) => p.key !== last.pathNode!.key);
    } else if (last.type === 'path_remove' && last.pathNode) {
      paths = [...paths, last.pathNode];
    }

    const utils = computeUtilities(buildings);
    set({
      money: state.money - mDelta,
      todayEconomy: {
        ...state.todayEconomy,
        constructionCost: Math.max(0, state.todayEconomy.constructionCost - cDelta),
      },
      buildings,
      paths,
      ...utils,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack.slice(-29), last],
    });
    scheduleAutoBackup(get);
  },

  redo: () => {
    const state = get();
    const next = state.redoStack[state.redoStack.length - 1];
    if (!next) return;
    const mDelta = next.moneyDelta ?? 0;
    const cDelta = next.constructionCostDelta ?? 0;
    if (state.money + mDelta < 0) {
      state.pushNotification('Không đủ ngân sách làm lại', 'Số dư không đủ để thực hiện lại thao tác xây dựng này.', 'warning');
      return;
    }

    soundEngine.playClick();
    let buildings = [...state.buildings];
    let paths = [...state.paths];

    if (next.type === 'place' && next.building) {
      buildings = [...buildings, next.building];
    } else if (next.type === 'remove' && next.building) {
      buildings = buildings.filter((b) => b.uid !== next.building!.uid);
    } else if (next.type === 'modify' && next.building) {
      buildings = buildings.map((b) => (b.uid === next.building!.uid ? next.building! : b));
    } else if (next.type === 'path_add' && next.pathNode) {
      paths = [...paths, next.pathNode];
    } else if (next.type === 'path_remove' && next.pathNode) {
      paths = paths.filter((p) => p.key !== next.pathNode!.key);
    }

    const utils = computeUtilities(buildings);
    set({
      money: state.money + mDelta,
      todayEconomy: {
        ...state.todayEconomy,
        constructionCost: state.todayEconomy.constructionCost + cDelta,
      },
      buildings,
      paths,
      ...utils,
      redoStack: state.redoStack.slice(0, -1),
      undoStack: [...state.undoStack.slice(-29), next],
    });
    scheduleAutoBackup(get);
  },

  tickSimulation: (dt) => {
    const state = get();
    if (state.gameSpeed === 0) return;
    const scaledDt = Math.min(dt, 0.1) * state.gameSpeed;

    // 1. Synchronize day/night cycle with the user's real local timezone clock (24/7 operation)
    const nextTime = getRealLocalTimeHours();
    const realDateKey = getRealDateKey();
    let nextDay = state.day;
    let rolledDay = false;
    if (realDateKey !== lastRealDateKey) {
      lastRealDateKey = realDateKey;
      nextDay += 1;
      rolledDay = true;
    }
    liveTimeOfDay = nextTime;
    uiTimeCommitAcc += dt;
    if (state.activePlayerNpcId !== null) {
      playerStayEarnAcc += Math.min(dt, 0.25);
    } else {
      playerStayEarnAcc = 0;
    }

    const isLateNightCurfew = false;
    const isLodgingCheckInWindow = nextTime >= 20.5 || nextTime < 5.5;

    // Fireworks Show Event-Only Timer & Scheduled Evening Event (~20:30 when firework_plaza exists)
    let nextFireworksActive = state.fireworksActive;
    let nextFireworksTimer = state.fireworksTimer;
    let fireworksDirty = false;
    if (nextFireworksActive) {
      nextFireworksTimer -= scaledDt;
      if (nextFireworksTimer <= 0) {
        nextFireworksActive = false;
        nextFireworksTimer = 0;
        fireworksDirty = true;
      }
    } else if (nextTime >= 20.5 && nextTime < 21.4 && lastFireworkNightDay !== nextDay) {
      const hasPlaza = state.buildings.some((b) => b.defId === 'firework_plaza' && b.isOpen);
      if (hasPlaza) {
        lastFireworkNightDay = nextDay;
        nextFireworksActive = true;
        nextFireworksTimer = 36;
        fireworksDirty = true;
      }
    }

    // 2. Smooth NPC movement, path-following, queuing, ride mounting, lodging, and sightseeing
    const npcs = state.npcs;
    const buildings = state.buildings;
    const buildingByUid = new Map<string, PlacedBuilding>();
    const attractions: PlacedBuilding[] = [];
    const scenicSpots: PlacedBuilding[] = [];
    const lodgingVenues: PlacedBuilding[] = [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      buildingByUid.set(b.uid, b);
      const d = BUILDING_MAP.get(b.defId);
      if (!d || !b.isOpen || b.condition <= 15) continue;
      if (!isBuildingOperatingNow(b, nextTime, d)) continue;
      if (isLodgingBuilding(d.id)) {
        lodgingVenues.push(b);
      }
      if (
        d.category === 'rides' ||
        d.category === 'entertainment' ||
        d.category === 'services' ||
        d.id === 'park_bench' ||
        d.id === 'gazebo_pavilion' ||
        d.id === 'monorail_station'
      ) {
        attractions.push(b);
      }
      if (SCENIC_VIEW_IDS.has(d.id)) {
        if (!isLateNightCurfew || d.id === 'firework_plaza') {
          scenicSpots.push(b);
        }
      }
    }

    // Build spatial crowd density grid (4m cells) for Smart Guest AI
    const tileCrowd = new Map<string, number>();
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      const gx = Math.round(n.x / GRID_SIZE);
      const gz = Math.round(n.z / GRID_SIZE);
      const key = `${gx},${gz}`;
      tileCrowd.set(key, (tileCrowd.get(key) ?? 0) + 1);
    }

    // Track active riders/occupants/photo viewers, inbound walkers, seat assignments & waiting queues per building
    const occupantCount = new Map<string, number>();
    const inboundCount = new Map<string, number>();
    const occupiedSeatsByBuilding = new Map<string, Set<number>>();
    const queueList = new Map<string, NpcVisitor[]>();
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      if (!n.targetBuildingUid) continue;
      if (
        n.state === 'riding' ||
        n.state === 'eating' ||
        n.state === 'shopping' ||
        n.state === 'resting' ||
        n.state === 'photo'
      ) {
        occupantCount.set(n.targetBuildingUid, (occupantCount.get(n.targetBuildingUid) ?? 0) + 1);
        if (n.seatIndex !== undefined) {
          let seatSet = occupiedSeatsByBuilding.get(n.targetBuildingUid);
          if (!seatSet) {
            seatSet = new Set<number>();
            occupiedSeatsByBuilding.set(n.targetBuildingUid, seatSet);
          }
          seatSet.add(n.seatIndex);
        }
      } else if (n.state === 'queuing') {
        const list = queueList.get(n.targetBuildingUid);
        if (list) list.push(n);
        else queueList.set(n.targetBuildingUid, [n]);
      } else if (n.state === 'walking' || n.state === 'entering') {
        inboundCount.set(n.targetBuildingUid, (inboundCount.get(n.targetBuildingUid) ?? 0) + 1);
      }
    }

    const assignFreeSeat = (b: PlacedBuilding, def: BuildingDefinition): number => {
      const seatPool = RIDE_SEAT_COUNT_BY_DEF[def.id] ?? Math.max(8, def.capacity);
      let seatSet = occupiedSeatsByBuilding.get(b.uid);
      if (!seatSet) {
        seatSet = new Set<number>();
        occupiedSeatsByBuilding.set(b.uid, seatSet);
      }
      for (let sIdx = 0; sIdx < seatPool; sIdx++) {
        if (!seatSet.has(sIdx)) {
          seatSet.add(sIdx);
          return sIdx;
        }
      }
      const fallback = Math.floor(Math.random() * seatPool);
      seatSet.add(fallback);
      return fallback;
    };

    let ticketRevDelta = 0;
    let rideRevDelta = 0;
    let serviceRevDelta = 0;
    const revByBuilding = new Map<string, { rev: number; served: number }>();
    const newlyDroppedLitter: LitterSpot[] = [];

    // Active fire cordon perimeters (activated once fire truck nears/arrives or firefighters deploy)
    const activeCordonUids = new Set<string>();
    const activeCordons: {
      uid: string;
      x: number;
      z: number;
      hw: number;
      hd: number;
      cosR: number;
      sinR: number;
      invCos: number;
      invSin: number;
    }[] = [];
    for (let fi = 0; fi < state.fires.length; fi++) {
      const f = state.fires[fi];
      const hasTruckNear = state.fireTrucks.some(
        (t) => t.fireId === f.id && (t.state === 'spraying' || Math.hypot(t.x - f.x, t.z - f.z) < 26),
      );
      const hasFfCrew = state.firefighters.some((ff) => ff.fireId === f.id);
      if (f.extinguishing || hasTruckNear || hasFfCrew) {
        activeCordonUids.add(f.buildingUid);
        const fb = buildingByUid.get(f.buildingUid);
        const fd = fb ? BUILDING_MAP.get(fb.defId) : null;
        if (fb && fd) {
          activeCordons.push({
            uid: fb.uid,
            x: fb.x,
            z: fb.z,
            hw: (fd.size[0] * fb.scale) * 0.5 + 2.75,
            hd: (fd.size[1] * fb.scale) * 0.5 + 2.75,
            cosR: Math.cos(-fb.rotation),
            sinR: Math.sin(-fb.rotation),
            invCos: Math.cos(fb.rotation),
            invSin: Math.sin(fb.rotation),
          });
        }
      }
    }
    const cordonSig = activeCordonUids.size > 0 ? Array.from(activeCordonUids).sort().join('|') : '';
    ensureBuildingColliderGrid(buildings, activeCordonUids, cordonSig);

    const assignTargetWithRoute = (npc: NpcVisitor, pick: { x: number; z: number; buildingUid: string | null }) => {
      const wps = computePedestrianWaypoints(
        npc.x,
        npc.z,
        pick.x,
        pick.z,
        buildings,
        state.paths,
        activeCordonUids,
        cordonSig,
        tileCrowd,
        pick.buildingUid ?? undefined,
      );
      if (wps.length > 0) {
        wps.push([pick.x, pick.z]);
        npc.waypoints = wps;
        const first = wps.shift()!;
        npc.targetX = first[0];
        npc.targetZ = first[1];
      } else {
        npc.waypoints = undefined;
        npc.targetX = pick.x;
        npc.targetZ = pick.z;
      }
      npc.targetBuildingUid = pick.buildingUid;
      if (pick.buildingUid) {
        inboundCount.set(pick.buildingUid, (inboundCount.get(pick.buildingUid) ?? 0) + 1);
      }
    };

    const recordRecentVisit = (npc: NpcVisitor, bUid: string) => {
      const prev = npc.recentBuildingUids ?? [];
      if (prev[prev.length - 1] !== bUid) {
        npc.recentBuildingUids = [...prev.slice(-2), bUid];
      }
    };

    const restaurantStaffEff = state.staff
      .filter((s) => s.role === 'restaurant_staff')
      .reduce((acc, s) => acc + s.efficiency, 0);

    const nowRealMs = Date.now();

    const triggerStaffCourtesy = (
      guest: NpcVisitor,
      building: PlacedBuilding | null | undefined,
      kind: 'welcome' | 'thankyou',
    ) => {
      if (!building) return;
      const gx = guest.x;
      const gz = guest.z;
      let chosenStaff: StaffMember | null = null;
      let bestDist = 11.5;
      for (let si = 0; si < state.staff.length; si++) {
        const sm = state.staff[si];
        if (
          sm.assignedBuildingUid !== building.uid &&
          sm.role !== 'ticket_seller' &&
          sm.role !== 'restaurant_staff' &&
          sm.role !== 'promoter'
        ) {
          continue;
        }
        const d = Math.hypot((sm.x ?? building.x) - building.x, (sm.z ?? building.z) - building.z);
        if (sm.assignedBuildingUid === building.uid) {
          chosenStaff = sm;
          break;
        }
        if (d < bestDist) {
          bestDist = d;
          chosenStaff = sm;
        }
      }
      if (!chosenStaff) return;
      const guestLabel = guest.displayName?.trim() || `Khách #${guest.id}`;
      chosenStaff.heading = Math.atan2(gx - (chosenStaff.x ?? gx), gz - (chosenStaff.z ?? gz));
      chosenStaff.animAction = 'bow';
      chosenStaff.animTimer = 2.1;
      chosenStaff.lastSpeechAt = nowRealMs;
      chosenStaff.speechExpiresAt = nowRealMs + 4500;
      chosenStaff.speechText =
        kind === 'welcome'
          ? `Chào mừng, ${guestLabel}!`
          : `Cám ơn, ${guestLabel} đã ghé tham quan!`;
      eventsDirty = true;
    };

    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      if (npc.ridingTramId) {
        npc.state = 'riding';
        npc.animAction = 'ride';
        npc.stateTimer = Math.max(0, npc.stateTimer - scaledDt);
        npc.walkPhase += scaledDt * 1.4;
        npc.hasUmbrella = false;
        npc.isYieldingVehicle = false;
        continue;
      }

      const isActivePlayer = npc.id === state.activePlayerNpcId;
      if (isActivePlayer && npc.isFainted) {
        npc.manualMoveDir = null;
        npc.waypoints = undefined;
        npc.state = 'resting';
        npc.animAction = 'faint';
        npc.animTimer = 2.0;
        npc.hasUmbrella = false;
        npc.isYieldingVehicle = false;
        // Gentle automatic recovery aid so fainted player never stays permanently soft-locked
        npc.energy = Math.min(100, npc.energy + scaledDt * 3.8);
        npc.hunger = Math.max(0, npc.hunger - scaledDt * 1.4);
        npc.thirst = Math.max(0, npc.thirst - scaledDt * 1.6);
        npc.bladder = Math.max(0, npc.bladder - scaledDt * 1.4);
        npc.hygiene = Math.max(0, (npc.hygiene ?? 15) - scaledDt * 1.4);
        if (npc.energy >= 28 && getNpcLivingNeedsPercent(npc) >= 28) {
          npc.isFainted = false;
          npc.faintedReason = null;
          npc.state = 'walking';
          npc.animAction = 'idle';
          npc.animTimer = 0.8;
          npc.lastChatText = 'Đã hồi sức!';
          npc.lastChatExpiresAt = nowRealMs + 3500;
        }
        continue;
      }

      const isRunOverride = Boolean(npc.runUntil && npc.runUntil > nowRealMs);
      if (!isRunOverride && npc.runUntil) {
        npc.runUntil = undefined;
      }

      // Live viewer direct joystick / chat directional steering
      if (npc.manualMoveDir && npc.manualMoveDir.expiresAt > nowRealMs) {
        const md = npc.manualMoveDir;
        const mag = Math.hypot(md.dx, md.dz);
        if (mag > 0.05) {
          if (npc.state === 'queuing' && npc.targetBuildingUid) {
            const qArr = queueList.get(npc.targetBuildingUid);
            if (qArr) {
              const rm = qArr.indexOf(npc);
              if (rm !== -1) qArr.splice(rm, 1);
            }
          }
          if (npc.animAction === 'sit' || npc.animAction === 'lie' || npc.animAction === 'sleep' || npc.animAction === 'pickup') {
            npc.animTimer = 0;
          }
          const fastRun = Boolean(md.run || isRunOverride);
          if (npc.heldItem === 'laser_gun' || npc.heldItem === 'food_tray') {
            npc.heldItem = 'none';
          }
          npc.state = 'walking';
          npc.targetBuildingUid = null;
          npc.waypoints = undefined;
          npc.seatIndex = undefined;
          npc.isYieldingVehicle = false;
          const nx = md.dx / mag;
          const nz = md.dz / mag;
          const fatigueFactor = isActivePlayer && npc.energy < 25 ? 0.78 : 1;
          const moveSpd = Math.max(2.6, npc.speed) * (fastRun ? 1.65 : 1.18) * fatigueFactor;
          npc.x = Math.max(-72, Math.min(72, npc.x + nx * moveSpd * scaledDt));
          npc.z = Math.max(-72, Math.min(34, npc.z + nz * moveSpd * scaledDt));
          npc.targetX = npc.x;
          npc.targetZ = npc.z;
          npc.heading = Math.atan2(nx, nz);
          npc.walkPhase += scaledDt * (fastRun ? 12.2 : 9.2);
          npc.animAction = fastRun ? 'run' : 'walk';
          npc.hasUmbrella = state.weather === 'rain';
          if (isActivePlayer) {
            npc.energy = Math.max(0, npc.energy - (fastRun ? 0.75 : 0.28) * scaledDt);
          }
          resolveCharacterBuildingCollision(npc, null);
          continue;
        }
      } else if (npc.manualMoveDir) {
        npc.manualMoveDir = null;
      }

      const isRestingPosture =
        (npc.animTimer ?? 0) > 0 &&
        (npc.animAction === 'sit' || npc.animAction === 'lie' || npc.animAction === 'sleep');
      const isActionFrozen =
        (npc.animTimer ?? 0) > 0 &&
        (npc.animAction === 'sit' || npc.animAction === 'lie' || npc.animAction === 'sleep' || npc.animAction === 'pickup');
      const playerShouldStandIdle =
        isActivePlayer && npc.state === 'walking' && !npc.targetBuildingUid && Math.hypot(npc.targetX - npc.x, npc.targetZ - npc.z) <= 0.65;

      // Active player resting energy replenishment (+1 sit, +2 lie, +5 sleep per sec)
      if (isActivePlayer && (isRestingPosture || npc.state === 'resting')) {
        const rate = npc.animAction === 'sleep' ? 5.0 : npc.animAction === 'lie' ? 2.0 : 1.0;
        npc.energy = Math.min(100, npc.energy + rate * scaledDt);
      }

      // Hands-free vehicle & parade yielding for the active player
      npc.isYieldingVehicle = false;
      let yieldedThisTick = false;
      if (isActivePlayer && state.playerHandsFree && !isActionFrozen && npc.state === 'walking') {
        const checkApproachYield = (vx: number, vz: number, vHeading: number, radius: number) => {
          const d = Math.hypot(npc.x - vx, npc.z - vz);
          if (d > radius) return false;
          const vFwdX = Math.sin(vHeading);
          const vFwdZ = Math.cos(vHeading);
          const toPlayerX = npc.x - vx;
          const toPlayerZ = npc.z - vz;
          const along = toPlayerX * vFwdX + toPlayerZ * vFwdZ;
          if (along < -2.0 || along > radius) return false;
          const sideSign = toPlayerX * vFwdZ - toPlayerZ * vFwdX >= 0 ? 1 : -1;
          npc.x += vFwdZ * sideSign * 2.1 * scaledDt;
          npc.z -= vFwdX * sideSign * 2.1 * scaledDt;
          npc.heading = Math.atan2(vx - npc.x, vz - npc.z);
          resolveCharacterBuildingCollision(npc, null);
          return true;
        };

        for (let ti = 0; ti < state.trams.length && !yieldedThisTick; ti++) {
          const tr = state.trams[ti];
          if (tr.state === 'cruising' && checkApproachYield(tr.x, tr.z, tr.heading, 4.8)) {
            yieldedThisTick = true;
          }
        }
        for (let fi = 0; fi < state.fireTrucks.length && !yieldedThisTick; fi++) {
          const ft = state.fireTrucks[fi];
          if (ft.state !== 'spraying' && checkApproachYield(ft.x, ft.z, ft.heading, 5.4)) {
            yieldedThisTick = true;
          }
        }
        if (!yieldedThisTick && state.parade?.active && checkApproachYield(state.parade.x, state.parade.z, state.parade.heading, 5.4)) {
          yieldedThisTick = true;
        }
        npc.isYieldingVehicle = yieldedThisTick;
      }

      const isMoving =
        !isActionFrozen &&
        !yieldedThisTick &&
        !playerShouldStandIdle &&
        (npc.state === 'walking' || npc.state === 'entering' || npc.state === 'leaving');
      const isRushing =
        isMoving &&
        (isRunOverride ||
          (state.weather === 'rain' && npc.ageGroup !== 'senior') ||
          (npc.guestProfile === 'thrill_seeker' && npc.energy > 55 && npc.id % 3 === 0));
      npc.walkPhase += scaledDt * (isRushing ? 12.2 : isMoving ? 8.5 : 1.5);
      npc.hasUmbrella = state.weather === 'rain';
      if ((npc.decisionCooldown ?? 0) > 0) {
        npc.decisionCooldown = Math.max(0, (npc.decisionCooldown ?? 0) - scaledDt);
      }
      if ((npc.animTimer ?? 0) > 0) {
        npc.animTimer = Math.max(0, (npc.animTimer ?? 0) - scaledDt);
      }

      // Compute semantic CharacterAnimAction across all procedural animations
      let nextAnim: CharacterAnimAction = 'idle';
      if ((npc.animTimer ?? 0) > 0 && npc.animAction) {
        nextAnim = npc.animAction;
      } else if (npc.state === 'riding') {
        nextAnim = 'ride';
      } else if (npc.state === 'resting') {
        nextAnim = npc.animAction === 'sleep' ? 'sleep' : npc.animAction === 'lie' ? 'lie' : 'sit';
      } else if (npc.state === 'eating') {
        nextAnim = 'eat';
      } else if (npc.state === 'shopping') {
        nextAnim = npc.socialGroup !== 'solo' ? 'talk' : 'idle';
      } else if (npc.state === 'photo') {
        nextAnim = 'take_photo';
      } else if (npc.state === 'queuing') {
        nextAnim = npc.mood === 'thrilled' && npc.id % 4 === 0 ? 'laugh' : 'queue';
      } else if (npc.state === 'leaving' && npc.satisfaction < 45) {
        nextAnim = 'disappointed';
      } else if (isMoving) {
        nextAnim = isRushing ? 'run' : 'walk';
      } else if (isActivePlayer && getNpcLivingNeedsPercent(npc) < 25) {
        nextAnim = 'pain';
      } else if (isActivePlayer && npc.energy < 25) {
        nextAnim = 'exhausted';
      }
      npc.animAction = nextAnim;

      if (npc.state === 'queuing') {
        const targetB = npc.targetBuildingUid ? buildingByUid.get(npc.targetBuildingUid) : null;
        const targetDef = targetB ? BUILDING_MAP.get(targetB.defId) : null;
        if (!targetB || !targetDef || !targetB.isOpen || targetB.condition <= 15 || !isBuildingOperatingNow(targetB, nextTime, targetDef)) {
          const qCur = targetB ? queueList.get(targetB.uid) : null;
          if (qCur) {
            const rm = qCur.indexOf(npc);
            if (rm !== -1) qCur.splice(rm, 1);
          }
          npc.state = 'walking';
          npc.targetBuildingUid = null;
          npc.seatIndex = undefined;
          const afterClosePick = pickNextGoalRespectingCurfew(
            npc,
            attractions,
            scenicSpots,
            lodgingVenues,
            state.paths,
            state.weather,
            nextTime,
            occupantCount,
            queueList,
            undefined,
            inboundCount,
          );
          if (afterClosePick.leavePark) {
            npc.state = 'leaving';
          }
          assignTargetWithRoute(npc, afterClosePick.pick);
          continue;
        }
        const qArr = queueList.get(targetB.uid) ?? [];
        const qIdx = Math.max(0, qArr.indexOf(npc));
        const maxQueueLimit = getEffectiveMaxQueue(targetB, targetDef);

        // Enforce customizable queue limit: excess queued guests leave line and stroll/sightsee nearby
        if (qIdx >= maxQueueLimit) {
          const rmIdx = qArr.indexOf(npc);
          if (rmIdx !== -1) qArr.splice(rmIdx, 1);
          npc.decisionCooldown = 11;
          npc.state = 'walking';
          npc.seatIndex = undefined;
          const browsePick = pickNearbyBrowseTarget(
            npc,
            targetB.uid,
            buildings,
            attractions,
            scenicSpots,
            state.paths,
            state.weather,
            occupantCount,
            queueList,
            inboundCount,
            nextTime,
          );
          assignTargetWithRoute(npc, browsePick);
          continue;
        }

        const sinR = Math.sin(targetB.rotation);
        const cosR = Math.cos(targetB.rotation);
        const distFromCenter = (targetDef.size[1] * targetB.scale) * 0.5 + 1.0 + qIdx * 0.72;
        const qx = targetB.x + sinR * distFromCenter;
        const qz = targetB.z + cosR * distFromCenter;
        npc.x = THREE_DAMP(npc.x, qx, 5, scaledDt);
        npc.z = THREE_DAMP(npc.z, qz, 5, scaledDt);
        npc.heading = Math.atan2(targetB.x - npc.x, targetB.z - npc.z);

        npc.stateTimer -= scaledDt;
        const maxCap = Math.max(4, Math.round(targetDef.capacity * (1 + (targetB.level - 1) * 0.25)));
        const curOcc = occupantCount.get(targetB.uid) ?? 0;
        const utilization = (curOcc + qArr.length) / maxCap;
        const estWait = qIdx * 2.1;
        const patienceLimit = 5.5 + (npc.patience ?? 60) * 0.14;

        // Smart Guest Crowd Re-routing: leave overloaded/slow queue to sightsee nearby or pick alternate ride
        if (qIdx >= 2 && (npc.decisionCooldown ?? 0) <= 0 && (utilization > 0.9 || estWait > patienceLimit)) {
          const rmIdx = qArr.indexOf(npc);
          if (rmIdx !== -1) qArr.splice(rmIdx, 1);
          npc.decisionCooldown = 14;
          npc.satisfaction = Math.max(15, npc.satisfaction - 1.5);
          npc.state = 'walking';
          const browsePick = pickNearbyBrowseTarget(
            npc,
            targetB.uid,
            buildings,
            attractions,
            scenicSpots,
            state.paths,
            state.weather,
            occupantCount,
            queueList,
            inboundCount,
          );
          assignTargetWithRoute(npc, browsePick);
          continue;
        }

        if (qIdx === 0 && curOcc < maxCap && npc.stateTimer <= 0) {
          // Board ride / enter attraction
          const price = targetB.ticketPrice;
          const fairRatio = targetDef.ticketPrice > 0 ? price / targetDef.ticketPrice : 1;
          if (fairRatio > 1.65 && Math.random() < 0.65) {
            const rmIdx = qArr.indexOf(npc);
            if (rmIdx !== -1) qArr.splice(rmIdx, 1);
            npc.satisfaction = Math.max(10, npc.satisfaction - 8);
            npc.decisionCooldown = 10;
            npc.targetBuildingUid = null;
            npc.state = 'walking';
            const pick = pickTargetForNpc(
              npc,
              attractions,
              scenicSpots,
              state.paths,
              state.weather,
              occupantCount,
              queueList,
              targetB.uid,
              inboundCount,
            );
            assignTargetWithRoute(npc, pick);
          } else if (npc.cash >= price) {
            const rmIdx = qArr.indexOf(npc);
            if (rmIdx !== -1) qArr.splice(rmIdx, 1);
            npc.cash -= price;
            recordRecentVisit(npc, targetB.uid);
          if (targetDef.category === 'services' && targetDef.id !== 'photo_studio') {
              if (isLodgingBuilding(targetDef.id)) {
                npc.state = 'resting';
                npc.lodgingCheckedIn = true;
                npc.seatIndex = undefined;
                npc.stateTimer = isLodgingCheckInWindow ? 20 + Math.random() * 14 : 6.5 + Math.random() * 3.0;
                npc.energy = 100;
                npc.hunger = Math.max(0, npc.hunger - 25);
                npc.thirst = Math.max(0, npc.thirst - 25);
                npc.bladder = 0;
                serviceRevDelta += price;
                npc.satisfaction = Math.min(100, npc.satisfaction + 12);
              } else {
                if (
                  targetDef.id === 'restaurant' ||
                  targetDef.id === 'cafe' ||
                  targetDef.id === 'ice_cream_stand' ||
                  targetDef.id === 'bakery_shop' ||
                  targetDef.id === 'juice_bar'
                ) {
                  npc.state = 'eating';
                  npc.hunger = Math.max(0, npc.hunger - (targetDef.id === 'ice_cream_stand' || targetDef.id === 'juice_bar' ? 38 : 58));
                  npc.thirst = Math.max(0, npc.thirst - (targetDef.id === 'ice_cream_stand' || targetDef.id === 'juice_bar' ? 66 : 56));
                } else {
                  npc.state = 'shopping';
                }
                const isPlayer = npc.id === state.activePlayerNpcId;
                npc.stateTimer = isPlayer
                  ? 6.5
                  : Math.max(2.4, 4.2 - Math.min(1.2, restaurantStaffEff * 0.35));
                npc.seatIndex = RIDE_SEAT_COUNT_BY_DEF[targetDef.id] ? assignFreeSeat(targetB, targetDef) : undefined;
                const venueProp = getVenueHeldItem(targetDef.id);
                if (venueProp) npc.heldItem = venueProp;
                serviceRevDelta += price;
                npc.satisfaction = Math.min(100, npc.satisfaction + (fairRatio <= 1.1 ? 9 : 4));
              }
            } else {
              npc.state = 'riding';
              npc.seatIndex = assignFreeSeat(targetB, targetDef);
              const venueProp = getVenueHeldItem(targetDef.id);
              if (venueProp) npc.heldItem = venueProp;
              npc.stateTimer = getRideDuration(targetDef.id);
              if (targetDef.category === 'services') serviceRevDelta += price;
              else rideRevDelta += price;
              const thrillBonus = (Math.max(20, targetDef.excitement) / 15) * (1 + (targetB.level - 1) * 0.25);
              npc.satisfaction = Math.min(100, npc.satisfaction + thrillBonus + (fairRatio <= 1.0 ? 2 : 0));
              npc.energy = Math.max(5, npc.energy - (targetDef.id === 'monorail_station' ? 4 : 12));
            }
            occupantCount.set(targetB.uid, curOcc + 1);
            const prev = revByBuilding.get(targetB.uid) ?? { rev: 0, served: 0 };
            revByBuilding.set(targetB.uid, { rev: prev.rev + price, served: prev.served + 1 });
            triggerStaffCourtesy(npc, targetB, 'welcome');
          } else {
            const rmIdx = qArr.indexOf(npc);
            if (rmIdx !== -1) qArr.splice(rmIdx, 1);
            npc.state = 'leaving';
            npc.seatIndex = undefined;
            assignTargetWithRoute(npc, { x: 0, z: 44, buildingUid: null });
          }
        } else if (npc.stateTimer < -10) {
          // Safeguard: never get stuck in queue
          const rmIdx = qArr.indexOf(npc);
          if (rmIdx !== -1) qArr.splice(rmIdx, 1);
          npc.satisfaction = Math.max(15, npc.satisfaction - 3);
          npc.decisionCooldown = 12;
          npc.state = 'walking';
          const alt = pickNearbyBrowseTarget(
            npc,
            targetB.uid,
            buildings,
            attractions,
            scenicSpots,
            state.paths,
            state.weather,
            occupantCount,
            queueList,
            inboundCount,
            nextTime,
          );
          assignTargetWithRoute(npc, alt);
        }
        continue;
      }

      if (isMoving) {
        if (npc.state === 'walking' && npc.targetBuildingUid) {
          const walkB = buildingByUid.get(npc.targetBuildingUid);
          const walkDef = walkB ? BUILDING_MAP.get(walkB.defId) : null;
          if (!walkB || !walkDef || !walkB.isOpen || walkB.condition <= 15 || !isBuildingOperatingNow(walkB, nextTime, walkDef)) {
            npc.targetBuildingUid = null;
            const reroute = pickNextGoalRespectingCurfew(
              npc,
              attractions,
              scenicSpots,
              lodgingVenues,
              state.paths,
              state.weather,
              nextTime,
              occupantCount,
              queueList,
              undefined,
              inboundCount,
            );
            if (reroute.leavePark) npc.state = 'leaving';
            assignTargetWithRoute(npc, reroute.pick);
          }
        }
        const dx = npc.targetX - npc.x;
        const dz = npc.targetZ - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.65) {
          const prevX = npc.x;
          const prevZ = npc.z;
          const moveSpeed = npc.speed * (isRunOverride ? 1.65 : 1);
          const step = Math.min(dist, moveSpeed * scaledDt);
          npc.x += (dx / dist) * step;
          npc.z += (dz / dist) * step;
          npc.heading = Math.atan2(dx, dz);

          const collided = resolveCharacterBuildingCollision(npc, null);

          // Smart obstacle-detour & stuck recovery if blocked by building or fire cordon
          let trk = pedStallTracker.get(npc.id);
          if (!trk) {
            trk = { lx: prevX, lz: prevZ, stuck: 0 };
            pedStallTracker.set(npc.id, trk);
          }
          const movedNet = Math.hypot(npc.x - prevX, npc.z - prevZ);
          if (collided || movedNet < step * 0.38) {
            trk.stuck += scaledDt;
          } else {
            trk.stuck = Math.max(0, trk.stuck - scaledDt * 2.5);
          }
          if (trk.stuck >= 0.45) {
            trk.stuck = 0;
            const finalGoal =
              npc.waypoints && npc.waypoints.length > 0
                ? npc.waypoints[npc.waypoints.length - 1]
                : ([npc.targetX, npc.targetZ] as [number, number]);
            // If their destination is now cordoned off due to fire, choose a safe new destination
            const hitActiveCordon = activeCordons.some(
              (c) =>
                Math.abs((finalGoal[0] - c.x) * c.cosR - (finalGoal[1] - c.z) * c.sinR) < c.hw &&
                Math.abs((finalGoal[0] - c.x) * c.sinR + (finalGoal[1] - c.z) * c.cosR) < c.hd,
            );
            if (hitActiveCordon) {
              const safePick = pickNextGoalRespectingCurfew(
                npc,
                attractions,
                scenicSpots,
                lodgingVenues,
                state.paths,
                state.weather,
                nextTime,
                occupantCount,
                queueList,
                npc.targetBuildingUid ?? undefined,
                inboundCount,
              );
              if (safePick.leavePark) npc.state = 'leaving';
              assignTargetWithRoute(npc, safePick.pick);
            } else {
              const detour = computePedestrianWaypoints(
                npc.x,
                npc.z,
                finalGoal[0],
                finalGoal[1],
                buildings,
                state.paths,
                activeCordonUids,
                cordonSig,
                tileCrowd,
                npc.targetBuildingUid ?? undefined,
              );
              if (detour.length > 0) {
                detour.push(finalGoal);
                npc.waypoints = detour;
                const firstWp = detour.shift()!;
                npc.targetX = firstWp[0];
                npc.targetZ = firstWp[1];
              } else {
                const altGoal = pickNextGoalRespectingCurfew(
                  npc,
                  attractions,
                  scenicSpots,
                  lodgingVenues,
                  state.paths,
                  state.weather,
                  nextTime,
                  occupantCount,
                  queueList,
                  npc.targetBuildingUid ?? undefined,
                  inboundCount,
                );
                if (altGoal.leavePark) npc.state = 'leaving';
                assignTargetWithRoute(npc, altGoal.pick);
              }
            }
          }
        } else if (npc.waypoints && npc.waypoints.length > 0) {
          const nextWp = npc.waypoints.shift()!;
          npc.targetX = nextWp[0];
          npc.targetZ = nextWp[1];
        } else {
          // Arrived at final destination
          if (npc.state === 'leaving') {
            npc.stateTimer = 0;
            npc.targetX = 0;
            npc.targetZ = 42;
          } else if (npc.state === 'entering') {
            const fairPrice = Math.max(12, state.reputation * 0.72);
            if (state.parkTicketPrice <= fairPrice * 1.45) {
              ticketRevDelta += state.parkTicketPrice;
              npc.cash = Math.max(0, npc.cash - state.parkTicketPrice);
              npc.state = 'walking';
              npc.stateTimer = 0.2;
              const goal = pickNextGoalRespectingCurfew(
                npc,
                attractions,
                scenicSpots,
                lodgingVenues,
                state.paths,
                state.weather,
                nextTime,
                occupantCount,
                queueList,
                undefined,
                inboundCount,
              );
              if (goal.leavePark) npc.state = 'leaving';
              assignTargetWithRoute(npc, goal.pick);
            } else {
              npc.satisfaction = Math.max(10, npc.satisfaction - 25);
              npc.state = 'leaving';
              npc.waypoints = undefined;
              npc.targetX = 0;
              npc.targetZ = 44;
            }
          } else if (npc.targetBuildingUid) {
            const targetB = buildingByUid.get(npc.targetBuildingUid);
            const targetDef = targetB ? BUILDING_MAP.get(targetB.defId) : null;
            if (targetB && targetDef && targetB.isOpen && targetB.condition > 15 && isBuildingOperatingNow(targetB, nextTime, targetDef)) {
              if (targetDef.id === 'park_bench') {
                npc.state = 'resting';
                npc.seatIndex = assignFreeSeat(targetB, targetDef);
                npc.stateTimer = 4.0;
                npc.heading = targetB.rotation;
                npc.energy = Math.min(100, npc.energy + 35);
                occupantCount.set(targetB.uid, (occupantCount.get(targetB.uid) ?? 0) + 1);
                recordRecentVisit(npc, targetB.uid);
              } else if (targetDef.id === 'gazebo_pavilion') {
                npc.state = 'resting';
                npc.seatIndex = assignFreeSeat(targetB, targetDef);
                npc.stateTimer = 4.2;
                npc.energy = Math.min(100, npc.energy + 42);
                npc.satisfaction = Math.min(100, npc.satisfaction + 4);
                occupantCount.set(targetB.uid, (occupantCount.get(targetB.uid) ?? 0) + 1);
                recordRecentVisit(npc, targetB.uid);
              } else if (
                targetDef.id === 'fountain' ||
                targetDef.id === 'park_statue' ||
                SCENIC_GARDEN_IDS.has(targetDef.id) ||
                targetDef.id === 'lake_pond' ||
                targetDef.id === 'flower_arch' ||
                targetDef.id === 'firework_plaza' ||
                targetDef.id === 'clock_tower' ||
                targetDef.id === 'bamboo_grove' ||
                targetDef.id === 'neon_heart_arch' ||
                targetDef.id === 'flower_carousel_bed'
              ) {
                const curScenicOcc = occupantCount.get(targetB.uid) ?? 0;
                if (
                  curScenicOcc >= getScenicCap(targetDef.id) ||
                  (isLateNightCurfew && targetDef.id !== 'firework_plaza' && targetDef.id !== 'neon_heart_arch')
                ) {
                  // Already enough viewers here (or late night) -> disperse or head to night/lodging goal
                  npc.state = 'walking';
                  npc.decisionCooldown = 8;
                  const altGoal = pickNextGoalRespectingCurfew(
                    npc,
                    attractions,
                    scenicSpots,
                    lodgingVenues,
                    state.paths,
                    state.weather,
                    nextTime,
                    occupantCount,
                    queueList,
                    targetB.uid,
                    inboundCount,
                  );
                  if (altGoal.leavePark) npc.state = 'leaving';
                  assignTargetWithRoute(npc, altGoal.pick);
                } else {
                  npc.state = 'photo';
                  npc.stateTimer = 2.0 + Math.random() * 0.9;
                  npc.heading = Math.atan2(targetB.x - npc.x, targetB.z - npc.z);
                  npc.satisfaction = Math.min(100, npc.satisfaction + (targetDef.id === 'firework_plaza' ? 5 : 3.5));
                  occupantCount.set(targetB.uid, curScenicOcc + 1);
                  recordRecentVisit(npc, targetB.uid);
                }
              } else if (targetDef.id === 'restroom') {
                npc.state = 'shopping';
                npc.stateTimer = 2.2;
                npc.bladder = 0;
                npc.satisfaction = Math.min(100, npc.satisfaction + 6);
                recordRecentVisit(npc, targetB.uid);
                if (targetB.ticketPrice > 0 && npc.cash >= targetB.ticketPrice) {
                  serviceRevDelta += targetB.ticketPrice;
                  npc.cash = Math.max(0, npc.cash - targetB.ticketPrice);
                  const prev = revByBuilding.get(targetB.uid) ?? { rev: 0, served: 0 };
                  revByBuilding.set(targetB.uid, { rev: prev.rev + targetB.ticketPrice, served: prev.served + 1 });
                }
              } else {
                const qArr = queueList.get(targetB.uid) ?? [];
                const maxCap = Math.max(4, Math.round(targetDef.capacity * (1 + (targetB.level - 1) * 0.25)));
                const maxQueueLimit = getEffectiveMaxQueue(targetB, targetDef);
                const curOcc = occupantCount.get(targetB.uid) ?? 0;

                if (curOcc < maxCap && qArr.length === 0) {
                  // Seat is free & no line ahead -> board directly
                  const price = targetB.ticketPrice;
                  const fairRatio = targetDef.ticketPrice > 0 ? price / targetDef.ticketPrice : 1;
                  if (fairRatio > 1.65 && Math.random() < 0.65) {
                    npc.satisfaction = Math.max(10, npc.satisfaction - 8);
                    npc.decisionCooldown = 10;
                    const goal = pickNextGoalRespectingCurfew(
                      npc,
                      attractions,
                      scenicSpots,
                      lodgingVenues,
                      state.paths,
                      state.weather,
                      nextTime,
                      occupantCount,
                      queueList,
                      targetB.uid,
                      inboundCount,
                    );
                    if (goal.leavePark) npc.state = 'leaving';
                    assignTargetWithRoute(npc, goal.pick);
                  } else if (npc.cash >= price) {
                    npc.cash -= price;
                    recordRecentVisit(npc, targetB.uid);
                    if (targetDef.category === 'services' && targetDef.id !== 'photo_studio') {
                      if (isLodgingBuilding(targetDef.id)) {
                        npc.state = 'resting';
                        npc.lodgingCheckedIn = true;
                        npc.seatIndex = undefined;
                        npc.stateTimer = isLodgingCheckInWindow ? 20 + Math.random() * 14 : 6.5 + Math.random() * 3.0;
                        npc.energy = 100;
                        npc.hunger = Math.max(0, npc.hunger - 25);
                        npc.thirst = Math.max(0, npc.thirst - 25);
                        npc.bladder = 0;
                        serviceRevDelta += price;
                        npc.satisfaction = Math.min(100, npc.satisfaction + 12);
                      } else {
                        if (
                          targetDef.id === 'restaurant' ||
                          targetDef.id === 'cafe' ||
                          targetDef.id === 'ice_cream_stand' ||
                          targetDef.id === 'bakery_shop' ||
                          targetDef.id === 'juice_bar'
                        ) {
                          npc.state = 'eating';
                          const hDrop =
                            targetDef.id === 'ice_cream_stand' || targetDef.id === 'juice_bar'
                              ? 36
                              : targetDef.id === 'bakery_shop'
                                ? 52
                                : 58;
                          const tDrop = targetDef.id === 'juice_bar' || targetDef.id === 'ice_cream_stand' ? 68 : 56;
                          npc.hunger = Math.max(0, npc.hunger - hDrop);
                          npc.thirst = Math.max(0, npc.thirst - tDrop);
                        } else if (targetDef.id === 'atm_kiosk') {
                          npc.state = 'shopping';
                          npc.cash = Math.min(240, npc.cash + 55);
                        } else {
                          npc.state = 'shopping';
                        }
                        const isPlayer = npc.id === state.activePlayerNpcId;
                        npc.stateTimer = isPlayer
                          ? 6.5
                          : Math.max(2.4, 4.2 - Math.min(1.2, restaurantStaffEff * 0.35));
                        npc.seatIndex = RIDE_SEAT_COUNT_BY_DEF[targetDef.id] ? assignFreeSeat(targetB, targetDef) : undefined;
                        const venueProp = getVenueHeldItem(targetDef.id);
                        if (venueProp) npc.heldItem = venueProp;
                        serviceRevDelta += price;
                        npc.satisfaction = Math.min(100, npc.satisfaction + 8);
                      }
                    } else {
                      npc.state = 'riding';
                      npc.seatIndex = assignFreeSeat(targetB, targetDef);
                      const venueProp = getVenueHeldItem(targetDef.id);
                      if (venueProp) npc.heldItem = venueProp;
                      npc.stateTimer = getRideDuration(targetDef.id);
                      if (targetDef.category === 'services') serviceRevDelta += price;
                      else rideRevDelta += price;
                      const thrillBonus = (Math.max(20, targetDef.excitement) / 15) * (1 + (targetB.level - 1) * 0.25);
                      npc.satisfaction = Math.min(100, npc.satisfaction + thrillBonus);
                      npc.energy = Math.max(5, npc.energy - (targetDef.id === 'monorail_station' ? 4 : 12));
                    }
                    occupantCount.set(targetB.uid, curOcc + 1);
                    const prev = revByBuilding.get(targetB.uid) ?? { rev: 0, served: 0 };
                    revByBuilding.set(targetB.uid, { rev: prev.rev + price, served: prev.served + 1 });
                    triggerStaffCourtesy(npc, targetB, 'welcome');
                  } else {
                    npc.targetBuildingUid = null;
                    if (isLateNightCurfew) {
                      npc.state = 'leaving';
                      assignTargetWithRoute(npc, { x: 0, z: 44, buildingUid: null });
                    }
                  }
                } else if (qArr.length >= maxQueueLimit) {
                  // Queue reached custom limit (or 0 queue allowed while busy) -> stroll/sightsee around!
                  npc.decisionCooldown = 12;
                  npc.satisfaction = Math.max(20, npc.satisfaction - 1);
                  npc.animAction = Math.random() < 0.5 ? 'idle' : 'talk';
                  npc.animTimer = 1.1;
                  const browsePick = pickNearbyBrowseTarget(
                    npc,
                    targetB.uid,
                    buildings,
                    attractions,
                    scenicSpots,
                    state.paths,
                    state.weather,
                    occupantCount,
                    queueList,
                    inboundCount,
                    nextTime,
                  );
                  assignTargetWithRoute(npc, browsePick);
                } else {
                  npc.state = 'queuing';
                  npc.stateTimer = 1.0 + qArr.length * 0.45;
                  qArr.push(npc);
                  queueList.set(targetB.uid, qArr);
                }
              }
            } else {
              // Building closed / after hours while guest was walking to it
              npc.targetBuildingUid = null;
              const goal = pickNextGoalRespectingCurfew(
                npc,
                attractions,
                scenicSpots,
                lodgingVenues,
                state.paths,
                state.weather,
                nextTime,
                occupantCount,
                queueList,
                undefined,
                inboundCount,
              );
              if (goal.leavePark) npc.state = 'leaving';
              assignTargetWithRoute(npc, goal.pick);
            }
          } else if (npc.id === state.activePlayerNpcId) {
            // Playable player stands peacefully where they stopped until steered or directed to a ride
            npc.targetX = npc.x;
            npc.targetZ = npc.z;
            npc.waypoints = undefined;
          } else {
            // Finished strolling to a scenic path / viewpoint -> during curfew head to night venue, hotel, or exit
            if (!isLateNightCurfew && Math.random() < 0.35) {
              npc.state = 'photo';
              npc.stateTimer = 1.6 + Math.random() * 1.0;
            } else {
              const goal = pickNextGoalRespectingCurfew(
                npc,
                attractions,
                scenicSpots,
                lodgingVenues,
                state.paths,
                state.weather,
                nextTime,
                occupantCount,
                queueList,
                undefined,
                inboundCount,
              );
              if (goal.leavePark) npc.state = 'leaving';
              assignTargetWithRoute(npc, goal.pick);
            }
          }
        }
      } else {
        // Waiting in state (riding, eating, shopping, resting, photo)
        const activeTargetB = npc.targetBuildingUid ? buildingByUid.get(npc.targetBuildingUid) : null;
        const isSleepingInHotel =
          npc.state === 'resting' &&
          !!npc.lodgingCheckedIn &&
          !!activeTargetB &&
          isLodgingBuilding(activeTargetB.defId);

        if (isSleepingInHotel) {
          if (isLodgingCheckInWindow) {
            // Stay safely resting inside hotel/motel throughout the night until dawn!
            npc.energy = 100;
            npc.stateTimer = Math.max(2.5, npc.stateTimer - scaledDt * 0.25);
          } else if (nextTime >= 5.5 && nextTime < 10.0) {
            // Morning wake-up staggered by guest ID
            npc.stateTimer = Math.min(npc.stateTimer, 0.4 + (npc.id % 6) * 0.35) - scaledDt;
          } else {
            npc.stateTimer -= scaledDt;
          }
        } else if (npc.state === 'riding' && npc.targetBuildingUid && !activeTargetB) {
          npc.stateTimer = 0;
        } else {
          npc.stateTimer -= scaledDt;
        }

        if (npc.stateTimer <= 0) {
          // Eating/shopping guests occasionally drop a cup/wrapper on nearby walkway (reduced by 75% near trash_bin)
          const nearTrashBin = buildings.some(
            (b) => b.defId === 'trash_bin' && Math.hypot(b.x - npc.x, b.z - npc.z) <= 14,
          );
          if (
            npc.state === 'eating' &&
            state.litterSpots.length + newlyDroppedLitter.length < MAX_LITTER &&
            Math.random() < (nearTrashBin ? 0.055 : 0.22)
          ) {
            newlyDroppedLitter.push({
              id: uid('lit'),
              x: npc.x + (Math.random() - 0.5) * 1.4,
              z: npc.z + (Math.random() - 0.5) * 1.4,
              variant: Math.floor(Math.random() * 3),
            });
          }
          const exitedUid = npc.targetBuildingUid ?? undefined;
          const wasRiding = npc.state === 'riding';
          const wokeFromLodging = isSleepingInHotel;
          const prevSat = npc.satisfaction;
          const exitedB = exitedUid ? buildingByUid.get(exitedUid) : undefined;
          if (exitedB && (wasRiding || npc.isLiveViewer || npc.id === state.activePlayerNpcId)) {
            triggerStaffCourtesy(npc, exitedB, 'thankyou');
          }
          npc.targetBuildingUid = null;
          npc.seatIndex = undefined;
          if (npc.heldItem === 'laser_gun' || npc.heldItem === 'food_tray') {
            npc.heldItem = 'none';
          }
          if (wokeFromLodging) {
            npc.lodgingCheckedIn = false;
            npc.energy = 100;
            npc.cash = Math.max(npc.cash, 95 + (npc.id % 65));
          }

          if (npc.id === state.activePlayerNpcId) {
            npc.energy = Math.max(60, npc.energy);
            npc.state = 'walking';
            npc.waypoints = undefined;
            npc.targetX = npc.x;
            npc.targetZ = npc.z;
            if (wasRiding && prevSat >= 70) {
              npc.animAction = 'celebrate';
              npc.animTimer = 2.1;
            }
          } else if (!npc.isLiveViewer && !wokeFromLodging && (npc.cash < 8 || npc.energy < 10)) {
            npc.state = 'leaving';
            if (prevSat < 48) {
              npc.animAction = 'disappointed';
              npc.animTimer = 2.0;
            }
            assignTargetWithRoute(npc, { x: 0, z: 44, buildingUid: null });
          } else {
            if (npc.isLiveViewer && npc.energy < 25) npc.energy = 60;
            npc.state = 'walking';
            if (wokeFromLodging) {
              npc.animAction = 'celebrate';
              npc.animTimer = 1.5;
            } else if (wasRiding && prevSat >= 72) {
              npc.animAction = npc.id % 2 === 0 ? 'celebrate' : 'laugh';
              npc.animTimer = 1.9;
            } else if (npc.socialGroup !== 'solo' && Math.random() < 0.24) {
              npc.animAction = Math.random() < 0.5 ? 'talk' : 'laugh';
              npc.animTimer = 1.6;
            }
            const goal = pickNextGoalRespectingCurfew(
              npc,
              attractions,
              scenicSpots,
              lodgingVenues,
              state.paths,
              state.weather,
              nextTime,
              occupantCount,
              queueList,
              exitedUid,
              inboundCount,
            );
            if (goal.leavePark) {
              npc.state = 'leaving';
            }
            assignTargetWithRoute(npc, goal.pick);
          }
        }
      }
    }

    // 2b. Smooth Pet companion movement following owners
    const npcById = new Map<number, NpcVisitor>();
    for (let i = 0; i < npcs.length; i++) npcById.set(npcs[i].id, npcs[i]);

    const pets = state.pets;
    for (let i = 0; i < pets.length; i++) {
      const pet = pets[i];
      const owner = npcById.get(pet.ownerId);
      pet.tailPhase += scaledDt * 11.0;
      if (owner) {
        const sideX = Math.cos(owner.heading) * 0.72;
        const sideZ = -Math.sin(owner.heading) * 0.72;
        const backX = -Math.sin(owner.heading) * 0.35;
        const backZ = -Math.cos(owner.heading) * 0.35;
        const desiredX = owner.x + sideX + backX;
        const desiredZ = owner.z + sideZ + backZ;
        const dx = desiredX - pet.x;
        const dz = desiredZ - pet.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.12) {
          const step = Math.min(dist, owner.speed * 1.15 * scaledDt);
          pet.x += (dx / dist) * step;
          pet.z += (dz / dist) * step;
          pet.heading = Math.atan2(dx, dz);
          pet.walkPhase += scaledDt * 13.5;
        } else {
          pet.heading = owner.heading;
        }
      }
    }

    // 2c. Autonomous 3D Staff AI System (all 7 roles)
    let nextLitterSpots =
      newlyDroppedLitter.length > 0 ? [...state.litterSpots, ...newlyDroppedLitter].slice(0, MAX_LITTER) : state.litterSpots;
    const cleanedLitterIds = new Set<string>();
    const repairedBuildings = new Map<string, number>();

    const staffList = state.staff;
    const zoneMap = new Map(state.zones.map((z) => [z.id, z]));
    const inStaffZone = (m: StaffMember, px: number, pz: number) => {
      if (!m.assignedZoneId || m.assignedZoneId === 'all') return true;
      const z = zoneMap.get(m.assignedZoneId);
      if (!z) return true;
      return px >= z.minX && px <= z.maxX && pz >= z.minZ && pz <= z.maxZ;
    };

    const routeStaffTo = (m: StaffMember, tx: number, tz: number, targetUid: string | null, taskLabel: string) => {
      const sx = m.x ?? 0;
      const sz = m.z ?? 24;
      const wps = computePedestrianWaypoints(
        sx,
        sz,
        tx,
        tz,
        buildings,
        state.paths,
        activeCordonUids,
        cordonSig,
        undefined,
        targetUid ?? undefined,
      );
      if (wps.length > 0) {
        wps.push([tx, tz]);
        m.waypoints = wps;
        const first = wps.shift()!;
        m.targetX = first[0];
        m.targetZ = first[1];
      } else {
        m.waypoints = undefined;
        m.targetX = tx;
        m.targetZ = tz;
      }
      m.targetUid = targetUid;
      m.taskState = 'moving';
      m.currentTask = taskLabel;
    };

    const frontEntrance = (b: PlacedBuilding) => {
      const d = BUILDING_MAP.get(b.defId);
      const dist = d ? (d.size[1] * b.scale) * 0.5 + 1.15 : 3.0;
      return {
        x: b.x + Math.sin(b.rotation) * dist,
        z: b.z + Math.cos(b.rotation) * dist,
      };
    };

    let nextPickpockets = state.pickpockets;
    let nextFires = state.fires;
    let nextFireTrucks = state.fireTrucks;
    let nextFirefighters = state.firefighters;
    let eventsDirty = false;
    const eventNotifs: {
      title: string;
      message: string;
      type: 'info' | 'success' | 'warning';
      focusX?: number;
      focusZ?: number;
    }[] = [];
    let recoveredCashDelta = 0;
    let eventXpDelta = 0;
    let eventRepDelta = 0;

    for (let si = 0; si < staffList.length; si++) {
      const m = staffList[si];
      if (m.x === undefined || m.z === undefined) {
        m.x = ((si % 3) - 1) * 2.5;
        m.z = 26 + (si % 4) * 1.6;
      }
      if ((m.animTimer ?? 0) > 0) {
        m.animTimer = Math.max(0, (m.animTimer ?? 0) - scaledDt);
        if (m.animTimer <= 0) m.animAction = undefined;
      }
      if (m.speechExpiresAt && nowRealMs >= m.speechExpiresAt) {
        m.speechText = undefined;
      }
      const baseSpeed = (2.6 + (m.skill / 100) * 1.1) * Math.max(0.75, m.efficiency);
      const isChasingThief =
        (m.role === 'police' || m.role === 'security') &&
        nextPickpockets.some((t) => t.status !== 'arrested' && (m.role === 'police' || Math.hypot(t.x - (m.x ?? 0), t.z - (m.z ?? 0)) < 14));
      const speed =
        m.role === 'clown'
          ? baseSpeed * 1.38
          : m.role === 'circus_clown'
            ? baseSpeed * 1.12
            : m.role === 'vendor'
              ? baseSpeed * 0.96
              : isChasingThief
                ? baseSpeed * (m.role === 'police' ? 1.68 : 1.3)
                : baseSpeed;

      // Immediate Police / Security pursuit override whenever a pickpocket is spotted
      if ((m.role === 'police' || m.role === 'security') && m.taskState !== 'working') {
        const activeThieves = nextPickpockets.filter((t) => t.status !== 'arrested');
        if (activeThieves.length > 0) {
          let bestThief: PickpocketThief | null = null;
          let bestDist = Infinity;
          for (const t of activeThieves) {
            const d = Math.hypot(t.x - m.x, t.z - m.z);
            if (m.role === 'security' && d > 15) continue;
            if (d < bestDist) {
              bestDist = d;
              bestThief = t;
            }
          }
          if (bestThief) {
            if (bestDist <= 1.65) {
              // Arrest pickpocket!
              bestThief.status = 'arrested';
              bestThief.arrestTimer = 1.6;
              eventsDirty = true;
              const reward = 120 + bestThief.stolenCash;
              recoveredCashDelta += reward;
              eventXpDelta += 25;
              eventRepDelta += 2;
              m.taskState = 'working';
              m.workTimer = 1.6;
              m.heading = Math.atan2(bestThief.x - m.x, bestThief.z - m.z);
              m.currentTask = 'Đang còng tay bắt giữ tên móc túi';
              soundEngine.playArrest();
              eventNotifs.push({
                title: 'Cảnh sát đã bắt cướp!',
                message: `${m.name} đã khống chế tên móc túi và thu hồi +$${reward}.`,
                type: 'success',
                focusX: bestThief.x,
                focusZ: bestThief.z,
              });
              continue;
            } else {
              const goalChanged =
                m.targetUid !== bestThief.id ||
                Math.hypot((m.targetX ?? m.x) - bestThief.x, (m.targetZ ?? m.z) - bestThief.z) > 2.6;
              if (goalChanged) {
                const pursuitWps = computePedestrianWaypoints(
                  m.x,
                  m.z,
                  bestThief.x,
                  bestThief.z,
                  buildings,
                  state.paths,
                  activeCordonUids,
                  cordonSig,
                );
                if (pursuitWps.length > 0) {
                  pursuitWps.push([bestThief.x, bestThief.z]);
                  m.waypoints = pursuitWps;
                  const first = pursuitWps.shift()!;
                  m.targetX = first[0];
                  m.targetZ = first[1];
                } else {
                  m.waypoints = undefined;
                  m.targetX = bestThief.x;
                  m.targetZ = bestThief.z;
                }
              }
              m.targetUid = bestThief.id;
              m.taskState = 'patrolling';
              m.currentTask =
                m.role === 'police'
                  ? 'Truy đuổi tên móc túi!'
                  : 'Phối hợp chặn bắt kẻ gian';
            }
          }
        }
      }

      if (m.taskState === 'working') {
        m.workTimer = (m.workTimer ?? 0) - scaledDt;
        m.walkPhase = (m.walkPhase ?? 0) + scaledDt * (m.role === 'circus_clown' ? 7.8 : m.role === 'promoter' ? 7.2 : 6.5);
        if (m.role === 'promoter') {
          const modeIdx = Math.floor(Math.max(0, m.workTimer ?? 0) / 4.5) % 3;
          m.promoMode = modeIdx === 0 ? 'flyer' : modeIdx === 1 ? 'trick' : 'cheer';
        }
        if ((m.workTimer ?? 0) <= 0) {
          if (m.role === 'janitor' && m.targetUid) {
            cleanedLitterIds.add(m.targetUid);
          } else if (m.role === 'technician' && m.targetUid) {
            repairedBuildings.set(m.targetUid, 22 * m.efficiency);
          } else if (m.role === 'vendor') {
            if ((m.vendorSalesWindow ?? 0) >= 3) {
              m.workTimer = 14;
              m.vendorStayTimer = 14;
              m.vendorSalesWindow = 0;
              m.currentTask = 'Khu vực đông khách — tiếp tục đứng bán tại chỗ';
              continue;
            }
            m.vendorSalesWindow = 0;
            m.vendorStayTimer = -1;
          } else if (m.role === 'circus_clown') {
            m.vendorStayTimer = -1;
          }
          m.targetUid = null;
          m.taskState = 'patrolling';
        }
        continue;
      }

      const tx = m.targetX ?? m.x;
      const tz = m.targetZ ?? m.z;
      const dx = tx - m.x;
      const dz = tz - m.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.7) {
        const prevSx = m.x;
        const prevSz = m.z;
        const step = Math.min(dist, speed * scaledDt);
        m.x += (dx / dist) * step;
        m.z += (dz / dist) * step;
        m.heading = Math.atan2(dx, dz);
        m.walkPhase = (m.walkPhase ?? 0) + scaledDt * (m.role === 'clown' ? 11.5 : m.role === 'vendor' ? 8.2 : isChasingThief ? 13.0 : 9.5);
        m.taskState = 'moving';

        // O(1) spatial hash collision keep-out around buildings, props & fire safety cordons
        const staffCollided = resolveCharacterBuildingCollision(m as { x: number; z: number }, null);

        let sTrk = pedStallTracker.get(m.id);
        if (!sTrk) {
          sTrk = { lx: prevSx, lz: prevSz, stuck: 0 };
          pedStallTracker.set(m.id, sTrk);
        }
        const netStaffMove = Math.hypot(m.x - prevSx, m.z - prevSz);
        if (staffCollided || netStaffMove < step * 0.35) {
          sTrk.stuck += scaledDt;
        } else {
          sTrk.stuck = Math.max(0, sTrk.stuck - scaledDt * 2.5);
        }
        if (sTrk.stuck >= 0.5) {
          sTrk.stuck = 0;
          const finalPt =
            m.waypoints && m.waypoints.length > 0 ? m.waypoints[m.waypoints.length - 1] : ([tx, tz] as [number, number]);
          const detour = computePedestrianWaypoints(
            m.x,
            m.z,
            finalPt[0],
            finalPt[1],
            buildings,
            state.paths,
            activeCordonUids,
            cordonSig,
            undefined,
            m.targetUid ?? undefined,
          );
          if (detour.length > 0) {
            detour.push(finalPt);
            m.waypoints = detour;
            const nextWp = detour.shift()!;
            m.targetX = nextWp[0];
            m.targetZ = nextWp[1];
          } else {
            m.waypoints = undefined;
            m.targetX = m.x;
            m.targetZ = m.z;
          }
        }
      } else if (m.waypoints && m.waypoints.length > 0) {
        const wp = m.waypoints.shift()!;
        m.targetX = wp[0];
        m.targetZ = wp[1];
      } else {
        // Arrived at target -> perform work or pick next role-specific task
        if (m.role === 'janitor') {
          if (m.targetUid && nextLitterSpots.some((l) => l.id === m.targetUid && !cleanedLitterIds.has(l.id))) {
            m.taskState = 'working';
            m.workTimer = Math.max(0.8, 1.8 / m.efficiency);
            m.currentTask = 'Đang quét dọn rác thải';
            continue;
          }
          const availLitter = nextLitterSpots.filter((l) => !cleanedLitterIds.has(l.id));
          const zoneLitter = availLitter.filter((l) => inStaffZone(m, l.x, l.z));
          const pool = zoneLitter.length > 0 ? zoneLitter : availLitter;
          if (pool.length > 0) {
            let bestL = pool[0];
            let bestD2 = Infinity;
            for (const l of pool) {
              const d2 = (l.x - m.x) ** 2 + (l.z - m.z) ** 2;
              if (d2 < bestD2) {
                bestD2 = d2;
                bestL = l;
              }
            }
            routeStaffTo(m, bestL.x, bestL.z, bestL.id, 'Di chuyển tới điểm có rác');
          } else {
            const pPool = state.paths.filter((p) => inStaffZone(m, p.x, p.z));
            const patrolPaths = pPool.length > 0 ? pPool : state.paths;
            if (patrolPaths.length > 0) {
              const p = patrolPaths[Math.floor(Math.random() * patrolPaths.length)];
              routeStaffTo(m, p.x, p.z, null, 'Tuần tra giữ vệ sinh lối đi');
            }
          }
        } else if (m.role === 'technician') {
          if (m.targetUid) {
            const b = buildings.find((item) => item.uid === m.targetUid);
            const d = b ? BUILDING_MAP.get(b.defId) : null;
            if (b && d && b.condition < 96) {
              m.taskState = 'working';
              m.workTimer = Math.max(1.2, 2.5 / m.efficiency);
              m.heading = Math.atan2(b.x - m.x, b.z - m.z);
              m.currentTask = `Đang sửa chữa ${d.name}`;
              continue;
            }
          }
          const techTargets = buildings.filter((b) => {
            const d = BUILDING_MAP.get(b.defId);
            return d && (d.category === 'rides' || d.category === 'entertainment' || d.category === 'infrastructure');
          });
          const zoneTargets = techTargets.filter((b) => inStaffZone(m, b.x, b.z));
          const pool = zoneTargets.length > 0 ? zoneTargets : techTargets;
          const broken = pool.slice().sort((a, b) => a.condition - b.condition)[0];
          if (broken && broken.condition < 94) {
            const ep = frontEntrance(broken);
            const d = BUILDING_MAP.get(broken.defId)!;
            routeStaffTo(m, ep.x, ep.z, broken.uid, `Tới sửa chữa ${d.name}`);
          } else if (pool.length > 0) {
            const rnd = pool[Math.floor(Math.random() * pool.length)];
            const ep = frontEntrance(rnd);
            const d = BUILDING_MAP.get(rnd.defId)!;
            routeStaffTo(m, ep.x, ep.z, rnd.uid, `Kiểm tra định kỳ ${d.name}`);
          }
        } else if (m.role === 'ticket_seller') {
          const assignedB = m.assignedBuildingUid ? buildingByUid.get(m.assignedBuildingUid) : undefined;
          const booths = buildings.filter((item) => item.defId === 'ticket_booth' || item.defId === 'main_gate');
          const b = assignedB ?? booths[si % Math.max(1, booths.length)];
          if (b) {
            const def = BUILDING_MAP.get(b.defId);
            const ep = frontEntrance(b);
            const standSpot = assignedB
              ? getAttractionSellerSpot(b)
              : { x: ep.x + ((si % 2) * 2 - 1) * 1.4, z: ep.z, heading: b.rotation };
            const dFromBooth = Math.hypot((m.x ?? 0) - standSpot.x, (m.z ?? 0) - standSpot.z);
            if (dFromBooth > 2.1) {
              routeStaffTo(
                m,
                standSpot.x,
                standSpot.z,
                b.uid,
                `Di chuyển tới bán vé tại ${def?.name ?? 'Cổng chính'}`,
              );
            } else {
              m.taskState = 'working';
              m.workTimer = 0.72;
              m.currentTask = `Đang bán vé tại ${def?.name ?? 'Cổng chính'}`;

              // Detect passing guests nearby and prompt them: "Có mua vé không?"
              let nearNpc: NpcVisitor | null = null;
              let nearDist2 = 5.4 * 5.4;
              for (let ni = 0; ni < npcs.length; ni++) {
                const cand = npcs[ni];
                if (cand.state !== 'walking' && cand.state !== 'entering') continue;
                const cd2 = (cand.x - m.x) ** 2 + (cand.z - m.z) ** 2;
                if (cd2 < nearDist2) {
                  nearDist2 = cd2;
                  nearNpc = cand;
                }
              }

              if (nearNpc) {
                m.heading = Math.atan2(nearNpc.x - m.x, nearNpc.z - m.z);
                const isAttractionOpen = !!def && b.isOpen && b.condition > 15 && isBuildingOperatingNow(b, nextTime, def);
                if (nowRealMs - (m.lastSpeechAt ?? 0) >= 2400) {
                  m.lastSpeechAt = nowRealMs;
                  m.speechExpiresAt = nowRealMs + 3400;
                  if (b.defId === 'main_gate' || b.defId === 'ticket_booth') {
                    m.speechText = 'Có mua vé vào cổng không?';
                  } else if (!isAttractionOpen) {
                    m.speechText = 'Quầy vé tạm nghỉ nhé!';
                  } else {
                    m.speechText =
                      b.ticketPrice > 0
                        ? `Có mua vé không? ($${b.ticketPrice})`
                        : 'Có mua vé không? (Miễn phí!)';
                  }
                }

                // Undecided autonomous visitors walking past an open ride may accept & head to the attraction
                if (
                  isAttractionOpen &&
                  def &&
                  (def.category === 'rides' || def.category === 'entertainment') &&
                  !nearNpc.isLiveViewer &&
                  !nearNpc.manualMoveDir &&
                  nearNpc.state === 'walking' &&
                  nearNpc.targetBuildingUid !== b.uid &&
                  (nearNpc.decisionCooldown ?? 0) <= 0 &&
                  nearNpc.cash >= b.ticketPrice &&
                  !(nearNpc.recentBuildingUids ?? []).includes(b.uid)
                ) {
                  const qLen = queueList.get(b.uid)?.length ?? 0;
                  const maxQ = getEffectiveMaxQueue(b, def);
                  if (qLen < maxQ && Math.random() < 0.36) {
                    nearNpc.decisionCooldown = 9;
                    assignTargetWithRoute(nearNpc, { x: ep.x, z: ep.z, buildingUid: b.uid });
                  }
                }
              } else {
                m.heading = standSpot.heading;
              }
            }
          }
        } else if (m.role === 'lifeguard') {
          const pools = buildings.filter(
            (b) =>
              b.defId === 'water_park' ||
              b.defId === 'swimming_pool' ||
              b.defId === 'fountain' ||
              b.defId === 'dolphin_bay' ||
              b.defId === 'splash_flume',
          );
          const zonePools = pools.filter((b) => inStaffZone(m, b.x, b.z));
          const poolList = zonePools.length > 0 ? zonePools : pools;
          const targetPool = poolList[si % Math.max(1, poolList.length)];
          if (targetPool) {
            const def = BUILDING_MAP.get(targetPool.defId)!;
            const ang = (si * 1.7 + Math.random() * 1.8) % (Math.PI * 2);
            const rx = targetPool.x + Math.cos(ang) * (def.size[0] * 0.45 + 0.8);
            const rz = targetPool.z + Math.sin(ang) * (def.size[1] * 0.45 + 0.8);
            if (Math.hypot(rx - m.x, rz - m.z) > 2.5) {
              routeStaffTo(m, rx, rz, targetPool.uid, `Trực cứu hộ tại ${def.name}`);
            } else {
              m.taskState = 'working';
              m.workTimer = 3.0;
              m.heading = Math.atan2(targetPool.x - m.x, targetPool.z - m.z);
              m.currentTask = `Giám sát an toàn ${def.name}`;
            }
          }
        } else if (m.role === 'restaurant_staff') {
          const dining = buildings.filter(
            (b) =>
              b.defId === 'restaurant' ||
              b.defId === 'cafe' ||
              b.defId === 'ice_cream_stand' ||
              b.defId === 'bakery_shop' ||
              b.defId === 'juice_bar',
          );
          const zoneDining = dining.filter((b) => inStaffZone(m, b.x, b.z));
          const dList = zoneDining.length > 0 ? zoneDining : dining;
          const venue = dList[si % Math.max(1, dList.length)];
          if (venue) {
            const ep = frontEntrance(venue);
            const def = BUILDING_MAP.get(venue.defId)!;
            if (Math.hypot(ep.x - m.x, ep.z - m.z) > 2.0) {
              routeStaffTo(m, ep.x, ep.z, venue.uid, `Tới phục vụ tại ${def.name}`);
            } else {
              m.taskState = 'working';
              m.workTimer = 3.5;
              m.heading = venue.rotation;
              m.currentTask = `Đang phục vụ khách tại ${def.name}`;
            }
          } else {
            const p = state.paths[si % Math.max(1, state.paths.length)];
            if (p) routeStaffTo(m, p.x, p.z, null, 'Chờ phân công quầy ẩm thực');
          }
        } else if (m.role === 'clown') {
          const pathPool = state.paths.filter((p) => inStaffZone(m, p.x, p.z));
          const pathsToRide = pathPool.length > 0 ? pathPool : state.paths;
          if (pathsToRide.length > 0) {
            const p = pathsToRide[Math.floor(Math.random() * pathsToRide.length)];
            routeStaffTo(m, p.x + (Math.random() - 0.5) * 1.5, p.z + (Math.random() - 0.5) * 1.5, null, 'Đi xe 1 bánh phát bong bóng cho khách');
          } else if (attractions.length > 0) {
            const pick = attractions[Math.floor(Math.random() * attractions.length)];
            const ep = frontEntrance(pick);
            routeStaffTo(m, ep.x, ep.z, pick.uid, 'Biểu diễn xe 1 bánh & bong bóng');
          }
        } else if (m.role === 'circus_clown') {
          const distGoal = Math.hypot((m.targetX ?? m.x) - m.x, (m.targetZ ?? m.z) - m.z);
          if (distGoal <= 1.25 && (m.vendorStayTimer ?? 0) >= 0) {
            m.taskState = 'working';
            m.workTimer = 15;
            m.vendorStayTimer = 15;
            m.heading = 0;
            m.currentTask = 'Làm xiếc tung hứng & tặng bóng bay tại khu đông khách';
            continue;
          }
          m.vendorStayTimer = 0;

          const countCrowdNear = (cx: number, cz: number) => {
            const gx0 = Math.round(cx / GRID_SIZE);
            const gz0 = Math.round(cz / GRID_SIZE);
            let cnt = 0;
            for (let ox = -2; ox <= 2; ox++) {
              for (let oz = -2; oz <= 2; oz++) {
                cnt += tileCrowd.get(`${gx0 + ox},${gz0 + oz}`) ?? 0;
              }
            }
            return cnt;
          };

          const otherClowns = staffList.filter((s) => s.role === 'circus_clown' && s.id !== m.id);
          const clownSpots: { x: number; z: number; uid: string | null; label: string; score: number }[] = [];

          const zoneAttrs = attractions.filter((b) => inStaffZone(m, b.x, b.z));
          const attrPool = zoneAttrs.length > 0 ? zoneAttrs : attractions;
          for (const b of attrPool) {
            const def = BUILDING_MAP.get(b.defId);
            if (!def) continue;
            const ep = frontEntrance(b);
            const crowd = countCrowdNear(ep.x, ep.z) + (queueList.get(b.uid)?.length ?? 0) * 1.5;
            const overlap = otherClowns.some((oc) => Math.hypot((oc.x ?? 0) - ep.x, (oc.z ?? 0) - ep.z) < 8.5)
              ? 14
              : 0;
            const stayPenalty = Math.hypot(ep.x - m.x, ep.z - m.z) < 7.0 ? 22 : 0;
            clownSpots.push({
              x: ep.x + (si % 2 === 0 ? 1.1 : -1.1),
              z: ep.z,
              uid: b.uid,
              label: `Di chuyển tới đám đông trước ${def.name} biểu diễn xiếc`,
              score: crowd - overlap - stayPenalty,
            });
          }

          const plazas = state.paths.filter((p) => inStaffZone(m, p.x, p.z));
          const pathPool = plazas.length > 0 ? plazas : state.paths;
          for (let pi = 0; pi < pathPool.length; pi += 2) {
            const p = pathPool[pi];
            const crowd = countCrowdNear(p.x, p.z);
            const overlap = otherClowns.some((oc) => Math.hypot((oc.x ?? 0) - p.x, (oc.z ?? 0) - p.z) < 8.5)
              ? 14
              : 0;
            const stayPenalty = Math.hypot(p.x - m.x, p.z - m.z) < 7.0 ? 22 : 0;
            clownSpots.push({
              x: p.x,
              z: p.z,
              uid: null,
              label: 'Di chuyển tới quảng trường đông người làm xiếc & phát bong bóng',
              score: crowd - overlap - stayPenalty,
            });
          }

          if (clownSpots.length > 0) {
            clownSpots.sort((a, b) => b.score - a.score);
            const chosen = clownSpots[Math.floor(Math.random() * Math.min(2, clownSpots.length))];
            routeStaffTo(m, chosen.x, chosen.z, chosen.uid, chosen.label);
          }
        } else if (m.role === 'promoter') {
          const zoneAttrs = attractions.filter((b) => {
            const d = BUILDING_MAP.get(b.defId);
            return d && (d.category === 'rides' || d.category === 'entertainment') && inStaffZone(m, b.x, b.z);
          });
          const pool =
            zoneAttrs.length > 0
              ? zoneAttrs
              : attractions.filter((b) => {
                  const d = BUILDING_MAP.get(b.defId);
                  return d && (d.category === 'rides' || d.category === 'entertainment');
                });
          if (pool.length > 0) {
            const curTarget = m.targetUid ? pool.find((b) => b.uid === m.targetUid) : null;
            const chosen = curTarget ?? pool[(si + Math.floor(Math.random() * pool.length)) % pool.length];
            const d = BUILDING_MAP.get(chosen.defId)!;
            const ep = frontEntrance(chosen);
            const sideShift = si % 2 === 0 ? 1.8 : -1.8;
            const px = ep.x + Math.cos(chosen.rotation) * sideShift;
            const pz = ep.z - Math.sin(chosen.rotation) * sideShift;
            if (Math.hypot(px - m.x, pz - m.z) > 2.2) {
              routeStaffTo(m, px, pz, chosen.uid, `Tới hoạt náo trước ${d.name}`);
            } else {
              m.taskState = 'working';
              m.workTimer = 26;
              m.promoMode = 'flyer';
              m.heading = chosen.rotation;
              m.currentTask = `Phát tờ rơi & hoạt náo thu hút khách tại ${d.name}`;
            }
          } else if (state.paths.length > 0) {
            const p = state.paths[si % state.paths.length];
            routeStaffTo(m, p.x, p.z, null, 'Phát tờ rơi dọc đại lộ');
          }
        } else if (m.role === 'vendor') {
          const distGoal = Math.hypot((m.targetX ?? m.x) - m.x, (m.targetZ ?? m.z) - m.z);
          if (distGoal <= 1.25 && (m.vendorStayTimer ?? 0) >= 0) {
            m.taskState = 'working';
            m.workTimer = 18;
            m.vendorStayTimer = 18;
            m.vendorSalesWindow = 0;
            m.promoMode = m.targetUid ? 'cheer' : undefined;
            m.currentTask =
              si % 3 === 0
                ? 'Đứng bán bong bóng & kẹo bông tại khu đông khách'
                : si % 3 === 1
                  ? 'Đứng bán kem ốc quế tại điểm đông người'
                  : 'Đứng bán bắp rang & nước mát tại quảng trường';
            continue;
          }
          m.vendorStayTimer = 0;

          // Score candidate spots near attractions & busy paths by live nearby crowd density
          const spots: { x: number; z: number; uid: string | null; label: string; score: number }[] = [];
          const otherVendors = staffList.filter((s) => s.role === 'vendor' && s.id !== m.id);

          const countCrowdNear = (cx: number, cz: number) => {
            const gx0 = Math.round(cx / GRID_SIZE);
            const gz0 = Math.round(cz / GRID_SIZE);
            let cnt = 0;
            for (let ox = -2; ox <= 2; ox++) {
              for (let oz = -2; oz <= 2; oz++) {
                cnt += tileCrowd.get(`${gx0 + ox},${gz0 + oz}`) ?? 0;
              }
            }
            return cnt;
          };

          const zoneAttrs = attractions.filter((b) => inStaffZone(m, b.x, b.z));
          const attrPool = zoneAttrs.length > 0 ? zoneAttrs : attractions;
          for (const b of attrPool) {
            const def = BUILDING_MAP.get(b.defId);
            if (!def) continue;
            const ep = frontEntrance(b);
            const crowd = countCrowdNear(ep.x, ep.z) + (queueList.get(b.uid)?.length ?? 0) * 1.4;
            const vendorOverlap = otherVendors.some((ov) => Math.hypot((ov.x ?? 0) - ep.x, (ov.z ?? 0) - ep.z) < 9.5)
              ? 14
              : 0;
            const tooClosePenalty = Math.hypot(ep.x - m.x, ep.z - m.z) < 9.0 ? 25 : 0;
            spots.push({
              x: ep.x,
              z: ep.z,
              uid: b.uid,
              label: `Đẩy xe tới điểm đông khách trước ${def.name}`,
              score: crowd - vendorOverlap - tooClosePenalty,
            });
          }

          const pathPool = state.paths.filter((p) => inStaffZone(m, p.x, p.z));
          const walkPool = pathPool.length > 0 ? pathPool : state.paths;
          for (let pi = 0; pi < walkPool.length; pi += 2) {
            const p = walkPool[pi];
            const crowd = countCrowdNear(p.x, p.z);
            const vendorOverlap = otherVendors.some((ov) => Math.hypot((ov.x ?? 0) - p.x, (ov.z ?? 0) - p.z) < 9.5)
              ? 14
              : 0;
            const tooClosePenalty = Math.hypot(p.x - m.x, p.z - m.z) < 9.0 ? 25 : 0;
            spots.push({
              x: p.x,
              z: p.z,
              uid: null,
              label: 'Đẩy xe tới khu vực đông khách trên đại lộ',
              score: crowd - vendorOverlap - tooClosePenalty,
            });
          }

          if (spots.length > 0) {
            spots.sort((a, b) => b.score - a.score);
            const chosen = spots[Math.floor(Math.random() * Math.min(2, spots.length))];
            m.promoMode = undefined;
            routeStaffTo(m, chosen.x, chosen.z, chosen.uid, chosen.label);
          }
        } else if (m.role === 'police' || m.role === 'security') {
          const hotspots = attractions.filter((b) => inStaffZone(m, b.x, b.z));
          const pool = hotspots.length > 0 ? hotspots : attractions;
          const busy = pool.slice().sort((a, b) => (queueList.get(b.uid)?.length ?? 0) - (queueList.get(a.uid)?.length ?? 0));
          const pick = busy[Math.floor(Math.random() * Math.min(4, Math.max(1, busy.length)))];
          if (pick) {
            const ep = frontEntrance(pick);
            const def = BUILDING_MAP.get(pick.defId)!;
            routeStaffTo(
              m,
              ep.x + (Math.random() - 0.5) * 2.2,
              ep.z + (Math.random() - 0.5) * 2.2,
              pick.uid,
              m.role === 'police' ? `Tuần tra vũ trang quanh ${def.name}` : `Tuần tra an ninh gần ${def.name}`,
            );
          } else if (state.paths.length > 0) {
            const p = state.paths[Math.floor(Math.random() * state.paths.length)];
            routeStaffTo(
              m,
              p.x,
              p.z,
              null,
              m.role === 'police' ? 'Tuần tra bảo vệ du khách' : 'Tuần tra trật tự công viên',
            );
          }
        } else {
          // Manager: inspect performance across attractions & zones
          const pool = attractions.filter((b) => inStaffZone(m, b.x, b.z));
          const list = pool.length > 0 ? pool : attractions;
          if (list.length > 0) {
            const pick = list[Math.floor(Math.random() * list.length)];
            const ep = frontEntrance(pick);
            const def = BUILDING_MAP.get(pick.defId)!;
            routeStaffTo(m, ep.x, ep.z, pick.uid, `Kiểm tra hiệu suất ${def.name}`);
          }
        }
      }
    }

    // 2d. Random Events Simulation: Pickpocket Gangs & Fire/Explosion + Fire Truck Response
    // Update active Pickpockets
    if (nextPickpockets.length > 0) {
      const surviving: PickpocketThief[] = [];
      for (const thief of nextPickpockets) {
        if (thief.status === 'arrested') {
          thief.arrestTimer = (thief.arrestTimer ?? 1.2) - scaledDt;
          if (thief.arrestTimer > 0) surviving.push(thief);
          else eventsDirty = true;
          continue;
        }
        thief.stealCooldown -= scaledDt;
        thief.lifeTimer -= scaledDt;
        if (thief.lifeTimer <= 0 && thief.status !== 'fleeing') {
          thief.status = 'fleeing';
          thief.targetX = (Math.random() - 0.5) * 4;
          thief.targetZ = 44;
        }

        const policeNear = staffList.some(
          (s) => s.role === 'police' && Math.hypot((s.x ?? 0) - thief.x, (s.z ?? 0) - thief.z) < 9.5,
        );
        const effSpeed = thief.speed * (thief.status === 'fleeing' || policeNear ? 1.28 : 1.0);

        if (thief.status === 'sneaking') {
          let victim = thief.targetNpcId !== null ? npcById.get(thief.targetNpcId) : undefined;
          if (!victim || victim.state === 'riding' || victim.state === 'leaving' || victim.cash < 12) {
            const avail = npcs.filter(
              (n) =>
                (n.state === 'walking' || n.state === 'queuing' || n.state === 'photo') &&
                n.cash >= 14,
            );
            if (avail.length > 0) {
              victim = avail[Math.floor(Math.random() * avail.length)];
              thief.targetNpcId = victim.id;
            } else {
              thief.targetNpcId = null;
            }
          }
          if (victim) {
            thief.targetX = victim.x;
            thief.targetZ = victim.z;
            const dVic = Math.hypot(victim.x - thief.x, victim.z - thief.z);
            if (dVic < 1.35 && thief.stealCooldown <= 0) {
              const amt = Math.min(victim.cash, 16 + Math.floor(Math.random() * 18));
              victim.cash -= amt;
              victim.satisfaction = Math.max(10, victim.satisfaction - 11);
              victim.animAction = 'disappointed';
              victim.animTimer = 2.0;
              thief.stolenCash += amt;
              thief.stealCooldown = 6.5;
              thief.targetNpcId = null;
              if (thief.stolenCash >= 60) {
                thief.status = 'fleeing';
                thief.targetX = (Math.random() - 0.5) * 4;
                thief.targetZ = 44;
              }
            }
          }
        }

        // Obstacle-aware movement & cordon/building slide for pickpockets
        let moveGoalX = thief.targetX;
        let moveGoalZ = thief.targetZ;
        if (!hasClearPedestrianSegment(thief.x, thief.z, moveGoalX, moveGoalZ, buildings, activeCordonUids, 0.45)) {
          const detWps = computePedestrianWaypoints(
            thief.x,
            thief.z,
            moveGoalX,
            moveGoalZ,
            buildings,
            state.paths,
            activeCordonUids,
            cordonSig,
            undefined,
            undefined,
            320,
          );
          if (detWps.length > 0) {
            moveGoalX = detWps[0][0];
            moveGoalZ = detWps[0][1];
          }
        }

        const tdx = moveGoalX - thief.x;
        const tdz = moveGoalZ - thief.z;
        const tDist = Math.hypot(tdx, tdz);
        if (tDist > 0.4) {
          const step = Math.min(tDist, effSpeed * scaledDt);
          thief.x += (tdx / tDist) * step;
          thief.z += (tdz / tDist) * step;
          thief.heading = Math.atan2(tdx, tdz);
          thief.walkPhase += scaledDt * (policeNear ? 12.5 : 9.2);
          resolveCharacterBuildingCollision(thief, null);
        }

        if (thief.status === 'fleeing' && thief.z > 40) {
          eventsDirty = true;
          eventRepDelta -= 1;
          continue;
        }
        surviving.push(thief);
      }
      if (surviving.length !== nextPickpockets.length) {
        nextPickpockets = surviving;
        eventsDirty = true;
      }
    }

    // Helper to ignite a building & dispatch obstacle-avoiding Fire Truck
    const triggerFireOnBuilding = (b: PlacedBuilding, def: BuildingDefinition, reason: 'damaged' | 'explosion') => {
      const fireId = uid('fire');
      nextFires = [
        ...nextFires,
        {
          id: fireId,
          buildingUid: b.uid,
          buildingName: def.name,
          x: b.x,
          z: b.z,
          intensity: 1,
          age: reason === 'explosion' ? 0 : 1.5,
          extinguishing: false,
        },
      ];
      const [spawnX, spawnZ] = findSafeFireTruckSpawn(buildings);
      const standoff = findSafeFireTruckStandoff(b, buildings, state.paths, spawnX, spawnZ);
      const wps = [...standoff.waypoints];
      const firstWp = wps.shift();
      nextFireTrucks = [
        ...nextFireTrucks,
        {
          id: uid('ftrk'),
          fireId,
          x: spawnX,
          z: spawnZ,
          targetX: firstWp ? firstWp[0] : standoff.x,
          targetZ: firstWp ? firstWp[1] : standoff.z,
          heading: Math.PI,
          wheelSpin: 0,
          turretYaw: 0,
          state: 'arriving',
          sprayingProgress: 0,
          firePosX: b.x,
          firePosZ: b.z,
          waypoints: wps,
        },
      ];
      if (reason === 'explosion') {
        repairedBuildings.set(b.uid, -14);
        soundEngine.playExplosion();
      }
      soundEngine.playSiren();
      eventsDirty = true;

      // Nearby guests scatter away from heat & smoke
      for (const n of npcs) {
        const dFire = Math.hypot(n.x - b.x, n.z - b.z);
        if (dFire < 12 && (n.state === 'walking' || n.state === 'queuing' || n.state === 'photo')) {
          const ang = Math.atan2(n.z - b.z, n.x - b.x);
          n.state = 'walking';
          n.targetBuildingUid = null;
          n.targetX = Math.max(-72, Math.min(72, b.x + Math.cos(ang) * 16));
          n.targetZ = Math.max(-72, Math.min(39, b.z + Math.sin(ang) * 16));
          n.animAction = 'run';
          n.animTimer = 2.4;
        }
      }

      eventNotifs.push({
        title: reason === 'damaged' ? 'Công trình hư hỏng bốc cháy!' : 'Sự cố cháy nổ!',
        message:
          reason === 'damaged'
            ? `${def.name} xuống cấp nặng và bốc khói lửa! Xe cứu hỏa & lính cứu hỏa đang tới dập tắt.`
            : `${def.name} vừa phát nổ cháy! Xe cứu hỏa đang khẩn trương tới dập lửa.`,
        type: 'warning',
        focusX: b.x,
        focusZ: b.z,
      });
    };

    // Auto-ignite non-decor buildings only if critically neglected (condition <= 12%)
    if (nextFires.length < 2) {
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        if (b.condition > 12) continue;
        const d = BUILDING_MAP.get(b.defId);
        if (!d || d.category === 'decor' || d.isPath || PARKING_BUILDING_IDS.has(d.id) || d.id === 'main_gate') continue;
        if (nextFires.some((f) => f.buildingUid === b.uid)) continue;
        triggerFireOnBuilding(b, d, 'damaged');
        break;
      }
    }

    // Update active Fires, Fire Trucks (strict obstacle avoidance) & Disembarking Firefighters
    if (nextFires.length > 0) {
      for (const f of nextFires) {
        f.age += scaledDt;
      }
    }

    // Update Firefighter units first so truck spraying/leaving reacts immediately
    if (nextFirefighters.length > 0) {
      const truckById = new Map(nextFireTrucks.map((t) => [t.id, t]));
      const activeFireSet = new Set(nextFires.map((f) => f.id));
      const survivingFF: FirefighterUnit[] = [];

      for (const ff of nextFirefighters) {
        const hostTruck = truckById.get(ff.truckId);
        if (!activeFireSet.has(ff.fireId) && ff.state !== 'returning') {
          ff.state = 'returning';
          if (hostTruck) {
            const retWps = computeVehicleWaypoints(
              ff.x,
              ff.z,
              hostTruck.x,
              hostTruck.z,
              buildings,
              state.paths,
              0.42,
            );
            const firstRet = retWps.shift();
            ff.targetX = firstRet ? firstRet[0] : hostTruck.x;
            ff.targetZ = firstRet ? firstRet[1] : hostTruck.z;
            ff.waypoints = retWps;
          }
          eventsDirty = true;
        }

        if (ff.state === 'running_in') {
          const dx = ff.targetX - ff.x;
          const dz = ff.targetZ - ff.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.45) {
            const step = Math.min(dist, 5.4 * scaledDt);
            ff.x += (dx / dist) * step;
            ff.z += (dz / dist) * step;
            ff.heading = Math.atan2(dx, dz);
            ff.walkPhase += scaledDt * 13.0;
          } else if (ff.waypoints && ff.waypoints.length > 0) {
            const wp = ff.waypoints.shift()!;
            ff.targetX = wp[0];
            ff.targetZ = wp[1];
          } else {
            ff.state = 'spraying';
            ff.heading = Math.atan2(ff.firePosX - ff.x, ff.firePosZ - ff.z);
            eventsDirty = true;
          }
          survivingFF.push(ff);
        } else if (ff.state === 'spraying') {
          ff.heading = Math.atan2(ff.firePosX - ff.x, ff.firePosZ - ff.z);
          ff.walkPhase += scaledDt * 3.2;
          survivingFF.push(ff);
        } else {
          // returning to board truck
          if (!hostTruck || hostTruck.state === 'leaving') {
            eventsDirty = true;
            continue;
          }
          const dx = ff.targetX - ff.x;
          const dz = ff.targetZ - ff.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.85) {
            const step = Math.min(dist, 5.2 * scaledDt);
            ff.x += (dx / dist) * step;
            ff.z += (dz / dist) * step;
            ff.heading = Math.atan2(dx, dz);
            ff.walkPhase += scaledDt * 12.0;
            survivingFF.push(ff);
          } else if (ff.waypoints && ff.waypoints.length > 0) {
            const wp = ff.waypoints.shift()!;
            ff.targetX = wp[0];
            ff.targetZ = wp[1];
            survivingFF.push(ff);
          } else {
            // Boarded truck!
            eventsDirty = true;
          }
        }
      }
      if (survivingFF.length !== nextFirefighters.length) {
        eventsDirty = true;
      }
      nextFirefighters = survivingFF;
    }

    if (nextFireTrucks.length > 0) {
      const remainingTrucks: FireTruckUnit[] = [];
      const fireToRemove = new Set<string>();
      for (const truck of nextFireTrucks) {
        if (truck.state === 'arriving') {
          const fire = nextFires.find((f) => f.id === truck.fireId);
          // Dynamically reroute if player built a structure blocking current vehicle segment
          if (!hasClearVehicleSegment(truck.x, truck.z, truck.targetX, truck.targetZ, buildings, 1.4)) {
            const targetB = fire ? buildingByUid.get(fire.buildingUid) : undefined;
            if (targetB) {
              const standoff = findSafeFireTruckStandoff(targetB, buildings, state.paths, truck.x, truck.z);
              const wps = [...standoff.waypoints];
              const first = wps.shift();
              if (first) {
                truck.targetX = first[0];
                truck.targetZ = first[1];
                truck.waypoints = wps;
              }
            }
          }

          const dx = truck.targetX - truck.x;
          const dz = truck.targetZ - truck.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.75) {
            const step = Math.min(dist, 9.6 * scaledDt);
            const nx = truck.x + (dx / dist) * step;
            const nz = truck.z + (dz / dist) * step;
            if (!isPointBlockedForVehicle(nx, nz, buildings, 1.75)) {
              truck.x = nx;
              truck.z = nz;
            } else {
              resolveVehicleBuildingPush(truck, buildings, 1.85);
              const targetB = fire ? buildingByUid.get(fire.buildingUid) : undefined;
              if (targetB) {
                const standoff = findSafeFireTruckStandoff(targetB, buildings, state.paths, truck.x, truck.z);
                const wps = [...standoff.waypoints];
                const first = wps.shift();
                if (first) {
                  truck.targetX = first[0];
                  truck.targetZ = first[1];
                  truck.waypoints = wps;
                }
              }
            }
            truck.heading = Math.atan2(dx, dz);
            truck.wheelSpin += step * 2.2;
          } else if (truck.waypoints && truck.waypoints.length > 0) {
            const wp = truck.waypoints.shift()!;
            truck.targetX = wp[0];
            truck.targetZ = wp[1];
          } else {
            truck.state = 'spraying';
            truck.sprayingProgress = 0;
            if (fire) {
              fire.extinguishing = true;
              truck.turretYaw = Math.atan2(fire.x - truck.x, fire.z - truck.z) - truck.heading;
              // Deploy 2 animated Firefighters out of the cab around obstacles to fight the fire up close!
              const targetB = buildingByUid.get(fire.buildingUid);
              const spots = targetB
                ? findFirefighterStandSpots(targetB, buildings, truck.x, truck.z)
                : [
                    [fire.x - 2.6, fire.z + 2.6] as [number, number],
                    [fire.x + 2.6, fire.z + 2.6] as [number, number],
                  ];
              const rightX = Math.cos(truck.heading);
              const rightZ = -Math.sin(truck.heading);
              const cabFwdX = Math.sin(truck.heading) * 1.4;
              const cabFwdZ = Math.cos(truck.heading) * 1.4;
              const spawnedCrew: FirefighterUnit[] = spots.map((spot, idx) => {
                const sideSign = idx === 0 ? -1.35 : 1.35;
                const fx0 = truck.x + cabFwdX + rightX * sideSign;
                const fz0 = truck.z + cabFwdZ + rightZ * sideSign;
                const ffWps = computeVehicleWaypoints(fx0, fz0, spot[0], spot[1], buildings, state.paths, 0.42);
                const firstFf = ffWps.shift();
                return {
                  id: uid('ff'),
                  fireId: fire.id,
                  truckId: truck.id,
                  x: fx0,
                  z: fz0,
                  targetX: firstFf ? firstFf[0] : spot[0],
                  targetZ: firstFf ? firstFf[1] : spot[1],
                  heading: Math.atan2(spot[0] - fx0, spot[1] - fz0),
                  walkPhase: idx * 1.5,
                  state: 'running_in',
                  firePosX: fire.x,
                  firePosZ: fire.z,
                  waypoints: ffWps,
                };
              });
              nextFirefighters = [...nextFirefighters, ...spawnedCrew];
              eventsDirty = true;
            }
          }
          remainingTrucks.push(truck);
        } else if (truck.state === 'spraying') {
          const fire = nextFires.find((f) => f.id === truck.fireId);
          const sprayingCrewCount = nextFirefighters.filter(
            (ff) => ff.truckId === truck.id && ff.state === 'spraying',
          ).length;
          const crewSpeedMult = 1 + sprayingCrewCount * 0.22;
          truck.sprayingProgress = Math.min(1, truck.sprayingProgress + (scaledDt / 7.2) * crewSpeedMult);
          if (fire) {
            fire.extinguishing = true;
            fire.intensity = Math.max(0, 1 - truck.sprayingProgress);
            truck.turretYaw = Math.atan2(fire.x - truck.x, fire.z - truck.z) - truck.heading;
          }
          if (truck.sprayingProgress >= 1 || !fire) {
            if (fire) {
              fireToRemove.add(fire.id);
              const burnedB = buildingByUid.get(fire.buildingUid);
              const restoreAmt = burnedB && burnedB.condition < 68 ? 82 - burnedB.condition : 22;
              repairedBuildings.set(fire.buildingUid, restoreAmt);
              eventXpDelta += 35;
              eventNotifs.push({
                title: 'Đã dập tắt đám cháy!',
                message: `Xe cứu hỏa & lính cứu hỏa đã dập tắt an toàn và khắc phục sự cố tại ${fire.buildingName}.`,
                type: 'success',
                focusX: fire.x,
                focusZ: fire.z,
              });
              // Recall firefighters back to the truck
              nextFirefighters = nextFirefighters.map((ff) => {
                if (ff.truckId !== truck.id || ff.state === 'returning') return ff;
                const retWps = computeVehicleWaypoints(ff.x, ff.z, truck.x, truck.z, buildings, state.paths, 0.42);
                const firstRet = retWps.shift();
                return {
                  ...ff,
                  state: 'returning',
                  targetX: firstRet ? firstRet[0] : truck.x,
                  targetZ: firstRet ? firstRet[1] : truck.z,
                  waypoints: retWps,
                };
              });
            }
            const crewStillOutside = nextFirefighters.some((ff) => ff.truckId === truck.id);
            if (!crewStillOutside) {
              const [exitX] = findSafeFireTruckSpawn(buildings);
              const exitWps = computeVehicleWaypoints(truck.x, truck.z, exitX, 53, buildings, state.paths, 1.55);
              const firstExit = exitWps.shift();
              truck.state = 'leaving';
              truck.targetX = firstExit ? firstExit[0] : exitX;
              truck.targetZ = firstExit ? firstExit[1] : 53;
              truck.waypoints = exitWps;
              eventsDirty = true;
            }
          }
          remainingTrucks.push(truck);
        } else {
          // leaving along obstacle-free waypoints
          if (!hasClearVehicleSegment(truck.x, truck.z, truck.targetX, truck.targetZ, buildings, 1.75)) {
            const [exitX] = findSafeFireTruckSpawn(buildings);
            const exitWps = computeVehicleWaypoints(truck.x, truck.z, exitX, 53, buildings, state.paths, 1.85);
            const firstExit = exitWps.shift();
            if (firstExit) {
              truck.targetX = firstExit[0];
              truck.targetZ = firstExit[1];
              truck.waypoints = exitWps;
            }
          }
          const dx = truck.targetX - truck.x;
          const dz = truck.targetZ - truck.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 1.0) {
            const step = Math.min(dist, 9.2 * scaledDt);
            truck.x += (dx / dist) * step;
            truck.z += (dz / dist) * step;
            resolveVehicleBuildingPush(truck, buildings, 1.85);
            truck.heading = Math.atan2(dx, dz);
            truck.wheelSpin += step * 2.2;
            remainingTrucks.push(truck);
          } else if (truck.waypoints && truck.waypoints.length > 0) {
            const wp = truck.waypoints.shift()!;
            truck.targetX = wp[0];
            truck.targetZ = wp[1];
            remainingTrucks.push(truck);
          } else if (truck.z < 50) {
            truck.targetZ = 54;
            remainingTrucks.push(truck);
          } else {
            eventsDirty = true;
          }
        }
      }
      if (fireToRemove.size > 0) {
        nextFires = nextFires.filter((f) => !fireToRemove.has(f.id));
        eventsDirty = true;
      }
      if (remainingTrucks.length !== nextFireTrucks.length) {
        eventsDirty = true;
      }
      nextFireTrucks = remainingTrucks;
    }

    // Trigger periodic Random Events (Pickpocket gang OR rare Fire/Explosion + Fire Truck)
    eventCooldown -= scaledDt;
    fireEventCooldown = Math.max(0, fireEventCooldown - scaledDt);
    if (eventCooldown <= 0) {
      eventCooldown = 68 + Math.random() * 48;
      const canFire =
        fireEventCooldown <= 0 &&
        nextFires.length === 0 &&
        buildings.some((b) => {
          const d = BUILDING_MAP.get(b.defId);
          return d && b.isOpen && (d.category === 'rides' || d.category === 'entertainment' || d.category === 'services' || d.id === 'power_station');
        });
      const hasSecurityHq = buildings.some((b) => b.defId === 'security_hq' && b.isOpen && b.condition > 25);
      const canPickpocket = npcs.length >= 10 && nextPickpockets.length === 0 && (!hasSecurityHq || Math.random() < 0.45);
      const wantFire = canFire && (Math.random() < 0.24 || (!canPickpocket && lastRandomEventKind === 'pickpocket'));

      if (wantFire) {
        lastRandomEventKind = 'fire';
        fireEventCooldown = 280 + Math.random() * 140;
        const fireCandidates = buildings.filter((b) => {
          const d = BUILDING_MAP.get(b.defId);
          return d && b.isOpen && (d.category === 'rides' || d.category === 'entertainment' || d.category === 'services' || d.id === 'power_station');
        });
        if (fireCandidates.length > 0) {
          const b = fireCandidates[Math.floor(Math.random() * fireCandidates.length)];
          const def = BUILDING_MAP.get(b.defId)!;
          triggerFireOnBuilding(b, def, 'explosion');
        }
      } else if (canPickpocket) {
        lastRandomEventKind = 'pickpocket';
        const thiefCount = hasSecurityHq ? 1 + Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 3); // fewer thieves if Security HQ active
        const spawned: PickpocketThief[] = [];
        for (let k = 0; k < thiefCount; k++) {
          const sx = (Math.random() - 0.5) * 18;
          const sz = 24 + Math.random() * 14;
          spawned.push({
            id: uid('thf'),
            x: sx,
            z: sz,
            targetX: (Math.random() - 0.5) * 16,
            targetZ: 10 + Math.random() * 16,
            heading: Math.PI,
            speed: 3.15 + Math.random() * 0.45,
            walkPhase: Math.random() * 6,
            stolenCash: 0,
            stealCooldown: 2.0 + Math.random() * 2.0,
            lifeTimer: 48,
            targetNpcId: null,
            status: 'sneaking',
          });
        }
        nextPickpockets = [...nextPickpockets, ...spawned];
        eventsDirty = true;
        eventNotifs.push({
          title: 'Cảnh báo trộm móc túi!',
          message: `Phát hiện ${thiefCount} tên móc túi trà trộn vào công viên! Cảnh sát tuần tra sẽ lập tức truy bắt.`,
          type: 'warning',
          focusX: spawned[0].x,
          focusZ: spawned[0].z,
        });
      }
    }

    if (cleanedLitterIds.size > 0) {
      nextLitterSpots = nextLitterSpots.filter((l) => !cleanedLitterIds.has(l.id));
    }

    // 2e. Electric Sightseeing Trams (cruise obstacle-free loops, board & disembark seated passengers)
    const nextTrams = state.trams;
    const tramStops = nextTrams.length > 0 ? buildTramStops(buildings, state.paths) : [];
    for (let ti = 0; ti < nextTrams.length; ti++) {
      const tram = nextTrams[ti];
      // Prune missing NPCs from passengerIds
      if (tram.passengerIds.length > 0) {
        tram.passengerIds = tram.passengerIds.filter((pid) => npcById.has(pid));
      }
      if (tram.state === 'boarding') {
        tram.stopTimer -= scaledDt;
        // Keep seated passengers aligned with stopped tram
        for (let pi = 0; pi < tram.passengerIds.length; pi++) {
          const p = npcById.get(tram.passengerIds[pi]);
          if (p) {
            p.x = tram.x;
            p.z = tram.z;
            p.heading = tram.heading;
          }
        }
        if (tram.stopTimer <= 0) {
          // Disembark passengers whose tour timer expired
          const remainingIds: number[] = [];
          for (let pi = 0; pi < tram.passengerIds.length; pi++) {
            const p = npcById.get(tram.passengerIds[pi]);
            if (!p) continue;
            if (p.stateTimer <= 0 || isLateNightCurfew) {
              const side = pi % 2 === 0 ? -1.45 : 1.45;
              p.ridingTramId = null;
              p.tramSeatIndex = undefined;
              p.state = 'walking';
              p.x = tram.x + Math.cos(tram.heading) * side;
              p.z = tram.z - Math.sin(tram.heading) * side;
              p.energy = Math.min(100, p.energy + 28);
              p.satisfaction = Math.min(100, p.satisfaction + 10);
              p.animAction = 'celebrate';
              p.animTimer = 1.4;
              const goal = pickNextGoalRespectingCurfew(
                p,
                attractions,
                scenicSpots,
                lodgingVenues,
                state.paths,
                state.weather,
                nextTime,
                occupantCount,
                queueList,
                undefined,
                inboundCount,
              );
              if (goal.leavePark) p.state = 'leaving';
              assignTargetWithRoute(p, goal.pick);
            } else {
              remainingIds.push(p.id);
            }
          }
          tram.passengerIds = remainingIds;

          // Board nearby walking/resting guests into free seats (up to 6 seats)
          if (!isLateNightCurfew && tram.passengerIds.length < 6) {
            const usedSeats = new Set<number>();
            for (const pid of tram.passengerIds) {
              const p = npcById.get(pid);
              if (p?.tramSeatIndex !== undefined) usedSeats.add(p.tramSeatIndex);
            }
            for (let ni = 0; ni < npcs.length && tram.passengerIds.length < 6; ni++) {
              const cand = npcs[ni];
              if (
                cand.ridingTramId ||
                cand.lodgingCheckedIn ||
                (cand.state !== 'walking' && cand.state !== 'photo') ||
                cand.cash < 6
              ) {
                continue;
              }
              if (Math.hypot(cand.x - tram.x, cand.z - tram.z) <= 8.5) {
                let seatIdx = 0;
                while (usedSeats.has(seatIdx) && seatIdx < 6) seatIdx++;
                if (seatIdx >= 6) break;
                usedSeats.add(seatIdx);
                cand.cash -= 6;
                rideRevDelta += 6;
                cand.ridingTramId = tram.id;
                cand.tramSeatIndex = seatIdx;
                cand.targetBuildingUid = null;
                cand.waypoints = undefined;
                cand.state = 'riding';
                cand.animAction = 'ride';
                cand.stateTimer = 8.5 + Math.random() * 6.5;
                cand.x = tram.x;
                cand.z = tram.z;
                cand.heading = tram.heading;
                tram.passengerIds.push(cand.id);
              }
            }
          }

          // Advance to next sightseeing stop
          tram.routeIdx = (tram.routeIdx + 1) % Math.max(1, tramStops.length);
          const nextStop = tramStops[tram.routeIdx] ?? [0, 20];
          const wps = computeVehicleWaypoints(tram.x, tram.z, nextStop[0], nextStop[1], buildings, state.paths, 1.85);
          const firstWp = wps.shift();
          tram.targetX = firstWp ? firstWp[0] : nextStop[0];
          tram.targetZ = firstWp ? firstWp[1] : nextStop[1];
          tram.waypoints = wps;
          tram.state = 'cruising';
        }
      } else {
        // Cruising along obstacle-free road waypoints (never driving through buildings)
        resolveVehicleBuildingPush(tram, buildings, 1.85);
        if (!hasClearVehicleSegment(tram.x, tram.z, tram.targetX, tram.targetZ, buildings, 1.75)) {
          const destStop = tramStops[tram.routeIdx] ?? [0, 20];
          const rerouteWps = computeVehicleWaypoints(tram.x, tram.z, destStop[0], destStop[1], buildings, state.paths, 1.85);
          const first = rerouteWps.shift();
          if (first) {
            tram.targetX = first[0];
            tram.targetZ = first[1];
            tram.waypoints = rerouteWps;
          }
        }
        const tdx = tram.targetX - tram.x;
        const tdz = tram.targetZ - tram.z;
        const dist = Math.hypot(tdx, tdz);
        if (dist > 0.75) {
          const step = Math.min(dist, 5.4 * scaledDt);
          const nx = tram.x + (tdx / dist) * step;
          const nz = tram.z + (tdz / dist) * step;
          if (!isPointBlockedForVehicle(nx, nz, buildings, 1.75)) {
            tram.x = nx;
            tram.z = nz;
          } else {
            resolveVehicleBuildingPush(tram, buildings, 1.85);
            const destStop = tramStops[tram.routeIdx] ?? [0, 20];
            const rerouteWps = computeVehicleWaypoints(tram.x, tram.z, destStop[0], destStop[1], buildings, state.paths, 1.85);
            const first = rerouteWps.shift();
            if (first) {
              tram.targetX = first[0];
              tram.targetZ = first[1];
              tram.waypoints = rerouteWps;
            }
          }
          tram.heading = Math.atan2(tdx, tdz);
          tram.wheelSpin += step * 2.5;
        } else if (tram.waypoints && tram.waypoints.length > 0) {
          const wp = tram.waypoints.shift()!;
          tram.targetX = wp[0];
          tram.targetZ = wp[1];
        } else {
          tram.state = 'boarding';
          tram.stopTimer = 2.8;
        }
        for (let pi = 0; pi < tram.passengerIds.length; pi++) {
          const p = npcById.get(tram.passengerIds[pi]);
          if (p) {
            p.x = tram.x;
            p.z = tram.z;
            p.heading = tram.heading;
          }
        }
      }
    }

    // 2f. Police Military Parade (Strictly 1 Flag Commander + 6 Escorts · never disappears mid-park)
    let nextParade = state.parade;
    let paradeDirty = false;
    if (!nextParade) {
      paradeAutoTimer -= scaledDt;
      const hourMark = nextTime >= 10.3 && nextTime < 11.2 ? '10' : nextTime >= 16.3 && nextTime < 17.2 ? '16' : '';
      const dayKey = hourMark ? `${nextDay}_${hourMark}` : '';
      if (paradeAutoTimer <= 0 || (dayKey && dayKey !== lastParadeDayMark)) {
        paradeAutoTimer = 9999;
        if (dayKey) lastParadeDayMark = dayKey;
        const chosenMode = PARADE_MODES[paradeModeCycle % PARADE_MODES.length];
        paradeModeCycle++;
        const route = buildParadeRouteWaypoints(buildings, state.paths);
        const sx = 0;
        const sz = 31;
        const first = route[0] ?? [0, 24];
        const heading = Math.atan2(first[0] - sx, first[1] - sz);
        const estSpeed = chosenMode === 'moto' ? 5.4 : chosenMode === 'cavalry' ? 4.25 : 3.1;
        const estLen = estimateParadeRouteLength(sx, sz, route);
        const lifeTimer = Math.max(75, Math.min(340, estLen / estSpeed + 28));
        nextParade = {
          active: true,
          transportMode: chosenMode,
          x: sx,
          z: sz,
          targetX: first[0],
          targetZ: first[1],
          heading,
          walkPhase: 0,
          routeIdx: 0,
          lifeTimer,
          waypoints: route.slice(1),
          members: createParadeMembers(sx, sz, heading),
        };
        paradeDirty = true;
        soundEngine.playParadeFanfare();
        const modeDesc =
          chosenMode === 'cavalry'
            ? 'Cưỡi ngựa kỵ binh'
            : chosenMode === 'moto'
              ? 'Xe mô-tô cảnh sát'
              : 'Đi bộ quân phục';
        eventNotifs.push({
          title: 'Đoàn diễu binh cảnh sát!',
          message: `Đội hình 1 người cầm cờ Việt Nam + 6 chiến sĩ (${modeDesc}) đang diễu hành qua tất cả các tuyến đường công viên!`,
          type: 'success',
          focusX: sx,
          focusZ: sz,
        });
      }
    } else if (nextParade.active) {
      const mode: ParadeTransportMode = nextParade.transportMode ?? 'march';
      const moveSpeed = mode === 'moto' ? 5.4 : mode === 'cavalry' ? 4.25 : 3.1;
      const phaseRate = mode === 'moto' ? 12.0 : mode === 'cavalry' ? 9.5 : 8.4;

      nextParade.lifeTimer -= scaledDt;
      nextParade.walkPhase += scaledDt * phaseRate;
      const gateDist = Math.hypot(nextParade.x - 0, nextParade.z - 31);

      // If parade timer expires mid-park, smoothly march back to Main Gate (0, 31) before ending — NEVER vanish mid-map!
      if (nextParade.lifeTimer <= 0 && nextParade.routeIdx !== -1 && gateDist > 2.2) {
        nextParade.routeIdx = -1;
        const retWps = computeVehicleWaypoints(nextParade.x, nextParade.z, 0, 31, buildings, state.paths, 1.35);
        const firstRet = retWps.shift();
        if (firstRet) {
          nextParade.targetX = firstRet[0];
          nextParade.targetZ = firstRet[1];
          nextParade.waypoints = retWps;
        } else {
          nextParade.targetX = 0;
          nextParade.targetZ = 31;
          nextParade.waypoints = undefined;
        }
      }

      const pdx = nextParade.targetX - nextParade.x;
      const pdz = nextParade.targetZ - nextParade.z;
      const pDist = Math.hypot(pdx, pdz);
      if (pDist > 0.65) {
        const step = Math.min(pDist, moveSpeed * scaledDt);
        const nx = nextParade.x + (pdx / pDist) * step;
        const nz = nextParade.z + (pdz / pDist) * step;
        if (!isPointBlockedForVehicle(nx, nz, buildings, 1.15)) {
          nextParade.x = nx;
          nextParade.z = nz;
        } else {
          resolveVehicleBuildingPush(nextParade, buildings, 1.25);
        }
        nextParade.heading = Math.atan2(pdx, pdz);
      } else if (nextParade.waypoints && nextParade.waypoints.length > 0) {
        const wp = nextParade.waypoints.shift()!;
        nextParade.targetX = wp[0];
        nextParade.targetZ = wp[1];
      } else if (gateDist > 2.2) {
        nextParade.routeIdx = -1;
        const retWps = computeVehicleWaypoints(nextParade.x, nextParade.z, 0, 31, buildings, state.paths, 1.35);
        const firstRet = retWps.shift();
        nextParade.targetX = firstRet ? firstRet[0] : 0;
        nextParade.targetZ = firstRet ? firstRet[1] : 31;
        nextParade.waypoints = retWps;
      } else {
        nextParade = null;
        paradeDirty = true;
      }

      if (nextParade) {
        const sinH = Math.sin(nextParade.heading);
        const cosH = Math.cos(nextParade.heading);
        const rightX = cosH;
        const rightZ = -sinH;
        const rowGap = mode === 'march' ? 1.55 : mode === 'cavalry' ? 2.6 : 2.45;
        const colLat = mode === 'march' ? 0.95 : mode === 'cavalry' ? 1.15 : 1.05;
        // Strictly 1 Flag Commander + 6 Soldiers (7 members total)
        const offsets: [number, number][] = [
          [0, 0],
          [-colLat, -rowGap],
          [colLat, -rowGap],
          [-colLat, -rowGap * 2],
          [colLat, -rowGap * 2],
          [-colLat, -rowGap * 3],
          [colLat, -rowGap * 3],
        ];
        for (let mi = 0; mi < nextParade.members.length; mi++) {
          const mem = nextParade.members[mi];
          const [lat, fwd] = offsets[mi] ?? [0, -mi * rowGap];
          mem.x = nextParade.x + rightX * lat + sinH * fwd;
          mem.z = nextParade.z + rightZ * lat + cosH * fwd;
          mem.heading = nextParade.heading;
          mem.walkPhase = nextParade.walkPhase + mi * 0.3;
        }
      }
    }

    // 2f. Unified 2-Pass Solid Crowd Separation (NPCs + Player + Staff/Vendor Carts + Pickpockets + Parade)
    // Guarantees characters never pass through each other, props, or buildings
    {
      interface CrowdBody {
        ref: { x: number; z: number };
        r: number;
        movable: boolean;
      }
      const bodies: CrowdBody[] = [];
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        if (
          n.ridingTramId ||
          n.state === 'riding' ||
          n.state === 'eating' ||
          n.state === 'shopping' ||
          n.state === 'resting'
        ) {
          continue;
        }
        const r = (BODY_BUILD_PRESETS[n.bodyBuild ?? 'normal'] ?? BODY_BUILD_PRESETS.normal).collisionRadius;
        const movable = n.state === 'walking' || n.state === 'entering' || n.state === 'leaving';
        bodies.push({ ref: n, r, movable });
      }
      for (let i = 0; i < staffList.length; i++) {
        const m = staffList[i];
        if (typeof m.x !== 'number' || typeof m.z !== 'number') continue;
        const r = m.role === 'vendor' ? 0.96 : 0.62;
        const movable = m.taskState === 'moving' || m.taskState === 'patrolling';
        bodies.push({ ref: m as { x: number; z: number }, r, movable });
      }
      for (let i = 0; i < nextPickpockets.length; i++) {
        const th = nextPickpockets[i];
        if (th.status === 'arrested') continue;
        bodies.push({ ref: th, r: 0.58, movable: true });
      }
      if (nextParade?.active) {
        const pRad = nextParade.transportMode === 'march' ? 0.78 : 1.08;
        for (let i = 0; i < nextParade.members.length; i++) {
          const pm = nextParade.members[i];
          bodies.push({ ref: pm, r: pRad, movable: false });
        }
      }

      const crowdCell = 3;
      const grid = new Map<string, number[]>();
      for (let idx = 0; idx < bodies.length; idx++) {
        const b = bodies[idx];
        const gx = Math.floor(b.ref.x / crowdCell);
        const gz = Math.floor(b.ref.z / crowdCell);
        const k = `${gx},${gz}`;
        const list = grid.get(k);
        if (list) list.push(idx);
        else grid.set(k, [idx]);
      }

      for (let pass = 0; pass < 2; pass++) {
        for (let aIdx = 0; aIdx < bodies.length; aIdx++) {
          const a = bodies[aIdx];
          if (!a.movable) continue;
          const gx = Math.floor(a.ref.x / crowdCell);
          const gz = Math.floor(a.ref.z / crowdCell);
          for (let ox = -1; ox <= 1; ox++) {
            for (let oz = -1; oz <= 1; oz++) {
              const cellList = grid.get(`${gx + ox},${gz + oz}`);
              if (!cellList) continue;
              for (let ci = 0; ci < cellList.length; ci++) {
                const bIdx = cellList[ci];
                if (bIdx === aIdx) continue;
                const b = bodies[bIdx];
                if (b.movable && bIdx < aIdx) continue;
                const dx = a.ref.x - b.ref.x;
                const dz = a.ref.z - b.ref.z;
                const minDist = a.r + b.r;
                const d2 = dx * dx + dz * dz;
                if (d2 >= minDist * minDist) continue;
                let nx = 1;
                let nz = 0;
                let d = 0;
                if (d2 > 0.0001) {
                  d = Math.sqrt(d2);
                  nx = dx / d;
                  nz = dz / d;
                } else {
                  const ang = ((aIdx * 1.73 + bIdx * 2.41) % 6.28);
                  nx = Math.cos(ang);
                  nz = Math.sin(ang);
                }
                const overlap = minDist - d;
                if (b.movable) {
                  const push = overlap * 0.52;
                  a.ref.x += nx * push;
                  a.ref.z += nz * push;
                  b.ref.x -= nx * push;
                  b.ref.z -= nz * push;
                } else {
                  const push = Math.min(overlap, 0.85);
                  a.ref.x += nx * push;
                  a.ref.z += nz * push;
                }
              }
            }
          }
        }
      }

      // Final wall-safety pass so crowd separation never nudges anyone inside a building/prop
      for (let idx = 0; idx < bodies.length; idx++) {
        const b = bodies[idx];
        if (!b.movable) continue;
        resolveCharacterBuildingCollision(b.ref, null);
        b.ref.x = Math.max(-72, Math.min(72, b.ref.x));
        b.ref.z = Math.max(-72, Math.min(44, b.ref.z));
      }
    }

    simAccumulator += scaledDt;
    autoBackupAcc += dt;
    balloonSoundCooldown = Math.max(0, balloonSoundCooldown - dt);

    // 3. Macro simulation update every 0.9s (NPC needs, spawns, building wear, quests, reputation)
    let shouldCommit =
      rolledDay ||
      paradeDirty ||
      fireworksDirty ||
      ticketRevDelta > 0 ||
      rideRevDelta > 0 ||
      serviceRevDelta > 0 ||
      recoveredCashDelta > 0 ||
      eventsDirty ||
      newlyDroppedLitter.length > 0 ||
      cleanedLitterIds.size > 0 ||
      repairedBuildings.size > 0;
    let nextMoney = state.money + ticketRevDelta + rideRevDelta + serviceRevDelta + recoveredCashDelta;
    const todayEco = {
      ...state.todayEconomy,
      ticketRevenue: state.todayEconomy.ticketRevenue + ticketRevDelta,
      rideRevenue: state.todayEconomy.rideRevenue + rideRevDelta,
      serviceRevenue: state.todayEconomy.serviceRevenue + serviceRevDelta,
    };

    let nextBuildings = state.buildings;
    let buildingsDirty = false;
    if (revByBuilding.size > 0 || repairedBuildings.size > 0) {
      buildingsDirty = true;
      nextBuildings = nextBuildings.map((b) => {
        const delta = revByBuilding.get(b.uid);
        const repairAmt = repairedBuildings.get(b.uid) ?? 0;
        const qCount = queueList.get(b.uid)?.length ?? 0;
        const occCount = occupantCount.get(b.uid) ?? 0;
        if (!delta && repairAmt === 0 && b.queueCount === qCount && (b.activeGuests ?? 0) === occCount) return b;
        const nextCond =
          repairAmt !== 0
            ? Number(Math.max(8, Math.min(100, b.condition + repairAmt)).toFixed(1))
            : b.condition;
        return {
          ...b,
          queueCount: qCount,
          activeGuests: occCount,
          condition: nextCond,
          isOpen: repairAmt >= 18 && nextCond >= 65 ? true : b.isOpen,
          totalRevenue: b.totalRevenue + (delta?.rev ?? 0),
          visitorsServed: b.visitorsServed + (delta?.served ?? 0),
        };
      });
    }

    let nextWeather = state.weather;
    let nextReputation = state.reputation;
    let nextSatisfaction = state.satisfaction;
    let nextNpcs = npcs;
    let nextPets = pets;
    let nextNpcId = state.nextNpcId;
    let nextPetId = state.nextPetId;
    let nextQuests = state.quests;
    let nextAchievements = state.achievements;
    let nextHistory = state.economyHistory;
    let nextToday = todayEco;
    const unlockedNotifs: { title: string; message: string }[] = [];

    if (simAccumulator >= 0.9) {
      simAccumulator = 0;
      shouldCommit = true;
      if (pedStallTracker.size > 380) pedStallTracker.clear();

      // Remove NPCs that reached exit & orphan pets
      const activeNpcs = nextNpcs.filter((n) => !(n.state === 'leaving' && n.z > 40));
      const activeIds = new Set(activeNpcs.map((n) => n.id));
      nextPets = nextPets.filter((p) => activeIds.has(p.ownerId));

      // Update needs & mood (including Player Energy, Living Needs & Fainting threshold)
      let satSum = 0;
      for (const n of activeNpcs) {
        const isPlayerNpc = n.id === state.activePlayerNpcId;
        const isRestingPosture =
          n.state === 'resting' ||
          ((n.animTimer ?? 0) > 0 && (n.animAction === 'sit' || n.animAction === 'lie' || n.animAction === 'sleep'));

        if (isPlayerNpc && !n.isFainted) {
          n.hunger = Math.min(100, n.hunger + 0.42);
          n.thirst = Math.min(100, n.thirst + 0.52);
          n.bladder = Math.min(100, n.bladder + 0.36);
          n.hygiene = Math.min(100, (n.hygiene ?? 12) + 0.28);
          if (!isRestingPosture) {
            n.energy = Math.max(0, n.energy - 0.18);
          }
          const livingPct = getNpcLivingNeedsPercent(n);
          if (n.energy <= 0 || livingPct <= 0) {
            n.isFainted = true;
            n.faintedReason = n.energy <= 0 ? 'energy' : 'living';
            n.animAction = 'faint';
            n.animTimer = 6.0;
            n.manualMoveDir = null;
            n.waypoints = undefined;
            n.lastChatText =
              n.faintedReason === 'energy'
                ? 'Kiệt sức xỉu rồi! Cần nghỉ ngơi...'
                : 'Đói khát/vệ sinh quá mức xỉu rồi!';
            n.lastChatExpiresAt = Date.now() + 5000;
          }
        } else if (!isPlayerNpc) {
          n.hunger = Math.min(100, n.hunger + 1.05);
          n.thirst = Math.min(100, n.thirst + 1.2);
          n.bladder = Math.min(100, n.bladder + 0.85);
          n.hygiene = Math.min(100, (n.hygiene ?? 18) + 0.45);
          n.energy = Math.max(5, n.energy - 0.55);
        }

        if (n.hunger > 75 || n.thirst > 75 || n.bladder > 80) {
          n.satisfaction = Math.max(10, n.satisfaction - 1.4);
        }
        if (state.weather === 'rain') {
          n.satisfaction = Math.max(15, n.satisfaction - 0.3);
        }

        n.mood = computeMood(n.satisfaction, n.energy);
        satSum += n.satisfaction;
      }

      // Compute efficiency-weighted staff effects across ALL staff roles
      const sumRoleEff = (role: StaffRole) =>
        state.staff.filter((s) => s.role === role).reduce((acc, m) => acc + m.efficiency, 0);

      const janitorEff = sumRoleEff('janitor');
      const securityEff = sumRoleEff('security');
      const policeEff = sumRoleEff('police');
      const clownEff = sumRoleEff('clown');
      const circusClownEff = sumRoleEff('circus_clown');
      const vendorEff = sumRoleEff('vendor');
      const promoterEff = sumRoleEff('promoter');
      const techEff = sumRoleEff('technician');
      const ticketEff = sumRoleEff('ticket_seller');
      const lifeguardEff = sumRoleEff('lifeguard');
      const restaurantEff = sumRoleEff('restaurant_staff');
      const managerEff = sumRoleEff('manager');

      // Clowns riding unicycles cheer up nearby guests along walkways
      const clowns = state.staff.filter((s) => s.role === 'clown');
      if (clowns.length > 0) {
        for (const n of activeNpcs) {
          for (const c of clowns) {
            if (Math.hypot(n.x - (c.x ?? 0), n.z - (c.z ?? 0)) < 7.5) {
              n.satisfaction = Math.min(100, n.satisfaction + 0.9 * c.efficiency);
              break;
            }
          }
        }
      }

      // Stationary Circus Clowns perform juggling tricks & gift free balloons to passing children
      const circusClowns = state.staff.filter((s) => s.role === 'circus_clown');
      if (circusClowns.length > 0) {
        for (let ci = 0; ci < circusClowns.length; ci++) {
          const cc = circusClowns[ci];
          let gifted = 0;
          for (let ni = 0; ni < activeNpcs.length; ni++) {
            const n = activeNpcs[ni];
            if (n.state === 'riding' || n.state === 'leaving' || n.ridingTramId) continue;
            const d2 = (n.x - (cc.x ?? 0)) ** 2 + (n.z - (cc.z ?? 0)) ** 2;
            if (d2 <= 38) {
              n.satisfaction = Math.min(100, n.satisfaction + 1.25 * cc.efficiency);
              if (n.ageGroup === 'child' && !n.hasBalloon && gifted < 2) {
                n.hasBalloon = true;
                n.balloonColor = BALLOON_COLORS[(n.id + ci) % BALLOON_COLORS.length];
                n.satisfaction = Math.min(100, n.satisfaction + 11);
                n.animAction = 'celebrate';
                n.animTimer = 2.2;
                cc.heading = Math.atan2(n.x - (cc.x ?? 0), n.z - (cc.z ?? 0));
                cc.currentTask = 'Tặng bóng bay miễn phí cho bé!';
                gifted++;
                if (balloonSoundCooldown <= 0) {
                  balloonSoundCooldown = 2.6;
                  soundEngine.playBalloonGift();
                }
              } else if (n.state === 'walking' && (n.animTimer ?? 0) <= 0 && Math.random() < 0.14) {
                n.animAction = 'laugh';
                n.animTimer = 1.5;
              }
            }
          }
        }
      }

      // Promoters & cheering Vendors attract walking guests toward nearby rides/entertainment
      const activePromoters = state.staff.filter(
        (s) => (s.role === 'promoter' || (s.role === 'vendor' && s.promoMode === 'cheer')) && s.taskState === 'working' && s.targetUid,
      );
      if (activePromoters.length > 0) {
        for (let pi = 0; pi < activePromoters.length; pi++) {
          const pr = activePromoters[pi];
          const promoB = pr.targetUid ? buildingByUid.get(pr.targetUid) : undefined;
          const promoDef = promoB ? BUILDING_MAP.get(promoB.defId) : undefined;
          if (!promoB || !promoDef || !promoB.isOpen || promoB.condition <= 20) continue;
          const occ = occupantCount.get(promoB.uid) ?? 0;
          const maxCap = Math.max(4, Math.round(promoDef.capacity * (1 + (promoB.level - 1) * 0.25)));
          const qLen = queueList.get(promoB.uid)?.length ?? 0;
          const maxQ = getEffectiveMaxQueue(promoB, promoDef);
          let lured = 0;
          for (let ni = 0; ni < activeNpcs.length; ni++) {
            const n = activeNpcs[ni];
            if (n.state !== 'walking' || n.ridingTramId || n.lodgingCheckedIn) continue;
            const d2 = (n.x - (pr.x ?? 0)) ** 2 + (n.z - (pr.z ?? 0)) ** 2;
            if (d2 <= 144) {
              n.satisfaction = Math.min(100, n.satisfaction + 1.15);
              if (
                lured < 2 &&
                n.targetBuildingUid !== promoB.uid &&
                !n.recentBuildingUids?.includes(promoB.uid) &&
                n.cash >= promoB.ticketPrice &&
                (occ < maxCap || qLen < maxQ) &&
                Math.random() < 0.34
              ) {
                const ep = getBuildingEntrancePos(promoB);
                assignTargetWithRoute(n, { x: ep.x, z: ep.z, buildingUid: promoB.uid });
                n.animAction = 'laugh';
                n.animTimer = 1.4;
                lured++;
              }
            }
          }
        }
      }

      // Parade cheers up & delights nearby spectators
      if (nextParade?.active) {
        eventRepDelta += 0.25;
        for (let ni = 0; ni < activeNpcs.length; ni++) {
          const n = activeNpcs[ni];
          if (n.state === 'riding' || n.ridingTramId) continue;
          if (Math.hypot(n.x - nextParade.x, n.z - nextParade.z) <= 11.5) {
            n.satisfaction = Math.min(100, n.satisfaction + 1.9);
            if (n.state === 'walking' && (n.animTimer ?? 0) <= 0) {
              n.animAction = 'celebrate';
              n.animTimer = 1.8;
            }
          }
        }
      }

      // Stationary crowd-targeting street vendor pushcarts sell ice cream, popcorn & balloons
      let vendorRevDelta = 0;
      const vendors = state.staff.filter((s) => s.role === 'vendor');
      if (vendors.length > 0) {
        for (let vi = 0; vi < vendors.length; vi++) {
          const v = vendors[vi];
          const maxServe = Math.max(1, Math.ceil(v.efficiency * 2));
          let servedCount = 0;
          for (let ni = 0; ni < activeNpcs.length && servedCount < maxServe; ni++) {
            const n = activeNpcs[ni];
            if (n.state === 'riding' || n.state === 'leaving' || n.lodgingCheckedIn) continue;
            if (n.cash < 8) continue;
            const wantsTreat = n.hunger > 14 || n.thirst > 14 || (n.ageGroup === 'child' && !n.hasBalloon);
            if (!wantsTreat) continue;
            if (Math.hypot(n.x - (v.x ?? 0), n.z - (v.z ?? 0)) <= 5.5) {
              if (Math.random() > 0.52) continue;
              const salePrice = n.ageGroup === 'child' ? 8 : 10;
              n.cash -= salePrice;
              n.hunger = Math.max(0, n.hunger - 18);
              n.thirst = Math.max(0, n.thirst - 22);
              n.satisfaction = Math.min(100, n.satisfaction + 3.5);
              if ((n.ageGroup === 'child' || vi % 3 === 0) && !n.hasBalloon) {
                n.hasBalloon = true;
                n.balloonColor = BALLOON_COLORS[n.id % BALLOON_COLORS.length];
              }
              vendorRevDelta += salePrice;
              servedCount++;
            }
          }
          if (servedCount > 0) {
            v.vendorSalesWindow = (v.vendorSalesWindow ?? 0) + servedCount;
            if (v.taskState !== 'working') {
              v.taskState = 'working';
              v.workTimer = 18;
            }
            v.currentTask =
              vi % 3 === 0
                ? `Đang dừng bán bong bóng (${v.vendorSalesWindow} lượt)`
                : vi % 3 === 1
                  ? `Đang dừng bán kem (${v.vendorSalesWindow} lượt)`
                  : `Đang dừng bán bắp rang (${v.vendorSalesWindow} lượt)`;
          }
        }
      }
      if (vendorRevDelta > 0) {
        nextMoney += vendorRevDelta;
        nextToday = {
          ...nextToday,
          serviceRevenue: nextToday.serviceRevenue + vendorRevDelta,
        };
      }

      const hasWaterAttraction = nextBuildings.some((b) => b.defId === 'water_park' || b.defId === 'swimming_pool');
      const lifeguardBonus = hasWaterAttraction ? Math.min(6, lifeguardEff * 3) : 0;

      const avgNpcSat = activeNpcs.length > 0 ? satSum / activeNpcs.length : 75;
      const staffBonus = Math.min(
        28,
        janitorEff * 2.2 +
          securityEff * 1.6 +
          policeEff * 2.1 +
          clownEff * 2.6 +
          circusClownEff * 2.8 +
          vendorEff * 1.9 +
          promoterEff * 2.0 +
          managerEff * 2.8 +
          restaurantEff * 1.4 +
          lifeguardBonus,
      );
      const litterPenalty = Math.min(10, nextLitterSpots.length * 0.45);
      const incidentPenalty = Math.min(12, nextFires.length * 6 + nextPickpockets.length * 1.8);
      const utilityPenalty =
        (state.powerDemand > state.powerSupply ? 10 : 0) +
        (state.waterDemand > state.waterSupply ? 8 : 0);
      nextSatisfaction = Math.round(
        Math.max(15, Math.min(99, avgNpcSat * 0.88 + staffBonus - utilityPenalty - litterPenalty - incidentPenalty)),
      );

      // Attractiveness from buildings
      let attrSum = 0;
      for (const b of nextBuildings) {
        const def = BUILDING_MAP.get(b.defId);
        if (def && b.isOpen) attrSum += def.attractiveness * (1 + (b.level - 1) * 0.3);
      }
      nextReputation = Math.round(
        Math.max(
          15,
          Math.min(
            100,
            22 +
              attrSum * 0.25 +
              nextSatisfaction * 0.35 +
              state.marketingBudget * 0.015 +
              Math.min(11, securityEff * 1.3 + policeEff * 2.0 + clownEff * 1.2 + circusClownEff * 1.4 + promoterEff * 1.3 + vendorEff * 1.0 + lifeguardBonus * 0.5) +
              eventRepDelta,
          ),
        ),
      );

      // Building wear, passive tech upkeep, active guests & queue sync (avoid unnecessary object churn)
      const repairPower = techEff * 1.15 + managerEff * 0.45;
      let anyBuildingChanged = false;
      const mappedBuildings = nextBuildings.map((b) => {
        const def = BUILDING_MAP.get(b.defId);
        const qCount = queueList.get(b.uid)?.length ?? 0;
        const occCount = occupantCount.get(b.uid) ?? 0;
        if (!def || def.category === 'decor' || def.isPath || PARKING_BUILDING_IDS.has(def.id)) {
          if (b.queueCount === qCount && (b.activeGuests ?? 0) === occCount) return b;
          anyBuildingChanged = true;
          return { ...b, queueCount: qCount, activeGuests: occCount };
        }
        const wear = b.isOpen ? (def.category === 'rides' ? 0.11 : 0.04) : 0.008;
        const cond = Number(Math.max(10, Math.min(100, b.condition - wear + repairPower * 0.34)).toFixed(1));
        if (b.condition === cond && b.queueCount === qCount && (b.activeGuests ?? 0) === occCount) return b;
        anyBuildingChanged = true;
        return {
          ...b,
          condition: cond,
          queueCount: qCount,
          activeGuests: occCount,
        };
      });
      if (anyBuildingChanged) {
        nextBuildings = mappedBuildings;
        buildingsDirty = true;
      }

      // Occasional litter spot spawn along busy walkways (75% lower chance within 14m of a trash_bin)
      if (activeNpcs.length > 12 && state.paths.length > 0 && nextLitterSpots.length < MAX_LITTER && Math.random() < 0.28) {
        const rp = state.paths[Math.floor(Math.random() * state.paths.length)];
        const lx = rp.x + (Math.random() - 0.5) * 1.6;
        const lz = rp.z + (Math.random() - 0.5) * 1.6;
        const binNearby = nextBuildings.some(
          (b) => b.defId === 'trash_bin' && Math.hypot(b.x - lx, b.z - lz) <= 14,
        );
        if (!binNearby || Math.random() < 0.25) {
          nextLitterSpots = [
            ...nextLitterSpots,
            {
              id: uid('lit'),
              x: lx,
              z: lz,
              variant: Math.floor(Math.random() * 3),
            },
          ];
        }
      }

      // Spawn new visitors based on reputation, transit/parking capacity, and ticket price
      const parkingCap = nextBuildings.reduce((acc, b) => {
        if (b.defId === 'parking_lot') return acc + 60 * b.level;
        if (b.defId === 'parking_honda') return acc + 45 * b.level;
        if (b.defId === 'parking_moto') return acc + 40 * b.level;
        if (b.defId === 'parking_bus') return acc + 85 * b.level;
        if (b.defId === 'parking_tour_bus') return acc + 115 * b.level;
        if (b.defId === 'monorail_station') return acc + 55 * b.level;
        return acc;
      }, 40);
      const targetPop = Math.min(
        MAX_NPCS,
        Math.round(
          Math.min(
            parkingCap + 30,
            (nextReputation * 1.45 + state.marketingBudget * 0.045) * (state.weather === 'rain' ? 0.72 : 1.0),
          ),
        ),
      );

      const ticketBooths = nextBuildings.filter((b) => b.defId === 'ticket_booth').length;
      const spawnBatch = Math.min(5, Math.max(1, Math.round(1 + ticketEff + ticketBooths)));

      // Day spawn window (06:00 - 21:30) plus modest night-venue arrivals (21:30 - 00:30) ONLY when night venues/hotels operate
      const nightActiveAttractions = attractions.filter((b) => {
        const d = BUILDING_MAP.get(b.defId);
        if (!d) return false;
        if (d.id === 'park_bench' || d.id === 'gazebo_pavilion' || d.id === 'restroom') return false;
        const hrs = getBuildingOperatingHours(b, d);
        return hrs.closeHour <= 5 || hrs.closeHour >= 23 || (hrs.openHour === 0 && hrs.closeHour === 24);
      });
      const nightTargetCap =
        nightActiveAttractions.length > 0
          ? Math.min(
              targetPop,
              Math.round(
                10 +
                  nightActiveAttractions.reduce((acc, b) => {
                    const d = BUILDING_MAP.get(b.defId);
                    return acc + (d ? Math.min(28, d.capacity * 0.75) : 10);
                  }, 0),
              ),
            )
          : 0;

      const isDaySpawn = true;
      const curVirtualCount = activeNpcs.filter(
        (n) => !n.isLiveViewer && n.id !== state.activePlayerNpcId,
      ).length;

      if (state.isLiveRoomActive) {
        const neededVirtual = Math.max(0, state.virtualGuestQuota - curVirtualCount);
        const batch = Math.min(spawnBatch, neededVirtual);
        for (let s = 0; s < batch && activeNpcs.length < MAX_NPCS; s++) {
          const id = nextNpcId++;
          const newcomer = createNpcVisitor(id, {
            x: (Math.random() - 0.5) * 4,
            z: 36 + Math.random() * 4,
            targetX: (Math.random() - 0.5) * 3,
            targetZ: 29,
            state: 'entering',
            stateTimer: 0,
            hasUmbrella: state.weather === 'rain',
          });
          activeNpcs.push(newcomer);
          if (newcomer.ageGroup === 'adult' && nextPets.length < MAX_PETS && id % 4 === 0) {
            nextPets.push(createPetForOwner(nextPetId++, newcomer));
          }
        }
      } else {
        const isNightVenueSpawn = false;
        const allowedBatch = isDaySpawn ? spawnBatch : 1;

        if (activeNpcs.length < targetPop && (isDaySpawn || isNightVenueSpawn)) {
          for (let s = 0; s < allowedBatch && activeNpcs.length < targetPop; s++) {
            const id = nextNpcId++;
            const newcomer = createNpcVisitor(id, {
              x: (Math.random() - 0.5) * 4,
              z: 37 + Math.random() * 4,
              targetX: (Math.random() - 0.5) * 3,
              targetZ: 29,
              state: 'entering',
              stateTimer: 0,
              hasUmbrella: state.weather === 'rain',
            });
            activeNpcs.push(newcomer);
            if (newcomer.ageGroup === 'adult' && nextPets.length < MAX_PETS && id % 4 === 0) {
              nextPets.push(createPetForOwner(nextPetId++, newcomer));
            }
          }
        }
      }
      nextNpcs = activeNpcs;

      // Update quests & achievements with automatic completion alerts
      const nonPathCount = nextBuildings.filter((b) => {
        const d = BUILDING_MAP.get(b.defId);
        return d && (d.category === 'rides' || d.category === 'entertainment' || d.category === 'services');
      }).length;
      const hasPaths = state.paths.length >= 6;
      const hasCoaster = nextBuildings.some((b) => b.defId === 'roller_coaster') ? 1 : 0;
      const unlockedExtraZones = state.zones.filter((z) => z.unlocked && z.id !== 'center').length;
      const todayGrossRev = nextToday.ticketRevenue + nextToday.rideRevenue + nextToday.serviceRevenue;

      nextQuests = state.quests.map((q) => {
        let prog = q.progress;
        if (q.id === 'q_first_park') prog = hasPaths ? nonPathCount : Math.min(4, nonPathCount);
        else if (q.id === 'q_roller_coaster') prog = hasCoaster;
        else if (q.id === 'q_100_visitors') prog = Math.max(q.progress, nextNpcs.length);
        else if (q.id === 'q_satisfaction_80') prog = nextSatisfaction;
        else if (q.id === 'q_revenue_target') prog = Math.max(q.progress, Math.round(todayGrossRev));
        else if (q.id === 'q_unlock_zone') prog = unlockedExtraZones;

        const completed = q.completed || prog >= q.target;
        if (completed && !q.completed) {
          unlockedNotifs.push({
            title: 'Hoàn thành nhiệm vụ!',
            message: `${q.title} – Mở bảng Nhiệm vụ để nhận +$${q.rewardCash.toLocaleString()}!`,
          });
        }
        return { ...q, progress: Math.min(q.target, prog), completed };
      });

      nextAchievements = state.achievements.map((a) => {
        if (a.unlocked) return a;
        let ok = false;
        if (a.id === 'ach_grand_opening' && nextNpcs.length > 0) ok = true;
        if (a.id === 'ach_architect' && nextBuildings.length >= 15) ok = true;
        if (
          a.id === 'ach_coaster_king' &&
          nextBuildings.some((b) => b.defId === 'roller_coaster') &&
          nextBuildings.some((b) => b.defId === 'drop_tower')
        )
          ok = true;
        if (a.id === 'ach_tycoon' && nextMoney >= 25000) ok = true;
        if (a.id === 'ach_five_star' && nextReputation >= 85) ok = true;
        if (ok) {
          unlockedNotifs.push({
            title: 'Mở khóa Thành tựu!',
            message: `${a.title}: ${a.description}`,
          });
        }
        return ok ? { ...a, unlocked: true, unlockedDay: nextDay } : a;
      });
    }

    // 4. End of day financial settlement
    if (rolledDay) {
      const staffCost = state.staff.reduce((sum, m) => sum + m.salaryPerDay, 0);
      const managerDiscount = Math.max(0.7, 1 - state.staff.filter((s) => s.role === 'manager').length * 0.08);
      const maintenanceCost = Math.round(
        nextBuildings.reduce((sum, b) => {
          const d = BUILDING_MAP.get(b.defId);
          return sum + (d ? d.maintenancePerDay : 0);
        }, 0) * managerDiscount,
      );
      const utilityCost = Math.round(state.powerDemand * 1.4 + state.waterDemand * 1.1);
      const marketingCost = state.marketingBudget;
      const totalRev = nextToday.ticketRevenue + nextToday.rideRevenue + nextToday.serviceRevenue;
      const totalExp = staffCost + maintenanceCost + utilityCost + marketingCost;
      const netProfit = totalRev - totalExp;

      nextMoney -= totalExp;

      const closedDayRecord: DailyEconomyRecord = {
        ...nextToday,
        staffCost,
        utilityCost,
        maintenanceCost,
        marketingCost,
        netProfit,
        visitors: nextNpcs.length,
        satisfaction: nextSatisfaction,
      };
      nextHistory = [...state.economyHistory.slice(-29), closedDayRecord];
      nextToday = createDefaultToday(nextDay);

      if (state.autoWeather) {
        const pool: WeatherType[] = ['sunny', 'sunny', 'cloudy', 'rain', 'fog'];
        nextWeather = pool[Math.floor(Math.random() * pool.length)];
      }
    }

    let playerStayRewardDirty = false;
    if (state.activePlayerNpcId !== null && playerStayEarnAcc >= 5.0) {
      playerStayEarnAcc -= 5.0;
      const pIdx = nextNpcs.findIndex((n) => n.id === state.activePlayerNpcId);
      if (pIdx !== -1) {
        const rewardCoins = 8;
        const curP = nextNpcs[pIdx];
        nextNpcs[pIdx] = {
          ...curP,
          cash: curP.cash + rewardCoins,
          watchSeconds: (curP.watchSeconds ?? 0) + 5,
          watchEarnings: (curP.watchEarnings ?? 0) + rewardCoins,
        };
        playerStayRewardDirty = true;
      }
    }

    if (shouldCommit) {
      uiTimeCommitAcc = 0;
      const nowTs = Date.now();
      const candidateNotifs: ParkNotification[] = [
        ...eventNotifs.map((n) => ({
          id: uid('n'),
          title: n.title,
          message: n.message,
          type: n.type,
          timestamp: nowTs,
          focusX: n.focusX,
          focusZ: n.focusZ,
        })),
        ...unlockedNotifs.map((n) => ({
          id: uid('n'),
          title: n.title,
          message: n.message,
          type: 'success' as const,
          timestamp: nowTs,
        })),
      ];
      let extraNotifs = state.notifications;
      if (candidateNotifs.length > 0) {
        const nextList = [...state.notifications];
        for (const cand of candidateNotifs) {
          const dup = nextList.some(
            (ex) => ex.title === cand.title && ex.message === cand.message && nowTs - ex.timestamp < 3000,
          );
          if (!dup) nextList.push(cand);
        }
        extraNotifs = nextList.slice(-6);
      }

      if (unlockedNotifs.length > 0) {
        soundEngine.playQuestComplete();
      }

      const nextXpVal = state.xp + eventXpDelta;
      const nextLevelVal = eventXpDelta > 0 ? getLevelFromXp(nextXpVal) : state.level;

      let nextSelectedNpcId = state.selectedNpcId;
      let nextFollowTarget = state.followTarget;
      if (nextSelectedNpcId !== null && !nextNpcs.some((n) => n.id === nextSelectedNpcId)) {
        nextSelectedNpcId = null;
      }
      if (nextFollowTarget?.kind === 'npc' && !nextNpcs.some((n) => n.id === nextFollowTarget!.id)) {
        const replacement = nextNpcs.find((n) => n.state !== 'leaving') ?? nextNpcs[0];
        nextFollowTarget = replacement ? { ...nextFollowTarget, id: replacement.id } : null;
      }

      set({
        timeOfDay: nextTime,
        day: nextDay,
        money: Math.round(nextMoney),
        xp: nextXpVal,
        level: nextLevelVal,
        weather: nextWeather,
        reputation: Math.max(10, Math.min(100, nextReputation + (simAccumulator > 0 ? eventRepDelta : 0))),
        satisfaction: nextSatisfaction,
        buildings: buildingsDirty ? nextBuildings : state.buildings,
        staff: simAccumulator === 0 || eventsDirty ? [...staffList] : state.staff,
        litterSpots: nextLitterSpots,
        pickpockets: nextPickpockets,
        fires: nextFires,
        fireTrucks: nextFireTrucks,
        firefighters: nextFirefighters,
        trams: [...nextTrams],
        parade: nextParade ? { ...nextParade, members: [...nextParade.members] } : null,
        fireworksActive: nextFireworksActive,
        fireworksTimer: nextFireworksTimer,
        npcs: nextNpcs,
        pets: nextPets,
        nextNpcId,
        nextPetId,
        selectedNpcId: nextSelectedNpcId,
        followTarget: nextFollowTarget,
        todayEconomy: { ...nextToday, visitors: nextNpcs.length, satisfaction: nextSatisfaction },
        economyHistory: nextHistory,
        quests: nextQuests,
        achievements: nextAchievements,
        notifications: extraNotifs,
      });
      if (rolledDay) {
        get().saveGame(AUTO_SAVE_SLOT);
      }
    } else if (fireworksDirty || playerStayRewardDirty) {
      uiTimeCommitAcc = 0;
      set({
        timeOfDay: nextTime,
        fireworksActive: nextFireworksActive,
        fireworksTimer: nextFireworksTimer,
        ...(playerStayRewardDirty ? { npcs: [...nextNpcs] } : {}),
      });
    } else if (uiTimeCommitAcc >= 0.32) {
      uiTimeCommitAcc = 0;
      set({ timeOfDay: nextTime });
    }

    if (autoBackupAcc >= 15) {
      autoBackupAcc = 0;
      get().saveAutoBackup();
    }
  },

  buildSnapshot: (slotName) => {
    const state = get();
    return {
      version: 2,
      savedAt: new Date().toISOString(),
      slotName,
      parkName: state.parkName,
      money: state.money,
      xp: state.xp,
      level: state.level,
      reputation: state.reputation,
      satisfaction: state.satisfaction,
      day: state.day,
      timeOfDay: liveTimeOfDay,
      weather: state.weather,
      autoWeather: state.autoWeather,
      parkTicketPrice: state.parkTicketPrice,
      marketingBudget: state.marketingBudget,
      buildings: state.buildings,
      paths: state.paths,
      staff: state.staff,
      zones: state.zones,
      economyHistory: state.economyHistory,
      quests: state.quests,
      achievements: state.achievements,
      cosmeticPrices: state.cosmeticPrices,
    };
  },

  applySnapshot: (snap, label) => {
    try {
      if (!snap || !Array.isArray(snap.buildings) || !Array.isArray(snap.zones)) return false;
      const utils = computeUtilities(snap.buildings);
      liveTimeOfDay = getRealLocalTimeHours();
      lastRealDateKey = getRealDateKey();
      simAccumulator = 0;
      uiTimeCommitAcc = 0;

      const restoredCount = Math.max(18, Math.min(80, Math.round(snap.reputation * 0.65)));
      const loadedNpcs: NpcVisitor[] = [];
      let nid = 200;
      for (let i = 0; i < restoredCount; i++) {
        loadedNpcs.push(createNpcVisitor(nid++));
      }
      const loadedPets = createInitialPets(loadedNpcs);

      const restoredPaths = snap.paths ?? [];
      soundEngine.playBuild();
      set({
        parkName: snap.parkName,
        money: snap.money,
        xp: snap.xp,
        level: snap.level,
        reputation: snap.reputation,
        satisfaction: snap.satisfaction ?? 78,
        day: snap.day,
        timeOfDay: liveTimeOfDay,
        weather: snap.weather,
        autoWeather: snap.autoWeather,
        parkTicketPrice: snap.parkTicketPrice,
        marketingBudget: snap.marketingBudget,
        buildings: snap.buildings,
        paths: restoredPaths,
        staff: reconcileAttractionTicketSellers(
          snap.buildings,
          (snap.staff ?? []).map((m, idx) => hydrateStaffMember(m, idx)),
        ),
        litterSpots: [],
        pickpockets: [],
        fires: [],
        fireTrucks: [],
        firefighters: [],
        trams: [createStarterTram(snap.buildings, restoredPaths, 0)],
        parade: null,
        fireworksActive: false,
        fireworksTimer: 0,
        zones: snap.zones,
        npcs: loadedNpcs,
        pets: loadedPets,
        nextNpcId: nid,
        nextPetId: 200,
        economyHistory: snap.economyHistory ?? [],
        quests: snap.quests ?? INITIAL_QUESTS.map((q) => ({ ...q })),
        achievements: snap.achievements ?? INITIAL_ACHIEVEMENTS.map((a) => ({ ...a })),
        cosmeticPrices: normalizeCosmeticPrices(snap.cosmeticPrices),
        todayEconomy: createDefaultToday(snap.day),
        selectedBuildingUid: null,
        selectedStaffId: null,
        selectedNpcId: null,
        activePlayerNpcId: null,
        playerHandsFree: true,
        isLiveRoomActive: false,
        virtualGuestQuota: 0,
        followTarget: null,
        toolMode: 'select',
        undoStack: [],
        redoStack: [],
        ...utils,
      });
      get().pushNotification(
        'Đã tải bản lưu',
        `Khôi phục công viên "${label ?? (snap.slotName === AUTO_SAVE_SLOT ? 'Tự động' : snap.slotName)}" thành công.`,
        'success',
      );
      get().saveAutoBackup();
      return true;
    } catch {
      return false;
    }
  },

  saveAutoBackup: () => {
    try {
      if (typeof window === 'undefined') return;
      const snapshot = get().buildSnapshot(AUTO_SAVE_SLOT);
      window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors gracefully
    }
  },

  saveGame: (slotName) => {
    const state = get();
    const snapshot = state.buildSnapshot(slotName);
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      const map: Record<string, ParkSnapshot> = raw ? JSON.parse(raw) : {};
      map[slotName] = snapshot;
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(map));
      localStorage.setItem(AUTO_SAVE_STORAGE_KEY, JSON.stringify(snapshot));
      if (slotName !== AUTO_SAVE_SLOT) {
        soundEngine.playCash();
        state.pushNotification('Đã lưu công viên', `Đã lưu bản ghi "${slotName}" thành công.`, 'success');
      }
    } catch {
      // Ignore storage quota errors gracefully
    }
    cloudSaveHook?.(snapshot);
    return snapshot;
  },

  loadGame: (slotName) => {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return false;
      const map: Record<string, ParkSnapshot> = JSON.parse(raw);
      const snap = map[slotName];
      if (!snap) return false;
      return get().applySnapshot(snap);
    } catch {
      return false;
    }
  },

  listSaves: () => {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return [];
      const map: Record<string, ParkSnapshot> = JSON.parse(raw);
      return Object.values(map).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    } catch {
      return [];
    }
  },

  deleteSave: (slotName) => {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return;
      const map: Record<string, ParkSnapshot> = JSON.parse(raw);
      delete map[slotName];
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
  },

  exportSaveJson: (slotName) => {
    const snap = get().buildSnapshot(slotName || `Backup_Day_${get().day}`);
    return JSON.stringify(snap, null, 2);
  },

  importSaveJson: (raw) => {
    try {
      const parsed = JSON.parse(raw) as ParkSnapshot;
      if (!parsed || typeof parsed.parkName !== 'string' || !Array.isArray(parsed.buildings)) {
        return false;
      }
      const slot = parsed.slotName || `Imported_${Date.now().toString(36)}`;
      const ok = get().applySnapshot({ ...parsed, slotName: slot });
      if (ok) {
        get().saveGame(slot);
      }
      return ok;
    } catch {
      return false;
    }
  },

  resetPark: () => {
    soundEngine.playClick();
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(AUTO_SAVE_STORAGE_KEY);
        const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
        if (raw) {
          const map = JSON.parse(raw) as Record<string, ParkSnapshot>;
          delete map[AUTO_SAVE_SLOT];
          window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(map));
        }
      }
    } catch {
      // ignore
    }
    liveTimeOfDay = getRealLocalTimeHours();
    lastRealDateKey = getRealDateKey();
    simAccumulator = 0;
    uiTimeCommitAcc = 0;
    autoBackupAcc = 0;
    paradeAutoTimer = 5.0;
    lastParadeDayMark = '';
    paradeModeCycle = 0;
    lastFireworkNightDay = -1;
    eventCooldown = 42;
    fireEventCooldown = 260;
    set({ ...buildInitialState(true) });
  },

  setLiveRoomActive: (active) => {
    const state = get();
    if (active) {
      const keptNpcs = state.npcs.filter(
        (n) => n.isLiveViewer || n.id === state.activePlayerNpcId,
      );
      const keptIds = new Set(keptNpcs.map((n) => n.id));
      const keptPets = state.pets.filter((p) => keptIds.has(p.ownerId));
      set({
        isLiveRoomActive: true,
        virtualGuestQuota: 0,
        npcs: keptNpcs,
        pets: keptPets,
        selectedNpcId:
          state.selectedNpcId !== null && keptIds.has(state.selectedNpcId)
            ? state.selectedNpcId
            : null,
      });
      state.pushNotification(
        'Chế độ Live đang bật',
        'Đã ẩn toàn bộ khách tham quan ảo. Chủ phòng có thể bấm "Thêm khách" để gọi thêm khách tham quan ảo khi cần.',
        'info',
      );
    } else {
      set({ isLiveRoomActive: false });
    }
  },

  setVirtualGuestQuota: (quota) => {
    const clean = Math.max(0, Math.min(MAX_NPCS, Math.round(Number(quota) || 0)));
    const state = get();
    if (clean === 0 && state.isLiveRoomActive) {
      const keptNpcs = state.npcs.filter(
        (n) => n.isLiveViewer || n.id === state.activePlayerNpcId,
      );
      const keptIds = new Set(keptNpcs.map((n) => n.id));
      const keptPets = state.pets.filter((p) => keptIds.has(p.ownerId));
      set({ virtualGuestQuota: 0, npcs: keptNpcs, pets: keptPets });
    } else {
      set({ virtualGuestQuota: clean });
    }
  },

  addVirtualGuests: (count) => {
    const addCount = Math.max(1, Math.min(50, Math.round(Number(count) || 1)));
    const state = get();
    let nextNpcId = state.nextNpcId;
    let nextPetId = state.nextPetId;
    const nextNpcs = [...state.npcs];
    const nextPets = [...state.pets];
    let spawned = 0;

    for (let i = 0; i < addCount && nextNpcs.length < MAX_NPCS; i++) {
      const id = nextNpcId++;
      const newcomer = createNpcVisitor(id, {
        x: (Math.random() - 0.5) * 3.8,
        z: 35 + Math.random() * 4.5,
        targetX: (Math.random() - 0.5) * 3.0,
        targetZ: 28,
        state: 'entering',
        stateTimer: 0,
        hasUmbrella: state.weather === 'rain',
      });
      nextNpcs.push(newcomer);
      spawned++;
      if (newcomer.ageGroup === 'adult' && nextPets.length < MAX_PETS && id % 4 === 0) {
        nextPets.push(createPetForOwner(nextPetId++, newcomer));
      }
    }

    const curVirtualCount = nextNpcs.filter(
      (n) => !n.isLiveViewer && n.id !== state.activePlayerNpcId,
    ).length;

    soundEngine.playClick();
    set({
      npcs: nextNpcs,
      pets: nextPets,
      nextNpcId,
      nextPetId,
      virtualGuestQuota: state.isLiveRoomActive
        ? Math.max(state.virtualGuestQuota, curVirtualCount)
        : state.virtualGuestQuota,
    });
    if (spawned > 0) {
      state.pushNotification(
        `Đã thêm +${spawned} khách tham quan`,
        `${spawned} khách tham quan ảo đang tiến vào cổng công viên.`,
        'success',
        0,
        30,
      );
    }
  },

  upsertLiveViewer: (profile) => {
    const state = get();
    const existingIdx = state.npcs.findIndex((n) => n.tiktokUserId === profile.viewerKey);
    const seed = Math.abs(
      profile.viewerKey.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7),
    );
    const presetId = pickCharacterPresetId(profile.gender, profile.ageGroup, seed);

    let nextNpcs = [...state.npcs];
    let nextPets = [...state.pets];
    let nextNpcId = state.nextNpcId;
    let nextPetId = state.nextPetId;
    let viewerNpc: NpcVisitor;

    if (existingIdx !== -1) {
      const prev = nextNpcs[existingIdx];
      viewerNpc = {
        ...prev,
        displayName: profile.displayName,
        gender: profile.gender,
        ageGroup: profile.ageGroup,
        characterVariant: presetId,
        shirtColor: profile.shirtColor,
        pantsColor: profile.pantsColor,
        hairColor: profile.hairColor,
        hasHat: profile.hasHat,
        hatColor: profile.hatColor,
        skinColor: profile.skinColor ?? prev.skinColor,
        bodyBuild: profile.bodyBuild ?? prev.bodyBuild ?? 'normal',
        outfitStyle: profile.outfitStyle ?? prev.outfitStyle ?? 'casual',
        wearableAccessories: profile.wearableAccessories ?? prev.wearableAccessories ?? [],
        ownedOutfits: profile.ownedOutfits ?? prev.ownedOutfits ?? ['casual'],
        ownedAccessories: profile.ownedAccessories ?? prev.ownedAccessories ?? [],
        hasBalloon: profile.ageGroup === 'child',
        petSpecies: profile.petSpecies,
        customAvatarId: profile.customAvatarId ?? null,
        customAvatarUrl: profile.customAvatarUrl ?? null,
        heldItem: profile.heldItem ?? prev.heldItem ?? 'none',
        cash: profile.coins,
        watchSeconds: profile.watchSeconds,
        watchEarnings: profile.watchEarnings,
        giftCoinsReceived: profile.giftCoinsReceived,
        totalGiftsValue: profile.giftsDiamonds,
        state: prev.state === 'leaving' ? 'walking' : prev.state,
      };
      nextNpcs[existingIdx] = viewerNpc;
    } else {
      // Reserve capacity for real TikTok viewers by trimming an anonymous NPC if needed
      if (nextNpcs.length >= 220) {
        const anonIdx = nextNpcs.findIndex((n) => !n.isLiveViewer);
        if (anonIdx !== -1) {
          const rmId = nextNpcs[anonIdx].id;
          nextNpcs.splice(anonIdx, 1);
          nextPets = nextPets.filter((p) => p.ownerId !== rmId);
        }
      }
      const spawnX = (Math.random() - 0.5) * 4.2;
      const spawnZ = 27 + Math.random() * 3.5;
      viewerNpc = createNpcVisitor(nextNpcId++, {
        ageGroup: profile.ageGroup,
        gender: profile.gender,
        displayName: profile.displayName,
        tiktokUserId: profile.viewerKey,
        isLiveViewer: true,
        joinTimestamp: profile.joinedAt || Date.now(),
        watchSeconds: profile.watchSeconds,
        watchEarnings: profile.watchEarnings,
        giftCoinsReceived: profile.giftCoinsReceived,
        totalGiftsValue: profile.giftsDiamonds,
        petSpecies: profile.petSpecies,
        characterVariant: presetId,
        shirtColor: profile.shirtColor,
        pantsColor: profile.pantsColor,
        hairColor: profile.hairColor,
        hasHat: profile.hasHat,
        hatColor: profile.hatColor,
        skinColor: profile.skinColor ?? 0xf1c27d,
        bodyBuild: profile.bodyBuild ?? 'normal',
        outfitStyle: profile.outfitStyle ?? 'casual',
        wearableAccessories: profile.wearableAccessories ?? [],
        ownedOutfits: profile.ownedOutfits ?? ['casual'],
        ownedAccessories: profile.ownedAccessories ?? [],
        customAvatarId: profile.customAvatarId ?? null,
        customAvatarUrl: profile.customAvatarUrl ?? null,
        cash: profile.coins,
        x: spawnX,
        z: spawnZ,
        targetX: (Math.random() - 0.5) * 8,
        targetZ: 14 + Math.random() * 8,
        state: 'walking',
        animAction: 'celebrate',
        animTimer: 1.8,
        hasBalloon: profile.ageGroup === 'child',
      });
      nextNpcs.push(viewerNpc);
    }

    // Sync companion pet according to viewer's chosen PetChoice
    const existingPetIdx = nextPets.findIndex((p) => p.ownerId === viewerNpc.id);
    if (profile.petSpecies === 'none') {
      if (existingPetIdx !== -1) nextPets.splice(existingPetIdx, 1);
    } else {
      const petScale =
        profile.petSpecies === 'corgi' ? 0.92 : profile.petSpecies === 'retriever' ? 1.12 : 0.85;
      const petCoat =
        profile.petSpecies === 'corgi' ? 0xd97706 : profile.petSpecies === 'retriever' ? 0xfbbf24 : 0xf8fafc;
      const petEar =
        profile.petSpecies === 'corgi' ? 0x78350f : profile.petSpecies === 'retriever' ? 0xb45309 : 0xe2e8f0;
      if (existingPetIdx !== -1) {
        nextPets[existingPetIdx] = {
          ...nextPets[existingPetIdx],
          species: profile.petSpecies,
          coatColor: petCoat,
          earColor: petEar,
          scale: petScale,
        };
      } else {
        nextPets.push({
          ...createPetForOwner(nextPetId++, viewerNpc),
          species: profile.petSpecies,
          coatColor: petCoat,
          earColor: petEar,
          scale: petScale,
        });
      }
    }

    set({ npcs: nextNpcs, pets: nextPets, nextNpcId, nextPetId });
    return viewerNpc;
  },

  removeLiveViewer: (viewerKey) => {
    const state = get();
    const target = state.npcs.find((n) => n.tiktokUserId === viewerKey);
    if (!target) return;
    set({
      npcs: state.npcs.filter((n) => n.id !== target.id),
      pets: state.pets.filter((p) => p.ownerId !== target.id),
      selectedNpcId: state.selectedNpcId === target.id ? null : state.selectedNpcId,
      followTarget:
        state.followTarget?.kind === 'npc' && Number(state.followTarget.id) === target.id
          ? null
          : state.followTarget,
    });
  },

  applyLiveViewerMove: (viewerKey, dx, dz, run = false, durationMs = 450) => {
    const npc = get().npcs.find((n) => n.tiktokUserId === viewerKey);
    if (!npc) return;
    npc.manualMoveDir = {
      dx,
      dz,
      run,
      expiresAt: Date.now() + Math.max(180, Math.min(2500, durationMs)),
    };
  },

  syncLiveViewerPositions: (updates) => {
    if (!updates || updates.length === 0) return;
    const byKey = new Map<string, PeerUpdateTuple>();
    for (let i = 0; i < updates.length; i++) {
      byKey.set(updates[i][0], updates[i]);
    }
    const npcs = get().npcs;
    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      if (!npc.tiktokUserId) continue;
      const u = byKey.get(npc.tiktokUserId);
      if (!u) continue;
      const nx = u[1] / 100;
      const nz = u[2] / 100;
      const nyaw = u[3] / 100;
      const act = u[4];
      const movedDist = Math.hypot(nx - npc.x, nz - npc.z);
      npc.x = nx;
      npc.z = nz;
      npc.targetX = nx;
      npc.targetZ = nz;
      npc.heading = nyaw;
      npc.manualMoveDir = null;
      if (movedDist > 0.02) {
        npc.walkPhase = (npc.walkPhase + movedDist * 2.8) % (Math.PI * 2);
      }
      npc.animAction = act;
      if (act === 'sit' || act === 'lie' || act === 'sleep') {
        npc.animTimer = Math.max(npc.animTimer ?? 0, 2.5);
      } else if (act === 'walk' || act === 'run' || act === 'idle') {
        npc.animTimer = 0;
      } else {
        npc.animTimer = Math.max(npc.animTimer ?? 0, 1.2);
      }
    }
  },

  applyLiveViewerCommand: (viewerKey, command) => {
    const state = get();
    const idx = state.npcs.findIndex((n) => n.tiktokUserId === viewerKey);
    if (idx === -1) return;
    const npc = { ...state.npcs[idx] };
    let moneyDelta = 0;
    let repDelta = 0;
    let shouldTriggerFireworks = false;

    if (command.kind === 'chat' && command.text) {
      npc.lastChatText = command.text.slice(0, 80);
      npc.lastChatExpiresAt = Date.now() + 6500;
      npc.animAction = 'talk';
      npc.animTimer = 2.0;
    } else if (command.kind === 'emote') {
      const emote = command.emote || 'celebrate';
      if (
        emote === 'sit' ||
        emote === 'lie' ||
        emote === 'sleep' ||
        emote === 'run' ||
        emote === 'jump' ||
        emote === 'hold_item' ||
        emote === 'pickup'
      ) {
        const res = executeVisitorActionOnNpc(npc, state.litterSpots, emote, command.heldItem);
        const nextNpcs = [...state.npcs];
        nextNpcs[idx] = npc;
        set({
          npcs: nextNpcs,
          litterSpots: res.nextLitterSpots,
          money: state.money + res.parkCashDelta,
        });
        return;
      }
      const emoteMap: Record<string, CharacterAnimAction> = {
        laugh: 'laugh',
        celebrate: 'celebrate',
        take_photo: 'take_photo',
        talk: 'talk',
      };
      npc.animAction = emoteMap[emote] ?? 'celebrate';
      npc.animTimer = 2.6;
      npc.satisfaction = Math.min(100, npc.satisfaction + 4);
    } else if (command.kind === 'ride' && command.buildingUid) {
      const targetB = state.buildings.find((b) => b.uid === command.buildingUid);
      if (targetB) {
        const ep = getBuildingEntrancePos(targetB);
        const activeCordonUids = new Set<string>(state.fires.map((fi) => fi.buildingUid));
        const cordonSig = activeCordonUids.size > 0 ? Array.from(activeCordonUids).sort().join('|') : '';
        const wps = computePedestrianWaypoints(
          npc.x,
          npc.z,
          ep.x,
          ep.z,
          state.buildings,
          state.paths,
          activeCordonUids,
          cordonSig,
          undefined,
          targetB.uid,
        );
        npc.manualMoveDir = null;
        npc.state = 'walking';
        npc.targetBuildingUid = targetB.uid;
        if (wps.length > 0) {
          wps.push([ep.x, ep.z]);
          npc.waypoints = wps;
          const first = wps.shift()!;
          npc.targetX = first[0];
          npc.targetZ = first[1];
        } else {
          npc.waypoints = undefined;
          npc.targetX = ep.x;
          npc.targetZ = ep.z;
        }
        // Ticket money already settled on server; top up locally so entrance check succeeds
        const paid = Math.max(0, Number(command.paidAmount) || 0);
        if (paid > 0) {
          moneyDelta += paid;
          npc.cash = Math.max(paid, npc.cash);
        }
        npc.animAction = 'run';
        npc.animTimer = 1.4;
      }
    } else if (command.kind === 'gift') {
      const coinsEarned = Math.max(0, Number(command.gameCoinsEarned) || 0);
      const parkEarned = Math.max(0, Number(command.parkCashEarned) || 0);
      const diamonds = Math.max(1, Number(command.diamonds) || 1);
      npc.cash += coinsEarned;
      npc.giftCoinsReceived = (npc.giftCoinsReceived ?? 0) + coinsEarned;
      npc.totalGiftsValue = (npc.totalGiftsValue ?? 0) + diamonds;
      npc.satisfaction = 100;
      npc.animAction = 'celebrate';
      npc.animTimer = 3.2;
      npc.lastChatText = `Tặng ${command.giftName || 'Quà'} (${diamonds}💎)!`;
      npc.lastChatExpiresAt = Date.now() + 7000;
      moneyDelta += parkEarned;
      repDelta = Math.min(5, Math.ceil(diamonds / 25));
      if (diamonds >= 50) shouldTriggerFireworks = true;
      soundEngine.playCash();
    }

    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = npc;
    set({
      npcs: nextNpcs,
      money: state.money + moneyDelta,
      reputation: Math.min(100, state.reputation + repDelta),
      todayEconomy:
        moneyDelta > 0
          ? { ...state.todayEconomy, ticketRevenue: state.todayEconomy.ticketRevenue + moneyDelta }
          : state.todayEconomy,
    });
    if (shouldTriggerFireworks) {
      get().toggleFireworks(true);
    }
    if (command.kind === 'gift') {
      get().pushNotification(
        `${npc.displayName || 'Khán giả'} tặng quà!`,
        `${command.giftName || 'Quà TikTok'} (${command.diamonds || 1}💎) → +$${(command.gameCoinsEarned || 0).toLocaleString()} tiền game & +$${(command.parkCashEarned || 0).toLocaleString()} quỹ công viên!`,
        'success',
        npc.x,
        npc.z,
      );
    }
  },

  syncLiveViewerBalances: (updates) => {
    if (updates.length === 0) return;
    const map = new Map(updates.map((u) => [u.viewerKey, u]));
    const state = get();
    let changed = false;
    const nextNpcs = state.npcs.map((n) => {
      if (!n.tiktokUserId) return n;
      const u = map.get(n.tiktokUserId);
      if (!u) return n;
      changed = true;
      return {
        ...n,
        cash: u.coins,
        watchEarnings: u.watchEarnings,
        watchSeconds: u.watchSeconds ?? n.watchSeconds,
      };
    });
    if (changed) {
      set({ npcs: nextNpcs });
    }
  },

  triggerNpcAction: (npcId, action, options) => {
    const state = get();
    const idx = state.npcs.findIndex((n) => n.id === npcId);
    if (idx === -1) return;
    const npc = { ...state.npcs[idx] };
    const res = executeVisitorActionOnNpc(npc, state.litterSpots, action, options?.heldItem);
    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = npc;
    set({
      npcs: nextNpcs,
      selectedNpcId: npc.id,
      selectedBuildingUid: null,
      selectedStaffId: null,
      litterSpots: res.nextLitterSpots,
      money: state.money + res.parkCashDelta,
    });
  },

  enterPlayerMode: (profile) => {
    const state = get();
    soundEngine.playClick();
    let nextNpcs = [...state.npcs];
    let nextPets = [...state.pets];
    let nextNpcId = state.nextNpcId;
    let nextPetId = state.nextPetId;

    const existing =
      state.activePlayerNpcId !== null
        ? nextNpcs.find((n) => n.id === state.activePlayerNpcId)
        : undefined;

    let playerNpc: NpcVisitor;
    if (existing) {
      playerNpc = {
        ...existing,
        state: existing.state === 'leaving' ? 'walking' : existing.state,
        cash: Math.max(existing.cash, 1500),
      };
      nextNpcs = nextNpcs.map((n) => (n.id === playerNpc.id ? playerNpc : n));
    } else {
      const gender = profile?.gender ?? 'female';
      const ageGroup = profile?.ageGroup ?? 'adult';
      const presetId = pickCharacterPresetId(gender, ageGroup, nextNpcId);
      playerNpc = createNpcVisitor(nextNpcId++, {
        displayName: profile?.displayName?.trim() || 'Người chơi',
        isLiveViewer: true,
        tiktokUserId: profile?.viewerKey || `local_player_${Date.now().toString(36)}`,
        gender,
        ageGroup,
        characterVariant: presetId,
        shirtColor: profile?.shirtColor ?? 0x06b6d4,
        pantsColor: profile?.pantsColor ?? 0x1e293b,
        hairColor: profile?.hairColor ?? 0x1f2937,
        skinColor: profile?.skinColor ?? 0xf1c27d,
        hasHat: profile?.hasHat ?? false,
        hatColor: profile?.hatColor ?? 0xf43f5e,
        bodyBuild: profile?.bodyBuild ?? 'normal',
        outfitStyle: profile?.outfitStyle ?? 'casual',
        wearableAccessories: profile?.wearableAccessories ?? [],
        ownedOutfits: profile?.ownedOutfits ?? ['casual'],
        ownedAccessories: profile?.ownedAccessories ?? [],
        hasBalloon: ageGroup === 'child',
        petSpecies: profile?.petSpecies ?? 'corgi',
        customAvatarId: profile?.customAvatarId ?? null,
        customAvatarUrl: profile?.customAvatarUrl ?? null,
        cash: profile?.coins ?? 1500,
        x: 0,
        z: 26,
        targetX: 0,
        targetZ: 26,
        heading: Math.PI,
        state: 'walking',
        animAction: 'celebrate',
        animTimer: 1.8,
        lastChatText: 'Xin chào công viên!',
        lastChatExpiresAt: Date.now() + 5000,
      });
      nextNpcs.push(playerNpc);

      const petSpecies = playerNpc.petSpecies ?? 'none';
      if (petSpecies !== 'none') {
        const petScale = petSpecies === 'corgi' ? 0.92 : petSpecies === 'retriever' ? 1.12 : 0.85;
        const petCoat = petSpecies === 'corgi' ? 0xd97706 : petSpecies === 'retriever' ? 0xfbbf24 : 0xf8fafc;
        const petEar = petSpecies === 'corgi' ? 0x78350f : petSpecies === 'retriever' ? 0xb45309 : 0xe2e8f0;
        nextPets.push({
          ...createPetForOwner(nextPetId++, playerNpc),
          species: petSpecies,
          coatColor: petCoat,
          earColor: petEar,
          scale: petScale,
        });
      }
    }

    set({
      npcs: nextNpcs,
      pets: nextPets,
      nextNpcId,
      nextPetId,
      activePlayerNpcId: playerNpc.id,
      selectedNpcId: playerNpc.id,
      selectedBuildingUid: null,
      selectedStaffId: null,
      selectedCatalogId: null,
      toolMode: 'select',
      cameraMode: 'orbit',
      rideCameraUid: null,
      gameSpeed: state.gameSpeed === 0 ? 1 : state.gameSpeed,
      followTarget: { kind: 'npc', id: playerNpc.id, mode: 'follow' },
    });
    get().pushNotification(
      'Chế độ Người chơi 3D',
      'Dùng WASD / Cần điều khiển để đi dạo, Space để nhảy, nút góc phải để tạo dáng & tương tác trò chơi!',
      'info',
    );
    return playerNpc.id;
  },

  exitPlayerMode: () => {
    soundEngine.playClick();
    set({
      activePlayerNpcId: null,
      followTarget: null,
      cameraMode: 'orbit',
    });
  },

  updatePlayerAppearance: (patch) => {
    const state = get();
    if (state.activePlayerNpcId === null) return;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return;
    const prev = state.npcs[idx];
    const nextGender: GenderType = patch.gender ?? prev.gender ?? 'female';
    const nextAge = patch.ageGroup ?? prev.ageGroup;
    const presetId = pickCharacterPresetId(nextGender, nextAge, prev.id + (nextGender === 'female' ? 1 : 0));
    const nextPetSpecies = patch.petSpecies ?? prev.petSpecies ?? 'none';

    const updated: NpcVisitor = {
      ...prev,
      displayName: patch.displayName !== undefined ? patch.displayName : prev.displayName,
      gender: nextGender,
      ageGroup: nextAge,
      characterVariant: presetId,
      shirtColor: patch.shirtColor ?? prev.shirtColor,
      pantsColor: patch.pantsColor ?? prev.pantsColor,
      hairColor: patch.hairColor ?? prev.hairColor,
      skinColor: patch.skinColor ?? prev.skinColor,
      bodyBuild: patch.bodyBuild ?? prev.bodyBuild ?? 'normal',
      outfitStyle: patch.outfitStyle ?? prev.outfitStyle ?? 'casual',
      wearableAccessories: patch.wearableAccessories ?? prev.wearableAccessories ?? [],
      hasHat: patch.hasHat ?? prev.hasHat,
      hatColor: patch.hatColor ?? prev.hatColor,
      hasBalloon: nextAge === 'child',
      petSpecies: nextPetSpecies,
      customAvatarId: patch.customAvatarId !== undefined ? patch.customAvatarId : prev.customAvatarId,
      customAvatarUrl: patch.customAvatarUrl !== undefined ? patch.customAvatarUrl : prev.customAvatarUrl,
      animAction: 'celebrate',
      animTimer: 1.1,
    };

    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = updated;
    const nextPets = [...state.pets];
    let nextPetId = state.nextPetId;
    const petIdx = nextPets.findIndex((p) => p.ownerId === updated.id);
    if (nextPetSpecies === 'none') {
      if (petIdx !== -1) nextPets.splice(petIdx, 1);
    } else {
      const petScale = nextPetSpecies === 'corgi' ? 0.92 : nextPetSpecies === 'retriever' ? 1.12 : 0.85;
      const petCoat = nextPetSpecies === 'corgi' ? 0xd97706 : nextPetSpecies === 'retriever' ? 0xfbbf24 : 0xf8fafc;
      const petEar = nextPetSpecies === 'corgi' ? 0x78350f : nextPetSpecies === 'retriever' ? 0xb45309 : 0xe2e8f0;
      if (petIdx !== -1) {
        nextPets[petIdx] = {
          ...nextPets[petIdx],
          species: nextPetSpecies,
          coatColor: petCoat,
          earColor: petEar,
          scale: petScale,
        };
      } else {
        nextPets.push({
          ...createPetForOwner(nextPetId++, updated),
          species: nextPetSpecies,
          coatColor: petCoat,
          earColor: petEar,
          scale: petScale,
        });
      }
    }

    soundEngine.playClick();
    set({ npcs: nextNpcs, pets: nextPets, nextPetId });
  },

  setCosmeticPrice: (itemId, price) => {
    const clean = Math.max(0, Math.min(100000, Math.round(Number(price) || 0)));
    set((s) => ({
      cosmeticPrices: { ...s.cosmeticPrices, [itemId]: clean },
    }));
  },

  setAllCosmeticPrices: (prices) => {
    set({ cosmeticPrices: normalizeCosmeticPrices(prices) });
  },

  selectOrBuyPlayerCosmetic: (kind, itemId) => {
    const state = get();
    if (state.activePlayerNpcId === null) return false;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return false;
    const prev = state.npcs[idx];
    const price = Math.max(0, Math.round(state.cosmeticPrices[itemId] ?? DEFAULT_COSMETIC_PRICES[itemId] ?? 0));

    if (kind === 'outfit') {
      const outfitId = itemId as OutfitStyle;
      const owned = prev.ownedOutfits ?? ['casual'];
      const alreadyOwned = outfitId === 'casual' || price === 0 || owned.includes(outfitId);
      const catalogInfo = OUTFIT_CATALOG.find((c) => c.id === outfitId);
      if (!alreadyOwned) {
        if (prev.cash < price) {
          soundEngine.playClick();
          get().pushNotification(
            'Chưa đủ xu',
            `Trang phục "${catalogInfo?.label ?? outfitId}" giá $${price.toLocaleString()} (bạn có $${prev.cash.toLocaleString()}).`,
            'warning',
          );
          return false;
        }
        const nextNpcs = [...state.npcs];
        nextNpcs[idx] = {
          ...prev,
          cash: prev.cash - price,
          ownedOutfits: [...owned, outfitId],
          outfitStyle: outfitId,
          customAvatarId: null,
          customAvatarUrl: null,
          animAction: 'celebrate',
          animTimer: 1.4,
          lastChatText: `Mặc ${catalogInfo?.label ?? outfitId}!`,
          lastChatExpiresAt: Date.now() + 4000,
        };
        soundEngine.playCash();
        set({
          npcs: nextNpcs,
          money: state.money + price,
          todayEconomy: { ...state.todayEconomy, serviceRevenue: state.todayEconomy.serviceRevenue + price },
        });
        return true;
      }
      const nextNpcs = [...state.npcs];
      nextNpcs[idx] = {
        ...prev,
        outfitStyle: outfitId,
        customAvatarId: null,
        customAvatarUrl: null,
        animAction: 'celebrate',
        animTimer: 1.0,
      };
      soundEngine.playClick();
      set({ npcs: nextNpcs });
      return true;
    }

    const accId = itemId as WearableAccessoryId;
    const ownedAcc = prev.ownedAccessories ?? [];
    const curEquipped = prev.wearableAccessories ?? [];
    const isEquipped = curEquipped.includes(accId);
    const catalogInfo = ACCESSORY_CATALOG.find((c) => c.id === accId);

    if (isEquipped) {
      const nextNpcs = [...state.npcs];
      nextNpcs[idx] = {
        ...prev,
        wearableAccessories: curEquipped.filter((id) => id !== accId),
      };
      soundEngine.playClick();
      set({ npcs: nextNpcs });
      return true;
    }

    const alreadyOwned = price === 0 || ownedAcc.includes(accId);
    if (!alreadyOwned) {
      if (prev.cash < price) {
        soundEngine.playClick();
        get().pushNotification(
          'Chưa đủ xu',
          `Phụ kiện "${catalogInfo?.label ?? accId}" giá $${price.toLocaleString()} (bạn có $${prev.cash.toLocaleString()}).`,
          'warning',
        );
        return false;
      }
      const nextNpcs = [...state.npcs];
      nextNpcs[idx] = {
        ...prev,
        cash: prev.cash - price,
        ownedAccessories: [...ownedAcc, accId],
        wearableAccessories: [...curEquipped, accId],
        animAction: 'celebrate',
        animTimer: 1.2,
      };
      soundEngine.playCash();
      set({
        npcs: nextNpcs,
        money: state.money + price,
        todayEconomy: { ...state.todayEconomy, serviceRevenue: state.todayEconomy.serviceRevenue + price },
      });
      return true;
    }

    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = {
      ...prev,
      wearableAccessories: [...curEquipped, accId],
    };
    soundEngine.playClick();
    set({ npcs: nextNpcs });
    return true;
  },

  selectPlayerCustomAvatar: (avatar) => {
    const state = get();
    if (state.activePlayerNpcId === null) return false;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return false;
    const prev = state.npcs[idx];

    if (!avatar) {
      const nextNpcs = [...state.npcs];
      nextNpcs[idx] = {
        ...prev,
        customAvatarId: null,
        customAvatarUrl: null,
        animAction: 'celebrate',
        animTimer: 1.0,
      };
      soundEngine.playClick();
      set({ npcs: nextNpcs });
      return true;
    }

    const ownedIds = prev.ownedCustomAvatarIds ?? [];
    const price = Math.max(0, Math.round(avatar.price ?? 0));
    const alreadyOwned = ownedIds.includes(avatar.id);

    if (price > 0 && !alreadyOwned) {
      if (prev.cash < price) {
        soundEngine.playClick();
        get().pushNotification(
          'Chưa đủ xu mở khóa',
          `Nhân vật "${avatar.name}" giá $${price.toLocaleString()} (bạn có $${prev.cash.toLocaleString()}). Ở trong công viên thêm hoặc tặng quà để nhận xu!`,
          'warning',
        );
        return false;
      }

      const nextNpcs = [...state.npcs];
      nextNpcs[idx] = {
        ...prev,
        cash: prev.cash - price,
        ownedCustomAvatarIds: [...ownedIds, avatar.id],
        customAvatarId: avatar.id,
        customAvatarUrl: avatar.url,
        gender: avatar.gender,
        animAction: 'celebrate',
        animTimer: 1.6,
        lastChatText: `Mở khóa ${avatar.name}!`,
        lastChatExpiresAt: Date.now() + 4500,
      };
      soundEngine.playCash();
      set({
        npcs: nextNpcs,
        money: state.money + price,
        todayEconomy: {
          ...state.todayEconomy,
          ticketRevenue: state.todayEconomy.ticketRevenue + price,
        },
      });
      get().pushNotification(
        'Mở khóa nhân vật 3D!',
        `Đã mua & hóa thân thành "${avatar.name}" với giá $${price.toLocaleString()}.`,
        'success',
      );
      return true;
    }

    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = {
      ...prev,
      customAvatarId: avatar.id,
      customAvatarUrl: avatar.url,
      gender: avatar.gender,
      animAction: 'celebrate',
      animTimer: 1.2,
    };
    soundEngine.playClick();
    set({ npcs: nextNpcs });
    return true;
  },

  applyPlayerMove: (dx, dz, run = false) => {
    const state = get();
    if (state.activePlayerNpcId === null) return;
    const npc = state.npcs.find((n) => n.id === state.activePlayerNpcId);
    if (!npc || npc.isFainted) return;
    if (Math.hypot(dx, dz) <= 0.04) {
      if (npc.manualMoveDir) {
        npc.manualMoveDir = null;
        npc.targetX = npc.x;
        npc.targetZ = npc.z;
      }
      return;
    }
    npc.manualMoveDir = {
      dx,
      dz,
      run,
      expiresAt: Date.now() + 260,
    };
  },

  togglePlayerHandsFree: (force) => {
    const cur = get().playerHandsFree;
    const next = force !== undefined ? force : !cur;
    soundEngine.playClick();
    set({ playerHandsFree: next });
    get().pushNotification(
      next ? 'Bật chế độ Rảnh tay' : 'Tắt chế độ Rảnh tay',
      next
        ? 'Nhân vật của bạn sẽ tự động né nhường đường cho xe cộ & đoàn diễu binh.'
        : 'Bạn đang điều khiển thủ công hoàn toàn.',
      'info',
    );
  },

  consumePlayerHeldItem: () => {
    const state = get();
    if (state.activePlayerNpcId === null) return false;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return false;
    const prev = state.npcs[idx];
    const consumable = prev.heldItem;
    if (
      !consumable ||
      (consumable !== 'ice_cream' &&
        consumable !== 'drink' &&
        consumable !== 'coffee' &&
        consumable !== 'popcorn' &&
        consumable !== 'food_tray')
    ) {
      return false;
    }
    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = {
      ...prev,
      hunger: Math.max(0, prev.hunger - (consumable === 'food_tray' ? 45 : consumable === 'popcorn' || consumable === 'ice_cream' ? 28 : 10)),
      thirst: Math.max(0, prev.thirst - (consumable === 'drink' || consumable === 'coffee' ? 48 : consumable === 'ice_cream' ? 22 : 6)),
      energy: Math.min(100, prev.energy + (consumable === 'coffee' ? 22 : 12)),
      heldItem: 'none',
      animAction: 'eat',
      animTimer: 1.8,
      isFainted: false,
      faintedReason: null,
      lastChatText: 'Ngon quá! Đã tiếp thêm năng lượng!',
      lastChatExpiresAt: Date.now() + 3800,
    };
    soundEngine.playClick();
    set({ npcs: nextNpcs });
    return true;
  },

  goToNearestNeedVenue: (kind) => {
    const state = get();
    if (state.activePlayerNpcId === null) return false;
    const player = state.npcs.find((n) => n.id === state.activePlayerNpcId);
    if (!player || player.isFainted) return false;
    const matchDefIds =
      kind === 'food'
        ? new Set(['restaurant', 'cafe', 'ice_cream_stand', 'bakery_shop', 'juice_bar'])
        : kind === 'restroom'
          ? new Set(['restroom'])
          : new Set(['park_bench', 'gazebo_pavilion', 'park_hotel', 'park_motel']);

    const candidates = state.buildings
      .filter((b) => b.isOpen && b.condition > 15 && matchDefIds.has(b.defId))
      .sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z));

    if (candidates.length === 0) {
      get().pushNotification(
        'Chưa có công trình phù hợp',
        kind === 'food'
          ? 'Công viên chưa có quầy ăn uống. Hãy xây thêm Nhà hàng, Quán cà phê hoặc Xe kem!'
          : kind === 'restroom'
            ? 'Công viên chưa có Nhà vệ sinh. Hãy xây thêm trong mục Dịch vụ!'
            : 'Bạn có thể nhấn Ngồi, Nằm hoặc Ngủ ở bảng hành động góc phải để nghỉ ngơi ngay!',
        'warning',
      );
      return false;
    }
    return get().interactPlayerWithBuilding(candidates[0].uid);
  },

  reviveFaintedPlayer: () => {
    const state = get();
    if (state.activePlayerNpcId === null) return;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return;
    const prev = state.npcs[idx];
    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = {
      ...prev,
      isFainted: false,
      faintedReason: null,
      energy: Math.max(55, prev.energy),
      hunger: Math.min(35, prev.hunger),
      thirst: Math.min(35, prev.thirst),
      bladder: Math.min(30, prev.bladder),
      hygiene: Math.min(30, prev.hygiene ?? 20),
      state: 'walking',
      animAction: 'celebrate',
      animTimer: 1.4,
      lastChatText: 'Đã hồi sức khỏe lại rồi!',
      lastChatExpiresAt: Date.now() + 4000,
    };
    soundEngine.playCash();
    set({ npcs: nextNpcs });
  },

  interactPlayerWithBuilding: (buildingUid) => {
    const state = get();
    if (state.activePlayerNpcId === null) return false;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return false;
    const targetB = state.buildings.find((b) => b.uid === buildingUid);
    const targetDef = targetB ? BUILDING_MAP.get(targetB.defId) : null;
    if (!targetB || !targetDef) return false;
    if (!targetB.isOpen || targetB.condition <= 15) {
      get().pushNotification(
        'Công trình đang đóng',
        `${targetDef.name} hiện đang bảo trì hoặc tạm đóng.`,
        'warning',
      );
      return false;
    }

    const npc = { ...state.npcs[idx] };
    if (npc.isFainted) {
      get().pushNotification('Bạn đang bị xỉu', 'Hãy bấm "Hồi sức ngay" trước khi tiếp tục tham quan!', 'warning');
      return false;
    }
    const price = targetDef.id === 'atm_kiosk' ? 0 : targetB.ticketPrice;
    if (price > 0 && npc.cash < price) {
      soundEngine.playClick();
      get().pushNotification(
        'Không đủ tiền game',
        `Vé ${targetDef.name} giá $${price}, bạn đang có $${npc.cash}. Hãy tặng quà hoặc nhặt đồ để thêm xu!`,
        'warning',
      );
      return false;
    }

    const ep = getBuildingEntrancePos(targetB);
    const distToBuilding = Math.hypot(npc.x - targetB.x, npc.z - targetB.z);
    const immediateRadius = Math.max(targetDef.size[0], targetDef.size[1]) * targetB.scale * 0.5 + 6.5;

    if (distToBuilding <= immediateRadius) {
      let rideRevDelta = 0;
      let serviceRevDelta = 0;
      if (price > 0) {
        npc.cash -= price;
        if (targetDef.category === 'services' && targetDef.id !== 'photo_studio') serviceRevDelta += price;
        else rideRevDelta += price;
      }

      npc.manualMoveDir = null;
      npc.waypoints = undefined;
      npc.targetBuildingUid = targetB.uid;

      const seatTotal = RIDE_SEAT_COUNT_BY_DEF[targetDef.id] ?? 12;
      const usedSeats = new Set(
        state.npcs
          .filter(
            (n) =>
              n.id !== npc.id &&
              n.targetBuildingUid === targetB.uid &&
              n.seatIndex !== undefined,
          )
          .map((n) => n.seatIndex!),
      );
      let freeSeat = npc.id % seatTotal;
      for (let sIdx = 0; sIdx < seatTotal; sIdx++) {
        if (!usedSeats.has(sIdx)) {
          freeSeat = sIdx;
          break;
        }
      }

      const venueProp = getVenueHeldItem(targetDef.id);
      if (targetDef.id === 'park_bench' || targetDef.id === 'gazebo_pavilion') {
        npc.state = 'resting';
        npc.seatIndex = RIDE_SEAT_COUNT_BY_DEF[targetDef.id] ? freeSeat : undefined;
        npc.stateTimer = 6.0;
        npc.heading = targetB.rotation;
        npc.energy = 100;
        npc.animAction = 'sit';
        npc.animTimer = 6.0;
      } else if (
        targetDef.id === 'fountain' ||
        targetDef.id === 'park_statue' ||
        SCENIC_GARDEN_IDS.has(targetDef.id) ||
        targetDef.id === 'lake_pond' ||
        targetDef.id === 'flower_arch' ||
        targetDef.id === 'firework_plaza' ||
        targetDef.id === 'clock_tower' ||
        targetDef.id === 'bamboo_grove' ||
        targetDef.id === 'neon_heart_arch' ||
        targetDef.id === 'flower_carousel_bed'
      ) {
        npc.state = 'photo';
        npc.stateTimer = 3.2;
        npc.heading = Math.atan2(targetB.x - npc.x, targetB.z - npc.z);
        npc.animAction = 'take_photo';
        npc.animTimer = 3.2;
      } else if (targetDef.category === 'services' && targetDef.id !== 'photo_studio') {
        if (targetDef.id === 'atm_kiosk') {
          npc.state = 'shopping';
          npc.seatIndex = undefined;
          npc.stateTimer = 3.6;
          npc.animAction = 'talk';
          npc.animTimer = 3.6;
          npc.cash = Math.min(2500, npc.cash + 150);
          npc.lastChatText = 'Rút +$150 đi chơi tiếp!';
          npc.lastChatExpiresAt = Date.now() + 4500;
        } else if (targetDef.id === 'restroom') {
          npc.state = 'shopping';
          npc.seatIndex = undefined;
          npc.stateTimer = 3.0;
          npc.bladder = 0;
          npc.hygiene = 0;
          npc.animAction = 'idle';
          npc.animTimer = 3.0;
          npc.lastChatText = 'Thoải mái sạch sẽ rồi!';
          npc.lastChatExpiresAt = Date.now() + 4000;
        } else if (isLodgingBuilding(targetDef.id)) {
          npc.state = 'resting';
          npc.seatIndex = undefined;
          npc.stateTimer = 8.0;
          npc.energy = 100;
          npc.hunger = Math.max(0, npc.hunger - 25);
          npc.thirst = Math.max(0, npc.thirst - 25);
          npc.bladder = 0;
          npc.hygiene = 0;
          npc.animAction = 'sleep';
          npc.animTimer = 8.0;
          npc.lastChatText = `Nghỉ ngơi tại ${targetDef.name}!`;
          npc.lastChatExpiresAt = Date.now() + 4500;
        } else if (
          targetDef.id === 'restaurant' ||
          targetDef.id === 'cafe' ||
          targetDef.id === 'ice_cream_stand' ||
          targetDef.id === 'bakery_shop' ||
          targetDef.id === 'juice_bar'
        ) {
          npc.state = 'eating';
          npc.seatIndex = RIDE_SEAT_COUNT_BY_DEF[targetDef.id] ? freeSeat : undefined;
          npc.heldItem = venueProp ?? 'drink';
          npc.hunger = Math.max(0, npc.hunger - 60);
          npc.thirst = Math.max(0, npc.thirst - 62);
          npc.energy = Math.min(100, npc.energy + 18);
          npc.stateTimer = 6.5;
          npc.animAction = npc.seatIndex !== undefined ? 'sit' : 'eat';
          npc.animTimer = 6.5;
          npc.lastChatText = `Thưởng thức ${targetDef.name}!`;
          npc.lastChatExpiresAt = Date.now() + 4500;
        } else {
          npc.state = 'shopping';
          npc.seatIndex = RIDE_SEAT_COUNT_BY_DEF[targetDef.id] ? freeSeat : undefined;
          if (venueProp) npc.heldItem = venueProp;
          npc.stateTimer = 5.0;
          npc.animAction = npc.seatIndex !== undefined ? 'sit' : 'talk';
          npc.animTimer = 5.0;
          npc.lastChatText = `Mua sắm tại ${targetDef.name}!`;
          npc.lastChatExpiresAt = Date.now() + 4500;
        }
      } else {
        npc.state = 'riding';
        npc.seatIndex = freeSeat;
        if (venueProp) npc.heldItem = venueProp;
        npc.stateTimer = getRideDuration(targetDef.id);
        npc.animAction = 'ride';
        npc.animTimer = npc.stateTimer;
        npc.energy = Math.max(0, npc.energy - 8);
        npc.lastChatText = `Đang chơi ${targetDef.name}!`;
        npc.lastChatExpiresAt = Date.now() + 5000;
      }

      npc.satisfaction = Math.min(100, npc.satisfaction + 10);
      const nextNpcs = [...state.npcs];
      nextNpcs[idx] = npc;
      const nextBuildings = state.buildings.map((b) =>
        b.uid === targetB.uid
          ? { ...b, totalRevenue: b.totalRevenue + price, visitorsServed: b.visitorsServed + 1 }
          : b,
      );
      const nextStaff = state.staff.map((m) => ({ ...m }));
      const hostStaff =
        nextStaff.find((m) => m.assignedBuildingUid === targetB.uid) ??
        nextStaff.find(
          (m) =>
            (m.role === 'ticket_seller' || m.role === 'restaurant_staff' || m.role === 'promoter') &&
            Math.hypot((m.x ?? targetB.x) - targetB.x, (m.z ?? targetB.z) - targetB.z) <= 12,
        );
      if (hostStaff) {
        const guestName = npc.displayName?.trim() || `Khách #${npc.id}`;
        hostStaff.heading = Math.atan2(npc.x - (hostStaff.x ?? npc.x), npc.z - (hostStaff.z ?? npc.z));
        hostStaff.animAction = 'bow';
        hostStaff.animTimer = 2.1;
        hostStaff.lastSpeechAt = Date.now();
        hostStaff.speechExpiresAt = Date.now() + 4500;
        hostStaff.speechText = `Chào mừng, ${guestName}!`;
      }
      soundEngine.playCash();
      set({
        npcs: nextNpcs,
        staff: nextStaff,
        buildings: nextBuildings,
        money: state.money + price,
        todayEconomy: {
          ...state.todayEconomy,
          rideRevenue: state.todayEconomy.rideRevenue + rideRevDelta,
          serviceRevenue: state.todayEconomy.serviceRevenue + serviceRevDelta,
        },
      });
      return true;
    }

    // Far away -> pathfind smoothly to entrance and auto-board on arrival
    const activeCordonUids = new Set<string>(state.fires.map((fi) => fi.buildingUid));
    const cordonSig = activeCordonUids.size > 0 ? Array.from(activeCordonUids).sort().join('|') : '';
    const wps = computePedestrianWaypoints(
      npc.x,
      npc.z,
      ep.x,
      ep.z,
      state.buildings,
      state.paths,
      activeCordonUids,
      cordonSig,
      undefined,
      targetB.uid,
    );
    npc.manualMoveDir = null;
    npc.state = 'walking';
    npc.targetBuildingUid = targetB.uid;
    npc.animAction = 'run';
    npc.animTimer = 1.6;
    npc.lastChatText = `Đi tới ${targetDef.name}!`;
    npc.lastChatExpiresAt = Date.now() + 4000;
    if (wps.length > 0) {
      wps.push([ep.x, ep.z]);
      npc.waypoints = wps;
      const first = wps.shift()!;
      npc.targetX = first[0];
      npc.targetZ = first[1];
    } else {
      npc.waypoints = undefined;
      npc.targetX = ep.x;
      npc.targetZ = ep.z;
    }
    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = npc;
    soundEngine.playClick();
    set({ npcs: nextNpcs });
    return true;
  },

  exitPlayerActivity: () => {
    const state = get();
    if (state.activePlayerNpcId === null) return;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return;
    const prev = state.npcs[idx];
    const targetB = prev.targetBuildingUid
      ? state.buildings.find((b) => b.uid === prev.targetBuildingUid)
      : undefined;
    const exitPos = targetB ? getBuildingEntrancePos(targetB) : { x: prev.x, z: prev.z };
    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = {
      ...prev,
      x: exitPos.x,
      z: exitPos.z,
      targetX: exitPos.x,
      targetZ: exitPos.z,
      state: 'walking',
      targetBuildingUid: null,
      seatIndex: undefined,
      waypoints: undefined,
      stateTimer: 0,
      animAction: 'idle',
      animTimer: 0,
      heldItem:
        prev.heldItem === 'laser_gun' || prev.heldItem === 'food_tray' ? 'none' : prev.heldItem,
    };

    let nextStaff = state.staff;
    if (targetB) {
      nextStaff = state.staff.map((m) => ({ ...m }));
      const hostStaff =
        nextStaff.find((m) => m.assignedBuildingUid === targetB.uid) ??
        nextStaff.find(
          (m) =>
            (m.role === 'ticket_seller' || m.role === 'restaurant_staff' || m.role === 'promoter') &&
            Math.hypot((m.x ?? targetB.x) - targetB.x, (m.z ?? targetB.z) - targetB.z) <= 12,
        );
      if (hostStaff) {
        const guestName = prev.displayName?.trim() || `Khách #${prev.id}`;
        hostStaff.heading = Math.atan2(exitPos.x - (hostStaff.x ?? exitPos.x), exitPos.z - (hostStaff.z ?? exitPos.z));
        hostStaff.animAction = 'bow';
        hostStaff.animTimer = 2.1;
        hostStaff.lastSpeechAt = Date.now();
        hostStaff.speechExpiresAt = Date.now() + 4500;
        hostStaff.speechText = `Cám ơn, ${guestName} đã ghé tham quan!`;
      }
    }

    soundEngine.playClick();
    set({ npcs: nextNpcs, staff: nextStaff });
  },

  sendPlayerChat: (text) => {
    const clean = text.trim().slice(0, 80);
    if (!clean) return;
    const state = get();
    if (state.activePlayerNpcId === null) return;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return;
    const npc = { ...state.npcs[idx] };
    npc.lastChatText = clean;
    npc.lastChatExpiresAt = Date.now() + 6500;
    npc.animAction = 'talk';
    npc.animTimer = 2.0;
    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = npc;
    soundEngine.playClick();
    set({ npcs: nextNpcs });
  },

  sendPlayerGift: (giftName, diamonds, gameCoinsEarned, parkCashEarned) => {
    const state = get();
    if (state.activePlayerNpcId === null) return;
    const idx = state.npcs.findIndex((n) => n.id === state.activePlayerNpcId);
    if (idx === -1) return;
    const npc = { ...state.npcs[idx] };
    npc.cash += gameCoinsEarned;
    npc.giftCoinsReceived = (npc.giftCoinsReceived ?? 0) + gameCoinsEarned;
    npc.totalGiftsValue = (npc.totalGiftsValue ?? 0) + diamonds;
    npc.satisfaction = 100;
    npc.animAction = 'celebrate';
    npc.animTimer = 3.2;
    npc.lastChatText = `Tặng ${giftName} (${diamonds}💎)!`;
    npc.lastChatExpiresAt = Date.now() + 7000;

    const repDelta = Math.min(5, Math.ceil(diamonds / 25));
    const nextNpcs = [...state.npcs];
    nextNpcs[idx] = npc;
    soundEngine.playCash();
    set({
      npcs: nextNpcs,
      money: state.money + parkCashEarned,
      reputation: Math.min(100, state.reputation + repDelta),
      todayEconomy: {
        ...state.todayEconomy,
        ticketRevenue: state.todayEconomy.ticketRevenue + parkCashEarned,
      },
    });
    if (diamonds >= 50) {
      get().toggleFireworks(true);
    }
    get().pushNotification(
      `${npc.displayName || 'Người chơi'} tặng ${giftName}!`,
      `+${gameCoinsEarned.toLocaleString()} xu người chơi & +$${parkCashEarned.toLocaleString()} quỹ công viên${diamonds >= 50 ? ' + Bắn pháo hoa!' : ''}`,
      'success',
    );
  },
}));

const HELD_ITEM_CYCLE: HeldItemType[] = [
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

function executeVisitorActionOnNpc(
  npc: NpcVisitor,
  litterSpots: LitterSpot[],
  action: NpcActionKind,
  heldItemOverride?: HeldItemType,
): { nextLitterSpots: LitterSpot[]; parkCashDelta: number } {
  const now = Date.now();
  let nextLitterSpots = litterSpots;
  let parkCashDelta = 0;

  if (npc.isFainted && action !== 'pickup') {
    return { nextLitterSpots, parkCashDelta };
  }

  if (action === 'sit') {
    const alreadySitting = npc.animAction === 'sit' && (npc.animTimer ?? 0) > 0;
    if (alreadySitting || npc.state === 'resting') {
      npc.animAction = 'walk';
      npc.animTimer = 0;
      npc.state = 'walking';
    } else {
      npc.runUntil = undefined;
      npc.animAction = 'sit';
      npc.animTimer = 14.0;
      npc.energy = Math.min(100, npc.energy + 4);
      soundEngine.playClick();
    }
  } else if (action === 'lie') {
    const alreadyLying = npc.animAction === 'lie' && (npc.animTimer ?? 0) > 0;
    if (alreadyLying) {
      npc.animAction = 'walk';
      npc.animTimer = 0;
      npc.state = 'walking';
    } else {
      npc.runUntil = undefined;
      npc.state = 'walking';
      npc.animAction = 'lie';
      npc.animTimer = 18.0;
      npc.energy = Math.min(100, npc.energy + 6);
      npc.lastChatText = 'Nằm nghỉ ngơi (+2 năng lượng/s)';
      npc.lastChatExpiresAt = now + 3500;
      soundEngine.playClick();
    }
  } else if (action === 'sleep') {
    const alreadySleeping = npc.animAction === 'sleep' && (npc.animTimer ?? 0) > 0;
    if (alreadySleeping) {
      npc.animAction = 'walk';
      npc.animTimer = 0;
      npc.state = 'walking';
    } else {
      npc.runUntil = undefined;
      npc.state = 'walking';
      npc.animAction = 'sleep';
      npc.animTimer = 24.0;
      npc.energy = Math.min(100, npc.energy + 10);
      npc.lastChatText = 'Đang ngủ say (+5 năng lượng/s)';
      npc.lastChatExpiresAt = now + 3800;
      soundEngine.playClick();
    }
  } else if (action === 'run') {
    const alreadyRunning = Boolean(npc.runUntil && npc.runUntil > now);
    if (alreadyRunning) {
      npc.runUntil = undefined;
      npc.animAction = 'walk';
      npc.animTimer = 0;
    } else {
      npc.runUntil = now + 8000;
      npc.animAction = 'run';
      npc.animTimer = 8.0;
      if (npc.state === 'resting' || npc.state === 'eating' || npc.state === 'shopping' || npc.state === 'photo') {
        npc.state = 'walking';
      }
      if (Math.hypot(npc.targetX - npc.x, npc.targetZ - npc.z) < 2.2) {
        const ang = npc.heading || 0;
        npc.targetX = Math.max(-56, Math.min(56, npc.x + Math.sin(ang) * 14));
        npc.targetZ = Math.max(-56, Math.min(30, npc.z + Math.cos(ang) * 14));
      }
      soundEngine.playClick();
    }
  } else if (action === 'jump') {
    if (npc.state === 'resting') npc.state = 'walking';
    npc.animAction = 'jump';
    npc.animTimer = 1.15;
    npc.satisfaction = Math.min(100, npc.satisfaction + 3);
    soundEngine.playClick();
  } else if (action === 'hold_item') {
    const cur = npc.heldItem ?? 'none';
    const nextItem =
      heldItemOverride ?? HELD_ITEM_CYCLE[(HELD_ITEM_CYCLE.indexOf(cur) + 1) % HELD_ITEM_CYCLE.length];
    npc.heldItem = nextItem;
    npc.animAction = nextItem === 'camera' ? 'take_photo' : 'talk';
    npc.animTimer = 1.1;
    soundEngine.playClick();
  } else if (action === 'pickup') {
    if (npc.state === 'resting') npc.state = 'walking';
    npc.runUntil = undefined;
    npc.animAction = 'pickup';
    npc.animTimer = 1.35;

    let nearestIdx = -1;
    let nearestD2 = 42.25; // 6.5m radius
    for (let i = 0; i < litterSpots.length; i++) {
      const dx = litterSpots[i].x - npc.x;
      const dz = litterSpots[i].z - npc.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < nearestD2) {
        nearestD2 = d2;
        nearestIdx = i;
      }
    }

    if (nearestIdx !== -1) {
      const targetSpot = litterSpots[nearestIdx];
      npc.heading = Math.atan2(targetSpot.x - npc.x, targetSpot.z - npc.z);
      nextLitterSpots = litterSpots.filter((_, i) => i !== nearestIdx);
      npc.cash += 8;
      parkCashDelta = 5;
      npc.satisfaction = Math.min(100, npc.satisfaction + 5);
      npc.lastChatText = 'Nhặt sạch rác! +$8';
      npc.lastChatExpiresAt = now + 4500;
      soundEngine.playCash();
    } else {
      const souvenirItems: Exclude<HeldItemType, 'none'>[] = ['ice_cream', 'drink', 'camera', 'gift_box'];
      const picked = souvenirItems[Math.floor(Math.random() * souvenirItems.length)];
      npc.heldItem = picked;
      npc.cash += 3;
      npc.satisfaction = Math.min(100, npc.satisfaction + 3);
      npc.lastChatText = 'Lụm được đồ nè! +$3';
      npc.lastChatExpiresAt = now + 4500;
      soundEngine.playClick();
    }
  }

  return { nextLitterSpots, parkCashDelta };
}

function THREE_DAMP(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function computeMood(sat: number, energy: number): NpcMood {
  if (sat >= 85 && energy > 30) return 'thrilled';
  if (sat >= 65) return 'happy';
  if (energy < 25) return 'tired';
  if (sat >= 42) return 'neutral';
  return 'upset';
}

const RIDE_SEAT_COUNT_BY_DEF: Record<string, number> = {
  roller_coaster: 18,
  ferris_wheel: 24,
  pirate_ship: 15,
  carousel: 16,
  drop_tower: 12,
  sky_propeller: 16,
  swing_wave: 16,
  bumper_cars: 16,
  viking_pendulum: 16,
  splash_flume: 6,
  top_spin: 18,
  space_shuttle: 16,
  kids_zone: 11,
  water_park: 12,
  swimming_pool: 13,
  maze_garden: 10,
  show_arena: 15,
  animal_circus: 20,
  dolphin_bay: 15,
  laser_tag: 8,
  magic_theater: 8,
  music_stage: 13,
  cinema_4d: 6,
  vr_dome: 6,
  arcade_hall: 6,
  haunted_house: 4,
  cafe: 6,
  restaurant: 6,
  bakery_shop: 4,
  ice_cream_stand: 4,
  juice_bar: 3,
  souvenir_shop: 4,
  photo_studio: 4,
  monorail_station: 6,
  gazebo_pavilion: 3,
  park_bench: 2,
};

function getVenueHeldItem(defId: string): HeldItemType | undefined {
  switch (defId) {
    case 'cafe':
      return 'coffee';
    case 'restaurant':
    case 'bakery_shop':
      return 'food_tray';
    case 'ice_cream_stand':
      return 'ice_cream';
    case 'juice_bar':
      return 'drink';
    case 'souvenir_shop':
      return 'gift_box';
    case 'photo_studio':
      return 'camera';
    case 'animal_circus':
    case 'cinema_4d':
    case 'magic_theater':
    case 'show_arena':
      return 'popcorn';
    case 'laser_tag':
      return 'laser_gun';
    default:
      return undefined;
  }
}

function getRideDuration(defId: string): number {
  switch (defId) {
    case 'roller_coaster':
    case 'ferris_wheel':
      return 11.5;
    case 'viking_pendulum':
    case 'space_shuttle':
      return 10.5;
    case 'pirate_ship':
    case 'drop_tower':
    case 'sky_propeller':
    case 'swing_wave':
    case 'splash_flume':
    case 'top_spin':
    case 'water_park':
    case 'animal_circus':
    case 'dolphin_bay':
      return 9.5;
    case 'bumper_cars':
    case 'laser_tag':
    case 'cinema_4d':
    case 'haunted_house':
      return 9.0;
    case 'carousel':
    case 'kids_zone':
    case 'swimming_pool':
    case 'maze_garden':
    case 'show_arena':
    case 'magic_theater':
    case 'music_stage':
      return 8.5;
    case 'monorail_station':
    case 'arcade_hall':
      return 7.5;
    case 'vr_dome':
      return 6.5;
    case 'photo_studio':
      return 4.5;
    default:
      return 5.5;
  }
}

function getBuildingEntrancePos(b: PlacedBuilding): { x: number; z: number } {
  const d = BUILDING_MAP.get(b.defId);
  const dist = d ? (d.size[1] * b.scale) * 0.5 + 1.0 : 2.5;
  return {
    x: b.x + Math.sin(b.rotation) * dist + (Math.random() - 0.5) * 1.4,
    z: b.z + Math.cos(b.rotation) * dist + (Math.random() - 0.5) * 1.4,
  };
}

function pickNextGoalRespectingCurfew(
  npc: NpcVisitor,
  attractions: PlacedBuilding[],
  scenicSpots: PlacedBuilding[],
  lodgingVenues: PlacedBuilding[],
  paths: PathNode[],
  weather: WeatherType,
  timeOfDay: number,
  occupantCount: Map<string, number>,
  queueList: Map<string, NpcVisitor[]>,
  excludeUid?: string,
  inboundCount?: Map<string, number>,
): { leavePark: boolean; pick: { x: number; z: number; buildingUid: string | null } } {
  const isEveningOrNight = false;
  const isCurfew = false;

  // Consider Hotel/Motel check-in during evening/night OR when very tired during daytime
  if (!npc.lodgingCheckedIn && lodgingVenues.length > 0) {
    const affordableLodging = lodgingVenues.filter((b) => {
      if (b.uid === excludeUid || b.ticketPrice > npc.cash) return false;
      const d = BUILDING_MAP.get(b.defId);
      if (!d) return false;
      const cap = Math.max(4, Math.round(d.capacity * (1 + (b.level - 1) * 0.25)));
      const load = (occupantCount.get(b.uid) ?? 0) + (queueList.get(b.uid)?.length ?? 0) + (inboundCount?.get(b.uid) ?? 0);
      return load < cap;
    });

    const wantLodging =
      affordableLodging.length > 0 &&
      ((isCurfew && Math.random() < 0.58) ||
        (isEveningOrNight && npc.energy < 60 && Math.random() < 0.45) ||
        (npc.energy < 28 && Math.random() < 0.4));

    if (wantLodging) {
      // Affluent guests favor Hotel, budget/other guests pick Motel or whichever has rooms
      const preferred =
        npc.guestProfile === 'budget' || npc.cash < 55
          ? affordableLodging.filter((b) => b.defId === 'park_motel')
          : affordableLodging.filter((b) => b.defId === 'park_hotel');
      const pool = preferred.length > 0 ? preferred : affordableLodging;
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      const ep = getBuildingEntrancePos(chosen);
      return { leavePark: false, pick: { x: ep.x, z: ep.z, buildingUid: chosen.uid } };
    }
  }

  // Late at night (>= 22:30 or < 05:30): only visit active night attractions (e.g. Cinema 4D / Music Stage until 2 AM), otherwise go home!
  if (isCurfew) {
    const nightVenues = attractions.filter((b) => {
      if (b.uid === excludeUid || b.ticketPrice > npc.cash) return false;
      const d = BUILDING_MAP.get(b.defId);
      if (!d) return false;
      if (d.id === 'park_bench' || d.id === 'gazebo_pavilion' || d.id === 'restroom' || isLodgingBuilding(d.id)) {
        return false;
      }
      const cap = Math.max(4, Math.round(d.capacity * (1 + (b.level - 1) * 0.25)));
      const maxQ = getEffectiveMaxQueue(b, d);
      const occ = occupantCount.get(b.uid) ?? 0;
      const qLen = queueList.get(b.uid)?.length ?? 0;
      const inb = inboundCount?.get(b.uid) ?? 0;
      return occ < cap + maxQ && inb < maxQ + 6;
    });

    const earlyNightHours = timeOfDay >= 22.5 || timeOfDay < 3.5;
    if (nightVenues.length > 0 && earlyNightHours && npc.energy >= 20 && Math.random() < 0.72) {
      const pick = pickTargetForNpc(
        npc,
        nightVenues,
        scenicSpots,
        paths,
        weather,
        occupantCount,
        queueList,
        excludeUid,
        inboundCount,
      );
      if (pick.buildingUid) {
        return { leavePark: false, pick };
      }
    }

    if (npc.isLiveViewer) {
      if (paths.length > 0) {
        const p = paths[Math.floor(Math.random() * paths.length)];
        return {
          leavePark: false,
          pick: { x: p.x + (Math.random() - 0.5) * 2.4, z: p.z + (Math.random() - 0.5) * 2.4, buildingUid: null },
        };
      }
      return {
        leavePark: false,
        pick: { x: (Math.random() - 0.5) * 16, z: 12 + Math.random() * 14, buildingUid: null },
      };
    }

    return {
      leavePark: true,
      pick: { x: (Math.random() - 0.5) * 3.0, z: 44, buildingUid: null },
    };
  }

  // Normal daytime / evening target selection
  return {
    leavePark: false,
    pick: pickTargetForNpc(
      npc,
      attractions,
      scenicSpots,
      paths,
      weather,
      occupantCount,
      queueList,
      excludeUid,
      inboundCount,
    ),
  };
}

function pickNearbyBrowseTarget(
  npc: NpcVisitor,
  excludeUid: string,
  buildings: PlacedBuilding[],
  attractions: PlacedBuilding[],
  scenicSpots: PlacedBuilding[],
  paths: PathNode[],
  weather: WeatherType,
  occupantCount: Map<string, number>,
  queueList: Map<string, NpcVisitor[]>,
  inboundCount?: Map<string, number>,
  timeOfDay = 12,
): { x: number; z: number; buildingUid: string | null } {
  const crowdedB = buildings.find((b) => b.uid === excludeUid);
  const refX = crowdedB ? crowdedB.x : npc.x;
  const refZ = crowdedB ? crowdedB.z : npc.z;
  const isCurfew = false;

  // 1. ~38% chance to walk to an alternate uncrowded attraction if available
  const openAlts = attractions.filter((b) => {
    if (b.uid === excludeUid || b.ticketPrice > npc.cash) return false;
    const d = BUILDING_MAP.get(b.defId);
    if (!d) return false;
    if (
      d.id === 'park_bench' ||
      d.id === 'fountain' ||
      d.id === 'park_statue' ||
      d.id === 'restroom' ||
      d.id === 'flower_arch' ||
      d.id === 'firework_plaza'
    ) {
      return false;
    }
    const maxCap = Math.max(4, Math.round(d.capacity * (1 + (b.level - 1) * 0.25)));
    const maxQ = getEffectiveMaxQueue(b, d);
    const occ = occupantCount.get(b.uid) ?? 0;
    const qLen = queueList.get(b.uid)?.length ?? 0;
    const inbound = inboundCount?.get(b.uid) ?? 0;
    return occ + inbound * 0.5 < maxCap || qLen < Math.max(2, maxQ);
  });
  if (openAlts.length > 0 && Math.random() < 0.38) {
    const pick = pickTargetForNpc(
      npc,
      openAlts,
      scenicSpots,
      paths,
      weather,
      occupantCount,
      queueList,
      excludeUid,
      inboundCount,
    );
    if (pick.buildingUid) return pick;
  }

  // 2. Otherwise stroll around uncrowded nearby scenery (never pile >2-4 guests onto one spot; skip during late night)
  const uncrowdedScenic = isCurfew
    ? []
    : scenicSpots
        .filter((b) => {
          if (b.uid === excludeUid) return false;
          const curLoad = (occupantCount.get(b.uid) ?? 0) + (inboundCount?.get(b.uid) ?? 0);
          return curLoad < getScenicCap(b.defId);
        })
        .map((b) => ({
          b,
          load: (occupantCount.get(b.uid) ?? 0) + (inboundCount?.get(b.uid) ?? 0),
          dist: Math.hypot(b.x - refX, b.z - refZ),
        }))
        .sort((a, b) => a.load * 11 + a.dist - (b.load * 11 + b.dist));

  if (uncrowdedScenic.length > 0 && Math.random() < 0.32) {
    const poolTop = uncrowdedScenic.slice(0, Math.min(5, uncrowdedScenic.length));
    const chosen = poolTop[Math.floor(Math.random() * poolTop.length)].b;
    const ep = getScenicPhotoPos(chosen);
    return { x: ep.x, z: ep.z, buildingUid: chosen.uid };
  }

  // 3. Stroll evenly along park walkways
  const spreadPaths = paths.filter((p) => {
    const d = Math.hypot(p.x - refX, p.z - refZ);
    return d >= 6 && d <= 36;
  });
  const walkPool = spreadPaths.length > 0 ? spreadPaths : paths;
  if (walkPool.length > 0) {
    const p = walkPool[Math.floor(Math.random() * walkPool.length)];
    return {
      x: p.x + (Math.random() - 0.5) * 2.8,
      z: p.z + (Math.random() - 0.5) * 2.8,
      buildingUid: null,
    };
  }

  // 4. Perimeter viewing spot around the crowded attraction itself (watch the ride from outside)
  if (crowdedB) {
    const cDef = BUILDING_MAP.get(crowdedB.defId);
    const radius = cDef ? Math.max(cDef.size[0], cDef.size[1]) * crowdedB.scale * 0.62 + 2.4 : 6.5;
    const ang = Math.random() * Math.PI * 2;
    return {
      x: Math.max(-34, Math.min(34, crowdedB.x + Math.cos(ang) * radius)),
      z: Math.max(-34, Math.min(34, crowdedB.z + Math.sin(ang) * radius)),
      buildingUid: null,
    };
  }

  return { x: (Math.random() - 0.5) * 26, z: 6 + Math.random() * 26, buildingUid: null };
}

function pickTargetForNpc(
  npc: NpcVisitor,
  attractions: PlacedBuilding[],
  scenicSpots: PlacedBuilding[],
  paths: PathNode[],
  weather: WeatherType,
  occupantCount?: Map<string, number>,
  queueList?: Map<string, NpcVisitor[]>,
  excludeUid?: string,
  inboundCount?: Map<string, number>,
): { x: number; z: number; buildingUid: string | null } {
  const entrancePos = getBuildingEntrancePos;

  // Prioritize urgent biological needs
  if (npc.bladder > 70) {
    const wcs = attractions.filter((b) => b.defId === 'restroom' && b.uid !== excludeUid);
    if (wcs.length > 0) {
      const wc = wcs[Math.floor(Math.random() * wcs.length)];
      const ep = entrancePos(wc);
      return { x: ep.x, z: ep.z, buildingUid: wc.uid };
    }
  }
  if (npc.energy < 32) {
    const restSpots = attractions.filter(
      (b) => (b.defId === 'park_bench' || b.defId === 'gazebo_pavilion') && b.uid !== excludeUid,
    );
    if (restSpots.length > 0) {
      const pick = restSpots[Math.floor(Math.random() * restSpots.length)];
      if (pick.defId === 'park_bench') {
        return {
          x: pick.x + Math.sin(pick.rotation) * 0.35,
          z: pick.z + Math.cos(pick.rotation) * 0.35,
          buildingUid: pick.uid,
        };
      }
      const ep = entrancePos(pick);
      return { x: ep.x, z: ep.z, buildingUid: pick.uid };
    }
  }
  if (npc.hunger > 65 || npc.thirst > 65) {
    const food = attractions.filter(
      (b) =>
        (b.defId === 'restaurant' ||
          b.defId === 'cafe' ||
          b.defId === 'ice_cream_stand' ||
          b.defId === 'bakery_shop' ||
          b.defId === 'juice_bar') &&
        b.uid !== excludeUid,
    );
    if (food.length > 0) {
      const pick = food[Math.floor(Math.random() * food.length)];
      const ep = entrancePos(pick);
      return { x: ep.x, z: ep.z, buildingUid: pick.uid };
    }
  }
  if (npc.cash < 18) {
    const atms = attractions.filter((b) => b.defId === 'atm_kiosk' && b.uid !== excludeUid);
    if (atms.length > 0) {
      const pick = atms[Math.floor(Math.random() * atms.length)];
      const ep = entrancePos(pick);
      return { x: ep.x, z: ep.z, buildingUid: pick.uid };
    }
  }

  // Natural sightseeing chance (only pick uncrowded gardens/fountains/lakes so guests don't clump in 1 place)
  if (scenicSpots.length > 0 && Math.random() < 0.08) {
    const uncrowded = scenicSpots.filter((b) => {
      if (b.uid === excludeUid || npc.recentBuildingUids?.includes(b.uid)) return false;
      const load = (occupantCount?.get(b.uid) ?? 0) + (inboundCount?.get(b.uid) ?? 0);
      return load < getScenicCap(b.defId);
    });
    if (uncrowded.length > 0) {
      const pick = uncrowded[Math.floor(Math.random() * uncrowded.length)];
      const ep = getScenicPhotoPos(pick);
      return { x: ep.x, z: ep.z, buildingUid: pick.uid };
    }
  }

  // Weather preference
  if (weather === 'rain') {
    const indoor = attractions.filter(
      (b) =>
        b.uid !== excludeUid &&
        (b.defId === 'cinema_4d' ||
          b.defId === 'vr_dome' ||
          b.defId === 'arcade_hall' ||
          b.defId === 'laser_tag' ||
          b.defId === 'magic_theater' ||
          b.defId === 'haunted_house' ||
          b.defId === 'restaurant' ||
          b.defId === 'cafe' ||
          b.defId === 'bakery_shop' ||
          b.defId === 'souvenir_shop' ||
          b.defId === 'park_hotel' ||
          b.defId === 'park_motel'),
    );
    if (indoor.length > 0 && Math.random() < 0.72) {
      const pick = indoor[Math.floor(Math.random() * indoor.length)];
      const ep = entrancePos(pick);
      return { x: ep.x, z: ep.z, buildingUid: pick.uid };
    }
  }

  // Smart Utility Scoring: spreads guests evenly across all attractions, respects capacity/queues, avoids repeat loops
  const candidates = attractions.filter((b) => b.uid !== excludeUid && b.ticketPrice <= npc.cash);
  if (candidates.length > 0 && Math.random() < 0.9) {
    const profile = npc.guestProfile ?? (npc.ageGroup === 'child' ? 'child' : 'family');
    const recent = npc.recentBuildingUids;
    const bestPool: { b: PlacedBuilding; score: number }[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      const d = BUILDING_MAP.get(b.defId);
      if (!d) continue;

      let score = d.excitement * 0.42 + d.attractiveness * 0.72 + b.level * 5;

      // Keep Hotel/Motel attractive mainly when tired (night-time check-in is handled explicitly in pickNextGoalRespectingCurfew)
      if (isLodgingBuilding(d.id) && npc.energy >= 45) {
        score -= 35;
      }

      // Personal profile affinity across classic & new attractions
      if (profile === 'child') {
        if (
          d.id === 'kids_zone' ||
          d.id === 'carousel' ||
          d.id === 'animal_circus' ||
          d.id === 'dolphin_bay' ||
          d.id === 'magic_theater' ||
          d.id === 'swimming_pool' ||
          d.id === 'ice_cream_stand' ||
          d.id === 'bakery_shop' ||
          d.id === 'maze_garden'
        ) {
          score += 44;
        } else if (d.excitement >= 90) {
          score -= 32;
        }
      } else if (profile === 'thrill_seeker') {
        if (d.excitement >= 82) score += 38;
        else if (d.id === 'kids_zone') score -= 28;
      } else if (profile === 'family') {
        if (
          d.id === 'ferris_wheel' ||
          d.id === 'water_park' ||
          d.id === 'splash_flume' ||
          d.id === 'show_arena' ||
          d.id === 'animal_circus' ||
          d.id === 'dolphin_bay' ||
          d.id === 'magic_theater' ||
          d.id === 'cinema_4d' ||
          d.id === 'music_stage' ||
          d.id === 'bumper_cars' ||
          d.id === 'monorail_station' ||
          d.id === 'bakery_shop' ||
          d.id === 'photo_studio'
        ) {
          score += 34;
        }
      } else if (profile === 'budget') {
        if (b.ticketPrice <= 16) score += 28;
        else if (b.ticketPrice > 25) score -= 24;
      }

      if (d.category === npc.favoriteCategory) score += 20;

      // Prevent guests from repeatedly looping to the same 2–3 buildings
      if (recent?.includes(b.uid)) {
        score -= 80;
      }

      // Personal taste variance per guest + building so crowds don't rank rides identically
      const tailChar = b.uid.charCodeAt(b.uid.length - 1);
      const tasteHash = ((npc.id * 37 + tailChar * 19 + b.defId.length * 13) % 28) - 14;
      score += tasteHash + (Math.random() - 0.5) * 18;

      // Gentle distance penalty so guests willingly explore far areas of the park
      const dist = Math.hypot(b.x - npc.x, b.z - npc.z);
      score -= dist * 0.34;

      // Live Load-Balancing (occupants + queue + inbound walkers)
      const maxCap = Math.max(4, Math.round(d.capacity * (1 + (b.level - 1) * 0.25)));
      const maxQ = getEffectiveMaxQueue(b, d);
      const occ = occupantCount?.get(b.uid) ?? 0;
      const qLen = queueList?.get(b.uid)?.length ?? 0;
      const inbound = inboundCount?.get(b.uid) ?? 0;
      const effectiveLoad = occ + qLen + inbound * 0.85;
      const util = effectiveLoad / maxCap;

      if (occ >= maxCap && qLen >= maxQ) {
        score -= 180;
      } else if (effectiveLoad === 0) {
        score += 36;
      } else {
        score += (1 - Math.min(1, util)) * 28;
        score -= util * 56;
      }
      score -= qLen * (npc.patience && npc.patience < 55 ? 6.0 : 3.5);
      score -= inbound * 3.8;

      bestPool.push({ b, score });
    }

    if (bestPool.length > 0) {
      bestPool.sort((a, b) => b.score - a.score);
      // If all attractions are overcrowded, prefer strolling walkways rather than piling onto scenery
      if (bestPool[0].score < -45) {
        const uncrowdedScenic = scenicSpots.filter(
          (b) => (occupantCount?.get(b.uid) ?? 0) + (inboundCount?.get(b.uid) ?? 0) < getScenicCap(b.defId),
        );
        if (uncrowdedScenic.length > 0 && Math.random() < 0.25) {
          const sPick = uncrowdedScenic[Math.floor(Math.random() * uncrowdedScenic.length)];
          const ep = getScenicPhotoPos(sPick);
          return { x: ep.x, z: ep.z, buildingUid: sPick.uid };
        }
        if (paths.length > 0) {
          const p = paths[Math.floor(Math.random() * paths.length)];
          return { x: p.x + (Math.random() - 0.5) * 3.2, z: p.z + (Math.random() - 0.5) * 3.2, buildingUid: null };
        }
      }

      // Weighted probabilistic choice across the top 6 candidates to keep park crowds distributed
      const topK = bestPool.slice(0, Math.min(6, bestPool.length));
      const minTopScore = topK[topK.length - 1].score;
      let totalWeight = 0;
      const weights: number[] = [];
      for (let k = 0; k < topK.length; k++) {
        const w = Math.pow(Math.max(1, topK[k].score - minTopScore + 14), 1.35);
        weights.push(w);
        totalWeight += w;
      }
      let r = Math.random() * totalWeight;
      let chosen = topK[0].b;
      for (let k = 0; k < topK.length; k++) {
        r -= weights[k];
        if (r <= 0) {
          chosen = topK[k].b;
          break;
        }
      }
      const ep = entrancePos(chosen);
      return { x: ep.x, z: ep.z, buildingUid: chosen.uid };
    }
  }

  if (paths.length > 0) {
    const p = paths[Math.floor(Math.random() * paths.length)];
    return { x: p.x + (Math.random() - 0.5) * 1.6, z: p.z + (Math.random() - 0.5) * 1.6, buildingUid: null };
  }

  return { x: (Math.random() - 0.5) * 20, z: 10 + Math.random() * 20, buildingUid: null };
}
