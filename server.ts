import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { ControlEvent, TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ACCESSORY_CATALOG,
  BODY_BUILD_PRESETS,
  BodyBuildType,
  DEFAULT_COSMETIC_PRICES,
  normalizeCosmeticPrices,
  OUTFIT_CATALOG,
  OutfitStyle,
  SKIN_TONE_PRESETS,
  WearableAccessoryId,
} from './src/data/cosmetics.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Math.max(1, Number(process.env.PORT) || 3000);

type GenderType = 'male' | 'female';
type AgeGroup = 'child' | 'teen' | 'adult' | 'senior';
type PetChoice = 'none' | 'corgi' | 'retriever' | 'poodle';
type HeldItemType = 'none' | 'ice_cream' | 'drink' | 'camera' | 'gift_box';

interface LiveRoomConfig {
  coinsPerMinute: number;
  diamondsToGameCoins: number;
  diamondsToParkCash: number;
  welcomeCoins: number;
  maxLiveViewers: number;
}

interface CustomGlbAvatar {
  id: string;
  name: string;
  gender: GenderType;
  url: string;
  sizeBytes: number;
  createdAt: number;
  price?: number;
  requirementNote?: string;
}

interface ServerViewer {
  viewerKey: string;
  displayName: string;
  gender: GenderType;
  ageGroup: AgeGroup;
  petSpecies: PetChoice;
  shirtColor: number;
  pantsColor: number;
  hairColor: number;
  skinColor?: number;
  bodyBuild: BodyBuildType;
  outfitStyle: OutfitStyle;
  wearableAccessories: WearableAccessoryId[];
  ownedOutfits: OutfitStyle[];
  ownedAccessories: WearableAccessoryId[];
  hasHat: boolean;
  hatColor: number;
  customAvatarId: string | null;
  customAvatarUrl: string | null;
  ownedCustomAvatarIds: string[];
  heldItem: HeldItemType;
  coins: number;
  coinFraction: number;
  watchSeconds: number;
  watchEarnings: number;
  giftCoinsReceived: number;
  giftsDiamonds: number;
  source: 'tiktok' | 'web';
  joinedAt: number;
  lastSeenAt: number;
}

interface ServerAttraction {
  uid: string;
  defId: string;
  name: string;
  category: string;
  ticketPrice: number;
  isOpen: boolean;
  queueCount: number;
  capacity: number;
}

interface LiveEventItem {
  id: string;
  type: 'join' | 'chat' | 'gift' | 'ticket' | 'customize' | 'system';
  viewerKey: string;
  displayName: string;
  message: string;
  diamonds?: number;
  coinsDelta?: number;
  timestamp: number;
}

interface TikTokConnState {
  connected: boolean;
  connecting: boolean;
  uniqueId: string;
  roomId?: string;
  viewerCount: number;
  error?: string;
  client: TikTokLiveConnection | null;
}

interface RoomState {
  roomId: string;
  hostToken: string;
  hostSockets: Set<WebSocket>;
  viewerSockets: Map<WebSocket, string>;
  viewers: Map<string, ServerViewer>;
  attractions: ServerAttraction[];
  customAvatars: CustomGlbAvatar[];
  parkTicketPrice: number;
  config: LiveRoomConfig;
  cosmeticPrices: Record<string, number>;
  recentEvents: LiveEventItem[];
  tiktok: TikTokConnState;
}

const GIFT_CATALOG = [
  { id: 'rose', name: 'Hoa hồng', diamonds: 1, icon: '🌹' },
  { id: 'heart', name: 'Thả tim', diamonds: 5, icon: '💖' },
  { id: 'icecream', name: 'Que kem', diamonds: 10, icon: '🍦' },
  { id: 'perfume', name: 'Nước hoa', diamonds: 20, icon: '✨' },
  { id: 'firework', name: 'Pháo hoa', diamonds: 99, icon: '🎆' },
  { id: 'castle', name: 'Lâu đài', diamonds: 500, icon: '🏰' },
  { id: 'lion', name: 'Sư tử vàng', diamonds: 2999, icon: '🦁' },
];

const SHIRT_COLOR_MAP: Record<string, number> = {
  do: 0xef4444,
  red: 0xef4444,
  xanh: 0x3b82f6,
  blue: 0x3b82f6,
  la: 0x22c55e,
  green: 0x22c55e,
  vang: 0xfacc15,
  yellow: 0xfacc15,
  tim: 0xa855f7,
  purple: 0xa855f7,
  hong: 0xec4899,
  pink: 0xec4899,
  cam: 0xf97316,
  orange: 0xf97316,
  trang: 0xf8fafc,
  white: 0xf8fafc,
  den: 0x1e293b,
  black: 0x1e293b,
};

const DEFAULT_SHIRTS = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6, 0x06b6d4];
const DEFAULT_PANTS = [0x1e293b, 0x334155, 0x1e3a8a, 0x3f3f46, 0x475569];
const DEFAULT_HAIRS = [0x0f172a, 0x451a03, 0x78350f, 0xd97706, 0x57534e];

const rooms = new Map<string, RoomState>();
const AVATAR_STORAGE_DIR = path.resolve(__dirname, '.custom-avatars');
const AVATAR_META_PATH = path.join(AVATAR_STORAGE_DIR, 'avatars-meta.json');
const MAX_GLB_BYTES = 12 * 1024 * 1024;
const MAX_AVATARS_PER_ROOM = 15;

function ensureAvatarStorageDir() {
  if (!fs.existsSync(AVATAR_STORAGE_DIR)) {
    fs.mkdirSync(AVATAR_STORAGE_DIR, { recursive: true });
  }
}

function loadPersistedAvatars(): Record<string, CustomGlbAvatar[]> {
  try {
    ensureAvatarStorageDir();
    if (!fs.existsSync(AVATAR_META_PATH)) return {};
    const parsed = JSON.parse(fs.readFileSync(AVATAR_META_PATH, 'utf8')) as Record<string, CustomGlbAvatar[]>;
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: Record<string, CustomGlbAvatar[]> = {};
    for (const [rid, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      cleaned[rid] = list.filter((item) => {
        if (!item || typeof item.id !== 'string' || !/^av_[a-f0-9]{16}$/.test(item.id)) return false;
        const fpath = path.resolve(AVATAR_STORAGE_DIR, `${item.id}.glb`);
        return fpath.startsWith(AVATAR_STORAGE_DIR + path.sep) && fs.existsSync(fpath);
      });
    }
    return cleaned;
  } catch {
    return {};
  }
}

const persistedAvatarsByRoom = loadPersistedAvatars();

function savePersistedAvatars(roomId: string, list: CustomGlbAvatar[]) {
  try {
    ensureAvatarStorageDir();
    persistedAvatarsByRoom[roomId] = list;
    fs.writeFileSync(AVATAR_META_PATH, JSON.stringify(persistedAvatarsByRoom, null, 2), 'utf8');
  } catch {
    // Ignore disk persistence warning
  }
}

function isValidGlbBuffer(buf: Buffer): boolean {
  if (!Buffer.isBuffer(buf) || buf.length < 12 || buf.length > MAX_GLB_BYTES) return false;
  // GLB header: magic 'glTF' (0x46546c67 LE) and version 2
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const declaredLen = buf.readUInt32LE(8);
  return magic === 0x46546c67 && version === 2 && declaredLen <= buf.length + 16;
}

function normalizeRoomId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
  return s.length >= 3 && s.length <= 32 ? s : 'park-live';
}

function sanitizeDisplayName(raw: unknown, fallback = 'Khách TikTok'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 28);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 80);
}

function normalizeViewerKey(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._-]/g, '').slice(0, 48);
  if (cleaned.length > 0) return cleaned;
  return `viewer_${crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10)}`;
}

function normalizeTikTokUniqueId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  const urlMatch = cleaned.match(/tiktok\.com\/@([a-zA-Z0-9._]{1,64})/i);
  if (urlMatch) cleaned = urlMatch[1];
  cleaned = cleaned.replace(/^@+/, '');
  if (!/^[a-zA-Z0-9._]{1,64}$/.test(cleaned)) return null;
  return cleaned;
}

function foldVietnamese(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function clampColor(val: unknown, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.min(0xffffff, Math.floor(val)));
  }
  return fallback;
}

function safeTokenEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function getOrCreateRoom(roomIdRaw: unknown): RoomState {
  const roomId = normalizeRoomId(roomIdRaw);
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      hostToken: crypto.randomBytes(24).toString('hex'),
      hostSockets: new Set(),
      viewerSockets: new Map(),
      viewers: new Map(),
      attractions: [],
      customAvatars: [...(persistedAvatarsByRoom[roomId] || [])],
      parkTicketPrice: 25,
      config: {
        coinsPerMinute: 30,
        diamondsToGameCoins: 50,
        diamondsToParkCash: 25,
        welcomeCoins: 100,
        maxLiveViewers: 60,
      },
      cosmeticPrices: { ...DEFAULT_COSMETIC_PRICES },
      recentEvents: [],
      tiktok: {
        connected: false,
        connecting: false,
        uniqueId: '',
        viewerCount: 0,
        client: null,
      },
    };
    rooms.set(roomId, room);
  }
  return room;
}

const VALID_BODY_BUILDS = new Set<BodyBuildType>(Object.keys(BODY_BUILD_PRESETS) as BodyBuildType[]);
const VALID_OUTFITS = new Set<OutfitStyle>(OUTFIT_CATALOG.map((o) => o.id as OutfitStyle));
const VALID_ACCESSORIES = new Set<WearableAccessoryId>(
  ACCESSORY_CATALOG.map((a) => a.id as WearableAccessoryId),
);

function serializeViewer(v: ServerViewer) {
  return {
    viewerKey: v.viewerKey,
    displayName: v.displayName,
    gender: v.gender,
    ageGroup: v.ageGroup,
    petSpecies: v.petSpecies,
    shirtColor: v.shirtColor,
    pantsColor: v.pantsColor,
    hairColor: v.hairColor,
    skinColor: v.skinColor,
    bodyBuild: v.bodyBuild,
    outfitStyle: v.outfitStyle,
    wearableAccessories: v.wearableAccessories,
    ownedOutfits: v.ownedOutfits,
    ownedAccessories: v.ownedAccessories,
    hasHat: v.hasHat,
    hatColor: v.hatColor,
    customAvatarId: v.customAvatarId,
    customAvatarUrl: v.customAvatarUrl,
    ownedCustomAvatarIds: v.ownedCustomAvatarIds,
    heldItem: v.heldItem,
    coins: Math.floor(v.coins),
    watchSeconds: v.watchSeconds,
    watchEarnings: Math.floor(v.watchEarnings),
    giftCoinsReceived: Math.floor(v.giftCoinsReceived),
    giftsDiamonds: v.giftsDiamonds,
    source: v.source,
    joinedAt: v.joinedAt,
  };
}

function serializeTikTokStatus(room: RoomState) {
  return {
    roomId: room.roomId,
    connected: room.tiktok.connected,
    connecting: room.tiktok.connecting,
    uniqueId: room.tiktok.uniqueId,
    tiktokRoomId: room.tiktok.roomId,
    viewerCount: room.tiktok.viewerCount,
    activeGameViewers: room.viewers.size,
    error: room.tiktok.error,
  };
}

