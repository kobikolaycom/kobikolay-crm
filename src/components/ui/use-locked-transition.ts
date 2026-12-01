"use client";

import { useRef, useTransition } from "react";

/** Reject repeated taps synchronously, before the pending render is committed. */
export function useLockedTransition(onOffline: () => void) {
  const [pending, startTransition] = useTransition();
  const lock = useRef(false);
  function run(action: () => void | Promise<void>) {
    if (lock.current) return;
    if (!navigator.onLine) {
      onOffline();
      return;
    }
    lock.current = true;
    startTransition(async () => {
      try {
        await action();
      } finally {
        lock.current = false;
      }
    });
  }
  return { pending, run, lock };
}
