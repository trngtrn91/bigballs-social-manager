"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

export function useWakeLock() {
  const [isSupported, setIsSupported] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const wantActiveRef = useRef(false);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    setIsSupported(typeof navigator !== "undefined" && "wakeLock" in navigator);
  }, []);

  const acquire = useCallback(async () => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
      return;
    }
    try {
      const wakeLockApi = navigator.wakeLock as unknown as {
        request: (type: "screen") => Promise<WakeLockSentinelLike>;
      };
      const sentinel = await wakeLockApi.request("screen");
      sentinelRef.current = sentinel;
      setIsActive(true);
      sentinel.addEventListener?.("release", () => {
        sentinelRef.current = null;
        if (!wantActiveRef.current || document.visibilityState !== "visible") {
          setIsActive(false);
        }
      });
    } catch {
      setIsActive(false);
    }
  }, []);

  const toggle = useCallback(async () => {
    if (wantActiveRef.current) {
      wantActiveRef.current = false;
      const current = sentinelRef.current;
      sentinelRef.current = null;
      setIsActive(false);
      if (current && !current.released) {
        await current.release().catch(() => {});
      }
      return;
    }

    wantActiveRef.current = true;
    await acquire();
  }, [acquire]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && wantActiveRef.current) {
        void acquire();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      wantActiveRef.current = false;
      const current = sentinelRef.current;
      sentinelRef.current = null;
      if (current && !current.released) {
        void current.release().catch(() => {});
      }
    };
  }, [acquire]);

  return { isSupported, isActive, toggle };
}
