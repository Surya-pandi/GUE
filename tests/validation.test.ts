import test from "node:test";
import assert from "node:assert/strict";
import {
  safeRedirect,
  safeExternal,
  tourHosts,
  csvCell,
} from "../src/lib/validation";
import { isSameRequestOrigin } from "../src/lib/request-origin";
test("redirects reject external, protocol-relative and backslash URLs", () => {
  for (const input of [
    "https://evil.test",
    "//evil.test",
    "/\\evil.test",
    "/path\nLocation: bad",
  ])
    assert.equal(safeRedirect(input), "/dashboard");
  assert.equal(
    safeRedirect("/student/dashboard?tab=1"),
    "/student/dashboard?tab=1",
  );
});
test("CSV quotes data and neutralizes spreadsheet formulas", () => {
  assert.equal(csvCell("=CMD()"), '"\'=CMD()"');
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell(" normal"), '" normal"');
  assert.equal(csvCell("\t+2"), '"\'\t+2"');
});

test("tour links accept Maps short links but reject lookalike domains and unsafe URLs", () => {
  assert.equal(
    safeExternal("https://maps.app.goo.gl/example", tourHosts),
    "https://maps.app.goo.gl/example",
  );
  for (const url of [
    "http://maps.app.goo.gl/example",
    "https://maps.app.goo.gl.evil.test/example",
    "https://maps.app.goo.gl@evil.test/example",
  ])
    assert.equal(safeExternal(url, tourHosts), null);
});

test("upload origin validation follows the requested host and rejects cross-origin requests", () => {
  assert.equal(
    isSameRequestOrigin("http://127.0.0.1:3000", "http://127.0.0.1:3000/api/uploads"),
    true,
  );
  assert.equal(
    isSameRequestOrigin("https://evil.test", "https://portal.test/api/uploads"),
    false,
  );
  assert.equal(
    isSameRequestOrigin("https://portal.test/path", "https://portal.test/api/uploads"),
    false,
  );
  assert.equal(isSameRequestOrigin(null, "https://portal.test/api/uploads"), false);
});
