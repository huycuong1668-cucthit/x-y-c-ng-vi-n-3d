import React from 'react';
import { HeldItemType, NpcActionKind } from '../types/game';
import { useDeviceProfile } from '../hooks/useDeviceProfile';
import { useParkStore } from '../store/useParkStore';

interface VisitorActionClusterProps {
  onAction: (action: NpcActionKind) => void;
  isSitting?: boolean;
  isLying?: boolean;
  isSleeping?: boolean;
  isRunning?: boolean;
  isJumping?: boolean;
  isPickingUp?: boolean;
  heldItem?: HeldItemType;
  compact?: boolean;
}

function SitIllustration() {
  return (
    <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
      {/* Bench */}
      <rect x="6" y="21" width="18" height="3.2" rx="1.6" fill="#38bdf8" opacity="0.85" />
      <rect x="9" y="24" width="2.6" height="6" rx="1.3" fill="#0284c7" />
      <rect x="19" y="24" width="2.6" height="6" rx="1.3" fill="#0284c7" />
      <rect x="6" y="13" width="3" height="10" rx="1.5" fill="#0284c7" />
      {/* Seated Person */}
      <circle cx="14.5" cy="9.5" r="3.4" fill="#fde68a" />
      <path
        d="M12.5 13.8 C12.5 13.8 11.8 19.5 13.5 20.5 L22 20.5 L24.5 28.5"
        stroke="#e0f2fe"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14.2 15.5 L20.5 18.2"
        stroke="#7dd3fc"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function LieIllustration() {
  return (
    <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
      {/* Lounger / Bench Bed */}
      <rect x="4" y="22.5" width="28" height="3.2" rx="1.5" fill="#60a5fa" opacity="0.85" />
      <rect x="7" y="25.5" width="2.8" height="5" rx="1.2" fill="#2563eb" />
      <rect x="26" y="25.5" width="2.8" height="5" rx="1.2" fill="#2563eb" />
      {/* Pillow */}
      <rect x="5.5" y="18.5" width="6.5" height="3.8" rx="1.8" fill="#dbeafe" />
      {/* Lying Person */}
      <circle cx="9.2" cy="15.4" r="3" fill="#fde68a" />
      <path
        d="M12.5 19.2 L22.5 19.2 L29.5 20.4"
        stroke="#e0f2fe"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M14.5 19.5 L19.5 16.5" stroke="#93c5fd" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function SleepIllustration() {
  return (
    <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
      {/* Bed / Mat */}
      <rect x="4" y="23.5" width="28" height="3.5" rx="1.6" fill="#818cf8" opacity="0.85" />
      <rect x="6.5" y="26.5" width="2.5" height="4" rx="1.1" fill="#4f46e5" />
      <rect x="27" y="26.5" width="2.5" height="4" rx="1.1" fill="#4f46e5" />
      {/* Sleeping Person */}
      <circle cx="9.5" cy="18.2" r="2.9" fill="#fde68a" />
      <path
        d="M12.2 21.2 Q19.5 18 28.5 21.2"
        stroke="#c7d2fe"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      {/* Zzz + Crescent Moon */}
      <path
        d="M27.5 6.2 A4.2 4.2 0 1 0 31.5 11.4 A3.2 3.2 0 1 1 27.5 6.2 Z"
        fill="#fde047"
      />
      <path d="M15.5 10.5 H19.2 L15.5 14 H19.2" stroke="#a5b4fc" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21 7.2 H23.8 L21 9.8 H23.8" stroke="#c7d2fe" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RunIllustration() {
  return (
    <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
      {/* Speed Wind Streaks */}
      <path d="M4 13 H10 M3 18 H8 M5 23 H11" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
      {/* Running Person */}
      <circle cx="22.5" cy="8.5" r="3.2" fill="#fde68a" />
      <path
        d="M20.5 12.6 L17.2 19.5 L12.5 25.5"
        stroke="#fed7aa"
        strokeWidth="3.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18 19.2 L24.2 21.8 L22.5 28.5"
        stroke="#fb923c"
        strokeWidth="3.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14.5 15.5 L19.8 14 L25.8 16.8"
        stroke="#fef3c7"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function JumpIllustration() {
  return (
    <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
      {/* Ground Jump Arc */}
      <path d="M7 29 Q18 24 29 29" stroke="#34d399" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="3 3" opacity="0.8" />
      {/* Upward Arrow */}
      <path d="M18 6 L15 9.5 M18 6 L21 9.5" stroke="#6ee7b7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {/* Jumping Person */}
      <circle cx="18" cy="11.5" r="3.1" fill="#fde68a" />
      <path d="M11 11.5 L15.5 15.5 L20.5 15.5 L25 11.5" stroke="#a7f3d0" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18 15.5 L18 20.5" stroke="#ecfdf5" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M17.5 20.5 L13.5 24 L15.5 27.5" stroke="#6ee7b7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18.5 20.5 L22.5 24 L20.5 27.5" stroke="#6ee7b7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function HoldItemIllustration({ heldItem }: { heldItem: HeldItemType }) {
  if (heldItem === 'ice_cream') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
        <path d="M13 18 L18 31 L23 18 Z" fill="#eab308" stroke="#ca8a04" strokeWidth="1.2" />
        <circle cx="18" cy="15.5" r="5.4" fill="#f472b6" />
        <circle cx="18" cy="10.2" r="4.2" fill="#fef3c7" />
        <circle cx="18" cy="5.5" r="1.8" fill="#ef4444" />
      </svg>
    );
  }
  if (heldItem === 'drink') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
        <path d="M21 5 L19 14" stroke="#f43f5e" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M11 14 Q18 9.5 25 14 Z" fill="#f8fafc" />
        <path d="M11.5 14 L13.5 29 H22.5 L24.5 14 Z" fill="#38bdf8" stroke="#bae6fd" strokeWidth="1.2" />
        <path d="M14 20 H22" stroke="#e0f2fe" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
      </svg>
    );
  }
  if (heldItem === 'camera') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
        <rect x="6.5" y="12" width="23" height="15.5" rx="3.2" fill="#334155" stroke="#cbd5e1" strokeWidth="1.5" />
        <path d="M13 12 L15 8.5 H21 L23 12 Z" fill="#64748b" />
        <circle cx="18" cy="19.8" r="5" fill="#0ea5e9" stroke="#e2e8f0" strokeWidth="2" />
        <circle cx="25.5" cy="15.5" r="1.4" fill="#ef4444" />
      </svg>
    );
  }
  if (heldItem === 'gift_box') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
        <rect x="8" y="15" width="20" height="15" rx="2" fill="#f43f5e" />
        <rect x="7" y="12.5" width="22" height="4" rx="1.2" fill="#fb7185" />
        <rect x="16.2" y="12.5" width="3.6" height="17.5" fill="#facc15" />
        <path d="M18 12.5 C14 7.5 10.5 10 13.5 12.5 Z M18 12.5 C22 7.5 25.5 10 22.5 12.5 Z" fill="#fde047" />
      </svg>
    );
  }
  if (heldItem === 'coffee') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
        <ellipse cx="17" cy="27" rx="10" ry="2.5" fill="#cbd5e1" />
        <path d="M10 14 H23 L21.5 25.5 H11.5 Z" fill="#fef3c7" stroke="#b45309" strokeWidth="1.2" />
        <path d="M23 16 C26.5 16 26.5 22 22.2 22" stroke="#fef3c7" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M14 9.5 Q15.5 7 14 5 M19 9.5 Q20.5 7 19 5" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (heldItem === 'food_tray') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
        <rect x="5" y="23" width="26" height="4" rx="1.6" fill="#d97706" />
        <ellipse cx="14" cy="21" rx="6.5" ry="2.5" fill="#f8fafc" />
        <path d="M9.5 19.5 Q14 14 18.5 19.5 Z" fill="#f59e0b" />
        <rect x="23" y="12" width="5" height="10.5" rx="1" fill="#38bdf8" />
      </svg>
    );
  }
  if (heldItem === 'popcorn') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
        <circle cx="14" cy="12" r="3.4" fill="#fef08a" />
        <circle cx="18.5" cy="10.5" r="3.6" fill="#fde047" />
        <circle cx="22.5" cy="12.5" r="3.2" fill="#fef08a" />
        <path d="M10.5 14 H25.5 L23.5 30 H12.5 Z" fill="#ef4444" />
        <path d="M14.5 14 L15.5 30 H18.5 L18 14 Z M20.5 14 L20.5 30 H22.5 L23.5 14 Z" fill="#f8fafc" />
      </svg>
    );
  }
  if (heldItem === 'laser_gun') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
        <rect x="7" y="13" width="21" height="6.5" rx="2" fill="#334155" stroke="#22d3ee" strokeWidth="1.4" />
        <rect x="10" y="19" width="5" height="9" rx="1.4" fill="#1e293b" />
        <path d="M28 16 H33" stroke="#22d3ee" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    );
  }
  // Empty -> Hand holding/picking up a glowing prop
  return (
    <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
      {/* Floating Gift / Item */}
      <rect x="12" y="6.5" width="12" height="10" rx="2" fill="#f472b6" />
      <rect x="16.8" y="6.5" width="2.4" height="10" fill="#fde047" />
      <rect x="12" y="10.4" width="12" height="2.2" fill="#fde047" />
      {/* Open Palm Hand Underneath */}
      <path
        d="M7 23.5 L12.5 21.5 L21.5 21.5 C23.2 21.5 24 23 22.5 24 L17 25 L26 24 C27.8 24 28.4 25.8 26.8 26.8 L16.5 29.5 C14.2 30.1 11.8 29.6 10 28.2 L7 26 Z"
        fill="#fde68a"
      />
    </svg>
  );
}

