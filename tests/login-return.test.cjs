const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const { loginReturnPath } = load("lib/login-return.ts", {});
const origin = "http://127.0.0.1:35488";

test("relative and same-origin login destinations retain the requested category", () => {
  const path = "/agents?categoryId=sample#contacts";
  for (const link of [path, origin + path]) assert.equal(loginReturnPath(link, origin), path);
});

test("empty, login-page and off-site return values open the dashboard", () => {
  for (const link of [null, "", "/", "/login", "https://partner.example.invalid/appointment"]) {
    assert.equal(loginReturnPath(link, origin), "/dashboard");
  }
});