function sendWs(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToHost(room: RoomState, payload: unknown) {
  const raw = JSON.stringify(payload);
  for (const ws of room.hostSockets) {
    if (ws.readyState === WebSocket.OPEN) ws.send(raw);
  }
}

function broadcastToRoom(room: RoomState, payload: unknown) {
  const raw = JSON.stringify(payload);
  for (const ws of room.hostSockets) {
    if (ws.readyState === WebSocket.OPEN) ws.send(raw);
  }
  for (const ws of room.viewerSockets.keys()) {
    if (ws.readyState === WebSocket.OPEN) ws.send(raw);
  }
}

function pushRoomEvent(room: RoomState, item: Omit<LiveEventItem, 'id' | 'timestamp'>) {
  const ev: LiveEventItem = {
    ...item,
    id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
  };
  room.recentEvents.unshift(ev);
  if (room.recentEvents.length > 30) room.recentEvents.length = 30;
  broadcastToHost(room, { type: 'live:event', event: ev });
}

function resolveApprovedCustomAvatar(
  room: RoomState,
  requestedId: unknown,
): { customAvatarId: string | null; customAvatarUrl: string | null } {
  if (typeof requestedId !== 'string' || !requestedId.trim()) {
    return { customAvatarId: null, customAvatarUrl: null };
  }
  const found = room.customAvatars.find((a) => a.id === requestedId.trim());
  if (!found) {
    return { customAvatarId: null, customAvatarUrl: null };
  }
  return { customAvatarId: found.id, customAvatarUrl: found.url };
}

function upsertRoomViewer(
  room: RoomState,
  viewerKeyRaw: string,
  displayNameRaw: string,
  source: 'tiktok' | 'web',
  prefs?: Partial<
    Pick<
      ServerViewer,
      | 'gender'
      | 'ageGroup'
      | 'petSpecies'
      | 'shirtColor'
      | 'pantsColor'
      | 'hairColor'
      | 'skinColor'
      | 'bodyBuild'
      | 'hasHat'
      | 'hatColor'
      | 'customAvatarId'
    >
  >,
): { viewer: ServerViewer; created: boolean } {
  const viewerKey = normalizeViewerKey(viewerKeyRaw);
  const displayName = sanitizeDisplayName(displayNameRaw, `@${viewerKey}`);
  const existing = room.viewers.get(viewerKey);
  const now = Date.now();

  if (existing) {
    existing.displayName = displayName;
    existing.lastSeenAt = now;
    if (prefs) {
      if (prefs.gender === 'male' || prefs.gender === 'female') existing.gender = prefs.gender;
      if (prefs.ageGroup && ['child', 'teen', 'adult', 'senior'].includes(prefs.ageGroup)) existing.ageGroup = prefs.ageGroup;
      if (prefs.petSpecies && ['none', 'corgi', 'retriever', 'poodle'].includes(prefs.petSpecies)) existing.petSpecies = prefs.petSpecies;
      if (prefs.shirtColor !== undefined) existing.shirtColor = clampColor(prefs.shirtColor, existing.shirtColor);
      if (prefs.pantsColor !== undefined) existing.pantsColor = clampColor(prefs.pantsColor, existing.pantsColor);
      if (prefs.hairColor !== undefined) existing.hairColor = clampColor(prefs.hairColor, existing.hairColor);
      if (prefs.skinColor !== undefined) existing.skinColor = clampColor(prefs.skinColor, existing.skinColor ?? SKIN_TONE_PRESETS[1].color);
      if (prefs.bodyBuild && VALID_BODY_BUILDS.has(prefs.bodyBuild)) existing.bodyBuild = prefs.bodyBuild;
      if (prefs.hasHat !== undefined) existing.hasHat = Boolean(prefs.hasHat);
      if (prefs.hatColor !== undefined) existing.hatColor = clampColor(prefs.hatColor, existing.hatColor);
      if (prefs.customAvatarId !== undefined) {
        const resolved = resolveApprovedCustomAvatar(room, prefs.customAvatarId);
        existing.customAvatarId = resolved.customAvatarId;
        existing.customAvatarUrl = resolved.customAvatarUrl;
      }
    }
    return { viewer: existing, created: false };
  }

  // Enforce max viewers by evicting oldest inactive TikTok viewer if full
  if (room.viewers.size >= room.config.maxLiveViewers) {
    let oldestKey: string | null = null;
    let oldestSeen = Infinity;
    for (const [k, v] of room.viewers.entries()) {
      const hasSocket = Array.from(room.viewerSockets.values()).includes(k);
      if (!hasSocket && v.lastSeenAt < oldestSeen) {
        oldestSeen = v.lastSeenAt;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      room.viewers.delete(oldestKey);
      broadcastToHost(room, { type: 'viewer:remove', viewerKey: oldestKey });
    }
  }

  const seed = hashSeed(viewerKey);
  const ageGroups: AgeGroup[] = ['child', 'teen', 'adult', 'senior'];
  const resolvedAvatar = resolveApprovedCustomAvatar(room, prefs?.customAvatarId);
  const createdViewer: ServerViewer = {
    viewerKey,
    displayName,
    gender: prefs?.gender === 'female' || prefs?.gender === 'male' ? prefs.gender : seed % 2 === 0 ? 'male' : 'female',
    ageGroup: prefs?.ageGroup && ageGroups.includes(prefs.ageGroup) ? prefs.ageGroup : ageGroups[seed % 3 === 0 ? 1 : 2],
    petSpecies: prefs?.petSpecies && ['none', 'corgi', 'retriever', 'poodle'].includes(prefs.petSpecies) ? prefs.petSpecies : 'none',
    shirtColor: clampColor(prefs?.shirtColor, DEFAULT_SHIRTS[seed % DEFAULT_SHIRTS.length]),
    pantsColor: clampColor(prefs?.pantsColor, DEFAULT_PANTS[(seed >> 2) % DEFAULT_PANTS.length]),
    hairColor: clampColor(prefs?.hairColor, DEFAULT_HAIRS[(seed >> 3) % DEFAULT_HAIRS.length]),
    skinColor: prefs?.skinColor !== undefined ? clampColor(prefs.skinColor, SKIN_TONE_PRESETS[1].color) : SKIN_TONE_PRESETS[seed % 3].color,
    bodyBuild: prefs?.bodyBuild && VALID_BODY_BUILDS.has(prefs.bodyBuild) ? prefs.bodyBuild : 'normal',
    outfitStyle: 'casual',
    wearableAccessories: [],
    ownedOutfits: ['casual'],
    ownedAccessories: [],
    hasHat: prefs?.hasHat !== undefined ? Boolean(prefs.hasHat) : seed % 5 === 0,
    hatColor: clampColor(prefs?.hatColor, DEFAULT_SHIRTS[(seed + 2) % DEFAULT_SHIRTS.length]),
    customAvatarId: resolvedAvatar.customAvatarId,
    customAvatarUrl: resolvedAvatar.customAvatarUrl,
    ownedCustomAvatarIds: resolvedAvatar.customAvatarId ? [resolvedAvatar.customAvatarId] : [],
    heldItem: 'none',
    coins: room.config.welcomeCoins,
    coinFraction: 0,
    watchSeconds: 0,
    watchEarnings: 0,
    giftCoinsReceived: 0,
    giftsDiamonds: 0,
    source,
    joinedAt: now,
    lastSeenAt: now,
  };
  room.viewers.set(viewerKey, createdViewer);
  return { viewer: createdViewer, created: true };
}

function sendViewerStateToSockets(room: RoomState, viewer: ServerViewer) {
  const payload = JSON.stringify({ type: 'viewer:self', viewer: serializeViewer(viewer) });
  for (const [ws, vk] of room.viewerSockets.entries()) {
    if (vk === viewer.viewerKey && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function handleViewerBuyAttraction(
  room: RoomState,
  viewer: ServerViewer,
  buildingUid?: string,
  queryName?: string,
): { ok: boolean; attraction?: ServerAttraction; reason?: string } {
  let target: ServerAttraction | undefined;
  if (buildingUid) {
    target = room.attractions.find((a) => a.uid === buildingUid);
  } else if (queryName) {
    const q = foldVietnamese(queryName);
    target =
      room.attractions.find((a) => a.isOpen && foldVietnamese(a.name).includes(q)) ??
      room.attractions.find((a) => foldVietnamese(a.name).includes(q));
  } else {
    const open = room.attractions.filter((a) => a.isOpen && a.category !== 'infrastructure' && a.category !== 'decor');
    if (open.length > 0) target = open[Math.floor(Math.random() * open.length)];
  }

  if (!target) {
    return { ok: false, reason: 'Không tìm thấy trò chơi hoặc gian hàng phù hợp.' };
  }
  if (!target.isOpen) {
    return { ok: false, reason: `${target.name} hiện đang đóng cửa.` };
  }
  const price = Math.max(0, Math.round(target.ticketPrice || 0));
  if (viewer.coins < price) {
    return { ok: false, reason: `Bạn cần $${price} để mua vé ${target.name} (hiện có $${Math.floor(viewer.coins)}).` };
  }

  viewer.coins -= price;
  viewer.lastSeenAt = Date.now();

  const serialized = serializeViewer(viewer);
  broadcastToHost(room, {
    type: 'viewer:command',
    viewerKey: viewer.viewerKey,
    viewer: serialized,
    command: {
      kind: 'ride',
      buildingUid: target.uid,
      paidAmount: price,
    },
  });
  sendViewerStateToSockets(room, viewer);
  pushRoomEvent(room, {
    type: 'ticket',
    viewerKey: viewer.viewerKey,
    displayName: viewer.displayName,
    message: `Mua vé ${target.name} ($${price})`,
    coinsDelta: -price,
  });
  return { ok: true, attraction: target };
}

function handleGiftConversion(
  room: RoomState,
  viewer: ServerViewer,
  giftName: string,
  diamondsInput: number,
  sourceLabel: 'TikTok Live' | 'Quy đổi',
) {
  const diamonds = Math.max(1, Math.min(50000, Math.round(diamondsInput)));
  const gameCoinsEarned = Math.round(diamonds * room.config.diamondsToGameCoins);
  const parkCashEarned = Math.round(diamonds * room.config.diamondsToParkCash);

  viewer.coins += gameCoinsEarned;
  viewer.giftCoinsReceived += gameCoinsEarned;
  viewer.giftsDiamonds += diamonds;
  viewer.lastSeenAt = Date.now();

  const serialized = serializeViewer(viewer);
  broadcastToHost(room, {
    type: 'viewer:gift',
    viewerKey: viewer.viewerKey,
    viewer: serialized,
    giftName: sanitizeDisplayName(giftName, 'Quà tặng'),
    diamonds,
    gameCoinsEarned,
    parkCashEarned,
    sourceLabel,
  });
  sendViewerStateToSockets(room, viewer);
  pushRoomEvent(room, {
    type: 'gift',
    viewerKey: viewer.viewerKey,
    displayName: viewer.displayName,
    message: `Tặng ${giftName} (${diamonds}💎) → +$${gameCoinsEarned.toLocaleString()} tiền game`,
    diamonds,
    coinsDelta: gameCoinsEarned,
  });
}

function processTikTokChat(room: RoomState, viewer: ServerViewer, rawComment: string) {
  const text = sanitizeChatText(rawComment);
  if (!text) return;

  const folded = foldVietnamese(text);
  let customized = false;

  if (folded === '!nam' || folded === '!boy' || folded === '!male') {
    viewer.gender = 'male';
    customized = true;
  } else if (folded === '!nu' || folded === '!girl' || folded === '!female') {
    viewer.gender = 'female';
    customized = true;
  } else if (folded === '!tre' || folded === '!nho' || folded === '!kid') {
    viewer.ageGroup = 'child';
    customized = true;
  } else if (folded === '!teen' || folded === '!thieunien') {
    viewer.ageGroup = 'teen';
    customized = true;
  } else if (folded === '!lon' || folded === '!nguoilon') {
    viewer.ageGroup = 'adult';
    customized = true;
  } else if (folded === '!gia' || folded === '!caotuoi') {
    viewer.ageGroup = 'senior';
    customized = true;
  } else if (folded === '!mu') {
    viewer.hasHat = !viewer.hasHat;
    customized = true;
  } else if (folded.startsWith('!thucung') || folded.startsWith('!pet')) {
    const arg = folded.split(/\s+/)[1] || '';
    if (arg.includes('corgi')) viewer.petSpecies = 'corgi';
    else if (arg.includes('ret') || arg.includes('gold')) viewer.petSpecies = 'retriever';
    else if (arg.includes('pood')) viewer.petSpecies = 'poodle';
    else if (arg.includes('khong') || arg.includes('none') || arg.includes('tat')) viewer.petSpecies = 'none';
    else viewer.petSpecies = 'corgi';
    customized = true;
  } else if (folded.startsWith('!ao ')) {
    const colKey = folded.slice(4).trim();
    const hex = SHIRT_COLOR_MAP[colKey];
    if (hex !== undefined) {
      viewer.shirtColor = hex;
      customized = true;
    }
  } else if (folded.startsWith('!da ')) {
    const arg = folded.slice(4).trim();
    if (arg.includes('trang')) viewer.skinColor = SKIN_TONE_PRESETS[0].color;
    else if (arg.includes('vang')) viewer.skinColor = SKIN_TONE_PRESETS[1].color;
    else if (arg.includes('ngam')) viewer.skinColor = SKIN_TONE_PRESETS[2].color;
    else if (arg.includes('nau')) viewer.skinColor = SKIN_TONE_PRESETS[3].color;
    else if (arg.includes('den')) viewer.skinColor = SKIN_TONE_PRESETS[4].color;
    customized = true;
  } else if (folded.startsWith('!dang ')) {
    const arg = folded.slice(6).trim();
    if (arg.includes('map') || arg.includes('lun')) viewer.bodyBuild = 'chubby_short';
    else if (arg.includes('nho')) viewer.bodyBuild = 'petite';
    else if (arg.includes('can')) viewer.bodyBuild = 'normal';
    else if (arg.includes('gay')) viewer.bodyBuild = 'slim_tall';
    else if (arg.includes('to')) viewer.bodyBuild = 'tall_muscular';
    customized = true;
  } else if (folded.startsWith('!nhanvat') || folded.startsWith('!avatar')) {
    const arg = folded.replace(/^!(?:nhanvat|avatar)\s*/, '').trim();
    if (!arg || arg === 'macdinh' || arg === 'default' || arg === 'tat') {
      viewer.customAvatarId = null;
      viewer.customAvatarUrl = null;
      customized = true;
    } else if (room.customAvatars.length > 0) {
      const idxNum = Number(arg);
      const found =
        Number.isInteger(idxNum) && idxNum >= 1 && idxNum <= room.customAvatars.length
          ? room.customAvatars[idxNum - 1]
          : room.customAvatars.find((a) => foldVietnamese(a.name).includes(arg));
      if (found) {
        viewer.customAvatarId = found.id;
        viewer.customAvatarUrl = found.url;
        customized = true;
      }
    }
  }

  if (customized) {
    const serialized = serializeViewer(viewer);
    broadcastToHost(room, { type: 'viewer:upsert', viewer: serialized });
    sendViewerStateToSockets(room, viewer);
    pushRoomEvent(room, {
      type: 'customize',
      viewerKey: viewer.viewerKey,
      displayName: viewer.displayName,
      message: `Đổi ngoại hình (${text})`,
    });
    return;
  }

  // Movement commands in TikTok chat
  const moveMap: Record<string, [number, number, boolean]> = {
    '!len': [0, -1, false],
    '!w': [0, -1, false],
    '!xuong': [0, 1, false],
    '!s': [0, 1, false],
    '!trai': [-1, 0, false],
    '!a': [-1, 0, false],
    '!phai': [1, 0, false],
    '!d': [1, 0, false],
    '!chay': [0, -1, true],
  };
  if (moveMap[folded]) {
    const [dx, dz, run] = moveMap[folded];
    broadcastToHost(room, {
      type: 'viewer:move',
      viewerKey: viewer.viewerKey,
      dx,
      dz,
      run,
      durationMs: 1800,
    });
    return;
  }

  // Ride / buy ticket commands in TikTok chat
  if (folded.startsWith('!choi') || folded.startsWith('!di') || folded.startsWith('!muave')) {
    const arg = text.replace(/^!(?:choi|di|muave)\s*/i, '').trim();
    handleViewerBuyAttraction(room, viewer, undefined, arg || undefined);
    return;
  }

  // Emotes
  if (folded === '!chupanh' || folded === '!photo') {
    broadcastToHost(room, {
      type: 'viewer:command',
      viewerKey: viewer.viewerKey,
      viewer: serializeViewer(viewer),
      command: { kind: 'emote', emote: 'take_photo' },
    });
    return;
  }
  if (folded === '!cuoi' || folded === '!haha') {
    broadcastToHost(room, {
      type: 'viewer:command',
      viewerKey: viewer.viewerKey,
      viewer: serializeViewer(viewer),
      command: { kind: 'emote', emote: 'laugh' },
    });
    return;
  }
  if (folded === '!votay' || folded === '!nhay' || folded === '!yeu') {
    broadcastToHost(room, {
      type: 'viewer:command',
      viewerKey: viewer.viewerKey,
      viewer: serializeViewer(viewer),
      command: { kind: 'emote', emote: 'celebrate' },
    });
    return;
  }

  // Normal chat -> speech bubble above 3D character head
  const chatDisplay = text.startsWith('!noi ') ? text.slice(5).trim() : text;
  if (!chatDisplay) return;
  broadcastToHost(room, {
    type: 'viewer:command',
    viewerKey: viewer.viewerKey,
    viewer: serializeViewer(viewer),
    command: { kind: 'chat', text: chatDisplay },
  });
  pushRoomEvent(room, {
    type: 'chat',
    viewerKey: viewer.viewerKey,
    displayName: viewer.displayName,
    message: chatDisplay,
  });
}

async function disconnectTikTok(room: RoomState) {
  if (room.tiktok.client) {
    try {
      await room.tiktok.client.disconnect();
    } catch {
      // Ignore disconnect cleanup error
    }
    room.tiktok.client = null;
  }
  room.tiktok.connected = false;
  room.tiktok.connecting = false;
  broadcastToHost(room, { type: 'tiktok:status', status: serializeTikTokStatus(room) });
}

async function connectTikTok(room: RoomState, uniqueId: string) {
  await disconnectTikTok(room);
  room.tiktok.uniqueId = uniqueId;
  room.tiktok.connecting = true;
  room.tiktok.error = undefined;
  broadcastToHost(room, { type: 'tiktok:status', status: serializeTikTokStatus(room) });

  const eulerApiKey = process.env.EULER_SIGN_API_KEY?.trim();
  const client = new TikTokLiveConnection(uniqueId, {
    processInitialData: false,
    enableExtendedGiftInfo: true,
    fetchRoomInfoOnConnect: true,
    ...(eulerApiKey ? { signApiKey: eulerApiKey } : {}),
  });
  room.tiktok.client = client;

  client.on(WebcastEvent.MEMBER, (data) => {
    const uid = data.user?.displayId || data.user?.id || `tt_${Date.now()}`;
    const nick = data.user?.nickname || data.user?.displayId || 'Khán giả TikTok';
    const { viewer, created } = upsertRoomViewer(room, String(uid), nick, 'tiktok');
    broadcastToHost(room, { type: 'viewer:upsert', viewer: serializeViewer(viewer) });
    if (created) {
      pushRoomEvent(room, {
        type: 'join',
        viewerKey: viewer.viewerKey,
        displayName: viewer.displayName,
        message: 'Đã vào xem live & hóa thân thành khách tham quan!',
      });
    }
  });

  client.on(WebcastEvent.CHAT, (data) => {
    const uid = data.user?.displayId || data.user?.id || `tt_${Date.now()}`;
    const nick = data.user?.nickname || data.user?.displayId || 'Khán giả TikTok';
    const { viewer, created } = upsertRoomViewer(room, String(uid), nick, 'tiktok');
    if (created) {
      broadcastToHost(room, { type: 'viewer:upsert', viewer: serializeViewer(viewer) });
    }
    if (data.content) {
      processTikTokChat(room, viewer, data.content);
    }
  });

  client.on(WebcastEvent.GIFT, (data) => {
    const giftType = data.gift?.type;
    // Only settle streakable gifts once streak finishes (or immediately if non-streakable)
    if (giftType === 1 && !data.repeatEnd) return;
    const uid = data.user?.displayId || data.user?.id || `tt_${Date.now()}`;
    const nick = data.user?.nickname || data.user?.displayId || 'Khán giả TikTok';
    const { viewer } = upsertRoomViewer(room, String(uid), nick, 'tiktok');
    const unitDiamonds = Math.max(
      1,
      Number(data.gift?.diamondCount ?? data.extendedGiftInfo?.diamond_count ?? 1),
    );
    const totalDiamonds = unitDiamonds * Math.max(1, Number(data.repeatCount || 1));
    const giftName = data.gift?.name || data.extendedGiftInfo?.name || `Quà #${data.giftId}`;
    handleGiftConversion(room, viewer, giftName, totalDiamonds, 'TikTok Live');
  });

  client.on(WebcastEvent.LIKE, (data) => {
    const uid = data.user?.displayId || data.user?.id;
    if (!uid) return;
    const nick = data.user?.nickname || data.user?.displayId || 'Khán giả TikTok';
    const { viewer, created } = upsertRoomViewer(room, String(uid), nick, 'tiktok');
    const bonus = Math.min(10, Math.max(1, Math.floor((data.count || 1) / 3)));
    viewer.coins += bonus;
    if (created) {
      broadcastToHost(room, { type: 'viewer:upsert', viewer: serializeViewer(viewer) });
    } else {
      broadcastToHost(room, {
        type: 'viewer:balances',
        updates: [{ viewerKey: viewer.viewerKey, coins: Math.floor(viewer.coins), watchEarnings: Math.floor(viewer.watchEarnings) }],
      });
    }
  });

  client.on(WebcastEvent.ROOM_USER, (data) => {
    room.tiktok.viewerCount = Number(data.total || data.totalUser || 0);
    broadcastToHost(room, { type: 'tiktok:status', status: serializeTikTokStatus(room) });
  });

  client.on(ControlEvent.DISCONNECTED, () => {
    if (room.tiktok.client === client) {
      room.tiktok.connected = false;
      room.tiktok.connecting = false;
      broadcastToHost(room, { type: 'tiktok:status', status: serializeTikTokStatus(room) });
    }
  });

  client.on(ControlEvent.ERROR, (err) => {
    const msg = err?.exception instanceof Error ? err.exception.message : String(err?.info || 'Lỗi kết nối TikTok Live');
    room.tiktok.error = msg.slice(0, 160);
    broadcastToHost(room, { type: 'tiktok:status', status: serializeTikTokStatus(room) });
  });

  try {
    const state = await client.connect();
    room.tiktok.connected = true;
    room.tiktok.connecting = false;
    room.tiktok.roomId = state.roomId;
    room.tiktok.error = undefined;
    pushRoomEvent(room, {
      type: 'system',
      viewerKey: 'system',
      displayName: 'Hệ thống',
      message: `Đã kết nối phòng live @${uniqueId} (Room ${state.roomId})`,
    });
    broadcastToHost(room, { type: 'tiktok:status', status: serializeTikTokStatus(room) });
    return serializeTikTokStatus(room);
  } catch (err) {
    room.tiktok.connected = false;
    room.tiktok.connecting = false;
    room.tiktok.client = null;
    const rawMsg = err instanceof Error ? err.message : String(err);
    room.tiktok.error = rawMsg.includes('offline') || rawMsg.includes('not live')
      ? `@${uniqueId} hiện chưa phát trực tiếp (Offline). Phòng WebSocket khán giả vẫn hoạt động!`
      : `Không thể kết nối @${uniqueId}: ${rawMsg.slice(0, 120)}`;
    broadcastToHost(room, { type: 'tiktok:status', status: serializeTikTokStatus(room) });
    throw err;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/tiktok/status', (req, res) => {
    const room = getOrCreateRoom(req.query.roomId);
    res.json({
      status: serializeTikTokStatus(room),
      config: room.config,
      cosmeticPrices: room.cosmeticPrices,
      giftCatalog: GIFT_CATALOG,
      attractions: room.attractions,
      customAvatars: room.customAvatars,
    });
  });

  app.get('/api/custom-avatars/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^av_[a-f0-9]{16}\.glb$/.test(filename)) {
      res.status(400).json({ error: 'Tên tệp nhân vật không hợp lệ.' });
      return;
    }
    const filePath = path.resolve(AVATAR_STORAGE_DIR, filename);
    if (!filePath.startsWith(AVATAR_STORAGE_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Không tìm thấy mô hình nhân vật 3D.' });
      return;
    }
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  });

  app.post(
    '/api/custom-avatars/upload',
    express.raw({ type: ['model/gltf-binary', 'application/octet-stream'], limit: '12mb' }),
    (req, res) => {
      const room = getOrCreateRoom(req.headers['x-room-id'] ?? req.query.roomId);
      const token = String(req.headers['x-host-token'] || '');
      if (!token || !safeTokenEquals(token, room.hostToken)) {
        res.status(403).json({ error: 'Chỉ chủ phòng mới được phép thêm nhân vật 3D (.glb)!' });
        return;
      }
      if (room.customAvatars.length >= MAX_AVATARS_PER_ROOM) {
        res.status(400).json({ error: `Tối đa ${MAX_AVATARS_PER_ROOM} nhân vật 3D cho mỗi phòng.` });
        return;
      }
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || !isValidGlbBuffer(buf)) {
        res.status(400).json({ error: 'Tệp tải lên không phải định dạng .glb (glTF 2.0 nhị phân) hợp lệ hoặc vượt quá 12 MB.' });
        return;
      }
      let decodedName = 'Nhân vật 3D';
      try {
        const rawHdr = String(req.headers['x-avatar-name'] || '');
        if (rawHdr) decodedName = sanitizeDisplayName(decodeURIComponent(rawHdr), 'Nhân vật 3D');
      } catch {
        decodedName = 'Nhân vật 3D';
      }
      const gender: GenderType = String(req.headers['x-avatar-gender']) === 'female' ? 'female' : 'male';
      const rawPrice = Number(req.headers['x-avatar-price']);
      const price = Number.isFinite(rawPrice) ? Math.max(0, Math.min(1000000, Math.round(rawPrice))) : 0;
      let requirementNote = '';
      try {
        const rawReq = String(req.headers['x-avatar-requirement'] || '');
        if (rawReq) requirementNote = decodeURIComponent(rawReq).trim().slice(0, 48);
      } catch {
        requirementNote = '';
      }
      const id = `av_${crypto.randomBytes(8).toString('hex')}`;
      ensureAvatarStorageDir();
      const targetPath = path.resolve(AVATAR_STORAGE_DIR, `${id}.glb`);
      if (!targetPath.startsWith(AVATAR_STORAGE_DIR + path.sep)) {
        res.status(400).json({ error: 'Đường dẫn lưu trữ không hợp lệ.' });
        return;
      }
      fs.writeFileSync(targetPath, buf);

      const avatar: CustomGlbAvatar = {
        id,
        name: decodedName,
        gender,
        url: `/api/custom-avatars/${id}.glb`,
        sizeBytes: buf.length,
        createdAt: Date.now(),
        price,
        requirementNote,
      };
      room.customAvatars.push(avatar);
      savePersistedAvatars(room.roomId, room.customAvatars);
      broadcastToRoom(room, { type: 'room:custom_avatars', customAvatars: room.customAvatars });
      pushRoomEvent(room, {
        type: 'system',
        viewerKey: 'system',
        displayName: 'Chủ phòng',
        message: `Đã thêm nhân vật 3D mới "${avatar.name}" (${price > 0 ? `$${price}` : 'Miễn phí'})!`,
      });
      res.json({ ok: true, avatar, customAvatars: room.customAvatars });
    },
  );

  app.patch('/api/custom-avatars/:id', (req, res) => {
    const id = String(req.params.id || '');
    if (!/^av_[a-f0-9]{16}$/.test(id)) {
      res.status(400).json({ error: 'Mã nhân vật không hợp lệ.' });
      return;
    }
    const room = getOrCreateRoom(req.headers['x-room-id'] ?? req.query.roomId ?? req.body?.roomId);
    const token = String(req.headers['x-host-token'] || req.body?.hostToken || '');
    if (!token || !safeTokenEquals(token, room.hostToken)) {
      res.status(403).json({ error: 'Chỉ chủ phòng mới được phép sửa giá nhân vật 3D.' });
      return;
    }
    const avatar = room.customAvatars.find((a) => a.id === id);
    if (!avatar) {
      res.status(404).json({ error: 'Không tìm thấy nhân vật cần cập nhật.' });
      return;
    }
    if (typeof req.body?.price === 'number' && Number.isFinite(req.body.price)) {
      avatar.price = Math.max(0, Math.min(1000000, Math.round(req.body.price)));
    }
    if (typeof req.body?.requirementNote === 'string') {
      avatar.requirementNote = req.body.requirementNote.trim().slice(0, 48);
    }
    savePersistedAvatars(room.roomId, room.customAvatars);
    broadcastToRoom(room, { type: 'room:custom_avatars', customAvatars: room.customAvatars });
    res.json({ ok: true, avatar, customAvatars: room.customAvatars });
  });

  app.delete('/api/custom-avatars/:id', (req, res) => {
    const id = String(req.params.id || '');
    if (!/^av_[a-f0-9]{16}$/.test(id)) {
      res.status(400).json({ error: 'Mã nhân vật không hợp lệ.' });
      return;
    }
    const room = getOrCreateRoom(req.headers['x-room-id'] ?? req.query.roomId ?? req.body?.roomId);
    const token = String(req.headers['x-host-token'] || req.body?.hostToken || '');
    if (!token || !safeTokenEquals(token, room.hostToken)) {
      res.status(403).json({ error: 'Chỉ chủ phòng mới được phép xóa nhân vật 3D.' });
      return;
    }
    const idx = room.customAvatars.findIndex((a) => a.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Không tìm thấy nhân vật cần xóa.' });
      return;
    }
    room.customAvatars.splice(idx, 1);
    savePersistedAvatars(room.roomId, room.customAvatars);
    const targetPath = path.resolve(AVATAR_STORAGE_DIR, `${id}.glb`);
    if (targetPath.startsWith(AVATAR_STORAGE_DIR + path.sep) && fs.existsSync(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        // Ignore cleanup failure
      }
    }
    for (const v of room.viewers.values()) {
      if (v.customAvatarId === id) {
        v.customAvatarId = null;
        v.customAvatarUrl = null;
        broadcastToHost(room, { type: 'viewer:upsert', viewer: serializeViewer(v) });
        sendViewerStateToSockets(room, v);
      }
    }
    broadcastToRoom(room, { type: 'room:custom_avatars', customAvatars: room.customAvatars });
    res.json({ ok: true, customAvatars: room.customAvatars });
  });

  app.post('/api/tiktok/connect', async (req, res) => {
    const room = getOrCreateRoom(req.body?.roomId);
    const token = typeof req.body?.hostToken === 'string' ? req.body.hostToken : '';
    if (!token || !safeTokenEquals(token, room.hostToken)) {
      res.status(403).json({ error: 'Phiên chủ phòng không hợp lệ. Vui lòng tải lại bảng TikTok Live.' });
      return;
    }
    const uniqueId = normalizeTikTokUniqueId(req.body?.uniqueId);
    if (!uniqueId) {
      res.status(400).json({ error: 'Tên tài khoản TikTok không hợp lệ (chỉ gồm chữ, số, dấu chấm hoặc gạch dưới).' });
      return;
    }
    try {
      const status = await connectTikTok(room, uniqueId);
      res.json({ ok: true, status });
    } catch {
      res.status(409).json({ ok: false, error: room.tiktok.error || 'Kết nối thất bại', status: serializeTikTokStatus(room) });
    }
  });

  app.post('/api/tiktok/disconnect', async (req, res) => {
    const room = getOrCreateRoom(req.body?.roomId);
    const token = typeof req.body?.hostToken === 'string' ? req.body.hostToken : '';
    if (!token || !safeTokenEquals(token, room.hostToken)) {
      res.status(403).json({ error: 'Phiên chủ phòng không hợp lệ.' });
      return;
    }
    await disconnectTikTok(room);
    res.json({ ok: true, status: serializeTikTokStatus(room) });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 128 * 1024 });

  wss.on('connection', (ws) => {
    let boundRoom: RoomState | null = null;
    let role: 'host' | 'viewer' | null = null;
    let boundViewerKey: string | null = null;

    ws.on('message', (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawBuf.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      const type = String(msg.type || '');

      if (type === 'host:register') {
        const room = getOrCreateRoom(msg.roomId);
        // If no host is currently connected, rotate or issue fresh hostToken for this host session
        if (room.hostSockets.size === 0 && typeof msg.hostToken === 'string' && msg.hostToken.length >= 16) {
          // Accept reconnect if token matches, otherwise issue current room token if vacant
          if (!safeTokenEquals(msg.hostToken, room.hostToken)) {
            room.hostToken = crypto.randomBytes(24).toString('hex');
          }
        }
        boundRoom = room;
        role = 'host';
        room.hostSockets.add(ws);
        sendWs(ws, {
          type: 'host:registered',
          roomId: room.roomId,
          hostToken: room.hostToken,
          config: room.config,
          cosmeticPrices: room.cosmeticPrices,
          status: serializeTikTokStatus(room),
          viewers: Array.from(room.viewers.values()).map(serializeViewer),
          recentEvents: room.recentEvents,
          giftCatalog: GIFT_CATALOG,
          customAvatars: room.customAvatars,
        });
        return;
      }

      if (type === 'viewer:join') {
        const room = getOrCreateRoom(msg.roomId);
        boundRoom = room;
        role = 'viewer';
        const displayName = sanitizeDisplayName(msg.displayName, 'Khách Live');
        const requestedKey = typeof msg.viewerKey === 'string' && msg.viewerKey.trim()
          ? msg.viewerKey
          : displayName;
        const { viewer, created } = upsertRoomViewer(room, requestedKey, displayName, 'web', {
          gender: msg.gender === 'female' ? 'female' : 'male',
          ageGroup: (['child', 'teen', 'adult', 'senior'] as AgeGroup[]).includes(msg.ageGroup as AgeGroup)
            ? (msg.ageGroup as AgeGroup)
            : undefined,
          petSpecies: (['none', 'corgi', 'retriever', 'poodle'] as PetChoice[]).includes(msg.petSpecies as PetChoice)
            ? (msg.petSpecies as PetChoice)
            : undefined,
          shirtColor: typeof msg.shirtColor === 'number' ? msg.shirtColor : undefined,
          pantsColor: typeof msg.pantsColor === 'number' ? msg.pantsColor : undefined,
          hairColor: typeof msg.hairColor === 'number' ? msg.hairColor : undefined,
          skinColor: typeof msg.skinColor === 'number' ? msg.skinColor : undefined,
          bodyBuild: VALID_BODY_BUILDS.has(msg.bodyBuild as BodyBuildType)
            ? (msg.bodyBuild as BodyBuildType)
            : undefined,
          hasHat: typeof msg.hasHat === 'boolean' ? msg.hasHat : undefined,
          hatColor: typeof msg.hatColor === 'number' ? msg.hatColor : undefined,
          customAvatarId: msg.customAvatarId === null ? null : typeof msg.customAvatarId === 'string' ? msg.customAvatarId : undefined,
        });
        boundViewerKey = viewer.viewerKey;
        room.viewerSockets.set(ws, viewer.viewerKey);

        sendWs(ws, {
          type: 'viewer:welcome',
          roomId: room.roomId,
          viewer: serializeViewer(viewer),
          attractions: room.attractions,
          parkTicketPrice: room.parkTicketPrice,
          config: room.config,
          cosmeticPrices: room.cosmeticPrices,
          giftCatalog: GIFT_CATALOG,
          customAvatars: room.customAvatars,
          hostOnline: room.hostSockets.size > 0,
        });
        broadcastToHost(room, { type: 'viewer:upsert', viewer: serializeViewer(viewer) });
        if (created) {
          pushRoomEvent(room, {
            type: 'join',
            viewerKey: viewer.viewerKey,
            displayName: viewer.displayName,
            message: 'Đã vào công viên qua link điều khiển Live!',
          });
        }
        return;
      }

      if (!boundRoom) return;

      // Host-only mutations
      if (role === 'host') {
        const token = typeof msg.hostToken === 'string' ? msg.hostToken : '';
        if (!safeTokenEquals(token, boundRoom.hostToken)) return;

        if (type === 'host:sync_park') {
          const list = Array.isArray(msg.attractions) ? msg.attractions.slice(0, 120) : [];
          boundRoom.attractions = list
            .filter((a) => a && typeof a === 'object' && typeof a.uid === 'string' && typeof a.name === 'string')
            .map((a) => ({
              uid: String(a.uid).slice(0, 64),
              defId: String(a.defId || '').slice(0, 48),
              name: sanitizeDisplayName(a.name, 'Công trình'),
              category: String(a.category || 'rides').slice(0, 24),
              ticketPrice: Math.max(0, Math.min(5000, Math.round(Number(a.ticketPrice) || 0))),
              isOpen: Boolean(a.isOpen),
              queueCount: Math.max(0, Math.round(Number(a.queueCount) || 0)),
              capacity: Math.max(0, Math.round(Number(a.capacity) || 0)),
            }));
          if (typeof msg.parkTicketPrice === 'number' && Number.isFinite(msg.parkTicketPrice)) {
            boundRoom.parkTicketPrice = Math.max(0, Math.min(500, Math.round(msg.parkTicketPrice)));
          }
          const payload = JSON.stringify({
            type: 'park:attractions',
            attractions: boundRoom.attractions,
            parkTicketPrice: boundRoom.parkTicketPrice,
          });
          for (const vWs of boundRoom.viewerSockets.keys()) {
            if (vWs.readyState === WebSocket.OPEN) vWs.send(payload);
          }
        } else if (type === 'host:config' && msg.config && typeof msg.config === 'object') {
          const c = msg.config as Partial<LiveRoomConfig>;
          if (typeof c.coinsPerMinute === 'number' && Number.isFinite(c.coinsPerMinute)) {
            boundRoom.config.coinsPerMinute = Math.max(1, Math.min(500, Math.round(c.coinsPerMinute)));
          }
          if (typeof c.diamondsToGameCoins === 'number' && Number.isFinite(c.diamondsToGameCoins)) {
            boundRoom.config.diamondsToGameCoins = Math.max(1, Math.min(2000, Math.round(c.diamondsToGameCoins)));
          }
          if (typeof c.diamondsToParkCash === 'number' && Number.isFinite(c.diamondsToParkCash)) {
            boundRoom.config.diamondsToParkCash = Math.max(1, Math.min(2000, Math.round(c.diamondsToParkCash)));
          }
          if (typeof c.welcomeCoins === 'number' && Number.isFinite(c.welcomeCoins)) {
            boundRoom.config.welcomeCoins = Math.max(0, Math.min(5000, Math.round(c.welcomeCoins)));
          }
          if (typeof c.maxLiveViewers === 'number' && Number.isFinite(c.maxLiveViewers)) {
            boundRoom.config.maxLiveViewers = Math.max(10, Math.min(120, Math.round(c.maxLiveViewers)));
          }
          broadcastToRoom(boundRoom, { type: 'room:config', config: boundRoom.config });
        } else if (type === 'host:cosmetic_prices' && msg.cosmeticPrices && typeof msg.cosmeticPrices === 'object') {
          boundRoom.cosmeticPrices = normalizeCosmeticPrices(msg.cosmeticPrices as Record<string, unknown>);
          broadcastToRoom(boundRoom, {
            type: 'room:cosmetic_prices',
            cosmeticPrices: boundRoom.cosmeticPrices,
          });
        } else if (type === 'host:grant_coins') {
          const vk = typeof msg.viewerKey === 'string' ? normalizeViewerKey(msg.viewerKey) : '';
          const v = boundRoom.viewers.get(vk);
          const amount = Math.max(1, Math.min(50000, Math.round(Number(msg.amount) || 0)));
          if (v && amount > 0) {
            v.coins += amount;
            broadcastToHost(boundRoom, {
              type: 'viewer:balances',
              updates: [{ viewerKey: v.viewerKey, coins: Math.floor(v.coins), watchEarnings: Math.floor(v.watchEarnings) }],
            });
            sendViewerStateToSockets(boundRoom, v);
          }
        } else if (type === 'host:kick_viewer') {
          const vk = typeof msg.viewerKey === 'string' ? normalizeViewerKey(msg.viewerKey) : '';
          if (boundRoom.viewers.delete(vk)) {
            broadcastToHost(boundRoom, { type: 'viewer:remove', viewerKey: vk });
            for (const [vWs, key] of boundRoom.viewerSockets.entries()) {
              if (key === vk) {
                sendWs(vWs, { type: 'viewer:kicked' });
                vWs.close();
              }
            }
          }
        } else if (type === 'host:simulate_event') {
          const kind = String(msg.kind || '');
          const name = sanitizeDisplayName(msg.displayName, 'Viewer_' + Math.floor(100 + Math.random() * 900));
          const { viewer } = upsertRoomViewer(boundRoom, name, name, 'tiktok', {
            gender: msg.gender === 'female' ? 'female' : msg.gender === 'male' ? 'male' : undefined,
            ageGroup: (['child', 'teen', 'adult', 'senior'] as AgeGroup[]).includes(msg.ageGroup as AgeGroup)
              ? (msg.ageGroup as AgeGroup)
              : undefined,
            petSpecies: (['none', 'corgi', 'retriever', 'poodle'] as PetChoice[]).includes(msg.petSpecies as PetChoice)
              ? (msg.petSpecies as PetChoice)
              : undefined,
            customAvatarId: msg.customAvatarId === null ? null : typeof msg.customAvatarId === 'string' ? msg.customAvatarId : undefined,
          });
          broadcastToHost(boundRoom, { type: 'viewer:upsert', viewer: serializeViewer(viewer) });
          if (kind === 'gift') {
            const diamonds = Math.max(1, Math.min(5000, Math.round(Number(msg.diamonds) || 5)));
            const giftName = sanitizeDisplayName(msg.giftName, 'Hoa hồng');
            handleGiftConversion(boundRoom, viewer, giftName, diamonds, 'Quy đổi');
          } else if (kind === 'chat') {
            processTikTokChat(boundRoom, viewer, String(msg.text || 'Chào chủ phòng!'));
          } else {
            pushRoomEvent(boundRoom, {
              type: 'join',
              viewerKey: viewer.viewerKey,
              displayName: viewer.displayName,
              message: 'Đã vào phòng tham quan công viên!',
            });
          }
        }
        return;
      }

      // Viewer mutations
      if (role === 'viewer' && boundViewerKey) {
        const viewer = boundRoom.viewers.get(boundViewerKey);
        if (!viewer) return;
        viewer.lastSeenAt = Date.now();

        if (type === 'viewer:customize') {
          if (msg.gender === 'male' || msg.gender === 'female') viewer.gender = msg.gender;
          if ((['child', 'teen', 'adult', 'senior'] as AgeGroup[]).includes(msg.ageGroup as AgeGroup)) {
            viewer.ageGroup = msg.ageGroup as AgeGroup;
          }
          if ((['none', 'corgi', 'retriever', 'poodle'] as PetChoice[]).includes(msg.petSpecies as PetChoice)) {
            viewer.petSpecies = msg.petSpecies as PetChoice;
          }
          if (typeof msg.shirtColor === 'number') viewer.shirtColor = clampColor(msg.shirtColor, viewer.shirtColor);
          if (typeof msg.pantsColor === 'number') viewer.pantsColor = clampColor(msg.pantsColor, viewer.pantsColor);
          if (typeof msg.hairColor === 'number') viewer.hairColor = clampColor(msg.hairColor, viewer.hairColor);
          if (typeof msg.skinColor === 'number') {
            viewer.skinColor = clampColor(msg.skinColor, viewer.skinColor ?? SKIN_TONE_PRESETS[1].color);
          }
          if (VALID_BODY_BUILDS.has(msg.bodyBuild as BodyBuildType)) {
            viewer.bodyBuild = msg.bodyBuild as BodyBuildType;
          }
          if (typeof msg.hasHat === 'boolean') viewer.hasHat = msg.hasHat;
          if (typeof msg.hatColor === 'number') viewer.hatColor = clampColor(msg.hatColor, viewer.hatColor);

          const requestedOutfit = (msg.buyOutfitId ?? msg.outfitStyle) as OutfitStyle | undefined;
          if (requestedOutfit && VALID_OUTFITS.has(requestedOutfit)) {
            const info = OUTFIT_CATALOG.find((o) => o.id === requestedOutfit);
            const price = Math.max(
              0,
              Math.round(boundRoom.cosmeticPrices[requestedOutfit] ?? info?.defaultPrice ?? 0),
            );
            const alreadyOwned =
              requestedOutfit === 'casual' || price === 0 || viewer.ownedOutfits.includes(requestedOutfit);
            if (!alreadyOwned) {
              if (viewer.coins < price) {
                sendWs(ws, {
                  type: 'viewer:action_result',
                  ok: false,
                  message: `Cần $${price.toLocaleString()} xu để mua "${info?.label ?? requestedOutfit}" (bạn có $${Math.floor(viewer.coins).toLocaleString()}).`,
                });
                sendViewerStateToSockets(boundRoom, viewer);
                return;
              }
              viewer.coins -= price;
              viewer.ownedOutfits.push(requestedOutfit);
              sendWs(ws, {
                type: 'viewer:action_result',
                ok: true,
                message: `Đã mua & mặc "${info?.label ?? requestedOutfit}" (-$${price.toLocaleString()} xu)!`,
              });
            }
            viewer.outfitStyle = requestedOutfit;
            viewer.customAvatarId = null;
            viewer.customAvatarUrl = null;
          }

          if (typeof msg.toggleAccessoryId === 'string' && VALID_ACCESSORIES.has(msg.toggleAccessoryId as WearableAccessoryId)) {
            const accId = msg.toggleAccessoryId as WearableAccessoryId;
            const info = ACCESSORY_CATALOG.find((a) => a.id === accId);
            const equipped = viewer.wearableAccessories.includes(accId);
            if (equipped) {
              viewer.wearableAccessories = viewer.wearableAccessories.filter((x) => x !== accId);
            } else {
              const price = Math.max(
                0,
                Math.round(boundRoom.cosmeticPrices[accId] ?? info?.defaultPrice ?? 0),
              );
              const alreadyOwned = price === 0 || viewer.ownedAccessories.includes(accId);
              if (!alreadyOwned) {
                if (viewer.coins < price) {
                  sendWs(ws, {
                    type: 'viewer:action_result',
                    ok: false,
                    message: `Cần $${price.toLocaleString()} xu để mua "${info?.label ?? accId}" (bạn có $${Math.floor(viewer.coins).toLocaleString()}).`,
                  });
                  sendViewerStateToSockets(boundRoom, viewer);
                  return;
                }
                viewer.coins -= price;
                viewer.ownedAccessories.push(accId);
                sendWs(ws, {
                  type: 'viewer:action_result',
                  ok: true,
                  message: `Đã mua & đeo ${info?.label ?? accId} (-$${price.toLocaleString()} xu)!`,
                });
              }
              viewer.wearableAccessories = [...viewer.wearableAccessories, accId];
            }
          }

          if (msg.customAvatarId !== undefined) {
            if (!msg.customAvatarId) {
              viewer.customAvatarId = null;
              viewer.customAvatarUrl = null;
            } else {
              const targetAv = boundRoom.customAvatars.find((a) => a.id === String(msg.customAvatarId).trim());
              if (targetAv) {
                const avPrice = Math.max(0, Math.round(targetAv.price ?? 0));
                const alreadyOwned = viewer.ownedCustomAvatarIds.includes(targetAv.id);
                if (avPrice > 0 && !alreadyOwned) {
                  if (viewer.coins < avPrice) {
                    sendWs(ws, {
                      type: 'viewer:action_result',
                      ok: false,
                      message: `Cần $${avPrice.toLocaleString()} xu để mở khóa "${targetAv.name}" (bạn có $${Math.floor(viewer.coins).toLocaleString()}).`,
                    });
                    sendViewerStateToSockets(boundRoom, viewer);
                    return;
                  }
                  viewer.coins -= avPrice;
                  viewer.ownedCustomAvatarIds.push(targetAv.id);
                  sendWs(ws, {
                    type: 'viewer:action_result',
                    ok: true,
                    message: `Đã mở khóa nhân vật 3D "${targetAv.name}" (-$${avPrice.toLocaleString()} xu)!`,
                  });
                }
                viewer.customAvatarId = targetAv.id;
                viewer.customAvatarUrl = targetAv.url;
              }
            }
          }
          if (typeof msg.displayName === 'string' && msg.displayName.trim()) {
            viewer.displayName = sanitizeDisplayName(msg.displayName, viewer.displayName);
          }

          const serialized = serializeViewer(viewer);
          broadcastToHost(boundRoom, { type: 'viewer:upsert', viewer: serialized });
          sendViewerStateToSockets(boundRoom, viewer);
        } else if (type === 'viewer:move') {
          const dx = Math.max(-1, Math.min(1, Number(msg.dx) || 0));
          const dz = Math.max(-1, Math.min(1, Number(msg.dz) || 0));
          const run = Boolean(msg.run);
          broadcastToHost(boundRoom, {
            type: 'viewer:move',
            viewerKey: viewer.viewerKey,
            dx,
            dz,
            run,
            durationMs: 420,
          });
        } else if (type === 'viewer:action') {
          const kind = String(msg.kind || '');
          if (kind === 'ride' || kind === 'buy_ticket') {
            const res = handleViewerBuyAttraction(
              boundRoom,
              viewer,
              typeof msg.buildingUid === 'string' ? msg.buildingUid : undefined,
              typeof msg.query === 'string' ? msg.query : undefined,
            );
            sendWs(ws, {
              type: 'viewer:action_result',
              ok: res.ok,
              message: res.ok ? `Đã mua vé ${res.attraction?.name}! Nhân vật đang đi tới.` : res.reason,
            });
          } else if (kind === 'chat') {
            const text = sanitizeChatText(msg.text);
            if (text) {
              processTikTokChat(boundRoom, viewer, text);
            }
          } else if (kind === 'emote') {
            const allowed = new Set([
              'laugh',
              'celebrate',
              'take_photo',
              'talk',
              'sit',
              'run',
              'jump',
              'hold_item',
              'pickup',
            ]);
            const emote = allowed.has(String(msg.emote)) ? String(msg.emote) : 'celebrate';
            const heldCycle: HeldItemType[] = ['none', 'ice_cream', 'drink', 'camera', 'gift_box'];
            if (emote === 'hold_item') {
              const cur = viewer.heldItem || 'none';
              viewer.heldItem = heldCycle[(heldCycle.indexOf(cur) + 1) % heldCycle.length];
              sendViewerStateToSockets(boundRoom, viewer);
            }
            broadcastToHost(boundRoom, {
              type: 'viewer:command',
              viewerKey: viewer.viewerKey,
              viewer: serializeViewer(viewer),
              command: {
                kind: 'emote',
                emote,
                heldItem: emote === 'hold_item' ? viewer.heldItem : undefined,
              },
            });
            pushRoomEvent(boundRoom, {
              type: 'chat',
              viewerKey: viewer.viewerKey,
              displayName: viewer.displayName,
              message:
                emote === 'take_photo'
                  ? 'Đang giơ máy chụp ảnh kỷ niệm!'
                  : emote === 'laugh'
                    ? 'Đang cười sảng khoái!'
                    : emote === 'sit'
                      ? 'Đang ngồi nghỉ chân!'
                      : emote === 'run'
                        ? 'Đang tăng tốc chạy dạo công viên!'
                        : emote === 'jump'
                          ? 'Đang nhảy cẫng vui sướng!'
                          : emote === 'hold_item'
                            ? viewer.heldItem === 'none'
                              ? 'Đã cất đồ vật trên tay!'
                              : 'Đang cầm vật phẩm dạo công viên!'
                            : emote === 'pickup'
                              ? 'Đang cúi xuống lụm đồ trong công viên!'
                              : 'Đang vẫy tay cổ vũ náo nhiệt!',
            });
          }
        } else if (type === 'viewer:convert_gift') {
          const giftId = String(msg.giftId || 'rose');
          const found = GIFT_CATALOG.find((g) => g.id === giftId);
          const diamonds = found ? found.diamonds : Math.max(1, Math.min(5000, Math.round(Number(msg.diamonds) || 1)));
          const giftName = found ? `${found.icon} ${found.name}` : 'Quà ủng hộ';
          handleGiftConversion(boundRoom, viewer, giftName, diamonds, 'Quy đổi');
          sendWs(ws, {
            type: 'viewer:action_result',
            ok: true,
            message: `Đã quy đổi ${giftName} (${diamonds}💎) thành +$${(diamonds * boundRoom.config.diamondsToGameCoins).toLocaleString()} tiền game!`,
          });
        }
      }
    });

    ws.on('close', () => {
      if (!boundRoom) return;
      if (role === 'host') {
        boundRoom.hostSockets.delete(ws);
      } else if (role === 'viewer') {
        boundRoom.viewerSockets.delete(ws);
      }
    });
  });

  // Authoritative Watch-to-Earn loop: active viewers earn game money the longer they stay in the park
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.hostSockets.size === 0 || room.viewers.size === 0) continue;
      const updates: { viewerKey: string; coins: number; watchEarnings: number; watchSeconds: number }[] = [];
      const activeSocketViewers = new Set(room.viewerSockets.values());

      for (const viewer of room.viewers.values()) {
        const isConnected = activeSocketViewers.has(viewer.viewerKey);
        const recentlyActive = now - viewer.lastSeenAt < 15 * 60 * 1000;
        if (!isConnected && !recentlyActive) continue;

        viewer.watchSeconds += 5;
        const delta = (room.config.coinsPerMinute / 60) * 5;
        viewer.coinFraction += delta;
        if (viewer.coinFraction >= 1) {
          const whole = Math.floor(viewer.coinFraction);
          viewer.coinFraction -= whole;
          viewer.coins += whole;
          viewer.watchEarnings += whole;
          updates.push({
            viewerKey: viewer.viewerKey,
            coins: Math.floor(viewer.coins),
            watchEarnings: Math.floor(viewer.watchEarnings),
            watchSeconds: viewer.watchSeconds,
          });
        }
      }

      if (updates.length > 0) {
        broadcastToHost(room, { type: 'viewer:balances', updates });
        for (const [vWs, vk] of room.viewerSockets.entries()) {
          const v = room.viewers.get(vk);
          if (v && vWs.readyState === WebSocket.OPEN) {
            sendWs(vWs, { type: 'viewer:self', viewer: serializeViewer(v) });
          }
        }
      }
    }
  }, 5000);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PARK EMPIRE 3D Live Server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
