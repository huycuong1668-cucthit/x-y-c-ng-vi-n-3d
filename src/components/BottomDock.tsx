import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RotateCw,
  Undo2,
  Redo2,
  Trash2,
  Move,
  Paintbrush,
  MousePointer,
  Grid,
  Sparkles,
  BarChart3,
  Users,
  MapPin,
  Trophy,
  ClipboardPaste,
  X,
  RollerCoaster,
  Theater,
  Utensils,
  Building2,
  Trees,
  Lock,
  Zap,
  Droplets,
  Box,
  Info,
  GripVertical,
  RotateCcw,
} from 'lucide-react';
import { BUILDING_CATALOG, BUILDING_MAP, PALETTE_SWATCHES } from '../data/catalog';
import { useBuildingThumbnail } from '../engine/thumbnails';
import { useParkStore } from '../store/useParkStore';
import { BuildingCategory, MaterialFinish } from '../types/game';
import { useDeviceProfile } from '../hooks/useDeviceProfile';
import { useDraggableHud } from '../hooks/useDraggableHud';

interface BottomDockProps {
  onOpenModal: (tab: 'economy' | 'staff' | 'zones' | 'quests' | 'saves') => void;
  onDrawerOpenChange?: (open: boolean) => void;
}

const CATEGORIES: { id: BuildingCategory; label: string; icon: React.ReactNode }[] = [
  { id: 'rides', label: 'Khu vui chơi', icon: <RollerCoaster className="w-4 h-4 shrink-0" /> },
  { id: 'entertainment', label: 'Giải trí', icon: <Theater className="w-4 h-4 shrink-0" /> },
  { id: 'services', label: 'Dịch vụ', icon: <Utensils className="w-4 h-4 shrink-0" /> },
  { id: 'infrastructure', label: 'Hạ tầng', icon: <Building2 className="w-4 h-4 shrink-0" /> },
  { id: 'decor', label: 'Trang trí', icon: <Trees className="w-4 h-4 shrink-0" /> },
];

const CATEGORY_LABELS: Record<BuildingCategory, string> = {
  rides: 'Khu vui chơi',
  entertainment: 'Giải trí',
  services: 'Dịch vụ',
  infrastructure: 'Hạ tầng',
  decor: 'Trang trí',
};

const BuildingThumb3D: React.FC<{
  defId: string;
  name: string;
  fallbackColor: string;
  className?: string;
  imgClassName?: string;
}> = ({ defId, name, fallbackColor, className = 'h-20 w-full', imgClassName = '' }) => {
  const thumbUrl = useBuildingThumbnail(defId);
  return (
    <div
      className={`relative overflow-hidden rounded-lg border border-white/10 bg-gradient-to-b from-sky-950/60 via-slate-900/75 to-slate-950 flex items-center justify-center ${className}`}
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={name}
          referrerPolicy="no-referrer"
          draggable={false}
          className={`h-full w-full object-contain p-1 select-none transition-transform duration-200 ${imgClassName}`}
        />
      ) : (
        <div
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15"
          style={{ backgroundColor: `${fallbackColor}33` }}
        >
          <Box className="h-5 w-5" style={{ color: fallbackColor }} />
        </div>
      )}
    </div>
  );
};

