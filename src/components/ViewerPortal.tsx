import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Camera,
  Check,
  Coins,
  Compass,
  Eye,
  Gift,
  Heart,
  Laugh,
  MessageCircle,
  Palette,
  PawPrint,
  Play,
  Radio,
  Search,
  Send,
  Sparkles,
  Ticket,
  User,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { BUILDING_MAP } from '../data/catalog';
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
} from '../data/cosmetics';
import { buildStarterParkLayout } from '../data/starterPark';
import { inputBridge } from '../engine/inputBridge';
import { VisitLocalProfile, VisitSceneEngine } from '../engine/VisitScene';
import {
  AgeGroup,
  CharacterAnimAction,
  CustomGlbAvatar,
  GenderType,
  HeldItemType,
  LiveAttractionInfo,
  LiveGiftCatalogItem,
  LiveRoomConfig,
  LiveViewerProfile,
  NpcActionKind,
  PeerEnterTuple,
  PetChoice,
  SpatialSyncPacket,
  SyncWorldBuilding,
  SyncWorldState,
} from '../types/game';
import { VisitorActionCluster } from './NpcActionPad';
import { ViewerCharacterPreview } from './ViewerCharacterPreview';

const VIEWER_PROFILE_KEY = 'park_empire_viewer_profile_v1';
const SESSION_VIEWER_KEY = 'park_empire_visit_session_key_v1';

interface SavedViewerPrefs {
  viewerKey: string;
  displayName: string;
  gender: GenderType;
  ageGroup: AgeGroup;
  petSpecies: PetChoice;
  shirtColor: number;
  pantsColor: number;
  hairColor: number;
  skinColor: number;
  bodyBuild: BodyBuildType;
  hasHat: boolean;
  hatColor: number;
  customAvatarId: string | null;
}

interface ViewerPortalProps {
  initialAutoJoin?: boolean;
  onExitViewerMode?: () => void;
}

const SHIRT_SWATCHES = [
  { hex: 0xef4444, css: '#ef4444', name: 'Đỏ' },
  { hex: 0x3b82f6, css: '#3b82f6', name: 'Xanh dương' },
  { hex: 0x10b981, css: '#10b981', name: 'Xanh lá' },
  { hex: 0xf59e0b, css: '#f59e0b', name: 'Vàng cam' },
  { hex: 0xec4899, css: '#ec4899', name: 'Hồng' },
  { hex: 0x8b5cf6, css: '#8b5cf6', name: 'Tím' },
  { hex: 0x06b6d4, css: '#06b6d4', name: 'Cyan' },
  { hex: 0xf8fafc, css: '#f8fafc', name: 'Trắng' },
];

const HAIR_SWATCHES = [
  { hex: 0x0f172a, css: '#0f172a', name: 'Đen' },
  { hex: 0x78350f, css: '#78350f', name: 'Nâu' },
  { hex: 0xd97706, css: '#d97706', name: 'Vàng' },
  { hex: 0xe2e8f0, css: '#e2e8f0', name: 'Bạc' },
  { hex: 0xec4899, css: '#ec4899', name: 'Hồng' },
];

