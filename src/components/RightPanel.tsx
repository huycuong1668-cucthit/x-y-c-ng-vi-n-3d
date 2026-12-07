import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ArrowUpCircle,
  Wrench,
  RotateCw,
  Move,
  Copy,
  Trash2,
  Power,
  Gift,
  Video,
  Clock,
  AlertTriangle,
  Crosshair,
  GraduationCap,
  UserMinus,
  Shield,
  Box,
  Eye,
  Footprints,
  RefreshCw,
  User,
  Sparkles,
} from 'lucide-react';
import { BUILDING_MAP, PALETTE_SWATCHES, STAFF_ROLE_INFO } from '../data/catalog';
import { useBuildingThumbnail, useStaffThumbnail } from '../engine/thumbnails';
import {
  formatOperatingWindow,
  getBuildingCrowdMetrics,
  getBuildingOperatingHours,
  getEffectiveMaxQueue,
  isBuildingOperatingNow,
  isLodgingBuilding,
  useParkStore,
} from '../store/useParkStore';
import { CrowdLevel, MaterialFinish, StaffRole } from '../types/game';
import { useDeviceProfile } from '../hooks/useDeviceProfile';

const RIDE_CAM_IDS = new Set([
  'roller_coaster',
  'ferris_wheel',
  'drop_tower',
  'sky_propeller',
  'swing_wave',
  'viking_pendulum',
  'pirate_ship',
  'carousel',
  'splash_flume',
  'top_spin',
  'space_shuttle',
]);

const AGE_GROUP_LABELS: Record<string, string> = {
  child: 'Trẻ em',
  teen: 'Thiếu niên',
  adult: 'Người lớn',
  senior: 'Người cao tuổi',
};

const NPC_STATE_LABELS: Record<string, string> = {
  entering: 'Vừa vào cổng',
  walking: 'Đang dạo công viên',
  queuing: 'Đang xếp hàng',
  riding: 'Đang vui chơi',
  eating: 'Đang ăn uống',
  shopping: 'Đang mua sắm',
  resting: 'Đang nghỉ ngơi',
  photo: 'Đang chụp ảnh',
  leaving: 'Đang ra về',
};