export const BottomDock: React.FC<BottomDockProps> = ({ onOpenModal, onDrawerOpenChange }) => {
  const { isCompactLayout, isPhone } = useDeviceProfile();
  const dockDrag = useDraggableHud({ storageKey: 'park_hud_bottom_dock_v1' });
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 1024;
  });
  const [activeCategory, setActiveCategory] = useState<BuildingCategory>('rides');
  const [hoveredDefId, setHoveredDefId] = useState<string | null>(null);
  const [mobileInfoDefId, setMobileInfoDefId] = useState<string | null>(null);

  useEffect(() => {
    onDrawerOpenChange?.(!collapsed && isCompactLayout);
  }, [collapsed, isCompactLayout, onDrawerOpenChange]);

  const money = useParkStore((s) => s.money);
  const level = useParkStore((s) => s.level);
  const toolMode = useParkStore((s) => s.toolMode);
  const selectedCatalogId = useParkStore((s) => s.selectedCatalogId);
  const gridSnap = useParkStore((s) => s.gridSnap);
  const buildScale = useParkStore((s) => s.buildScale);
  const buildColor = useParkStore((s) => s.buildColor);
  const buildFinish = useParkStore((s) => s.buildFinish);
  const pathStyle = useParkStore((s) => s.pathStyle);
  const clipboardDefId = useParkStore((s) => s.clipboardDefId);
  const undoCount = useParkStore((s) => s.undoStack.length);
  const redoCount = useParkStore((s) => s.redoStack.length);
  const claimableQuests = useParkStore((s) => s.quests.filter((q) => q.completed && !q.claimed).length);

  const selectCatalogItem = useParkStore((s) => s.selectCatalogItem);
  const setToolMode = useParkStore((s) => s.setToolMode);
  const setGridSnap = useParkStore((s) => s.setGridSnap);
  const rotateGhost = useParkStore((s) => s.rotateGhost);
  const setBuildScale = useParkStore((s) => s.setBuildScale);
  const setBuildColor = useParkStore((s) => s.setBuildColor);
  const setBuildFinish = useParkStore((s) => s.setBuildFinish);
  const setPathStyle = useParkStore((s) => s.setPathStyle);
  const undo = useParkStore((s) => s.undo);
  const redo = useParkStore((s) => s.redo);
  const pasteBuilding = useParkStore((s) => s.pasteBuilding);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'h' || e.key === 'H') {
        setCollapsed((c) => !c);
      } else if (e.code === 'Space') {
        const st = useParkStore.getState();
        if (st.activePlayerNpcId !== null) return;
        e.preventDefault();
        st.setGameSpeed(st.gameSpeed === 0 ? 1 : 0);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        const st = useParkStore.getState();
        if (st.selectedBuildingUid) {
          const b = st.buildings.find((item) => item.uid === st.selectedBuildingUid);
          if (b && b.defId !== 'main_gate') {
            st.demolishBuilding(b.uid);
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const items = BUILDING_CATALOG.filter((b) => b.category === activeCategory);
  const showBuildOptions = toolMode !== 'select';
  const activePreviewId = isCompactLayout ? mobileInfoDefId : hoveredDefId;
  const previewDef = activePreviewId ? BUILDING_MAP.get(activePreviewId) ?? null : null;

  useEffect(() => {
    if (collapsed) {
      setHoveredDefId(null);
      setMobileInfoDefId(null);
    }
  }, [collapsed]);

  const handleSelectItem = (itemId: string, isSelected: boolean, locked: boolean) => {
    setHoveredDefId(null);
    if (locked) {
      if (isCompactLayout) {
        setMobileInfoDefId(itemId);
      }
      return;
    }
    const nextId = isSelected ? null : itemId;
    selectCatalogItem(nextId);
    if (isCompactLayout && nextId) {
      setMobileInfoDefId(null);
      setCollapsed(true);
    }
  };

  // Compact mobile/tablet collapsed bottom bar (keeps 3D park open for touch placement)
  if (isCompactLayout && collapsed) {
    return (
      <div
        className="pointer-events-none fixed left-1/2 z-20 flex w-[min(640px,96vw)] flex-col items-center gap-1.5"
        style={{
          bottom: 'max(8px, env(safe-area-inset-bottom, 8px))',
          transform: `translate3d(calc(-50% + ${dockDrag.offset.x}px), ${dockDrag.offset.y}px, 0)`,
        }}
      >
        {/* Compact Path / Paint context strip when active */}
        {(toolMode === 'path' || toolMode === 'paint') && (
          <div className="pointer-events-auto flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-white/15 bg-[#090e1a]/95 px-2.5 py-1.5 shadow-xl text-xs">
            {toolMode === 'path' ? (
              (['stone', 'brick', 'wood'] as const).map((st) => (
                <button
                  type="button"
                  key={st}
                  onClick={() => setPathStyle(st)}
                  className={`min-h-[36px] rounded-lg px-2.5 font-semibold whitespace-nowrap ${
                    pathStyle === st ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300'
                  }`}
                >
                  {st === 'stone' ? 'Đá xám' : st === 'brick' ? 'Gạch đỏ' : 'Sàn gỗ'}
                </button>
              ))
            ) : (
              PALETTE_SWATCHES.slice(0, 7).map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setBuildColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-7 w-7 shrink-0 rounded-full border-2 ${
                    buildColor === c ? 'border-white scale-110' : 'border-white/25'
                  }`}
                />
              ))
            )}
          </div>
        )}

        <div
          {...dockDrag.dragProps}
          className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-white/15 bg-[#090e1a]/94 px-2 py-1.5 shadow-2xl backdrop-blur-md cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          {dockDrag.hasMoved && (
            <button
              type="button"
              onClick={dockDrag.resetOffset}
              title="Đặt lại vị trí thanh xây dựng"
              className="flex min-h-[36px] min-w-[28px] items-center justify-center rounded-lg bg-white/5 text-slate-300 hover:text-white"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-500 px-3.5 text-xs font-extrabold text-slate-950 shadow-lg active:scale-95 whitespace-nowrap"
          >
            <RollerCoaster className="w-4 h-4" />
            <span>Xây dựng</span>
            <ChevronUp className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setToolMode('select')}
            title="Chọn công trình"
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors active:scale-95 ${
              toolMode === 'select' ? 'bg-sky-500 text-slate-950' : 'bg-white/5 text-slate-300'
            }`}
          >
            <MousePointer className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setToolMode('move')}
            title="Di chuyển công trình"
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors active:scale-95 ${
              toolMode === 'move' ? 'bg-sky-500 text-slate-950' : 'bg-white/5 text-slate-300'
            }`}
          >
            <Move className="w-4 h-4" />
          </button>

          {!isPhone && (
            <button
              type="button"
              onClick={() => setToolMode('paint')}
              title="Đổi màu"
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors active:scale-95 ${
                toolMode === 'paint' ? 'bg-indigo-500 text-white' : 'bg-white/5 text-slate-300'
              }`}
            >
              <Paintbrush className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setToolMode('demolish')}
            title="Tháo dỡ"
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors active:scale-95 ${
              toolMode === 'demolish' ? 'bg-rose-500 text-white' : 'bg-white/5 text-slate-300'
            }`}
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={undo}
            disabled={undoCount === 0}
            title="Hoàn tác"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white/5 text-slate-300 disabled:opacity-30 active:scale-95"
          >
            <Undo2 className="w-4 h-4" />
          </button>

          {!isPhone && (
            <button
              type="button"
              onClick={() => onOpenModal('quests')}
              className="relative flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/5 px-3 text-xs font-semibold text-slate-200 whitespace-nowrap"
            >
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Nhiệm vụ</span>
              {claimableQuests > 0 && (
                <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                  {claimableQuests}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none fixed left-1/2 z-20 w-[min(1080px,96vw)] flex flex-col items-center gap-2"
      style={{
        bottom: 'max(10px, env(safe-area-inset-bottom, 10px))',
        transform: `translate3d(calc(-50% + ${dockDrag.offset.x}px), ${dockDrag.offset.y}px, 0)`,
      }}
    >
      {/* Compact 3D Building Tooltip (shown ONLY while hovering a product card with mouse, or explicit mobile Info tap) */}
      {!collapsed && previewDef && (
        <div
          className={`${
            isCompactLayout ? 'pointer-events-auto' : 'pointer-events-none'
          } flex w-full max-w-[460px] items-center gap-2.5 rounded-xl border border-white/15 bg-[#090e1a]/94 p-2 sm:p-2.5 shadow-2xl`}
        >
          <BuildingThumb3D
            defId={previewDef.id}
            name={previewDef.name}
            fallbackColor={previewDef.defaultColor}
            className="h-16 w-20 sm:h-20 sm:w-24 shrink-0"
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="font-display text-sm font-bold text-white truncate">{previewDef.name}</span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                  {CATEGORY_LABELS[previewDef.category]}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {level < previewDef.unlockLevel ? (
                  <span className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                    <Lock className="w-3 h-3" />
                    Cấp {previewDef.unlockLevel}
                  </span>
                ) : (
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    Mở khóa
                  </span>
                )}
                {isCompactLayout && (
                  <button
                    type="button"
                    onClick={() => setMobileInfoDefId(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-300 line-clamp-2 leading-relaxed">{previewDef.description}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-[11px] font-mono-num">
              <span className={`font-bold ${money >= previewDef.cost ? 'text-emerald-400' : 'text-rose-400'}`}>
                Giá: ${previewDef.cost.toLocaleString()}
              </span>
              <span className="text-slate-300">
                {previewDef.size[0]}×{previewDef.size[1]}m
              </span>
              {previewDef.capacity > 0 && (
                <span className="flex items-center gap-1 text-sky-300">
                  <Users className="w-3 h-3" />
                  {previewDef.capacity}
                </span>
              )}
              {previewDef.excitement > 0 && (
                <span className="flex items-center gap-1 text-amber-300">
                  <Sparkles className="w-3 h-3" />
                  {previewDef.excitement}
                </span>
              )}
              {previewDef.powerUsage !== 0 && (
                <span className="flex items-center gap-0.5 text-yellow-300">
                  <Zap className="w-3 h-3" />
                  {previewDef.powerUsage < 0 ? `+${Math.abs(previewDef.powerUsage)}` : `-${previewDef.powerUsage}`}
                </span>
              )}
              {previewDef.waterUsage !== 0 && (
                <span className="flex items-center gap-0.5 text-cyan-300">
                  <Droplets className="w-3 h-3" />
                  {previewDef.waterUsage < 0 ? `+${Math.abs(previewDef.waterUsage)}` : `-${previewDef.waterUsage}`}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Context Bar for Active Build / Path / Paint / Move / Demolish Mode (Desktop) */}
      {!collapsed && !isCompactLayout && showBuildOptions && (
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-3 rounded-xl border border-white/15 bg-[#090e1a]/95 px-4 py-2 shadow-2xl text-xs">
          {toolMode === 'path' ? (
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Kiểu đường:</span>
              {(['stone', 'brick', 'wood'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setPathStyle(st)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    pathStyle === st ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {st === 'stone' ? 'Đá xám' : st === 'brick' ? 'Gạch đỏ' : 'Sàn gỗ'}
                </button>
              ))}
              <span className="text-slate-400 ml-2">Giữ và kéo chuột trên bản đồ để lát đường ($25/ô)</span>
            </div>
          ) : toolMode === 'move' ? (
            <>
              <span className="text-sky-300 font-medium">
                Chế độ di chuyển · Ấn giữ chuột trái lên công trình để kéo tới vị trí mới (hoặc nhấp chọn rồi nhấp đặt)
              </span>
              <button
                onClick={() => setGridSnap(!gridSnap)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                  gridSnap ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30' : 'bg-white/5 text-slate-300'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                {gridSnap ? 'Khớp lưới 4m' : 'Đặt tự do'}
              </button>
              <button
                onClick={() => rotateGhost(Math.PI / 4)}
                className="flex items-center gap-1 rounded-md bg-white/5 px-2.5 py-1 text-slate-200 hover:bg-white/10"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Xoay (R)
              </button>
            </>
          ) : toolMode === 'demolish' ? (
            <span className="text-rose-300 font-medium">
              Chế độ tháo dỡ · Nhấp trực tiếp lên công trình hoặc ô đường để xóa (Hoàn 50%)
            </span>
          ) : (
            <>
              <button
                onClick={() => setGridSnap(!gridSnap)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                  gridSnap ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30' : 'bg-white/5 text-slate-300'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                {gridSnap ? 'Khớp lưới 4m' : 'Đặt tự do'}
              </button>

              {toolMode === 'build' && (
                <>
                  <button
                    onClick={() => rotateGhost(Math.PI / 4)}
                    className="flex items-center gap-1 rounded-md bg-white/5 px-2.5 py-1 text-slate-200 hover:bg-white/10"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Xoay (R)
                  </button>

                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400">Tỷ lệ:</span>
                    <input
                      type="range"
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={buildScale}
                      onChange={(e) => setBuildScale(parseFloat(e.target.value))}
                      className="w-20 accent-amber-500"
                    />
                    <span className="font-mono-num text-slate-200 w-9">{buildScale.toFixed(2)}x</span>
                  </div>
                </>
              )}

              <div className="flex items-center gap-1">
                {PALETTE_SWATCHES.map((c) => (
                  <button
                    key={c}
                    onClick={() => setBuildColor(c)}
                    style={{ backgroundColor: c }}
                    className={`h-4 w-4 rounded-full border transition-transform ${
                      buildColor === c ? 'border-white scale-125' : 'border-white/25'
                    }`}
                    title="Chọn màu chủ đạo"
                  />
                ))}
              </div>

              <div className="flex items-center gap-1">
                {(['standard', 'metallic', 'glossy', 'matte'] as MaterialFinish[]).map((fin) => (
                  <button
                    key={fin}
                    onClick={() => setBuildFinish(fin)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      buildFinish === fin ? 'bg-indigo-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {fin === 'standard' ? 'Chuẩn' : fin === 'metallic' ? 'Kim loại' : fin === 'glossy' ? 'Bóng' : 'Nhám'}
                  </button>
                ))}
              </div>
            </>
          )}

          <button
            onClick={() => setToolMode('select')}
            className="flex items-center gap-1 rounded-md bg-rose-500/20 px-2.5 py-1 text-rose-300 hover:bg-rose-500/30"
          >
            <X className="w-3.5 h-3.5" />
            Hủy (Esc)
          </button>
        </div>
      )}

      {/* Collapse Toggle Handle + Drag Handle */}
      <div
        {...dockDrag.dragProps}
        title="Kéo để di chuyển bảng điều khiển tự do"
        className="pointer-events-auto flex items-center gap-1 rounded-t-lg border border-b-0 border-white/10 bg-[#090e1a]/92 px-2 cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
        <button
          onClick={() => setCollapsed(!collapsed)}
          className={`flex items-center gap-1.5 px-2 text-xs font-medium text-slate-300 hover:text-white transition-colors ${
            isCompactLayout ? 'min-h-[38px]' : 'py-1 text-[11px]'
          }`}
        >
          {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          <span>{collapsed ? 'Mở bảng điều khiển' : isCompactLayout ? 'Thu gọn bảng xây' : 'Thu gọn (H)'}</span>
        </button>
        {dockDrag.hasMoved && (
          <button
            type="button"
            onClick={dockDrag.resetOffset}
            title="Đặt lại vị trí thanh công cụ"
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-amber-300"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Main Dock Container */}
      {!collapsed && (
        <div
          {...dockDrag.dragProps}
          className={`pointer-events-auto w-full rounded-2xl border border-white/10 bg-[#090e1a]/94 p-2.5 sm:p-3 shadow-2xl backdrop-blur-md cursor-grab active:cursor-grabbing ${
            dockDrag.isDragging ? 'ring-1 ring-amber-400/50 select-none' : ''
          }`}
        >
          {/* Top Row: Scrollable Category Tabs + Tools + Management Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-white/10">
            {/* Building Categories with Distinct Icons */}
            <div className="flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-lg bg-white/5 p-1">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => {
                    setActiveCategory(cat.id);
                    setMobileInfoDefId(null);
                  }}
                  className={`flex items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isCompactLayout ? 'min-h-[40px]' : 'py-1.5'
                  } ${
                    activeCategory === cat.id
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {cat.icon}
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>

            {/* Manipulation Tools */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              <button
                onClick={() => setToolMode('select')}
                title="Chọn & Xem thông tin"
                className={`rounded-lg transition-colors shrink-0 ${
                  isCompactLayout ? 'min-h-[40px] min-w-[40px] flex items-center justify-center' : 'p-2'
                } ${
                  toolMode === 'select' ? 'bg-sky-500 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <MousePointer className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setToolMode('move');
                  if (isCompactLayout) setCollapsed(true);
                }}
                title="Di chuyển công trình đã chọn"
                className={`rounded-lg transition-colors shrink-0 ${
                  isCompactLayout ? 'min-h-[40px] min-w-[40px] flex items-center justify-center' : 'p-2'
                } ${
                  toolMode === 'move' ? 'bg-sky-500 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Move className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setToolMode('paint');
                  if (isCompactLayout) setCollapsed(true);
                }}
                title="Đổi màu & Vật liệu"
                className={`rounded-lg transition-colors shrink-0 ${
                  isCompactLayout ? 'min-h-[40px] min-w-[40px] flex items-center justify-center' : 'p-2'
                } ${
                  toolMode === 'paint' ? 'bg-indigo-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Paintbrush className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setToolMode('demolish');
                  if (isCompactLayout) setCollapsed(true);
                }}
                title="Tháo dỡ (Hoàn lại 50%)"
                className={`rounded-lg transition-colors shrink-0 ${
                  isCompactLayout ? 'min-h-[40px] min-w-[40px] flex items-center justify-center' : 'p-2'
                } ${
                  toolMode === 'demolish' ? 'bg-rose-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Trash2 className="w-4 h-4" />
              </button>

              {clipboardDefId && (
                <button
                  onClick={() => {
                    pasteBuilding();
                    if (isCompactLayout) setCollapsed(true);
                  }}
                  title="Dán công trình đã sao chép (Ctrl+V)"
                  className={`rounded-lg bg-white/5 text-amber-400 hover:bg-white/10 shrink-0 ${
                    isCompactLayout ? 'min-h-[40px] min-w-[40px] flex items-center justify-center' : 'p-2'
                  }`}
                >
                  <ClipboardPaste className="w-4 h-4" />
                </button>
              )}

              <div className="h-5 w-px bg-white/10 mx-1 shrink-0" />

              <button
                onClick={undo}
                disabled={undoCount === 0}
                title="Hoàn tác (Ctrl+Z)"
                className={`rounded-lg bg-white/5 text-slate-300 hover:bg-white/10 disabled:opacity-30 shrink-0 ${
                  isCompactLayout ? 'min-h-[40px] min-w-[40px] flex items-center justify-center' : 'p-2'
                }`}
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                onClick={redo}
                disabled={redoCount === 0}
                title="Làm lại (Ctrl+Y)"
                className={`rounded-lg bg-white/5 text-slate-300 hover:bg-white/10 disabled:opacity-30 shrink-0 ${
                  isCompactLayout ? 'min-h-[40px] min-w-[40px] flex items-center justify-center' : 'p-2'
                }`}
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>

            {/* Management Modals (Desktop & Wide Tablet) */}
            {!isPhone && (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => onOpenModal('zones')}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/25 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Mở rộng đất
                </button>
                <button
                  onClick={() => onOpenModal('economy')}
                  className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-sky-400" />
                  Kinh tế
                </button>
                <button
                  onClick={() => onOpenModal('staff')}
                  className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap"
                >
                  <Users className="w-3.5 h-3.5 text-indigo-400" />
                  Nhân sự
                </button>
                <button
                  onClick={() => onOpenModal('quests')}
                  className="relative flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap"
                >
                  <Trophy className="w-3.5 h-3.5 text-amber-400" />
                  Nhiệm vụ
                  {claimableQuests > 0 && (
                    <span className="ml-0.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                      {claimableQuests}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Bottom Row: Horizontal Scrollable Catalog with Crisp 3D Thumbnails */}
          <div
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.currentTarget.scrollLeft += e.deltaY;
              }
            }}
            onPointerLeave={() => {
              if (!isCompactLayout) setHoveredDefId(null);
            }}
            className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1"
          >
            {items.map((item) => {
              const isSelected = selectedCatalogId === item.id && (toolMode === 'build' || toolMode === 'path');
              const locked = level < item.unlockLevel;
              const affordable = money >= item.cost;

              return (
                <div
                  key={item.id}
                  onClick={() => handleSelectItem(item.id, isSelected, locked)}
                  onPointerEnter={(e) => {
                    if (!isCompactLayout && e.pointerType === 'mouse') {
                      setHoveredDefId(item.id);
                    }
                  }}
                  onPointerLeave={() => {
                    if (!isCompactLayout) {
                      setHoveredDefId((cur) => (cur === item.id ? null : cur));
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectItem(item.id, isSelected, locked);
                    }
                  }}
                  aria-disabled={locked}
                  className={`group relative flex shrink-0 flex-col justify-between rounded-xl border p-2 text-left transition-all select-none cursor-pointer active:scale-[0.98] ${
                    isCompactLayout ? 'min-w-[152px] max-w-[162px]' : 'min-w-[168px] max-w-[178px]'
                  } ${
                    isSelected
                      ? 'border-amber-400 bg-amber-500/15 shadow-lg shadow-amber-500/10'
                      : locked
                        ? 'border-white/5 bg-white/[0.02] opacity-65'
                        : 'border-white/10 bg-white/[0.04] hover:border-sky-400/50 hover:bg-white/[0.08]'
                  }`}
                >
                  {/* 3D Model Thumbnail + Size, Info & Lock Badge */}
                  <div className="relative w-full">
                    <BuildingThumb3D
                      defId={item.id}
                      name={item.name}
                      fallbackColor={item.defaultColor}
                      className={isCompactLayout ? 'h-[82px] w-full' : 'h-[74px] w-full'}
                      imgClassName={locked ? 'grayscale' : 'group-hover:scale-110'}
                    />
                    <span className="absolute top-1.5 right-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-mono-num text-slate-300 border border-white/10">
                      {item.size[0]}×{item.size[1]}m
                    </span>
                    {isCompactLayout && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMobileInfoDefId((cur) => (cur === item.id ? null : item.id));
                        }}
                        title="Xem chi tiết công trình"
                        className="absolute top-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-md bg-slate-950/80 text-sky-300 border border-white/15"
                      >
                        <Info className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {locked && (
                      <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-slate-950/60">
                        <span className="flex items-center gap-1 rounded-md bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          <Lock className="w-3 h-3" />
                          Cấp {item.unlockLevel}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Building Name + Capacity/Excitement */}
                  <div className="mt-2">
                    <div className="text-xs font-semibold text-white truncate">{item.name}</div>
                    <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-400 font-mono-num">
                      <span>
                        {item.capacity > 0
                          ? `Sức chứa ${item.capacity}`
                          : item.powerUsage < 0
                            ? `+${Math.abs(item.powerUsage)} Điện`
                            : item.waterUsage < 0
                              ? `+${Math.abs(item.waterUsage)} Nước`
                              : item.category === 'decor'
                                ? `Mỹ quan +${item.attractiveness}`
                                : 'Cơ sở hạ tầng'}
                      </span>
                      {item.excitement > 0 && (
                        <span className="flex items-center gap-0.5 text-amber-300">
                          <Sparkles className="w-2.5 h-2.5" />
                          {item.excitement}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Cost & Status Footer */}
                  <div className="mt-1.5 flex items-center justify-between pt-1.5 border-t border-white/10 text-[11px]">
                    <span className={`font-mono-num font-bold ${affordable ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ${item.cost.toLocaleString()}
                    </span>
                    <span className={`text-[10px] font-medium ${isSelected ? 'text-amber-300' : locked ? 'text-amber-400' : 'text-slate-400'}`}>
                      {isSelected ? 'Đang chọn' : locked ? `Khóa C.${item.unlockLevel}` : isCompactLayout ? 'Chạm đặt' : 'Sẵn sàng'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};


