import type { BodyBuildType, OutfitStyle, WearableAccessoryId } from '../data/cosmetics.ts';
export type { BodyBuildType, OutfitStyle, WearableAccessoryId } from '../data/cosmetics.ts';

export type BuildingCategory =
  | 'rides'
  | 'entertainment'
  | 'services'
  | 'infrastructure'
  | 'decor';

export type MaterialFinish = 'standard' | 'metallic' | 'matte' | 'glossy';

export type WeatherType = 'sunny' | 'cloudy' | 'rain' | 'fog';

export type DayPhase = 'dawn' | 'day' | 'sunset' | 'night';

export type CameraMode = 'orbit' | 'topdown' | 'cinematic' | 'firstperson';

export type ToolMode =
  | 'select'
  | 'build'
  | 'path'
  | 'move'
  | 'demolish'
  | 'paint';

export interface FollowCharacterTarget {
  kind: 'npc' | 'staff';
  id: number | string;
  mode: 'pov' | 'follow';
}

export interface AudioSettings {
  master: number; // 0..1
  ambience: number; // 0..1 (crowd chatter, park atmosphere)
  rides: number; // 0..1 (ride motors, water fountains, circus/stage)
  sirens: number; // 0..1 (fire truck sirens, fire hose, police events)
  ui: number; // 0..1 (button clicks, build, cash)
}

export type StaffRole =
  | 'ticket_seller'
  | 'janitor'
  | 'technician'
  | 'security'
  | 'police'
  | 'clown'
  | 'circus_clown'
  | 'vendor'
  | 'promoter'
  | 'lifeguard'
  | 'restaurant_staff'
  | 'manager';

export type StaffTaskState = 'working' | 'moving' | 'patrolling' | 'resting' | 'idle';

export type GuestProfile = 'child' | 'thrill_seeker' | 'family' | 'budget';

export type CrowdLevel = 'thoang' | 'binh_thuong' | 'dong' | 'qua_tai';

export type NpcState =
  | 'entering'
  | 'walking'
  | 'queuing'
  | 'riding'
  | 'eating'
  | 'shopping'
  | 'resting'
  | 'photo'
  | 'leaving';

export type NpcMood = 'thrilled' | 'happy' | 'neutral' | 'tired' | 'upset';

export interface BuildingDefinition {
  id: string;
  name: string;
  category: BuildingCategory;
  description: string;
  cost: number;
  maintenancePerDay: number;
  size: [number, number]; // width, depth in world meters (each grid cell = 4m)
  height: number;
  defaultColor: string;
  accentColor: string;
  ticketPrice: number; // default service/ride fee (0 for decor/infra)
  capacity: number; // max concurrent guests
  excitement: number; // 0-100
  powerUsage: number; // negative means generates power
  waterUsage: number; // negative means generates water
  attractiveness: number; // boost to park reputation
  unlockLevel: number;
  isPath?: boolean;
  isWater?: boolean;
  isUnique?: boolean;
  defaultOpenHour?: number;
  defaultCloseHour?: number;
}

export interface PlacedBuilding {
  uid: string;
  defId: string;
  x: number;
  z: number;
  rotation: number; // radians
  scale: number; // 0.7 to 1.5
  primaryColor: string;
  accentColor: string;
  materialFinish: MaterialFinish;
  level: number; // 1 to 3
  ticketPrice: number;
  condition: number; // 0 to 100
  totalRevenue: number;
  visitorsServed: number;
  queueCount: number;
  activeGuests?: number;
  maxQueueLimit?: number;
  openHour?: number;
  closeHour?: number;
  isOpen: boolean;
}

export interface PathNode {
  key: string; // `${gx},${gz}`
  gx: number;
  gz: number;
  x: number;
  z: number;
  style: 'stone' | 'brick' | 'wood';
}

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  salaryPerDay: number;
  skill: number; // 1-100
  efficiency: number; // 0.5-1.5
  hiredDay: number;
  assignedZoneId?: string; // 'all' or LandZone.id
  taskState?: StaffTaskState;
  currentTask?: string;
  x?: number;
  z?: number;
  targetX?: number;
  targetZ?: number;
  targetUid?: string | null;
  heading?: number;
  walkPhase?: number;
  workTimer?: number;
  skinColor?: number;
  hairColor?: number;
  promoMode?: 'flyer' | 'trick' | 'cheer';
  vendorStayTimer?: number;
  vendorSalesWindow?: number;
  assignedBuildingUid?: string | null;
  speechText?: string;
  speechExpiresAt?: number;
  lastSpeechAt?: number;
  animAction?: CharacterAnimAction;
  animTimer?: number;
  waypoints?: [number, number][];
}

