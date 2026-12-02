"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, Check, CheckCheck, Loader2 } from "lucide-react";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import { notifyNotificationsUpdated } from "@/hooks/useUnreadNotifications";
import type { AdminNotification } from "@/types/admin";

const TYPE_COLORS: Record<AdminNotification["type"], string> = {
  pickup: "bg-blue-100 text-blue-600",
  payment: "bg-emerald-100 text-emerald-600",
  collector: "bg-purple-100 text-purple-600",
  system: "bg-gray-100 text-gray-600",
};

type TabFilter = "all" | "unread";

interface NotificationsResponse {
  success: boolean;
  message?: string;
  data?: {
    items: AdminNotification[];
    unreadCount: number;
  };
}

async function fetchNotifications(): Promise<NotificationsResponse> {
  const res = await fetch("/api/admin/notifications", { cache: "no-store" });
  const json = (await res.json()) as NotificationsResponse;
  if (!res.ok || !json.success) {
    throw new Error(json.message || "Failed to load notifications.");
  }
  return json;
}

export default function AdminNotificationsPage() {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabFilter>("all");
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  // Initial load: setState only after await (never synchronously in the effect).
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const json = await fetchNotifications();
        if (cancelled) return;
        setNotifications(json.data?.items ?? []);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load notifications."
        );
        setNotifications([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const json = await fetchNotifications();
      setNotifications(json.data?.items ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load notifications."
      );
      setNotifications([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const filtered = notifications.filter((n) =>
    tab === "unread" ? !n.read : true
  );

  const markAsRead = async (id: string) => {
    const previous = notifications;
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );

    try {
      const res = await fetch("/api/admin/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error("mark-read failed");
      notifyNotificationsUpdated("admin");
    } catch {
      setNotifications(previous);
    }
  };

  const markAllRead = async () => {
    if (isMarkingAll) return;
    const previous = notifications;
    setIsMarkingAll(true);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));

    try {
      const res = await fetch("/api/admin/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error("mark-all failed");
      notifyNotificationsUpdated("admin");
    } catch {
      setNotifications(previous);
    } finally {
      setIsMarkingAll(false);
    }
  };

  const formatTime = (time: string) => {
    const date = new Date(time);
    if (Number.isNaN(date.getTime())) return "";
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Notifications"
        subtitle="System notifications and alerts."
        action={
          unreadCount > 0 ? (
            <button
              onClick={markAllRead}
              disabled={isMarkingAll}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {isMarkingAll ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCheck className="h-4 w-4" />
              )}
              Mark All Read
            </button>
          ) : undefined
        }
      />

      <div className="flex gap-2">
        {(["all", "unread"] as TabFilter[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              tab === t
                ? "bg-emerald-600 text-white"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {t === "all" ? "All" : "Unread"}
            {t === "unread" && unreadCount > 0 && (
              <span className="ml-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs text-emerald-600">
                {unreadCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center rounded-xl border border-gray-200 bg-white py-16">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
        </div>
      ) : error ? (
        <div className="rounded-xl border border-gray-200 bg-white py-16 text-center">
          <p className="text-sm text-red-500">{error}</p>
          <button
            onClick={() => void load()}
            className="mt-3 text-sm font-medium text-emerald-600 hover:underline"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white py-16 text-center">
          <Bell className="mx-auto h-12 w-12 text-gray-300" />
          <p className="mt-4 text-sm text-gray-500">
            {tab === "unread"
              ? "No unread notifications."
              : "No notifications."}
          </p>
          {tab === "unread" && (
            <button
              onClick={() => setTab("all")}
              className="mt-2 text-sm font-medium text-emerald-600 hover:underline"
            >
              View all
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((n) => (
            <button
              key={n.id}
              onClick={() => {
                if (!n.read) void markAsRead(n.id);
              }}
              className={`w-full text-left rounded-xl border p-4 transition ${
                n.read
                  ? "border-gray-200 bg-white"
                  : "border-blue-200 bg-blue-50"
              } hover:shadow-sm`}
            >
              <div className="flex gap-4">
                <div
                  className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full ${TYPE_COLORS[n.type]}`}
                >
                  <Bell className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      className={`text-sm font-semibold ${
                        n.read ? "text-gray-700" : "text-gray-900"
                      }`}
                    >
                      {n.title}
                    </h3>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {!n.read && (
                        <span className="h-2 w-2 rounded-full bg-blue-500" />
                      )}
                      {n.read && (
                        <Check className="h-4 w-4 text-emerald-500" />
                      )}
                    </div>
                  </div>
                  <p
                    className={`mt-1 text-sm ${
                      n.read ? "text-gray-500" : "text-gray-600"
                    }`}
                  >
                    {n.message}
                  </p>
                  <div className="mt-2 flex items-center gap-3 text-xs text-gray-400">
                    <span>{formatTime(n.time)}</span>
                    {n.pickupId && (
                      <Link
                        href={`/admin/pickups?search=${encodeURIComponent(n.pickupId)}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium text-emerald-600 hover:underline"
                      >
                        View pickup
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
