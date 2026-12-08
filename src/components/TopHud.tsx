import React, { useEffect, useState } from 'react';
import {
  Sun,
  Cloud,
  CloudRain,
  CloudFog,
  Pause,
  Play,
  FastForward,
  Camera,
  Eye,
  Compass,
  Volume2,
  VolumeX,
  Save,
  Zap,
  Droplets,
  Users,
  Smile,
  Award,
  DollarSign,
  PawPrint,
  Gauge,
  Flame,
  Film,
  Maximize2,
  Minimize2,
  Menu,
  X,
  BarChart3,
  MapPin,
  Trophy,
  SlidersHorizontal,
  UserCheck,
  Flag,
  Sparkles,
  Radio,
  GripVertical,
  RotateCcw,
  UserPlus,
  EyeOff,
} from 'lucide-react';
import { useParkStore } from '../store/useParkStore';
import { CameraMode, GraphicsQuality, HeatmapMode, WeatherType } from '../types/game';
import { useDeviceProfile } from '../hooks/useDeviceProfile';
import { useDraggableHud } from '../hooks/useDraggableHud';
import { useTikTokLive } from '../hooks/useTikTokLive';
import { inputBridge } from '../engine/inputBridge';
import { PWAInstallButton } from './PWAInstallButton';

interface TopHudProps {
  onOpenModal: (tab: 'economy' | 'staff' | 'zones' | 'quests' | 'saves') => void;
  onOpenTikTok: () => void;
  onEnterViewer: () => void;
}

