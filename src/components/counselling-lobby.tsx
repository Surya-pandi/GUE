"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { VideoDeviceCheck } from "@/components/video-device-check";

export function CounsellingLobby() {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [router]);
  return <><p role="status">Your counsellor can start at any time. This page will open the room automatically when they start.</p><VideoDeviceCheck /></>;
}