export interface LitterSpot {
  id: string;
  x: number;
  z: number;
  variant: number;
}

export interface PickpocketThief {
  id: string;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  heading: number;
  speed: number;
  walkPhase: number;
  stolenCash: number;
  stealCooldown: number;
  lifeTimer: number;
  targetNpcId: number | null;
  status: 'sneaking' | 'fleeing' | 'arrested';
  arrestTimer?: number;
  waypoints?: [number, number][];
}

export interface FireIncident {
  id: string;
  buildingUid: string;
  buildingName: string;
  x: number;
  z: number;
  intensity: number; // 0..1 (1 = full blaze, 0 = extinguished)
  age: number; // seconds since ignition (used for initial explosion shockwave)
  extinguishing: boolean;
}

export interface FireTruckUnit {
  id: string;
  fireId: string;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  heading: number;
  wheelSpin: number;
  turretYaw: number;
  state: 'arriving' | 'spraying' | 'leaving';
  sprayingProgress: number;
  firePosX: number;
  firePosZ: number;
  waypoints?: [number, number][];
}

export interface FirefighterUnit {
  id: string;
  fireId: string;
  truckId: string;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  heading: number;
  walkPhase: number;
  state: 'running_in' | 'spraying' | 'returning';
  firePosX: number;
  firePosZ: number;
  waypoints?: [number, number][];
}

export interface ParkTramUnit {
  id: string;
  name: string;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  heading: number;
  wheelSpin: number;
  state: 'cruising' | 'boarding';
  stopTimer: number;
  routeIdx: number;
  passengerIds: number[];
  waypoints?: [number, number][];
}

export type ParadeTransportMode = 'march' | 'cavalry' | 'moto';

export type ParadeMemberRole =
  | 'commander_flag'
  | 'police_escort'
  | 'drum_major'
  | 'flag_bearer'
  | 'drummer'
  | 'trumpeter'
  | 'float_cart';

export interface ParadeMarcherUnit {
  id: string;
  role: ParadeMemberRole;
  x: number;
  z: number;
  heading: number;
  walkPhase: number;
  color: number;
  accentColor: number;
}

export interface ParkParadeState {
  active: boolean;
  transportMode: ParadeTransportMode;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  heading: number;
  walkPhase: number;
  routeIdx: number;
  lifeTimer: number;
  waypoints?: [number, number][];
  members: ParadeMarcherUnit[];
}

export type AgeGroup = 'child' | 'teen' | 'adult' | 'senior';

export type GenderType = 'male' | 'female';

export type PetChoice = 'none' | 'corgi' | 'retriever' | 'poodle';

export type SocialGroup = 'solo' | 'family' | 'friends';

export type CharacterAnimAction =
  | 'walk'
  | 'run'
  | 'idle'
  | 'talk'
  | 'bow'
  | 'laugh'
  | 'sit'
  | 'lie'
  | 'sleep'
  | 'exhausted'
  | 'pain'
  | 'faint'
  | 'eat'
  | 'take_photo'
  | 'queue'
  | 'ride'
  | 'swim'
  | 'celebrate'
  | 'disappointed'
  | 'jump'
  | 'pickup';

export type HeldItemType =
  | 'none'
  | 'ice_cream'
  | 'drink'
  | 'camera'
  | 'gift_box'
  | 'coffee'
  | 'food_tray'
  | 'popcorn'
  | 'laser_gun';

export type NpcActionKind = 'sit' | 'lie' | 'sleep' | 'run' | 'jump' | 'hold_item' | 'pickup';

export type PetSpecies = 'corgi' | 'retriever' | 'poodle';

export interface LiveRoomConfig {
  coinsPerMinute: number;
  diamondsToGameCoins: number;
  diamondsToParkCash: number;
  welcomeCoins: number;
  maxLiveViewers: number;
}

