// A recent, explicit production recovery can prime one approved delivery.
// The deployment accepting the next callback must already be live.
async function recover(env, start=prime) {
  if (env.VERCEL_ENV!=="production" || env.VERCEL_GIT_COMMIT_REF!=="main" ||
      env.CRM_BULK_RELEASE!=="approved-v1") return;
  const match=/\[recover-intro:(\d{13}):(dpl_[a-zA-Z0-9]{16,60})\]/.exec(env.VERCEL_GIT_COMMIT_MESSAGE || "");
  if (!match) return;
  const age=Date.now()-Number(match[1]);
  if (age<0 || age>30*60000) return;
  return start(match[1],match[2]);
}

async function prime(revision,deploymentId) {
  const db=require("../src/lib/prisma").default;
  const { workOne }=require("../src/services/BulkWorker");
  const { introductionPlan }=require("../src/services/AgencyIntroduction");
  const { introductionWindow }=require("../src/lib/bulk/agency-hours");
  const { QueueClient }=require("@vercel/queue");
  const plan=await introductionPlan(db);
  if (!plan) return;
  const now=new Date();
  const window=introductionWindow(now,plan.first,plan.last);
  if (!window || +now<window.start) return;
  const category="bulk_automation",key="intro_recovery_"+revision;
  const receipt=(state,delay=null)=>JSON.stringify({state,at:new Date().toISOString(),delay});
  const claim=await db.systemSetting.createMany({
    data:[{category,key,value:receipt("checking")}],skipDuplicates:true,
  });
  if (!claim.count) return;
  const record=(state,delay)=>db.systemSetting.update({
    where:{category_key:{category,key}},data:{value:receipt(state,delay)},
  });
  let delay;
  try {
    // The regular worker owns the lock, clock, caps, recipient checks and SMTP journal.
    delay=await workOne(undefined,undefined,true);
  } catch (err) {
    await record("worker-error",null);
    throw err;
  }
  if (delay===null) return record("idle",null);
  await record("reserved",delay);
  try {
    const queue=new QueueClient({deploymentId});
    await queue.send("crm-bulk-dispatch",{version:1,automatic:true},{
      delaySeconds:Math.max(1,Math.ceil(delay)),retentionSeconds:604800,
    });
    await record("scheduled",delay);
  } catch {
    await record("queue-error",delay);
  }
}
module.exports={recover};
if(require.main===module) recover(process.env)
  .catch(()=>{console.error("Check the introduction recovery receipt.");process.exitCode=1;})
  .finally(()=>require("../src/lib/prisma").default.$disconnect());
