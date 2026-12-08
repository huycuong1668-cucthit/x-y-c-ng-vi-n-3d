import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Battery,
  Check,
  Coins,
  Compass,
  Eye,
  Flame,
  Gift,
  GripVertical,
  Hand,
  HeartPulse,
  Lock,
  LogOut,
  MessageSquare,
  RotateCcw,
  Send,
  Shirt,
  Sparkles,
  Ticket,
  User,
  Utensils,
  Zap,
} from 'lucide-react';
import { BUILDING_MAP } from '../data/catalog';
import {
  ACCESSORY_CATALOG,
  BODY_BUILD_PRESETS,
  BodyBuildType,
  DEFAULT_COSMETIC_PRICES,
  OUTFIT_CATALOG,
  OutfitStyle,
  SKIN_TONE_PRESETS,
  WearableAccessoryId,
} from '../data/cosmetics';
import { inputBridge } from '../engine/inputBridge';
import { useDeviceProfile } from '../hooks/useDeviceProfile';
import { useDraggableHud } from '../hooks/useDraggableHud';
import { useTikTokLive } from '../hooks/useTikTokLive';
import { getNpcLivingNeedsPercent, useParkStore } from '../store/useParkStore';
import { AgeGroup, CustomGlbAvatar, GenderType, PetSpecies } from '../types/game';
import { ViewerCharacterPreview } from './ViewerCharacterPreview';

type ActiveDrawer = 'chat' | 'gift' | 'rides' | 'avatar' | null;

const SHIRT_COLORS = [0x06b6d4, 0xf43f5e, 0xf59e0b, 0x10b981, 0x3b82f6, 0x8b5cf6, 0xf8fafc, 0x1e293b];
const PANTS_COLORS = [0x1e293b, 0x0f172a, 0x334155, 0x1d4ed8, 0x78350f, 0x475569];
const HAIR_COLORS = [0x1f2937, 0x451a03, 0x92400e, 0xf59e0b, 0xe2e8f0, 0xf43f5e];

const QUICK_CHATS = ['Xin chào!', 'Vui quá đi!', 'Đẹp tuyệt!', 'Bắn pháo hoa đi!'];

const PLAYER_GIFTS = [
  { id: 'rose', name: 'Hoa hồng', diamonds: 1, coins: 15, parkCash: 20, fireworks: false },
  { id: 'heart', name: 'Thả tim', diamonds: 5, coins: 75, parkCash: 90, fireworks: false },
  { id: 'ice_cream', name: 'Que kem', diamonds: 10, coins: 160, parkCash: 180, fireworks: false },
  { id: 'perfume', name: 'Nước hoa', diamonds: 20, coins: 350, parkCash: 400, fireworks: false },
  { id: 'fireworks', name: 'Pháo hoa', diamonds: 99, coins: 1800, parkCash: 2200, fireworks: true },
  { id: 'castle', name: 'Lâu đài', diamonds: 500, coins: 9500, parkCash: 12000, fireworks: true },
  { id: 'lion', name: 'Sư tử vàng', diamonds: 2999, coins: 60000, parkCash: 75000, fireworks: true },
];

const PET_CHOICES: { id: PetSpecies | 'none'; label: string }[] = [
  { id: 'none', label: 'Không' },
  { id: 'corgi', label: 'Corgi' },
  { id: 'retriever', label: 'Golden' },
  { id: 'poodle', label: 'Poodle' },
];

const AGE_CHOICES: { id: AgeGroup; label: string }[] = [
  { id: 'child', label: 'Trẻ em' },
  { id: 'teen', label: 'Thiếu niên' },
  { id: 'adult', label: 'Người lớn' },
  { id: 'senior', label: 'Cao tuổi' },
];

function hexCss(num: number): string {
  return `#${(num & 0xffffff).toString(16).padStart(6, '0')}`;
}