export interface CustomGlbAvatar {
  id: string;
  name: string;
  gender: GenderType;
  url: string;
  sizeBytes: number;
  createdAt: number;
  price?: number;
  requirementNote?: string;
}

export interface LiveViewerProfile {
  viewerKey: string;
  displayName: string;
  gender: GenderType;
  ageGroup: AgeGroup;
  petSpecies: PetChoice;
  shirtColor: number;
  pantsColor: number;
  hairColor: number;
  hasHat: boolean;
  hatColor: number;
  skinColor?: number;
  bodyBuild?: BodyBuildType;
  outfitStyle?: OutfitStyle;
  wearableAccessories?: WearableAccessoryId[];
  ownedOutfits?: OutfitStyle[];
  ownedAccessories?: WearableAccessoryId[];
  customAvatarId?: string | null;
  customAvatarUrl?: string | null;
  ownedCustomAvatarIds?: string[];
  heldItem?: HeldItemType;
  coins: number;
  watchSeconds: number;
  watchEarnings: number;
  giftCoinsReceived: number;
  giftsDiamonds: number;
  source: 'tiktok' | 'web';
  joinedAt: number;
}

export interface LiveAttractionInfo {
  uid: string;
  defId: string;
  name: string;
  category: string;
  ticketPrice: number;
  isOpen: boolean;
  queueCount: number;
  capacity: number;
}

export interface LiveGiftCatalogItem {
  id: string;
  name: string;
  diamonds: number;
  icon: string;
}

export interface LiveFeedEvent {
  id: string;
  type: 'join' | 'chat' | 'gift' | 'ticket' | 'customize' | 'system';
  viewerKey: string;
  displayName: string;
  message: string;
  diamonds?: number;
  coinsDelta?: number;
  timestamp: number;
}

export interface TikTokLiveStatus {
  roomId: string;
  connected: boolean;
  connecting: boolean;
  uniqueId: string;
  tiktokRoomId?: string;
  viewerCount: number;
  activeGameViewers: number;
  error?: string;
}

export interface SyncWorldBuilding {
  uid: string;
  defId: string;
  x: number;
  z: number;
  rotation: number;
  scale: number;
  primaryColor: string;
  accentColor: string;
  materialFinish: MaterialFinish;
  level: number;
  ticketPrice: number;
  isOpen: boolean;
  queueCount: number;
}

export interface SyncWorldState {
  parkName: string;
  parkTicketPrice: number;
  weather: WeatherType;
  timeOfDay: number;
  buildings: SyncWorldBuilding[];
  paths: PathNode[];
}

export interface RemotePeerState {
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
  x: number;
  z: number;
  yaw: number;
  action: CharacterAnimAction;
  chatText?: string;
  chatExpiresAt?: number;
}

/**
 * Compact tuple sent when a peer enters client's Area of Interest (AOI):
 * [viewerKey, displayName, genderCode(0=male,1=female), ageCode(0..3), shirtColor, pantsColor, hairColor, skinColor,
 *  bodyBuild, outfitStyle, hasHat(0|1), hatColor, customAvatarUrl, heldItem, petSpecies, x100, z100, yaw100, action, wearableCsv, chatText]
 */
export type PeerEnterTuple = [
  string,
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  BodyBuildType,
  OutfitStyle,
  number,
  number,
  string,
  HeldItemType,
  PetChoice,
  number,
  number,
  number,
  CharacterAnimAction,
  string,
  string,
];

/**
 * Compact delta tuple sent at ~10 Hz when a peer inside AOI moves/rotates/changes action:
 * [viewerKey, x100, z100, yaw100, action]
 */
export type PeerUpdateTuple = [string, number, number, number, CharacterAnimAction];

export interface SpatialSyncPacket {
  type: 'p:sync';
  e?: PeerEnterTuple[];
  u?: PeerUpdateTuple[];
  l?: string[];
  activeCount?: number;
}

