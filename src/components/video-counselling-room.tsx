"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Participant, Room, RoomEvent, Track } from "livekit-client";
import {
  videoConnectionLabel,
  videoConnectionStatusForEvent,
  type VideoConnectionEvent,
  type VideoConnectionStatus,
} from "@/lib/video-connection-state";

type TokenResponse = { token?: string; serverUrl?: string; startsAt?: string; endsAt?: string; error?: string };

function VideoTile({ participant, source, label, local }: { participant: Participant; source: Track.Source; label: string; local: boolean }) {
  const track = participant.getTrackPublication(source)?.track;
  const [element, setElement] = useState<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!track || !element) return;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track, element]);
  return <div className="guxpo-video-tile"><video ref={setElement} autoPlay playsInline muted={local} /><span>{label}{source === Track.Source.ScreenShare ? " · sharing screen" : ""}</span></div>;
}

function RemoteAudio({ participant, local }: { participant: Participant; local: boolean }) {
  const track = participant.getTrackPublication(Track.Source.Microphone)?.track;
  const [element, setElement] = useState<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (!track || !element) return;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track, element]);
  return <audio ref={setElement} autoPlay muted={local} />;
}

export function VideoCounsellingRoom({ appointmentId, role, newSessionHref }: { appointmentId: string; role: "student" | "counsellor"; newSessionHref: string }) {
  const [room, setRoom] = useState<Room | null>(null);
  const [connected, setConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<VideoConnectionStatus>("connecting");
  const [error, setError] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [shareOn, setShareOn] = useState(false);
  const [version, setVersion] = useState(0);
  const [endsAt, setEndsAt] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [extending, setExtending] = useState(false);
  const [ending, setEnding] = useState(false);
  const [ended, setEnded] = useState(false);
  const clientRoom = useMemo(() => new Room({ adaptiveStream: true, dynacast: true }), []);

  useEffect(() => {
    if (ended) return;
    let active = true;
    const checkStatus = async () => {
      try {
        const response = await fetch(`/api/counselling/${appointmentId}/status`, { cache: "no-store" });
        if (!response.ok) return;
        const state = await response.json();
        if (!active) return;
        if (state.status !== "confirmed" || state.ended) {
          setEnded(true); setConnected(false); setError("");
          void clientRoom.disconnect();
        } else if (state.endsAt) setEndsAt(state.endsAt);
      } catch { /* Recheck after a temporary connection failure. */ }
    };
    void checkStatus();
    const interval = window.setInterval(() => void checkStatus(), 4000);
    return () => { active = false; window.clearInterval(interval); };
  }, [appointmentId, clientRoom, ended]);

  useEffect(() => {
    if (ended) return;
    let active = true;
    const connect = async () => {
      try {
        const response = await fetch(`/api/counselling/${appointmentId}/token`, { method: "POST", cache: "no-store" });
        const payload = await response.json() as TokenResponse;
        if (!response.ok || !payload.token || !payload.serverUrl) throw new Error(payload.error || "Could not join the private room.");
        if (!active) return;
        setEndsAt(payload.endsAt || "");
        await clientRoom.connect(payload.serverUrl, payload.token);
        if (!active) { clientRoom.disconnect(); return; }
        setRoom(clientRoom);
        setConnected(true);
        setConnectionStatus(videoConnectionStatusForEvent("connected"));
        setVersion((v) => v + 1);
      } catch (e) {
        if (active) {
          setConnectionStatus(videoConnectionStatusForEvent("failed"));
          setError(e instanceof Error ? e.message : "Could not connect to the video session.");
        }
      }
    };
    const update = () => setVersion((v) => v + 1);
    const setConnectionFromEvent = (event: VideoConnectionEvent) => {
      const status = videoConnectionStatusForEvent(event);
      setConnectionStatus(status);
      setConnected(status === "connected");
      update();
    };
    clientRoom.on(RoomEvent.ParticipantConnected, update);
    clientRoom.on(RoomEvent.ParticipantDisconnected, update);
    clientRoom.on(RoomEvent.TrackSubscribed, update);
    clientRoom.on(RoomEvent.TrackUnsubscribed, update);
    clientRoom.on(RoomEvent.LocalTrackPublished, update);
    clientRoom.on(RoomEvent.LocalTrackUnpublished, update);
    clientRoom.on(RoomEvent.Reconnecting, () => setConnectionFromEvent("reconnecting"));
    clientRoom.on(RoomEvent.Reconnected, () => {
      setConnectionFromEvent("reconnected");
      setError("");
    });
    clientRoom.on(RoomEvent.Disconnected, () => setConnectionFromEvent("disconnected"));
    void connect();
    return () => {
      active = false;
      clientRoom.disconnect();
      clientRoom.removeAllListeners();
    };
  }, [appointmentId, clientRoom, ended]);

  useEffect(() => {
    if (!endsAt) return;
    const update = () => setRemaining(Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 60_000)));
    update();
    const interval = window.setInterval(update, 10_000);
    return () => window.clearInterval(interval);
  }, [endsAt]);

  const participants = room ? [room.localParticipant, ...room.remoteParticipants.values()] : [];
  const toggleCamera = async () => { if (!room) return; const next = !cameraOn; try { await room.localParticipant.setCameraEnabled(next); setCameraOn(next); setVersion((v) => v + 1); } catch { setError("Camera permission was denied or the camera is unavailable."); } };
  const toggleMic = async () => { if (!room) return; const next = !micOn; try { await room.localParticipant.setMicrophoneEnabled(next); setMicOn(next); } catch { setError("Microphone permission was denied or the microphone is unavailable."); } };
  const toggleShare = async () => { if (!room) return; const next = !shareOn; try { await room.localParticipant.setScreenShareEnabled(next); setShareOn(next); setVersion((v) => v + 1); } catch { setError("Screen sharing could not be started."); } };
  const extend = async () => {
    setExtending(true);
    try {
      const response = await fetch(`/api/counselling/${appointmentId}/extend`, { method: "POST" });
      const payload = await response.json() as { endsAt?: string; error?: string };
      if (!response.ok || !payload.endsAt) throw new Error(payload.error || "Session could not be extended.");
      setEndsAt(payload.endsAt);
    } catch (e) { setError(e instanceof Error ? e.message : "Session could not be extended."); }
    finally { setExtending(false); }
  };
  const endForEveryone = async () => {
    setEnding(true);
    try {
      const response = await fetch(`/api/counselling/${appointmentId}/end`, { method: "POST" });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Meeting could not be ended.");
      clientRoom.disconnect();
      setConnected(false);
      setEnded(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Meeting could not be ended."); }
    finally { setEnding(false); }
  };

  return (
    <section className="guxpo-video-room" aria-label="Private video counselling room">
      <header className="guxpo-video-header"><div><span className="workspace-kicker">GUXPO PRIVATE COUNSELLING</span><h1>Video counselling</h1></div><span className={`guxpo-connection ${connected ? "online" : "offline"}`}>{videoConnectionLabel(connectionStatus, ended)}</span></header>
      {remaining <= 10 && remaining > 0 && <p className="alert" role="status">This session is scheduled to end in {remaining} minute{remaining === 1 ? "" : "s"}. Request a new session if you need another call after this one ends.</p>}
      {remaining === 0 && endsAt && <p className="alert" role="status">The session time has ended. Request a new video session to meet again.</p>}
      {error && <p className="alert error" role="alert">{error}</p>}
      <div className="guxpo-video-grid" data-track-revision={version}>
        {participants.length ? participants.flatMap((participant) => {
          const pubs = [...participant.trackPublications.values()];
          const local = participant.identity === room?.localParticipant.identity;
          const camera = pubs.find((pub) => pub.source === Track.Source.Camera)?.track;
          const screen = pubs.find((pub) => pub.source === Track.Source.ScreenShare)?.track;
          const tracks = [];
          if (camera) tracks.push(<VideoTile key={`${participant.identity}-camera`} participant={participant} source={Track.Source.Camera} label={local ? "You" : participant.name || "Participant"} local={local} />);
          if (screen) tracks.push(<VideoTile key={`${participant.identity}-screen`} participant={participant} source={Track.Source.ScreenShare} label={local ? "You" : participant.name || "Participant"} local={local} />);
          if (!camera && !screen) tracks.push(<div className="guxpo-video-placeholder" key={`${participant.identity}-waiting`}><span>{(participant.name || "G").slice(0,1).toUpperCase()}</span><strong>{participant.identity === room?.localParticipant.identity ? "You" : participant.name || "Participant"}</strong><small>Camera is off</small></div>);
          if (!local) tracks.push(<RemoteAudio key={`${participant.identity}-audio`} participant={participant} local={false} />);
          return tracks;
        }) : <div className="guxpo-video-placeholder"><span>G</span><strong>Waiting for participants</strong><small>Your private room is ready. The other participant will appear when they join.</small></div>}
      </div>
      {room?.remoteParticipants.size === 0 && connected && <p className="guxpo-waiting" role="status">You are in the waiting room. Your counsellor or student has not joined yet.</p>}
      {!ended && <div className="guxpo-video-controls">
        <button className={`button secondary ${micOn ? "" : "muted"}`} type="button" onClick={() => void toggleMic()}>{micOn ? "Mute microphone" : "Turn microphone on"}</button>
        <button className={`button secondary ${cameraOn ? "" : "muted"}`} type="button" onClick={() => void toggleCamera()}>{cameraOn ? "Turn camera off" : "Turn camera on"}</button>
        <button className="button secondary" type="button" onClick={() => void toggleShare()}>{shareOn ? "Stop sharing" : "Share screen"}</button>
        {role === "counsellor" && <button className="button secondary" type="button" onClick={() => void extend()} disabled={extending}>{extending ? "Extending…" : "Extend by 15 minutes"}</button>}
        {role === "counsellor" && <button className="button danger" type="button" onClick={() => void endForEveryone()} disabled={ending}>{ending ? "Ending…" : "End meeting for everyone"}</button>}
        <button className="button danger" type="button" onClick={() => room?.disconnect()}>Leave meeting</button>
      </div>}
      {ended && <div className="alert success" role="status"><strong>Session ended</strong><p>This session has ended permanently. To meet again, the student must request a new video session.</p>{role === "student" && <Link className="button" href={newSessionHref}>Request a new video session</Link>}<Link className="button secondary" href={role === "student" ? "/student/dashboard/counselling" : "/dashboard"}>View my dashboard</Link></div>}
      <p className="form-note">Microphone and camera start off. Allow browser access when you turn them on. GUXPO does not record this call.</p>
    </section>
  );
}
