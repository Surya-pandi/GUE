"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { VideoDeviceCheck } from "@/components/video-device-check";

export function CounsellingLobby({ opensAt }: { opensAt: number }) {
  const router = useRouter();
  const [minutes, setMinutes] = useState<number | null>(null);
  useEffect(() => {
    const update = () => {
      const remaining = Math.max(0, Math.ceil((opensAt - Date.now()) / 60_000));
      setMinutes(remaining);
      if (!remaining) router.refresh();
    };
    update();
    const timer = window.setInterval(update, 15_000);
    return () => window.clearInterval(timer);
  }, [opensAt, router]);
  return <><p role="status">{minutes === null ? "Checking room opening time…" : minutes > 0 ? `Room opens in ${minutes} minutes. This page will update automatically.` : "Your room is opening…"}</p><VideoDeviceCheck /></>;
}
