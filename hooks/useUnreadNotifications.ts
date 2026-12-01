"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

/**
 * Lightweight shared unread-notification count store (admin + collector).
 *
 * - Single fetch shared by every subscriber of a scope.
 * - Refreshed on: mount, navigation, tab visibility, and after a
 *   notification is marked read (NOTIFICATIONS_UPDATED_EVENT).
 * - No polling loops, no WebSockets/SSE, no hardcoded counts.
 */

export type NotificationScope = "admin" | "collector";

export const NOTIFICATIONS_UPDATED_EVENT = "scrapwala:notifications-updated";

const ENDPOINTS: Record<NotificationScope, string> = {
  admin: "/api/admin/notifications",
  collector: "/api/collector/notifications",
};

interface ScopeStore {
  count: number;
  listenerCount: number;
  inFlight: Promise<void> | null;
  listeners: Set<() => void>;
}

function createScopeStore(): ScopeStore {
  return {
    count: 0,
    listenerCount: 0,
    inFlight: null,
    listeners: new Set(),
  };
}

const stores: Record<NotificationScope, ScopeStore> = {
  admin: createScopeStore(),
  collector: createScopeStore(),
};

function emit(scope: NotificationScope): void {
  [...stores[scope].listeners].forEach((listener) => listener());
}

function setCount(scope: NotificationScope, next: number): void {
  const store = stores[scope];
  if (next !== store.count) {
    store.count = next;
    emit(scope);
  }
}

async function fetchUnreadCount(scope: NotificationScope): Promise<void> {
  const store = stores[scope];
  if (store.inFlight) return store.inFlight;

  store.inFlight = (async () => {
    try {
      const res = await fetch(ENDPOINTS[scope], { cache: "no-store" });
      const data = await res.json();
      if (
        res.ok &&
        data?.success &&
        typeof data?.data?.unreadCount === "number"
      ) {
        setCount(scope, data.data.unreadCount);
      }
    } catch {
      // Non-critical UI: keep the previous value on network failure.
    } finally {
      store.inFlight = null;
    }
  })();

  return store.inFlight;
}

/** Refetch the unread count for a scope (defaults to collector). */
export function refreshUnreadCount(
  scope: NotificationScope = "collector"
): Promise<void> {
  return fetchUnreadCount(scope);
}

/** Notify the bell that notification read state changed. */
export function notifyNotificationsUpdated(
  scope?: NotificationScope
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(NOTIFICATIONS_UPDATED_EVENT, { detail: { scope } })
  );
}

function subscribe(
  scope: NotificationScope,
  listener: () => void
): () => void {
  const store = stores[scope];
  store.listeners.add(listener);
  store.listenerCount += 1;
  return () => {
    store.listeners.delete(listener);
    store.listenerCount -= 1;
    // Leaving the area: clear state so a different account logged into the
    // same tab never sees a stale badge.
    if (store.listenerCount <= 0) {
      store.listenerCount = 0;
      store.count = 0;
    }
  };
}

function getSnapshot(scope: NotificationScope): number {
  return stores[scope].count;
}

function getServerSnapshot(): number {
  return 0;
}

// Stable subscribe functions: React re-subscribes whenever the function
// identity changes, and our cleanup resets the shared count on the last
// unsubscribe — so an inline arrow here would wipe the count on every
// update and keep the badge stuck at 0.
const subscribeFns: Record<
  NotificationScope,
  (listener: () => void) => () => void
> = {
  admin: (listener) => subscribe("admin", listener),
  collector: (listener) => subscribe("collector", listener),
};

export function useUnreadNotificationCount(
  scope: NotificationScope = "collector"
): number {
  const pathname = usePathname();
  const count = useSyncExternalStore(
    subscribeFns[scope],
    () => getSnapshot(scope),
    getServerSnapshot
  );

  // Fresh count on mount and whenever the user navigates.
  useEffect(() => {
    refreshUnreadCount(scope);
  }, [scope, pathname]);

  // Refresh when the user returns to the tab, and after mark-read.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshUnreadCount(scope);
      }
    };
    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: NotificationScope }>)
        .detail;
      // Refresh this scope when the event targets it, or when no scope was
      // specified (legacy callers refresh every active scope).
      if (!detail?.scope || detail.scope === scope) {
        refreshUnreadCount(scope);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated);
    };
  }, [scope]);

  return count;
}
