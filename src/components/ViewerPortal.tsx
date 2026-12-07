import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Compass,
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
  Zap,
} from 'lucide-react';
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
  PetChoice,
} from '../types/game';
import { VisitorActionCluster } from './NpcActionPad';
import { ViewerCharacterPreview } from './ViewerCharacterPreview';

const VIEWER_PROFILE_KEY = 'park_empire_viewer_profile_v1';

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

function loadSavedPrefs(): SavedViewerPrefs {
  const randomKey = `web_${Math.random().toString(36).slice(2, 10)}`;
  try {
    const raw = window.localStorage.getItem(VIEWER_PROFILE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<SavedViewerPrefs>;
      return {
        viewerKey: typeof p.viewerKey === 'string' && p.viewerKey.trim() ? p.viewerKey : randomKey,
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
    viewerKey: randomKey,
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
  const [show3dPreview, setShow3dPreview] = useState(true);

  const [viewer, setViewer] = useState<LiveViewerProfile | null>(null);
  const [attractions, setAttractions] = useState<LiveAttractionInfo[]>([]);
  const [customAvatars, setCustomAvatars] = useState<CustomGlbAvatar[]>([]);
  const [cosmeticPrices, setCosmeticPrices] = useState<Record<string, number>>(() => ({
    ...DEFAULT_COSMETIC_PRICES,
  }));
  const [config, setConfig] = useState<LiveRoomConfig>({
    coinsPerMinute: 30,
    diamondsToGameCoins: 50,
    diamondsToParkCash: 25,
    welcomeCoins: 100,
    maxLiveViewers: 60,
  });
  const [giftCatalog, setGiftCatalog] = useState<LiveGiftCatalogItem[]>([]);
  const [activeTab, setActiveTab] = useState<ViewerTab>('rides');
  const [rideSearch, setRideSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [chatText, setChatText] = useState('');
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [runSpeed, setRunSpeed] = useState(false);
  const [localHeldItem, setLocalHeldItem] = useState<HeldItemType>('none');
  const [previewPose, setPreviewPose] = useState<{ action: CharacterAnimAction; seq: number } | null>(null);
  const [activeActionBadge, setActiveActionBadge] = useState<NpcActionKind | null>(null);

  // Virtual joystick UI state
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const stickDirRef = useRef<{ dx: number; dz: number; active: boolean }>({ dx: 0, dz: 0, active: false });
  const padRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const prefsRef = useRef<SavedViewerPrefs>(prefs);
  prefsRef.current = prefs;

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
        if (type === 'viewer:welcome') {
          if (msg.viewer) {
            const v = msg.viewer as LiveViewerProfile;
            setViewer(v);
            if (v.heldItem) setLocalHeldItem(v.heldItem);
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

  // Push joystick movement pulses every 150ms while held
  useEffect(() => {
    if (!joined) return;
    const timer = window.setInterval(() => {
      const dir = stickDirRef.current;
      if (!dir.active) return;
      if (Math.hypot(dir.dx, dir.dz) < 0.1) return;
      sendWs({
        type: 'viewer:move',
        dx: dir.dx,
        dz: dir.dz,
        run: runSpeed,
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, [joined, runSpeed, sendWs]);

  // Keyboard WASD / Arrows support for desktop viewer testers
  useEffect(() => {
    if (!joined) return;
    const pressed = new Set<string>();
    const updateFromKeys = () => {
      let dx = 0;
      let dz = 0;
      if (pressed.has('w') || pressed.has('arrowup')) dz -= 1;
      if (pressed.has('s') || pressed.has('arrowdown')) dz += 1;
      if (pressed.has('a') || pressed.has('arrowleft')) dx -= 1;
      if (pressed.has('d') || pressed.has('arrowright')) dx += 1;
      const len = Math.hypot(dx, dz);
      if (len > 0) {
        stickDirRef.current = { dx: dx / len, dz: dz / len, active: true };
        setStickOffset({ x: (dx / len) * 28, y: (dz / len) * 28 });
      } else {
        stickDirRef.current = { dx: 0, dz: 0, active: false };
        setStickOffset({ x: 0, y: 0 });
      }
    };
    const onDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        pressed.add(k);
        updateFromKeys();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (pressed.delete(k)) updateFromKeys();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [joined]);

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
    stickDirRef.current = { dx: nx, dz: ny, active: true };
  };

  const releaseStick = () => {
    stickDirRef.current = { dx: 0, dz: 0, active: false };
    setStickOffset({ x: 0, y: 0 });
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
      sendWs({ type: 'viewer:action', kind: 'emote', emote: action });
      setActiveActionBadge(action);

      if (action === 'run') {
        setRunSpeed((prev) => {
          const next = !prev;
          setPreviewPose((p) => ({ action: next ? 'run' : 'walk', seq: (p?.seq ?? 0) + 1 }));
          return next;
        });
      } else if (action === 'sit') {
        setPreviewPose((p) => ({
          action: p?.action === 'sit' ? 'idle' : 'sit',
          seq: (p?.seq ?? 0) + 1,
        }));
      } else if (action === 'jump') {
        setPreviewPose((p) => ({ action: 'jump', seq: (p?.seq ?? 0) + 1 }));
      } else if (action === 'pickup') {
        setPreviewPose((p) => ({ action: 'pickup', seq: (p?.seq ?? 0) + 1 }));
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
          setPreviewPose((p) => ({ action: next === 'camera' ? 'take_photo' : 'talk', seq: (p?.seq ?? 0) + 1 }));
          return next;
        });
      }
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

  const selectedCustomAvatar = useMemo(() => {
    if (!prefs.customAvatarId) return null;
    return customAvatars.find((a) => a.id === prefs.customAvatarId) || null;
  }, [customAvatars, prefs.customAvatarId]);

  const activeCustomAvatarUrl = prefs.customAvatarId
    ? selectedCustomAvatar?.url ||
      (viewer?.customAvatarId === prefs.customAvatarId ? viewer?.customAvatarUrl : null) ||
      null
    : null;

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
                <p className="text-[11px] text-slate-400">Phòng #{roomId} · Xem trước nhân vật 3D</p>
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
            Xem Live & Vào Công Viên Ngay (1 Chạm)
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
                Tên TikTok hiển thị trên đầu nhân vật (không bắt buộc)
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

  return (
    <main className="min-h-[100dvh] bg-[#080c14] text-slate-100 flex flex-col pb-safe">
      {/* Top Status Bar */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0d1424] px-3 py-2.5">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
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
                <span className={viewer?.gender === 'female' ? 'text-pink-300 font-bold text-sm truncate' : 'text-sky-300 font-bold text-sm truncate'}>
                  {viewer?.gender === 'female' ? '♀' : '♂'} {viewer?.displayName || prefs.displayName}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                    wsOpen && hostOnline
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {wsOpen ? (hostOnline ? 'LIVE' : 'CHỜ CHỦ PHÒNG') : 'KẾT NỐI LẠI'}
                </span>
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                Xem Live thưởng +${config.coinsPerMinute}/phút · Đã nhận +${viewer?.watchEarnings || 0}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-1.5 shrink-0">
            <Coins className="h-4 w-4 text-emerald-300" />
            <span className="font-mono-num text-sm font-extrabold text-emerald-300">
              ${(viewer?.coins ?? config.welcomeCoins).toLocaleString()}
            </span>
          </div>
        </div>
      </header>

      {toast && (
        <div className="mx-auto mt-2 w-[min(94vw,540px)]">
          <div
            className={`rounded-xl border px-3 py-2 text-xs font-medium ${
              toast.ok
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 p-3">
        {/* Interactive 3D Character Card so viewer always sees their 3D model */}
        <section className="rounded-2xl border border-white/10 bg-[#0d1424] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-white">
              <User className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
              <span className="truncate">
                Nhân vật 3D của bạn
                {selectedCustomAvatar ? ` · ${selectedCustomAvatar.name}` : ''}
              </span>
              {selectedCustomAvatar && (
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono-num text-[10px] font-bold ${
                    (selectedCustomAvatar.price ?? 0) > 0
                      ? (viewer?.ownedCustomAvatarIds ?? []).includes(selectedCustomAvatar.id)
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                      : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {(selectedCustomAvatar.price ?? 0) > 0
                    ? (viewer?.ownedCustomAvatarIds ?? []).includes(selectedCustomAvatar.id)
                      ? 'Đã mở'
                      : `$${selectedCustomAvatar.price?.toLocaleString()} xu`
                    : 'Miễn phí'}
                </span>
              )}
              {selectedCustomAvatar?.requirementNote && (
                <span className="hidden sm:inline truncate rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-200">
                  {selectedCustomAvatar.requirementNote}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShow3dPreview((v) => !v)}
              className="flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/10"
            >
              {show3dPreview ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  Thu gọn
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Hiện hình 3D
                </>
              )}
            </button>
          </div>
          {(show3dPreview || activeTab === 'avatar') && (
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
              externalPose={previewPose}
              seedKey={prefs.viewerKey}
              heightClass={activeTab === 'avatar' ? 'h-48' : 'h-36'}
              compact={activeTab !== 'avatar'}
            />
          )}
        </section>
        {/* Movement Joystick Card */}
        <section className="rounded-2xl border border-white/10 bg-[#0d1424] p-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              ref={padRef}
              onPointerDown={(e) => {
                (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                handleStickPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (e.buttons > 0 || stickDirRef.current.active) {
                  handleStickPointer(e.clientX, e.clientY);
                }
              }}
              onPointerUp={releaseStick}
              onPointerCancel={releaseStick}
              className="relative flex h-24 w-24 shrink-0 touch-none items-center justify-center rounded-full border border-cyan-400/35 bg-slate-950/80"
            >
              <Compass className="h-6 w-6 text-slate-700" />
              <div
                className="pointer-events-none absolute h-10 w-10 rounded-full bg-cyan-400 shadow-lg"
                style={{
                  transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)`,
                }}
              />
            </div>

            <div className="space-y-1">
              <div className="text-xs font-bold text-white">Điều khiển nhân vật</div>
              <p className="text-[11px] text-slate-400">
                Kéo nút tròn hoặc nhấn phím WASD để đi dạo tự do trong công viên 3D.
              </p>
              <button
                type="button"
                onClick={() => setRunSpeed((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                  runSpeed ? 'bg-amber-500 text-slate-950' : 'bg-white/10 text-slate-300'
                }`}
              >
                <Zap className="h-3 w-3" />
                {runSpeed ? 'Đang chạy nhanh' : 'Đi bộ thường'}
              </button>
            </div>
          </div>
        </section>

        {/* Action Navigation Tabs */}
        <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-[#0d1424] p-1 border border-white/10">
          <button
            type="button"
            onClick={() => setActiveTab('rides')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-bold ${
              activeTab === 'rides' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
            }`}
          >
            <Ticket className="h-3.5 w-3.5" />
            Trò chơi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('social')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-bold ${
              activeTab === 'social' ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
            }`}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            Tương tác
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('gifts')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-bold ${
              activeTab === 'gifts' ? 'bg-fuchsia-500 text-white' : 'text-slate-300'
            }`}
          >
            <Gift className="h-3.5 w-3.5" />
            Quà tặng
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('avatar')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-bold ${
              activeTab === 'avatar' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300'
            }`}
          >
            <Palette className="h-3.5 w-3.5" />
            Ngoại hình
          </button>
        </div>

        {/* Tab Panels */}
        {activeTab === 'rides' && (
          <section className="space-y-2.5">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={rideSearch}
                  onChange={(e) => setRideSearch(e.target.value)}
                  placeholder="Tìm trò chơi, rạp xiếc, khách sạn..."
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
                <option value="service">Dịch vụ</option>
              </select>
            </div>

            {filteredAttractions.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#0d1424] p-6 text-center text-xs text-slate-400">
                Chủ phòng chưa mở trò chơi nào hoặc không khớp từ khóa tìm kiếm.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredAttractions.map((a) => (
                  <div
                    key={a.uid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0d1424] px-3.5 py-2.5"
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
                      className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold ${
                        a.isOpen
                          ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {a.isOpen ? 'Mua vé & Chơi' : 'Đang đóng'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'social' && (
          <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0d1424] p-4">
            <div className="text-xs font-bold text-white">Gửi lời nhắn hiện bong bóng chữ trên đầu</div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatText.trim()) return;
                sendWs({ type: 'viewer:action', kind: 'chat', text: chatText.trim() });
                setChatText('');
                showToast(true, 'Đã gửi tin nhắn lên màn hình công viên!');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                maxLength={80}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Nhập lời chào chủ phòng hoặc bạn bè..."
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

            <div className="text-xs font-bold text-white pt-1">Biểu cảm nhân vật 3D</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => sendWs({ type: 'viewer:action', kind: 'emote', emote: 'celebrate' })}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2.5 text-xs font-semibold hover:bg-white/10"
              >
                <Sparkles className="h-4 w-4 text-amber-300" />
                Cổ vũ náo nhiệt
              </button>
              <button
                type="button"
                onClick={() => sendWs({ type: 'viewer:action', kind: 'emote', emote: 'laugh' })}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2.5 text-xs font-semibold hover:bg-white/10"
              >
                <Laugh className="h-4 w-4 text-emerald-300" />
                Cười vui vẻ
              </button>
              <button
                type="button"
                onClick={() => sendWs({ type: 'viewer:action', kind: 'emote', emote: 'take_photo' })}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2.5 text-xs font-semibold hover:bg-white/10"
              >
                <Camera className="h-4 w-4 text-sky-300" />
                Chụp ảnh kỷ niệm
              </button>
              <button
                type="button"
                onClick={() => sendWs({ type: 'viewer:action', kind: 'emote', emote: 'sit' })}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2.5 text-xs font-semibold hover:bg-white/10"
              >
                <Heart className="h-4 w-4 text-pink-300" />
                Nghỉ chân thư giãn
              </button>
            </div>
          </section>
        )}

        {activeTab === 'gifts' && (
          <section className="space-y-2.5">
            <div className="rounded-xl border border-fuchsia-400/25 bg-fuchsia-500/10 p-3 text-[11px] text-fuchsia-200">
              Tặng quà trên TikTok Live hoặc quy đổi vật phẩm bên dưới để nhận ngay{' '}
              <span className="font-bold text-emerald-300">+${config.diamondsToGameCoins}/💎</span> tiền game và tăng quỹ chủ phòng!
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {giftCatalog.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0d1424] px-3 py-2.5"
                >
                  <div>
                    <div className="text-xs font-bold text-white">
                      {g.icon} {g.name} ({g.diamonds}💎)
                    </div>
                    <div className="text-[11px] font-mono-num text-emerald-300">
                      +${(g.diamonds * config.diamondsToGameCoins).toLocaleString()} tiền game
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => sendWs({ type: 'viewer:convert_gift', giftId: g.id })}
                    className="rounded-xl bg-fuchsia-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-fuchsia-400"
                  >
                    Tặng & Đổi
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'avatar' && (
          <section className="space-y-3.5 rounded-2xl border border-white/10 bg-[#0d1424] p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <User className="h-4 w-4 text-emerald-400" />
              Chỉnh diện mạo nhân vật 3D theo thời gian thực
            </div>

            {customAvatars.length > 0 && (
              <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.06] p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                  <Box className="h-3.5 w-3.5" />
                  Mẫu nhân vật 3D của Chủ phòng ({customAvatars.length})
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateCustomization({ customAvatarId: null })}
                    className={`rounded-lg px-2.5 py-2 text-[11px] font-semibold ${
                      !prefs.customAvatarId
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    Nhân vật mặc định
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
                        className={`flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-semibold ${
                          isActive
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{av.name}</span>
                        <span
                          className={`shrink-0 font-mono-num text-[10px] ${
                            isActive
                              ? 'text-slate-900'
                              : isOwned
                                ? 'text-emerald-300'
                                : 'text-amber-300'
                          }`}
                        >
                          {price > 0 ? (isOwned ? 'Đã mở' : `$${price}`) : 'Miễn phí'}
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
              <div className="text-[11px] text-slate-400 mb-1">Độ tuổi</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'child', label: 'Trẻ em' },
                    { id: 'teen', label: 'Thiếu niên' },
                    { id: 'adult', label: 'Người lớn' },
                    { id: 'senior', label: 'Cao tuổi' },
                  ] as const
                ).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => updateCustomization({ ageGroup: a.id })}
                    className={`rounded-lg py-2 text-[11px] font-semibold ${
                      prefs.ageGroup === a.id ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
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
                    className={`rounded-lg py-2 text-[11px] font-semibold ${
                      prefs.petSpecies === pet.id ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {pet.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">Màu áo</div>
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
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                <span>Màu tóc & Mũ</span>
                <button
                  type="button"
                  onClick={() => updateCustomization({ hasHat: !prefs.hasHat })}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${
                    prefs.hasHat ? 'bg-amber-500 text-slate-950' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {prefs.hasHat ? 'Đội mũ: BẬT' : 'Đội mũ: TẮT'}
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
              <div className="text-[11px] text-slate-400 mb-1.5">Màu da nhân vật</div>
              <div className="flex flex-wrap gap-1.5">
                {SKIN_TONE_PRESETS.map((tone) => {
                  const activeSkin = viewer?.skinColor ?? prefs.skinColor;
                  return (
                    <button
                      key={tone.id}
                      type="button"
                      onClick={() => updateCustomization({ skinColor: tone.color })}
                      className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                        activeSkin === tone.color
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
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">Dáng người</div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                {(Object.keys(BODY_BUILD_PRESETS) as BodyBuildType[]).map((buildId) => {
                  const activeBuild = viewer?.bodyBuild ?? prefs.bodyBuild;
                  return (
                    <button
                      key={buildId}
                      type="button"
                      onClick={() => updateCustomization({ bodyBuild: buildId })}
                      className={`rounded-lg py-2 text-[11px] font-semibold ${
                        activeBuild === buildId
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {BODY_BUILD_PRESETS[buildId].label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                <span>Trang phục Nam & Nữ (Mua bằng xu)</span>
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
                      className={`flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold ${
                        isEquipped
                          ? 'bg-cyan-500 text-slate-950'
                          : 'bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      <span
                        className={`shrink-0 font-mono-num text-[10px] ${
                          isEquipped
                            ? 'text-slate-900'
                            : isOwned
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                        }`}
                      >
                        {isEquipped ? 'Đang mặc' : isOwned ? 'Đã mở' : `$${price}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">Phụ kiện đeo (Mua bằng xu)</div>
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
                      className={`flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold ${
                        isEquipped
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      <span
                        className={`shrink-0 font-mono-num text-[10px] ${
                          isEquipped
                            ? 'text-slate-900'
                            : isOwned
                              ? 'text-cyan-300'
                              : 'text-amber-300'
                        }`}
                      >
                        {isEquipped ? 'Đang đeo ✓' : isOwned ? 'Đã mở' : `$${price}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Right-corner pure-image character action pad */}
      <div
        className="fixed bottom-4 right-3 z-30 select-none"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <VisitorActionCluster
          onAction={handleVisitorAction}
          isSitting={previewPose?.action === 'sit'}
          isRunning={runSpeed}
          isJumping={activeActionBadge === 'jump' && previewPose?.action === 'jump'}
          isPickingUp={activeActionBadge === 'pickup' && previewPose?.action === 'pickup'}
          heldItem={viewer?.heldItem ?? localHeldItem}
          compact
        />
      </div>
    </main>
  );
};
