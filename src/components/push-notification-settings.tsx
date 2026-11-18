"use client";
import { useState } from "react";

export function PushNotificationSettings() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const change = async (enable: boolean) => {
    setBusy(true); setMessage("");
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) throw new Error("Device notifications are not supported here. On iPhone or iPad, add the site to your Home Screen and open it there.");
      const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY;
      if (enable && !publicKey) throw new Error("Device notifications have not been configured yet.");
      if (enable && await Notification.requestPermission() !== "granted") throw new Error("Notifications are blocked. You can allow them in your browser settings. Website alerts will still work.");
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (enable) {
        if (!subscription) {
          const decoded = atob(publicKey!.replace(/-/g, "+").replace(/_/g, "/"));
          const key = Uint8Array.from(decoded, character => character.charCodeAt(0));
          subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        }
        const response = await fetch("/api/notifications/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription.toJSON()) });
        if (!response.ok) throw new Error((await response.json()).error || "Could not save notification settings.");
        setMessage("Session alerts enabled on this device.");
      } else {
        if (subscription) {
          const response = await fetch("/api/notifications/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
          if (!response.ok) throw new Error("Could not disable notifications. Please retry.");
          await subscription.unsubscribe();
        }
        setMessage("Device alerts disabled. Website notifications remain available.");
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  };
  return <div className="notification-bell-empty"><button type="button" disabled={busy} onClick={() => void change(true)}>Enable device alerts</button>{" · "}<button type="button" disabled={busy} onClick={() => void change(false)}>Disable</button>{message && <p role="status">{message}</p>}</div>;
}
