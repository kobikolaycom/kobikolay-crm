const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("the Next queue route preserves the request and schedules only the returned delay", async () => {
  const request = new Request("http://127.0.0.1/api/bulk/tick", { method: "POST" });
  const wakeups = [];
  let delay = null;
  let data;
  const automatic = [];
  const route = load("app/api/bulk/tick/route.ts", {
    "@vercel/queue": { handleCallback: handle => async input => {
      assert.equal(input, request);
      await handle(data);
      return new Response(null, { status: 204 });
    } },
    "@/services/agency-introduction-schedule": { runIntroductionTick: async source => automatic.push(source) },
    "@/services/BulkWorker": { workOne: async () => delay },
    "@/lib/bulk/wake": { wakeWorker: async value => wakeups.push(value) },
  });
  assert.equal((await route.POST(request)).status, 204);
  assert.deepEqual(wakeups, []);
  delay = 60;
  assert.equal((await route.POST(request)).status, 204);
  assert.deepEqual(wakeups, [60]);
  data={automatic:true};
  await route.POST(request);
  assert.deepEqual(automatic,["queue"]);
  assert.deepEqual(wakeups,[60]);
});