function PickupIllustration() {
  return (
    <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
      {/* Ground Line */}
      <path d="M5 30.5 H31" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
      {/* Bending Person Reaching Ground */}
      <circle cx="18.5" cy="11.5" r="3.1" fill="#fde68a" />
      <path d="M10.5 29.5 L11.8 21.5 L16.2 15 L23 23.5" stroke="#ddd6fe" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.2 21.5 L15.8 29.5" stroke="#c4b5fd" strokeWidth="3" strokeLinecap="round" />
      {/* Sparkling Item on Ground */}
      <path d="M25.5 23 L26.6 25.6 L29.2 26.7 L26.6 27.8 L25.5 30.4 L24.4 27.8 L21.8 26.7 L24.4 25.6 Z" fill="#facc15" />
    </svg>
  );
}

export const VisitorActionCluster: React.FC<VisitorActionClusterProps> = ({
  onAction,
  isSitting = false,
  isLying = false,
  isSleeping = false,
  isRunning = false,
  isJumping = false,
  isPickingUp = false,
  heldItem = 'none',
  compact = false,
}) => {
  const btnBase = compact
    ? 'h-12 w-12 rounded-2xl'
    : 'h-13 w-13 sm:h-14 sm:w-14 rounded-2xl';

  return (
    <div
      className="pointer-events-auto grid grid-cols-2 gap-1.5 rounded-2xl border border-white/15 bg-[#090e1a]/92 p-1.5 shadow-2xl"
      role="group"
      aria-label="Hành động nhân vật"
    >
      <button
        type="button"
        onClick={() => onAction('sit')}
        title="Ngồi (+1 năng lượng/giây)"
        aria-label="Ngồi"
        className={`${btnBase} flex items-center justify-center border transition-transform active:scale-90 ${
          isSitting
            ? 'border-cyan-400 bg-cyan-500/25 shadow-[0_0_14px_rgba(34,211,238,0.35)]'
            : 'border-white/12 bg-slate-900/90 hover:border-cyan-400/50 hover:bg-slate-800/95'
        }`}
      >
        <SitIllustration />
      </button>

      <button
        type="button"
        onClick={() => onAction('run')}
        title="Chạy"
        aria-label="Chạy"
        className={`${btnBase} flex items-center justify-center border transition-transform active:scale-90 ${
          isRunning
            ? 'border-amber-400 bg-amber-500/25 shadow-[0_0_14px_rgba(251,191,36,0.38)]'
            : 'border-white/12 bg-slate-900/90 hover:border-amber-400/50 hover:bg-slate-800/95'
        }`}
      >
        <RunIllustration />
      </button>

      <button
        type="button"
        onClick={() => onAction('jump')}
        title="Nhảy"
        aria-label="Nhảy"
        className={`${btnBase} flex items-center justify-center border transition-transform active:scale-90 ${
          isJumping
            ? 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_14px_rgba(52,211,153,0.38)]'
            : 'border-white/12 bg-slate-900/90 hover:border-emerald-400/50 hover:bg-slate-800/95'
        }`}
      >
        <JumpIllustration />
      </button>

      <button
        type="button"
        onClick={() => onAction('hold_item')}
        title="Cầm đồ vật"
        aria-label="Cầm đồ vật"
        className={`${btnBase} flex items-center justify-center border transition-transform active:scale-90 ${
          heldItem !== 'none'
            ? 'border-pink-400 bg-pink-500/25 shadow-[0_0_14px_rgba(244,114,182,0.38)]'
            : 'border-white/12 bg-slate-900/90 hover:border-pink-400/50 hover:bg-slate-800/95'
        }`}
      >
        <HoldItemIllustration heldItem={heldItem} />
      </button>

      <button
        type="button"
        onClick={() => onAction('lie')}
        title="Nằm nghỉ (+2 năng lượng/giây)"
        aria-label="Nằm"
        className={`${btnBase} flex items-center justify-center border transition-transform active:scale-90 ${
          isLying
            ? 'border-sky-400 bg-sky-500/25 shadow-[0_0_14px_rgba(56,189,248,0.38)]'
            : 'border-white/12 bg-slate-900/90 hover:border-sky-400/50 hover:bg-slate-800/95'
        }`}
      >
        <LieIllustration />
      </button>

      <button
        type="button"
        onClick={() => onAction('sleep')}
        title="Ngủ (+5 năng lượng/giây)"
        aria-label="Ngủ"
        className={`${btnBase} flex items-center justify-center border transition-transform active:scale-90 ${
          isSleeping
            ? 'border-indigo-400 bg-indigo-500/25 shadow-[0_0_14px_rgba(129,140,248,0.4)]'
            : 'border-white/12 bg-slate-900/90 hover:border-indigo-400/50 hover:bg-slate-800/95'
        }`}
      >
        <SleepIllustration />
      </button>

      <button
        type="button"
        onClick={() => onAction('pickup')}
        title="Lụm đồ"
        aria-label="Lụm đồ"
        className={`${btnBase} col-span-2 w-full flex items-center justify-center border transition-transform active:scale-90 ${
          isPickingUp
            ? 'border-violet-400 bg-violet-500/25 shadow-[0_0_14px_rgba(167,139,250,0.38)]'
            : 'border-white/12 bg-slate-900/90 hover:border-violet-400/50 hover:bg-slate-800/95'
        }`}
      >
        <PickupIllustration />
      </button>
    </div>
  );
};

