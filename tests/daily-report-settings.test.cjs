const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

const revision = "2026-12-01T08:00:00.000Z";

function fixture({ access, stored = null, admins = [], queueAvailable = true } = {}) {
  const writes = [];
  const sends = [];
  let schedules = 0;
  let adminQueries = 0;
  const settings = load("services/daily-report-settings.ts", {
    "@/lib/prisma": { default: {
      $transaction: operations => Promise.all(operations),
      systemSetting: {
        findUnique: async query => {
          assert.deepEqual(query, { where: { category_key: { category: "reports", key: "dailyAdminDelivery" } },
            select: { value: true, updatedAt: true } });
          return stored === null ? null : { value: stored, updatedAt: new Date(revision) };
        },
        createMany: async ({ data, skipDuplicates }) => {
          assert.equal(data.category, "reports");
          assert.equal(data.key, "dailyAdminDelivery");
          assert.ok(skipDuplicates);
          if (stored === null) { stored = data.value; writes.push(JSON.parse(stored)); }
        },
        updateMany: async ({ where, data }) => {
          assert.deepEqual(where, { category: "reports", key: "dailyAdminDelivery", value: { not: data.value } });
          if (stored !== data.value) { stored = data.value; writes.push(JSON.parse(stored)); }
        },
      },
      user: { findMany: async query => {
        adminQueries++;
        assert.deepEqual(query, { where: { isActive: true, role: { name: "Super Admin" } }, select: { email: true }, take: 2 });
        return admins.map(email => ({ email }));
      } },
    } },
  });
  const actions = load("app/(authenticated)/settings/daily-report-actions.ts", {
    "next/cache": { revalidatePath() {} },
    "@/lib/report-access": { getReportAccess: async () => access },
    "@/services/daily-report-settings": settings,
    "@/services/daily-report-delivery": {
      sendDailyReportTest: async (...args) => {
        assert.deepEqual(args, []);
        sends.push((await settings.getDailyReportSettings()).email);
        return { success: true };
      },
      scheduleDailyReports: async () => {
        schedules++;
        if (!queueAvailable) throw Error("fixture");
      },
    },
  });
  return { settings, actions, writes, sends, schedules: () => schedules, adminQueries: () => adminQueries };
}

const globalAdmin = { isAdmin: true, allCategories: true };
const explicit = { email: "yonetim@example.invalid", time: "01:15" };
const defaultSettings = { email: "", time: "00:00" };

test("only a single active Super Admin is inferred if no daily report settings exist", async () => {
  for (const admins of [[], ["a@example.invalid", "b@example.invalid"]]) {
    assert.deepEqual(await fixture({ admins }).settings.getDailyReportSettings(), defaultSettings);
  }
  const single = fixture({ admins: ["one@example.invalid"] });
  assert.deepEqual(await single.settings.getDailyReportSettings(), { email: "one@example.invalid", time: "00:00" });
  assert.equal(single.adminQueries(), 1);
  for (const stored of ["invalid", '{"email":"two,recipients","time":"23:59"}']) {
    const bad = fixture({ admins: ["one@example.invalid"], stored });
    assert.deepEqual(await bad.settings.getDailyReportSettings(), defaultSettings);
    assert.equal(bad.adminQueries(), 0);
  }
});

test("queue plans use the configuration row timestamp while the admin form keeps only email and time", async () => {
  const fallback = fixture({ admins: ["one@example.invalid"] });
  assert.deepEqual(await fallback.settings.getDailyReportPlan(), { email: "one@example.invalid", time: "00:00", revision: null });
  const configured = fixture({ stored: JSON.stringify(explicit) });
  assert.deepEqual(await configured.settings.getDailyReportPlan(), { ...explicit, revision });
  assert.deepEqual(await configured.settings.getDailyReportSettings(), explicit);
  await configured.settings.storeDailyReportSettings(explicit);
  assert.deepEqual(configured.writes, []);
  await configured.settings.storeDailyReportSettings({ ...explicit, time: "07:30" });
  assert.deepEqual(configured.writes, [{ ...explicit, time: "07:30" }]);
  const invalid = fixture({ stored: "invalid" });
  assert.deepEqual(await invalid.settings.getDailyReportPlan(), { ...defaultSettings, revision });
});

test("daily settings and sending require a current administrator with all-category access", async () => {
  for (const access of [null, { isAdmin: false, allCategories: true }, { isAdmin: true, allCategories: false }]) {
    const { actions, writes, sends, schedules, adminQueries } = fixture({ access });
    assert.equal(await actions.getDailyReportSettingsForAdmin(), null);
    assert.ok((await actions.saveDailyReportSettingsAction(explicit)).error);
    assert.equal((await actions.sendDailyReportTestAction()).success, false);
    assert.deepEqual(writes, []);
    assert.deepEqual(sends, []);
    assert.equal(schedules(), 0);
    assert.equal(adminQueries(), 0);
  }
});

test("only one valid email and one Istanbul clock time can be stored and tested", async () => {
  const f = fixture({ access: globalAdmin });
  for (const input of [null, { ...explicit, email: "a@example.invalid,b@example.invalid" },
    { ...explicit, email: "incorrect address" },
    { ...explicit, time: "24:00" }, { ...explicit, time: "1:15" }, { ...explicit, time: "02:60" }]) {
    assert.ok((await f.actions.saveDailyReportSettingsAction(input)).error);
  }
  await assert.rejects(f.settings.storeDailyReportSettings({ ...explicit, time: "24:00" }));
  assert.deepEqual(f.writes, []);
  assert.equal(f.schedules(), 0);
  assert.deepEqual((await f.actions.saveDailyReportSettingsAction({ ...explicit, email: "  " + explicit.email + "  " })).saved, explicit);
  assert.deepEqual(f.writes, [explicit]);
  assert.equal(f.schedules(), 1);
  assert.deepEqual(await f.actions.getDailyReportSettingsForAdmin(), explicit);
  assert.equal((await f.actions.sendDailyReportTestAction("someone-else@example.invalid")).success, true);
  assert.deepEqual(f.sends, [explicit.email]);
});

test("a scheduler outage preserves valid settings and reports a retryable scheduling error", async () => {
  const f = fixture({ access: globalAdmin, queueAvailable: false });
  const result = await f.actions.saveDailyReportSettingsAction(explicit);
  assert.deepEqual(result.saved, explicit);
  assert.match(result.error, /planlanamadı/);
  assert.deepEqual(f.writes, [explicit]);
  assert.deepEqual(f.sends, []);
});
