import { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export function PWAInstallButton({ compact = false, className = '' }: PWAInstallButtonProps) {
  const { canPrompt, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showAndroidGuide, setShowAndroidGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (canPrompt) {
      await promptInstall();
    } else if (isIOS) {
      setShowIOSGuide(true);
    } else {
      setShowAndroidGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 active:scale-[0.98] ${className}`}
        title="Cài đặt PARK EMPIRE 3D lên màn hình chính"
      >
        <Download className="h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span>{compact ? 'Cài App' : 'Cài đặt ứng dụng'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-700/80 bg-slate-900 p-5 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">Cài đặt lên màn hình chính</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 space-y-2.5 text-xs text-slate-300">
              <li className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-bold text-amber-300">
                  1
                </span>
                <span>
                  Nhấn nút <Share className="inline h-3.5 w-3.5 text-sky-400" /> <strong>Chia sẻ</strong> trên thanh trình duyệt Safari.
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-bold text-amber-300">
                  2
                </span>
                <span>
                  Chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong> để chơi toàn màn hình.
                </span>
              </li>
            </ol>
          </div>
        </div>
      )}

      {showAndroidGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onClick={() => setShowAndroidGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-700/80 bg-slate-900 p-5 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">Cài đặt PWA trên Android / PC</h3>
              <button
                type="button"
                onClick={() => setShowAndroidGuide(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
              Mở menu trình duyệt Chrome (biểu tượng <strong>⋮</strong> ở góc phải hoặc nút cài đặt trên thanh địa chỉ) và chọn{' '}
              <strong className="text-amber-300">Cài đặt ứng dụng / Thêm vào màn hình chính</strong>.
            </p>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="pointer-events-none fixed left-1/2 top-14 z-40 -translate-x-1/2 rounded-lg border border-amber-500/40 bg-slate-950/90 px-3 py-1.5 text-[11px] font-medium text-amber-200 shadow-lg backdrop-blur-md">
      <div className="flex items-center gap-1.5">
        <WifiOff className="h-3.5 w-3.5 text-amber-400" />
        <span>Chế độ ngoại tuyến · Tiến trình vẫn được lưu cục bộ</span>
      </div>
    </div>
  );
}
