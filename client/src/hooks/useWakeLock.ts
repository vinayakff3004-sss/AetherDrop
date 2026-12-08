import { useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

export function useWakeLock(active: boolean) {
  const [isWakeLocked, setIsWakeLocked] = useState(false);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    let cancelled = false;

    const acquire = async () => {
      const nav = navigator as Navigator & {
        wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
      };
      if (!active || !nav.wakeLock || document.visibilityState !== 'visible') return;
      if (sentinelRef.current && !sentinelRef.current.released) return;

      try {
        const sentinel = await nav.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release().catch(() => {});
          return;
        }
        sentinelRef.current = sentinel;
        setIsWakeLocked(true);
        sentinel.addEventListener('release', () => {
          if (!cancelled) {
            setIsWakeLocked(false);
          }
        });
      } catch {
        if (!cancelled) {
          setIsWakeLocked(false);
        }
      }
    };

    const release = async () => {
      if (sentinelRef.current && !sentinelRef.current.released) {
        try {
          await sentinelRef.current.release();
        } catch {
          // ignore
        }
      }
      sentinelRef.current = null;
      if (!cancelled) {
        setIsWakeLocked(false);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && active) {
        void acquire();
      }
    };

    if (active) {
      void acquire();
      document.addEventListener('visibilitychange', handleVisibility);
    } else {
      void release();
    }

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      void release();
    };
  }, [active]);

  return isWakeLocked;
}
