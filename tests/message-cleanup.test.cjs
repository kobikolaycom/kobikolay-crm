const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

function fixture({ id = "test-user", admin = true, enabled = true, isolated = true, transactionFails = false } = {}) {
  const transactions = [];
  const db = {
    user: { findFirst: async ({ where }) => where.id === id && where.isActive && admin ? { role: { name: "Super Admin" }, isActive: true } : null },
    conversationMessage: { deleteMany: () => "messages" }, conversation: { deleteMany: () => "conversations" },
    $transaction: async operations => {
      transactions.push(operations);
      if (transactionFails) throw Error("Test transaction failure");
      return [{ count: 3 }, { count: 1 }];
    },
  };
  const { POST } = load("app/api/purge/route.ts", {
    "@/auth": { auth: async () => ({ user: { id, role: "Super Admin" } }) }, "@/lib/prisma": { default: db },
    "@/lib/messaging": { messagingEnabled: enabled },
    "@/lib/agency-test-reset": { canResetAgencyTestData: async () => isolated },
  });
  return { transactions, handle: target => POST({ json: async () => ({ target }) }) };
}

test("the obsolete category and whole-CRM cleanup operations are unavailable", async () => {
  const f = fixture();
  for (const target of ["all", "categories", "", null]) assert.equal((await f.handle(target)).status, 400);
  assert.deepEqual(f.transactions, []);
});

test("messaging cleanup requires current administrator access, messaging enabled and isolated test mode", async () => {
  for (const [options, expected] of [[{ id: null }, 401], [{ admin: false }, 403], [{ enabled: false }, 409], [{ isolated: false }, 409]]) {
    const f = fixture(options);
    assert.equal((await f.handle("conversations")).status, expected);
    assert.deepEqual(f.transactions, []);
  }
});

test("message and conversation cleanup use exactly one transaction, with no success on failure", async () => {
  for (const transactionFails of [false, true]) {
    const f = fixture({ transactionFails });
    const output = await f.handle("conversations");
    assert.equal(output.status, transactionFails ? 500 : 200);
    assert.equal((await output.json()).success === true, !transactionFails);
    assert.deepEqual(f.transactions, [["messages", "conversations"]]);
  }
});
