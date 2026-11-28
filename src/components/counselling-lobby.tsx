"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PushNotificationSettings } from "@/components/push-notification-settings";
import { VideoDeviceCheck } from "@/components/video-device-check";

export function CounsellingLobby() {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [router]);
  return <><p role="status">Either participant can start at any time. This page opens the room automatically when the other participant starts.</p><PushNotificationSettings /><VideoDeviceCheck /></>;
}
