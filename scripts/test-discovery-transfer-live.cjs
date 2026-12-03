// Bounded, read-only Overture integration: no database, business writes,
// website crawling, Google requests or mail. Imported IDs below are simulated.
const assert=require("node:assert/strict");
const {searchOverturePlaces}=require("../src/services/discovery/overture-places.ts");
const search={country:"TR",province:"İstanbul",district:"Beşiktaş",neighborhood:"",query:"otel",limit:50};
async function main(){
  const first=await searchOverturePlaces(search,false);assert.equal(first.length,50);
  const transferred=new Set(first.slice(0,35).map(record=>record.sourceId));
  const next=await searchOverturePlaces({...search,limit:30},false,undefined,fetch,{accept:record=>!transferred.has(record.sourceId)});
  assert.equal(next.length,30);assert.ok(next.every(record=>!transferred.has(record.sourceId)));
  assert.ok(first.slice(35).every(record=>next.some(row=>row.sourceId===record.sourceId)));
  const imported=await searchOverturePlaces(search,false,undefined,fetch,{accept:record=>transferred.has(record.sourceId)});
  assert.equal(imported.length,35);
  const otherCategory=await searchOverturePlaces({...search,limit:30},false,undefined,fetch,{accept:()=>true});
  assert.equal(otherCategory[0].sourceId,first[0].sourceId);
  console.log(JSON.stringify({initial:first.length,simulatedImported:transferred.size,next:next.length,queryOnly:next.filter(row=>first.some(old=>old.sourceId===row.sourceId)).length,fromLater:next.filter(row=>!first.some(old=>old.sourceId===row.sourceId)).length,importedView:imported.length,otherCategory:otherCategory.length}));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
