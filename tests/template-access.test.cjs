const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

function fixture(scope = ["A"]) {
  const calls = [];
  const original = { id: "t", categoryId: "B", category: "offer_intro", name: "Other", updatedAt: new Date() };
  const model = {
    findMany: async ({ where }) => { calls.push(where); return []; },
    findUnique: async ({ where }) => {
      calls.push(where);
      return where.categoryId?.in && !where.categoryId.in.includes(original.categoryId) ? null : original;
    },
    delete: () => { throw Error("Silme çalıştırılmamalı"); },
  };
  const tx = { emailTemplate: model, businessCategory: { findUnique: async () => ({id:"A"}) } };
  const db = { ...tx, $transaction: fn => fn(tx) };
  const { EmailTemplateService, templateScope, TemplateValidationError } = load("services/EmailTemplateService.ts", {
    "@/lib/prisma": { default: db }, "@/lib/utils": {},
  });
  return { service: EmailTemplateService, templateScope, TemplateValidationError, calls, scope };
}

test("scoped templates are filtered while still in the database, including CRUD sources", async () => {
  const { service, calls, scope } = fixture();
  await service.list(scope);
  for (const action of ["duplicate", "setDefault", "delete"]) await assert.rejects(service[action]("t", scope), /erişim/);
  await assert.rejects(service.update("t", {categoryId:"A"}, scope), /Şablon bulunamadı/);
  assert.equal(calls.length, 5);
  for (const where of calls) assert.deepEqual(where.categoryId, {in:["A"]});
});

test("an unrestricted manager retains access to unassigned legacy templates for assignment", async () => {
  const { service, calls } = fixture();
  await service.list(undefined);
  assert.equal(calls[0].categoryId, undefined);
});
