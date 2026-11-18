export type VideoConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";

export type VideoConnectionEvent =
  | "connected"
  | "reconnecting"
  | "reconnected"
  | "disconnected"
  | "failed";

export function videoConnectionStatusForEvent(
  event: VideoConnectionEvent,
): VideoConnectionStatus {
  if (event === "reconnecting") return "reconnecting";
  if (event === "connected" || event === "reconnected") return "connected";
  return "disconnected";
}

export function videoConnectionLabel(
  status: VideoConnectionStatus,
  ended = false,
) {
  if (ended) return "Ended";
  if (status === "connected") return "Connected";
  if (status === "reconnecting") return "Reconnecting";
  if (status === "disconnected") return "Disconnected";
  return "Connecting";
}