export interface NpcVisitor {
  id: number;
  ageGroup: AgeGroup;
  gender?: GenderType;
  displayName?: string;
  tiktokUserId?: string;
  isLiveViewer?: boolean;
  joinTimestamp?: number;
  watchSeconds?: number;
  watchEarnings?: number;
  giftCoinsReceived?: number;
  totalGiftsValue?: number;
  lastChatText?: string;
  lastChatExpiresAt?: number;
  petSpecies?: PetChoice;
  customAvatarId?: string | null;
  customAvatarUrl?: string | null;
  ownedCustomAvatarIds?: string[];
  manualMoveDir?: { dx: number; dz: number; run?: boolean; expiresAt: number } | null;
  guestProfile?: GuestProfile;
  socialGroup?: SocialGroup;
  characterVariant?: number;
  animAction?: CharacterAnimAction;
  animTimer?: number;
  heldItem?: HeldItemType;
  runUntil?: number;
  accessoryType?: 'none' | 'backpack' | 'sunglasses' | 'camera' | 'sunhat';
  bodyBuild?: BodyBuildType;
  outfitStyle?: OutfitStyle;
  wearableAccessories?: WearableAccessoryId[];
  ownedOutfits?: OutfitStyle[];
  ownedAccessories?: WearableAccessoryId[];
  patience?: number; // 0-100
  thrillPreference?: number; // 0-100
  decisionCooldown?: number; // seconds before switching queue again
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  speed: number;
  heading: number;
  state: NpcState;
  mood: NpcMood;
  cash: number;
  satisfaction: number; // 0-100
  hunger: number; // 0-100 (100 = hungry)
  thirst: number; // 0-100
  energy: number; // 0-100 (0 = exhausted)
  bladder: number; // 0-100
  hygiene?: number; // 0-100 (0 = clean, 100 = needs wash/restroom)
  isFainted?: boolean;
  faintedReason?: 'energy' | 'living' | null;
  isYieldingVehicle?: boolean;
  favoriteCategory: BuildingCategory;
  targetBuildingUid: string | null;
  recentBuildingUids?: string[];
  seatIndex?: number;
  stateTimer: number;
  shirtColor: number;
  pantsColor: number;
  skinColor: number;
  hairColor: number;
  hasHat: boolean;
  hatColor: number;
  hasBalloon: boolean;
  balloonColor: number;
  walkPhase: number;
  hasUmbrella: boolean;
  lodgingCheckedIn?: boolean;
  ridingTramId?: string | null;
  tramSeatIndex?: number;
  waypoints?: [number, number][];
}

export interface NpcPet {
  id: number;
  ownerId: number;
  species: PetSpecies;
  coatColor: number;
  earColor: number;
  collarColor: number;
  x: number;
  z: number;
  heading: number;
  walkPhase: number;
  tailPhase: number;
  scale: number;
}

export interface DailyEconomyRecord {
  day: number;
  ticketRevenue: number;
  rideRevenue: number;
  serviceRevenue: number;
  staffCost: number;
  utilityCost: number;
  maintenanceCost: number;
  marketingCost: number;
  constructionCost: number;
  netProfit: number;
  visitors: number;
  satisfaction: number;
}

export interface QuestItem {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  rewardCash: number;
  rewardXp: number;
  completed: boolean;
  claimed: boolean;
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  unlockedDay?: number;
}

export interface ParkNotification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning';
  timestamp: number;
  focusX?: number;
  focusZ?: number;
}

export interface LandZone {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cost: number;
  unlocked: boolean;
}

export interface UndoAction {
  type: 'place' | 'remove' | 'modify' | 'path_add' | 'path_remove';
  building?: PlacedBuilding;
  previousBuilding?: PlacedBuilding;
  pathNode?: PathNode;
  moneyDelta?: number; // net money change caused by original action (negative if spent, positive if refunded)
  constructionCostDelta?: number; // constructionCost change caused by original action
}

export type GraphicsQuality = 'cinematic_ultra' | 'ultra' | 'high' | 'medium';

export type HeatmapMode = 'none' | 'excitement' | 'crowd' | 'revenue';

export interface ParkSnapshot {
  version: number;
  savedAt: string;
  slotName: string;
  parkName: string;
  money: number;
  xp: number;
  level: number;
  reputation: number;
  satisfaction?: number;
  day: number;
  timeOfDay: number; // 0..24
  weather: WeatherType;
  autoWeather: boolean;
  parkTicketPrice: number;
  marketingBudget: number;
  buildings: PlacedBuilding[];
  paths: PathNode[];
  staff: StaffMember[];
  zones: LandZone[];
  economyHistory: DailyEconomyRecord[];
  quests: QuestItem[];
  achievements: AchievementItem[];
  cosmeticPrices?: Record<string, number>;
}
