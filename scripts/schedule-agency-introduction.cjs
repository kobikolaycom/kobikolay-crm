// Opt-in production wakeup. The queue worker re-reads the approved plan,
 // the local clock, delivery history, suppression list and caps at dispatch.
const db = require("../src/lib/prisma").default;
const { scheduleIntroduction } = require("../src/services/agency-introduction-schedule");
async function prime() {
  if (process.env.VERCEL_ENV!=="production" || process.env.VERCEL_GIT_COMMIT_REF!=="main") return;
  const queued = await scheduleIntroduction(new Date(), 90);
  if (!queued) return;
  const value=JSON.stringify({...queued,requestedAt:new Date().toISOString()});
  const category="bulk_automation",key="intro_wakeup";
  await db.systemSetting.upsert({where:{category_key:{category,key}},create:{category,key,value},update:{value}});
}
prime().catch(()=>{console.error("Initial campaign scheduling failed"); process.exitCode=1;}).finally(()=>db.$disconnect());
