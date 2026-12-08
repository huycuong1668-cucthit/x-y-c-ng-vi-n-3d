import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BUILDING_MAP } from '../data/catalog';
import { normalizeCosmeticPrices } from '../data/cosmetics';
import { useParkStore } from '../store/useParkStore';
import {
  AgeGroup,
  CustomGlbAvatar,
  GenderType,
  HeldItemType,
  LiveAttractionInfo,
  LiveFeedEvent,
  LiveGiftCatalogItem,
  LiveRoomConfig,
  LiveViewerProfile,
  PeerUpdateTuple,
  PetChoice,
  SyncWorldBuilding,
  TikTokLiveStatus,
} from '../types/game';

const ROOM_STORAGE_KEY = 'park_empire_live_room_v1';

const DEFAULT_CONFIG: LiveRoomConfig = {
  coinsPerMinute: 30,
  diamondsToGameCoins: 50,
  diamondsToParkCash: 25,
  welcomeCoins: 100,
  maxLiveViewers: 500,
};

const DEFAULT_GIFT_CATALOG: LiveGiftCatalogItem[] = [
  { id: 'rose', name: 'Hoa hồng', diamonds: 1, icon: '🌹' },
  { id: 'heart', name: 'Thả tim', diamonds: 5, icon: '💖' },
  { id: 'icecream', name: 'Que kem', diamonds: 10, icon: '🍦' },
  { id: 'perfume', name: 'Nước hoa', diamonds: 20, icon: '✨' },
  { id: 'firework', name: 'Pháo hoa', diamonds: 99, icon: '🎆' },
  { id: 'castle', name: 'Lâu đài', diamonds: 500, icon: '🏰' },
  { id: 'lion', name: 'Sư tử vàng', diamonds: 2999, icon: '🦁' },
];

function sanitizeRoomId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned.length >= 3 ? cleaned : 'park-live';
}

function loadSavedRoomId(): string {
  try {
    const saved = window.localStorage.getItem(ROOM_STORAGE_KEY);
    if (saved) return sanitizeRoomId(saved);
  } catch {
    // Ignore storage error
  }
  return 'park-live';
}

export interface SimulateLivePayload {
  kind: 'join' | 'gift' | 'chat';
  displayName?: string;
  gender?: GenderType;
  ageGroup?: AgeGroup;
  petSpecies?: PetChoice;
  customAvatarId?: string | null;
  diamonds?: number;
  giftName?: string;
  text?: string;
}