function formatHour(hourFloat: number): string {
  const h = Math.floor(hourFloat) % 24;
  const m = Math.floor((hourFloat - Math.floor(hourFloat)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getPhaseLabel(hour: number): string {
  if (hour >= 5.5 && hour < 7.5) return 'Bình minh';
  if (hour >= 7.5 && hour < 17.0) return 'Ban ngày';
  if (hour >= 17.0 && hour < 19.5) return 'Hoàng hôn';
  return 'Ban đêm';
}

export const TopHud: React.FC<TopHudProps> = ({ onOpenModal, onOpenTikTok, onEnterViewer }) => {
  const { isCompactLayout, isPhone, isFullscreen, toggleFullscreen } = useDeviceProfile();
  const { status: tiktokStatus } = useTikTokLive();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [audioMixerOpen, setAudioMixerOpen] = useState(false);
  const [liveFps, setLiveFps] = useState(inputBridge.liveFps);
  const mainBarDrag = useDraggableHud({ storageKey: 'park_hud_main_v1' });
  const statsBarDrag = useDraggableHud({ storageKey: 'park_hud_stats_v1' });

  useEffect(() => {
    return inputBridge.subscribe(() => {
      setLiveFps(inputBridge.liveFps);
    });
  }, []);

  const money = useParkStore((s) => s.money);
  const level = useParkStore((s) => s.level);
  const xp = useParkStore((s) => s.xp);
  const reputation = useParkStore((s) => s.reputation);
  const satisfaction = useParkStore((s) => s.satisfaction);
  const activePlayerNpcId = useParkStore((s) => s.activePlayerNpcId);
  const visitorCount = useParkStore((s) => s.npcs.length);
  const liveViewerCount = useParkStore((s) =>
    s.npcs.reduce((acc, n) => acc + (n.isLiveViewer ? 1 : 0), 0),
  );
  const virtualGuestCount = useParkStore((s) =>
    s.npcs.reduce((acc, n) => acc + (!n.isLiveViewer && n.id !== s.activePlayerNpcId ? 1 : 0), 0),
  );
  const childCount = useParkStore((s) =>
    s.npcs.reduce((acc, n) => acc + (n.ageGroup === 'child' ? 1 : 0), 0),
  );
  const petCount = useParkStore((s) => s.pets.length);
  const powerSupply = useParkStore((s) => s.powerSupply);
  const powerDemand = useParkStore((s) => s.powerDemand);
  const waterSupply = useParkStore((s) => s.waterSupply);
  const waterDemand = useParkStore((s) => s.waterDemand);

  const day = useParkStore((s) => s.day);
  const timeOfDay = useParkStore((s) => s.timeOfDay);
  const gameSpeed = useParkStore((s) => s.gameSpeed);
  const weather = useParkStore((s) => s.weather);
  const autoWeather = useParkStore((s) => s.autoWeather);
  const cameraMode = useParkStore((s) => s.cameraMode);
  const graphicsQuality = useParkStore((s) => s.graphicsQuality);
  const autoQuality = useParkStore((s) => s.autoQuality);
  const heatmapMode = useParkStore((s) => s.heatmapMode);
  const soundMuted = useParkStore((s) => s.soundMuted);
  const audioSettings = useParkStore((s) => s.audioSettings);
  const followTarget = useParkStore((s) => s.followTarget);
  const parade = useParkStore((s) => s.parade);
  const fireworksActive = useParkStore((s) => s.fireworksActive);
  const isLiveRoomActive = useParkStore((s) => s.isLiveRoomActive);
  const virtualGuestQuota = useParkStore((s) => s.virtualGuestQuota);
  const claimableQuests = useParkStore((s) => s.quests.filter((q) => q.completed && !q.claimed).length);

  const setGameSpeed = useParkStore((s) => s.setGameSpeed);
  const setWeather = useParkStore((s) => s.setWeather);
  const setAutoWeather = useParkStore((s) => s.setAutoWeather);
  const setCameraMode = useParkStore((s) => s.setCameraMode);
  const setGraphicsQuality = useParkStore((s) => s.setGraphicsQuality);
  const setAutoQuality = useParkStore((s) => s.setAutoQuality);
  const setHeatmapMode = useParkStore((s) => s.setHeatmapMode);
  const toggleMute = useParkStore((s) => s.toggleMute);
  const setAudioSettings = useParkStore((s) => s.setAudioSettings);
  const setFollowTarget = useParkStore((s) => s.setFollowTarget);
  const cycleFollowCharacter = useParkStore((s) => s.cycleFollowCharacter);
  const launchParade = useParkStore((s) => s.launchParade);
  const toggleFireworks = useParkStore((s) => s.toggleFireworks);
  const addVirtualGuests = useParkStore((s) => s.addVirtualGuests);
  const setVirtualGuestQuota = useParkStore((s) => s.setVirtualGuestQuota);

  const weatherOptions: { id: WeatherType; label: string; icon: React.ReactNode }[] = [
    { id: 'sunny', label: 'Nắng', icon: <Sun className="w-3.5 h-3.5" /> },
    { id: 'cloudy', label: 'Mây', icon: <Cloud className="w-3.5 h-3.5" /> },
    { id: 'rain', label: 'Mưa', icon: <CloudRain className="w-3.5 h-3.5" /> },
    { id: 'fog', label: 'Sương', icon: <CloudFog className="w-3.5 h-3.5" /> },
  ];

  const cameraOptions: { id: CameraMode; label: string; icon: React.ReactNode }[] = [
    { id: 'orbit', label: 'Quỹ đạo', icon: <Compass className="w-3.5 h-3.5" /> },
    { id: 'topdown', label: 'Từ trên', icon: <Camera className="w-3.5 h-3.5" /> },
    { id: 'cinematic', label: 'Bay cảnh', icon: <Film className="w-3.5 h-3.5" /> },
    { id: 'firstperson', label: 'Đi bộ', icon: <Eye className="w-3.5 h-3.5" /> },
  ];

  const qualityTiers: { id: GraphicsQuality; label: string; desc: string }[] = [
    { id: 'cinematic_ultra', label: 'Siêu thực', desc: 'HDRI + Skinned NPCs + Color Grading + 2K Bóng' },
    { id: 'ultra', label: 'Ultra', desc: 'HDRI + Bloom + Skinned NPCs' },
    { id: 'high', label: 'Cao', desc: 'Bloom + Đổ bóng 1.5K' },
    { id: 'medium', label: 'Vừa', desc: 'Tối ưu FPS cao' },
  ];
  const activeQualityIdx = Math.max(
    0,
    qualityTiers.findIndex((q) => q.id === graphicsQuality),
  );
  const currentQuality = qualityTiers[activeQualityIdx];
  const nextQuality = qualityTiers[(activeQualityIdx + 1) % qualityTiers.length];

  const heatmapOptions: { id: HeatmapMode; label: string }[] = [
    { id: 'none', label: 'Tắt' },
    { id: 'excitement', label: 'Vui' },
    { id: 'crowd', label: 'Đông' },
    { id: 'revenue', label: 'Thu' },
  ];

  const powerOk = powerSupply >= powerDemand;
  const waterOk = waterSupply >= waterDemand;

  const cycleSpeed = () => {
    const next = gameSpeed === 0 ? 1 : gameSpeed === 1 ? 2 : gameSpeed === 2 ? 3 : 0;
    setGameSpeed(next as 0 | 1 | 2 | 3);
  };

  if (isCompactLayout) {
    return (
      <>
        <header
          className="pointer-events-none fixed top-0 left-0 right-0 z-20 p-2"
          style={{ paddingTop: 'max(8px, env(safe-area-inset-top, 8px))' }}
        >
          <div className="pointer-events-auto flex items-center justify-between gap-1.5 rounded-xl border border-white/10 bg-[#090e1a]/92 px-2.5 py-1 shadow-2xl backdrop-blur-md">
            {/* Compact Left: Brand Level + Money + Visitors + Satisfaction */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-400 font-display font-bold text-xs">
                C{level}
              </div>

              <button
                type="button"
                onClick={() => onOpenModal('economy')}
                className="flex min-h-[40px] items-center gap-1 rounded-lg px-1.5 hover:bg-white/5 active:scale-95 whitespace-nowrap"
                title="Tài chính công viên"
              >
                <DollarSign className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className={`font-mono-num text-xs sm:text-sm font-bold ${money < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  ${money.toLocaleString()}
                </span>
              </button>

              <div className="flex items-center gap-1 text-xs whitespace-nowrap" title="Khách tham quan">
                <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="font-mono-num font-semibold text-white">{visitorCount}</span>
              </div>

              {!isPhone && (
                <div className="flex items-center gap-1 text-xs whitespace-nowrap" title="Mức độ hài lòng">
                  <Smile className={`w-3.5 h-3.5 ${satisfaction >= 70 ? 'text-emerald-400' : satisfaction >= 45 ? 'text-amber-400' : 'text-rose-400'}`} />
                  <span className="font-mono-num font-semibold text-white">{satisfaction}%</span>
                </div>
              )}

              {!isPhone && (
                <div className="hidden md:flex items-center gap-1.5 pl-2 border-l border-white/10 text-xs font-mono-num text-slate-300 whitespace-nowrap">
                  <span>N{day}</span>
                  <span className="font-bold text-white">{formatHour(timeOfDay)}</span>
                </div>
              )}
            </div>

            {/* Compact Right: Speed cycle + Save + Fullscreen + Drawer */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={cycleSpeed}
                title="Đổi tốc độ mô phỏng"
                className={`flex min-h-[40px] min-w-[44px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-mono-num font-bold active:scale-95 ${
                  gameSpeed === 0
                    ? 'bg-rose-500 text-white'
                    : 'bg-amber-500 text-slate-950'
                }`}
              >
                {gameSpeed === 0 ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : gameSpeed === 3 ? (
                  <>
                    <FastForward className="w-3 h-3" />
                    <span>3x</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3" />
                    <span>{gameSpeed}x</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onOpenModal('saves')}
                title="Lưu & Đồng bộ Cloud"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg bg-white/5 text-sky-400 hover:bg-white/10 active:scale-95"
              >
                <Save className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg bg-white/5 text-slate-200 hover:bg-white/10 active:scale-95"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                title="Mở bảng điều khiển & cài đặt"
                className="relative flex min-h-[40px] min-w-[42px] items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/15 active:scale-95"
              >
                <Menu className="w-4 h-4" />
                {claimableQuests > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[9px] font-extrabold text-slate-950">
                    {claimableQuests}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Mobile / Tablet Slide-over Menu Drawer */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          >
            <aside
              className="flex h-full w-[min(340px,88vw)] flex-col border-l border-white/15 bg-[#090e1a] p-4 shadow-2xl overflow-y-auto"
              style={{
                paddingTop: 'max(16px, env(safe-area-inset-top, 16px))',
                paddingBottom: 'max(16px, env(safe-area-inset-bottom, 16px))',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">PARK EMPIRE 3D</h2>
                  <p className="text-[11px] font-mono-num text-slate-400">
                    Cấp {level} ({xp} XP) · Ngày {day} · {formatHour(timeOfDay)} ({getPhaseLabel(timeOfDay)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Park Health Summary */}
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="text-[10px] text-slate-400">Hài lòng / Danh tiếng</div>
                  <div className="mt-0.5 font-mono-num font-bold text-white">
                    {satisfaction}% · {reputation}%
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="text-[10px] text-slate-400">Khách & Thú cưng</div>
                  <div className="mt-0.5 font-mono-num font-bold text-sky-300">
                    {visitorCount} ({childCount} trẻ · {petCount} thú)
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="text-[10px] text-slate-400">Điện năng</div>
                  <div className={`mt-0.5 font-mono-num font-bold ${powerOk ? 'text-yellow-300' : 'text-rose-400'}`}>
                    {powerDemand} / {powerSupply} kW
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="text-[10px] text-slate-400">Nguồn nước</div>
                  <div className={`mt-0.5 font-mono-num font-bold ${waterOk ? 'text-cyan-300' : 'text-rose-400'}`}>
                    {waterDemand} / {waterSupply} m³
                  </div>
                </div>
              </div>

              {/* Management Shortcuts */}
              <div className="mt-4 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-400">Quản lý công viên</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenModal('economy');
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-semibold text-slate-200"
                  >
                    <BarChart3 className="w-4 h-4 text-sky-400" />
                    Kinh tế
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenModal('staff');
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-semibold text-slate-200"
                  >
                    <Users className="w-4 h-4 text-indigo-400" />
                    Nhân sự
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenModal('zones');
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300"
                  >
                    <MapPin className="w-4 h-4" />
                    Mở rộng đất
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenModal('quests');
                    }}
                    className="relative flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-semibold text-slate-200"
                  >
                    <Trophy className="w-4 h-4 text-amber-400" />
                    Nhiệm vụ
                    {claimableQuests > 0 && (
                      <span className="ml-auto rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                        {claimableQuests}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenModal('saves');
                    }}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/15 px-3 text-xs font-bold text-sky-200"
                  >
                    <Save className="w-4 h-4 text-sky-400" />
                    Lưu & Cloud
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      launchParade();
                    }}
                    className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold whitespace-nowrap ${
                      parade?.active
                        ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                        : 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                    }`}
                  >
                    <Flag className="w-4 h-4 text-amber-400 shrink-0" />
                    {parade?.active ? 'Xem Diễu binh' : 'Diễu binh'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      toggleFireworks();
                    }}
                    className={`col-span-2 flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold whitespace-nowrap ${
                      fireworksActive
                        ? 'border-fuchsia-400/60 bg-fuchsia-500/25 text-fuchsia-200'
                        : 'border-purple-400/35 bg-purple-500/15 text-purple-200'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-fuchsia-300 shrink-0" />
                    {fireworksActive ? 'Dừng bắn Pháo hoa' : 'Bắn Pháo hoa lễ hội'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenTikTok();
                    }}
                    className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap ${
                      tiktokStatus.connected
                        ? 'border-rose-400/60 bg-rose-500/25 text-rose-100'
                        : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                    }`}
                  >
                    <Radio className="w-4 h-4 text-rose-300 shrink-0" />
                    TikTok Live {liveViewerCount > 0 ? `(${liveViewerCount})` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onEnterViewer();
                    }}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3 text-xs font-bold text-cyan-200 whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 text-cyan-300 shrink-0" />
                    Vào Chơi 3D
                  </button>
                </div>
              </div>

              {/* Camera Modes */}
              <div className="mt-4 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-400">Chế độ Camera</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {cameraOptions.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => setCameraMode(c.id)}
                      className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors ${
                        cameraMode === c.id && !followTarget
                          ? 'bg-indigo-500 text-white'
                          : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {c.icon}
                      {c.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      if (followTarget) setFollowTarget(null);
                      else cycleFollowCharacter();
                    }}
                    className={`col-span-2 flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors ${
                      followTarget
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/30 hover:bg-cyan-500/25'
                    }`}
                  >
                    <UserCheck className="w-4 h-4" />
                    {followTarget ? 'Thoát góc nhìn nhân vật' : 'Xem góc nhìn từ nhân vật'}
                  </button>
                </div>
              </div>

              {/* Weather & Heatmap */}
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-400">Thời tiết</span>
                  <button
                    type="button"
                    onClick={() => setAutoWeather(!autoWeather)}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                      autoWeather ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5 text-slate-400'
                    }`}
                  >
                    Tự động: {autoWeather ? 'Bật' : 'Tắt'}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {weatherOptions.map((w) => (
                    <button
                      type="button"
                      key={w.id}
                      onClick={() => setWeather(w.id)}
                      className={`flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium ${
                        weather === w.id ? 'bg-sky-500 text-slate-950 font-bold' : 'bg-white/5 text-slate-300'
                      }`}
                    >
                      {w.icon}
                      <span>{w.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-400">Bản đồ nhiệt</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {heatmapOptions.map((h) => (
                    <button
                      type="button"
                      key={h.id}
                      onClick={() => setHeatmapMode(h.id)}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold ${
                        heatmapMode === h.id ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300'
                      }`}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Graphics Quality & Auto FPS */}
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Đồ họa 3D</span>
                  <span className="font-mono-num text-[11px] text-emerald-400">{liveFps} FPS</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {qualityTiers.map((q) => (
                    <button
                      type="button"
                      key={q.id}
                      onClick={() => setGraphicsQuality(q.id)}
                      className={`min-h-[40px] rounded-lg px-2 text-xs font-semibold ${
                        graphicsQuality === q.id ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setAutoQuality(!autoQuality)}
                  className={`flex min-h-[40px] w-full items-center justify-between rounded-lg px-3 text-xs font-medium ${
                    autoQuality ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30' : 'bg-white/5 text-slate-400'
                  }`}
                >
                  <span>Tự điều chỉnh theo FPS</span>
                  <span className="font-bold">{autoQuality ? 'BẬT' : 'TẮT'}</span>
                </button>
              </div>

              {/* Audio, Mixer, Fullscreen & PWA Install */}
              <div className="mt-4 space-y-2.5">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between font-semibold text-white">
                    <span>Âm thanh công viên</span>
                    <span className="font-mono-num text-emerald-400">
                      {soundMuted ? 'Đã tắt' : `${Math.round(audioSettings.master * 100)}%`}
                    </span>
                  </div>
                  {(
                    [
                      { key: 'master', label: 'Tổng âm lượng' },
                      { key: 'ambience', label: 'Trò chuyện & Công viên' },
                      { key: 'rides', label: 'Động cơ, Xiếc & Nước' },
                      { key: 'sirens', label: 'Còi cứu hỏa & Sự kiện' },
                      { key: 'ui', label: 'Hiệu ứng UI' },
                    ] as const
                  ).map((row) => (
                    <div key={row.key} className="space-y-0.5">
                      <div className="flex justify-between text-slate-300">
                        <span>{row.label}</span>
                        <span className="font-mono-num text-slate-400">
                          {Math.round(audioSettings[row.key] * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(audioSettings[row.key] * 100)}
                        onChange={(e) =>
                          setAudioSettings({ [row.key]: parseInt(e.target.value, 10) / 100 })
                        }
                        className="w-full accent-cyan-400"
                      />
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white/5 text-xs font-semibold text-slate-200"
                  >
                    {soundMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
                    {soundMuted ? 'Bật âm' : 'Tắt âm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white/5 text-xs font-semibold text-slate-200"
                  >
                    {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    {isFullscreen ? 'Thu nhỏ' : 'Toàn màn'}
                  </button>
                </div>
                <PWAInstallButton className="w-full min-h-[44px]" />
              </div>
            </aside>
          </div>
        )}
      </>
    );
  }

  return (
    <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex flex-col items-start gap-2 p-3.5">
      {/* Row 1 (TOP): Main Control Toolbar — freely draggable */}
      <div
        {...mainBarDrag.dragProps}
        style={mainBarDrag.dragStyle}
        title="Kéo khoảng trống trên thanh để di chuyển tự do"
        className={`pointer-events-auto flex w-fit max-w-full flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#090e1a]/90 px-3 py-2 shadow-2xl cursor-grab active:cursor-grabbing ${
          mainBarDrag.isDragging ? 'ring-1 ring-cyan-400/50 select-none' : ''
        }`}
      >
        <div className="flex items-center gap-1 text-slate-500">
          <GripVertical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {mainBarDrag.hasMoved && (
            <button
              type="button"
              onClick={mainBarDrag.resetOffset}
              title="Đặt lại vị trí thanh chính"
              className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-cyan-300"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Day & Real-Time Clock */}
        <div
          className="flex items-center gap-2 pr-2.5 border-r border-white/10 whitespace-nowrap"
          title="Thời gian thực đồng bộ theo múi giờ hiện tại (Công viên mở cửa 24/7)"
        >
          <span className="text-xs font-medium text-slate-400">Ngày {day}</span>
          <span className="font-mono-num text-sm font-bold text-white">{formatHour(timeOfDay)}</span>
          <span className="text-[11px] text-amber-300/90">{getPhaseLabel(timeOfDay)}</span>
        </div>

        {/* Weather Controls */}
        <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-0.5">
          {weatherOptions.map((w) => (
            <button
              key={w.id}
              onClick={() => setWeather(w.id)}
              title={`Thời tiết: ${w.label}`}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                weather === w.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              {w.icon}
              <span className="hidden sm:inline">{w.label}</span>
            </button>
          ))}
          <button
            onClick={() => setAutoWeather(!autoWeather)}
            title="Tự động thay đổi thời tiết"
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              autoWeather ? 'text-emerald-400 bg-emerald-500/15' : 'text-slate-400 hover:text-white'
            }`}
          >
            Auto
          </button>
        </div>

        {/* Speed Controls */}
        <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-0.5 border-l border-white/10 pl-1">
          <button
            onClick={() => setGameSpeed(0)}
            title="Tạm dừng"
            className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
              gameSpeed === 0 ? 'bg-rose-500 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Pause className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setGameSpeed(1)}
            title="Tốc độ 1x"
            className={`flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-mono-num font-semibold transition-colors ${
              gameSpeed === 1 ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Play className="w-3 h-3" />
            1x
          </button>
          <button
            onClick={() => setGameSpeed(2)}
            title="Tốc độ 2x"
            className={`rounded-md px-2 py-1 text-xs font-mono-num font-semibold transition-colors ${
              gameSpeed === 2 ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            2x
          </button>
          <button
            onClick={() => setGameSpeed(3)}
            title="Tốc độ 3x"
            className={`flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-mono-num font-semibold transition-colors ${
              gameSpeed === 3 ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <FastForward className="w-3 h-3" />
            3x
          </button>
        </div>

        {/* Camera Mode + Character POV */}
        <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-0.5">
          {cameraOptions.map((c) => (
            <button
              key={c.id}
              onClick={() => setCameraMode(c.id)}
              title={`Góc nhìn: ${c.label}`}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                cameraMode === c.id && !followTarget
                  ? 'bg-indigo-500 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              {c.icon}
              <span className="hidden md:inline">{c.label}</span>
            </button>
          ))}
          <button
            onClick={() => (followTarget ? setFollowTarget(null) : cycleFollowCharacter())}
            title="Xem từ góc nhìn của một nhân vật trong công viên"
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              followTarget
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'text-cyan-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Góc nhìn NV</span>
          </button>
        </div>

        {/* Heatmap Overlay Mode */}
        <div
          className="flex items-center gap-0.5 rounded-lg bg-white/5 p-0.5 border-l border-white/10 pl-1"
          title="Bản đồ nhiệt công viên (Hào hứng / Đông đúc / Doanh thu)"
        >
          <Flame
            className={`w-3.5 h-3.5 mx-1 ${heatmapMode !== 'none' ? 'text-amber-400' : 'text-slate-400'}`}
          />
          {heatmapOptions.map((h) => (
            <button
              key={h.id}
              onClick={() => setHeatmapMode(h.id)}
              className={`rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                heatmapMode === h.id
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              {h.label}
            </button>
          ))}
        </div>

        {heatmapMode !== 'none' && (
          <div className="hidden xl:flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1 text-[10px] text-slate-300 whitespace-nowrap">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs bg-emerald-500" />
              Cao
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs bg-amber-500" />
              TB
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs bg-rose-500" />
              Thấp
            </span>
          </div>
        )}

        {/* Quality, Auto-FPS, PWA Install, Parade, Live & Audio */}
        <div className="flex items-center gap-1 pl-1 border-l border-white/10">
          <button
            onClick={() => setGraphicsQuality(nextQuality.id)}
            title={`Chất lượng đồ họa: ${currentQuality.label} (${currentQuality.desc}) · ${liveFps} FPS`}
            className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              currentQuality.id === 'cinematic_ultra'
                ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                : currentQuality.id === 'ultra' || currentQuality.id === 'high'
                  ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <Gauge className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{currentQuality.label}</span>
          </button>
          <button
            onClick={() => setAutoQuality(!autoQuality)}
            title="Tự động tối ưu đồ họa theo FPS thiết bị"
            className={`rounded-lg px-2 py-1.5 text-[11px] font-mono-num font-semibold transition-colors whitespace-nowrap ${
              autoQuality ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            {autoQuality ? `Auto ${liveFps}` : `${liveFps} FPS`}
          </button>
          <PWAInstallButton compact className="min-h-0 py-1 px-2" />
          <button
            onClick={() => launchParade()}
            title={parade?.active ? 'Đoàn diễu binh đang diễn ra' : 'Khởi hành đoàn diễu binh cảnh sát (1+6)'}
            className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              parade?.active
                ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40 hover:bg-rose-500/35'
                : 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            <Flag className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Diễu binh</span>
          </button>
          <button
            onClick={() => toggleFireworks()}
            title={fireworksActive ? 'Dừng màn trình diễn pháo hoa' : 'Bắt đầu bắn pháo hoa lễ hội'}
            className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              fireworksActive
                ? 'bg-fuchsia-500/30 text-fuchsia-200 border border-fuchsia-400/50 hover:bg-fuchsia-500/40'
                : 'bg-purple-500/15 text-purple-300 hover:bg-purple-500/25'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">{fireworksActive ? 'Dừng pháo hoa' : 'Pháo hoa'}</span>
          </button>
          <button
            onClick={onOpenTikTok}
            title="Kết nối TikTok Live, mã QR & quản lý nhân vật 3D"
            className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tiktokStatus.connected || isLiveRoomActive
                ? 'bg-rose-500 text-white border border-rose-300/60 hover:bg-rose-400'
                : 'bg-rose-500/15 text-rose-300 border border-rose-400/30 hover:bg-rose-500/25'
            }`}
          >
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">TikTok Live</span>
            {liveViewerCount > 0 && (
              <span className="rounded bg-black/30 px-1 text-[10px] font-mono-num font-bold">
                {liveViewerCount}
              </span>
            )}
          </button>
          {(isLiveRoomActive || tiktokStatus.connected) && (
            <div className="flex items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-1.5 py-0.5 text-[11px] whitespace-nowrap">
              <button
                type="button"
                onClick={() => addVirtualGuests(5)}
                title="Thêm 5 khách tham quan ảo vào công viên"
                className="flex items-center gap-1 rounded px-1.5 py-1 font-semibold text-cyan-200 hover:bg-cyan-500/25"
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span>+5 khách ảo</span>
              </button>
              {(virtualGuestCount > 0 || virtualGuestQuota > 0) && (
                <button
                  type="button"
                  onClick={() => setVirtualGuestQuota(0)}
                  title="Ẩn toàn bộ khách tham quan ảo"
                  className="flex items-center gap-1 rounded px-1.5 py-1 font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-mono-num">{virtualGuestCount}</span>
                </button>
              )}
            </div>
          )}
          <button
            onClick={onEnterViewer}
            title="Vào trực tiếp công viên 3D với tư cách Người chơi"
            className="flex items-center gap-1 rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-2 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Vào Chơi</span>
          </button>
          <button
            onClick={() => onOpenModal('saves')}
            title="Lưu, Tải & Đồng bộ Cloud"
            className="flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Lưu</span>
          </button>
          <button
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
            className="rounded-lg bg-white/5 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <div className="relative flex items-center gap-1">
            <button
              onClick={toggleMute}
              title={soundMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}
              className="rounded-lg bg-white/5 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
            >
              {soundMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              onClick={() => setAudioMixerOpen((v) => !v)}
              title="Tùy chỉnh âm thanh công viên"
              className={`rounded-lg p-1.5 transition-colors ${
                audioMixerOpen
                  ? 'bg-cyan-500 text-slate-950'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            {audioMixerOpen && (
              <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-white/15 bg-[#090e1a]/98 p-3.5 text-xs shadow-2xl space-y-2.5">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="font-display font-bold text-white">Tùy biến âm thanh 3D</span>
                  <button
                    onClick={() => setAudioMixerOpen(false)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {(
                  [
                    { key: 'master', label: 'Tổng âm lượng' },
                    { key: 'ambience', label: 'Trò chuyện & Công viên' },
                    { key: 'rides', label: 'Động cơ, Xiếc & Hồ nước' },
                    { key: 'sirens', label: 'Còi cứu hỏa & Vòi rồng' },
                    { key: 'ui', label: 'Hiệu ứng nút bấm' },
                  ] as const
                ).map((row) => (
                  <div key={row.key} className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span>{row.label}</span>
                      <span className="font-mono-num text-cyan-300">
                        {Math.round(audioSettings[row.key] * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(audioSettings[row.key] * 100)}
                      onChange={(e) =>
                        setAudioSettings({ [row.key]: parseInt(e.target.value, 10) / 100 })
                      }
                      className="w-full accent-cyan-400"
                    />
                  </div>
                ))}
                <button
                  onClick={toggleMute}
                  className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold ${
                    soundMuted
                      ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                  }`}
                >
                  {soundMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  {soundMuted ? 'Bật lại âm thanh' : 'Tắt toàn bộ âm thanh'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 2 (BELOW MAIN BAR): Stats & Brand Bar — freely draggable */}
      <div
        {...statsBarDrag.dragProps}
        style={statsBarDrag.dragStyle}
        title="Kéo khoảng trống trên thanh số liệu để di chuyển tự do"
        className={`pointer-events-auto flex w-fit max-w-full flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[#090e1a]/90 px-4 py-2 shadow-2xl cursor-grab active:cursor-grabbing ${
          statsBarDrag.isDragging ? 'ring-1 ring-amber-400/50 select-none' : ''
        }`}
      >
        <div className="flex items-center gap-1 text-slate-500 -ml-1">
          <GripVertical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {statsBarDrag.hasMoved && (
            <button
              type="button"
              onClick={statsBarDrag.resetOffset}
              title="Đặt lại vị trí thanh số liệu"
              className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-amber-300"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 pr-3 border-r border-white/10">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-400 font-display font-bold text-sm">
            PE
          </div>
          <div>
            <h1 className="font-display text-sm font-bold tracking-wide text-white leading-tight whitespace-nowrap">
              PARK EMPIRE 3D
            </h1>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono-num">
              <span>Cấp {level}</span>
              <span aria-hidden="true">·</span>
              <span>{xp} XP</span>
            </div>
          </div>
        </div>

        <button
          onClick={() => onOpenModal('economy')}
          title="Xem báo cáo tài chính"
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 hover:bg-white/5 transition-colors whitespace-nowrap"
        >
          <DollarSign className="w-4 h-4 text-emerald-400" />
          <span className={`font-mono-num text-base font-bold ${money < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
            ${money.toLocaleString()}
          </span>
        </button>

        <div className="flex items-center gap-4 text-xs border-l border-white/10 pl-3">
          <div
            className="flex items-center gap-1.5 whitespace-nowrap"
            title={`Khách đang tham quan (${visitorCount - childCount} người lớn, ${childCount} trẻ em)`}
          >
            <Users className="w-3.5 h-3.5 text-sky-400" />
            <span className="text-slate-400">Khách</span>
            <span className="font-mono-num font-semibold text-white">{visitorCount}</span>
            {isLiveRoomActive && (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                Live {liveViewerCount}
              </span>
            )}
          </div>

          <div
            className="hidden sm:flex items-center gap-1.5 whitespace-nowrap"
            title="Thú cưng đi cùng khách"
          >
            <PawPrint className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-mono-num font-semibold text-white">{petCount}</span>
          </div>

          <div className="flex items-center gap-1.5 whitespace-nowrap" title="Mức độ hài lòng">
            <Smile className={`w-3.5 h-3.5 ${satisfaction >= 70 ? 'text-emerald-400' : satisfaction >= 45 ? 'text-amber-400' : 'text-rose-400'}`} />
            <span className="text-slate-400">Hài lòng</span>
            <span className="font-mono-num font-semibold text-white">{satisfaction}%</span>
          </div>

          <div className="flex items-center gap-1.5 whitespace-nowrap" title="Danh tiếng công viên">
            <Award className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-slate-400">Danh tiếng</span>
            <span className="font-mono-num font-semibold text-white">{reputation}%</span>
          </div>
        </div>

        <div className="hidden xl:flex items-center gap-3 text-xs border-l border-white/10 pl-3">
          <div
            className={`flex items-center gap-1 whitespace-nowrap ${powerOk ? 'text-slate-300' : 'text-rose-400 font-semibold'}`}
            title="Công suất Điện (Đang dùng / Tổng cấp)"
          >
            <Zap className="w-3.5 h-3.5 text-yellow-400" />
            <span className="font-mono-num">{powerDemand}/{powerSupply}</span>
          </div>
          <div
            className={`flex items-center gap-1 whitespace-nowrap ${waterOk ? 'text-slate-300' : 'text-rose-400 font-semibold'}`}
            title="Lưu lượng Nước (Đang dùng / Tổng cấp)"
          >
            <Droplets className="w-3.5 h-3.5 text-cyan-400" />
            <span className="font-mono-num">{waterDemand}/{waterSupply}</span>
          </div>
        </div>
      </div>
    </header>
  );
};

