"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
export function StartCounsellingSession({ appointmentId, isStudent = false }: { appointmentId: string; isStudent?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const start = async () => {
    setPending(true); setError("");
    try {
      const response = await fetch(`/api/counselling/${appointmentId}/start`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Session could not be started.");
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Please try again."); }
    finally { setPending(false); }
  };
  return <><p>Either you or the university can start this 60-minute session at any time, 24 hours a day. The other participant receives a website alert, plus email and device notifications according to their settings.</p><button className="button" onClick={start} disabled={pending}>{pending ? "Starting session…" : isStudent ? "Start session and notify university" : "Start session and notify student"}</button>{error && <p className="alert error" role="alert">{error}</p>}</>;
}
