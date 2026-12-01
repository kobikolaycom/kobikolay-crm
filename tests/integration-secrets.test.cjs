const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { encryptionKey, encryptSecret, decryptSecret, isSecret } = require("../src/lib/integrations/crypto.cjs");
const previous = process.env.INTEGRATIONS_ENCRYPTION_KEY;
before(() => { process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64"); });
after(() => {
  if (previous === undefined) delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
  else process.env.INTEGRATIONS_ENCRYPTION_KEY = previous;
});
test("secrets are independently encrypted, authenticated, and bound to their account or integration", () => {
  const a = encryptSecret("fixture-only", "smtp.a");
  const b = encryptSecret("fixture-only", "smtp.a");
  assert.notEqual(a, b);
  assert(!a.includes("fixture-only"));
  assert.equal(decryptSecret(a, "smtp.a"), "fixture-only");
  assert.throws(() => decryptSecret(a, "smtp.b"));
  const [v,iv,tag] = a.split(":");
  assert.throws(() => decryptSecret([v,iv,tag,Buffer.from("changed").toString("base64")].join(":"), "smtp.a"));
  assert.throws(() => decryptSecret("plaintext", "smtp.a"));
});
test("credentials for all existing API connections use authenticated encryption", () => {
  for (const [category, keys] of Object.entries({ whatsapp: ["token","webhookSecret"], meta: ["pageToken","appSecret","webhookVerifyToken"], meta_capi: ["accessToken"], google_places:["apiKey"] })) {
    for (const key of keys) assert.equal(isSecret(category, key), true);
  }
  assert.equal(isSecret("meta", "igAccountId"), false);
});
test("missing and malformed keys fail closed", () => {
  const saved = process.env.INTEGRATIONS_ENCRYPTION_KEY;
  try {
    for (const bad of ["", "not-a-key", randomBytes(16).toString("base64")]) {
      process.env.INTEGRATIONS_ENCRYPTION_KEY = bad;
      assert.throws(() => encryptionKey());
    }
  } finally { process.env.INTEGRATIONS_ENCRYPTION_KEY = saved; }
});
