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
    bulkJob: { findFirst: async ({where}) => where.id === "fixture-job" && where.agencyId === "fixture" ? { email: "old@example.invalid" } : null },
    bulkSuppression: { createMany: async ({ data, skipDuplicates }) => {
      if (suppressionFails) throw Error("fixture");
      assert.ok(skipDuplicates);
      data.forEach(({ email }) => addresses.add(email));
    } },
  };
  const prisma = {
    agency: { findUnique: async () => ({ id: "fixture", authorizedPerson: null, companyName:"Fixture", isUnsubscribed:blocked }) },
    bulkJob: tx.bulkJob,
    bulkSuppression: { findUnique: async ({where}) => addresses.has(where.email) ? {email:where.email}:null },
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
  const { GET, POST } = load("app/api/unsubscribe/route.ts", { "@/lib/prisma": { default: prisma } });
  const urlFor = jobId => "https://example.invalid/api/unsubscribe?token=fixture-token&jobId="+jobId;
  return {
    post: confirm => POST(new Request("http://localhost/api/unsubscribe", {
      method: "POST", body: JSON.stringify({ token: "fixture-token", confirm }),
    })),
    get: jobId => GET(new Request(urlFor(jobId))),
    oneClick: (jobId, confirm = "One-Click") => POST(new Request(urlFor(jobId), {
      method:"POST", body:new URLSearchParams({"List-Unsubscribe":confirm}),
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

test("one-click opt-out applies to the original delivered address, is idempotent and GET is read-only", async () => {
  const crm = fixture();
  const read = await crm.get("fixture-job");
  assert.equal(read.status,200);
  assert.equal((await read.json()).isUnsubscribed,false);
  assert.equal(read.headers.get("cache-control"),"private, no-store");
  assert.equal(crm.state().blocked,false);
  assert.equal((await crm.oneClick("fixture-job","not-confirmed")).status,400);
  assert.equal((await crm.oneClick("other-job")).status,404);
  assert.equal(crm.state().blocked,false);
  assert.equal((await crm.oneClick("fixture-job")).status,200);
  assert.equal((await crm.oneClick("fixture-job")).status,200);
  assert.deepEqual(crm.state(),{blocked:true,notes:1,addresses:["test@example.invalid","old@example.invalid"]});
  assert.equal((await (await crm.get("fixture-job")).json()).isUnsubscribed,true);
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
