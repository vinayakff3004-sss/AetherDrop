import { useEffect, useRef, useState } from 'react';
import { CameraOff, ScanLine, X } from 'lucide-react';
import jsQR from 'jsqr';
import { extractRoomCodeFromInput } from '../utils/format';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (roomCode: string) => void;
}

export function QrScannerModal({ open, onClose, onDetected }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraError, setCameraError] = useState<string>('');

  useEffect(() => {
    if (!open) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
    setCameraError('');

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Camera scanning requires HTTPS or localhost. On plain HTTP LAN URLs, copy the link or type the Room Code manually.'
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const scanFrame = () => {
          if (stopped) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imageData = ctx.getImageData(0, 0, c.width, c.height);
              const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (decoded?.data) {
                const code = extractRoomCodeFromInput(decoded.data);
                if (code && /^AETH-[A-Z0-9]{4,8}$/i.test(code)) {
                  if ('vibrate' in navigator) {
                    navigator.vibrate(40);
                  }
                  onDetected(decoded.data);
                  return;
                }
              }
            }
          }
          rafId = window.requestAnimationFrame(scanFrame);
        };

        rafId = window.requestAnimationFrame(scanFrame);
      } catch (err) {
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access or enter the Room Code manually.'
            : 'No rear camera available or camera is already in use.';
        setCameraError(msg);
      }
    };

    void startCamera();

    return () => {
      stopped = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onDetected, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="liquid-glass w-full max-w-md overflow-hidden rounded-3xl p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ScanLine className="h-4 w-4 text-slate-200" />
            <h2 className="text-base font-semibold text-[#F8FAFC]">Scan Room QR Code</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close scanner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1.5 text-xs text-[#94A3B8]">
          Point your camera at the QR code on the host laptop or phone.
        </p>

        <div className="relative mt-4 aspect-square w-full overflow-hidden rounded-2xl border border-slate-400/25 bg-black">
          {cameraError ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <CameraOff className="h-8 w-8 text-slate-400" />
              <p className="text-xs leading-relaxed text-[#94A3B8]">{cameraError}</p>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {/* Viewfinder guide */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-52 w-52 rounded-3xl border-2 border-white/60 shadow-[0_0_0_9999px_rgba(5,5,7,0.5)]" />
              </div>
            </>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>
      </div>
    </div>
  );
}