export const PlayerModeHud: React.FC = () => {
  const { isCompactLayout, isPhone } = useDeviceProfile();
  const { customAvatars } = useTikTokLive();

  const activePlayerNpcId = useParkStore((s) => s.activePlayerNpcId);
  const npcs = useParkStore((s) => s.npcs);
  const buildings = useParkStore((s) => s.buildings);
  const cosmeticPrices = useParkStore((s) => s.cosmeticPrices);
  const followTarget = useParkStore((s) => s.followTarget);
  const playerHandsFree = useParkStore((s) => s.playerHandsFree);
  const exitPlayerMode = useParkStore((s) => s.exitPlayerMode);
  const setFollowTarget = useParkStore((s) => s.setFollowTarget);
  const triggerNpcAction = useParkStore((s) => s.triggerNpcAction);
  const interactPlayerWithBuilding = useParkStore((s) => s.interactPlayerWithBuilding);
  const exitPlayerActivity = useParkStore((s) => s.exitPlayerActivity);
  const sendPlayerChat = useParkStore((s) => s.sendPlayerChat);
  const sendPlayerGift = useParkStore((s) => s.sendPlayerGift);
  const updatePlayerAppearance = useParkStore((s) => s.updatePlayerAppearance);
  const selectOrBuyPlayerCosmetic = useParkStore((s) => s.selectOrBuyPlayerCosmetic);
  const selectPlayerCustomAvatar = useParkStore((s) => s.selectPlayerCustomAvatar);
  const togglePlayerHandsFree = useParkStore((s) => s.togglePlayerHandsFree);
  const consumePlayerHeldItem = useParkStore((s) => s.consumePlayerHeldItem);
  const goToNearestNeedVenue = useParkStore((s) => s.goToNearestNeedVenue);
  const reviveFaintedPlayer = useParkStore((s) => s.reviveFaintedPlayer);

  const identityDrag = useDraggableHud({ storageKey: 'park_player_hud_identity_v1' });
  const needsDrag = useDraggableHud({ storageKey: 'park_player_hud_needs_v1' });
  const controlsDrag = useDraggableHud({ storageKey: 'park_player_hud_controls_v1' });

  const playerNpc = useMemo(
    () => (activePlayerNpcId !== null ? npcs.find((n) => n.id === activePlayerNpcId) ?? null : null),
    [npcs, activePlayerNpcId],
  );

  const [drawer, setDrawer] = useState<ActiveDrawer>(null);
  const [chatText, setChatText] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [sprintLocked, setSprintLocked] = useState(false);
  const [inspectedAvatarId, setInspectedAvatarId] = useState<string | null | undefined>(undefined);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);

  // Virtual Analog Joystick state
  const joyBaseRef = useRef<HTMLDivElement>(null);
  const joyPointerId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    if (playerNpc?.displayName && !nameDraft) {
      setNameDraft(playerNpc.displayName);
    }
  }, [playerNpc?.displayName, nameDraft]);

  useEffect(() => {
    inputBridge.joystickRun = sprintLocked;
    return () => {
      inputBridge.joystickMove.x = 0;
      inputBridge.joystickMove.y = 0;
      inputBridge.joystickRun = false;
    };
  }, [sprintLocked]);

  // Nearest open interactable building within reach
  const nearbyBuilding = useMemo(() => {
    if (!playerNpc) return null;
    let best: { uid: string; name: string; price: number; dist: number; category: string } | null = null;
    for (const b of buildings) {
      if (!b.isOpen || b.condition <= 15) continue;
      const def = BUILDING_MAP.get(b.defId);
      if (!def) continue;
      const reach = Math.max(def.size[0], def.size[1]) * b.scale * 0.5 + 5.6;
      const d = Math.hypot(b.x - playerNpc.x, b.z - playerNpc.z);
      if (d <= reach && (!best || d < best.dist)) {
        best = {
          uid: b.uid,
          name: def.name,
          price: def.id === 'atm_kiosk' ? 0 : b.ticketPrice,
          dist: d,
          category: def.category,
        };
      }
    }
    return best;
  }, [buildings, playerNpc]);

  // Open rides & services list sorted by distance
  const interactableBuildings = useMemo(() => {
    if (!playerNpc) return [];
    const list: { uid: string; name: string; price: number; dist: number; category: string; activeGuests: number }[] = [];
    for (const b of buildings) {
      if (!b.isOpen || b.condition <= 15) continue;
      const def = BUILDING_MAP.get(b.defId);
      if (!def) continue;
      if (def.category !== 'rides' && def.category !== 'entertainment' && def.category !== 'services') continue;
      list.push({
        uid: b.uid,
        name: def.name,
        price: def.id === 'atm_kiosk' ? 0 : b.ticketPrice,
        dist: Math.round(Math.hypot(b.x - playerNpc.x, b.z - playerNpc.z)),
        category: def.category,
        activeGuests: b.activeGuests ?? 0,
      });
    }
    list.sort((a, b) => a.dist - b.dist);
    return list;
  }, [buildings, playerNpc]);

  // Hotkeys: Space to jump, E to interact with nearest building
  useEffect(() => {
    if (activePlayerNpcId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        triggerNpcAction(activePlayerNpcId, 'jump');
      } else if (e.code === 'KeyE' && nearbyBuilding) {
        e.preventDefault();
        interactPlayerWithBuilding(nearbyBuilding.uid);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePlayerNpcId, nearbyBuilding, triggerNpcAction, interactPlayerWithBuilding]);

  const updateJoystick = useCallback((clientX: number, clientY: number) => {
    const el = joyBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.36;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = dist > maxR && dist > 0.001 ? maxR / dist : 1;
    const ox = dx * clamped;
    const oy = dy * clamped;
    setKnobOffset({ x: ox, y: oy });
    inputBridge.joystickMove.x = ox / maxR;
    inputBridge.joystickMove.y = -oy / maxR;
  }, []);

  const resetJoystick = useCallback(() => {
    joyPointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    inputBridge.joystickMove.x = 0;
    inputBridge.joystickMove.y = 0;
  }, []);

  if (!playerNpc) return null;

  const isPov = followTarget?.mode === 'pov';
  const toggleCameraView = () => {
    setFollowTarget({
      kind: 'npc',
      id: playerNpc.id,
      mode: isPov ? 'follow' : 'pov',
    });
  };

  const activeTargetBuilding = playerNpc.targetBuildingUid
    ? buildings.find((b) => b.uid === playerNpc.targetBuildingUid)
    : null;
  const activeTargetName = activeTargetBuilding
    ? BUILDING_MAP.get(activeTargetBuilding.defId)?.name
    : undefined;

  const isInVenueActivity =
    !!playerNpc.targetBuildingUid &&
    (playerNpc.state === 'riding' ||
      playerNpc.state === 'eating' ||
      playerNpc.state === 'shopping' ||
      playerNpc.state === 'resting' ||
      playerNpc.state === 'photo');

  const energyPct = Math.max(0, Math.min(100, Math.round(playerNpc.energy ?? 100)));
  const livingPct = getNpcLivingNeedsPercent(playerNpc);
  const isEnergyLow = energyPct < 25;
  const isLivingLow = livingPct < 25;
  const isFainted = Boolean(playerNpc.isFainted);
  const isYielding = Boolean(playerNpc.isYieldingVehicle);
  const canConsumeHeld =
    playerNpc.heldItem === 'ice_cream' ||
    playerNpc.heldItem === 'drink' ||
    playerNpc.heldItem === 'coffee' ||
    playerNpc.heldItem === 'popcorn' ||
    playerNpc.heldItem === 'food_tray';

  const statusLabel = isFainted
    ? 'Đang bị xỉu — Cần hồi sức!'
    : isYielding
      ? 'Đang nhường xe / đoàn diễu binh'
      : playerNpc.animAction === 'sleep' && (playerNpc.animTimer ?? 0) > 0
        ? 'Đang ngủ (+5 năng lượng/s)'
        : playerNpc.animAction === 'lie' && (playerNpc.animTimer ?? 0) > 0
          ? 'Đang nằm nghỉ (+2 năng lượng/s)'
          : playerNpc.state === 'riding'
            ? `Đang chơi ${activeTargetName || 'trò chơi'}`
            : playerNpc.state === 'eating'
              ? activeTargetName
                ? `Đang thưởng thức tại ${activeTargetName}`
                : 'Đang ăn uống'
              : playerNpc.state === 'shopping'
                ? activeTargetName
                  ? `Đang tham quan ${activeTargetName}`
                  : 'Đang mua sắm'
                : playerNpc.state === 'resting' || playerNpc.animAction === 'sit'
                  ? activeTargetName
                    ? `Đang ngồi tại ${activeTargetName}`
                    : 'Đang ngồi nghỉ (+1/s)'
                  : playerNpc.state === 'photo'
                    ? activeTargetName
                      ? `Đang chụp ảnh tại ${activeTargetName}`
                      : 'Đang chụp ảnh'
                    : playerNpc.animAction === 'run'
                      ? 'Đang chạy'
                      : 'Đang đi dạo';

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    sendPlayerChat(chatText);
    setChatText('');
  };

  const joystickSize = isPhone ? 96 : 112;

  return (
    <>
      {/* Top Row: Draggable Player Identity, Dual Energy/Living Needs Bars & View/Hands-Free Controls */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-start justify-between gap-2 p-2.5 sm:p-3.5"
        style={{ paddingTop: 'max(10px, env(safe-area-inset-top, 10px))' }}
      >
        {/* Left: Player Identity Card */}
        <div
          {...identityDrag.dragProps}
          style={identityDrag.dragStyle}
          title="Kéo khoảng trống để di chuyển tự do"
          className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-white/15 bg-[#090e1a]/92 px-3 py-2 shadow-2xl cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5 text-slate-500 shrink-0 -ml-1" aria-hidden="true" />
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15"
            style={{ backgroundColor: hexCss(playerNpc.shirtColor) }}
          >
            <User className="h-4 w-4 text-white drop-shadow" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="max-w-[130px] truncate text-xs font-bold text-white sm:max-w-[180px] sm:text-sm">
                {playerNpc.displayName || 'Người chơi'}
              </span>
              <span className="flex items-center gap-1 font-mono-num text-xs font-bold text-amber-400">
                <Coins className="h-3.5 w-3.5 shrink-0" />
                ${playerNpc.cash.toLocaleString()}
              </span>
              {identityDrag.hasMoved && (
                <button
                  type="button"
                  onClick={identityDrag.resetOffset}
                  title="Đặt lại vị trí"
                  className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-cyan-300"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-300 truncate">
              <span className={`truncate ${isFainted ? 'text-rose-300 font-semibold' : isYielding ? 'text-cyan-300 font-semibold' : ''}`}>
                {statusLabel}
              </span>
              <span className="shrink-0 font-mono-num text-emerald-300">
                · Ở {playerNpc.watchSeconds ?? 0}s (+8 xu/5s)
              </span>
            </div>
          </div>
        </div>

        {/* Center: Top Dual Status Bars — Năng lượng & Sinh hoạt + Quick Suggestions */}
        <div
          {...needsDrag.dragProps}
          style={needsDrag.dragStyle}
          title="Kéo khoảng trống để di chuyển tự do"
          className={`pointer-events-auto flex w-full max-w-[440px] flex-col gap-1.5 rounded-2xl border px-3 py-2 shadow-2xl cursor-grab active:cursor-grabbing ${
            isFainted || isEnergyLow || isLivingLow
              ? 'border-rose-500/70 bg-[#1a0a12]/94'
              : 'border-white/15 bg-[#090e1a]/92'
          }`}
        >
          <div className="flex items-center gap-2">
            <GripVertical className="h-3.5 w-3.5 text-slate-500 shrink-0 -ml-1" aria-hidden="true" />
            <div className="grid flex-1 grid-cols-2 gap-2.5">
              {/* Bar 1: Năng lượng */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className={`flex items-center gap-1 ${isEnergyLow ? 'text-rose-300 animate-pulse' : 'text-cyan-200'}`}>
                    <Battery className="h-3.5 w-3.5 shrink-0" />
                    Năng lượng
                  </span>
                  <span className={`font-mono-num font-bold ${isEnergyLow ? 'text-rose-400' : energyPct < 50 ? 'text-amber-300' : 'text-cyan-300'}`}>
                    {energyPct}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all duration-300 ${
                      isEnergyLow
                        ? 'bg-rose-500 animate-pulse'
                        : energyPct < 50
                          ? 'bg-amber-400'
                          : 'bg-cyan-400'
                    }`}
                    style={{ width: `${energyPct}%` }}
                  />
                </div>
              </div>

              {/* Bar 2: Sinh hoạt */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className={`flex items-center gap-1 ${isLivingLow ? 'text-rose-300 animate-pulse' : 'text-emerald-200'}`}>
                    <Utensils className="h-3.5 w-3.5 shrink-0" />
                    Sinh hoạt
                  </span>
                  <span className={`font-mono-num font-bold ${isLivingLow ? 'text-rose-400' : livingPct < 50 ? 'text-amber-300' : 'text-emerald-300'}`}>
                    {livingPct}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all duration-300 ${
                      isLivingLow
                        ? 'bg-rose-500 animate-pulse'
                        : livingPct < 50
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${livingPct}%` }}
                  />
                </div>
              </div>
            </div>

            {needsDrag.hasMoved && (
              <button
                type="button"
                onClick={needsDrag.resetOffset}
                title="Đặt lại vị trí thanh trạng thái"
                className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-cyan-300"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Red Need Alerts & Actionable Suggestions */}
          {!isFainted && (isEnergyLow || isLivingLow) && (
            <div className="flex flex-wrap items-center gap-1 border-t border-rose-500/30 pt-1.5 text-[10px]">
              <span className="flex items-center gap-1 font-bold text-rose-300 mr-1">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {isEnergyLow && isLivingLow
                  ? 'Sắp kiệt sức & đói/vệ sinh!'
                  : isEnergyLow
                    ? 'Cạn năng lượng! Nghỉ ngay:'
                    : 'Cần ăn uống / vệ sinh:'}
              </span>
              {isEnergyLow && (
                <>
                  <button
                    type="button"
                    onClick={() => triggerNpcAction(playerNpc.id, 'sit')}
                    className="rounded-md bg-cyan-500/20 px-1.5 py-0.5 font-semibold text-cyan-200 hover:bg-cyan-500/35"
                  >
                    Ngồi +1
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerNpcAction(playerNpc.id, 'lie')}
                    className="rounded-md bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-200 hover:bg-sky-500/35"
                  >
                    Nằm +2
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerNpcAction(playerNpc.id, 'sleep')}
                    className="rounded-md bg-indigo-500/25 px-1.5 py-0.5 font-semibold text-indigo-200 hover:bg-indigo-500/40"
                  >
                    Ngủ +5
                  </button>
                </>
              )}
              {isLivingLow && (
                <>
                  {canConsumeHeld && (
                    <button
                      type="button"
                      onClick={() => consumePlayerHeldItem()}
                      className="rounded-md bg-amber-500/25 px-1.5 py-0.5 font-semibold text-amber-200 hover:bg-amber-500/40"
                    >
                      Dùng đồ cầm
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => goToNearestNeedVenue('food')}
                    className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-500/35"
                  >
                    Tới quán ăn
                  </button>
                  <button
                    type="button"
                    onClick={() => goToNearestNeedVenue('restroom')}
                    className="rounded-md bg-teal-500/20 px-1.5 py-0.5 font-semibold text-teal-200 hover:bg-teal-500/35"
                  >
                    Nhà vệ sinh
                  </button>
                </>
              )}
            </div>
          )}

          {isYielding && !isFainted && (
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-cyan-300">
              <Hand className="h-3 w-3 shrink-0" />
              <span>Chế độ rảnh tay đang tự nhường đường xe / đoàn diễu binh</span>
            </div>
          )}
        </div>

        {/* Right: Hands-Free Yielding Toggle, Camera View & Exit */}
        <div
          {...controlsDrag.dragProps}
          style={controlsDrag.dragStyle}
          title="Kéo khoảng trống để di chuyển tự do"
          className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-white/10 bg-[#090e1a]/75 p-1 shadow-xl cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5 text-slate-500 shrink-0 ml-0.5" aria-hidden="true" />
          <button
            type="button"
            onClick={() => togglePlayerHandsFree()}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              playerHandsFree
                ? isYielding
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200 animate-pulse'
                  : 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-white/15 bg-slate-900/90 text-slate-300 hover:text-white'
            }`}
            title="Chế độ Rảnh tay: Tự động nhường đường cho xe & đoàn diễu binh"
          >
            <Hand className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline">{playerHandsFree ? 'Rảnh tay: Bật' : 'Rảnh tay: Tắt'}</span>
          </button>

          <button
            type="button"
            onClick={toggleCameraView}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-[#090e1a]/92 px-3 text-xs font-semibold text-cyan-200 hover:bg-slate-800 whitespace-nowrap shadow-xl"
            title="Chuyển góc nhìn thứ 3 / thứ 1"
          >
            {isPov ? <Compass className="h-4 w-4 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
            <span className="hidden sm:inline">{isPov ? 'Góc nhìn thứ 1' : 'Góc nhìn sau'}</span>
          </button>

          <button
            type="button"
            onClick={exitPlayerMode}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-950/90 px-3 text-xs font-bold text-rose-200 hover:bg-rose-900 whitespace-nowrap shadow-xl"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Thoát</span>
          </button>
          {controlsDrag.hasMoved && (
            <button
              type="button"
              onClick={controlsDrag.resetOffset}
              title="Đặt lại vị trí"
              className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-cyan-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Fainted Recovery Banner */}
      {isFainted && (
        <div className="pointer-events-none fixed inset-x-0 top-28 z-30 flex justify-center px-4">
          <div className="pointer-events-auto flex max-w-md flex-col items-center gap-2 rounded-2xl border border-rose-500/80 bg-[#1a0810]/96 px-5 py-4 text-center shadow-2xl">
            <div className="flex items-center gap-2 text-sm font-bold text-rose-300">
              <HeartPulse className="h-5 w-5 animate-pulse" />
              <span>
                {playerNpc.faintedReason === 'energy'
                  ? 'Bạn đã bị xỉu vì kiệt Năng lượng!'
                  : 'Bạn đã bị xỉu vì cạn chỉ số Sinh hoạt!'}
              </span>
            </div>
            <p className="text-xs text-slate-300">
              Nhân viên y tế công viên đang hỗ trợ hồi sức, hoặc bấm nút bên dưới để đứng dậy ngay.
            </p>
            <button
              type="button"
              onClick={reviveFaintedPlayer}
              className="flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-500 px-5 text-xs font-extrabold text-slate-950 shadow-lg hover:bg-emerald-400"
            >
              <HeartPulse className="h-4 w-4" />
              Hồi sức ngay
            </button>
          </div>
        </div>
      )}

      {/* Bottom-Left Virtual Joystick & Sprint Button */}
      <div
        className="pointer-events-none fixed bottom-4 left-3 z-20 flex flex-col items-start gap-2 sm:bottom-6 sm:left-4"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="pointer-events-auto flex items-end gap-2">
          <div
            ref={joyBaseRef}
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              joyPointerId.current = e.pointerId;
              updateJoystick(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (joyPointerId.current !== e.pointerId) return;
              updateJoystick(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (joyPointerId.current === e.pointerId) resetJoystick();
            }}
            onPointerCancel={resetJoystick}
            style={{ width: joystickSize, height: joystickSize, touchAction: 'none' }}
            className="relative flex select-none items-center justify-center rounded-full border border-white/20 bg-[#090e1a]/88 shadow-2xl"
            aria-label="Cần điều khiển di chuyển"
          >
            <div className="pointer-events-none h-2/3 w-2/3 rounded-full border border-dashed border-white/15" />
            <div
              className="pointer-events-none absolute h-10 w-10 rounded-full border border-cyan-300/70 bg-cyan-500/80 shadow-lg"
              style={{ transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)` }}
            />
          </div>

          <button
            type="button"
            onClick={() => setSprintLocked((v) => !v)}
            title="Bật/tắt chạy nhanh (hoặc giữ Shift)"
            className={`flex h-11 w-11 items-center justify-center rounded-2xl border transition-colors shadow-xl ${
              sprintLocked
                ? 'border-amber-400 bg-amber-500/25 text-amber-300'
                : 'border-white/15 bg-[#090e1a]/92 text-slate-300 hover:text-white'
            }`}
          >
            <Zap className="h-5 w-5" />
          </button>
        </div>

        {!isCompactLayout && (
          <div className="rounded-xl border border-white/10 bg-[#090e1a]/88 px-2.5 py-1 text-[11px] text-slate-300">
            WASD đi · Kéo chuột xoay góc · Space nhảy · E chơi
          </div>
        )}
      </div>

      {/* Bottom-Center Interactive Prompt, Popover Drawer & 4 Mode Triggers */}
      <div
        className="pointer-events-none fixed bottom-4 left-1/2 z-20 flex w-[min(460px,calc(100vw-240px))] min-w-[210px] -translate-x-1/2 flex-col items-center gap-2 sm:bottom-6"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {/* Seated/Riding Exit Button or Nearby Building Ticket Prompt */}
        {isInVenueActivity ? (
          <button
            type="button"
            onClick={exitPlayerActivity}
            className="pointer-events-auto flex min-h-[42px] items-center gap-2 rounded-2xl border border-amber-400/60 bg-amber-600/95 px-4 py-2 text-xs font-bold text-white shadow-2xl hover:bg-amber-500"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span className="truncate max-w-[220px]">
              Rời {activeTargetName || 'chỗ ngồi'}
            </span>
          </button>
        ) : (
          nearbyBuilding && (
            <button
              type="button"
              onClick={() => interactPlayerWithBuilding(nearbyBuilding.uid)}
              className="pointer-events-auto flex min-h-[42px] items-center gap-2 rounded-2xl border border-emerald-400/60 bg-emerald-600/95 px-4 py-2 text-xs font-bold text-white shadow-2xl hover:bg-emerald-500"
            >
              <Ticket className="h-4 w-4 shrink-0" />
              <span className="truncate max-w-[200px]">
                {nearbyBuilding.price > 0
                  ? `Mua vé & Chơi ${nearbyBuilding.name} ($${nearbyBuilding.price})`
                  : `Vào ${nearbyBuilding.name}`}
              </span>
              {!isPhone && (
                <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono-num text-[10px]">E</span>
              )}
            </button>
          )
        )}

        {/* Active Popover Drawer */}
        {drawer === 'chat' && (
          <div className="pointer-events-auto w-[min(360px,90vw)] rounded-2xl border border-white/15 bg-[#090e1a]/95 p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-white">
              <span>Nhắn tin trong công viên</span>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="text-slate-400 hover:text-white"
              >
                Đóng
              </button>
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_CHATS.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => sendPlayerChat(phrase)}
                  className="rounded-lg border border-white/10 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                >
                  {phrase}
                </button>
              ))}
            </div>
            <form onSubmit={handleChatSubmit} className="flex gap-1.5">
              <input
                type="text"
                maxLength={80}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Nhập lời thoại hiện trên đầu..."
                className="min-w-0 flex-1 rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                className="flex items-center justify-center rounded-xl bg-cyan-500 px-3 text-slate-950 font-bold hover:bg-cyan-400"
                aria-label="Gửi tin nhắn"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}

        {drawer === 'gift' && (
          <div className="pointer-events-auto w-[min(380px,92vw)] rounded-2xl border border-white/15 bg-[#090e1a]/95 p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-white">
              <span>Tặng quà & Bắn pháo hoa</span>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="text-slate-400 hover:text-white"
              >
                Đóng
              </button>
            </div>
            <div className="grid max-h-[210px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
              {PLAYER_GIFTS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => sendPlayerGift(g.name, g.diamonds, g.coins, g.parkCash)}
                  className="flex flex-col items-start rounded-xl border border-white/12 bg-slate-900/95 p-2 text-left hover:border-amber-400/60 hover:bg-slate-800"
                >
                  <div className="flex w-full items-center justify-between text-xs font-bold text-white">
                    <span>{g.name}</span>
                    <span className="font-mono-num text-[11px] text-cyan-300">{g.diamonds}💎</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[10px] text-amber-300 font-mono-num">
                    <span>+${g.coins.toLocaleString()} xu</span>
                    {g.fireworks && (
                      <span className="flex items-center gap-0.5 text-rose-300">
                        <Flame className="h-3 w-3" /> Pháo hoa
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {drawer === 'rides' && (
          <div className="pointer-events-auto w-[min(380px,92vw)] rounded-2xl border border-white/15 bg-[#090e1a]/95 p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-white">
              <span>Đi tới Trò chơi & Dịch vụ</span>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="text-slate-400 hover:text-white"
              >
                Đóng
              </button>
            </div>
            <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-0.5">
              {interactableBuildings.map((b) => (
                <button
                  key={b.uid}
                  type="button"
                  onClick={() => {
                    interactPlayerWithBuilding(b.uid);
                    setDrawer(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-left hover:border-cyan-400/50 hover:bg-slate-800"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-white">{b.name}</div>
                    <div className="text-[10px] text-slate-400 font-mono-num">
                      Cách {b.dist}m · {b.activeGuests} khách
                    </div>
                  </div>
                  <span className="ml-2 shrink-0 rounded-lg bg-amber-500/20 px-2 py-1 font-mono-num text-xs font-bold text-amber-300">
                    {b.price > 0 ? `$${b.price}` : 'Miễn phí'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {drawer === 'avatar' && (() => {
          const activePreviewId =
            inspectedAvatarId === undefined ? (playerNpc.customAvatarId ?? null) : inspectedAvatarId;
          const inspectedAvatar: CustomGlbAvatar | null = activePreviewId
            ? customAvatars.find((a) => a.id === activePreviewId) ?? null
            : null;
          const previewCustomUrl = inspectedAvatar
            ? inspectedAvatar.url
            : activePreviewId === null
              ? null
              : playerNpc.customAvatarUrl ?? null;
          const ownedIds = playerNpc.ownedCustomAvatarIds ?? [];
          const inspectedPrice = inspectedAvatar?.price ?? 0;
          const inspectedOwned =
            !inspectedAvatar || inspectedPrice <= 0 || ownedIds.includes(inspectedAvatar.id);
          const inspectedEquipped = inspectedAvatar
            ? playerNpc.customAvatarId === inspectedAvatar.id
            : !playerNpc.customAvatarUrl;

          const handleSelectOrBuyAvatar = (av: CustomGlbAvatar | null) => {
            setAvatarNotice(null);
            if (!av) {
              setInspectedAvatarId(null);
              selectPlayerCustomAvatar(null);
              return;
            }
            setInspectedAvatarId(av.id);
            const price = av.price ?? 0;
            const alreadyOwned = price <= 0 || ownedIds.includes(av.id);
            if (alreadyOwned) {
              selectPlayerCustomAvatar(av);
              return;
            }
            if (playerNpc.cash >= price) {
              const ok = selectPlayerCustomAvatar(av);
              if (ok) {
                setAvatarNotice(`Đã mở khóa & mặc "${av.name}" (-$${price.toLocaleString()} xu)`);
              }
            } else {
              setAvatarNotice(`Cần thêm $${(price - playerNpc.cash).toLocaleString()} xu để mở "${av.name}". Ở lại công viên để nhận thêm xu!`);
            }
          };

          return (
            <div className="pointer-events-auto w-[min(600px,95vw)] max-h-[68vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#090e1a]/95 p-3 shadow-2xl">
              <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-white">
                <span>Đổi ngoại hình 3D trực tiếp</span>
                <button
                  type="button"
                  onClick={() => setDrawer(null)}
                  className="text-slate-400 hover:text-white"
                >
                  Đóng
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[188px_1fr] gap-3 items-start">
                {/* Small 3D Character Frame sized to match side controls */}
                <div className="flex flex-col gap-1.5 rounded-xl border border-white/10 bg-slate-950/90 p-2">
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-bold text-white">
                        {inspectedAvatar ? inspectedAvatar.name : 'Hình 3D hiện tại'}
                      </div>
                      {inspectedAvatar?.requirementNote && (
                        <div className="truncate text-[10px] text-cyan-300">
                          YC: {inspectedAvatar.requirementNote}
                        </div>
                      )}
                    </div>
                    {inspectedAvatar && (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono-num text-[10px] font-bold ${
                          inspectedOwned
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {inspectedPrice > 0
                          ? inspectedOwned
                            ? 'Đã mở'
                            : `$${inspectedPrice.toLocaleString()}`
                          : 'Miễn phí'}
                      </span>
                    )}
                  </div>

                  <ViewerCharacterPreview
                    gender={inspectedAvatar ? inspectedAvatar.gender : (playerNpc.gender ?? 'male')}
                    ageGroup={playerNpc.ageGroup}
                    petSpecies={playerNpc.petSpecies ?? 'none'}
                    shirtColor={playerNpc.shirtColor}
                    pantsColor={playerNpc.pantsColor}
                    hairColor={playerNpc.hairColor}
                    skinColor={playerNpc.skinColor}
                    bodyBuild={playerNpc.bodyBuild ?? 'normal'}
                    outfitStyle={playerNpc.outfitStyle ?? 'casual'}
                    wearableAccessories={playerNpc.wearableAccessories ?? []}
                    hasHat={playerNpc.hasHat}
                    hatColor={playerNpc.hatColor}
                    heldItem={playerNpc.heldItem}
                    customAvatarUrl={previewCustomUrl}
                    seedKey={`player_${playerNpc.id}`}
                    heightClass="h-44 sm:h-52"
                    compact
                  />

                  {inspectedAvatar && !inspectedEquipped && (
                    <button
                      type="button"
                      onClick={() => handleSelectOrBuyAvatar(inspectedAvatar)}
                      className={`w-full rounded-lg py-1.5 text-[11px] font-bold ${
                        inspectedOwned
                          ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                          : playerNpc.cash >= inspectedPrice
                            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                            : 'bg-white/10 text-slate-400'
                      }`}
                    >
                      {inspectedOwned
                        ? 'Dùng nhân vật này'
                        : `Mở khóa ($${inspectedPrice.toLocaleString()} xu)`}
                    </button>
                  )}

                  {avatarNotice && (
                    <div className="rounded-lg bg-amber-500/15 px-2 py-1 text-[10px] text-amber-200">
                      {avatarNotice}
                    </div>
                  )}
                </div>

                {/* Right Side Appearance Controls */}
                <div className="space-y-2.5 min-w-0">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      maxLength={24}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      placeholder="Tên nhân vật..."
                      className="min-w-0 flex-1 rounded-xl border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => updatePlayerAppearance({ displayName: nameDraft.trim() || 'Người chơi' })}
                      className="rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
                    >
                      Đổi tên
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {(['female', 'male'] as GenderType[]).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => updatePlayerAppearance({ gender: g })}
                        className={`rounded-xl border py-1.5 text-xs font-semibold ${
                          playerNpc.gender === g
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : 'border-white/10 bg-slate-900 text-slate-300'
                        }`}
                      >
                        {g === 'female' ? 'Nữ' : 'Nam'}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-4 gap-1">
                    {AGE_CHOICES.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => updatePlayerAppearance({ ageGroup: a.id })}
                        className={`rounded-lg border py-1 text-[11px] font-medium ${
                          playerNpc.ageGroup === a.id
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : 'border-white/10 bg-slate-900 text-slate-300'
                        }`}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <div className="mb-1 text-[11px] text-slate-400">Màu áo · Quần · Tóc</div>
                    <div className="flex flex-wrap gap-1.5">
                      {SHIRT_COLORS.map((c) => (
                        <button
                          key={`shirt_${c}`}
                          type="button"
                          onClick={() => {
                            setInspectedAvatarId(null);
                            updatePlayerAppearance({ shirtColor: c, customAvatarId: null, customAvatarUrl: null });
                          }}
                          className={`h-6 w-6 rounded-full border-2 ${
                            playerNpc.shirtColor === c ? 'border-white scale-110' : 'border-white/20'
                          }`}
                          style={{ backgroundColor: hexCss(c) }}
                          aria-label="Màu áo"
                        />
                      ))}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {PANTS_COLORS.map((c) => (
                        <button
                          key={`pants_${c}`}
                          type="button"
                          onClick={() => updatePlayerAppearance({ pantsColor: c })}
                          className={`h-5 w-5 rounded border-2 ${
                            playerNpc.pantsColor === c ? 'border-white scale-110' : 'border-white/20'
                          }`}
                          style={{ backgroundColor: hexCss(c) }}
                          aria-label="Màu quần"
                        />
                      ))}
                      <span className="mx-1 text-slate-600">|</span>
                      {HAIR_COLORS.map((c) => (
                        <button
                          key={`hair_${c}`}
                          type="button"
                          onClick={() => updatePlayerAppearance({ hairColor: c })}
                          className={`h-5 w-5 rounded-full border-2 ${
                            playerNpc.hairColor === c ? 'border-white scale-110' : 'border-white/20'
                          }`}
                          style={{ backgroundColor: hexCss(c) }}
                          aria-label="Màu tóc"
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => updatePlayerAppearance({ hasHat: !playerNpc.hasHat })}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                        playerNpc.hasHat
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-slate-900 text-slate-300'
                      }`}
                    >
                      {playerNpc.hasHat ? 'Đang đội nón' : 'Không đội nón'}
                    </button>
                    <div className="flex flex-wrap gap-1">
                      {PET_CHOICES.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => updatePlayerAppearance({ petSpecies: p.id })}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                            (playerNpc.petSpecies ?? 'none') === p.id
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                              : 'border-white/10 bg-slate-900 text-slate-300'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Skin Tone Picker */}
                  <div>
                    <div className="mb-1 text-[11px] text-slate-400">Màu da nhân vật</div>
                    <div className="flex flex-wrap gap-1.5">
                      {SKIN_TONE_PRESETS.map((tone) => {
                        const isSelected = playerNpc.skinColor === tone.color;
                        return (
                          <button
                            key={tone.id}
                            type="button"
                            onClick={() => updatePlayerAppearance({ skinColor: tone.color })}
                            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                              isSelected
                                ? 'border-cyan-400 bg-cyan-500/20 text-white'
                                : 'border-white/10 bg-slate-900 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-white/30 shrink-0"
                              style={{ backgroundColor: tone.hex }}
                            />
                            <span>{tone.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Body Build Picker */}
                  <div>
                    <div className="mb-1 text-[11px] text-slate-400">Dáng người</div>
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
                      {(Object.keys(BODY_BUILD_PRESETS) as BodyBuildType[]).map((buildId) => {
                        const preset = BODY_BUILD_PRESETS[buildId];
                        const isSelected = (playerNpc.bodyBuild ?? 'normal') === buildId;
                        return (
                          <button
                            key={buildId}
                            type="button"
                            onClick={() => updatePlayerAppearance({ bodyBuild: buildId })}
                            className={`rounded-lg border py-1 text-[11px] font-medium ${
                              isSelected
                                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                                : 'border-white/10 bg-slate-900 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Outfits Shop (Male & Female) */}
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Trang phục Nam & Nữ (Mua bằng xu)</span>
                      <span className="font-mono-num text-amber-300">${playerNpc.cash.toLocaleString()} xu</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {OUTFIT_CATALOG.map((item) => {
                        const outfitId = item.id as OutfitStyle;
                        const price = Math.max(0, Math.round(cosmeticPrices[outfitId] ?? DEFAULT_COSMETIC_PRICES[outfitId] ?? 0));
                        const ownedOutfits = playerNpc.ownedOutfits ?? ['casual'];
                        const isOwned = outfitId === 'casual' || price === 0 || ownedOutfits.includes(outfitId);
                        const isEquipped = (playerNpc.outfitStyle ?? 'casual') === outfitId && !playerNpc.customAvatarUrl;
                        return (
                          <button
                            key={outfitId}
                            type="button"
                            onClick={() => {
                              setAvatarNotice(null);
                              setInspectedAvatarId(null);
                              if (!isOwned && playerNpc.cash < price) {
                                setAvatarNotice(`Cần $${price.toLocaleString()} xu để mua "${item.label}"!`);
                                return;
                              }
                              const ok = selectOrBuyPlayerCosmetic('outfit', outfitId);
                              if (ok && !isOwned) {
                                setAvatarNotice(`Đã mua & mặc "${item.label}" (-$${price.toLocaleString()} xu)!`);
                              }
                            }}
                            className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-left text-[11px] font-semibold ${
                              isEquipped
                                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                                : 'border-white/10 bg-slate-900 text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            <span className="truncate">{item.label}</span>
                            <span
                              className={`shrink-0 font-mono-num text-[10px] ${
                                isEquipped
                                  ? 'text-cyan-200'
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

                  {/* Wearable Accessories Shop */}
                  <div>
                    <div className="mb-1 text-[11px] text-slate-400">Phụ kiện đeo (Bấm để mua / đeo / tháo)</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ACCESSORY_CATALOG.map((item) => {
                        const accId = item.id as WearableAccessoryId;
                        const price = Math.max(0, Math.round(cosmeticPrices[accId] ?? DEFAULT_COSMETIC_PRICES[accId] ?? 0));
                        const ownedAcc = playerNpc.ownedAccessories ?? [];
                        const equippedAcc = playerNpc.wearableAccessories ?? [];
                        const isOwned = price === 0 || ownedAcc.includes(accId);
                        const isEquipped = equippedAcc.includes(accId);
                        return (
                          <button
                            key={accId}
                            type="button"
                            onClick={() => {
                              setAvatarNotice(null);
                              if (!isOwned && !isEquipped && playerNpc.cash < price) {
                                setAvatarNotice(`Cần $${price.toLocaleString()} xu để mua "${item.label}"!`);
                                return;
                              }
                              const ok = selectOrBuyPlayerCosmetic('accessory', accId);
                              if (ok && !isOwned) {
                                setAvatarNotice(`Đã mua & đeo ${item.label} (-$${price.toLocaleString()} xu)!`);
                              }
                            }}
                            className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                              isEquipped
                                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                                : 'border-white/10 bg-slate-900 text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            <span className="truncate">{item.label}</span>
                            <span
                              className={`shrink-0 font-mono-num text-[10px] ${
                                isEquipped
                                  ? 'text-emerald-200'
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

                  {customAvatars.length > 0 && (
                    <div>
                      <div className="mb-1 text-[11px] text-slate-400">
                        Nhân vật 3D (.glb) của chủ phòng
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSelectOrBuyAvatar(null)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                            !playerNpc.customAvatarUrl
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                              : 'border-white/10 bg-slate-900 text-slate-300'
                          }`}
                        >
                          Mặc định
                        </button>
                        {customAvatars.map((av) => {
                          const price = av.price ?? 0;
                          const isOwned = price <= 0 || ownedIds.includes(av.id);
                          const isEquipped = playerNpc.customAvatarId === av.id;
                          const isInspecting = inspectedAvatar?.id === av.id;
                          return (
                            <button
                              key={av.id}
                              type="button"
                              onClick={() => handleSelectOrBuyAvatar(av)}
                              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                                isEquipped
                                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                                  : isInspecting
                                    ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                                    : 'border-white/10 bg-slate-900 text-slate-300 hover:bg-slate-800'
                              }`}
                            >
                              {isEquipped ? (
                                <Check className="h-3 w-3 text-emerald-300 shrink-0" />
                              ) : !isOwned ? (
                                <Lock className="h-3 w-3 text-amber-300 shrink-0" />
                              ) : null}
                              <span>{av.name}</span>
                              <span
                                className={`font-mono-num text-[10px] ${
                                  isOwned ? 'text-emerald-300' : 'text-amber-300'
                                }`}
                              >
                                {price > 0 ? (isOwned ? 'Đã mở' : `$${price}`) : 'Miễn phí'}
                              </span>
                              {av.requirementNote && (
                                <span className="text-[10px] text-cyan-300">· {av.requirementNote}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* 4 Bottom-Center Action Triggers */}
        <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-white/15 bg-[#090e1a]/92 p-1.5 shadow-2xl">
          <button
            type="button"
            onClick={() => setDrawer((d) => (d === 'chat' ? null : 'chat'))}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              drawer === 'chat' ? 'bg-cyan-500 text-slate-950' : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <MessageSquare className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Nhắn tin</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawer((d) => (d === 'gift' ? null : 'gift'))}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              drawer === 'gift' ? 'bg-amber-500 text-slate-950' : 'text-amber-300 hover:bg-white/10'
            }`}
          >
            <Gift className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Tặng quà</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawer((d) => (d === 'rides' ? null : 'rides'))}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              drawer === 'rides' ? 'bg-emerald-500 text-slate-950' : 'text-emerald-300 hover:bg-white/10'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Trò chơi</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawer((d) => (d === 'avatar' ? null : 'avatar'))}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              drawer === 'avatar' ? 'bg-violet-500 text-white' : 'text-violet-300 hover:bg-white/10'
            }`}
          >
            <Shirt className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Ngoại hình</span>
          </button>

          {!isInVenueActivity && nearbyBuilding && (
            <button
              type="button"
              onClick={() => interactPlayerWithBuilding(nearbyBuilding.uid)}
              title="Mua vé trò chơi gần nhất"
              className="flex min-h-[40px] items-center gap-1 rounded-xl bg-emerald-500/20 px-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30 sm:hidden"
            >
              <Ticket className="h-4 w-4 shrink-0" />
            </button>
          )}
        </div>
      </div>
    </>
  );
};
