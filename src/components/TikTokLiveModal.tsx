import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Box,
  Check,
  Coins,
  Copy,
  Download,
  Eye,
  Gift,
  Link2,
  MessageSquare,
  PawPrint,
  Play,
  Plus,
  QrCode,
  Radio,
  Sparkles,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  EyeOff,
  X,
} from 'lucide-react';
import {
  ACCESSORY_CATALOG,
  DEFAULT_COSMETIC_PRICES,
  OUTFIT_CATALOG,
} from '../data/cosmetics';
import { useTikTokLive } from '../hooks/useTikTokLive';
import { useParkStore } from '../store/useParkStore';
import { AgeGroup, GenderType, PetChoice } from '../types/game';
import { ViewerCharacterPreview } from './ViewerCharacterPreview';

interface TikTokLiveModalProps {
  open: boolean;
  onClose: () => void;
  onSwitchToViewer?: () => void;
}

type StudioTab = 'connect' | 'avatars' | 'viewers' | 'events';

const AGE_LABELS: Record<AgeGroup, string> = {
  child: 'Trẻ em',
  teen: 'Thiếu niên',
  adult: 'Người lớn',
  senior: 'Cao tuổi',
};

const PET_LABELS: Record<PetChoice, string> = {
  none: 'Không',
  corgi: 'Corgi',
  retriever: 'Retriever',
  poodle: 'Poodle',
};

