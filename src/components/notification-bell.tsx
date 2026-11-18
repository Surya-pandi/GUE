"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import { Bell } from "lucide-react";
import { PushNotificationSettings } from "@/components/push-notification-settings";

type Notice = { id: string; title: string; message: string; notification_type: string; related_entity_id: string | null; read_at: string | null; created_at: string };

export function NotificationBell({ userId, href, appointmentHref }: { userId: string; href: string; appointmentHref: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notice[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const supabase = useMemo(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    return url && key ? createBrowserClient(url, key) : null;
  }, []);

  useEffect(() => {
    if (!supabase) return;
    const load = async () => {
      const { data } = await supabase.from("notifications").select("id,title,message,notification_type,related_entity_id,read_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(8);
      if (data) setItems(data as Notice[]);
      const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null);
      setUnreadCount(count || 0);
    };
    void load();
    const timer = window.setInterval(() => void load(), 10000);
    const channel = supabase.channel(`notification-bell:${userId}`).on("postgres_changes", {
      event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}`,
    }, () => { void load(); }).subscribe();
    return () => { window.clearInterval(timer); void supabase.removeChannel(channel); };
  }, [supabase, userId]);

  const markRead = async (id: string | null) => {
    if (!supabase || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("mark_my_notifications_read", { notification: id });
    if (error) { setBusy(false); return; }
    setItems((current) => current.map((item) => id === null || item.id === id ? { ...item, read_at: new Date().toISOString() } : item));
    setUnreadCount((current) => id === null ? 0 : Math.max(0, current - 1));
    setBusy(false);
  };

  return (
    <div className="notification-bell-wrap">
      {items.find(item => item.notification_type === "counselling_started" && !item.read_at && Date.now() - Date.parse(item.created_at) < 75 * 60_000) && (() => {
        const item = items.find(item => item.notification_type === "counselling_started" && !item.read_at && Date.now() - Date.parse(item.created_at) < 75 * 60_000)!;
        return <aside className="session-ready-alert" role="status"><strong>Your counsellor has started</strong><Link className="button" href={`/counselling/join/${item.related_entity_id}`} onClick={() => void markRead(item.id)}>Join video session</Link><button type="button" onClick={() => void markRead(item.id)} aria-label="Dismiss session alert">Dismiss</button></aside>;
      })()}
      <button className="notification-bell-button" type="button" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Bell size={17} aria-hidden="true" /><span>Notifications</span>{unreadCount > 0 && <b>{unreadCount > 9 ? "9+" : unreadCount}</b>}
      </button>
      {open && <div className="notification-bell-menu" role="dialog" aria-label="Recent notifications">
        <div className="notification-bell-heading"><strong>Notifications</strong>{unreadCount > 0 && <button type="button" onClick={() => void markRead(null)} disabled={busy}>Mark all read</button>}</div>
        {items.length ? items.map((item) => (
          <Link className={`notification-bell-item ${item.read_at ? "" : "unread"}`} href={["counselling_ten_minute", "counselling_started"].includes(item.notification_type) && item.related_entity_id ? `/counselling/join/${item.related_entity_id}` : item.notification_type.startsWith("counselling_") && item.related_entity_id ? `${appointmentHref}#appointment-${item.related_entity_id}` : href} key={item.id} onClick={() => { if (!item.read_at) void markRead(item.id); setOpen(false); }}>
            <strong>{item.title}</strong><span>{item.message}</span><small>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.created_at))}</small>
          </Link>
        )) : <p className="notification-bell-empty">You’re all caught up.</p>}
        <Link className="notification-bell-history" href={href} onClick={() => setOpen(false)}>Open notification history</Link>
        <PushNotificationSettings />
      </div>}
    </div>
  );
}
