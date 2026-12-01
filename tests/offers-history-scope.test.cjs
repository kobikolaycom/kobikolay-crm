const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("limited sellers keep single-firm offers and cannot receive mixed historical audiences", async () => {
  const whereSeen = [];
  const stale = Array.from({ length: 100 }, (_, i) => ({ id: "old-" + i, agencyId: "A1", agencyIds: ["A1","B1"] }));
  const good = [{ id: "single", agencyId: "A1", agencyIds: [] }, { id: "mirror", agencyId: "A1", agencyIds: ["A1"] }];
  const { OfferHubService } = load("services/OfferHubService.ts", {
    "@/lib/prisma": { default: { offer: { findMany: async query => {
      whereSeen.push(query.where);
      return query.cursor ? good : stale;
    } } } },
  });
  const rows = await OfferHubService.getHubEntries({allowedTypes:["OFFER"], categoryIds:["A"]});
  assert.deepEqual(rows, good);
  assert.equal(whereSeen.length,2);
  for (const where of whereSeen) {
    assert.deepEqual(where.type.in, ["OFFER"]);
    assert.equal(where.AND.isMassOperation, false);
    assert.deepEqual(where.AND.agency.categoryId.in, ["A"]);
  }
});
