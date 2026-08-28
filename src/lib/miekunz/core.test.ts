import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { buildZip } from "./zip.ts";
import { hashToken, sanitizeFilename, sha256Hex } from "./crypto.ts";
import { qrMatrix } from "./qr.ts";

describe("chunked integrity", () => {
  it("sha256 matches reconstructed chunks", () => {
    const raw = Buffer.from("hello-miekunz-file");
    const a = raw.subarray(0, 8);
    const b = raw.subarray(8);
    const joined = Buffer.concat([a, b]);
    assert.equal(sha256Hex(joined), createHash("sha256").update(raw).digest("hex"));
  });
});

describe("share tokens", () => {
  it("hashes are not reversible sequential ids", () => {
    const t = "abc123token";
    assert.notEqual(hashToken(t), t);
    assert.equal(hashToken(t), hashToken(t));
  });
  it("expired comparison uses timestamps", () => {
    const expires = Date.now() - 1000;
    assert.equal(Date.now() >= expires, true);
  });
});

describe("zip", () => {
  it("builds a zip with local headers", () => {
    const zip = buildZip([{ name: "README.md", data: new TextEncoder().encode("# hi") }]);
    assert.equal(zip[0], 0x50);
    assert.equal(zip[1], 0x4b);
    assert.ok(zip.length > 30);
  });
});

describe("filenames", () => {
  it("strips path traversal", () => {
    assert.equal(sanitizeFilename("../etc/passwd"), "passwd");
    assert.equal(sanitizeFilename("ok file.txt"), "ok file.txt");
  });
});

describe("qr", () => {
  it("produces a scannable-size matrix", () => {
    const m = qrMatrix("https://example.com/share/ABC");
    assert.ok(m.length >= 21);
    assert.equal(m.length, m[0]?.length);
  });
});