const NPC_MOOD_META: Record<string, { label: string; cls: string }> = {
  thrilled: { label: 'Phấn khích', cls: 'bg-amber-500/20 text-amber-300 border-amber-400/35' },
  happy: { label: 'Vui vẻ', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35' },
  neutral: { label: 'Bình thường', cls: 'bg-slate-500/20 text-slate-300 border-white/15' },
  tired: { label: 'Hơi mệt', cls: 'bg-sky-500/20 text-sky-300 border-sky-400/35' },
  upset: { label: 'Không hài lòng', cls: 'bg-rose-500/20 text-rose-300 border-rose-400/35' },
};

const CROWD_META: Record<CrowdLevel, { label: string; badgeClass: string; barClass: string }> = {
  thoang: {
    label: 'Thoáng (<40%)',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    barClass: 'bg-emerald-400',
  },
  binh_thuong: {
    label: 'Bình thường',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    barClass: 'bg-sky-400',
  },
  dong: {
    label: 'Đông (70-90%)',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    barClass: 'bg-amber-400',
  },
  qua_tai: {
    label: 'Quá tải (>90%)',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
    barClass: 'bg-rose-500',
  },
};

const BuildingThumbBox: React.FC<{ defId: string; name: string; color: string }> = ({ defId, name, color }) => {
  const thumb = useBuildingThumbnail(defId);
  return (
    <div className="h-14 w-16 shrink-0 rounded-lg border border-white/15 bg-gradient-to-b from-sky-950/60 to-slate-950 flex items-center justify-center overflow-hidden">
      {thumb ? (
        <img src={thumb} alt={name} referrerPolicy="no-referrer" className="h-full w-full object-contain p-0.5" />
      ) : (
        <Box className="w-5 h-5" style={{ color }} />
      )}
    </div>
  );
};

const StaffPortraitBox: React.FC<{ role: StaffRole; name: string }> = ({ role, name }) => {
  const portrait = useStaffThumbnail(role);
  const info = STAFF_ROLE_INFO[role];
  return (
    <div className="h-16 w-14 shrink-0 rounded-lg border border-white/15 bg-gradient-to-b from-indigo-950/60 to-slate-950 flex items-center justify-center overflow-hidden">
      {portrait ? (
        <img src={portrait} alt={name} referrerPolicy="no-referrer" className="h-full w-full object-contain" />
      ) : (
        <Shield className="w-5 h-5" style={{ color: info.color }} />
      )}
    </div>
  );
};

export const RightPanel: React.FC = () => {
  const { isCompactLayout } = useDeviceProfile();
  const quests = useParkStore((s) => s.quests);
  const notifications = useParkStore((s) => s.notifications);
  const selectedBuildingUid = useParkStore((s) => s.selectedBuildingUid);
  const selectedStaffId = useParkStore((s) => s.selectedStaffId);
  const selectedNpcId = useParkStore((s) => s.selectedNpcId);
  const followTarget = useParkStore((s) => s.followTarget);
  const buildings = useParkStore((s) => s.buildings);
  const paths = useParkStore((s) => s.paths);
  const npcs = useParkStore((s) => s.npcs);
  const staff = useParkStore((s) => s.staff);
  const pickpockets = useParkStore((s) => s.pickpockets);
  const fires = useParkStore((s) => s.fires);
  const fireTrucks = useParkStore((s) => s.fireTrucks);
  const firefighters = useParkStore((s) => s.firefighters);
  const trams = useParkStore((s) => s.trams);
  const parade = useParkStore((s) => s.parade);
  const zones = useParkStore((s) => s.zones);
  const timeOfDay = useParkStore((s) => s.timeOfDay);
  const cameraMode = useParkStore((s) => s.cameraMode);
  const rideCameraUid = useParkStore((s) => s.rideCameraUid);
  const fireworksActive = useParkStore((s) => s.fireworksActive);

  const claimQuestReward = useParkStore((s) => s.claimQuestReward);
  const dismissNotification = useParkStore((s) => s.dismissNotification);
  const selectPlacedBuilding = useParkStore((s) => s.selectPlacedBuilding);
  const selectStaffMember = useParkStore((s) => s.selectStaffMember);
  const selectNpcVisitor = useParkStore((s) => s.selectNpcVisitor);
  const setFollowTarget = useParkStore((s) => s.setFollowTarget);
  const cycleFollowCharacter = useParkStore((s) => s.cycleFollowCharacter);
  const updateBuilding = useParkStore((s) => s.updateBuilding);
  const upgradeBuilding = useParkStore((s) => s.upgradeBuilding);
  const repairBuilding = useParkStore((s) => s.repairBuilding);
  const demolishBuilding = useParkStore((s) => s.demolishBuilding);
  const setToolMode = useParkStore((s) => s.setToolMode);
  const setRideCameraUid = useParkStore((s) => s.setRideCameraUid);
  const toggleFireworks = useParkStore((s) => s.toggleFireworks);
  const copySelectedBuilding = useParkStore((s) => s.copySelectedBuilding);
  const panCameraTo = useParkStore((s) => s.panCameraTo);
  const isPlacementValid = useParkStore((s) => s.isPlacementValid);
  const pushNotification = useParkStore((s) => s.pushNotification);
  const assignStaffZone = useParkStore((s) => s.assignStaffZone);
  const trainStaff = useParkStore((s) => s.trainStaff);
  const adjustStaffSalary = useParkStore((s) => s.adjustStaffSalary);
  const fireStaff = useParkStore((s) => s.fireStaff);

  const selectedBuilding = buildings.find((b) => b.uid === selectedBuildingUid);
  const selectedDef = selectedBuilding ? BUILDING_MAP.get(selectedBuilding.defId) : null;
  const selectedStaff = !selectedBuilding && selectedStaffId ? staff.find((m) => m.id === selectedStaffId) : null;
  const selectedNpc =
    !selectedBuilding && !selectedStaff && selectedNpcId !== null
      ? npcs.find((n) => n.id === selectedNpcId) ?? null
      : null;
  const selectedNpcTargetDef = selectedNpc?.targetBuildingUid
    ? (() => {
        const tb = buildings.find((b) => b.uid === selectedNpc.targetBuildingUid);
        return tb ? BUILDING_MAP.get(tb.defId) ?? null : null;
      })()
    : null;
  const followedNpc =
    followTarget?.kind === 'npc' ? npcs.find((n) => n.id === Number(followTarget.id)) ?? null : null;
  const followedStaff =
    followTarget?.kind === 'staff' ? staff.find((m) => m.id === String(followTarget.id)) ?? null : null;
  const activeRideBuilding = rideCameraUid ? buildings.find((b) => b.uid === rideCameraUid) : null;
  const activeRideDef = activeRideBuilding ? BUILDING_MAP.get(activeRideBuilding.defId) : null;

  // Sequential single-notification queue (1 toast visible at a time, auto-advances)
  const [notifPaused, setNotifPaused] = useState(false);
  const activeNotif = notifications[0] ?? null;
  useEffect(() => {
    if (!activeNotif || notifPaused) return;
    const delayMs = notifications.length > 1 ? 3600 : 4800;
    const timer = window.setTimeout(() => {
      dismissNotification(activeNotif.id);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [activeNotif?.id, notifPaused, notifications.length, dismissNotification]);

  // Interactive 2D Minimap Canvas
  const minimapRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = minimapRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    // Map world [-85, 85] -> [0, w]
    const toPx = (wx: number) => ((wx + 85) / 170) * w;
    const toPy = (wz: number) => ((wz + 85) / 170) * h;

    // Land zones
    for (const z of zones) {
      ctx.fillStyle = z.unlocked ? '#1e3a2f' : '#111827';
      ctx.strokeStyle = z.unlocked ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.25)';
      ctx.lineWidth = 1;
      const x0 = toPx(z.minX);
      const y0 = toPy(z.minZ);
      const zw = toPx(z.maxX) - x0;
      const zh = toPy(z.maxZ) - y0;
      ctx.fillRect(x0, y0, zw, zh);
      ctx.strokeRect(x0, y0, zw, zh);
    }

    // Paths
    ctx.fillStyle = '#94a3b8';
    for (const p of paths) {
      ctx.fillRect(toPx(p.x - 2), toPy(p.z - 2), 4, 4);
    }

    // Buildings
    for (const b of buildings) {
      const def = BUILDING_MAP.get(b.defId);
      if (!def) continue;
      ctx.fillStyle = b.uid === selectedBuildingUid ? '#38bdf8' : b.primaryColor;
      const bw = Math.max(3, (def.size[0] / 170) * w);
      const bd = Math.max(3, (def.size[1] / 170) * h);
      ctx.fillRect(toPx(b.x) - bw / 2, toPy(b.z) - bd / 2, bw, bd);
    }

    // NPCs
    for (const n of npcs) {
      if (n.id === selectedNpcId) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(toPx(n.x) - 1.5, toPy(n.z) - 1.5, 3, 3);
      } else {
        ctx.fillStyle = '#fde047';
        ctx.fillRect(toPx(n.x), toPy(n.z), 1.6, 1.6);
      }
    }

    // Staff Markers
    for (const m of staff) {
      ctx.fillStyle =
        m.id === selectedStaffId
          ? '#ffffff'
          : m.role === 'police'
            ? '#60a5fa'
            : m.role === 'clown'
              ? '#f43f5e'
              : m.role === 'vendor'
                ? '#f472b6'
                : '#38bdf8';
      ctx.fillRect(toPx(m.x ?? 0) - 1.5, toPy(m.z ?? 30) - 1.5, 3, 3);
    }

    // Active Pickpockets
    for (const thief of pickpockets) {
      if (thief.status === 'arrested') continue;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(toPx(thief.x) - 2, toPy(thief.z) - 2, 4, 4);
    }

    // Active Fires
    for (const f of fires) {
      const fx = toPx(f.x);
      const fy = toPy(f.z);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(fx - 3, fy - 3, 6, 6);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(fx - 1.5, fy - 1.5, 3, 3);
    }

    // Fire Trucks & Firefighters
    for (const truck of fireTrucks) {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(toPx(truck.x) - 2.5, toPy(truck.z) - 2.5, 5, 5);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(toPx(truck.x) - 1, toPy(truck.z) - 1, 2, 2);
    }
    for (const ff of firefighters) {
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(toPx(ff.x) - 1.5, toPy(ff.z) - 1.5, 3, 3);
    }

    // Sightseeing Trams & Parade
    for (const tr of trams) {
      ctx.fillStyle = '#06b6d4';
      ctx.fillRect(toPx(tr.x) - 2.5, toPy(tr.z) - 2.5, 5, 5);
    }
    if (parade?.active) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(toPx(parade.x) - 3, toPy(parade.z) - 3, 6, 6);
    }
  }, [buildings, paths, npcs, staff, pickpockets, fires, fireTrucks, firefighters, trams, parade, zones, selectedBuildingUid, selectedStaffId, selectedNpcId]);

  const handleMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const nz = (e.clientY - rect.top) / rect.height;
    const wx = nx * 170 - 85;
    const wz = nz * 170 - 85;
    panCameraTo(wx, wz);
  };

  const activeQuests = quests.filter((q) => !q.claimed).slice(0, 3);

  const crowdMetrics = selectedBuilding ? getBuildingCrowdMetrics(selectedBuilding) : null;
  const crowdStyle = crowdMetrics ? CROWD_META[crowdMetrics.crowdLevel] : null;
  const unlockedZones = zones.filter((z) => z.unlocked);

  const asideContainerClass = isCompactLayout
    ? 'pointer-events-none fixed left-1/2 -translate-x-1/2 z-30 flex w-[min(420px,94vw)] flex-col gap-2'
    : 'pointer-events-none fixed top-24 right-3.5 z-20 flex w-[308px] flex-col gap-2.5 max-h-[calc(100vh-276px)] overflow-y-auto';

  return (
    <>
      {/* Top-center Toasts / Banners on Mobile & Tablet */}
      {isCompactLayout && (rideCameraUid || followTarget || cameraMode === 'firstperson' || notifications.length > 0) && (
        <div
          className="pointer-events-none fixed left-1/2 -translate-x-1/2 z-20 flex w-[min(380px,92vw)] flex-col gap-1.5"
          style={{ top: 'calc(max(8px, env(safe-area-inset-top, 8px)) + 54px)' }}
        >
          {followTarget && (followedNpc || followedStaff) && (
            <div className="pointer-events-auto rounded-xl border border-cyan-400/40 bg-[#090e1a]/95 p-2.5 text-xs text-slate-200 shadow-2xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-cyan-300 flex items-center gap-1.5 truncate">
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    {followedStaff
                      ? `${followedStaff.name} (${STAFF_ROLE_INFO[followedStaff.role].label})`
                      : followedNpc?.displayName
                        ? `${followedNpc.displayName} (TikTok Live)`
                        : `Khách #${followedNpc?.id} (${AGE_GROUP_LABELS[followedNpc?.ageGroup ?? 'adult']})`}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {followTarget.mode === 'pov' ? 'Góc nhìn mắt (Thứ 1)' : 'Theo sát nhân vật (Thứ 3)'} · Vuốt để xoay góc nhìn
                  </div>
                </div>
                <button
                  onClick={() => setFollowTarget(null)}
                  className="min-h-[36px] rounded-lg bg-rose-500 px-2.5 text-xs font-bold text-white shrink-0"
                >
                  Thoát
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() =>
                    setFollowTarget({
                      ...followTarget,
                      mode: followTarget.mode === 'pov' ? 'follow' : 'pov',
                    })
                  }
                  className="flex min-h-[36px] items-center justify-center gap-1 rounded-lg bg-cyan-500/20 text-[11px] font-semibold text-cyan-200"
                >
                  <Footprints className="w-3.5 h-3.5" />
                  {followTarget.mode === 'pov' ? 'Sang Theo sát' : 'Sang Góc mắt'}
                </button>
                <button
                  onClick={cycleFollowCharacter}
                  className="flex min-h-[36px] items-center justify-center gap-1 rounded-lg bg-white/10 text-[11px] font-semibold text-slate-200"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Đổi nhân vật
                </button>
              </div>
            </div>
          )}

          {rideCameraUid && activeRideDef && (
            <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-[#090e1a]/95 p-2.5 text-xs text-slate-200 shadow-2xl">
              <div className="min-w-0">
                <div className="font-semibold text-amber-300 flex items-center gap-1.5 truncate">
                  <Video className="w-3.5 h-3.5 shrink-0" />
                  Đang ngồi trên {activeRideDef.name}
                </div>
              </div>
              <button
                onClick={() => setRideCameraUid(null)}
                className="min-h-[38px] rounded-lg bg-amber-500 px-3 text-xs font-bold text-slate-950 hover:bg-amber-400 shrink-0"
              >
                Thoát
              </button>
            </div>
          )}

          {cameraMode === 'firstperson' && !rideCameraUid && !followTarget && (
            <div className="pointer-events-auto rounded-xl border border-indigo-400/30 bg-[#090e1a]/92 px-3 py-2 text-xs text-slate-200 shadow-xl">
              <div className="font-semibold text-indigo-300">Chế độ Đi bộ</div>
              <p className="mt-0.5 text-[11px] text-slate-400">Dùng joystick trái để bước đi và vuốt màn hình để nhìn.</p>
            </div>
          )}

          {activeNotif && (
            <div
              key={activeNotif.id}
              onMouseEnter={() => setNotifPaused(true)}
              onMouseLeave={() => setNotifPaused(false)}
              className="pointer-events-auto flex items-start justify-between gap-2 rounded-xl border border-white/15 bg-[#090e1a]/95 px-3 py-2 text-xs shadow-xl"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`font-semibold truncate ${
                      activeNotif.type === 'success'
                        ? 'text-emerald-400'
                        : activeNotif.type === 'warning'
                          ? 'text-amber-400'
                          : 'text-sky-400'
                    }`}
                  >
                    {activeNotif.title}
                  </div>
                  {notifications.length > 1 && (
                    <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono-num text-slate-300">
                      1/{notifications.length}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-300 leading-snug line-clamp-2">{activeNotif.message}</p>
                <div className="mt-1 flex items-center gap-1.5">
                  {activeNotif.focusX !== undefined && activeNotif.focusZ !== undefined && (
                    <button
                      onClick={() => panCameraTo(activeNotif.focusX!, activeNotif.focusZ!)}
                      className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-white/20"
                    >
                      <Crosshair className="w-3 h-3" />
                      Xem vị trí
                    </button>
                  )}
                  {notifications.length > 1 && (
                    <button
                      onClick={() => dismissNotification(activeNotif.id)}
                      className="inline-flex items-center rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/15"
                    >
                      Tiếp ({notifications.length - 1})
                    </button>
                  )}
                </div>
              </div>
              <button
                onClick={() => dismissNotification(activeNotif.id)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-white shrink-0"
                title="Đóng thông báo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Inspector Stack (Desktop right sidebar / Compact bottom sheet) */}
      <aside
        className={asideContainerClass}
        style={
          isCompactLayout
            ? {
                bottom: 'calc(max(8px, env(safe-area-inset-bottom, 8px)) + 68px)',
                maxHeight: '54dvh',
                overflowY: 'auto',
              }
            : undefined
        }
      >
        {!isCompactLayout && followTarget && (followedNpc || followedStaff) && (
          <div className="pointer-events-auto rounded-xl border border-cyan-400/45 bg-[#090e1a]/95 p-3 text-xs text-slate-200 shadow-2xl space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-cyan-300 flex items-center gap-1.5 truncate">
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  {followedStaff
                    ? `${followedStaff.name}`
                    : followedNpc?.displayName
                      ? `${followedNpc.displayName} (Live)`
                      : `Khách tham quan #${followedNpc?.id}`}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-400 leading-snug">
                  {followedStaff
                    ? `${STAFF_ROLE_INFO[followedStaff.role].label} · ${followedStaff.currentTask ?? 'Đang làm nhiệm vụ'}`
                    : `${followedNpc?.gender === 'female' ? 'Nữ · ' : followedNpc?.gender === 'male' ? 'Nam · ' : ''}${AGE_GROUP_LABELS[followedNpc?.ageGroup ?? 'adult']} · ${
                        followedNpc?.ridingTramId
                          ? 'Đang ngồi Xe điện Tham Quan'
                          : NPC_STATE_LABELS[followedNpc?.state ?? 'walking'] ?? 'Đang tham quan'
                      }`}
                </p>
              </div>
              <button
                onClick={() => setFollowTarget(null)}
                className="rounded-lg bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-400 shrink-0"
              >
                Thoát
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() =>
                  setFollowTarget({
                    ...followTarget,
                    mode: followTarget.mode === 'pov' ? 'follow' : 'pov',
                  })
                }
                className="flex items-center justify-center gap-1 rounded-lg bg-cyan-500/20 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/30"
              >
                <Footprints className="w-3.5 h-3.5" />
                {followTarget.mode === 'pov' ? 'Chuyển Theo sát' : 'Chuyển Góc mắt'}
              </button>
              <button
                onClick={cycleFollowCharacter}
                className="flex items-center justify-center gap-1 rounded-lg bg-white/10 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/15"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Đổi nhân vật
              </button>
            </div>
            <div className="text-[10px] text-slate-400">
              Kéo chuột để nhìn xung quanh · Nhấn Esc để thoát.
            </div>
          </div>
        )}

        {!isCompactLayout && rideCameraUid && activeRideDef && (
          <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-[#090e1a]/95 p-3 text-xs text-slate-200 shadow-2xl">
            <div>
              <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                <Video className="w-3.5 h-3.5" />
                Đang ngồi trên {activeRideDef.name}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">Nhấn Esc hoặc Thoát để quay lại.</p>
            </div>
            <button
              onClick={() => setRideCameraUid(null)}
              className="rounded-lg bg-amber-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 shrink-0"
            >
              Thoát
            </button>
          </div>
        )}

        {!isCompactLayout && cameraMode === 'firstperson' && !rideCameraUid && !followTarget && (
          <div className="pointer-events-auto rounded-xl border border-indigo-400/30 bg-[#090e1a]/92 p-3 text-xs text-slate-200 shadow-xl">
            <div className="font-semibold text-indigo-300">Chế độ Đi bộ (First-Person)</div>
            <p className="mt-1 text-slate-400">Dùng phím WASD để di chuyển và kéo chuột để nhìn xung quanh công viên.</p>
          </div>
        )}

        {/* Sequential Single Notification (Desktop) */}
        {!isCompactLayout && activeNotif && (
          <div
            key={activeNotif.id}
            onMouseEnter={() => setNotifPaused(true)}
            onMouseLeave={() => setNotifPaused(false)}
            className="pointer-events-auto flex items-start justify-between gap-2 rounded-xl border border-white/15 bg-[#090e1a]/94 p-3 text-xs shadow-xl"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`font-semibold truncate ${
                    activeNotif.type === 'success'
                      ? 'text-emerald-400'
                      : activeNotif.type === 'warning'
                        ? 'text-amber-400'
                        : 'text-sky-400'
                  }`}
                >
                  {activeNotif.title}
                </div>
                {notifications.length > 1 && (
                  <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono-num text-slate-300">
                    1/{notifications.length}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-slate-300 leading-relaxed">{activeNotif.message}</p>
              <div className="mt-1.5 flex items-center gap-2">
                {activeNotif.focusX !== undefined && activeNotif.focusZ !== undefined && (
                  <button
                    onClick={() => panCameraTo(activeNotif.focusX!, activeNotif.focusZ!)}
                    className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-sky-300 hover:bg-white/20"
                  >
                    <Crosshair className="w-3 h-3" />
                    Xem vị trí
                  </button>
                )}
                {notifications.length > 1 && (
                  <button
                    onClick={() => dismissNotification(activeNotif.id)}
                    className="inline-flex items-center rounded-md bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-slate-300 hover:bg-white/15"
                  >
                    Tiếp theo ({notifications.length - 1})
                  </button>
                )}
              </div>
            </div>
            <button
              onClick={() => dismissNotification(activeNotif.id)}
              className="text-slate-400 hover:text-white shrink-0"
              title="Đóng thông báo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Selected Staff 3D Inspector */}
        {selectedStaff && (
          <div className="pointer-events-auto rounded-xl border border-indigo-400/35 bg-[#090e1a]/95 p-3.5 text-xs shadow-2xl space-y-3">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <StaffPortraitBox role={selectedStaff.role} name={selectedStaff.name} />
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-white truncate">{selectedStaff.name}</div>
                  <div className="text-[11px] font-semibold text-indigo-300">
                    {STAFF_ROLE_INFO[selectedStaff.role].label}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400 truncate">
                    {STAFF_ROLE_INFO[selectedStaff.role].uniformName}
                  </div>
                </div>
              </div>
              <button
                onClick={() => selectStaffMember(null)}
                className="text-slate-400 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live AI Task Banner */}
            <div className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2 space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-400">Nhiệm vụ trực tiếp</span>
                <span
                  className={`font-semibold ${
                    selectedStaff.taskState === 'working'
                      ? 'text-emerald-400'
                      : selectedStaff.taskState === 'patrolling'
                        ? 'text-sky-400'
                        : 'text-amber-300'
                  }`}
                >
                  {selectedStaff.taskState === 'working'
                    ? 'Đang xử lý'
                    : selectedStaff.taskState === 'patrolling'
                      ? 'Đang tuần tra'
                      : 'Đang di chuyển'}
                </span>
              </div>
              <div className="text-[11px] font-medium text-slate-200 leading-snug">
                {selectedStaff.currentTask ?? 'Sẵn sàng làm việc'}
              </div>
              <div className="text-[10px] text-slate-400">
                Trang bị: {STAFF_ROLE_INFO[selectedStaff.role].gearLabel}
              </div>
            </div>

            {/* Skill, Efficiency, Salary */}
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-white/5 p-2 font-mono-num">
              <div>
                <div className="text-[10px] text-slate-400">Kỹ năng</div>
                <div className="text-sm font-bold text-white">{selectedStaff.skill}/100</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Hiệu suất</div>
                <div className="text-sm font-bold text-emerald-400">
                  {Math.round(selectedStaff.efficiency * 100)}%
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Lương/ngày</div>
                <div className="text-sm font-bold text-amber-400">${selectedStaff.salaryPerDay}</div>
              </div>
            </div>

            {/* Zone Assignment */}
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Phân công khu vực</label>
              <select
                value={selectedStaff.assignedZoneId ?? 'all'}
                onChange={(e) => assignStaffZone(selectedStaff.id, e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-400"
              >
                <option value="all">Toàn công viên (Tự động)</option>
                {unlockedZones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Salary Slider */}
            <div>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-slate-400">Điều chỉnh lương ngày</span>
                <span className="font-mono-num font-bold text-amber-400">${selectedStaff.salaryPerDay}</span>
              </div>
              <input
                type="range"
                min={60}
                max={350}
                step={5}
                value={selectedStaff.salaryPerDay}
                onChange={(e) => adjustStaffSalary(selectedStaff.id, parseInt(e.target.value, 10))}
                className="w-full accent-amber-500"
              />
            </div>

            {/* Character POV Camera */}
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
              <button
                onClick={() =>
                  setFollowTarget({ kind: 'staff', id: selectedStaff.id, mode: 'pov' })
                }
                className={`flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition-colors whitespace-nowrap ${
                  followTarget?.kind === 'staff' &&
                  followTarget.id === selectedStaff.id &&
                  followTarget.mode === 'pov'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Góc nhìn mắt
              </button>
              <button
                onClick={() =>
                  setFollowTarget({ kind: 'staff', id: selectedStaff.id, mode: 'follow' })
                }
                className={`flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition-colors whitespace-nowrap ${
                  followTarget?.kind === 'staff' &&
                  followTarget.id === selectedStaff.id &&
                  followTarget.mode === 'follow'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-white/10 text-slate-200 hover:bg-white/15'
                }`}
              >
                <Footprints className="w-3.5 h-3.5" />
                Theo sát
              </button>
            </div>

            {/* Actions */}
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
              <button
                onClick={() => trainStaff(selectedStaff.id)}
                disabled={selectedStaff.skill >= 100}
                className="flex items-center justify-center gap-1 rounded-lg bg-indigo-500/20 py-1.5 font-semibold text-indigo-300 hover:bg-indigo-500/30 disabled:opacity-40 whitespace-nowrap"
              >
                <GraduationCap className="w-3.5 h-3.5" />
                {selectedStaff.skill >= 100 ? 'Kỹ năng tối đa' : 'Đào tạo ($120)'}
              </button>
              <button
                onClick={() => panCameraTo(selectedStaff.x ?? 0, selectedStaff.z ?? 30)}
                className="flex items-center justify-center gap-1 rounded-lg bg-white/5 py-1.5 text-slate-200 hover:bg-white/10 whitespace-nowrap"
              >
                <Crosshair className="w-3.5 h-3.5" />
                Đi tới vị trí
              </button>
              <button
                onClick={() => fireStaff(selectedStaff.id)}
                className="col-span-2 flex items-center justify-center gap-1 rounded-lg bg-rose-500/20 py-1.5 font-semibold text-rose-300 hover:bg-rose-500/30"
              >
                <UserMinus className="w-3.5 h-3.5" />
                Sa thải nhân viên
              </button>
            </div>
          </div>
        )}

        {/* Selected NPC Visitor 3D Inspector */}
        {selectedNpc && (() => {
          const moodInfo = NPC_MOOD_META[selectedNpc.mood] ?? NPC_MOOD_META.neutral;
          const isFollowingThisNpc =
            followTarget?.kind === 'npc' && Number(followTarget.id) === selectedNpc.id;
          return (
            <div className="pointer-events-auto rounded-xl border border-cyan-400/35 bg-[#090e1a]/95 p-3.5 text-xs shadow-2xl space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/15"
                    style={{ backgroundColor: `#${selectedNpc.shirtColor.toString(16).padStart(6, '0')}33` }}
                  >
                    <User
                      className="w-5 h-5"
                      style={{ color: `#${selectedNpc.shirtColor.toString(16).padStart(6, '0')}` }}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-white truncate">
                      {selectedNpc.displayName || `Khách tham quan #${selectedNpc.id}`}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      {selectedNpc.isLiveViewer && (
                        <span className="rounded bg-pink-500/20 border border-pink-400/35 px-1.5 py-0.5 text-[10px] font-bold text-pink-300">
                          TikTok Live
                        </span>
                      )}
                      {selectedNpc.gender && (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-200">
                          {selectedNpc.gender === 'female' ? 'Nữ' : 'Nam'}
                        </span>
                      )}
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-200">
                        {AGE_GROUP_LABELS[selectedNpc.ageGroup] ?? 'Người lớn'}
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${moodInfo.cls}`}>
                        {moodInfo.label}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => selectNpcVisitor(null)}
                  className="text-slate-400 hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Hoạt động</span>
                  <span className="font-semibold text-cyan-300 truncate max-w-[165px]">
                    {selectedNpc.ridingTramId
                      ? 'Đang đi Xe điện Tham Quan'
                      : NPC_STATE_LABELS[selectedNpc.state] ?? 'Tham quan'}
                  </span>
                </div>
                {selectedNpc.ridingTramId && (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Phương tiện</span>
                    <span className="font-medium text-cyan-200 truncate max-w-[165px]">
                      Xe điện Tham Quan #{Math.max(1, trams.findIndex((t) => t.id === selectedNpc.ridingTramId) + 1)}
                    </span>
                  </div>
                )}
                {selectedNpcTargetDef && (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Điểm đến</span>
                    <span className="font-medium text-slate-200 truncate max-w-[165px]">
                      {selectedNpcTargetDef.name}
                    </span>
                  </div>
                )}
                {selectedNpc.isLiveViewer && selectedNpc.petSpecies && selectedNpc.petSpecies !== 'none' && (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Thú cưng</span>
                    <span className="font-medium text-amber-300 capitalize">{selectedNpc.petSpecies}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg bg-white/5 p-2 font-mono-num">
                <div>
                  <div className="text-[10px] text-slate-400">
                    {selectedNpc.isLiveViewer ? 'Tiền game hiện có' : 'Tiền mang theo'}
                  </div>
                  <div className="text-sm font-bold text-emerald-400">${Math.round(selectedNpc.cash)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">
                    {selectedNpc.isLiveViewer ? 'Quà / Thưởng xem' : 'Hài lòng'}
                  </div>
                  <div className="text-sm font-bold text-amber-300">
                    {selectedNpc.isLiveViewer
                      ? `💎${selectedNpc.totalGiftsValue ?? 0} · +$${selectedNpc.watchEarnings ?? 0}`
                      : `${Math.round(selectedNpc.satisfaction)}%`}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 text-[10px]">
                <div className="flex justify-between text-slate-300">
                  <span>Năng lượng</span>
                  <span className="font-mono-num">{Math.round(selectedNpc.energy)}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${Math.min(100, Math.max(0, selectedNpc.energy))}%` }}
                  />
                </div>
                <div className="flex justify-between text-slate-300 pt-0.5">
                  <span>Cơn đói / Khát</span>
                  <span className="font-mono-num">
                    {Math.round(selectedNpc.hunger)}% / {Math.round(selectedNpc.thirst)}%
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
                <button
                  onClick={() => setFollowTarget({ kind: 'npc', id: selectedNpc.id, mode: 'pov' })}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition-colors whitespace-nowrap ${
                    isFollowingThisNpc && followTarget?.mode === 'pov'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Góc nhìn mắt
                </button>
                <button
                  onClick={() => setFollowTarget({ kind: 'npc', id: selectedNpc.id, mode: 'follow' })}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition-colors whitespace-nowrap ${
                    isFollowingThisNpc && followTarget?.mode === 'follow'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-white/10 text-slate-200 hover:bg-white/15'
                  }`}
                >
                  <Footprints className="w-3.5 h-3.5" />
                  Theo sát
                </button>
                <button
                  onClick={() => panCameraTo(selectedNpc.x, selectedNpc.z)}
                  className="flex items-center justify-center gap-1 rounded-lg bg-white/5 py-1.5 text-slate-200 hover:bg-white/10 whitespace-nowrap"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Đi tới vị trí
                </button>
                <button
                  onClick={cycleFollowCharacter}
                  className="flex items-center justify-center gap-1 rounded-lg bg-white/5 py-1.5 text-slate-200 hover:bg-white/10 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Đổi người
                </button>
              </div>
            </div>
          );
        })()}

        {/* Selected Building Inspector */}
        {selectedBuilding && selectedDef && crowdMetrics && crowdStyle && (
          <div className="pointer-events-auto rounded-xl border border-sky-400/30 bg-[#090e1a]/94 p-3.5 text-xs shadow-2xl space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <BuildingThumbBox
                  defId={selectedDef.id}
                  name={selectedDef.name}
                  color={selectedBuilding.primaryColor}
                />
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-white truncate">{selectedDef.name}</div>
                  <div className="text-[11px] text-slate-400 font-mono-num">
                    Cấp {selectedBuilding.level}/3 · Bền {Math.round(selectedBuilding.condition)}%
                  </div>
                  <div className="text-[11px] text-emerald-400 font-mono-num">
                    Giá xây: ${selectedDef.cost.toLocaleString()}
                  </div>
                </div>
              </div>
              <button
                onClick={() => selectPlacedBuilding(null)}
                className="text-slate-400 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Utilization / Crowd & Wait Time Panel */}
            {selectedDef.capacity > 0 && (
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-300">Mức độ quá tải</span>
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${crowdStyle.badgeClass}`}>
                    {crowdStyle.label}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full transition-all ${crowdStyle.barClass}`}
                    style={{ width: `${Math.min(100, crowdMetrics.utilization)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-400">
                  <span>
                    {isLodgingBuilding(selectedDef.id) ? 'Đang lưu trú' : 'Đang chơi'}:{' '}
                    <strong className="text-white">{crowdMetrics.active}/{crowdMetrics.effCap}</strong>
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-amber-400" />
                    Chờ {crowdMetrics.queue}/{crowdMetrics.maxQueue} · ~{crowdMetrics.waitSeconds}s
                  </span>
                </div>
                {(crowdMetrics.crowdLevel === 'qua_tai' ||
                  (crowdMetrics.maxQueue > 0 && crowdMetrics.queue >= crowdMetrics.maxQueue)) && (
                  <div className="flex items-center gap-1 text-[10px] text-rose-300 pt-0.5">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>Đã chạm giới hạn xếp hàng – khách đang đi dạo xem xung quanh hoặc chuyển trò khác.</span>
                  </div>
                )}
              </div>
            )}

            {/* Revenue, Visitors & Queue */}
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-white/5 p-2 font-mono-num">
              <div>
                <div className="text-[10px] text-slate-400">Doanh thu</div>
                <div className="text-sm font-bold text-emerald-400">
                  ${selectedBuilding.totalRevenue.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Phục vụ</div>
                <div className="text-sm font-bold text-white">{selectedBuilding.visitorsServed}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Hàng đợi</div>
                <div className="text-sm font-bold text-amber-300">
                  {selectedBuilding.queueCount}
                  {selectedDef.capacity > 0 && selectedDef.id !== 'park_bench' && selectedDef.id !== 'restroom'
                    ? `/${crowdMetrics.maxQueue}`
                    : ''}
                </div>
              </div>
            </div>

            {/* Ticket / Room / Service Price Slider */}
            {selectedDef.ticketPrice > 0 && (
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">
                    {isLodgingBuilding(selectedDef.id) ? 'Giá phòng / đêm' : 'Giá vé / Dịch vụ'}
                  </span>
                  <span className="font-mono-num font-bold text-amber-400">${selectedBuilding.ticketPrice}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={Math.max(50, selectedDef.ticketPrice * 2)}
                  value={selectedBuilding.ticketPrice}
                  onChange={(e) =>
                    updateBuilding(selectedBuilding.uid, { ticketPrice: parseInt(e.target.value, 10) }, false)
                  }
                  className="w-full accent-amber-500"
                />
              </div>
            )}

            {/* Operating Hours Schedule (per ride / entertainment / service / firework plaza) */}
            {(selectedDef.category === 'rides' ||
              selectedDef.category === 'entertainment' ||
              selectedDef.category === 'services' ||
              selectedDef.id === 'monorail_station' ||
              selectedDef.id === 'firework_plaza') && (() => {
              const sched = getBuildingOperatingHours(selectedBuilding, selectedDef);
              const operatingNow = isBuildingOperatingNow(selectedBuilding, timeOfDay, selectedDef);
              const presets = [
                { label: '08-22h', open: 8, close: 22 },
                { label: '09-02h', open: 9, close: 2 },
                { label: '16-02h', open: 16, close: 2 },
                { label: '24/7', open: 0, close: 24 },
              ];
              return (
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1 font-medium text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                      Khung giờ hoạt động
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        !selectedBuilding.isOpen
                          ? 'bg-rose-500/15 text-rose-300 border-rose-400/30'
                          : operatingNow
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                      }`}
                    >
                      {!selectedBuilding.isOpen
                        ? 'Tạm đóng'
                        : operatingNow
                          ? 'Đang mở'
                          : 'Ngoài giờ'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5">Giờ mở</label>
                      <select
                        value={sched.openHour}
                        onChange={(e) =>
                          updateBuilding(selectedBuilding.uid, { openHour: parseInt(e.target.value, 10) })
                        }
                        className="w-full rounded-md border border-white/15 bg-slate-900 px-2 py-1 text-[11px] font-mono-num text-slate-200 focus:border-amber-400 focus:outline-none"
                      >
                        {Array.from({ length: 24 }, (_, h) => (
                          <option key={h} value={h}>
                            {String(h).padStart(2, '0')}:00
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5">Giờ đóng</label>
                      <select
                        value={sched.closeHour}
                        onChange={(e) =>
                          updateBuilding(selectedBuilding.uid, { closeHour: parseInt(e.target.value, 10) })
                        }
                        className="w-full rounded-md border border-white/15 bg-slate-900 px-2 py-1 text-[11px] font-mono-num text-slate-200 focus:border-amber-400 focus:outline-none"
                      >
                        {Array.from({ length: 24 }, (_, h) => {
                          const hr = h + 1;
                          return (
                            <option key={hr} value={hr === 24 ? 24 : hr}>
                              {hr === 24
                                ? '24:00 (Cả ngày)'
                                : `${String(hr).padStart(2, '0')}:00${hr <= 4 ? ' (Đêm)' : ''}`}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1">
                    {presets.map((p) => {
                      const active = sched.openHour === p.open && sched.closeHour === p.close;
                      return (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() =>
                            updateBuilding(selectedBuilding.uid, { openHour: p.open, closeHour: p.close })
                          }
                          className={`rounded py-1 text-[10px] font-mono-num transition-colors ${
                            active
                              ? 'bg-amber-500 text-slate-950 font-bold'
                              : 'bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="text-[10px] text-slate-400">
                    Lịch hiện tại: <strong className="text-slate-200">{formatOperatingWindow(sched.openHour, sched.closeHour)}</strong>
                  </div>
                </div>
              );
            })()}

            {/* Customizable Queue Limit */}
            {selectedDef.capacity > 0 && selectedDef.id !== 'park_bench' && selectedDef.id !== 'restroom' && (() => {
              const queueCap = getEffectiveMaxQueue(selectedBuilding, selectedDef);
              return (
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">Giới hạn xếp hàng</span>
                    <span className="font-mono-num font-bold text-cyan-300">
                      {queueCap === 0 ? 'Không xếp hàng (0)' : `${queueCap} khách`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    step={1}
                    value={queueCap}
                    onChange={(e) =>
                      updateBuilding(
                        selectedBuilding.uid,
                        { maxQueueLimit: parseInt(e.target.value, 10) },
                        false,
                      )
                    }
                    className="w-full accent-cyan-400"
                  />
                  <div className="grid grid-cols-5 gap-1">
                    {[0, 4, 8, 15, 25].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateBuilding(selectedBuilding.uid, { maxQueueLimit: preset })}
                        className={`rounded py-1 text-[10px] font-mono-num transition-colors ${
                          queueCap === preset
                            ? 'bg-cyan-500 text-slate-950 font-bold'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] leading-snug text-slate-400">
                    Khi đạt giới hạn hàng chờ, khách tự động đi dạo ngắm cảnh xung quanh hoặc sang trò khác.
                  </p>
                </div>
              );
            })()}

            {/* Building Scale Slider */}
            {selectedDef.id !== 'main_gate' && (
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">Kích thước (Tỷ lệ)</span>
                  <span className="font-mono-num font-bold text-sky-300">{selectedBuilding.scale.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={selectedBuilding.scale}
                  onChange={(e) => {
                    const nextScale = parseFloat(e.target.value);
                    if (
                      isPlacementValid(
                        selectedBuilding.defId,
                        selectedBuilding.x,
                        selectedBuilding.z,
                        nextScale,
                        selectedBuilding.uid,
                        selectedBuilding.rotation,
                      )
                    ) {
                      updateBuilding(selectedBuilding.uid, { scale: nextScale }, false);
                    }
                  }}
                  className="w-full accent-sky-500"
                />
              </div>
            )}

            {/* Color & Finish Customization */}
            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">Tùy chỉnh màu & vật liệu</div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {PALETTE_SWATCHES.map((c) => (
                  <button
                    key={c}
                    onClick={() => updateBuilding(selectedBuilding.uid, { primaryColor: c })}
                    style={{ backgroundColor: c }}
                    className={`h-4 w-4 rounded-full border ${
                      selectedBuilding.primaryColor === c ? 'border-white scale-110' : 'border-white/25'
                    }`}
                  />
                ))}
              </div>
              <div className="flex gap-1">
                {(['standard', 'metallic', 'glossy', 'matte'] as MaterialFinish[]).map((fin) => (
                  <button
                    key={fin}
                    onClick={() => updateBuilding(selectedBuilding.uid, { materialFinish: fin })}
                    className={`flex-1 rounded py-1 text-[10px] font-medium ${
                      selectedBuilding.materialFinish === fin
                        ? 'bg-indigo-500 text-white'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {fin === 'standard' ? 'Chuẩn' : fin === 'metallic' ? 'Kim loại' : fin === 'glossy' ? 'Bóng' : 'Nhám'}
                  </button>
                ))}
              </div>
            </div>

            {/* On-Ride POV Camera Button */}
            {RIDE_CAM_IDS.has(selectedBuilding.defId) && (
              <button
                onClick={() =>
                  setRideCameraUid(rideCameraUid === selectedBuilding.uid ? null : selectedBuilding.uid)
                }
                className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors ${
                  rideCameraUid === selectedBuilding.uid
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-indigo-500 text-white hover:bg-indigo-400'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                {rideCameraUid === selectedBuilding.uid
                  ? 'Thoát góc nhìn trên trò chơi'
                  : 'Ngồi thử trò chơi (Ride Cam)'}
              </button>
            )}

            {selectedBuilding.defId === 'firework_plaza' && (
              <button
                onClick={() => toggleFireworks()}
                className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  fireworksActive
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                {fireworksActive ? 'Dừng bắn pháo hoa' : 'Bắn pháo hoa ngay'}
              </button>
            )}

            {/* Action Grid */}
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
              {selectedBuilding.level < 3 && (
                <button
                  onClick={() => upgradeBuilding(selectedBuilding.uid)}
                  className="flex items-center justify-center gap-1 rounded-lg bg-amber-500/20 py-1.5 font-semibold text-amber-300 hover:bg-amber-500/30"
                >
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                  Nâng cấp (${Math.round(selectedDef.cost * 0.65 * selectedBuilding.level)})
                </button>
              )}
              {selectedBuilding.condition < 95 && (
                <button
                  onClick={() => repairBuilding(selectedBuilding.uid)}
                  className="flex items-center justify-center gap-1 rounded-lg bg-emerald-500/20 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/30"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Bảo trì
                </button>
              )}
              <button
                onClick={() => {
                  const nextRot = (selectedBuilding.rotation + Math.PI / 4) % (Math.PI * 2);
                  if (
                    isPlacementValid(
                      selectedBuilding.defId,
                      selectedBuilding.x,
                      selectedBuilding.z,
                      selectedBuilding.scale,
                      selectedBuilding.uid,
                      nextRot,
                    )
                  ) {
                    updateBuilding(selectedBuilding.uid, { rotation: nextRot });
                  } else {
                    pushNotification('Không thể xoay tại chỗ', 'Vị trí xoay bị vướng công trình khác hoặc ranh giới khu đất.', 'warning');
                  }
                }}
                className="flex items-center justify-center gap-1 rounded-lg bg-white/5 py-1.5 text-slate-200 hover:bg-white/10"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Xoay 45°
              </button>
              <button
                onClick={() => setToolMode('move')}
                className="flex items-center justify-center gap-1 rounded-lg bg-white/5 py-1.5 text-slate-200 hover:bg-white/10"
              >
                <Move className="w-3.5 h-3.5" />
                Di chuyển
              </button>
              <button
                onClick={copySelectedBuilding}
                className="flex items-center justify-center gap-1 rounded-lg bg-white/5 py-1.5 text-slate-200 hover:bg-white/10"
              >
                <Copy className="w-3.5 h-3.5" />
                Sao chép
              </button>
              <button
                onClick={() => updateBuilding(selectedBuilding.uid, { isOpen: !selectedBuilding.isOpen })}
                className={`flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium ${
                  selectedBuilding.isOpen
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {selectedBuilding.isOpen ? 'Đang mở' : 'Đang đóng'}
              </button>
              {selectedDef.id !== 'main_gate' && (
                <button
                  onClick={() => demolishBuilding(selectedBuilding.uid)}
                  className="col-span-2 flex items-center justify-center gap-1 rounded-lg bg-rose-500/20 py-1.5 font-semibold text-rose-300 hover:bg-rose-500/30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Tháo dỡ (+${Math.round(selectedDef.cost * 0.5)})
                </button>
              )}
            </div>
            {selectedDef.id !== 'main_gate' && (
              <div className="text-[10px] text-slate-400 leading-snug">
                Mẹo: Kéo mũi tên trục X/Z hoặc nhấp vòng xoay xanh trực tiếp trên công trình 3D để chỉnh nhanh.
              </div>
            )}
          </div>
        )}

        {/* Active Quests Compact List (Desktop only; compact screens use Quests modal via Menu) */}
        {!isCompactLayout && activeQuests.length > 0 && (
          <div className="pointer-events-auto rounded-xl border border-white/10 bg-[#090e1a]/90 p-3 text-xs shadow-xl space-y-2">
            <div className="font-display text-xs font-bold text-amber-400">Nhiệm vụ đang thực hiện</div>
            {activeQuests.map((q) => (
              <div key={q.id} className="space-y-1 pt-1.5 border-t border-white/5 first:border-t-0 first:pt-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-200 truncate">{q.title}</span>
                  <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                    {q.progress}/{q.target}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all"
                    style={{ width: `${Math.min(100, (q.progress / q.target) * 100)}%` }}
                  />
                </div>
                {q.completed && !q.claimed && (
                  <button
                    onClick={() => claimQuestReward(q.id)}
                    className="mt-1 flex w-full items-center justify-center gap-1 rounded-md bg-emerald-500 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Gift className="w-3 h-3" />
                    Nhận +${q.rewardCash.toLocaleString()}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </aside>

      {/* Bottom-Right Minimap (Desktop only) */}
      {!isCompactLayout && (
        <div className="pointer-events-auto fixed bottom-3 right-3.5 z-10 hidden lg:flex flex-col rounded-xl border border-white/10 bg-[#090e1a]/90 p-2 shadow-2xl">
          <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1 px-0.5">
            <span className="font-semibold text-slate-300">Bản đồ công viên</span>
            <span>Nhấp để di chuyển</span>
          </div>
          <canvas
            ref={minimapRef}
            width={148}
            height={148}
            onClick={handleMinimapClick}
            className="cursor-crosshair rounded-lg border border-white/10"
          />
        </div>
      )}
    </>
  );
};

