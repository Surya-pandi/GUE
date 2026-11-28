"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { Bell, X } from "lucide-react";

type NotificationToast = {
  id: string;
  title: string;
  message: string;
  notification_type?: string;
};

export function NotificationPopups({
  userId,
  notificationsHref,
}: {
  userId: string;
  notificationsHref: string;
}) {
  const router = useRouter();
  const [items, setItems] = useState<NotificationToast[]>([]);
  const supabase = useMemo(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    return url && key ? createBrowserClient(url, key) : null;
  }, []);

  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel(`dashboard-notifications:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const notification = payload.new as NotificationToast;
          setItems((current) => [...current, notification].slice(-3));
          router.refresh();
          if (notification.notification_type === "counselling_started") return;
          window.setTimeout(() => {
            setItems((current) => current.filter((item) => item.id !== notification.id));
          }, 8000);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [router, supabase, userId]);

  if (!items.length) return null;

  return (
    <div className="notification-toasts" aria-live="polite" aria-label="New notifications">
      {items.map((item) => (
        <article className="notification-toast" key={item.id} role="status">
          <span className="notification-toast-icon" aria-hidden="true"><Bell size={17} /></span>
          <div className="notification-toast-copy">
            <strong>{item.title}</strong>
            <p>{item.message}</p>
            <Link href={`/notifications/${item.id}`} prefetch={false} onClick={() => { void supabase?.rpc("mark_my_notifications_read", { notification: item.id }); }}>{item.notification_type === "counselling_started" ? "Join video session" : "View details"}</Link>
          </div>
          <button
            className="notification-toast-close"
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
          >
            <X size={16} />
          </button>
        </article>
      ))}
    </div>
  );
}
