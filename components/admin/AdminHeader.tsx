"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, Search, Bell } from "lucide-react";
import { adminUser } from "@/lib/constants/adminDemoData";
import { getGreeting } from "@/lib/utils/greeting";
import { useUnreadNotificationCount } from "@/hooks/useUnreadNotifications";

const initials = adminUser.name
  .split(" ")
  .map((w) => w[0])
  .join("");

interface AdminHeaderProps {
  onMenuClick: () => void;
}

export default function AdminHeader({ onMenuClick }: AdminHeaderProps) {
  const unreadCount = useUnreadNotificationCount("admin");

  // Greeting depends on IST and can flip past midnight — resolve after
  // mount so server-rendered markup never disagrees with the client.
  const [greeting, setGreeting] = useState("");
  useEffect(() => {
    const update = () => setGreeting(getGreeting());
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b bg-white px-4 md:px-6">
      <div className="flex items-center gap-3">
        <button
          onClick={onMenuClick}
          className="rounded-lg p-2 text-gray-600 hover:bg-gray-100 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="text-lg font-semibold text-gray-900">
          {greeting ? `${greeting}, ` : ""}
          {adminUser.name.split(" ")[0]}
        </h1>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden sm:flex items-center gap-2 rounded-lg border bg-gray-50 px-3 py-2">
          <Search className="h-4 w-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search..."
            className="bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-400"
          />
        </div>

        <Link
          href="/admin/notifications"
          aria-label="Open notifications"
          className="relative rounded-lg p-2 text-gray-600 transition-colors hover:bg-gray-100"
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Link>

        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
            {initials}
          </div>
          <div className="hidden sm:block">
            <p className="text-sm font-medium text-gray-900">
              {adminUser.name}
            </p>
            <p className="text-xs text-gray-500">{adminUser.role}</p>
          </div>
        </div>
      </div>
    </header>
  );
}
