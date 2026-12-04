import { create } from 'zustand';
import {
  AchievementItem,
  AgeGroup,
  BuildingCategory,
  BuildingDefinition,
  CameraMode,
  CharacterAnimAction,
  CrowdLevel,
  DailyEconomyRecord,
  FireIncident,
  FireTruckUnit,
  FirefighterUnit,
  GraphicsQuality,
  GuestProfile,
  HeatmapMode,
  LandZone,
  LitterSpot,
  MaterialFinish,
  NpcMood,
  NpcPet,
  NpcVisitor,
  ParkNotification,
  ParkSnapshot,
  PathNode,
  PetSpecies,
  PickpocketThief,
  PlacedBuilding,
  QuestItem,
  SocialGroup,
  StaffMember,
  StaffRole,
  ToolMode,
  UndoAction,
  WeatherType,
} from '../types/game';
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

let cloudSaveHook: ((snap: ParkSnapshot) => void) | null = null;
export function registerCloudSaveHook(hook: ((snap: ParkSnapshot) => void) | null) {
  cloudSaveHook = hook;
}

const SAVE_STORAGE_KEY = 'park_empire_3d_saves_v1';
const AUTO_SAVE_SLOT = '__autosave__';
export const MAX_NPCS = 240;
export const MAX_PETS = 64;
export const MAX_STAFF = 48;
export const MAX_LITTER = 32;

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
  const buildings: PlacedBuilding[] = [
    makeBuilding('main_gate', 0, 36, 0),
    makeBuilding('parking_lot', 0, 46, 0),
    makeBuilding('power_station', -32, 30, 0),
    makeBuilding('water_tower', 32, 30, 0),
    makeBuilding('carousel', -12, 14, 0),
    makeBuilding('cafe', 10, 22, -Math.PI / 2),
    makeBuilding('restroom', -10, 26, Math.PI / 2),
    makeBuilding('fountain', 0, 12, 0),
    makeBuilding('street_lamp', -4, 30, 0),
    makeBuilding('street_lamp', 4, 30, 0),
    makeBuilding('street_lamp', -4, 18, 0),
    makeBuilding('street_lamp', 4, 18, 0),
    makeBuilding('park_bench', -4, 10, Math.PI / 2),
    makeBuilding('park_bench', 4, 10, -Math.PI / 2),
    makeBuilding('flower_garden', -4, 24, 0),
    makeBuilding('flower_garden', 4, 24, 0),
    makeBuilding('park_tree', -20, 32, 0),
    makeBuilding('park_tree', 20, 32, 0),
    makeBuilding('park_tree', -22, 18, 0),
    makeBuilding('park_tree', 22, 18, 0),
  ];

  const paths: PathNode[] = [];
  // Central avenue from gate z=32 (gz=8) to plaza z=4 (gz=1)
  for (let gz = 1; gz <= 8; gz++) {
    paths.push(makePath(0, gz, 'stone'));
  }
  // Cross boulevard at z=12 (gz=3) and z=24 (gz=6)
  for (let gx = -3; gx <= 3; gx++) {
    if (gx !== 0) paths.push(makePath(gx, 3, 'brick'));
  }
  paths.push(makePath(-1, 6, 'stone'));
  paths.push(makePath(1, 6, 'stone'));

  return { buildings, paths };
}