export const TikTokLiveModal: React.FC<TikTokLiveModalProps> = ({
  open,
  onClose,
  onSwitchToViewer,
}) => {
  const {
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
  } = useTikTokLive();

  const npcs = useParkStore((s) => s.npcs);
  const activePlayerNpcId = useParkStore((s) => s.activePlayerNpcId);
  const isLiveRoomActive = useParkStore((s) => s.isLiveRoomActive);
  const virtualGuestQuota = useParkStore((s) => s.virtualGuestQuota);
  const setLiveRoomActive = useParkStore((s) => s.setLiveRoomActive);
  const addVirtualGuests = useParkStore((s) => s.addVirtualGuests);
  const setVirtualGuestQuota = useParkStore((s) => s.setVirtualGuestQuota);
  const setFollowTarget = useParkStore((s) => s.setFollowTarget);
  const selectNpcVisitor = useParkStore((s) => s.selectNpcVisitor);

  const [tab, setTab] = useState<StudioTab>('connect');
  const [customVirtualAdd, setCustomVirtualAdd] = useState(5);
  const [tiktokInput, setTiktokInput] = useState(status.uniqueId || '');
  const [roomInput, setRoomInput] = useState(roomId);
  const [connectingBusy, setConnectingBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [qrQuickMode, setQrQuickMode] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const [glbFile, setGlbFile] = useState<File | null>(null);
  const [glbName, setGlbName] = useState('');
  const [glbGender, setGlbGender] = useState<GenderType>('male');
  const [glbPrice, setGlbPrice] = useState('0');
  const [glbRequirement, setGlbRequirement] = useState('');
  const [glbBusy, setGlbBusy] = useState(false);
  const [glbFeedback, setGlbFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewAvatarId, setPreviewAvatarId] = useState<string | null>(null);
  const [editingAvatarId, setEditingAvatarId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState('0');
  const [editRequirement, setEditRequirement] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const glbInputRef = useRef<HTMLInputElement>(null);

  const [testName, setTestName] = useState('Linh_TikTok');
  const [testGender, setTestGender] = useState<GenderType>('female');
  const [testAge, setTestAge] = useState<AgeGroup>('teen');
  const [testPet, setTestPet] = useState<PetChoice>('corgi');
  const [testCustomAvatarId, setTestCustomAvatarId] = useState<string>('');

  const activeQrUrl = qrQuickMode ? viewerQuickJoinUrl : viewerShareUrl;

  useEffect(() => {
    if (!open || !activeQrUrl) return;
    let cancelled = false;
    QRCode.toDataURL(activeQrUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#090e1a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeQrUrl]);

  useEffect(() => {
    setRoomInput(roomId);
  }, [roomId]);

  const activePreviewAvatar = useMemo(() => {
    if (customAvatars.length === 0) return null;
    return customAvatars.find((a) => a.id === previewAvatarId) || customAvatars[0];
  }, [customAvatars, previewAvatarId]);

  const liveViewers = useMemo(
    () =>
      npcs
        .filter((n) => n.isLiveViewer)
        .sort((a, b) => (b.totalGiftsValue || 0) - (a.totalGiftsValue || 0) || b.cash - a.cash),
    [npcs],
  );

  if (!open) return null;

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectingBusy(true);
    setFeedback(null);
    const res = await connectTikTokHandle(tiktokInput);
    setConnectingBusy(false);
    if (res.ok) {
      setFeedback({ ok: true, text: `Đã kết nối phiên TikTok Live @${tiktokInput.replace(/^@+/, '')}!` });
    } else {
      setFeedback({ ok: false, text: res.error || 'Kết nối TikTok Live thất bại.' });
    }
  };

  const handleCopyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(activeQrUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setFeedback({ ok: false, text: 'Không thể sao chép tự động, vui lòng thử lại.' });
    }
  };

  const handleUploadGlb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!glbFile) {
      setGlbFeedback({ ok: false, text: 'Vui lòng chọn tệp mô hình 3D (.glb) trước.' });
      return;
    }
    const parsedPrice = Math.max(0, Math.round(Number(glbPrice) || 0));
    setGlbBusy(true);
    setGlbFeedback(null);
    const res = await uploadCustomAvatar(glbFile, glbName, glbGender, parsedPrice, glbRequirement.trim());
    setGlbBusy(false);
    if (res.ok) {
      setGlbFeedback({ ok: true, text: 'Đã thêm nhân vật 3D (.glb) vào kho cho khán giả lựa chọn!' });
      setGlbFile(null);
      setGlbName('');
      setGlbPrice('0');
      setGlbRequirement('');
      if (glbInputRef.current) glbInputRef.current.value = '';
    } else {
      setGlbFeedback({ ok: false, text: res.error || 'Tải lên thất bại.' });
    }
  };

  const handleSaveAvatarPricing = async (id: string) => {
    setEditBusy(true);
    const parsedPrice = Math.max(0, Math.round(Number(editPrice) || 0));
    const res = await updateCustomAvatarPricing(id, parsedPrice, editRequirement.trim());
    setEditBusy(false);
    if (res.ok) {
      setEditingAvatarId(null);
      setGlbFeedback({ ok: true, text: 'Đã cập nhật giá & yêu cầu cho nhân vật 3D!' });
    } else {
      setGlbFeedback({ ok: false, text: res.error || 'Không cập nhật được giá nhân vật.' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#090e1a] text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                status.connected
                  ? 'border-rose-400/50 bg-rose-500/20 text-rose-300'
                  : 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300'
              }`}
            >
              <Radio className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-white">
                TikTok Live Studio · Công Viên Tương Tác
              </h2>
              <p className="text-[11px] text-slate-400">
                {status.connected
                  ? `Đang kết nối @${status.uniqueId} · ${status.viewerCount.toLocaleString()} người xem TikTok`
                  : wsConnected
                    ? `Phòng "${roomId}" sẵn sàng · ${liveViewers.length} khán giả đang chơi`
                    : 'Đang kết nối máy chủ phòng Live...'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-white/10 bg-white/[0.02] px-4 py-2">
          <button
            type="button"
            onClick={() => setTab('connect')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'connect' ? 'bg-rose-500 text-white' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            Kết nối & QR
          </button>
          <button
            type="button"
            onClick={() => setTab('avatars')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'avatars' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            Nhân vật & Giá đồ ({customAvatars.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('viewers')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'viewers' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Khán giả Live ({liveViewers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('events')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'events' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Sự kiện & Lệnh Chat
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {tab === 'connect' && (
            <>
              {/* TikTok Handle Connector */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-rose-300">
                      1. Kết nối phiên Live TikTok
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Người xem vào phòng Live, bình luận hoặc tặng quà sẽ tự động hóa thân thành khách tham quan công viên 3D.
                    </p>
                  </div>
                  <span
                    className={`rounded-md px-2 py-1 text-[10px] font-bold ${
                      status.connected
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                        : 'bg-slate-800 text-slate-300 border border-white/10'
                    }`}
                  >
                    {status.connected ? 'ĐANG LIVE' : 'CHƯA KẾT NỐI'}
                  </span>
                </div>

                <form onSubmit={handleConnect} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={tiktokInput}
                    onChange={(e) => setTiktokInput(e.target.value)}
                    placeholder="Nhập @tên_kênh_tiktok hoặc link live..."
                    className="flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-rose-400 focus:outline-none"
                  />
                  {status.connected ? (
                    <button
                      type="button"
                      onClick={() => void disconnectTikTokHandle()}
                      className="rounded-xl bg-slate-700 px-4 py-2 text-xs font-bold text-white hover:bg-slate-600"
                    >
                      Ngắt kết nối
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={connectingBusy || status.connecting}
                      className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-50"
                    >
                      {connectingBusy || status.connecting ? 'Đang kết nối...' : 'Kết nối TikTok Live'}
                    </button>
                  )}
                </form>

                {(feedback || status.error) && (
                  <div
                    className={`rounded-lg px-3 py-2 text-[11px] ${
                      feedback?.ok
                        ? 'border border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                        : 'border border-amber-400/30 bg-amber-500/15 text-amber-200'
                    }`}
                  >
                    {feedback ? feedback.text : status.error}
                  </div>
                )}
              </div>

              {/* Viewer QR Code Join Card */}
              <div className="rounded-xl border border-cyan-400/25 bg-cyan-500/[0.06] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-cyan-300">
                      <QrCode className="h-4 w-4" />
                      2. Mã QR Tham Gia & Vào Xem Live
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-300">
                      Ghim mã QR lên màn hình Live để khán giả quét bằng điện thoại và hóa thân ngay, hoặc nhấn trực tiếp nút Xem Live.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={roomInput}
                      onChange={(e) => setRoomInput(e.target.value)}
                      className="w-28 rounded-lg border border-white/15 bg-slate-950 px-2 py-1 text-[11px] font-mono-num text-white"
                      aria-label="Mã phòng Live"
                    />
                    <button
                      type="button"
                      onClick={() => changeRoomId(roomInput)}
                      className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/15"
                    >
                      Đổi mã phòng
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-4">
                  {/* White-framed QR Code for instant phone camera scanning */}
                  <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-xl bg-white p-2 shadow-lg">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`Mã QR vào phòng ${roomId}`}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="text-[11px] font-semibold text-slate-500">Đang tạo QR...</span>
                    )}
                  </div>

                  <div className="flex-1 space-y-2.5 w-full">
                    <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={qrQuickMode}
                        onChange={(e) => setQrQuickMode(e.target.checked)}
                        className="h-4 w-4 accent-cyan-400"
                      />
                      <span>Vào thẳng công viên ngay khi quét (1 chạm, không cần nhập tên)</span>
                    </label>

                    <div className="flex flex-wrap gap-2">
                      {qrDataUrl && (
                        <a
                          href={qrDataUrl}
                          download={`qr-live-${roomId}.png`}
                          className="flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Tải ảnh mã QR
                        </a>
                      )}
                      {onSwitchToViewer && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSwitchToViewer();
                          }}
                          className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 px-3.5 py-2 text-xs font-bold text-white hover:brightness-110"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Vào chơi thử 3D
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCopyShareUrl()}
                        className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15"
                        title="Sao chép đường dẫn dự phòng"
                      >
                        {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedLink ? 'Đã chép' : 'Chép link'}
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Phòng Live hiện tại: <span className="font-mono-num font-bold text-cyan-300">#{roomId}</span>
                      {' · '}Chế độ: <span className="text-slate-200">{qrQuickMode ? 'Vào thẳng 1 chạm' : 'Chọn nhân vật trước'}</span>
                    </div>
                    {activeQrUrl && (
                      <div className="truncate rounded-lg border border-white/10 bg-slate-950/75 px-2.5 py-1 font-mono-num text-[10px] text-cyan-300/90">
                        {activeQrUrl}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Watch-to-Earn & Gift Conversion Settings */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  3. Tỉ lệ Thưởng Xem Live & Quy Đổi Quà Tặng
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <div className="flex justify-between text-slate-300">
                      <span>Tiền thưởng xem Live / phút</span>
                      <span className="font-mono-num font-bold text-emerald-300">+${config.coinsPerMinute}/phút</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={100}
                      step={2}
                      value={config.coinsPerMinute}
                      onChange={(e) => updateConfig({ coinsPerMinute: Number(e.target.value) })}
                      className="w-full accent-emerald-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-slate-300">
                      <span>Tiền khởi đầu khi mới vào</span>
                      <span className="font-mono-num font-bold text-amber-300">${config.welcomeCoins}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={500}
                      step={10}
                      value={config.welcomeCoins}
                      onChange={(e) => updateConfig({ welcomeCoins: Number(e.target.value) })}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-slate-300">
                      <span>Quy đổi 1💎 → Tiền khán giả</span>
                      <span className="font-mono-num font-bold text-cyan-300">+${config.diamondsToGameCoins}</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={300}
                      step={5}
                      value={config.diamondsToGameCoins}
                      onChange={(e) => updateConfig({ diamondsToGameCoins: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-slate-300">
                      <span>Quy đổi 1💎 → Quỹ chủ phòng</span>
                      <span className="font-mono-num font-bold text-fuchsia-300">+${config.diamondsToParkCash}</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={300}
                      step={5}
                      value={config.diamondsToParkCash}
                      onChange={(e) => updateConfig({ diamondsToParkCash: Number(e.target.value) })}
                      className="w-full accent-fuchsia-400"
                    />
                  </label>
                </div>

                {/* Gift Conversion Preview Table */}
                <div className="pt-2 border-t border-white/10">
                  <div className="text-[11px] font-semibold text-slate-400 mb-2">
                    Bảng quy đổi quà tặng tự động sang tiền game:
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {giftCatalog.map((g) => (
                      <div
                        key={g.id}
                        className="rounded-lg border border-white/10 bg-slate-950/70 px-2.5 py-2 text-[11px]"
                      >
                        <div className="font-semibold text-white">
                          {g.icon} {g.name} ({g.diamonds}💎)
                        </div>
                        <div className="font-mono-num text-emerald-300">
                          +${(g.diamonds * config.diamondsToGameCoins).toLocaleString()} khách
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4. Host Live Mode Virtual Guest Controller */}
              {(() => {
                const virtualGuestCount = npcs.reduce(
                  (acc, n) => acc + (!n.isLiveViewer && n.id !== activePlayerNpcId ? 1 : 0),
                  0,
                );
                return (
                  <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.05] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
                          <Users className="h-4 w-4" />
                          4. Quản lý Khách tham quan ảo khi Live
                        </h3>
                        <p className="mt-0.5 text-[11px] text-slate-300">
                          Khi bật Live, toàn bộ khách tham quan ảo sẽ ẩn đi để nhường chỗ cho người xem thật. Chủ phòng có thể chủ động gọi thêm khách ảo theo ý muốn.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLiveRoomActive(!isLiveRoomActive)}
                        className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                          isLiveRoomActive
                            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                            : 'bg-white/10 text-slate-200 hover:bg-white/15'
                        }`}
                      >
                        {isLiveRoomActive ? 'Đang bật Live (Ẩn khách ảo)' : 'Bật chế độ Live'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <div className="rounded-lg border border-white/10 bg-slate-950/70 px-3 py-1.5 font-mono-num text-slate-200">
                        Khách ảo trong công viên: <span className="font-bold text-cyan-300">{virtualGuestCount}</span>
                        {isLiveRoomActive && (
                          <span className="ml-2 text-slate-400">(Hạn mức: {virtualGuestQuota})</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => addVirtualGuests(1)}
                        className="flex items-center gap-1 rounded-xl bg-cyan-500/20 border border-cyan-400/35 px-3 py-1.5 font-semibold text-cyan-200 hover:bg-cyan-500/30"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        +1 khách
                      </button>
                      <button
                        type="button"
                        onClick={() => addVirtualGuests(5)}
                        className="flex items-center gap-1 rounded-xl bg-cyan-500/20 border border-cyan-400/35 px-3 py-1.5 font-semibold text-cyan-200 hover:bg-cyan-500/30"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        +5 khách
                      </button>
                      <button
                        type="button"
                        onClick={() => addVirtualGuests(10)}
                        className="flex items-center gap-1 rounded-xl bg-cyan-500/20 border border-cyan-400/35 px-3 py-1.5 font-semibold text-cyan-200 hover:bg-cyan-500/30"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        +10 khách
                      </button>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={customVirtualAdd}
                          onChange={(e) =>
                            setCustomVirtualAdd(Math.max(1, Math.min(50, Number(e.target.value) || 1)))
                          }
                          className="w-16 rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-center font-mono-num text-xs text-white"
                          aria-label="Số lượng khách ảo muốn thêm"
                        />
                        <button
                          type="button"
                          onClick={() => addVirtualGuests(customVirtualAdd)}
                          className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                        >
                          Thêm khách
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (!isLiveRoomActive) setLiveRoomActive(true);
                          setVirtualGuestQuota(0);
                        }}
                        className="flex items-center gap-1 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/25"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        Ẩn hết khách ảo
                      </button>
                    </div>
                  </div>
                );
              })()}
            </>
          )}

          {tab === 'avatars' && (
            <div className="space-y-4">
              {/* Host-only GLB Upload Form */}
              <form
                onSubmit={(e) => void handleUploadGlb(e)}
                className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.06] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                      Kho Nhân Vật 3D Riêng (.glb) — Chỉ Chủ Phòng Thêm
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-300">
                      Nhập tệp nhân vật 3D định dạng <code className="text-emerald-200">.glb</code> từ bên ngoài (tối đa 12 MB/tệp, 15 nhân vật/phòng). Khán giả vào xem Live sẽ thấy hình 3D và chọn hóa thân thành nhân vật đó.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <label className="sm:col-span-3 flex items-center justify-between gap-2 rounded-xl border border-dashed border-emerald-400/40 bg-slate-950/80 px-3.5 py-2.5 cursor-pointer hover:border-emerald-300">
                    <div className="flex items-center gap-2 min-w-0">
                      <Upload className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span className="truncate text-slate-200">
                        {glbFile
                          ? `${glbFile.name} (${(glbFile.size / 1024).toFixed(0)} KB)`
                          : 'Chọn tệp mô hình 3D (.glb) từ máy tính...'}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                      Chọn tệp
                    </span>
                    <input
                      ref={glbInputRef}
                      type="file"
                      accept=".glb,model/gltf-binary"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        setGlbFile(f);
                        if (f && !glbName.trim()) {
                          setGlbName(f.name.replace(/\.glb$/i, '').slice(0, 28));
                        }
                      }}
                      className="sr-only"
                    />
                  </label>

                  <input
                    type="text"
                    maxLength={28}
                    value={glbName}
                    onChange={(e) => setGlbName(e.target.value)}
                    placeholder="Tên hiển thị (VD: Robot Xanh, Siêu nhân...)"
                    className="sm:col-span-2 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                  <select
                    value={glbGender}
                    onChange={(e) => setGlbGender(e.target.value as GenderType)}
                    className="rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="male">Giọng / Nhãn: Nam</option>
                    <option value="female">Giọng / Nhãn: Nữ</option>
                  </select>

                  <div className="sm:col-span-1">
                    <label className="mb-1 block text-[10px] font-semibold text-slate-300">
                      Giá xu (0 = Miễn phí)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      step={10}
                      value={glbPrice}
                      onChange={(e) => setGlbPrice(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 font-mono-num text-xs text-amber-300 placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10px] font-semibold text-slate-300">
                      Yêu cầu thêm (tùy chọn)
                    </label>
                    <input
                      type="text"
                      maxLength={48}
                      value={glbRequirement}
                      onChange={(e) => setGlbRequirement(e.target.value)}
                      placeholder="VD: VIP, Tặng hoa hồng, Fan cứng..."
                      className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="submit"
                    disabled={glbBusy || !glbFile}
                    className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {glbBusy ? 'Đang tải & kiểm tra .glb...' : 'Thêm nhân vật 3D vào công viên'}
                  </button>
                  {glbFeedback && (
                    <span
                      className={`text-[11px] font-medium ${
                        glbFeedback.ok ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {glbFeedback.text}
                    </span>
                  )}
                </div>
              </form>

              {/* Live 3D Preview + Uploaded GLB List */}
              {customAvatars.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-8 text-center text-xs text-slate-400 space-y-2">
                  <Box className="mx-auto h-8 w-8 text-slate-500" />
                  <p>Chưa có mô hình nhân vật .glb nào được nhập.</p>
                  <p className="text-[11px] text-slate-500">
                    Sau khi chủ phòng thêm file .glb ở trên, nhân vật sẽ tự động đồng bộ để khán giả xem hình 3D và chọn sử dụng.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                  {activePreviewAvatar && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="truncate font-semibold text-slate-300">
                          Xem trước 3D: <span className="text-emerald-300">{activePreviewAvatar.name}</span>
                        </div>
                        <div className="shrink-0 flex items-center gap-1.5 font-mono-num text-[10px]">
                          <span
                            className={`rounded px-1.5 py-0.5 font-bold ${
                              (activePreviewAvatar.price ?? 0) > 0
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {(activePreviewAvatar.price ?? 0) > 0
                              ? `$${activePreviewAvatar.price?.toLocaleString()} xu`
                              : 'Miễn phí'}
                          </span>
                          {activePreviewAvatar.requirementNote && (
                            <span className="max-w-[110px] truncate rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-200">
                              {activePreviewAvatar.requirementNote}
                            </span>
                          )}
                        </div>
                      </div>
                      <ViewerCharacterPreview
                        gender={activePreviewAvatar.gender}
                        ageGroup="adult"
                        petSpecies="none"
                        shirtColor={0x3b82f6}
                        pantsColor={0x1e293b}
                        hairColor={0x0f172a}
                        hasHat={false}
                        hatColor={0xf59e0b}
                        customAvatarUrl={activePreviewAvatar.url}
                        seedKey={activePreviewAvatar.id}
                        heightClass="h-52"
                        compact
                      />
                    </div>
                  )}

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {customAvatars.map((av, idx) => {
                      const isSelected = activePreviewAvatar?.id === av.id;
                      const isEditing = editingAvatarId === av.id;
                      const avPrice = av.price ?? 0;
                      return (
                        <div
                          key={av.id}
                          onClick={() => setPreviewAvatarId(av.id)}
                          className={`rounded-xl border px-3 py-2.5 cursor-pointer transition-colors space-y-2 ${
                            isSelected
                              ? 'border-emerald-400/60 bg-emerald-500/15'
                              : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono-num text-slate-300">
                                  #{idx + 1}
                                </span>
                                <span className="truncate text-xs font-bold text-white">{av.name}</span>
                                <span
                                  className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] font-bold ${
                                    avPrice > 0
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-emerald-500/20 text-emerald-300'
                                  }`}
                                >
                                  {avPrice > 0 ? `$${avPrice.toLocaleString()} xu` : 'Miễn phí'}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-400 font-mono-num">
                                {(av.sizeBytes / 1024).toFixed(0)} KB · !nhanvat {idx + 1}
                                {av.requirementNote ? ` · YC: ${av.requirementNote}` : ''}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  if (isEditing) {
                                    setEditingAvatarId(null);
                                  } else {
                                    setEditingAvatarId(av.id);
                                    setEditPrice(String(avPrice));
                                    setEditRequirement(av.requirementNote || '');
                                  }
                                }}
                                className="rounded-lg bg-amber-500/20 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/30"
                                title="Đặt giá xu hoặc yêu cầu"
                              >
                                Đặt giá
                              </button>
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  simulateEvent({
                                    kind: 'join',
                                    displayName: `${av.name}_Fan`,
                                    gender: av.gender,
                                    ageGroup: 'adult',
                                    petSpecies: 'none',
                                    customAvatarId: av.id,
                                  });
                                }}
                                className="rounded-lg bg-cyan-500/20 px-2 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/30"
                                title="Thả thử 1 nhân vật này vào công viên"
                              >
                                Thả thử
                              </button>
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  void deleteCustomAvatar(av.id);
                                }}
                                className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                                title="Xóa nhân vật 3D"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {isEditing && (
                            <div
                              onClick={(ev) => ev.stopPropagation()}
                              className="grid grid-cols-1 sm:grid-cols-[90px_1fr_auto] gap-1.5 border-t border-white/10 pt-2"
                            >
                              <input
                                type="number"
                                min={0}
                                max={1000000}
                                value={editPrice}
                                onChange={(e) => setEditPrice(e.target.value)}
                                placeholder="Giá xu"
                                className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1 font-mono-num text-[11px] text-amber-300 focus:border-amber-400 focus:outline-none"
                              />
                              <input
                                type="text"
                                maxLength={48}
                                value={editRequirement}
                                onChange={(e) => setEditRequirement(e.target.value)}
                                placeholder="Yêu cầu (tùy chọn)"
                                className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1 text-[11px] text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={editBusy}
                                onClick={() => void handleSaveAvatarPricing(av.id)}
                                className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                              >
                                Lưu
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Admin Pricing Editor for Outfits & Wearable Accessories */}
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.05] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                      Admin: Chỉnh Giá Trang Phục & Phụ Kiện (Xu Game)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-300">
                      Áp dụng trực tiếp cho cả Chế độ Người chơi và khách tham quan Live (đặt 0 = Miễn phí).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateCosmeticPrices({ ...DEFAULT_COSMETIC_PRICES })}
                    className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                  >
                    Khôi phục mặc định
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-300">Trang phục Nam & Nữ</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {OUTFIT_CATALOG.filter((item) => item.id !== 'casual').map((item) => {
                      const val = cosmeticPrices[item.id] ?? item.defaultPrice;
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-white">{item.label}</div>
                            <div className="text-[10px] text-slate-400">
                              {item.genderTag === 'male' ? 'Đồ nam' : 'Đồ nữ'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <input
                              type="number"
                              min={0}
                              max={100000}
                              step={10}
                              value={val}
                              onChange={(e) =>
                                updateCosmeticPrices({
                                  ...cosmeticPrices,
                                  [item.id]: Math.max(0, Math.min(100000, Math.round(Number(e.target.value) || 0))),
                                })
                              }
                              className="w-20 rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-right font-mono-num text-xs font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                              aria-label={`Giá ${item.label}`}
                            />
                            <span className="text-[10px] text-slate-400">xu</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-300">Phụ kiện đeo (Đồng hồ, Balo, Túi xách...)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {ACCESSORY_CATALOG.map((item) => {
                      const val = cosmeticPrices[item.id] ?? item.defaultPrice;
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2"
                        >
                          <div className="truncate text-xs font-semibold text-white">{item.label}</div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <input
                              type="number"
                              min={0}
                              max={100000}
                              step={10}
                              value={val}
                              onChange={(e) =>
                                updateCosmeticPrices({
                                  ...cosmeticPrices,
                                  [item.id]: Math.max(0, Math.min(100000, Math.round(Number(e.target.value) || 0))),
                                })
                              }
                              className="w-20 rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-right font-mono-num text-xs font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                              aria-label={`Giá ${item.label}`}
                            />
                            <span className="text-[10px] text-slate-400">xu</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'viewers' && (
            <div className="space-y-2.5">
              {liveViewers.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-8 text-center text-xs text-slate-400 space-y-2">
                  <Users className="mx-auto h-8 w-8 text-slate-500" />
                  <p>Chưa có khán giả Live nào trong công viên.</p>
                  <p className="text-[11px] text-slate-500">
                    Kết nối TikTok Live, chia sẻ Link Điều Khiển cho khán giả, hoặc dùng nút giả lập ở tab Sự kiện.
                  </p>
                </div>
              ) : (
                liveViewers.map((v) => (
                  <div
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-bold ${
                            v.gender === 'female' ? 'text-pink-300' : 'text-sky-300'
                          }`}
                        >
                          {v.gender === 'female' ? '♀' : '♂'} {v.displayName}
                        </span>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {AGE_LABELS[v.ageGroup]}
                        </span>
                        {v.petSpecies && v.petSpecies !== 'none' && (
                          <span className="flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                            <PawPrint className="h-2.5 w-2.5" />
                            {PET_LABELS[v.petSpecies]}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num text-slate-400">
                        <span className="text-emerald-300 font-semibold">${Math.floor(v.cash).toLocaleString()}</span>
                        <span>Xem: {Math.floor((v.watchSeconds || 0) / 60)}p (+${v.watchEarnings || 0})</span>
                        <span>Quà: {v.totalGiftsValue || 0}💎</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          selectNpcVisitor(v.id);
                          setFollowTarget({ kind: 'npc', id: v.id, mode: 'follow' });
                          onClose();
                        }}
                        className="flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/25"
                        title="Theo sát góc nhìn nhân vật này"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Xem góc nhìn
                      </button>
                      {v.tiktokUserId && (
                        <>
                          <button
                            type="button"
                            onClick={() => grantCoins(v.tiktokUserId!, 100)}
                            className="flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                            title="Thưởng thêm $100 tiền game"
                          >
                            <Plus className="h-3 w-3" />
                            $100
                          </button>
                          <button
                            type="button"
                            onClick={() => kickViewer(v.tiktokUserId!)}
                            className="flex items-center justify-center rounded-lg bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                            title="Mời ra khỏi phòng"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'events' && (
            <div className="space-y-4">
              {/* Quick Test Simulator for Host */}
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-amber-300">Thử nhanh tính năng Live trên sân 3D</div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  <input
                    type="text"
                    value={testName}
                    onChange={(e) => setTestName(e.target.value)}
                    placeholder="Tên khán giả"
                    className="rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-white"
                  />
                  <select
                    value={testGender}
                    onChange={(e) => setTestGender(e.target.value as GenderType)}
                    className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-white"
                  >
                    <option value="female">Nữ</option>
                    <option value="male">Nam</option>
                  </select>
                  <select
                    value={testAge}
                    onChange={(e) => setTestAge(e.target.value as AgeGroup)}
                    className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-white"
                  >
                    <option value="child">Trẻ em</option>
                    <option value="teen">Thiếu niên</option>
                    <option value="adult">Người lớn</option>
                    <option value="senior">Cao tuổi</option>
                  </select>
                  <select
                    value={testPet}
                    onChange={(e) => setTestPet(e.target.value as PetChoice)}
                    className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-white"
                  >
                    <option value="none">Không thú cưng</option>
                    <option value="corgi">Chó Corgi</option>
                    <option value="retriever">Golden Retriever</option>
                    <option value="poodle">Poodle</option>
                  </select>
                  <select
                    value={testCustomAvatarId}
                    onChange={(e) => setTestCustomAvatarId(e.target.value)}
                    className="col-span-2 sm:col-span-1 rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-white"
                  >
                    <option value="">Nhân vật mặc định</option>
                    {customAvatars.map((av) => (
                      <option key={av.id} value={av.id}>
                        3D: {av.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      simulateEvent({
                        kind: 'join',
                        displayName: testName,
                        gender: testGender,
                        ageGroup: testAge,
                        petSpecies: testPet,
                        customAvatarId: testCustomAvatarId || null,
                      })
                    }
                    className="flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
                  >
                    <Users className="h-3.5 w-3.5" />
                    Vào xem Live
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      simulateEvent({
                        kind: 'gift',
                        displayName: testName,
                        gender: testGender,
                        ageGroup: testAge,
                        petSpecies: testPet,
                        customAvatarId: testCustomAvatarId || null,
                        giftName: 'Pháo hoa',
                        diamonds: 99,
                      })
                    }
                    className="flex items-center gap-1 rounded-lg bg-fuchsia-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-fuchsia-400"
                  >
                    <Gift className="h-3.5 w-3.5" />
                    Tặng Pháo hoa (99💎)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      simulateEvent({
                        kind: 'chat',
                        displayName: testName,
                        text: '!choi tàu lượn',
                      })
                    }
                    className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Thử lệnh !choi
                  </button>
                </div>
              </div>

              {/* TikTok Comment Command Cheat Sheet */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 space-y-2">
                <div className="text-xs font-bold text-white">Lệnh bình luận trực tiếp trên TikTok Live</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                  <div><code className="text-cyan-300">!nam</code> / <code className="text-pink-300">!nu</code> — Đổi giới tính nhân vật</div>
                  <div><code className="text-amber-300">!tre</code> / <code className="text-amber-300">!teen</code> / <code className="text-amber-300">!lon</code> / <code className="text-amber-300">!gia</code> — Đổi độ tuổi</div>
                  <div><code className="text-emerald-300">!thucung corgi</code> / <code className="text-emerald-300">retriever</code> / <code className="text-emerald-300">poodle</code> — Mang thú cưng</div>
                  <div><code className="text-emerald-300">!nhanvat [tên/số]</code> / <code className="text-slate-400">macdinh</code> — Đổi sang nhân vật 3D .glb</div>
                  <div><code className="text-sky-300">!ao do</code> / <code className="text-sky-300">xanh</code> / <code className="text-sky-300">vang</code> / <code className="text-sky-300">!mu</code> — Đổi áo & mũ</div>
                  <div><code className="text-amber-200">!da trang</code> / <code className="text-amber-200">vang</code> / <code className="text-amber-200">den</code> · <code className="text-emerald-200">!dang map</code> / <code className="text-emerald-200">caoto</code></div>
                  <div><code className="text-fuchsia-300">!len !xuong !trai !phai !chay</code> — Di chuyển nhân vật</div>
                  <div><code className="text-rose-300">!choi [tên trò]</code> — Mua vé & đi tới trò chơi</div>
                  <div><code className="text-lime-300">!chupanh</code> / <code className="text-lime-300">!cuoi</code> / <code className="text-lime-300">!votay</code> — Biểu cảm</div>
                  <div><span className="text-slate-400">Chat bình thường</span> — Hiện bong bóng chữ trên đầu nhân vật</div>
                </div>
              </div>

              {/* Live Event Feed */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-300">Nhật ký sự kiện Live</div>
                {events.length === 0 ? (
                  <p className="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-center text-[11px] text-slate-500">
                    Chưa có sự kiện nào được ghi nhận.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    {events.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-cyan-300">{ev.displayName}: </span>
                          <span className="text-slate-200">{ev.message}</span>
                        </div>
                        {ev.coinsDelta !== undefined && (
                          <span
                            className={`flex items-center gap-0.5 font-mono-num font-bold shrink-0 ${
                              ev.coinsDelta >= 0 ? 'text-emerald-400' : 'text-amber-300'
                            }`}
                          >
                            <Coins className="h-3 w-3" />
                            {ev.coinsDelta >= 0 ? `+${ev.coinsDelta}` : ev.coinsDelta}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
