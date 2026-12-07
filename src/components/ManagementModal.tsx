import React, { useRef, useState } from 'react';
import {
  X,
  TrendingUp,
  Users,
  MapPin,
  Trophy,
  Save,
  UserPlus,
  UserMinus,
  Check,
  Gift,
  RotateCcw,
  Trash2,
  GraduationCap,
  Crosshair,
  Shield,
  Cloud,
  CloudUpload,
  LogIn,
  LogOut,
  Download,
  Upload,
  Bus,
  Flag,
  Sparkles,
} from 'lucide-react';
import { BUILDING_MAP, STAFF_ROLE_INFO } from '../data/catalog';
import { useStaffThumbnail } from '../engine/thumbnails';
import { useParkStore } from '../store/useParkStore';
import { StaffRole } from '../types/game';
import { useCloudSync } from '../hooks/useCloudSync';

interface ManagementModalProps {
  tab: 'economy' | 'staff' | 'zones' | 'quests' | 'saves' | null;
  onClose: () => void;
  onChangeTab: (tab: 'economy' | 'staff' | 'zones' | 'quests' | 'saves') => void;
}

const StaffAvatar3D: React.FC<{ role: StaffRole; alt: string; sizeClass?: string }> = ({
  role,
  alt,
  sizeClass = 'h-16 w-14',
}) => {
  const thumb = useStaffThumbnail(role);
  const info = STAFF_ROLE_INFO[role];
  return (
    <div
      className={`${sizeClass} shrink-0 rounded-lg border border-white/15 bg-gradient-to-b from-indigo-950/60 via-slate-900/80 to-slate-950 flex items-center justify-center overflow-hidden`}
    >
      {thumb ? (
        <img src={thumb} alt={alt} referrerPolicy="no-referrer" className="h-full w-full object-contain" />
      ) : (
        <Shield className="w-5 h-5" style={{ color: info.color }} />
      )}
    </div>
  );
};