function createNpcVisitor(id: number, overrides: Partial<NpcVisitor> = {}): NpcVisitor {
  const variant = id % 16;
  const ageGroup: AgeGroup =
    variant < 3 ? 'child' : variant < 7 ? 'teen' : variant < 13 ? 'adult' : 'senior';
  const isChild = ageGroup === 'child';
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
        : ageGroup === 'senior'
          ? 'family'
          : adultProfiles[id % adultProfiles.length];

  const patience =
    guestProfile === 'child'
      ? 40 + (id * 11) % 35
      : guestProfile === 'thrill_seeker'
        ? 45 + (id * 13) % 45
        : guestProfile === 'family'
          ? 55 + (id * 7) % 35
          : 60 + (id * 9) % 35;
  const thrillPreference =
    guestProfile === 'child'
      ? 35 + (id % 20)
      : guestProfile === 'thrill_seeker'
        ? 82 + (id % 16)
        : guestProfile === 'family'
          ? 55 + (id % 20)
          : 50 + (id % 25);

  const baseHair = ageGroup === 'senior' && id % 2 === 0 ? 0xd1d5db : HAIR_COLORS[(id * 5) % HAIR_COLORS.length];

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
      ageGroup === 'child'
        ? 2.55 + Math.random() * 1.0
        : ageGroup === 'teen'
          ? 2.45 + Math.random() * 1.05
          : ageGroup === 'senior'
            ? 1.75 + Math.random() * 0.65
            : 2.15 + Math.random() * 0.95,
    heading: Math.PI,
    state: 'walking',
    mood: 'happy',
    cash:
      guestProfile === 'budget'
        ? 55 + Math.floor(Math.random() * 65)
        : isChild
          ? 70 + Math.floor(Math.random() * 80)
          : 135 + Math.floor(Math.random() * 165),
    satisfaction: 74 + Math.random() * 14,
    hunger: Math.random() * 30,
    thirst: Math.random() * 30,
    energy: isChild ? 85 + Math.random() * 15 : ageGroup === 'senior' ? 72 + Math.random() * 18 : 75 + Math.random() * 25,
    bladder: Math.random() * 25,
    favoriteCategory: isChild
      ? (['rides', 'entertainment'] as BuildingCategory[])[id % 2]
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
    hasHat: isChild ? id % 2 === 0 : accessoryType === 'sunhat' || id % 5 === 0,
    hatColor: SHIRT_COLORS[(id + 4) % SHIRT_COLORS.length],
    hasBalloon: isChild && id % 2 === 1,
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

  // World entities
  buildings: PlacedBuilding[];
  paths: PathNode[];
  staff: StaffMember[];
  litterSpots: LitterSpot[];
  pickpockets: PickpocketThief[];
  fires: FireIncident[];
  fireTrucks: FireTruckUnit[];
  firefighters: FirefighterUnit[];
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

  // Staff
  selectStaffMember: (id: string | null) => void;
  hireStaff: (role: StaffRole) => boolean;
  fireStaff: (id: string) => void;
  adjustStaffSalary: (id: string, salary: number) => void;
  assignStaffZone: (id: string, zoneId: string) => void;
  trainStaff: (id: string) => boolean;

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

  // Save / Load
  buildSnapshot: (slotName: string) => ParkSnapshot;
  applySnapshot: (snap: ParkSnapshot, label?: string) => boolean;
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

function buildInitialState() {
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
      4,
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

  return {
    parkName: 'Wonderland Empire',
    money: 18500,
    xp: 120,
    level: 2,
    reputation: 52,
    satisfaction: 78,
    day: 2,
    timeOfDay: 9.5,
    gameSpeed: 1 as const,
    weather: 'sunny' as WeatherType,
    autoWeather: true,
    parkTicketPrice: 25,
    marketingBudget: 150,

    toolMode: 'select' as ToolMode,
    selectedCatalogId: null,
    selectedBuildingUid: null,
    selectedStaffId: null,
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

    buildings: starter.buildings,
    paths: starter.paths,
    staff: starterStaff,
    litterSpots: [
      { id: uid('lit'), x: 1.1, z: 22.4, variant: 0 },
      { id: uid('lit'), x: -1.4, z: 14.2, variant: 1 },
    ] as LitterSpot[],
    pickpockets: [] as PickpocketThief[],
    fires: [] as FireIncident[],
    fireTrucks: [] as FireTruckUnit[],
    firefighters: [] as FirefighterUnit[],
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
    notifications: [
      {
        id: uid('notif'),
        title: 'Chào mừng đến PARK EMPIRE 3D',
        message: 'Công viên khởi đầu đã mở cửa đón khách. Hãy xây thêm trò chơi, đường đi và thuê nhân viên!',
        type: 'info' as const,
        timestamp: Date.now(),
      },
    ],
    undoStack: [] as UndoAction[],
    redoStack: [] as UndoAction[],
  };
}

let simAccumulator = 0;
let uiTimeCommitAcc = 0;
let liveTimeOfDay = 9.5;
let eventCooldown = 14;
let lastRandomEventKind: 'pickpocket' | 'fire' = 'fire';

export function getLiveTimeOfDay(): number {
  return liveTimeOfDay;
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

// Cached Path Grid Lookup for NPC routing
let cachedPathsRef: PathNode[] | null = null;
let cachedPathMap = new Map<string, PathNode>();

function getPathLookup(paths: PathNode[]): Map<string, PathNode> {
  if (paths !== cachedPathsRef) {
    cachedPathsRef = paths;
    cachedPathMap = new Map<string, PathNode>();
    for (const p of paths) {
      cachedPathMap.set(p.key, p);
    }
  }
  return cachedPathMap;
}

function findNearestPathNode(x: number, z: number, paths: PathNode[]): PathNode | null {
  if (paths.length === 0) return null;
  let best: PathNode | null = null;
  let bestD2 = Infinity;
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    const d2 = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = p;
    }
  }
  return bestD2 <= 32 * 32 ? best : null;
}

// True A* Pathfinding over park path graph with crowd congestion weighting
function computePathWaypoints(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  paths: PathNode[],
  tileCrowd?: Map<string, number>,
): [number, number][] {
  if (paths.length < 2) return [];
  const startNode = findNearestPathNode(startX, startZ, paths);
  const endNode = findNearestPathNode(endX, endZ, paths);
  if (!startNode || !endNode || startNode.key === endNode.key) return [];
  const map = getPathLookup(paths);

  const gScore = new Map<string, number>();
  const fScore = new Map<string, number>();
  const parent = new Map<string, string | null>();
  const closed = new Set<string>();
  const open: PathNode[] = [startNode];

  const heuristic = (a: PathNode, b: PathNode) => Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz);
  gScore.set(startNode.key, 0);
  fScore.set(startNode.key, heuristic(startNode, endNode));
  parent.set(startNode.key, null);

  let found = false;
  let expansions = 0;
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (open.length > 0 && expansions < 420) {
    expansions++;
    // Find lowest fScore in open set
    let bestIdx = 0;
    let bestF = fScore.get(open[0].key) ?? Infinity;
    for (let i = 1; i < open.length; i++) {
      const f = fScore.get(open[i].key) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        bestIdx = i;
      }
    }
    const cur = open.splice(bestIdx, 1)[0];
    if (cur.key === endNode.key) {
      found = true;
      break;
    }
    closed.add(cur.key);

    const curG = gScore.get(cur.key) ?? 0;
    for (const [dx, dz] of dirs) {
      const nk = `${cur.gx + dx},${cur.gz + dz}`;
      if (closed.has(nk)) continue;
      const nextNode = map.get(nk);
      if (!nextNode) continue;

      const crowdPenalty = tileCrowd ? Math.min(3.5, (tileCrowd.get(nk) ?? 0) * 0.45) : 0;
      const tentativeG = curG + 1 + crowdPenalty;
      if (tentativeG < (gScore.get(nk) ?? Infinity)) {
        parent.set(nk, cur.key);
        gScore.set(nk, tentativeG);
        fScore.set(nk, tentativeG + heuristic(nextNode, endNode));
        if (!open.includes(nextNode)) {
          open.push(nextNode);
        }
      }
    }
  }

  if (!found) return [];
  const rev: [number, number][] = [];
  let trace: string | null = endNode.key;
  while (trace) {
    const node = map.get(trace);
    if (node) rev.push([node.x + (Math.random() - 0.5) * 1.1, node.z + (Math.random() - 0.5) * 1.1]);
    trace = parent.get(trace) ?? null;
  }
  rev.reverse();
  if (rev.length > 1 && Math.hypot(rev[0][0] - startX, rev[0][1] - startZ) < 2.2) {
    rev.shift();
  }
  return rev;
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
  margin = 1.65,
): boolean {
  if (wx < -78 || wx > 78 || wz < -78 || wz > 56) return true;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.defId === 'pathway' || b.defId === 'parking_lot') continue;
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