function getOrCreateSessionViewerKey(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_VIEWER_KEY);
    if (existing && existing.trim().length >= 4) return existing;
  } catch {
    // Ignore storage error
  }
  const fresh = `web_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    window.sessionStorage.setItem(SESSION_VIEWER_KEY, fresh);
  } catch {
    // Ignore storage error
  }
  return fresh;
}

function getInitialRoomId(): string {
  const params = new URLSearchParams(window.location.search);
  let stored = '';
  try {
    stored = window.localStorage.getItem('park_empire_live_room_v1') || '';
  } catch {
    stored = '';
  }
  const raw = params.get('room') || stored || 'park-live';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned.length >= 3 ? cleaned : 'park-live';
}

function isAutoJoinUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('auto') === '1' || params.get('quick') === '1';
}

function createFallbackWorld(): SyncWorldState {
  const starter = buildStarterParkLayout();
  return {
    parkName: 'Công Viên Giải Trí',
    parkTicketPrice: 25,
    weather: 'sunny',
    timeOfDay: 10,
    buildings: starter.buildings.map((b) => ({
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
      isOpen: b.isOpen,
      queueCount: b.queueCount,
    })),
    paths: starter.paths,
  };
}

function loadSavedPrefs(): SavedViewerPrefs {
  const sessionKey = getOrCreateSessionViewerKey();
  try {
    const raw = window.localStorage.getItem(VIEWER_PROFILE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<SavedViewerPrefs>;
      return {
        viewerKey: sessionKey,
        displayName: typeof p.displayName === 'string' ? p.displayName : '',
        gender: p.gender === 'female' ? 'female' : 'male',
        ageGroup: (['child', 'teen', 'adult', 'senior'] as AgeGroup[]).includes(p.ageGroup as AgeGroup)
          ? (p.ageGroup as AgeGroup)
          : 'adult',
        petSpecies: (['none', 'corgi', 'retriever', 'poodle'] as PetChoice[]).includes(p.petSpecies as PetChoice)
          ? (p.petSpecies as PetChoice)
          : 'none',
        shirtColor: typeof p.shirtColor === 'number' ? p.shirtColor : 0x3b82f6,
        pantsColor: typeof p.pantsColor === 'number' ? p.pantsColor : 0x1e293b,
        hairColor: typeof p.hairColor === 'number' ? p.hairColor : 0x0f172a,
        skinColor: typeof p.skinColor === 'number' ? p.skinColor : SKIN_TONE_PRESETS[1].color,
        bodyBuild:
          p.bodyBuild && Object.prototype.hasOwnProperty.call(BODY_BUILD_PRESETS, p.bodyBuild)
            ? (p.bodyBuild as BodyBuildType)
            : 'normal',
        hasHat: Boolean(p.hasHat),
        hatColor: typeof p.hatColor === 'number' ? p.hatColor : 0xf59e0b,
        customAvatarId: typeof p.customAvatarId === 'string' ? p.customAvatarId : null,
      };
    }
  } catch {
    // Ignore storage error
  }
  return {
    viewerKey: sessionKey,
    displayName: '',
    gender: 'male',
    ageGroup: 'adult',
    petSpecies: 'none',
    shirtColor: 0x3b82f6,
    pantsColor: 0x1e293b,
    hairColor: 0x0f172a,
    skinColor: SKIN_TONE_PRESETS[1].color,
    bodyBuild: 'normal',
    hasHat: false,
    hatColor: 0xf59e0b,
    customAvatarId: null,
  };
}

type ViewerTab = 'rides' | 'social' | 'gifts' | 'avatar';

export const ViewerPortal: React.FC<ViewerPortalProps> = ({
  initialAutoJoin = false,
  onExitViewerMode,
}) => {
  const roomId = useMemo(getInitialRoomId, []);
  const shouldAutoJoin = useMemo(() => initialAutoJoin || isAutoJoinUrl(), [initialAutoJoin]);
  const [prefs, setPrefs] = useState<SavedViewerPrefs>(() => {
    const initial = loadSavedPrefs();
    if (shouldAutoJoin && !initial.displayName.trim()) {
      const next = { ...initial, displayName: `Khách_${Math.floor(100 + Math.random() * 900)}` };
      try {
        window.localStorage.setItem(VIEWER_PROFILE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    }
    return initial;
  });
  const [joined, setJoined] = useState(shouldAutoJoin);
  const [wsOpen, setWsOpen] = useState(false);
  const [hostOnline, setHostOnline] = useState(true);
  const [kicked, setKicked] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const [viewer, setViewer] = useState<LiveViewerProfile | null>(null);
  const [attractions, setAttractions] = useState<LiveAttractionInfo[]>([]);
  const [worldState, setWorldState] = useState<SyncWorldState>(createFallbackWorld);
  const [customAvatars, setCustomAvatars] = useState<CustomGlbAvatar[]>([]);
  const [cosmeticPrices, setCosmeticPrices] = useState<Record<string, number>>(() => ({
    ...DEFAULT_COSMETIC_PRICES,
  }));
  const [config, setConfig] = useState<LiveRoomConfig>({
    coinsPerMinute: 30,
    diamondsToGameCoins: 50,
    diamondsToParkCash: 25,
    welcomeCoins: 100,
    maxLiveViewers: 500,
  });
  const [giftCatalog, setGiftCatalog] = useState<LiveGiftCatalogItem[]>([]);
  const [openPanel, setOpenPanel] = useState<ViewerTab | null>(null);
  const [rideSearch, setRideSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [chatText, setChatText] = useState('');
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [runSpeed, setRunSpeed] = useState(false);
  const [cameraPov, setCameraPov] = useState<'follow' | 'pov'>('follow');
  const [localHeldItem, setLocalHeldItem] = useState<HeldItemType>('none');
  const [activeActionBadge, setActiveActionBadge] = useState<NpcActionKind | null>(null);
  const [nearbyBuilding, setNearbyBuilding] = useState<SyncWorldBuilding | null>(null);
  const [nearbyPeerCount, setNearbyPeerCount] = useState(0);
  const [roomActiveCount, setRoomActiveCount] = useState(1);

  // Virtual joystick UI state
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const stickActiveRef = useRef(false);
  const padRef = useRef<HTMLDivElement>(null);
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const visitEngineRef = useRef<VisitSceneEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const prefsRef = useRef<SavedViewerPrefs>(prefs);
  prefsRef.current = prefs;
  const didInitSpawnRef = useRef(false);

  const persistPrefs = useCallback((next: SavedViewerPrefs) => {
    setPrefs(next);
    try {
      window.localStorage.setItem(VIEWER_PROFILE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const showToast = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
    window.setTimeout(() => setToast(null), 3200);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const selectedCustomAvatar = useMemo(() => {
    if (!prefs.customAvatarId) return null;
    return customAvatars.find((a) => a.id === prefs.customAvatarId) || null;
  }, [customAvatars, prefs.customAvatarId]);

  const activeCustomAvatarUrl = prefs.customAvatarId
    ? selectedCustomAvatar?.url ||
      (viewer?.customAvatarId === prefs.customAvatarId ? viewer?.customAvatarUrl : null) ||
      null
    : null;

  const localSceneProfile = useMemo<VisitLocalProfile>(
    () => ({
      viewerKey: prefs.viewerKey,
      displayName: viewer?.displayName || prefs.displayName.trim() || 'Khách TikTok',
      gender: viewer?.gender ?? prefs.gender,
      ageGroup: viewer?.ageGroup ?? prefs.ageGroup,
      shirtColor: viewer?.shirtColor ?? prefs.shirtColor,
      pantsColor: viewer?.pantsColor ?? prefs.pantsColor,
      hairColor: viewer?.hairColor ?? prefs.hairColor,
      skinColor: viewer?.skinColor ?? prefs.skinColor,
      bodyBuild: viewer?.bodyBuild ?? prefs.bodyBuild,
      outfitStyle: viewer?.outfitStyle ?? 'casual',
      wearableAccessories: viewer?.wearableAccessories ?? [],
      hasHat: viewer?.hasHat ?? prefs.hasHat,
      hatColor: viewer?.hatColor ?? prefs.hatColor,
      customAvatarUrl: activeCustomAvatarUrl,
      heldItem: viewer?.heldItem ?? localHeldItem,
      petSpecies: viewer?.petSpecies ?? prefs.petSpecies,
    }),
    [activeCustomAvatarUrl, localHeldItem, prefs, viewer],
  );

  // Fetch initial room status + host custom GLB avatars before joining
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/tiktok/status?roomId=${encodeURIComponent(roomId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            config?: LiveRoomConfig;
            cosmeticPrices?: Record<string, number>;
            giftCatalog?: LiveGiftCatalogItem[];
            attractions?: LiveAttractionInfo[];
            customAvatars?: CustomGlbAvatar[];
          } | null,
        ) => {
          if (cancelled || !data) return;
          if (data.config) setConfig(data.config);
          if (data.cosmeticPrices) setCosmeticPrices(normalizeCosmeticPrices(data.cosmeticPrices));
          if (Array.isArray(data.giftCatalog)) setGiftCatalog(data.giftCatalog);
          if (Array.isArray(data.attractions)) setAttractions(data.attractions);
          if (Array.isArray(data.customAvatars)) setCustomAvatars(data.customAvatars);
        },
      )
      .catch(() => {
        // Ignore transient status fetch error
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  // Mount Lightweight 3D Visit Scene Engine once joined
  useEffect(() => {
    if (!joined) {
      if (visitEngineRef.current) {
        visitEngineRef.current.dispose();
        visitEngineRef.current = null;
      }
      didInitSpawnRef.current = false;
      return;
    }
    const container = canvasMountRef.current;
    if (!container) return;

    const engine = new VisitSceneEngine(container, localSceneProfile, {
      onLocalTransform: (x, z, yaw, action) => {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'viewer:pos',
              x: Math.round(x * 100) / 100,
              z: Math.round(z * 100) / 100,
              yaw: Math.round(yaw * 1000) / 1000,
              action,
            }),
          );
        }
      },
      onNearbyBuildingChange: (b) => setNearbyBuilding(b),
      onInteractBuilding: (b) => {
        if (!b.isOpen) {
          showToast(false, 'Công trình này hiện đang tạm đóng.');
          return;
        }
        sendWs({
          type: 'viewer:action',
          kind: 'buy_ticket',
          buildingUid: b.uid,
        });
      },
      onVisiblePeerCountChange: (count) => setNearbyPeerCount(count),
      onContextLost: () => setContextLost(true),
      onContextRestored: () => setContextLost(false),
    });
    engine.setWorld(worldState);
    visitEngineRef.current = engine;

    return () => {
      engine.dispose();
      if (visitEngineRef.current === engine) {
        visitEngineRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined]);

  // Keep 3D local character rig synced with cosmetic & held item changes
  useEffect(() => {
    visitEngineRef.current?.setLocalProfile(localSceneProfile);
  }, [localSceneProfile]);

  // Keep 3D park world synced whenever Host updates layout/weather/time
  useEffect(() => {
    visitEngineRef.current?.setWorld(worldState);
  }, [worldState]);

  // Keep camera mode & sprint toggle synced with 3D engine
  useEffect(() => {
    visitEngineRef.current?.setCameraMode(cameraPov);
  }, [cameraPov]);

  useEffect(() => {
    visitEngineRef.current?.setSprint(runSpeed);
    inputBridge.joystickRun = runSpeed;
  }, [runSpeed]);

  // Connect WebSocket once user joins
  useEffect(() => {
    if (!joined) return;
    let disposed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        setWsOpen(true);
        const cur = prefsRef.current;
        ws.send(
          JSON.stringify({
            type: 'viewer:join',
            roomId,
            viewerKey: cur.viewerKey,
            displayName: cur.displayName.trim() || 'Khách TikTok',
            gender: cur.gender,
            ageGroup: cur.ageGroup,
            petSpecies: cur.petSpecies,
            shirtColor: cur.shirtColor,
            pantsColor: cur.pantsColor,
            hairColor: cur.hairColor,
            skinColor: cur.skinColor,
            bodyBuild: cur.bodyBuild,
            hasHat: cur.hasHat,
            hatColor: cur.hatColor,
            customAvatarId: cur.customAvatarId,
          }),
        );
      };

      ws.onmessage = (evt) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(evt.data));
        } catch {
          return;
        }
        const type = String(msg.type || '');
        if (type === 'p:sync') {
          const pkt = msg as unknown as SpatialSyncPacket;
          visitEngineRef.current?.applySpatialSync(pkt);
          if (typeof pkt.activeCount === 'number') {
            setRoomActiveCount(pkt.activeCount);
          }
        } else if (type === 'p:meta' && Array.isArray(msg.p)) {
          visitEngineRef.current?.applyPeerMeta(msg.p as PeerEnterTuple);
        } else if (type === 'park:world' && msg.world) {
          setWorldState(msg.world as SyncWorldState);
        } else if (type === 'viewer:welcome') {
          if (msg.viewer) {
            const v = msg.viewer as LiveViewerProfile;
            setViewer(v);
            if (v.heldItem) setLocalHeldItem(v.heldItem);
          }
          if (msg.world) {
            setWorldState(msg.world as SyncWorldState);
          }
          if (!didInitSpawnRef.current && msg.selfPos && typeof msg.selfPos === 'object') {
            const sp = msg.selfPos as { x?: number; z?: number; yaw?: number };
            if (typeof sp.x === 'number' && typeof sp.z === 'number') {
              visitEngineRef.current?.setLocalPosition(sp.x, sp.z, Number(sp.yaw) || Math.PI);
              didInitSpawnRef.current = true;
            }
          }
          if (Array.isArray(msg.attractions)) setAttractions(msg.attractions as LiveAttractionInfo[]);
          if (msg.config) setConfig(msg.config as LiveRoomConfig);
          if (msg.cosmeticPrices && typeof msg.cosmeticPrices === 'object') {
            setCosmeticPrices(normalizeCosmeticPrices(msg.cosmeticPrices as Record<string, unknown>));
          }
          if (Array.isArray(msg.giftCatalog)) setGiftCatalog(msg.giftCatalog as LiveGiftCatalogItem[]);
          if (Array.isArray(msg.customAvatars)) setCustomAvatars(msg.customAvatars as CustomGlbAvatar[]);
          setHostOnline(Boolean(msg.hostOnline));
        } else if (type === 'viewer:self' && msg.viewer) {
          const v = msg.viewer as LiveViewerProfile;
          setViewer(v);
          if (v.heldItem) setLocalHeldItem(v.heldItem);
        } else if (type === 'park:attractions' && Array.isArray(msg.attractions)) {
          setAttractions(msg.attractions as LiveAttractionInfo[]);
        } else if (type === 'room:config' && msg.config) {
          setConfig(msg.config as LiveRoomConfig);
        } else if (type === 'room:cosmetic_prices' && msg.cosmeticPrices && typeof msg.cosmeticPrices === 'object') {
          setCosmeticPrices(normalizeCosmeticPrices(msg.cosmeticPrices as Record<string, unknown>));
        } else if (type === 'room:custom_avatars' && Array.isArray(msg.customAvatars)) {
          setCustomAvatars(msg.customAvatars as CustomGlbAvatar[]);
        } else if (type === 'viewer:action_result') {
          showToast(Boolean(msg.ok), String(msg.message || ''));
        } else if (type === 'viewer:kicked') {
          setKicked(true);
          setJoined(false);
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        setWsOpen(false);
        if (!disposed && !kicked) {
          reconnectTimer = window.setTimeout(connect, 1800);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, roomId, kicked]);

  const handleStickPointer = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setStickOffset({ x: dx, y: dy });
    const nx = dx / maxR;
    const ny = dy / maxR;
    stickActiveRef.current = true;
    inputBridge.joystickMove = { x: nx, y: -ny };
  };

  const releaseStick = () => {
    stickActiveRef.current = false;
    setStickOffset({ x: 0, y: 0 });
    inputBridge.joystickMove = { x: 0, y: 0 };
  };

  const updateCustomization = (partial: Partial<SavedViewerPrefs>) => {
    if (joined && partial.customAvatarId) {
      const targetAv = customAvatars.find((a) => a.id === partial.customAvatarId);
      const price = targetAv?.price ?? 0;
      const owned = (viewer?.ownedCustomAvatarIds ?? []).includes(partial.customAvatarId);
      if (targetAv && price > 0 && !owned && (viewer?.coins ?? 0) < price) {
        showToast(false, `Cần $${price.toLocaleString()} xu để mở khóa "${targetAv.name}". Hãy ở lại Live nhận thêm xu!`);
        return;
      }
    }
    const next = { ...prefsRef.current, ...partial };
    prefsRef.current = next;
    persistPrefs(next);
    setViewer((cur) => {
      if (!cur) return cur;
      const customObj =
        partial.customAvatarId === null
          ? null
          : partial.customAvatarId
            ? customAvatars.find((a) => a.id === partial.customAvatarId)
            : undefined;
      return {
        ...cur,
        ...(partial.displayName !== undefined ? { displayName: partial.displayName } : {}),
        ...(partial.gender !== undefined ? { gender: partial.gender } : {}),
        ...(partial.ageGroup !== undefined ? { ageGroup: partial.ageGroup } : {}),
        ...(partial.petSpecies !== undefined ? { petSpecies: partial.petSpecies } : {}),
        ...(partial.shirtColor !== undefined ? { shirtColor: partial.shirtColor } : {}),
        ...(partial.pantsColor !== undefined ? { pantsColor: partial.pantsColor } : {}),
        ...(partial.hairColor !== undefined ? { hairColor: partial.hairColor } : {}),
        ...(partial.skinColor !== undefined ? { skinColor: partial.skinColor } : {}),
        ...(partial.bodyBuild !== undefined ? { bodyBuild: partial.bodyBuild } : {}),
        ...(partial.hasHat !== undefined ? { hasHat: partial.hasHat } : {}),
        ...(partial.hatColor !== undefined ? { hatColor: partial.hatColor } : {}),
        ...(partial.customAvatarId === null
          ? { customAvatarId: null, customAvatarUrl: null }
          : customObj
            ? { customAvatarId: customObj.id, customAvatarUrl: customObj.url }
            : {}),
      };
    });
    if (joined) {
      sendWs({
        type: 'viewer:customize',
        gender: next.gender,
        ageGroup: next.ageGroup,
        petSpecies: next.petSpecies,
        shirtColor: next.shirtColor,
        pantsColor: next.pantsColor,
        hairColor: next.hairColor,
        skinColor: next.skinColor,
        bodyBuild: next.bodyBuild,
        hasHat: next.hasHat,
        hatColor: next.hatColor,
        customAvatarId: next.customAvatarId,
        ...(next.displayName.trim() ? { displayName: next.displayName.trim() } : {}),
      });
    }
  };

  const handleCosmeticAction = (
    kind: 'outfit' | 'accessory',
    itemId: OutfitStyle | WearableAccessoryId,
  ) => {
    if (!joined) return;
    if (kind === 'outfit') {
      const outfitId = itemId as OutfitStyle;
      const price = Math.max(0, Math.round(cosmeticPrices[outfitId] ?? DEFAULT_COSMETIC_PRICES[outfitId] ?? 0));
      const isOwned = outfitId === 'casual' || price === 0 || (viewer?.ownedOutfits ?? ['casual']).includes(outfitId);
      if (!isOwned && (viewer?.coins ?? 0) < price) {
        showToast(false, `Cần $${price.toLocaleString()} xu để mua trang phục này (bạn có $${Math.floor(viewer?.coins ?? 0).toLocaleString()}).`);
        return;
      }
      sendWs({ type: 'viewer:customize', buyOutfitId: outfitId });
    } else {
      const accId = itemId as WearableAccessoryId;
      const isEquipped = (viewer?.wearableAccessories ?? []).includes(accId);
      if (!isEquipped) {
        const price = Math.max(0, Math.round(cosmeticPrices[accId] ?? DEFAULT_COSMETIC_PRICES[accId] ?? 0));
        const isOwned = price === 0 || (viewer?.ownedAccessories ?? []).includes(accId);
        if (!isOwned && (viewer?.coins ?? 0) < price) {
          showToast(false, `Cần $${price.toLocaleString()} xu để mua phụ kiện này (bạn có $${Math.floor(viewer?.coins ?? 0).toLocaleString()}).`);
          return;
        }
      }
      sendWs({ type: 'viewer:customize', toggleAccessoryId: accId });
    }
  };

  const handleVisitorAction = useCallback(
    (action: NpcActionKind) => {
      setActiveActionBadge((cur) => (cur === action && (action === 'sit' || action === 'lie' || action === 'sleep' || action === 'run') ? null : action));

      if (action === 'run') {
        setRunSpeed((prev) => !prev);
      } else if (action === 'hold_item') {
        const cycle: HeldItemType[] = [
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
        setLocalHeldItem((cur) => {
          const next = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
          visitEngineRef.current?.triggerLocalAction('hold_item', next);
          return next;
        });
      } else {
        visitEngineRef.current?.triggerLocalAction(action);
      }

      sendWs({ type: 'viewer:action', kind: 'emote', emote: action });
    },
    [sendWs],
  );

  const filteredAttractions = useMemo(() => {
    const q = rideSearch.trim().toLowerCase();
    return attractions.filter((a) => {
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (q && !a.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [attractions, categoryFilter, rideSearch]);

  const enterLiveImmediately = useCallback(() => {
    setKicked(false);
    const trimmed = prefs.displayName.trim();
    if (!trimmed) {
      persistPrefs({
        ...prefs,
        displayName: `Khách_${Math.floor(100 + Math.random() * 900)}`,
      });
    }
    setJoined(true);
  }, [persistPrefs, prefs]);

  if (!joined) {
    return (
      <main className="min-h-[100dvh] bg-[#080c14] text-slate-100 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0d1424] p-5 shadow-2xl space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-300">
                <Radio className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-base font-bold text-white">Vào Công Viên Live 3D</h1>
                <p className="text-[11px] text-slate-400">Phòng #{roomId} · Tham quan 3D độc lập (/visit)</p>
              </div>
            </div>
            {onExitViewerMode ? (
              <button
                type="button"
                onClick={onExitViewerMode}
                className="flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Chủ phòng
              </button>
            ) : (
              <a
                href="/"
                className="flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Chủ phòng
              </a>
            )}
          </div>

          {kicked && (
            <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 p-3 text-xs text-rose-200">
              Bạn đã được chủ phòng mời rời phiên vừa rồi. Bạn có thể tham gia lại nếu muốn.
            </div>
          )}

          {/* Live Interactive 3D Character Preview + Side Price Tag */}
          <div className="space-y-1.5">
            {selectedCustomAvatar && (
              <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                <span className="truncate font-semibold text-emerald-300">
                  {selectedCustomAvatar.name}
                  {selectedCustomAvatar.requirementNote ? ` · ${selectedCustomAvatar.requirementNote}` : ''}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono-num text-[10px] font-bold ${
                    (selectedCustomAvatar.price ?? 0) > 0
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {(selectedCustomAvatar.price ?? 0) > 0
                    ? `$${selectedCustomAvatar.price?.toLocaleString()} xu`
                    : 'Miễn phí'}
                </span>
              </div>
            )}
            <ViewerCharacterPreview
              gender={prefs.gender}
              ageGroup={prefs.ageGroup}
              petSpecies={prefs.petSpecies}
              shirtColor={prefs.shirtColor}
              pantsColor={prefs.pantsColor}
              hairColor={prefs.hairColor}
              skinColor={prefs.skinColor}
              bodyBuild={prefs.bodyBuild}
              outfitStyle={viewer?.outfitStyle ?? 'casual'}
              wearableAccessories={viewer?.wearableAccessories ?? []}
              hasHat={prefs.hasHat}
              hatColor={prefs.hatColor}
              customAvatarUrl={activeCustomAvatarUrl}
              seedKey={prefs.viewerKey}
              heightClass="h-48"
            />
          </div>

          {/* 1-Tap Instant Live Join CTA */}
          <button
            type="button"
            onClick={enterLiveImmediately}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 py-3 text-sm font-extrabold text-white shadow-lg hover:brightness-110"
          >
            <Play className="h-4 w-4" />
            Vào Công Viên Tham Quan 3D (1 Chạm)
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              enterLiveImmediately();
            }}
            className="space-y-3 border-t border-white/10 pt-3"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Tên hiển thị trên đầu nhân vật (không bắt buộc)
              </label>
              <input
                type="text"
                maxLength={28}
                value={prefs.displayName}
                onChange={(e) => persistPrefs({ ...prefs, displayName: e.target.value })}
                placeholder="Để trống để tự tạo tên nhanh..."
                className="w-full rounded-xl border border-white/15 bg-slate-950 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            {customAvatars.length > 0 && (
              <div>
                <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-300 mb-1.5">
                  <Box className="h-3.5 w-3.5" />
                  Mẫu nhân vật 3D đặc biệt từ Chủ phòng
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateCustomization({ customAvatarId: null })}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                      !prefs.customAvatarId
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    Mặc định (Tùy chỉnh)
                  </button>
                  {customAvatars.map((av) => {
                    const price = av.price ?? 0;
                    return (
                      <button
                        key={av.id}
                        type="button"
                        onClick={() => updateCustomization({ customAvatarId: av.id, gender: av.gender })}
                        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                          prefs.customAvatarId === av.id
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <span>{av.name}</span>
                        <span
                          className={`font-mono-num text-[10px] ${
                            prefs.customAvatarId === av.id
                              ? 'text-slate-900'
                              : price > 0
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }`}
                        >
                          {price > 0 ? `$${price}` : 'Miễn phí'}
                        </span>
                        {av.requirementNote && (
                          <span className="text-[10px] opacity-80">· {av.requirementNote}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-[11px] font-semibold text-slate-300 mb-1">Giới tính</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateCustomization({ gender: 'male' })}
                    className={`rounded-xl py-2 text-xs font-bold ${
                      prefs.gender === 'male'
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    ♂ Nam
                  </button>
                  <button
                    type="button"
                    onClick={() => updateCustomization({ gender: 'female' })}
                    className={`rounded-xl py-2 text-xs font-bold ${
                      prefs.gender === 'female'
                        ? 'bg-pink-500 text-white'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    ♀ Nữ
                  </button>
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-slate-300 mb-1">Độ tuổi</div>
                <select
                  value={prefs.ageGroup}
                  onChange={(e) => updateCustomization({ ageGroup: e.target.value as AgeGroup })}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-2.5 py-2 text-xs text-white"
                >
                  <option value="child">Trẻ em</option>
                  <option value="teen">Thiếu niên</option>
                  <option value="adult">Người lớn</option>
                  <option value="senior">Cao tuổi</option>
                </select>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-300 mb-1">Thú cưng đi cùng</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'none', label: 'Không' },
                    { id: 'corgi', label: 'Corgi' },
                    { id: 'retriever', label: 'Golden' },
                    { id: 'poodle', label: 'Poodle' },
                  ] as const
                ).map((pet) => (
                  <button
                    key={pet.id}
                    type="button"
                    onClick={() => updateCustomization({ petSpecies: pet.id })}
                    className={`rounded-xl py-2 text-[11px] font-semibold ${
                      prefs.petSpecies === pet.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {pet.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300 mb-1.5">
                <span>Màu áo nhân vật</span>
                <button
                  type="button"
                  onClick={() => updateCustomization({ hasHat: !prefs.hasHat })}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                    prefs.hasHat ? 'bg-amber-500 text-slate-950' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {prefs.hasHat ? 'Đang đội mũ ✓' : 'Đội thêm mũ'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {SHIRT_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    onClick={() => updateCustomization({ shirtColor: sw.hex })}
                    className={`h-7 w-7 rounded-full border-2 ${
                      prefs.shirtColor === sw.hex ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: sw.css }}
                    title={sw.name}
                  />
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-300 mb-1">Màu da</div>
              <div className="flex flex-wrap gap-1.5">
                {SKIN_TONE_PRESETS.map((tone) => (
                  <button
                    key={tone.id}
                    type="button"
                    onClick={() => updateCustomization({ skinColor: tone.color })}
                    className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                      prefs.skinColor === tone.color
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-white/30"
                      style={{ backgroundColor: tone.hex }}
                    />
                    <span>{tone.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-300 mb-1">Dáng người</div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
                {(Object.keys(BODY_BUILD_PRESETS) as BodyBuildType[]).map((buildId) => (
                  <button
                    key={buildId}
                    type="button"
                    onClick={() => updateCustomization({ bodyBuild: buildId })}
                    className={`rounded-lg py-1.5 text-[11px] font-semibold ${
                      prefs.bodyBuild === buildId
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {BODY_BUILD_PRESETS[buildId].label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 py-3 text-sm font-extrabold text-white shadow-lg hover:brightness-110"
            >
              Vào Công Viên Tham Quan Ngay
            </button>
          </form>
        </div>
      </main>
    );
  }

  const nearbyDef = nearbyBuilding ? BUILDING_MAP.get(nearbyBuilding.defId) : null;

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#080c14] text-slate-100 select-none">
      {/* Fullscreen Lightweight 3D Park Viewport */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Không gian tham quan 3D Công viên Park Empire"
      />

      {contextLost && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#080c14]/95 p-6 text-center">
          <h2 className="font-display text-xl font-bold text-white">Đang khôi phục đồ họa 3D</h2>
          <p className="mt-2 max-w-md text-xs text-slate-400">
            Trình duyệt vừa tạm ngưng ngữ cảnh WebGL. Vui lòng tải lại trang để tiếp tục tham quan.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 min-h-[44px] rounded-xl bg-amber-500 px-5 text-sm font-bold text-slate-950"
          >
            Tải lại trang
          </button>
        </div>
      )}

      {/* Top Overlay Header */}
      <header
        className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-2"
        style={{ paddingTop: 'max(8px, env(safe-area-inset-top, 8px))' }}
      >
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-white/15 bg-[#090e1a]/85 px-2.5 py-1.5 backdrop-blur-md shadow-xl min-w-0">
          {onExitViewerMode ? (
            <button
              type="button"
              onClick={onExitViewerMode}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-slate-300 hover:bg-white/10"
              title="Quay lại giao diện Chủ phòng"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : (
            <a
              href="/"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-slate-300 hover:bg-white/10"
              title="Quay lại giao diện Chủ phòng"
            >
              <ArrowLeft className="h-4 w-4" />
            </a>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-bold text-white max-w-[130px] sm:max-w-[180px]">
                {viewer?.displayName || prefs.displayName}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[9px] font-bold shrink-0 ${
                  wsOpen && hostOnline
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {wsOpen ? (hostOnline ? 'LIVE' : 'CHỜ CHỦ PHÒNG') : 'KẾT NỐI LẠI'}
              </span>
            </div>
            <div className="text-[10px] text-slate-400 truncate max-w-[200px]">
              {worldState.parkName} · +${config.coinsPerMinute}/phút
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <div
            className="flex items-center gap-1.5 rounded-xl border border-cyan-400/25 bg-[#090e1a]/85 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 backdrop-blur-md shadow-lg"
            title="Người chơi đang thấy quanh bạn / tổng trong phòng"
          >
            <Users className="h-3.5 w-3.5 text-cyan-400" />
            <span className="font-mono-num">
              {nearbyPeerCount} quanh bạn · {Math.max(1, roomActiveCount)} phòng
            </span>
          </div>

          <button
            type="button"
            onClick={() => setCameraPov((m) => (m === 'follow' ? 'pov' : 'follow'))}
            className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold backdrop-blur-md shadow-lg ${
              cameraPov === 'pov'
                ? 'border-amber-400/40 bg-amber-500 text-slate-950'
                : 'border-white/15 bg-[#090e1a]/85 text-slate-200 hover:bg-white/10'
            }`}
            title="Chuyển góc nhìn thứ 1 / Theo sau nhân vật"
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{cameraPov === 'pov' ? 'Góc nhìn 1' : 'Theo sau'}</span>
          </button>

          <div className="flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-[#090e1a]/90 px-3 py-1.5 backdrop-blur-md shadow-lg">
            <Coins className="h-4 w-4 text-emerald-300" />
            <span className="font-mono-num text-xs sm:text-sm font-extrabold text-emerald-300">
              ${(viewer?.coins ?? config.welcomeCoins).toLocaleString()}
            </span>
          </div>
        </div>
      </header>

      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-30 w-[min(92vw,420px)] -translate-x-1/2">
          <div
            className={`rounded-xl border px-3.5 py-2 text-center text-xs font-semibold shadow-2xl backdrop-blur-md ${
              toast.ok
                ? 'border-emerald-400/40 bg-[#090e1a]/90 text-emerald-200'
                : 'border-rose-400/40 bg-[#090e1a]/90 text-rose-200'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Nearby Attraction Quick Ticket Prompt */}
      {nearbyBuilding && nearbyDef && (
        <div
          className="pointer-events-auto fixed left-1/2 z-20 -translate-x-1/2"
          style={{ bottom: 'calc(max(12px, env(safe-area-inset-bottom, 12px)) + 54px)' }}
        >
          <div className="flex items-center gap-2.5 rounded-2xl border border-cyan-400/35 bg-[#090e1a]/92 px-3.5 py-2 shadow-2xl backdrop-blur-md">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate max-w-[180px]">
                {nearbyDef.name}
              </div>
              <div className="text-[10px] text-slate-300">
                Vé: <span className="font-mono-num font-bold text-emerald-300">${nearbyBuilding.ticketPrice}</span>
                {' · '}
                {nearbyBuilding.isOpen ? 'Đang mở' : 'Đang đóng'}
              </div>
            </div>
            <button
              type="button"
              disabled={!nearbyBuilding.isOpen}
              onClick={() =>
                sendWs({
                  type: 'viewer:action',
                  kind: 'buy_ticket',
                  buildingUid: nearbyBuilding.uid,
                })
              }
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold ${
                nearbyBuilding.isOpen
                  ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                  : 'bg-slate-700 text-slate-400 cursor-not-allowed'
              }`}
            >
              {nearbyBuilding.isOpen ? 'Mua vé [E]' : 'Đóng cửa'}
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Floating Drawer for Rides, Chat, Gifts, Appearance (Read-Only Visitor Actions) */}
      {openPanel && (
        <div
          className="pointer-events-auto fixed left-1/2 z-30 w-[min(94vw,460px)] -translate-x-1/2 rounded-2xl border border-white/15 bg-[#090e1a]/95 shadow-2xl backdrop-blur-lg flex flex-col max-h-[54dvh]"
          style={{ bottom: 'calc(max(12px, env(safe-area-inset-bottom, 12px)) + 56px)' }}
        >
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
            <span className="text-xs font-bold text-white">
              {openPanel === 'rides'
                ? 'Danh sách Trò chơi & Gian hàng'
                : openPanel === 'social'
                  ? 'Nhắn tin & Biểu cảm'
                  : openPanel === 'gifts'
                    ? 'Tặng quà & Đổi xu'
                    : 'Ngoại hình & Trang phục'}
            </span>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 text-slate-300 hover:bg-white/10"
              aria-label="Đóng bảng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="overflow-y-auto p-3.5 space-y-3">
            {openPanel === 'rides' && (
              <section className="space-y-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={rideSearch}
                      onChange={(e) => setRideSearch(e.target.value)}
                      placeholder="Tìm trò chơi, rạp xiếc, quán ăn..."
                      className="w-full rounded-xl border border-white/10 bg-[#0d1424] pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="rounded-xl border border-white/10 bg-[#0d1424] px-2.5 py-2 text-xs text-white"
                  >
                    <option value="all">Tất cả</option>
                    <option value="rides">Khu vui chơi</option>
                    <option value="entertainment">Giải trí</option>
                    <option value="food">Ẩm thực</option>
                    <option value="services">Dịch vụ</option>
                  </select>
                </div>

                {filteredAttractions.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-[#0d1424] p-5 text-center text-xs text-slate-400">
                    Chủ phòng chưa mở trò chơi nào hoặc không khớp từ khóa.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredAttractions.map((a) => (
                      <div
                        key={a.uid}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0d1424] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{a.name}</div>
                          <div className="text-[11px] text-slate-400">
                            Giá vé: <span className="font-mono-num text-emerald-300">${a.ticketPrice}</span> · Chờ: {a.queueCount}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!a.isOpen}
                          onClick={() =>
                            sendWs({
                              type: 'viewer:action',
                              kind: 'buy_ticket',
                              buildingUid: a.uid,
                            })
                          }
                          className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold ${
                            a.isOpen
                              ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {a.isOpen ? 'Mua vé' : 'Đóng'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {openPanel === 'social' && (
              <section className="space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!chatText.trim()) return;
                    const text = chatText.trim();
                    visitEngineRef.current?.setLocalChat(text);
                    sendWs({ type: 'viewer:action', kind: 'chat', text });
                    setChatText('');
                    showToast(true, 'Đã hiện bong bóng chữ trên đầu!');
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    maxLength={80}
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Nhập tin nhắn hiện trên đầu..."
                    className="flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="flex items-center gap-1 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Gửi
                  </button>
                </form>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleVisitorAction('jump')}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2 text-xs font-semibold hover:bg-white/10"
                  >
                    <Sparkles className="h-4 w-4 text-amber-300" />
                    Nhảy vui vẻ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      visitEngineRef.current?.triggerLocalAction('laugh');
                      sendWs({ type: 'viewer:action', kind: 'emote', emote: 'laugh' });
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2 text-xs font-semibold hover:bg-white/10"
                  >
                    <Laugh className="h-4 w-4 text-emerald-300" />
                    Cười sảng khoái
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      visitEngineRef.current?.triggerLocalAction('take_photo');
                      sendWs({ type: 'viewer:action', kind: 'emote', emote: 'take_photo' });
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2 text-xs font-semibold hover:bg-white/10"
                  >
                    <Camera className="h-4 w-4 text-sky-300" />
                    Chụp ảnh
                  </button>
                  <button
                    type="button"
                    onClick={() => handleVisitorAction('sit')}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2 text-xs font-semibold hover:bg-white/10"
                  >
                    <Heart className="h-4 w-4 text-pink-300" />
                    Ngồi thư giãn
                  </button>
                </div>
              </section>
            )}

            {openPanel === 'gifts' && (
              <section className="space-y-2.5">
                <div className="rounded-xl border border-fuchsia-400/25 bg-fuchsia-500/10 p-2.5 text-[11px] text-fuchsia-200">
                  Quy đổi quà tặng nhận ngay{' '}
                  <span className="font-bold text-emerald-300">+${config.diamondsToGameCoins}/💎</span> tiền xu!
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {giftCatalog.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0d1424] px-3 py-2"
                    >
                      <div>
                        <div className="text-xs font-bold text-white">
                          {g.icon} {g.name} ({g.diamonds}💎)
                        </div>
                        <div className="text-[11px] font-mono-num text-emerald-300">
                          +${(g.diamonds * config.diamondsToGameCoins).toLocaleString()} xu
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => sendWs({ type: 'viewer:convert_gift', giftId: g.id })}
                        className="rounded-xl bg-fuchsia-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-fuchsia-400"
                      >
                        Đổi xu
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {openPanel === 'avatar' && (
              <section className="space-y-3">
                <ViewerCharacterPreview
                  gender={prefs.gender}
                  ageGroup={prefs.ageGroup}
                  petSpecies={prefs.petSpecies}
                  shirtColor={prefs.shirtColor}
                  pantsColor={prefs.pantsColor}
                  hairColor={prefs.hairColor}
                  skinColor={viewer?.skinColor ?? prefs.skinColor}
                  bodyBuild={viewer?.bodyBuild ?? prefs.bodyBuild}
                  outfitStyle={viewer?.outfitStyle ?? 'casual'}
                  wearableAccessories={viewer?.wearableAccessories ?? []}
                  hasHat={prefs.hasHat}
                  hatColor={prefs.hatColor}
                  customAvatarUrl={activeCustomAvatarUrl}
                  heldItem={viewer?.heldItem ?? localHeldItem}
                  seedKey={prefs.viewerKey}
                  heightClass="h-36"
                  compact
                />

                {customAvatars.length > 0 && (
                  <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.06] p-2.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                      <Box className="h-3.5 w-3.5" />
                      Nhân vật 3D của Chủ phòng ({customAvatars.length})
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateCustomization({ customAvatarId: null })}
                        className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
                          !prefs.customAvatarId
                            ? 'bg-cyan-500 text-slate-950'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        Mặc định
                      </button>
                      {customAvatars.map((av) => {
                        const price = av.price ?? 0;
                        const isOwned = price <= 0 || (viewer?.ownedCustomAvatarIds ?? []).includes(av.id);
                        const isActive = prefs.customAvatarId === av.id;
                        return (
                          <button
                            key={av.id}
                            type="button"
                            onClick={() => updateCustomization({ customAvatarId: av.id, gender: av.gender })}
                            className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
                              isActive
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-white/5 text-slate-300 hover:bg-white/10'
                            }`}
                          >
                            <span className="truncate">{av.name}</span>
                            <span className="shrink-0 font-mono-num text-[10px]">
                              {price > 0 ? (isOwned ? 'Đã mở' : `$${price}`) : 'Free'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => updateCustomization({ gender: 'male' })}
                    className={`rounded-xl py-2 text-xs font-bold ${
                      prefs.gender === 'male' ? 'bg-sky-500 text-slate-950' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    ♂ Nam
                  </button>
                  <button
                    type="button"
                    onClick={() => updateCustomization({ gender: 'female' })}
                    className={`rounded-xl py-2 text-xs font-bold ${
                      prefs.gender === 'female' ? 'bg-pink-500 text-white' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    ♀ Nữ
                  </button>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 mb-1">Màu áo</div>
                  <div className="flex flex-wrap gap-2">
                    {SHIRT_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() => updateCustomization({ shirtColor: sw.hex })}
                        className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                          prefs.shirtColor === sw.hex ? 'border-white scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: sw.css }}
                      >
                        {prefs.shirtColor === sw.hex && <Check className="h-3.5 w-3.5 text-slate-950" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                    <span>Màu tóc & Mũ</span>
                    <button
                      type="button"
                      onClick={() => updateCustomization({ hasHat: !prefs.hasHat })}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        prefs.hasHat ? 'bg-amber-500 text-slate-950' : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {prefs.hasHat ? 'Mũ: BẬT' : 'Mũ: TẮT'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {HAIR_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() => updateCustomization({ hairColor: sw.hex })}
                        className={`h-7 w-7 rounded-full border-2 ${
                          prefs.hairColor === sw.hex ? 'border-white scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: sw.css }}
                        title={sw.name}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 mb-1">Màu da</div>
                  <div className="flex flex-wrap gap-1.5">
                    {SKIN_TONE_PRESETS.map((tone) => {
                      const activeSkin = viewer?.skinColor ?? prefs.skinColor;
                      return (
                        <button
                          key={tone.id}
                          type="button"
                          onClick={() => updateCustomization({ skinColor: tone.color })}
                          className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                            activeSkin === tone.color
                              ? 'bg-cyan-500 text-slate-950'
                              : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          <span
                            className="h-3 w-3 rounded-full border border-white/30"
                            style={{ backgroundColor: tone.hex }}
                          />
                          <span>{tone.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 mb-1">Dáng người</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(Object.keys(BODY_BUILD_PRESETS) as BodyBuildType[]).map((buildId) => {
                      const activeBuild = viewer?.bodyBuild ?? prefs.bodyBuild;
                      return (
                        <button
                          key={buildId}
                          type="button"
                          onClick={() => updateCustomization({ bodyBuild: buildId })}
                          className={`rounded-lg py-1.5 text-[11px] font-semibold ${
                            activeBuild === buildId
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          {BODY_BUILD_PRESETS[buildId].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                    <span>Trang phục</span>
                    <span className="font-mono-num text-emerald-300 font-bold">
                      ${Math.floor(viewer?.coins ?? 0).toLocaleString()} xu
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {OUTFIT_CATALOG.map((item) => {
                      const outfitId = item.id as OutfitStyle;
                      const price = Math.max(0, Math.round(cosmeticPrices[outfitId] ?? DEFAULT_COSMETIC_PRICES[outfitId] ?? 0));
                      const isOwned = outfitId === 'casual' || price === 0 || (viewer?.ownedOutfits ?? ['casual']).includes(outfitId);
                      const isEquipped = (viewer?.outfitStyle ?? 'casual') === outfitId && !viewer?.customAvatarId;
                      return (
                        <button
                          key={outfitId}
                          type="button"
                          onClick={() => handleCosmeticAction('outfit', outfitId)}
                          className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold ${
                            isEquipped ? 'bg-cyan-500 text-slate-950' : 'bg-white/5 text-slate-200'
                          }`}
                        >
                          <span className="truncate">{item.label}</span>
                          <span className="shrink-0 font-mono-num text-[10px]">
                            {isEquipped ? 'Mặc' : isOwned ? 'Mở' : `$${price}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 mb-1">Phụ kiện</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ACCESSORY_CATALOG.map((item) => {
                      const accId = item.id as WearableAccessoryId;
                      const price = Math.max(0, Math.round(cosmeticPrices[accId] ?? DEFAULT_COSMETIC_PRICES[accId] ?? 0));
                      const isOwned = price === 0 || (viewer?.ownedAccessories ?? []).includes(accId);
                      const isEquipped = (viewer?.wearableAccessories ?? []).includes(accId);
                      return (
                        <button
                          key={accId}
                          type="button"
                          onClick={() => handleCosmeticAction('accessory', accId)}
                          className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold ${
                            isEquipped ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-slate-200'
                          }`}
                        >
                          <span className="truncate">{item.label}</span>
                          <span className="shrink-0 font-mono-num text-[10px]">
                            {isEquipped ? 'Đang đeo' : isOwned ? 'Mở' : `$${price}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1 text-[11px] text-slate-400 mb-1">
                    <PawPrint className="h-3.5 w-3.5 text-amber-400" />
                    Thú cưng đi theo
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'none', label: 'Không' },
                        { id: 'corgi', label: 'Corgi' },
                        { id: 'retriever', label: 'Golden' },
                        { id: 'poodle', label: 'Poodle' },
                      ] as const
                    ).map((pet) => (
                      <button
                        key={pet.id}
                        type="button"
                        onClick={() => updateCustomization({ petSpecies: pet.id })}
                        className={`rounded-lg py-1.5 text-[11px] font-semibold ${
                          prefs.petSpecies === pet.id ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300'
                        }`}
                      >
                        {pet.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* Bottom-Left Touch Virtual Joystick + Sprint + PC Control Hint */}
      <div
        className="pointer-events-auto fixed bottom-3 left-3 z-20 flex flex-col items-start gap-2"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex items-end gap-2">
          <div
            ref={padRef}
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              handleStickPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (stickActiveRef.current) {
                handleStickPointer(e.clientX, e.clientY);
              }
            }}
            onPointerUp={releaseStick}
            onPointerCancel={releaseStick}
            className="relative flex h-24 w-24 touch-none items-center justify-center rounded-full border-2 border-cyan-400/45 bg-[#090e1a]/75 backdrop-blur-md shadow-xl"
            aria-label="Cần gạt di chuyển nhân vật"
          >
            <Compass className="h-6 w-6 text-slate-600" />
            <div
              className="pointer-events-none absolute h-10 w-10 rounded-full bg-cyan-400 shadow-lg ring-2 ring-white/60"
              style={{
                transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)`,
              }}
            />
          </div>

          <button
            type="button"
            onClick={() => setRunSpeed((v) => !v)}
            className={`flex h-11 items-center gap-1 rounded-xl border px-3 text-xs font-bold backdrop-blur-md shadow-lg ${
              runSpeed
                ? 'border-amber-300 bg-amber-500 text-slate-950'
                : 'border-white/15 bg-[#090e1a]/80 text-slate-200 hover:bg-white/10'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            {runSpeed ? 'Chạy' : 'Đi bộ'}
          </button>
        </div>

        <div className="hidden md:block rounded-lg border border-white/10 bg-[#090e1a]/70 px-2.5 py-1 text-[10px] text-slate-300 backdrop-blur-md">
          WASD di chuyển · Giữ chuột xoay · Cuộn thu phóng · Shift chạy · Space nhảy · E chơi
        </div>
      </div>

      {/* Bottom-Center Compact Visitor Tabs */}
      <nav
        className="pointer-events-auto fixed bottom-3 left-1/2 z-20 -translate-x-1/2 flex items-center gap-1 rounded-2xl border border-white/15 bg-[#090e1a]/88 p-1 shadow-2xl backdrop-blur-md"
        style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <button
          type="button"
          onClick={() => setOpenPanel((p) => (p === 'rides' ? null : 'rides'))}
          className={`flex items-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-bold ${
            openPanel === 'rides' ? 'bg-cyan-500 text-slate-950' : 'text-slate-200 hover:bg-white/10'
          }`}
        >
          <Ticket className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Trò chơi</span>
        </button>
        <button
          type="button"
          onClick={() => setOpenPanel((p) => (p === 'social' ? null : 'social'))}
          className={`flex items-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-bold ${
            openPanel === 'social' ? 'bg-amber-500 text-slate-950' : 'text-slate-200 hover:bg-white/10'
          }`}
        >
          <MessageCircle className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Nhắn tin</span>
        </button>
        <button
          type="button"
          onClick={() => setOpenPanel((p) => (p === 'gifts' ? null : 'gifts'))}
          className={`flex items-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-bold ${
            openPanel === 'gifts' ? 'bg-fuchsia-500 text-white' : 'text-slate-200 hover:bg-white/10'
          }`}
        >
          <Gift className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Quà tặng</span>
        </button>
        <button
          type="button"
          onClick={() => setOpenPanel((p) => (p === 'avatar' ? null : 'avatar'))}
          className={`flex items-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-bold ${
            openPanel === 'avatar' ? 'bg-emerald-500 text-slate-950' : 'text-slate-200 hover:bg-white/10'
          }`}
        >
          <Palette className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Ngoại hình</span>
        </button>
      </nav>

      {/* Bottom-Right Pure-Image Character Action Pad */}
      <div
        className="pointer-events-auto fixed bottom-3 right-3 z-20 select-none"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <VisitorActionCluster
          onAction={handleVisitorAction}
          isSitting={activeActionBadge === 'sit'}
          isLying={activeActionBadge === 'lie'}
          isSleeping={activeActionBadge === 'sleep'}
          isRunning={runSpeed}
          isJumping={activeActionBadge === 'jump'}
          isPickingUp={activeActionBadge === 'pickup'}
          heldItem={viewer?.heldItem ?? localHeldItem}
          compact
        />
      </div>
    </main>
  );
};
