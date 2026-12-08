import React, { Component, useEffect, useRef, useState } from 'react';
import { Maximize2, Smartphone, X } from 'lucide-react';
import { ParkSceneEngine } from './engine/ParkScene';
import { TopHud } from './components/TopHud';
import { BottomDock } from './components/BottomDock';
import { RightPanel } from './components/RightPanel';
import { ManagementModal } from './components/ManagementModal';
import { MobileControls } from './components/MobileControls';
import { NpcActionPad } from './components/NpcActionPad';
import { OfflineIndicator } from './components/PWAInstallButton';
import { PlayerModeHud } from './components/PlayerModeHud';
import { TikTokLiveModal } from './components/TikTokLiveModal';
import { ViewerPortal } from './components/ViewerPortal';
import { CloudSyncProvider } from './hooks/useCloudSync';
import { useDeviceProfile } from './hooks/useDeviceProfile';
import { TikTokLiveProvider } from './hooks/useTikTokLive';
import { useParkStore } from './store/useParkStore';

type ModalTab = 'economy' | 'staff' | 'zones' | 'quests' | 'saves' | null;

function isViewerModeUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  if (params.get('viewer') === '1' || mode === 'viewer') return true;
  const p = window.location.pathname.toLowerCase();
  return p === '/visit' || p.startsWith('/visit/') || p === '/viewer' || p === '/live';
}

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Lỗi không xác định' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex h-[100dvh] w-screen flex-col items-center justify-center bg-[#080c14] p-6 text-center text-white">
          <h2 className="font-display text-xl font-bold text-amber-400">Đã xảy ra sự cố hiển thị</h2>
          <p className="mt-2 max-w-md text-xs text-slate-300">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 min-h-[44px] rounded-xl bg-amber-500 px-5 text-sm font-bold text-slate-950 hover:bg-amber-400"
          >
            Khởi động lại
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

function ParkAppContent() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [modalTab, setModalTab] = useState<ModalTab>(null);
  const [tiktokOpen, setTiktokOpen] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [landscapeHintDismissed, setLandscapeHintDismissed] = useState(false);

  const activePlayerNpcId = useParkStore((s) => s.activePlayerNpcId);
  const enterPlayerMode = useParkStore((s) => s.enterPlayerMode);
  const inPlayerMode = activePlayerNpcId !== null;

  const { isPhone, orientation, isFullscreen, toggleFullscreen } = useDeviceProfile();

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new ParkSceneEngine(
      container,
      () => setContextLost(true),
      () => setContextLost(false),
    );

    const handleBackup = () => {
      useParkStore.getState().saveAutoBackup();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        handleBackup();
      }
    };
    window.addEventListener('beforeunload', handleBackup);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('beforeunload', handleBackup);
      document.removeEventListener('visibilitychange', handleVisibility);
      engine.dispose();
    };
  }, []);

  const showLandscapeHint = isPhone && orientation === 'portrait' && !landscapeHintDismissed;

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#080c14]">
      {/* Dedicated WebGL Canvas Container */}
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Cảnh quan 3D công viên giải trí PARK EMPIRE 3D"
      />

      {/* WebGL Context Lost Graceful Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#080c14]/95 p-6 text-center">
          <h2 className="font-display text-2xl font-bold text-white">Đang khôi phục đồ họa 3D</h2>
          <p className="mt-2 max-w-md text-sm text-slate-400">
            Trình duyệt vừa tạm ngưng ngữ cảnh WebGL. Vui lòng tải lại trang để tiếp tục quản lý công viên.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 min-h-[44px] rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
          >
            Tải lại ứng dụng
          </button>
        </div>
      )}

      <OfflineIndicator />

      {/* Non-blocking Landscape Suggestion Banner on Portrait Phones */}
      {showLandscapeHint && (
        <div
          className="fixed left-1/2 z-30 flex w-[min(390px,94vw)] -translate-x-1/2 items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-[#090e1a]/95 px-3 py-2 text-xs text-slate-200 shadow-2xl backdrop-blur-md"
          style={{ top: 'calc(max(8px, env(safe-area-inset-top, 8px)) + 56px)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Smartphone className="h-4 w-4 shrink-0 rotate-90 text-amber-400" />
            <span className="text-[11px] leading-snug">
              Xoay ngang điện thoại để quan sát công viên 3D rộng hơn.
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!isFullscreen && (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="flex min-h-[36px] items-center gap-1 rounded-lg bg-amber-500 px-2.5 text-[11px] font-bold text-slate-950"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Toàn màn
              </button>
            )}
            <button
              type="button"
              onClick={() => setLandscapeHintDismissed(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-white"
              aria-label="Đóng gợi ý"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Semantic HUD Overlays */}
      {inPlayerMode ? (
        <PlayerModeHud />
      ) : (
        <>
          <TopHud
            onOpenModal={(t) => setModalTab(t)}
            onOpenTikTok={() => setTiktokOpen(true)}
            onEnterViewer={() => {
              enterPlayerMode();
            }}
          />
          <RightPanel />
          <MobileControls drawerOpen={drawerOpen} />
          <BottomDock onOpenModal={(t) => setModalTab(t)} onDrawerOpenChange={setDrawerOpen} />
          <ManagementModal
            tab={modalTab}
            onClose={() => setModalTab(null)}
            onChangeTab={(t) => setModalTab(t)}
          />
        </>
      )}
      <NpcActionPad drawerOpen={drawerOpen} />
      <TikTokLiveModal
        open={tiktokOpen}
        onClose={() => setTiktokOpen(false)}
        onSwitchToViewer={() => {
          enterPlayerMode();
        }}
      />
    </main>
  );
}

export default function App() {
  const viewerMode = isViewerModeUrl();

  if (viewerMode) {
    return (
      <AppErrorBoundary>
        <ViewerPortal />
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary>
      <CloudSyncProvider>
        <TikTokLiveProvider>
          <ParkAppContent />
        </TikTokLiveProvider>
      </CloudSyncProvider>
    </AppErrorBoundary>
  );
}

