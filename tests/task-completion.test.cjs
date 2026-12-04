const test=require("node:test");
const assert=require("node:assert/strict");
const load=require("./helpers/load-module.cjs");
const {completionNoteSchema,completionNoteRequired}=load("lib/task-completion.ts",{});

test("completion note is trimmed and mandatory for every manual completion",()=>{
  for(const invalid of [undefined,null,42,""," \n\t ","a".repeat(8001)])assert.equal(completionNoteSchema.safeParse(invalid).success,false);
  assert.equal(completionNoteSchema.parse("  Müşteriyle görüşüldü.\n"),"Müşteriyle görüşüldü.");
  assert.equal(completionNoteSchema.parse("a".repeat(8000)).length,8000);
  assert.equal(completionNoteSchema.safeParse("").error.issues[0].message,completionNoteRequired);
});