interface TikTokLiveContextValue {
  roomId: string;
  wsConnected: boolean;
  status: TikTokLiveStatus;
  config: LiveRoomConfig;
  events: LiveFeedEvent[];
  giftCatalog: LiveGiftCatalogItem[];
  customAvatars: CustomGlbAvatar[];
  cosmeticPrices: Record<string, number>;
  viewerShareUrl: string;
  viewerQuickJoinUrl: string;
  connectTikTokHandle: (uniqueId: string) => Promise<{ ok: boolean; error?: string }>;
  disconnectTikTokHandle: () => Promise<void>;
  updateConfig: (partial: Partial<LiveRoomConfig>) => void;
  updateCosmeticPrices: (prices: Record<string, number>) => void;
  grantCoins: (viewerKey: string, amount: number) => void;
  kickViewer: (viewerKey: string) => void;
  simulateEvent: (payload: SimulateLivePayload) => void;
  uploadCustomAvatar: (
    file: File,
    name: string,
    gender: GenderType,
    price?: number,
    requirementNote?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  updateCustomAvatarPricing: (
    id: string,
    price: number,
    requirementNote: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteCustomAvatar: (id: string) => Promise<{ ok: boolean; error?: string }>;
  changeRoomId: (nextRoomId: string) => void;
}

const TikTokLiveContext = createContext<TikTokLiveContextValue | null>(null);

export const TikTokLiveProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [roomId, setRoomId] = useState<string>(loadSavedRoomId);
  const [wsConnected, setWsConnected] = useState(false);
  const [status, setStatus] = useState<TikTokLiveStatus>({
    roomId: loadSavedRoomId(),
    connected: false,
    connecting: false,
    uniqueId: '',
    viewerCount: 0,
    activeGameViewers: 0,
  });
  const [config, setConfig] = useState<LiveRoomConfig>(DEFAULT_CONFIG);
  const [events, setEvents] = useState<LiveFeedEvent[]>([]);
  const [giftCatalog, setGiftCatalog] = useState<LiveGiftCatalogItem[]>(DEFAULT_GIFT_CATALOG);
  const [customAvatars, setCustomAvatars] = useState<CustomGlbAvatar[]>([]);
  const [cosmeticPrices, setCosmeticPrices] = useState<Record<string, number>>(
    () => useParkStore.getState().cosmeticPrices,
  );

  const wsRef = useRef<WebSocket | null>(null);
  const hostTokenRef = useRef<string>('');
  const lastParkSigRef = useRef<string>('');
  const lastWorldSigRef = useRef<string>('');

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const buildAttractionSnapshot = useCallback((): {
    attractions: LiveAttractionInfo[];
    parkTicketPrice: number;
    worldSig: string;
    buildings: SyncWorldBuilding[];
  } => {
    const state = useParkStore.getState();
    const attractions: LiveAttractionInfo[] = [];
    const worldBuildings: SyncWorldBuilding[] = [];
    let bSig = '';

    for (const b of state.buildings) {
      const def = BUILDING_MAP.get(b.defId);
      worldBuildings.push({
        uid: b.uid,
        defId: b.defId,
        x: Math.round(b.x * 100) / 100,
        z: Math.round(b.z * 100) / 100,
        rotation: Math.round(b.rotation * 1000) / 1000,
        scale: b.scale,
        primaryColor: b.primaryColor,
        accentColor: b.accentColor,
        materialFinish: b.materialFinish,
        level: b.level,
        ticketPrice: Math.max(0, Math.round(b.ticketPrice || 0)),
        isOpen: Boolean(b.isOpen),
        queueCount: b.queueCount,
      });
      bSig += `${b.uid}:${b.x.toFixed(1)}:${b.z.toFixed(1)}:${b.rotation.toFixed(2)}:${b.scale}:${b.primaryColor}:${b.accentColor}:${b.materialFinish}:${b.level}:${b.isOpen ? 1 : 0}:${Math.round(b.ticketPrice)};`;

      if (!def) continue;
      if (def.category === 'infrastructure' || def.category === 'decor') continue;
      if (b.defId === 'main_gate' || b.defId.startsWith('parking_')) continue;
      attractions.push({
        uid: b.uid,
        defId: b.defId,
        name: def.name,
        category: def.category,
        ticketPrice: Math.max(0, Math.round(b.ticketPrice || 0)),
        isOpen: Boolean(b.isOpen),
        queueCount: b.queueCount,
        capacity: def.capacity,
      });
    }

    const pSig = state.paths.map((p) => `${p.key}:${p.style}`).join(',');
    const timeBucket = Math.round(state.timeOfDay * 4);
    const worldSig = `${state.parkName}|${state.parkTicketPrice}|${state.weather}|${timeBucket}|${bSig}|${pSig}`;

    return { attractions, parkTicketPrice: state.parkTicketPrice, worldSig, buildings: worldBuildings };
  }, []);

  const syncParkToServer = useCallback(
    (force = false) => {
      if (!hostTokenRef.current) return;
      const state = useParkStore.getState();
      const { attractions, parkTicketPrice, worldSig, buildings } = buildAttractionSnapshot();
      const sig = `${parkTicketPrice}|${attractions
        .map((a) => `${a.uid}:${a.ticketPrice}:${a.isOpen ? 1 : 0}:${a.queueCount}`)
        .join(',')}`;
      const worldChanged = force || worldSig !== lastWorldSigRef.current;
      if (!force && sig === lastParkSigRef.current && !worldChanged) return;
      lastParkSigRef.current = sig;
      if (worldChanged) lastWorldSigRef.current = worldSig;
      sendWs({
        type: 'host:sync_park',
        hostToken: hostTokenRef.current,
        attractions,
        parkTicketPrice,
        ...(worldChanged
          ? {
              world: {
                parkName: state.parkName,
                weather: state.weather,
                timeOfDay: state.timeOfDay,
                buildings,
                paths: state.paths,
              },
            }
          : {}),
      });
    },
    [buildAttractionSnapshot, sendWs],
  );

  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | null = null;
    let backoffMs = 1200;

    const connectWs = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        backoffMs = 1200;
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'host:register',
            roomId,
            hostToken: hostTokenRef.current || undefined,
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
        if (!msg || typeof msg !== 'object') return;
        const type = String(msg.type || '');
        const store = useParkStore.getState();

        if (type === 'host:registered') {
          hostTokenRef.current = typeof msg.hostToken === 'string' ? msg.hostToken : '';
          if (msg.config && typeof msg.config === 'object') {
            setConfig(msg.config as LiveRoomConfig);
          }
          if (msg.status && typeof msg.status === 'object') {
            setStatus(msg.status as TikTokLiveStatus);
          }
          if (Array.isArray(msg.recentEvents)) {
            setEvents((msg.recentEvents as LiveFeedEvent[]).slice(0, 40));
          }
          if (Array.isArray(msg.giftCatalog)) {
            setGiftCatalog(msg.giftCatalog as LiveGiftCatalogItem[]);
          }
          if (Array.isArray(msg.customAvatars)) {
            setCustomAvatars(msg.customAvatars as CustomGlbAvatar[]);
          }
          if (msg.cosmeticPrices && typeof msg.cosmeticPrices === 'object') {
            const currentStorePrices = store.cosmeticPrices;
            // Push saved local admin pricing to server if present, or adopt server prices
            const normalized = normalizeCosmeticPrices(currentStorePrices);
            setCosmeticPrices(normalized);
            sendWs({
              type: 'host:cosmetic_prices',
              hostToken: msg.hostToken,
              cosmeticPrices: normalized,
            });
          }
          if (Array.isArray(msg.viewers)) {
            for (const v of msg.viewers as LiveViewerProfile[]) {
              store.upsertLiveViewer(v);
            }
          }
          syncParkToServer(true);
        } else if (type === 'tiktok:status' && msg.status) {
          setStatus(msg.status as TikTokLiveStatus);
        } else if (type === 'room:config' && msg.config) {
          setConfig(msg.config as LiveRoomConfig);
        } else if (type === 'room:cosmetic_prices' && msg.cosmeticPrices && typeof msg.cosmeticPrices === 'object') {
          const normalized = normalizeCosmeticPrices(msg.cosmeticPrices as Record<string, unknown>);
          setCosmeticPrices(normalized);
          store.setAllCosmeticPrices(normalized);
        } else if (type === 'room:custom_avatars' && Array.isArray(msg.customAvatars)) {
          setCustomAvatars(msg.customAvatars as CustomGlbAvatar[]);
        } else if (type === 'viewer:upsert' && msg.viewer) {
          store.upsertLiveViewer(msg.viewer as LiveViewerProfile);
        } else if (type === 'viewer:remove' && typeof msg.viewerKey === 'string') {
          store.removeLiveViewer(msg.viewerKey);
        } else if (type === 'viewer:positions' && Array.isArray(msg.updates)) {
          store.syncLiveViewerPositions(msg.updates as PeerUpdateTuple[]);
        } else if (type === 'viewer:move' && typeof msg.viewerKey === 'string') {
          store.applyLiveViewerMove(
            msg.viewerKey,
            Number(msg.dx) || 0,
            Number(msg.dz) || 0,
            Boolean(msg.run),
            Number(msg.durationMs) || 450,
          );
        } else if (type === 'viewer:command' && typeof msg.viewerKey === 'string' && msg.command) {
          if (msg.viewer) {
            store.upsertLiveViewer(msg.viewer as LiveViewerProfile);
          }
          store.applyLiveViewerCommand(
            msg.viewerKey,
            msg.command as {
              kind: 'ride' | 'emote' | 'chat' | 'gift';
              buildingUid?: string;
              paidAmount?: number;
              emote?: string;
              heldItem?: HeldItemType;
              text?: string;
            },
          );
        } else if (type === 'viewer:gift' && typeof msg.viewerKey === 'string') {
          if (msg.viewer) {
            store.upsertLiveViewer(msg.viewer as LiveViewerProfile);
          }
          store.applyLiveViewerCommand(msg.viewerKey, {
            kind: 'gift',
            giftName: typeof msg.giftName === 'string' ? msg.giftName : 'Quà tặng',
            diamonds: Number(msg.diamonds) || 1,
            gameCoinsEarned: Number(msg.gameCoinsEarned) || 0,
            parkCashEarned: Number(msg.parkCashEarned) || 0,
          });
        } else if (type === 'viewer:balances' && Array.isArray(msg.updates)) {
          store.syncLiveViewerBalances(
            msg.updates as { viewerKey: string; coins: number; watchEarnings: number; watchSeconds?: number }[],
          );
        } else if (type === 'live:event' && msg.event) {
          const ev = msg.event as LiveFeedEvent;
          setEvents((prev) => [ev, ...prev].slice(0, 40));
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(() => {
            backoffMs = Math.min(6000, Math.round(backoffMs * 1.4));
            connectWs();
          }, backoffMs);
        }
      };
    };

    connectWs();

    const syncInterval = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        syncParkToServer(false);
      }
    }, 1500);

    return () => {
      disposed = true;
      window.clearInterval(syncInterval);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [roomId, syncParkToServer]);

  const connectTikTokHandle = useCallback(
    async (uniqueIdRaw: string): Promise<{ ok: boolean; error?: string }> => {
      const cleaned = uniqueIdRaw.trim();
      if (!cleaned) {
        return { ok: false, error: 'Vui lòng nhập @tên_tài_khoản TikTok cần kết nối.' };
      }
      if (!hostTokenRef.current) {
        return { ok: false, error: 'Kết nối máy chủ Live chưa sẵn sàng, vui lòng thử lại sau giây lát.' };
      }
      try {
        const res = await fetch('/api/tiktok/connect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomId,
            hostToken: hostTokenRef.current,
            uniqueId: cleaned,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string; status?: TikTokLiveStatus };
        if (data.status) setStatus(data.status);
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Không thể kết nối phiên TikTok Live.' };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Lỗi mạng khi gọi máy chủ kết nối TikTok.' };
      }
    },
    [roomId],
  );

  const disconnectTikTokHandle = useCallback(async () => {
    if (!hostTokenRef.current) return;
    try {
      const res = await fetch('/api/tiktok/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId,
          hostToken: hostTokenRef.current,
        }),
      });
      const data = (await res.json()) as { status?: TikTokLiveStatus };
      if (data.status) setStatus(data.status);
    } catch {
      // Ignore network disconnect errors
    }
  }, [roomId]);

  const updateConfig = useCallback(
    (partial: Partial<LiveRoomConfig>) => {
      setConfig((prev) => ({ ...prev, ...partial }));
      if (!hostTokenRef.current) return;
      sendWs({
        type: 'host:config',
        hostToken: hostTokenRef.current,
        config: partial,
      });
    },
    [sendWs],
  );

  const updateCosmeticPrices = useCallback(
    (prices: Record<string, number>) => {
      const normalized = normalizeCosmeticPrices(prices);
      setCosmeticPrices(normalized);
      useParkStore.getState().setAllCosmeticPrices(normalized);
      if (!hostTokenRef.current) return;
      sendWs({
        type: 'host:cosmetic_prices',
        hostToken: hostTokenRef.current,
        cosmeticPrices: normalized,
      });
    },
    [sendWs],
  );

  const grantCoins = useCallback(
    (viewerKey: string, amount: number) => {
      if (!hostTokenRef.current) return;
      sendWs({
        type: 'host:grant_coins',
        hostToken: hostTokenRef.current,
        viewerKey,
        amount,
      });
    },
    [sendWs],
  );

  const kickViewer = useCallback(
    (viewerKey: string) => {
      if (!hostTokenRef.current) return;
      sendWs({
        type: 'host:kick_viewer',
        hostToken: hostTokenRef.current,
        viewerKey,
      });
      useParkStore.getState().removeLiveViewer(viewerKey);
    },
    [sendWs],
  );

  const simulateEvent = useCallback(
    (payload: SimulateLivePayload) => {
      if (!hostTokenRef.current) return;
      sendWs({
        type: 'host:simulate_event',
        hostToken: hostTokenRef.current,
        ...payload,
      });
    },
    [sendWs],
  );

  const uploadCustomAvatar = useCallback(
    async (
      file: File,
      name: string,
      gender: GenderType,
      price = 0,
      requirementNote = '',
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!hostTokenRef.current) {
        return { ok: false, error: 'Kết nối chủ phòng chưa sẵn sàng, vui lòng thử lại.' };
      }
      if (!file.name.toLowerCase().endsWith('.glb')) {
        return { ok: false, error: 'Vui lòng chọn tệp mô hình 3D định dạng .glb' };
      }
      if (file.size > 12 * 1024 * 1024) {
        return { ok: false, error: 'Dung lượng tệp .glb tối đa là 12 MB.' };
      }
      try {
        const buffer = await file.arrayBuffer();
        const res = await fetch('/api/custom-avatars/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'model/gltf-binary',
            'x-room-id': roomId,
            'x-host-token': hostTokenRef.current,
            'x-avatar-name': encodeURIComponent(name.trim() || file.name.replace(/\.glb$/i, '')),
            'x-avatar-gender': gender,
            'x-avatar-price': String(Math.max(0, Math.round(price || 0))),
            'x-avatar-requirement': encodeURIComponent(requirementNote.trim().slice(0, 48)),
          },
          body: buffer,
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          customAvatars?: CustomGlbAvatar[];
        };
        if (Array.isArray(data.customAvatars)) {
          setCustomAvatars(data.customAvatars);
        }
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Tải lên nhân vật 3D thất bại.' };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Lỗi mạng khi tải lên mô hình .glb.' };
      }
    },
    [roomId],
  );

  const updateCustomAvatarPricing = useCallback(
    async (id: string, price: number, requirementNote: string): Promise<{ ok: boolean; error?: string }> => {
      if (!hostTokenRef.current) {
        return { ok: false, error: 'Kết nối chủ phòng chưa sẵn sàng.' };
      }
      try {
        const res = await fetch(`/api/custom-avatars/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-room-id': roomId,
            'x-host-token': hostTokenRef.current,
          },
          body: JSON.stringify({
            price: Math.max(0, Math.round(price || 0)),
            requirementNote: requirementNote.trim().slice(0, 48),
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          customAvatars?: CustomGlbAvatar[];
        };
        if (Array.isArray(data.customAvatars)) {
          setCustomAvatars(data.customAvatars);
        }
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Không thể cập nhật giá nhân vật 3D.' };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Lỗi mạng khi cập nhật giá nhân vật 3D.' };
      }
    },
    [roomId],
  );

  const deleteCustomAvatar = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      if (!hostTokenRef.current) {
        return { ok: false, error: 'Kết nối chủ phòng chưa sẵn sàng.' };
      }
      try {
        const res = await fetch(`/api/custom-avatars/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: {
            'x-room-id': roomId,
            'x-host-token': hostTokenRef.current,
          },
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          customAvatars?: CustomGlbAvatar[];
        };
        if (Array.isArray(data.customAvatars)) {
          setCustomAvatars(data.customAvatars);
        }
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Không thể xóa nhân vật 3D.' };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Lỗi mạng khi xóa nhân vật 3D.' };
      }
    },
    [roomId],
  );

  const prevLiveConnectedRef = useRef(status.connected);
  useEffect(() => {
    if (prevLiveConnectedRef.current !== status.connected) {
      prevLiveConnectedRef.current = status.connected;
      useParkStore.getState().setLiveRoomActive(status.connected);
    }
  }, [status.connected]);

  const changeRoomId = useCallback((nextRoomId: string) => {
    const clean = sanitizeRoomId(nextRoomId);
    try {
      window.localStorage.setItem(ROOM_STORAGE_KEY, clean);
    } catch {
      // Ignore storage error
    }
    hostTokenRef.current = '';
    lastParkSigRef.current = '';
    lastWorldSigRef.current = '';
    setCustomAvatars([]);
    setRoomId(clean);
  }, []);

  const viewerShareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/visit?room=${encodeURIComponent(roomId)}`;
  }, [roomId]);

  const viewerQuickJoinUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/visit?room=${encodeURIComponent(roomId)}&auto=1`;
  }, [roomId]);

  const value = useMemo<TikTokLiveContextValue>(
    () => ({
      roomId,
      wsConnected,
      status,
      config,
      events,
      giftCatalog,
      customAvatars,
      cosmeticPrices,
      viewerShareUrl,
      viewerQuickJoinUrl,
      connectTikTokHandle,
      disconnectTikTokHandle,
      updateConfig,
      updateCosmeticPrices,
      grantCoins,
      kickViewer,
      simulateEvent,
      uploadCustomAvatar,
      updateCustomAvatarPricing,
      deleteCustomAvatar,
      changeRoomId,
    }),
    [
      roomId,
      wsConnected,
      status,
      config,
      events,
      giftCatalog,
      customAvatars,
      cosmeticPrices,
      viewerShareUrl,
      viewerQuickJoinUrl,
      connectTikTokHandle,
      disconnectTikTokHandle,
      updateConfig,
      updateCosmeticPrices,
      grantCoins,
      kickViewer,
      simulateEvent,
      uploadCustomAvatar,
      updateCustomAvatarPricing,
      deleteCustomAvatar,
      changeRoomId,
    ],
  );

  return <TikTokLiveContext.Provider value={value}>{children}</TikTokLiveContext.Provider>;
};

export function useTikTokLive(): TikTokLiveContextValue {
  const ctx = useContext(TikTokLiveContext);
  if (!ctx) {
    throw new Error('useTikTokLive must be used inside TikTokLiveProvider');
  }
  return ctx;
}
