import test from "node:test";
import assert from "node:assert/strict";
import { validPushEndpoint } from "../src/lib/push-endpoint";
test("push delivery only contacts known HTTPS push services", () => {
  for (const url of ["https://fcm.googleapis.com/a", "https://web.push.apple.com/a", "https://wns2.notify.windows.com/a", "https://updates.push.services.mozilla.com/a"]) assert.equal(validPushEndpoint(url), true);
  for (const url of ["http://fcm.googleapis.com/a", "https://localhost/a", "https://169.254.169.254/", "https://fcm.googleapis.com.evil.test/a", "https://fcm.googleapis.com:444/a", "https://user@fcm.googleapis.com/a"]) assert.equal(validPushEndpoint(url), false);
});
