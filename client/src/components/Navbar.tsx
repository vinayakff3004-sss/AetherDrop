import { Download, Radio, ShieldCheck, Zap } from 'lucide-react';
import type { PeerConnectionState } from '../types/aether';

interface NavbarProps {
  socketConnected: boolean;
  role: 'idle' | 'host' | 'receiver';
  roomCode: string;
  peerCount: number;
  connectionState: PeerConnectionState;
  isWakeLocked: boolean;
  showInstallButton?: boolean;
  onInstallClick?: () => void;
  onLogoClick: () => void;
}

export function Navbar({
  socketConnected,
  role,
  roomCode,
  peerCount,
  connectionState,
  isWakeLocked,
  showInstallButton = false,
  onInstallClick,
  onLogoClick,
}: NavbarProps) {
  const isLive =
    role === 'host'
      ? connectionState === 'waiting-peer' || connectionState === 'connected'
      : connectionState === 'connected';

  const statusLabel = (() => {
    if (!socketConnected) return 'Offline';
    if (role === 'idle') return 'P2P Ready';
    if (role === 'host') {
      return peerCount > 0
        ? `Live • ${peerCount} ${peerCount === 1 ? 'Peer' : 'Peers'}`
        : 'Live • Waiting';
    }
    if (connectionState === 'connected') return 'P2P Connected';
    if (connectionState === 'connecting-p2p' || connectionState === 'signaling') {
      return 'Connecting...';
    }
    if (connectionState === 'closed') return 'Closed';
    if (connectionState === 'error') return 'Lost';
    return 'Connecting';
  })();

  const dotClass =
    !socketConnected || connectionState === 'error' || connectionState === 'closed'
      ? 'bg-rose-400'
      : isLive
        ? 'bg-emerald-400'
        : 'bg-slate-400';

  return (
    <header
      className="sticky top-0 z-40 mx-auto w-full max-w-6xl px-3 pt-3 sm:px-6 sm:pt-4"
      style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
    >
      <nav className="liquid-glass flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 sm:px-5 sm:py-3">
        <button
          type="button"
          onClick={onLogoClick}
          className="group flex min-w-0 items-center gap-2.5 text-left focus:outline-none sm:gap-3"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-400/25 bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] transition-colors group-hover:border-slate-300/45">
            <Zap className="h-4 w-4 text-slate-100" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold tracking-tight text-[#F8FAFC] sm:text-base">
                AetherDrop
              </span>
              {roomCode && (
                <span className="hidden rounded-md border border-slate-400/20 bg-white/[0.05] px-2 py-0.5 font-mono text-xs text-slate-200 sm:inline-block">
                  {roomCode}
                </span>
              )}
            </div>
            <p className="hidden text-[11px] text-[#94A3B8] sm:block">
              Zero-Cloud WebRTC • Up to 10 GB
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          {showInstallButton && onInstallClick && (
            <button
              type="button"
              onClick={onInstallClick}
              className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:border-slate-300/45 hover:bg-white/[0.1]"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden xs:inline sm:inline">Install App</span>
              <span className="xs:hidden sm:hidden">Install</span>
            </button>
          )}

          {isWakeLocked && (
            <div
              title="Wake Lock active: screen will stay awake during transfer"
              className="liquid-glass-pill hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-slate-200 md:flex"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>Screen Awake</span>
            </div>
          )}

          <div className="liquid-glass-pill flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-slate-200 sm:px-3.5">
            <span className="relative flex h-2 w-2">
              {isLive && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              )}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${dotClass}`} />
            </span>
            <Radio className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
            <span className="whitespace-nowrap">{statusLabel}</span>
          </div>
        </div>
      </nav>
    </header>
  );
}
