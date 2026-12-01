// Opt-in release smoke test. One small, read-only public OpenStreetMap query.
// No database, Google API key, website enrichment, imports or mail sending.
const assert=require("node:assert/strict");
const {searchOpenPlaces}=require("../src/services/discovery/open-places.ts");

async function main(){
  const search={country:"TR",province:"Ankara",district:"Çankaya",neighborhood:"",query:"hastane",limit:5};
  const started=Date.now();
  const rows=await searchOpenPlaces(search,false);
  assert.ok(rows.length>0&&rows.length<=search.limit,"Live Ankara/Çankaya hospital query must return between 1 and 5 actual records.");
  assert.ok(rows.every(row=>row.provider==="openstreetmap"&&row.province===search.province&&row.district===search.district&&row.companyName&&row.websiteState!=="pending"));
  assert.equal(new Set(rows.map(row=>row.sourceId)).size,rows.length);
  console.log(`[discovery-live-check] PASS Ankara / Çankaya / hastane: ${rows.length} record(s), ${Date.now()-started} ms; no CRM writes.`);
}

main().catch(error=>{console.error("[discovery-live-check] FAIL:",error instanceof Error?error.message:"Provider error");process.exitCode=1;});
