"use client";

import { useEffect, useRef, useState } from "react";

export function VideoDeviceCheck() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const frame = useRef(0);
  const generation = useRef(0);
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);
  const release = () => {
    cancelAnimationFrame(frame.current);
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    void context.current?.close();
    context.current = null;
  };
  useEffect(() => () => { generation.current++; release(); }, []);
  const stop = () => {
    generation.current++;
    release();
    setActive(false);
    setPending(false);
    setLevel(0);
  };
  const start = async () => {
    const attempt = ++generation.current;
    setPending(true);
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Open this page on HTTPS or localhost to check your devices.");
      const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      if (generation.current !== attempt) { media.getTracks().forEach(track => track.stop()); return; }
      stream.current = media;
      if (video.current) video.current.srcObject = media;
      const audio = new AudioContext();
      context.current = audio;
      await audio.resume();
      if (generation.current !== attempt) return;
      const analyser = audio.createAnalyser();
      analyser.fftSize = 256;
      audio.createMediaStreamSource(media).connect(analyser);
      const samples = new Uint8Array(analyser.frequencyBinCount);
      const update = () => {
        analyser.getByteTimeDomainData(samples);
        setLevel(Math.min(100, Math.max(...samples.map(value => Math.abs(value - 128))) * 4));
        frame.current = requestAnimationFrame(update);
      };
      update();
      setActive(true);
    } catch (cause) {
      if (generation.current !== attempt) return;
      release();
      setError(cause instanceof Error && cause.name === "NotAllowedError" ? "Allow camera and microphone access in your browser, then try again." : "Could not access your devices. Check that a camera and microphone are connected and not in use by another app.");
    } finally { if (generation.current === attempt) setPending(false); }
  };
  return <section className="record device-check">
    <h2>Check your camera and microphone</h2>
    <p>This preview stays on your device. It does not join a call or record anything.</p>
    <video ref={video} autoPlay playsInline muted hidden={!active} aria-label="Your camera preview" />
    {active && <label className="field"><span>Speak to test your microphone</span><meter min="0" max="100" value={level} aria-label="Microphone level" /></label>}
    {error && <p role="alert" className="alert error">{error}</p>}
    <button type="button" className="button secondary" disabled={pending} onClick={active ? stop : start}>{pending ? "Opening devices…" : active ? "Stop device check" : "Test camera and microphone"}</button>
  </section>;
}