function hasClearVehicleSegment(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  buildings: PlacedBuilding[],
  margin = 1.55,
): boolean {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  if (dist < 0.1) return !isPointBlockedForVehicle(x2, z2, buildings, margin);
  const steps = Math.max(2, Math.ceil(dist / 1.05));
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
  margin = 1.65,
): [number, number][] {
  if (hasClearVehicleSegment(startX, startZ, goalX, goalZ, buildings, margin)) {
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
    const blocked = isPointBlockedForVehicle(gx * STEP, gz * STEP, buildings, margin);
    cellCache.set(key, blocked);
    return blocked;
  };

  const findNearestClearCell = (gx0: number, gz0: number): [number, number] => {
    if (!isCellBlocked(gx0, gz0)) return [gx0, gz0];
    for (let r = 1; r <= 7; r++) {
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
  let expansions = 0;
  while (open.length > 0 && expansions < 2400) {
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
      break;
    }
    closed.add(curKey);
    const [cx, cz] = coordByKey.get(curKey)!;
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
      const tentativeG = curG + stepCost * (onPathTile ? 0.82 : 1.0);
      if (tentativeG < (gScore.get(nk) ?? Infinity)) {
        coordByKey.set(nk, [nx, nz]);
        parent.set(nk, curKey);
        gScore.set(nk, tentativeG);
        fScore.set(nk, tentativeG + heur(nx, nz));
        if (!open.includes(nk)) open.push(nk);
      }
    }
  }

  if (!found) return [];

  const raw: [number, number][] = [];
  let trace: string | null = endKey;
  while (trace) {
    const pt = coordByKey.get(trace);
    if (pt) raw.push([pt[0] * STEP, pt[1] * STEP]);
    trace = parent.get(trace) ?? null;
  }
  raw.reverse();
  if (!isPointBlockedForVehicle(goalX, goalZ, buildings, margin * 0.85)) {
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
      if (hasClearVehicleSegment(anchorX, anchorZ, raw[look][0], raw[look][1], buildings, margin * 0.94)) {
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
  defId: string,
  def?: BuildingDefinition,
): { openHour: number; closeHour: number } {
  const d = def ?? BUILDING_MAP.get(defId);
  if (d?.defaultOpenHour !== undefined && d?.defaultCloseHour !== undefined) {
    return { openHour: d.defaultOpenHour, closeHour: d.defaultCloseHour };
  }
  switch (defId) {
    case 'cinema_4d':
      return { openHour: 9, closeHour: 2 };
    case 'music_stage':
      return { openHour: 16, closeHour: 2 };
    case 'arcade_hall':
      return { openHour: 9, closeHour: 2 };
    case 'vr_dome':
      return { openHour: 9, closeHour: 1 };
    case 'haunted_house':
      return { openHour: 14, closeHour: 2 };
    case 'ferris_wheel':
      return { openHour: 9, closeHour: 23 };
    case 'restaurant':
    case 'cafe':
    case 'ice_cream_stand':
    case 'souvenir_shop':
      return { openHour: 7, closeHour: 1 };
    case 'firework_plaza':
      return { openHour: 18, closeHour: 2 };
    case 'park_hotel':
    case 'park_motel':
    case 'restroom':
    case 'first_aid':
    case 'ticket_booth':
    case 'main_gate':
    case 'parking_lot':
    case 'power_station':
    case 'water_tower':
    case 'solar_hub':
    case 'park_bench':
    case 'gazebo_pavilion':
    case 'fountain':
    case 'flower_garden':
    case 'flower_garden_rose':
    case 'flower_garden_tulip':
    case 'flower_garden_lavender':
    case 'lake_pond':
    case 'park_statue':
    case 'flower_arch':
    case 'street_lamp':
      return { openHour: 0, closeHour: 24 };
    default:
      return { openHour: 8, closeHour: 22 };
  }
}

export function getBuildingOperatingHours(
  b: PlacedBuilding,
  def?: BuildingDefinition,
): { openHour: number; closeHour: number } {
  const fallback = getDefaultOperatingHours(b.defId, def);
  const openHour =
    b.openHour !== undefined && Number.isFinite(b.openHour)
      ? Math.max(0, Math.min(23, Math.floor(b.openHour)))
      : fallback.openHour;
  const closeHour =
    b.closeHour !== undefined && Number.isFinite(b.closeHour)
      ? Math.max(0, Math.min(24, Math.floor(b.closeHour)))
      : fallback.closeHour;
  return { openHour, closeHour };
}

export function isWithinOperatingHours(hour: number, openHour: number, closeHour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  const open = Math.max(0, Math.min(23, Math.floor(openHour)));
  const close = Math.max(0, Math.min(24, Math.floor(closeHour)));
  if ((open === 0 && close === 24) || open === close) return true;
  if (close > open) {
    return h >= open && h < close;
  }
  return h >= open || h < close;
}

export function isBuildingOperatingNow(
  b: PlacedBuilding,
  hour: number,
  def?: BuildingDefinition,
): boolean {
  const d = def ?? BUILDING_MAP.get(b.defId);
  if (!d) return false;
  if (d.category === 'infrastructure' && d.id !== 'monorail_station') return true;
  if (d.category === 'decor' && d.id !== 'firework_plaza') return true;
  const { openHour, closeHour } = getBuildingOperatingHours(b, d);
  return isWithinOperatingHours(hour, openHour, closeHour);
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
    set({ selectedBuildingUid: bUid, selectedStaffId: bUid ? null : get().selectedStaffId });
  },

  selectStaffMember: (id) => {
    if (id) soundEngine.playClick();
    set({ selectedStaffId: id, selectedBuildingUid: id ? null : get().selectedBuildingUid });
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
    set({ cameraMode: mode, rideCameraUid: null });
  },
  setRideCameraUid: (uidVal) => {
    soundEngine.playClick();
    set((s) => ({
      rideCameraUid: uidVal,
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

  isPlacementValid: (defId, x, z, scale, ignoreUid, rotation = 0) => {
    const def = BUILDING_MAP.get(defId);
    if (!def) return false;
    const state = get();
    const hw = Math.max(0.4, (def.size[0] * scale) / 2 - 0.35);
    const hd = Math.max(0.4, (def.size[1] * scale) / 2 - 0.35);

    const corners = getObbCorners(x, z, hw, hd, rotation);
    // Special allowance for parking_lot near gate z <= 56
    const inParkingSouth =
      defId === 'parking_lot' &&
      corners.every(([cx, cz]) => cx >= -39 && cx <= 39 && cz >= 36 && cz <= 57);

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
    const utils = computeUtilities(nextBuildings);
    const nextXp = state.xp + Math.round(def.cost / 25);
    const nextLevel = getLevelFromXp(nextXp);

    soundEngine.playBuild();
    set({
      money: state.money - def.cost,
      xp: nextXp,
      level: nextLevel,
      buildings: nextBuildings,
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
    return true;
  },

  fireStaff: (id) => {
    soundEngine.playClick();
    set((s) => ({
      staff: s.staff.filter((m) => m.id !== id),
      selectedStaffId: s.selectedStaffId === id ? null : s.selectedStaffId,
    }));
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
    return true;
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
  },

  tickSimulation: (dt) => {
    const state = get();
    if (state.gameSpeed === 0) return;
    const scaledDt = Math.min(dt, 0.1) * state.gameSpeed;

    // 1. Advance time of day smoothly (2x slower cycle = double real-time day length)
    let nextTime = liveTimeOfDay + scaledDt * 0.225;
    let nextDay = state.day;
    let rolledDay = false;
    if (nextTime >= 24) {
      nextTime -= 24;
      nextDay += 1;
      rolledDay = true;
    }
    liveTimeOfDay = nextTime;
    uiTimeCommitAcc += dt;

    const isLateNightCurfew = nextTime >= 22.5 || nextTime < 5.5;
    const isLodgingCheckInWindow = nextTime >= 20.5 || nextTime < 5.5;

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

    // Build spatial crowd density grid (4m cells) and agent neighbor buckets for Smart Guest AI
    const tileCrowd = new Map<string, number>();
    const agentBuckets = new Map<string, NpcVisitor[]>();
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      const gx = Math.round(n.x / GRID_SIZE);
      const gz = Math.round(n.z / GRID_SIZE);
      const key = `${gx},${gz}`;
      tileCrowd.set(key, (tileCrowd.get(key) ?? 0) + 1);
      if (n.state === 'walking' || n.state === 'entering' || n.state === 'leaving') {
        const bList = agentBuckets.get(key);
        if (bList) bList.push(n);
        else agentBuckets.set(key, [n]);
      }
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
        if ((n.state === 'riding' || n.state === 'resting') && n.seatIndex !== undefined) {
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

    const assignTargetWithRoute = (npc: NpcVisitor, pick: { x: number; z: number; buildingUid: string | null }) => {
      const wps = computePathWaypoints(npc.x, npc.z, pick.x, pick.z, state.paths, tileCrowd);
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

    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      const isMoving = npc.state === 'walking' || npc.state === 'entering' || npc.state === 'leaving';
      const isRushing =
        isMoving &&
        ((state.weather === 'rain' && npc.ageGroup !== 'senior') ||
          (npc.guestProfile === 'thrill_seeker' && npc.energy > 55 && npc.id % 3 === 0));
      npc.walkPhase += scaledDt * (isRushing ? 12.2 : isMoving ? 8.5 : 1.5);
      npc.hasUmbrella = state.weather === 'rain';
      if ((npc.decisionCooldown ?? 0) > 0) {
        npc.decisionCooldown = Math.max(0, (npc.decisionCooldown ?? 0) - scaledDt);
      }
      if ((npc.animTimer ?? 0) > 0) {
        npc.animTimer = Math.max(0, (npc.animTimer ?? 0) - scaledDt);
      }

      // Compute semantic CharacterAnimAction across all 12 skeletal animations
      let nextAnim: CharacterAnimAction = 'idle';
      if ((npc.animTimer ?? 0) > 0 && npc.animAction) {
        nextAnim = npc.animAction;
      } else if (npc.state === 'riding') {
        nextAnim = 'ride';
      } else if (npc.state === 'resting') {
        nextAnim = 'sit';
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
                if (targetDef.id === 'restaurant' || targetDef.id === 'cafe' || targetDef.id === 'ice_cream_stand') {
                  npc.state = 'eating';
                  npc.hunger = Math.max(0, npc.hunger - (targetDef.id === 'ice_cream_stand' ? 40 : 58));
                  npc.thirst = Math.max(0, npc.thirst - (targetDef.id === 'ice_cream_stand' ? 62 : 58));
                } else {
                  npc.state = 'shopping';
                }
                npc.stateTimer = Math.max(1.8, 3.4 - Math.min(1.2, restaurantStaffEff * 0.35));
                npc.seatIndex = undefined;
                serviceRevDelta += price;
                npc.satisfaction = Math.min(100, npc.satisfaction + (fairRatio <= 1.1 ? 9 : 4));
              }
            } else {
              npc.state = 'riding';
              npc.seatIndex = assignFreeSeat(targetB, targetDef);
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
          const step = Math.min(dist, npc.speed * scaledDt);
          npc.x += (dx / dist) * step;
          npc.z += (dz / dist) * step;
          npc.heading = Math.atan2(dx, dz);

          // Oriented building & water/fence avoidance so NPCs never clip through structures
          for (let bi = 0; bi < buildings.length; bi++) {
            const b = buildings[bi];
            if (b.uid === npc.targetBuildingUid) continue;
            if (b.defId === 'parking_lot' || b.defId === 'main_gate' || b.defId === 'park_bench') continue;
            const bDef = BUILDING_MAP.get(b.defId);
            if (!bDef) continue;
            const bhw = (bDef.size[0] * b.scale) * 0.48 + 0.35;
            const bhd = (bDef.size[1] * b.scale) * 0.48 + 0.35;
            const dxB = npc.x - b.x;
            const dzB = npc.z - b.z;
            const cosR = Math.cos(-b.rotation);
            const sinR = Math.sin(-b.rotation);
            const relX = dxB * cosR - dzB * sinR;
            const relZ = dxB * sinR + dzB * cosR;
            if (Math.abs(relX) < bhw && Math.abs(relZ) < bhd) {
              const pushX = bhw - Math.abs(relX);
              const pushZ = bhd - Math.abs(relZ);
              let lxPush = 0;
              let lzPush = 0;
              if (pushX < pushZ) lxPush = (relX >= 0 ? 1 : -1) * Math.min(pushX, 0.5);
              else lzPush = (relZ >= 0 ? 1 : -1) * Math.min(pushZ, 0.5);
              const invCos = Math.cos(b.rotation);
              const invSin = Math.sin(b.rotation);
              npc.x += lxPush * invCos - lzPush * invSin;
              npc.z += lxPush * invSin + lzPush * invCos;
            }
          }

          // Agent-to-agent separation so walking crowds don't overlap/stack
          const bKey = `${Math.round(npc.x / GRID_SIZE)},${Math.round(npc.z / GRID_SIZE)}`;
          const neighbors = agentBuckets.get(bKey);
          if (neighbors) {
            for (let ni = 0; ni < neighbors.length; ni++) {
              const other = neighbors[ni];
              if (other.id <= npc.id) continue;
              const ox = npc.x - other.x;
              const oz = npc.z - other.z;
              const d2 = ox * ox + oz * oz;
              if (d2 > 0.0001 && d2 < 0.48) {
                const d = Math.sqrt(d2);
                const push = (0.69 - d) * 0.32;
                const nx = (ox / d) * push;
                const nz = (oz / d) * push;
                npc.x += nx;
                npc.z += nz;
                other.x -= nx;
                other.z -= nz;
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
                npc.stateTimer = 3.5;
                npc.heading = targetB.rotation;
                npc.energy = Math.min(100, npc.energy + 35);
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
                targetDef.id === 'firework_plaza'
              ) {
                const curScenicOcc = occupantCount.get(targetB.uid) ?? 0;
                if (curScenicOcc >= getScenicCap(targetDef.id) || (isLateNightCurfew && targetDef.id !== 'firework_plaza')) {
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
                        if (targetDef.id === 'restaurant' || targetDef.id === 'cafe' || targetDef.id === 'ice_cream_stand') {
                          npc.state = 'eating';
                          npc.hunger = Math.max(0, npc.hunger - (targetDef.id === 'ice_cream_stand' ? 40 : 58));
                          npc.thirst = Math.max(0, npc.thirst - (targetDef.id === 'ice_cream_stand' ? 62 : 58));
                        } else {
                          npc.state = 'shopping';
                        }
                        npc.stateTimer = Math.max(1.8, 3.4 - Math.min(1.2, restaurantStaffEff * 0.35));
                        npc.seatIndex = undefined;
                        serviceRevDelta += price;
                        npc.satisfaction = Math.min(100, npc.satisfaction + 8);
                      }
                    } else {
                      npc.state = 'riding';
                      npc.seatIndex = assignFreeSeat(targetB, targetDef);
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
          npc.targetBuildingUid = null;
          npc.seatIndex = undefined;
          if (wokeFromLodging) {
            npc.lodgingCheckedIn = false;
            npc.energy = 100;
            npc.cash = Math.max(npc.cash, 95 + (npc.id % 65));
          }

          if (!wokeFromLodging && (npc.cash < 8 || npc.energy < 10)) {
            npc.state = 'leaving';
            if (prevSat < 48) {
              npc.animAction = 'disappointed';
              npc.animTimer = 2.0;
            }
            assignTargetWithRoute(npc, { x: 0, z: 44, buildingUid: null });
          } else {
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
      const wps = computePathWaypoints(m.x ?? 0, m.z ?? 24, tx, tz, state.paths);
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
      const baseSpeed = (2.6 + (m.skill / 100) * 1.1) * Math.max(0.75, m.efficiency);
      const isChasingThief =
        (m.role === 'police' || m.role === 'security') &&
        nextPickpockets.some((t) => t.status !== 'arrested' && (m.role === 'police' || Math.hypot(t.x - (m.x ?? 0), t.z - (m.z ?? 0)) < 14));
      const speed =
        m.role === 'clown'
          ? baseSpeed * 1.38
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
              m.waypoints = undefined;
              m.targetX = bestThief.x;
              m.targetZ = bestThief.z;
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
        m.walkPhase = (m.walkPhase ?? 0) + scaledDt * 6.5;
        if ((m.workTimer ?? 0) <= 0) {
          if (m.role === 'janitor' && m.targetUid) {
            cleanedLitterIds.add(m.targetUid);
          } else if (m.role === 'technician' && m.targetUid) {
            repairedBuildings.set(m.targetUid, 22 * m.efficiency);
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
        const step = Math.min(dist, speed * scaledDt);
        m.x += (dx / dist) * step;
        m.z += (dz / dist) * step;
        m.heading = Math.atan2(dx, dz);
        m.walkPhase = (m.walkPhase ?? 0) + scaledDt * (m.role === 'clown' ? 11.5 : isChasingThief ? 13.0 : 9.5);
        m.taskState = 'moving';

        // Keep staff out of solid building cores
        for (let bi = 0; bi < buildings.length; bi++) {
          const b = buildings[bi];
          if (b.defId === 'parking_lot' || b.defId === 'main_gate' || b.defId === 'park_bench') continue;
          const bDef = BUILDING_MAP.get(b.defId);
          if (!bDef) continue;
          const bhw = (bDef.size[0] * b.scale) * 0.48 + 0.3;
          const bhd = (bDef.size[1] * b.scale) * 0.48 + 0.3;
          const relX = m.x - b.x;
          const relZ = m.z - b.z;
          if (Math.abs(relX) < bhw && Math.abs(relZ) < bhd) {
            if (bhw - Math.abs(relX) < bhd - Math.abs(relZ)) {
              m.x += (relX >= 0 ? 1 : -1) * 0.35;
            } else {
              m.z += (relZ >= 0 ? 1 : -1) * 0.35;
            }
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
          const booths = buildings.filter((b) => b.defId === 'ticket_booth' || b.defId === 'main_gate');
          const b = booths[si % Math.max(1, booths.length)];
          if (b) {
            const ep = frontEntrance(b);
            const dFromBooth = Math.hypot((m.x ?? 0) - ep.x, (m.z ?? 0) - ep.z);
            if (dFromBooth > 2.2) {
              routeStaffTo(m, ep.x + ((si % 2) * 2 - 1) * 1.4, ep.z, b.uid, 'Di chuyển tới Quầy vé');
            } else {
              m.taskState = 'working';
              m.workTimer = 3.2;
              m.heading = Math.PI * 0.1;
              m.currentTask = `Đang bán vé tại ${BUILDING_MAP.get(b.defId)?.name ?? 'Cổng chính'}`;
            }
          }
        } else if (m.role === 'lifeguard') {
          const pools = buildings.filter((b) => b.defId === 'water_park' || b.defId === 'swimming_pool' || b.defId === 'fountain');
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
          const dining = buildings.filter((b) => b.defId === 'restaurant' || b.defId === 'cafe' || b.defId === 'ice_cream_stand');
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
            routeStaffTo(m, ep.x, ep.z, pick.uid, 'Biểu diễn tung hứng & bong bóng');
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

        const tdx = thief.targetX - thief.x;
        const tdz = thief.targetZ - thief.z;
        const tDist = Math.hypot(tdx, tdz);
        if (tDist > 0.4) {
          const step = Math.min(tDist, effSpeed * scaledDt);
          thief.x += (tdx / tDist) * step;
          thief.z += (tdz / tDist) * step;
          thief.heading = Math.atan2(tdx, tdz);
          thief.walkPhase += scaledDt * (policeNear ? 12.5 : 9.2);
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

    // Auto-ignite any non-decor building whose condition dropped <= 22%
    if (nextFires.length < 3) {
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        if (b.condition > 22) continue;
        const d = BUILDING_MAP.get(b.defId);
        if (!d || d.category === 'decor' || d.isPath || d.id === 'parking_lot' || d.id === 'main_gate') continue;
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
            truck.x += (dx / dist) * step;
            truck.z += (dz / dist) * step;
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
          const dx = truck.targetX - truck.x;
          const dz = truck.targetZ - truck.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 1.0) {
            const step = Math.min(dist, 9.2 * scaledDt);
            truck.x += (dx / dist) * step;
            truck.z += (dz / dist) * step;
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

    // Trigger periodic Random Events (Pickpocket gang OR Fire/Explosion + Fire Truck)
    eventCooldown -= scaledDt;
    if (eventCooldown <= 0) {
      eventCooldown = 36 + Math.random() * 24;
      const canFire = buildings.some((b) => {
        const d = BUILDING_MAP.get(b.defId);
        return d && b.isOpen && (d.category === 'rides' || d.category === 'entertainment' || d.category === 'services' || d.id === 'power_generator');
      });
      const canPickpocket = npcs.length >= 10 && nextPickpockets.length === 0;
      const wantFire = lastRandomEventKind === 'pickpocket' ? canFire : !canPickpocket && canFire;

      if (wantFire && nextFires.length === 0) {
        lastRandomEventKind = 'fire';
        const fireCandidates = buildings.filter((b) => {
          const d = BUILDING_MAP.get(b.defId);
          return d && b.isOpen && (d.category === 'rides' || d.category === 'entertainment' || d.category === 'services' || d.id === 'power_generator');
        });
        if (fireCandidates.length > 0) {
          const b = fireCandidates[Math.floor(Math.random() * fireCandidates.length)];
          const def = BUILDING_MAP.get(b.defId)!;
          triggerFireOnBuilding(b, def, 'explosion');
        }
      } else if (canPickpocket) {
        lastRandomEventKind = 'pickpocket';
        const thiefCount = 2 + Math.floor(Math.random() * 3); // 2 to 4 pickpockets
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

    simAccumulator += scaledDt;

    // 3. Macro simulation update every 0.9s (NPC needs, spawns, building wear, quests, reputation)
    let shouldCommit =
      rolledDay ||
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

      // Remove NPCs that reached exit & orphan pets
      const activeNpcs = nextNpcs.filter((n) => !(n.state === 'leaving' && n.z > 40));
      const activeIds = new Set(activeNpcs.map((n) => n.id));
      nextPets = nextPets.filter((p) => activeIds.has(p.ownerId));

      // Update needs & mood
      let satSum = 0;
      for (const n of activeNpcs) {
        n.hunger = Math.min(100, n.hunger + 1.05);
        n.thirst = Math.min(100, n.thirst + 1.2);
        n.bladder = Math.min(100, n.bladder + 0.85);
        n.energy = Math.max(5, n.energy - 0.55);

        if (n.hunger > 75 || n.thirst > 75 || n.bladder > 80) {
          n.satisfaction = Math.max(10, n.satisfaction - 1.4);
        }
        if (state.weather === 'rain') {
          n.satisfaction = Math.max(15, n.satisfaction - 0.3);
        }

        n.mood = computeMood(n.satisfaction, n.energy);
        satSum += n.satisfaction;
      }

      // Compute efficiency-weighted staff effects across ALL 9 staff roles
      const sumRoleEff = (role: StaffRole) =>
        state.staff.filter((s) => s.role === role).reduce((acc, m) => acc + m.efficiency, 0);

      const janitorEff = sumRoleEff('janitor');
      const securityEff = sumRoleEff('security');
      const policeEff = sumRoleEff('police');
      const clownEff = sumRoleEff('clown');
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

      const hasWaterAttraction = nextBuildings.some((b) => b.defId === 'water_park' || b.defId === 'swimming_pool');
      const lifeguardBonus = hasWaterAttraction ? Math.min(6, lifeguardEff * 3) : 0;

      const avgNpcSat = activeNpcs.length > 0 ? satSum / activeNpcs.length : 75;
      const staffBonus = Math.min(
        24,
        janitorEff * 2.2 + securityEff * 1.6 + policeEff * 2.1 + clownEff * 2.6 + managerEff * 2.8 + restaurantEff * 1.4 + lifeguardBonus,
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
              Math.min(8, securityEff * 1.3 + policeEff * 2.0 + clownEff * 1.2 + lifeguardBonus * 0.5) +
              eventRepDelta,
          ),
        ),
      );

      // Building wear, passive tech upkeep, active guests & queue sync
      const repairPower = techEff * 1.15 + managerEff * 0.45;
      buildingsDirty = true;
      nextBuildings = nextBuildings.map((b) => {
        const def = BUILDING_MAP.get(b.defId);
        const qCount = queueList.get(b.uid)?.length ?? 0;
        const occCount = occupantCount.get(b.uid) ?? 0;
        if (!def || def.category === 'decor' || def.isPath) {
          return b.queueCount === qCount && (b.activeGuests ?? 0) === occCount
            ? b
            : { ...b, queueCount: qCount, activeGuests: occCount };
        }
        const wear = b.isOpen ? (def.category === 'rides' ? 0.36 : 0.12) : 0.02;
        const cond = Math.max(10, Math.min(100, b.condition - wear + repairPower * 0.28));
        return {
          ...b,
          condition: Number(cond.toFixed(1)),
          queueCount: qCount,
          activeGuests: occCount,
        };
      });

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

      const isDaySpawn = nextTime >= 6.0 && nextTime < 21.5;
      const isNightVenueSpawn =
        (nextTime >= 21.5 || nextTime < 0.5) && nightActiveAttractions.length > 0 && activeNpcs.length < nightTargetCap;
      const allowedBatch = isDaySpawn ? spawnBatch : 1;

      if (activeNpcs.length < targetPop && (isDaySpawn || isNightVenueSpawn)) {
        for (let s = 0; s < allowedBatch && activeNpcs.length < (isDaySpawn ? targetPop : nightTargetCap); s++) {
          const id = nextNpcId++;
          const newcomer = createNpcVisitor(id, {
            x: (Math.random() - 0.5) * 4,
            z: 42 + Math.random() * 4,
            targetX: (Math.random() - 0.5) * 3,
            targetZ: 34,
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
        npcs: nextNpcs,
        pets: nextPets,
        nextNpcId,
        nextPetId,
        todayEconomy: { ...nextToday, visitors: nextNpcs.length, satisfaction: nextSatisfaction },
        economyHistory: nextHistory,
        quests: nextQuests,
        achievements: nextAchievements,
        notifications: extraNotifs,
      });
      if (rolledDay) {
        get().saveGame(AUTO_SAVE_SLOT);
      }
    } else if (uiTimeCommitAcc >= 0.14) {
      uiTimeCommitAcc = 0;
      set({ timeOfDay: nextTime });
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
    };
  },

  applySnapshot: (snap, label) => {
    try {
      if (!snap || !Array.isArray(snap.buildings) || !Array.isArray(snap.zones)) return false;
      const utils = computeUtilities(snap.buildings);
      liveTimeOfDay = snap.timeOfDay;
      simAccumulator = 0;
      uiTimeCommitAcc = 0;

      const restoredCount = Math.max(18, Math.min(80, Math.round(snap.reputation * 0.65)));
      const loadedNpcs: NpcVisitor[] = [];
      let nid = 200;
      for (let i = 0; i < restoredCount; i++) {
        loadedNpcs.push(createNpcVisitor(nid++));
      }
      const loadedPets = createInitialPets(loadedNpcs);

      soundEngine.playBuild();
      set({
        parkName: snap.parkName,
        money: snap.money,
        xp: snap.xp,
        level: snap.level,
        reputation: snap.reputation,
        satisfaction: snap.satisfaction ?? 78,
        day: snap.day,
        timeOfDay: snap.timeOfDay,
        weather: snap.weather,
        autoWeather: snap.autoWeather,
        parkTicketPrice: snap.parkTicketPrice,
        marketingBudget: snap.marketingBudget,
        buildings: snap.buildings,
        paths: snap.paths ?? [],
        staff: (snap.staff ?? []).map((m, idx) => hydrateStaffMember(m, idx)),
        litterSpots: [],
        pickpockets: [],
        fires: [],
        fireTrucks: [],
        firefighters: [],
        zones: snap.zones,
        npcs: loadedNpcs,
        pets: loadedPets,
        nextNpcId: nid,
        nextPetId: 200,
        economyHistory: snap.economyHistory ?? [],
        quests: snap.quests ?? INITIAL_QUESTS.map((q) => ({ ...q })),
        achievements: snap.achievements ?? INITIAL_ACHIEVEMENTS.map((a) => ({ ...a })),
        todayEconomy: createDefaultToday(snap.day),
        selectedBuildingUid: null,
        selectedStaffId: null,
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
      return true;
    } catch {
      return false;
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
    liveTimeOfDay = 9.5;
    simAccumulator = 0;
    uiTimeCommitAcc = 0;
    eventCooldown = 14;
    set({ ...buildInitialState() });
  },
}));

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
  kids_zone: 11,
  water_park: 12,
  swimming_pool: 12,
  maze_garden: 10,
  show_arena: 15,
  music_stage: 13,
  photo_studio: 4,
  monorail_station: 6,
  gazebo_pavilion: 3,
};

function getRideDuration(defId: string): number {
  switch (defId) {
    case 'roller_coaster':
    case 'ferris_wheel':
      return 11.5;
    case 'viking_pendulum':
      return 10.5;
    case 'pirate_ship':
    case 'drop_tower':
    case 'sky_propeller':
    case 'swing_wave':
    case 'water_park':
      return 9.5;
    case 'bumper_cars':
      return 9.0;
    case 'carousel':
    case 'kids_zone':
    case 'swimming_pool':
    case 'maze_garden':
    case 'show_arena':
    case 'music_stage':
      return 8.5;
    case 'monorail_station':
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
  const isEveningOrNight = timeOfDay >= 20.5 || timeOfDay < 5.5;
  const isCurfew = timeOfDay >= 22.5 || timeOfDay < 5.5;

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
  const isCurfew = timeOfDay >= 22.5 || timeOfDay < 5.5;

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
        (b.defId === 'restaurant' || b.defId === 'cafe' || b.defId === 'ice_cream_stand') &&
        b.uid !== excludeUid,
    );
    if (food.length > 0) {
      const pick = food[Math.floor(Math.random() * food.length)];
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
          b.defId === 'haunted_house' ||
          b.defId === 'restaurant' ||
          b.defId === 'cafe' ||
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
          d.id === 'swimming_pool' ||
          d.id === 'ice_cream_stand' ||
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
          d.id === 'show_arena' ||
          d.id === 'cinema_4d' ||
          d.id === 'music_stage' ||
          d.id === 'bumper_cars' ||
          d.id === 'monorail_station' ||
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