interface NpcActionPadProps {
  drawerOpen?: boolean;
}

export const NpcActionPad: React.FC<NpcActionPadProps> = ({ drawerOpen = false }) => {
  const { isCompactLayout, isPhone } = useDeviceProfile();
  const npcs = useParkStore((s) => s.npcs);
  const activePlayerNpcId = useParkStore((s) => s.activePlayerNpcId);
  const selectedNpcId = useParkStore((s) => s.selectedNpcId);
  const followTarget = useParkStore((s) => s.followTarget);
  const toolMode = useParkStore((s) => s.toolMode);
  const selectedBuildingUid = useParkStore((s) => s.selectedBuildingUid);
  const cameraMode = useParkStore((s) => s.cameraMode);
  const rideCameraUid = useParkStore((s) => s.rideCameraUid);
  const triggerNpcAction = useParkStore((s) => s.triggerNpcAction);

  const inPlayerMode = activePlayerNpcId !== null;
  if (!inPlayerMode && (rideCameraUid || cameraMode === 'cinematic')) return null;
  if (!inPlayerMode && isCompactLayout && drawerOpen) return null;
  if (
    !inPlayerMode &&
    (toolMode === 'build' || toolMode === 'move' || toolMode === 'path' || toolMode === 'demolish' || toolMode === 'paint')
  ) {
    return null;
  }

  const targetNpc =
    (activePlayerNpcId !== null ? npcs.find((n) => n.id === activePlayerNpcId) : undefined) ??
    npcs.find((n) => n.id === selectedNpcId) ??
    (followTarget?.kind === 'npc' ? npcs.find((n) => n.id === Number(followTarget.id)) : undefined) ??
    npcs.find((n) => n.isLiveViewer) ??
    npcs[0];

  if (!targetNpc) return null;

  const now = Date.now();
  const isSitting = (targetNpc.animTimer ?? 0) > 0 && targetNpc.animAction === 'sit';
  const isLying = (targetNpc.animTimer ?? 0) > 0 && targetNpc.animAction === 'lie';
  const isSleeping = (targetNpc.animTimer ?? 0) > 0 && targetNpc.animAction === 'sleep';
  const isRunning = Boolean(targetNpc.runUntil && targetNpc.runUntil > now);
  const isJumping = (targetNpc.animTimer ?? 0) > 0 && targetNpc.animAction === 'jump';
  const isPickingUp = (targetNpc.animTimer ?? 0) > 0 && targetNpc.animAction === 'pickup';
  const heldItem = targetNpc.heldItem ?? 'none';

  const hasQuickEditAboveMobile = isCompactLayout && toolMode === 'select' && !!selectedBuildingUid;
  const posClass = inPlayerMode
    ? isCompactLayout
      ? 'bottom-5 right-3'
      : 'bottom-6 right-4'
    : isCompactLayout
      ? hasQuickEditAboveMobile
        ? 'bottom-[138px] right-3'
        : 'bottom-[82px] right-3'
      : 'bottom-[198px] right-3.5';

  return (
    <div
      className={`fixed z-20 select-none ${posClass}`}
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <VisitorActionCluster
        onAction={(action) => triggerNpcAction(targetNpc.id, action)}
        isSitting={isSitting}
        isLying={isLying}
        isSleeping={isSleeping}
        isRunning={isRunning}
        isJumping={isJumping}
        isPickingUp={isPickingUp}
        heldItem={heldItem}
        compact={isPhone}
      />
    </div>
  );
};
