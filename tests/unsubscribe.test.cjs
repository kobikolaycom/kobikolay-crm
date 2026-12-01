const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

function fixture({ noteFails = false, suppressionFails = false } = {}) {
  let blocked = false;
  let notes = 0;
  const addresses = new Set();
  const tx = {
    $queryRaw: async () => [],
    agency: { updateMany: async ({ where }) => {
      assert.equal(where.isUnsubscribed, false);
      const count = blocked ? 0 : 1;
      blocked = true;
      return { count };
    } },
    contact: { findMany: async () => [{ email: " TEST@Example.Invalid " }, { email: null }] },
    bulkSuppression: { createMany: async ({ data, skipDuplicates }) => {
      if (suppressionFails) throw Error("fixture");
      assert.ok(skipDuplicates);
      data.forEach(({ email }) => addresses.add(email));
    } },
  };
  const prisma = {
    agency: { findUnique: async () => ({ id: "fixture", authorizedPerson: null }) },
    $transaction: async callback => {
      const before = blocked;
      try { return await callback(tx); } catch (error) { blocked = before; throw error; }
    },
    conversation: {
      findFirst: async ({ where }) => {
        assert.equal(where.channelType, "MANUAL_NOTE");
        return null;
      },
      create: async ({ data }) => {
        assert.equal(data.messages.create.isInternalNote, true);
        if (noteFails) throw Error("fixture");
        notes++;
      },
    },
  };
  const { POST } = load("app/api/unsubscribe/route.ts", { "@/lib/prisma": { default: prisma } });
  return {
    post: confirm => POST(new Request("http://localhost/api/unsubscribe", {
      method: "POST", body: JSON.stringify({ token: "fixture-token", confirm }),
    })),
    state: () => ({ blocked, notes, addresses: [...addresses] }),
  };
}

test("unsubscribe requires real confirmation and records repeated confirmations only once", async () => {
  const crm = fixture();
  assert.equal((await crm.post("false")).status, 400);
  assert.deepEqual(crm.state(), { blocked: false, notes: 0, addresses: [] });
  assert.equal((await crm.post(true)).status, 200);
  assert.equal((await crm.post(true)).status, 200);
  assert.deepEqual(crm.state(), { blocked: true, notes: 1, addresses: ["test@example.invalid"] });
});

test("a missing optional note does not undo suppression, but failed suppression returns an error", async t => {
  t.mock.method(console, "error", () => {});
  const noNote = fixture({ noteFails: true });
  assert.equal((await noNote.post(true)).status, 200);
  assert.deepEqual(noNote.state(), { blocked: true, notes: 0, addresses: ["test@example.invalid"] });
  const noSuppression = fixture({ suppressionFails: true });
  assert.equal((await noSuppression.post(true)).status, 500);
  assert.deepEqual(noSuppression.state(), { blocked: false, notes: 0, addresses: [] });
});
