const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const {getBaseUrl,isCrmOrigin,CRM_PREVIOUS_ORIGIN,CRM_CUSTOM_ORIGIN} = load("lib/utils.ts",{});
const {loginReturnPath} = load("lib/login-return.ts",{});

test("configured CRM origin supports both assigned production hosts and retains the old fallback",t=>{
  const keys=["NEXT_PUBLIC_APP_URL","NEXTAUTH_URL","VERCEL_ENV"];
  const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  t.after(()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}});
  delete process.env.NEXTAUTH_URL;
  delete process.env.NEXT_PUBLIC_APP_URL;
  process.env.VERCEL_ENV="production";
  assert.equal(getBaseUrl(),CRM_PREVIOUS_ORIGIN);
  process.env.NEXT_PUBLIC_APP_URL=CRM_CUSTOM_ORIGIN;
  assert.equal(getBaseUrl(),CRM_CUSTOM_ORIGIN);
  assert.ok(isCrmOrigin(CRM_CUSTOM_ORIGIN));
  assert.ok(isCrmOrigin(CRM_PREVIOUS_ORIGIN));
  for(const invalid of ["https://example.invalid","http://vitelygo.com",CRM_CUSTOM_ORIGIN+"/unrelated","http://localhost:3000"]){
    process.env.NEXT_PUBLIC_APP_URL=invalid;
    assert.equal(getBaseUrl(),CRM_PREVIOUS_ORIGIN);
  }
  delete process.env.VERCEL_ENV;
  process.env.NEXT_PUBLIC_APP_URL="http://127.0.0.1:3000";
  assert.equal(getBaseUrl(),"http://127.0.0.1:3000");
});

test("login return paths stay on each original CRM host",()=>{
  const destination="/agents?categoryId=fixture";
  for(const origin of [CRM_CUSTOM_ORIGIN,CRM_PREVIOUS_ORIGIN]){
    assert.equal(loginReturnPath(origin+destination,origin),destination);
    assert.equal(loginReturnPath("https://example.invalid/"+destination,origin),"/dashboard");
  }
});
