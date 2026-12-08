import { useEffect, useRef, useState } from 'react';
import { AmbientBackground } from './components/AmbientBackground';
import { HomeDashboard } from './components/HomeDashboard';
import { HostRoomView } from './components/HostRoomView';
import { InstallGuideModal } from './components/InstallGuideModal';
import { JoinRoomView } from './components/JoinRoomView';
import { Navbar } from './components/Navbar';
import { NoticeBanner } from './components/NoticeBanner';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useWebRTCTransfer } from './hooks/useWebRTCTransfer';
import type { RoomMode } from './types/aether';
import { ensureDownloadServiceWorker } from './utils/diskWriter';
import { extractRoomCodeFromInput } from './utils/format';

function parseRoomCodeFromLocation(): string {
  const pathMatch = window.location.pathname.match(/^\/room\/([^/]+)/i);
  if (pathMatch?.[1]) {
    return extractRoomCodeFromInput(decodeURIComponent(pathMatch[1]));
  }
  const queryRoom = new URLSearchParams(window.location.search).get('room');
  if (queryRoom) {
    return extractRoomCodeFromInput(queryRoom);
  }
  return '';
}

async function consumeSharedFilesFromServiceWorker(): Promise<File[]> {
  const ready = await ensureDownloadServiceWorker();
  const controller = navigator.serviceWorker?.controller;
  if (!ready || !controller) return [];

  return new Promise<File[]>((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve([]), 1500);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      const files = Array.isArray(event.data?.files) ? (event.data.files as File[]) : [];
      resolve(files);
    };
    controller.postMessage({ type: 'CONSUME_SHARED_FILES' }, [channel.port2]);
  });
}

export function App() {
  const initialDeepLinkCode = parseRoomCodeFromLocation();
  const [viewMode, setViewMode] = useState<RoomMode>(initialDeepLinkCode ? 'join' : 'home');
  const [pendingAutoJoinCode, setPendingAutoJoinCode] = useState<string>(initialDeepLinkCode);
  const autoJoinedRef = useRef(false);
  const shareTargetHandledRef = useRef(false);

  const {
    isInstalled,
    isIos,
    showGuideModal,
    setShowGuideModal,
    triggerInstall,
  } = usePwaInstall();

  const {
    socketConnected,
    role,
    roomCode,
    peerCount,
    connectionState,
    hostFiles,
    remoteFiles,
    transfers,
    totalActiveSpeedBytesPerSec,
    isWakeLocked,
    isBusyJoining,
    notices,
    dismissNotice,
    createServer,
    joinServer,
    closeOrLeaveRoom,
    addHostFiles,
    removeHostFile,
    downloadSingleFile,
    downloadBatchFiles,
    cancelTransfer,
  } = useWebRTCTransfer();

  // Pre-register Service Worker for mobile/fallback streaming downloads & PWA features
  useEffect(() => {
    void ensureDownloadServiceWorker();
  }, []);

  // Auto-join when opened directly via /room/AETH-XXXX share link
  useEffect(() => {
    if (pendingAutoJoinCode && socketConnected && !autoJoinedRef.current) {
      autoJoinedRef.current = true;
      void joinServer(pendingAutoJoinCode);
    }
  }, [joinServer, pendingAutoJoinCode, socketConnected]);

  // Handle Android PWA Share Target launch (/?shared=1)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('shared') === '1' && socketConnected && !shareTargetHandledRef.current) {
      shareTargetHandledRef.current = true;
      window.history.replaceState(null, '', '/');
      void (async () => {
        const sharedFiles = await consumeSharedFilesFromServiceWorker();
        if (sharedFiles.length > 0) {
          const ok = await createServer();
          if (ok) {
            setViewMode('host');
            await addHostFiles(sharedFiles);
          }
        }
      })();
    }
  }, [addHostFiles, createServer, socketConnected]);

  const handleCreateServer = async () => {
    const ok = await createServer();
    if (ok) {
      setViewMode('host');
    }
  };

  const handleSelectJoin = () => {
    setViewMode('join');
  };

  const handleJoinSubmit = async (codeOrUrl: string) => {
    const extracted = extractRoomCodeFromInput(codeOrUrl);
    const ok = await joinServer(extracted);
    if (ok && extracted) {
      window.history.replaceState(null, '', `/room/${extracted}`);
    }
  };

  const handleExitToHome = async () => {
    await closeOrLeaveRoom();
    setPendingAutoJoinCode('');
    setViewMode('home');
    if (window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
  };

  const effectiveView: RoomMode =
    role === 'host' ? 'host' : role === 'receiver' ? 'join' : viewMode;

  return (
    <div className="relative min-h-screen text-[#F8FAFC]">
      <AmbientBackground />

      <Navbar
        socketConnected={socketConnected}
        role={role}
        roomCode={roomCode}
        peerCount={peerCount}
        connectionState={connectionState}
        isWakeLocked={isWakeLocked}
        showInstallButton={!isInstalled}
        onInstallClick={() => void triggerInstall()}
        onLogoClick={() => {
          if (role === 'idle') {
            setViewMode('home');
          }
        }}
      />

      <main className="relative z-10">
        {effectiveView === 'home' && (
          <HomeDashboard
            onCreateServer={() => void handleCreateServer()}
            onSelectJoin={handleSelectJoin}
            socketConnected={socketConnected}
            isInstalled={isInstalled}
            onInstallApp={() => void triggerInstall()}
          />
        )}

        {effectiveView === 'host' && (
          <HostRoomView
            roomCode={roomCode}
            peerCount={peerCount}
            hostFiles={hostFiles}
            transfers={transfers}
            totalActiveSpeedBytesPerSec={totalActiveSpeedBytesPerSec}
            isWakeLocked={isWakeLocked}
            onAddFiles={(files) => void addHostFiles(files)}
            onRemoveFile={removeHostFile}
            onCloseServer={() => void handleExitToHome()}
          />
        )}

        {effectiveView === 'join' && (
          <JoinRoomView
            roomCode={roomCode || pendingAutoJoinCode}
            connectionState={connectionState}
            isBusyJoining={isBusyJoining}
            remoteFiles={remoteFiles}
            transfers={transfers}
            totalActiveSpeedBytesPerSec={totalActiveSpeedBytesPerSec}
            isWakeLocked={isWakeLocked}
            onJoinSubmit={(code) => void handleJoinSubmit(code)}
            onBackHome={() => void handleExitToHome()}
            onLeaveRoom={() => void handleExitToHome()}
            onDownloadSingle={(file) => void downloadSingleFile(file)}
            onDownloadBatch={(files, label) => void downloadBatchFiles(files, label)}
            onCancelTransfer={(id) => void cancelTransfer(id)}
          />
        )}
      </main>

      <InstallGuideModal
        open={showGuideModal}
        isIos={isIos}
        onClose={() => setShowGuideModal(false)}
      />

      <NoticeBanner notices={notices} onDismiss={dismissNotice} />
    </div>
  );
}

export default App;
