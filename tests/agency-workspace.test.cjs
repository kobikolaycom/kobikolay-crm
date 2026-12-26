const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
function load(name,deps={}){
  const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"../src/lib",name),"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText;
  const out={exports:{}};
  new Function("module","exports","require",code)(out,out.exports,key=>deps[key]||require(key));
  return out.exports;
}
const list=load("agency-list-params.ts");
const prefs=load("agency-workspace-preferences.ts",{"@/lib/agency-list-params":list});
test("dashboard focus filters survive list and selection scope validation without broadening an unknown filter",()=>{
  for(const focus of Object.keys(list.agencyFocusLabels)){
    const query=new URLSearchParams({categoryId:"A",focus});
    const parsed=list.parseAgencyListParams(query,"A");
    assert.equal(parsed.focus,focus);
    assert.equal(list.validateAgencyScope(parsed),null);
    assert.notEqual(list.selectionFingerprint(query),list.selectionFingerprint(new URLSearchParams({categoryId:"A"})));
  }
  const invalid=list.parseAgencyListParams(new URLSearchParams("focus=unknown"),"A");
  assert.equal(list.validateAgencyScope(invalid),"Geçersiz öncelik filtresi.");
});
test("selection scope is independent of pagination, ordering and working view, but not of category or filters",()=>{
  const baseline=new URLSearchParams("categoryId=A&search=Şeker&province=İstanbul&page=1&view=general");
  const other=new URLSearchParams("categoryId=A&search=Şeker&province=İstanbul&page=2&view=sales&sortBy=stage&sortOrder=desc");
  assert.equal(list.selectionFingerprint(baseline),list.selectionFingerprint(other));
  other.set("categoryId","B");assert.notEqual(list.selectionFingerprint(baseline),list.selectionFingerprint(other));
  other.set("categoryId","A");other.set("province","Ankara");assert.notEqual(list.selectionFingerprint(baseline),list.selectionFingerprint(other));
});
test("A category is required for all filters; date ranges reject invalid and reversed days",()=>{
  const all=list.parseAgencyListParams(new URLSearchParams("salesStage=NEW"),"all");
  assert.match(list.validateAgencyScope(all),/tek bir kategori/);
  assert.match(list.validateAgencyScope(list.parseAgencyListParams(new URLSearchParams("sector=Sağlık"),"all")),/tek bir kategori/);
  assert.ok(list.getAgencyDateError("2026-02-30",""));
  assert.ok(list.getAgencyDateError("2026-12-02","2026-12-01"));
  assert.equal(list.getAgencyDateError("2026-12-01","2026-12-01"),null);
});
test("user column preferences retain pinned business, active order and discard a legacy aggregate view",()=>{
  const p=prefs.normalizeAgencyPreferences({density:"compact",columns:{general:["sector","business","sector","missing"]},allColumns:{sales:["stage","phone","representative","sector"]},savedViews:[{id:"old",name:"Eski",query:"categoryId=all"},{id:"f",name:"  Görünüm  ",query:"categoryId=A"}]});
  assert.equal(p.density,"compact");
  assert.deepEqual(p.columns.general,["business","sector"]);
  assert.equal(p.savedViews.length,1);
  assert.equal(p.savedViews[0].name,"Görünüm");
});


test("demo follow-up filter and click-date sorting preserve category scope",()=>{
  const query=new URLSearchParams("categoryId=A&view=mailing&mailInteraction=demo_clicked&sortBy=demoClickDate&sortOrder=desc");
  const parsed=list.parseAgencyListParams(query,"A");
  assert.equal(parsed.mailInteraction,"demo_clicked");
  assert.equal(parsed.sortBy,"demoClickDate");
  assert.notEqual(list.selectionFingerprint(query),list.selectionFingerprint(new URLSearchParams("categoryId=A")));
  assert.ok(prefs.defaultColumns.mailing.includes("demoClicked"));
});