export const ManagementModal: React.FC<ManagementModalProps> = ({ tab, onClose, onChangeTab }) => {
  const [saveName, setSaveName] = useState('Công viên của tôi');
  const [, setRefreshTick] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    user,
    cloudSaves,
    isSyncing,
    syncError,
    signIn,
    signOut,
    uploadCurrentPark,
    removeCloudSave,
  } = useCloudSync();

  const money = useParkStore((s) => s.money);
  const parkTicketPrice = useParkStore((s) => s.parkTicketPrice);
  const marketingBudget = useParkStore((s) => s.marketingBudget);
  const todayEconomy = useParkStore((s) => s.todayEconomy);
  const economyHistory = useParkStore((s) => s.economyHistory);
  const staff = useParkStore((s) => s.staff);
  const zones = useParkStore((s) => s.zones);
  const quests = useParkStore((s) => s.quests);
  const achievements = useParkStore((s) => s.achievements);
  const buildings = useParkStore((s) => s.buildings);
  const trams = useParkStore((s) => s.trams);
  const parade = useParkStore((s) => s.parade);
  const fireworksActive = useParkStore((s) => s.fireworksActive);
  const powerDemand = useParkStore((s) => s.powerDemand);
  const waterDemand = useParkStore((s) => s.waterDemand);

  const setParkTicketPrice = useParkStore((s) => s.setParkTicketPrice);
  const setMarketingBudget = useParkStore((s) => s.setMarketingBudget);
  const hireStaff = useParkStore((s) => s.hireStaff);
  const fireStaff = useParkStore((s) => s.fireStaff);
  const adjustStaffSalary = useParkStore((s) => s.adjustStaffSalary);
  const assignStaffZone = useParkStore((s) => s.assignStaffZone);
  const trainStaff = useParkStore((s) => s.trainStaff);
  const selectStaffMember = useParkStore((s) => s.selectStaffMember);
  const panCameraTo = useParkStore((s) => s.panCameraTo);
  const unlockZone = useParkStore((s) => s.unlockZone);
  const claimQuestReward = useParkStore((s) => s.claimQuestReward);
  const saveGame = useParkStore((s) => s.saveGame);
  const loadGame = useParkStore((s) => s.loadGame);
  const applySnapshot = useParkStore((s) => s.applySnapshot);
  const exportSaveJson = useParkStore((s) => s.exportSaveJson);
  const importSaveJson = useParkStore((s) => s.importSaveJson);
  const pushNotification = useParkStore((s) => s.pushNotification);
  const listSaves = useParkStore((s) => s.listSaves);
  const deleteSave = useParkStore((s) => s.deleteSave);
  const resetPark = useParkStore((s) => s.resetPark);
  const addSightseeingTram = useParkStore((s) => s.addSightseeingTram);
  const launchParade = useParkStore((s) => s.launchParade);
  const toggleFireworks = useParkStore((s) => s.toggleFireworks);

  if (!tab) return null;

  const handleExportJson = () => {
    const json = exportSaveJson(saveName.trim() || 'Park_Backup');
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `park_empire_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (importSaveJson(text)) {
        setRefreshTick((t) => t + 1);
        onClose();
      } else {
        pushNotification('File không hợp lệ', 'Không thể đọc dữ liệu công viên từ tệp JSON này.', 'warning');
      }
    } finally {
      e.target.value = '';
    }
  };

  const tabs: { id: typeof tab; label: string; icon: React.ReactNode }[] = [
    { id: 'economy', label: 'Kinh tế & Tài chính', icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'staff', label: 'Nhân sự', icon: <Users className="w-4 h-4" /> },
    { id: 'zones', label: 'Mở rộng đất', icon: <MapPin className="w-4 h-4" /> },
    { id: 'quests', label: 'Nhiệm vụ & Thành tựu', icon: <Trophy className="w-4 h-4" /> },
    { id: 'saves', label: 'Lưu & Tải Game', icon: <Save className="w-4 h-4" /> },
  ];

  const todayTotalRev =
    todayEconomy.ticketRevenue + todayEconomy.rideRevenue + todayEconomy.serviceRevenue;
  const estDailyStaff = staff.reduce((sum, m) => sum + m.salaryPerDay, 0);
  const estDailyMaintenance = buildings.reduce(
    (sum, b) => sum + (BUILDING_MAP.get(b.defId)?.maintenancePerDay ?? 0),
    0,
  );
  const estDailyUtilities = Math.round(powerDemand * 1.8 + waterDemand * 1.4);
  const estDailyOperating = estDailyStaff + estDailyMaintenance + estDailyUtilities + marketingBudget;
  const estNetProfit = Math.round(todayTotalRev - estDailyOperating);
  const saves = listSaves();

  // Build SVG sparkline chart for profit history
  const chartData = economyHistory.slice(-14);
  const maxAbs = Math.max(
    500,
    ...chartData.map((d) => Math.max(Math.abs(d.netProfit), d.ticketRevenue + d.rideRevenue + d.serviceRevenue)),
  );

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-[min(56rem,96vw)] flex-col rounded-2xl border border-white/15 bg-[#0b1120] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 sm:px-5 py-2.5 sm:py-3.5">
          <div className="flex flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => onChangeTab(t.id)}
                className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
          <button
            onClick={onClose}
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 text-sm">
          {tab === 'economy' && (
            <div className="space-y-6">
              {/* Top Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                  <div className="text-xs text-slate-400">Ngân sách hiện tại</div>
                  <div className="mt-1 font-mono-num text-xl font-bold text-emerald-400">
                    ${money.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                  <div className="text-xs text-slate-400">Doanh thu hôm nay</div>
                  <div className="mt-1 font-mono-num text-xl font-bold text-sky-400">
                    ${Math.round(todayTotalRev).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                  <div className="text-xs text-slate-400">Quỹ lương / ngày</div>
                  <div className="mt-1 font-mono-num text-xl font-bold text-amber-400">
                    ${estDailyStaff.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                  <div className="text-xs text-slate-400">Chi xây dựng hôm nay</div>
                  <div className="mt-1 font-mono-num text-xl font-bold text-rose-400">
                    ${todayEconomy.constructionCost.toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Revenue Breakdown + Pricing Sliders */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                  <h3 className="font-display text-sm font-bold text-white">Cơ cấu Thu & Chi dự kiến hôm nay</h3>
                  <div className="space-y-2 text-xs font-mono-num">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Doanh thu vé vào cổng</span>
                      <span className="text-emerald-400 font-semibold">${Math.round(todayEconomy.ticketRevenue)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Doanh thu trò chơi & giải trí</span>
                      <span className="text-sky-400 font-semibold">${Math.round(todayEconomy.rideRevenue)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Doanh thu nhà hàng & lưu niệm</span>
                      <span className="text-amber-400 font-semibold">${Math.round(todayEconomy.serviceRevenue)}</span>
                    </div>
                    <div className="border-t border-white/10 pt-2 flex justify-between">
                      <span className="text-slate-400">Quỹ lương nhân viên</span>
                      <span className="text-rose-400">-${estDailyStaff}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Bảo trì công trình ({buildings.length})</span>
                      <span className="text-rose-400">-${estDailyMaintenance}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Điện & Nước ({powerDemand}⚡ / {waterDemand}💧)</span>
                      <span className="text-rose-400">-${estDailyUtilities}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Ngân sách quảng cáo</span>
                      <span className="text-rose-400">-${marketingBudget}</span>
                    </div>
                    <div className="border-t border-white/10 pt-2 flex justify-between text-sm">
                      <span className="font-sans font-semibold text-white">Lãi ròng dự kiến</span>
                      <span className={`font-bold ${estNetProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {estNetProfit >= 0 ? `+$${estNetProfit.toLocaleString()}` : `-$${Math.abs(estNetProfit).toLocaleString()}`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-4">
                  <h3 className="font-display text-sm font-bold text-white">Điều chỉnh chính sách giá & Quảng cáo</h3>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">Giá vé vào cổng</span>
                      <span className="font-mono-num font-bold text-amber-400">${parkTicketPrice}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={parkTicketPrice}
                      onChange={(e) => setParkTicketPrice(parseInt(e.target.value, 10))}
                      className="w-full accent-amber-500"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">Ngân sách quảng cáo / ngày</span>
                      <span className="font-mono-num font-bold text-sky-400">${marketingBudget}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1500}
                      step={50}
                      value={marketingBudget}
                      onChange={(e) => setMarketingBudget(parseInt(e.target.value, 10))}
                      className="w-full accent-sky-500"
                    />
                  </div>
                </div>
              </div>

              {/* Daily Profit Bar Chart */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-sm font-bold text-white">Biểu đồ Doanh thu & Lợi nhuận ròng theo ngày</h3>
                  <div className="flex items-center gap-4 text-[11px] text-slate-400">
                    <span className="text-sky-400">Tổng thu</span>
                    <span className="text-emerald-400">Lợi nhuận ròng</span>
                  </div>
                </div>
                <div className="flex items-end gap-2 h-36 pt-4">
                  {chartData.map((d) => {
                    const gross = d.ticketRevenue + d.rideRevenue + d.serviceRevenue;
                    const grossPct = Math.min(100, Math.round((gross / maxAbs) * 100));
                    const profitPct = Math.min(100, Math.round((Math.max(0, d.netProfit) / maxAbs) * 100));
                    return (
                      <div key={d.day} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                        <div className="w-full flex items-end justify-center gap-0.5 h-24">
                          <div
                            className="w-2.5 rounded-t bg-sky-500/70"
                            style={{ height: `${Math.max(6, grossPct)}%` }}
                            title={`Ngày ${d.day} Thu: $${Math.round(gross)}`}
                          />
                          <div
                            className={`w-2.5 rounded-t ${d.netProfit >= 0 ? 'bg-emerald-400' : 'bg-rose-500'}`}
                            style={{ height: `${Math.max(6, d.netProfit >= 0 ? profitPct : 14)}%` }}
                            title={`Ngày ${d.day} Lãi ròng: $${Math.round(d.netProfit)}`}
                          />
                        </div>
                        <span className="text-[10px] font-mono-num text-slate-400">N{d.day}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'staff' && (
            <div className="space-y-5">
              {/* Park Sightseeing Trams, Police Parade (1+6) & Fireworks Controls */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-cyan-400/25 bg-cyan-500/[0.06] p-3.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-display font-bold text-white">
                      <Bus className="w-4 h-4 text-cyan-400 shrink-0" />
                      Xe điện tham quan ({trams.length}/3)
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Đón tối đa 6 khách/xe dạo quanh công viên ($6/lượt).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addSightseeingTram}
                    disabled={trams.length >= 3}
                    className="shrink-0 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 whitespace-nowrap"
                  >
                    {trams.length >= 3 ? 'Tối đa' : 'Thêm Xe ($800)'}
                  </button>
                </div>

                <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-display font-bold text-white">
                      <Flag className="w-4 h-4 text-amber-400 shrink-0" />
                      Diễu binh Cảnh sát (1+6)
                    </div>
                    <span className="text-[10px] text-amber-300 font-semibold whitespace-nowrap">
                      {parade?.active
                        ? parade.transportMode === 'cavalry'
                          ? 'Kỵ binh'
                          : parade.transportMode === 'moto'
                            ? 'Mô-tô'
                            : 'Đi bộ'
                        : 'Sẵn sàng'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'march', label: 'Đi bộ' },
                        { id: 'cavalry', label: 'Cưỡi ngựa' },
                        { id: 'moto', label: 'Xe mô-tô' },
                      ] as const
                    ).map((mOpt) => (
                      <button
                        key={mOpt.id}
                        type="button"
                        onClick={() => {
                          launchParade(mOpt.id);
                          onClose();
                        }}
                        className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                          parade?.active && parade.transportMode === mOpt.id
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/35'
                        }`}
                      >
                        {mOpt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-fuchsia-400/25 bg-fuchsia-500/[0.06] p-3.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-display font-bold text-white">
                      <Sparkles className="w-4 h-4 text-fuchsia-400 shrink-0" />
                      Bắn Pháo hoa lễ hội
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {fireworksActive
                        ? 'Đang trình diễn pháo hoa nghệ thuật trên bầu trời!'
                        : 'Chỉ bắn khi có sự kiện đêm hoặc khi bạn bấm nút bắt đầu.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFireworks()}
                    className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap ${
                      fireworksActive
                        ? 'bg-rose-500 text-white hover:bg-rose-400'
                        : 'bg-fuchsia-500 text-slate-950 hover:bg-fuchsia-400'
                    }`}
                  >
                    {fireworksActive ? 'Dừng bắn' : 'Bắn ngay'}
                  </button>
                </div>
              </div>

              {/* Hire Grid with 3D Uniform Portraits */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-sm font-bold text-white">Tuyển dụng nhân sự chuyên môn (3D AI)</h3>
                  <span className="text-xs text-slate-400 font-mono-num">Tổng: {staff.length} / 48 nhân sự</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(Object.keys(STAFF_ROLE_INFO) as StaffRole[]).map((role) => {
                    const info = STAFF_ROLE_INFO[role];
                    const count = staff.filter((s) => s.role === role).length;
                    return (
                      <div
                        key={role}
                        className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.03] p-3.5 hover:border-white/20 transition-colors"
                      >
                        <div className="flex items-start gap-3">
                          <StaffAvatar3D role={role} alt={info.label} sizeClass="h-20 w-16" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-semibold text-white text-xs truncate">{info.label}</span>
                              <span className="font-mono-num text-[11px] text-sky-300 shrink-0">Có: {count}</span>
                            </div>
                            <div className="mt-0.5 text-[10px] font-medium text-indigo-300 truncate">
                              {info.uniformName}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              Trang bị: {info.gearLabel}
                            </div>
                            <p className="mt-1 text-[11px] text-slate-400 leading-snug line-clamp-2">{info.description}</p>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between pt-2 border-t border-white/10">
                          <span className="font-mono-num text-xs text-amber-400">${info.baseSalary}/ngày</span>
                          <button
                            onClick={() => hireStaff(role)}
                            className="flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Tuyển (${info.baseSalary * 2})
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Active Roster with Live AI Task, Zone Assignment, Training & 3D Locate */}
              <div>
                <h3 className="font-display text-sm font-bold text-white mb-2.5">
                  Danh sách nhân viên đang hoạt động trong công viên ({staff.length})
                </h3>
                <div className="space-y-2">
                  {staff.map((m) => {
                    const info = STAFF_ROLE_INFO[m.role];
                    return (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-3 min-w-[230px] flex-1">
                          <StaffAvatar3D role={m.role} alt={m.name} sizeClass="h-14 w-12" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-white">{m.name}</span>
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-indigo-300">
                                {info.label}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-300 truncate mt-0.5">
                              {m.currentTask ?? 'Đang làm việc'}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono-num mt-0.5">
                              Kỹ năng {m.skill}/100 · Hiệu suất{' '}
                              <span className="text-emerald-400">{Math.round(m.efficiency * 100)}%</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <select
                            value={m.assignedZoneId ?? 'all'}
                            onChange={(e) => assignStaffZone(m.id, e.target.value)}
                            className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-indigo-400"
                            title="Phân công khu vực"
                          >
                            <option value="all">Toàn công viên</option>
                            {zones
                              .filter((z) => z.unlocked)
                              .map((z) => (
                                <option key={z.id} value={z.id}>
                                  {z.name}
                                </option>
                              ))}
                          </select>

                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400">Lương:</span>
                            <input
                              type="range"
                              min={60}
                              max={350}
                              step={5}
                              value={m.salaryPerDay}
                              onChange={(e) => adjustStaffSalary(m.id, parseInt(e.target.value, 10))}
                              className="w-20 accent-amber-500"
                            />
                            <span className="font-mono-num font-bold text-amber-400 w-10">${m.salaryPerDay}</span>
                          </div>

                          <button
                            onClick={() => trainStaff(m.id)}
                            disabled={m.skill >= 100}
                            title="Đào tạo nâng cấp +10 kỹ năng ($120)"
                            className="flex items-center gap-1 rounded-lg bg-indigo-500/20 px-2 py-1 text-indigo-300 hover:bg-indigo-500/30 disabled:opacity-35 whitespace-nowrap"
                          >
                            <GraduationCap className="w-3.5 h-3.5" />
                            Đào tạo
                          </button>

                          <button
                            onClick={() => {
                              selectStaffMember(m.id);
                              panCameraTo(m.x ?? 0, m.z ?? 30);
                              onClose();
                            }}
                            title="Xem nhân viên trên bản đồ 3D"
                            className="flex items-center gap-1 rounded-lg bg-sky-500/15 px-2 py-1 text-sky-300 hover:bg-sky-500/25 whitespace-nowrap"
                          >
                            <Crosshair className="w-3.5 h-3.5" />
                            Xem 3D
                          </button>

                          <button
                            onClick={() => fireStaff(m.id)}
                            className="flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-rose-300 hover:bg-rose-500/25 whitespace-nowrap"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                            Sa thải
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'zones' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {zones.map((z) => (
                <div
                  key={z.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 ${
                    z.unlocked
                      ? 'border-emerald-400/30 bg-emerald-500/10'
                      : 'border-white/10 bg-white/[0.03]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-white">{z.name}</span>
                      <span className="font-mono-num text-xs text-slate-400">
                        {z.maxX - z.minX}m × {z.maxZ - z.minZ}m
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Tọa độ X [{z.minX}..{z.maxX}], Z [{z.minZ}..{z.maxZ}]
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between pt-3 border-t border-white/10">
                    {z.unlocked ? (
                      <span className="flex items-center gap-1 text-xs font-semibold text-emerald-400">
                        <Check className="w-4 h-4" /> Đã mở khóa
                      </span>
                    ) : (
                      <>
                        <span className="font-mono-num font-bold text-amber-400">${z.cost.toLocaleString()}</span>
                        <button
                          onClick={() => unlockZone(z.id)}
                          className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                        >
                          Mở rộng ngay
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'quests' && (
            <div className="space-y-6">
              <div>
                <h3 className="font-display text-sm font-bold text-white mb-3">Nhiệm vụ phát triển đế chế</h3>
                <div className="space-y-2.5">
                  {quests.map((q) => (
                    <div
                      key={q.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3.5"
                    >
                      <div className="flex-1 min-w-[220px]">
                        <div className="font-semibold text-white text-xs">{q.title}</div>
                        <p className="text-[11px] text-slate-400 mt-0.5">{q.description}</p>
                        <div className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-amber-400"
                            style={{ width: `${Math.min(100, (q.progress / q.target) * 100)}%` }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        <div className="text-right font-mono-num">
                          <div className="text-slate-300">{q.progress} / {q.target}</div>
                          <div className="text-[11px] text-emerald-400">+${q.rewardCash.toLocaleString()} · +{q.rewardXp} XP</div>
                        </div>
                        {q.claimed ? (
                          <span className="text-emerald-400 font-semibold">Đã nhận</span>
                        ) : q.completed ? (
                          <button
                            onClick={() => claimQuestReward(q.id)}
                            className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
                          >
                            <Gift className="w-3.5 h-3.5" />
                            Nhận thưởng
                          </button>
                        ) : (
                          <span className="text-slate-500">Đang làm</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="font-display text-sm font-bold text-white mb-3">Thành tựu</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {achievements.map((a) => (
                    <div
                      key={a.id}
                      className={`rounded-xl border p-3 text-xs ${
                        a.unlocked
                          ? 'border-amber-400/40 bg-amber-500/10'
                          : 'border-white/10 bg-white/[0.02] opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">{a.title}</span>
                        <span className={a.unlocked ? 'text-amber-400 font-semibold' : 'text-slate-500'}>
                          {a.unlocked ? `Ngày ${a.unlockedDay}` : 'Chưa đạt'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">{a.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'saves' && (
            <div className="space-y-5">
              {/* Cross-device Google Cloud Sync Panel */}
              <div className="rounded-xl border border-sky-400/25 bg-sky-500/[0.06] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                      <Cloud className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-display text-sm font-bold text-white">
                        Đồng bộ Cloud (PC ↔ Android)
                      </h3>
                      <p className="text-[11px] text-slate-300">
                        {user
                          ? `Đã kết nối: ${user.displayName || user.email} · Tự động đồng bộ khi lưu`
                          : 'Đăng nhập Google để chơi tiếp công viên của bạn trên cả PC và điện thoại.'}
                      </p>
                    </div>
                  </div>

                  {user ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {user.photoURL && (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'Avatar'}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 rounded-full border border-white/20 object-cover"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => void uploadCurrentPark(saveName.trim() || undefined)}
                        disabled={isSyncing}
                        className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-sky-500 px-3 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                      >
                        <CloudUpload className="w-4 h-4" />
                        {isSyncing ? 'Đang đồng bộ...' : 'Đẩy lên Cloud'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void signOut()}
                        className="flex min-h-[40px] items-center gap-1 rounded-lg bg-white/5 px-3 text-xs font-semibold text-slate-300 hover:bg-white/10"
                      >
                        <LogOut className="w-4 h-4" />
                        Đăng xuất
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void signIn()}
                      disabled={isSyncing}
                      className="flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-500 px-4 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                    >
                      <LogIn className="w-4 h-4" />
                      {isSyncing ? 'Đang kết nối...' : 'Đăng nhập Google'}
                    </button>
                  )}
                </div>

                {syncError && (
                  <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    {syncError}
                  </p>
                )}

                {user && (
                  <div className="space-y-2 pt-2 border-t border-white/10">
                    <div className="text-xs font-semibold text-sky-200">
                      Bản lưu trên Cloud ({cloudSaves.length})
                    </div>
                    {cloudSaves.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Chưa có bản lưu Cloud nào. Nhấn &ldquo;Lưu tiến trình&rdquo; hoặc &ldquo;Đẩy lên Cloud&rdquo; để đồng bộ.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {cloudSaves.map((s) => (
                          <div
                            key={`cloud_${s.slotName}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/20 bg-slate-950/50 px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">
                                {s.slotName === '__autosave__' ? 'Bản lưu tự động (Cloud)' : s.slotName}
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono-num">
                                Ngày {s.day} · ${s.money.toLocaleString()} · {s.buildings.length} công trình ·{' '}
                                {new Date(s.savedAt).toLocaleString('vi-VN')}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  applySnapshot(s);
                                  onClose();
                                }}
                                className="min-h-[38px] rounded-lg bg-sky-500 px-3.5 font-bold text-slate-950 hover:bg-sky-400"
                              >
                                Tải về máy
                              </button>
                              <button
                                type="button"
                                onClick={() => void removeCloudSave(s.slotName)}
                                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg bg-white/5 text-rose-400 hover:bg-rose-500/20"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Save / Export / Import Controls */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3.5 sm:p-4">
                <input
                  type="text"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="Tên bản lưu..."
                  className="flex-1 min-w-[180px] min-h-[42px] rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  onClick={() => {
                    if (!saveName.trim()) return;
                    saveGame(saveName.trim());
                    setRefreshTick((t) => t + 1);
                  }}
                  className="flex min-h-[42px] items-center gap-1.5 rounded-lg bg-amber-500 px-4 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  <Save className="w-4 h-4" />
                  Lưu tiến trình
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  title="Xuất file sao lưu JSON"
                  className="flex min-h-[42px] items-center gap-1.5 rounded-lg bg-white/5 px-3 text-xs font-semibold text-slate-200 hover:bg-white/10"
                >
                  <Download className="w-4 h-4 text-emerald-400" />
                  Xuất JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Nhập file sao lưu JSON"
                  className="flex min-h-[42px] items-center gap-1.5 rounded-lg bg-white/5 px-3 text-xs font-semibold text-slate-200 hover:bg-white/10"
                >
                  <Upload className="w-4 h-4 text-sky-400" />
                  Nhập JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleImportJson(e)}
                  className="hidden"
                />
                <button
                  onClick={() => {
                    resetPark();
                    onClose();
                  }}
                  className="flex min-h-[42px] items-center gap-1.5 rounded-lg bg-rose-500/20 border border-rose-400/30 px-3.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/30"
                >
                  <RotateCcw className="w-4 h-4" />
                  Chơi lại
                </button>
              </div>

              <div className="space-y-2">
                <h3 className="font-display text-sm font-bold text-white">Bản lưu trên thiết bị ({saves.length})</h3>
                {saves.length === 0 ? (
                  <p className="text-xs text-slate-400">Chưa có bản lưu nào trong trình duyệt này.</p>
                ) : (
                  saves.map((s) => (
                    <div
                      key={s.slotName}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-white">
                          {s.slotName === '__autosave__' ? 'Bản lưu tự động (Auto-save)' : s.slotName}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-num">
                          Ngày {s.day} · ${s.money.toLocaleString()} · {s.buildings.length} công trình ·{' '}
                          {new Date(s.savedAt).toLocaleString('vi-VN')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            loadGame(s.slotName);
                            onClose();
                          }}
                          className="min-h-[38px] rounded-lg bg-sky-500 px-3.5 font-bold text-slate-950 hover:bg-sky-400"
                        >
                          Tải
                        </button>
                        <button
                          onClick={() => {
                            deleteSave(s.slotName);
                            setRefreshTick((t) => t + 1);
                          }}
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg bg-white/5 text-rose-400 hover:bg-rose-500/20"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
