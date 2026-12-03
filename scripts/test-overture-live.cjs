// Explicit, bounded read-only integration check. No database, credentials,
// external website scans, Google requests or mail sending.
const assert = require("node:assert/strict");
const { searchOverturePlaces, OVERTURE_RELEASE } = require("../src/services/discovery/overture-places.ts");
const { openDiscoveryRecordSchema } = require("../src/lib/discovery-data.ts");

async function main(){
  for(const [province,district,query] of [["İstanbul","Beşiktaş","otel"],["İstanbul","Beşiktaş","oto galeri"],["Ankara","Çankaya","diş hekimleri"]]){
    const start=Date.now(),limit=20;
    const rows=await searchOverturePlaces({country:"TR",province,district,neighborhood:"",query,limit},false);
    assert.ok(rows.length>0&&rows.length<=limit, `${province}/${district}/${query} returned no valid records`);
    assert.equal(new Set(rows.map(row=>row.sourceId)).size,rows.length);
    assert.ok(rows.every(row=>openDiscoveryRecordSchema.safeParse(row).success&&row.provider==="overture"&&row.province===province&&row.district===district));
    assert.ok(rows.some(row=>row.phone||row.email),"Expected public business contact coverage");
    console.log(JSON.stringify({release:OVERTURE_RELEASE,province,district,query,count:rows.length,address:rows.filter(r=>r.address).length,phone:rows.filter(r=>r.phone).length,website:rows.filter(r=>r.website).length,email:rows.filter(r=>r.email).length,instagram:rows.filter(r=>r.instagramUrl).length,elapsedMs:Date.now()-start}));
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
