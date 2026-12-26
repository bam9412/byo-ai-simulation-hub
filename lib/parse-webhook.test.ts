import test from "node:test";
import assert from "node:assert/strict";
import { parseWebhookInput } from "./config";

test("parseWebhookInput: valid payload", () => {
  const res = parseWebhookInput({ url: "https://example.com", key: "secret-key-123" });
  assert.equal(res.ok, true);
});

test("parseWebhookInput: missing url or key fails", () => {
  const res = parseWebhookInput({ key: "secret-key-123" });
  assert.equal(res.ok, false);
});
