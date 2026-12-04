import { useEffect, useRef, useState } from 'react';
import { Check, Crosshair, Magnet, Move, RotateCw, X } from 'lucide-react';
import { useParkStore } from '../store/useParkStore';
import { inputBridge, type TouchGhostState } from '../engine/inputBridge';
import { useDeviceProfile } from '../hooks/useDeviceProfile';

interface MobileControlsProps {
  drawerOpen?: boolean;
}

export function MobileControls({ drawerOpen = false }: MobileControlsProps) {
  const { isTouch, isCompactLayout, isPhone } = useDeviceProfile();
  const toolMode = useParkStore((s) => s.toolMode);
  const selectedBuildingUid = useParkStore((s) => s.selectedBuildingUid);
  const gridSnap = useParkStore((s) => s.gridSnap);
  const cameraMode = useParkStore((s) => s.cameraMode);
  const rideCameraUid = useParkStore((s) => s.rideCameraUid);

  const rotateGhost = useParkStore((s) => s.rotateGhost);
  const setToolMode = useParkStore((s) => s.setToolMode);
  const setGridSnap = useParkStore((s) => s.setGridSnap);

  const [ghostState, setGhostState] = useState<TouchGhostState>(inputBridge.touchGhost);

  useEffect(() => {
    return inputBridge.subscribe(() => {
      setGhostState({ ...inputBridge.touchGhost });
    });
  }, []);

  // Virtual Joystick state
  const padRef = useRef<HTMLDivElement>(null);
  const activePointerId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);

  const maxRadius = isPhone ? 34 : 40;

  const updateJoystickFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxRadius);
    const ang = Math.atan2(dy, dx);
    const ox = Math.cos(ang) * clamped;
    const oy = Math.sin(ang) * clamped;
    setKnobOffset({ x: ox, y: oy });
    inputBridge.joystickMove.x = ox / maxRadius;
    inputBridge.joystickMove.y = -oy / maxRadius;
  };

  const resetJoystick = () => {
    activePointerId.current = null;
    setJoyActive(false);
    setKnobOffset({ x: 0, y: 0 });
    inputBridge.joystickMove.x = 0;
    inputBridge.joystickMove.y = 0;
  };

  useEffect(() => {
    return () => {
      inputBridge.joystickMove.x = 0;
      inputBridge.joystickMove.y = 0;
    };
  }, []);

  // Only show touch controls on touch devices or compact viewports
  if (!isTouch && !isCompactLayout) return null;
  if (rideCameraUid || cameraMode === 'cinematic') return null;

  const showBuildActions = toolMode === 'build' || toolMode === 'move';
  const showToolExit = toolMode === 'path' || toolMode === 'demolish' || toolMode === 'paint';
  const showQuickEdit = toolMode === 'select' && !!selectedBuildingUid;

  return (
    <>
      {/* Left Virtual Joystick for smooth 1-thumb camera panning / FP walking */}
      {!drawerOpen && (
        <div
          className="fixed bottom-[78px] left-3 z-20 flex flex-col items-center gap-1 select-none"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div
            ref={padRef}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (activePointerId.current !== null) return;
              activePointerId.current = e.pointerId;
              e.currentTarget.setPointerCapture(e.pointerId);
              setJoyActive(true);
              updateJoystickFromClient(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (activePointerId.current !== e.pointerId) return;
              e.stopPropagation();
              updateJoystickFromClient(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (activePointerId.current !== e.pointerId) return;
              e.stopPropagation();
              resetJoystick();
            }}
            onPointerCancel={resetJoystick}
            className={`relative flex items-center justify-center rounded-full border backdrop-blur-md transition-colors touch-none ${
              isPhone ? 'h-24 w-24' : 'h-28 w-28'
            } ${
              joyActive
                ? 'border-amber-400/70 bg-slate-900/75 shadow-[0_0_24px_rgba(245,158,11,0.22)]'
                : 'border-slate-600/60 bg-slate-950/55'
            }`}
            aria-label="Joystick điều khiển camera"
          >
            <div className="pointer-events-none h-8 w-8 rounded-full border border-slate-500/35" />
            <div
              style={{
                transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
              }}
              className={`pointer-events-none absolute flex items-center justify-center rounded-full shadow-lg transition-colors ${
                isPhone ? 'h-10 w-10' : 'h-11 w-11'
              } ${
                joyActive
                  ? 'border border-amber-200 bg-amber-400 text-slate-950'
                  : 'border border-slate-400/50 bg-slate-800/95 text-slate-200'
              }`}
            >
              <Move className="h-4 w-4" />
            </div>
          </div>
          <span className="pointer-events-none rounded bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
            {cameraMode === 'firstperson' ? 'Đi bộ' : 'Di chuyển'}
          </span>
        </div>
      )}

      {/* Right Thumb Action Controls for Construction, Rotation, Confirm & Cancel */}
      {(showBuildActions || showToolExit || showQuickEdit) && (
        <div
          className="fixed bottom-[78px] right-3 z-20 flex flex-col items-end gap-2 select-none"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          {showBuildActions && (
            <div className="flex flex-col items-end gap-2 rounded-2xl border border-slate-700/80 bg-slate-950/88 p-2.5 shadow-2xl backdrop-blur-xl">
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <span
                  className={`h-2 w-2 rounded-full ${
                    ghostState.valid ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                />
                <span className={ghostState.valid ? 'text-emerald-300' : 'text-rose-300'}>
                  {ghostState.valid
                    ? ghostState.mode === 'move'
                      ? 'Kéo tới vị trí mới'
                      : `Hợp lệ · $${ghostState.cost.toLocaleString()}`
                    : 'Chồng chéo / Ngoài khu đất'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => rotateGhost(Math.PI / 4)}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-800/95 px-3 text-xs font-semibold text-slate-100 active:scale-95"
                  title="Xoay 45 độ"
                >
                  <RotateCw className="h-4 w-4 text-amber-400" />
                  <span>Xoay</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGridSnap(!gridSnap)}
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2.5 text-xs font-semibold active:scale-95 ${
                    gridSnap
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700 bg-slate-800 text-slate-400'
                  }`}
                  title="Bắt lưới"
                >
                  <Magnet className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => inputBridge.recenterGhostToView?.()}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800/95 px-2.5 text-xs font-semibold text-slate-200 active:scale-95"
                  title="Đưa công trình vào giữa màn hình"
                >
                  <Crosshair className="h-4 w-4 text-emerald-400" />
                </button>
              </div>

              <div className="flex w-full items-center gap-2">
                <button
                  type="button"
                  onClick={() => inputBridge.cancelTouchPlacement?.()}
                  className="flex min-h-[46px] flex-1 items-center justify-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-bold text-rose-200 active:scale-95"
                >
                  <X className="h-4 w-4" />
                  <span>Hủy</span>
                </button>
                <button
                  type="button"
                  onClick={() => inputBridge.confirmTouchPlacement?.()}
                  className={`flex min-h-[46px] flex-[1.5] items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-extrabold shadow-lg active:scale-95 ${
                    ghostState.valid
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'border border-amber-500/40 bg-slate-800 text-amber-300'
                  }`}
                >
                  <Check className="h-4 w-4" />
                  <span>{ghostState.mode === 'move' ? 'Đặt lại' : 'Xây dựng'}</span>
                </button>
              </div>
            </div>
          )}

          {showQuickEdit && (
            <div className="flex items-center gap-1.5 rounded-2xl border border-slate-700/80 bg-slate-950/88 p-1.5 shadow-xl backdrop-blur-xl">
              <button
                type="button"
                onClick={() => rotateGhost(Math.PI / 4)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/90 px-3 text-xs font-semibold text-slate-100 active:scale-95"
              >
                <RotateCw className="h-4 w-4 text-amber-400" />
                <span>Xoay</span>
              </button>
              <button
                type="button"
                onClick={() => setToolMode('move')}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-sky-500/50 bg-sky-500/20 px-3 text-xs font-semibold text-sky-200 active:scale-95"
              >
                <Move className="h-4 w-4" />
                <span>Di chuyển</span>
              </button>
            </div>
          )}

          {showToolExit && (
            <button
              type="button"
              onClick={() => setToolMode('select')}
              className="flex min-h-[46px] items-center gap-1.5 rounded-xl border border-emerald-500/60 bg-emerald-500/90 px-4 text-xs font-extrabold text-slate-950 shadow-xl active:scale-95"
            >
              <Check className="h-4 w-4" />
              <span>Xong</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
