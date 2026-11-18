import test from "node:test";
import assert from "node:assert/strict";
import {
  videoConnectionLabel,
  videoConnectionStatusForEvent,
} from "../src/lib/video-connection-state";

test("video room connection events display the correct state", () => {
  assert.equal(videoConnectionLabel("connecting"), "Connecting");
  assert.equal(
    videoConnectionLabel(videoConnectionStatusForEvent("connected")),
    "Connected",
  );
  assert.equal(
    videoConnectionLabel(videoConnectionStatusForEvent("reconnecting")),
    "Reconnecting",
  );
  assert.equal(
    videoConnectionLabel(videoConnectionStatusForEvent("reconnected")),
    "Connected",
  );
  assert.equal(
    videoConnectionLabel(videoConnectionStatusForEvent("disconnected")),
    "Disconnected",
  );
  assert.equal(
    videoConnectionLabel(videoConnectionStatusForEvent("failed")),
    "Disconnected",
  );
  assert.equal(videoConnectionLabel("disconnected", true), "Ended");
});
