import prisma from "@/lib/prisma";
import { wakeWorker } from "@/lib/bulk/wake";
import { introductionWindow } from "@/lib/bulk/agency-hours";
import { productionReleased } from "./BulkMailing";
import { workOne } from "./BulkWorker";
import { introductionPlan } from "./AgencyIntroduction";

// Enqueue from the authenticated morning cron on an active deployment.
export async function scheduleIntroduction(now = new Date()) {
  if (process.env.VERCEL_ENV!=="production" || !productionReleased()) return;
  const plan=await introductionPlan(prisma);
  if (!plan) return;
  const window=introductionWindow(now,plan.first,plan.last,plan.daily1020);
  if (!window || (await prisma.bulkPolicy.findUniqueOrThrow({where:{id:1}})).paused) return;
  const delay=Math.max(0,Math.ceil((window.start-Number(now))/1000));
  if (+now+delay*1000>=window.end) return;
  await wakeWorker(delay,true);
  const category="bulk_automation",key="intro_wakeup";
  const value=JSON.stringify({source:"cron",date:window.date,delay,requestedAt:now.toISOString()});
  await prisma.systemSetting.upsert({
    where:{category_key:{category,key}},create:{category,key,value},update:{value},
  });
}


// Keep a small operational receipt. No recipient, message or SMTP data.
async function recordTick(source: string, state: string, delay: number | null) {
  const value = JSON.stringify({source,state,delay,at:new Date().toISOString()});
  const category="bulk_automation",key="intro_tick";
  await prisma.systemSetting.upsert({
    where:{category_key:{category,key}},create:{category,key,value},update:{value},
  });
}

export async function runIntroductionTick(source: "queue" | "recovery") {
  if (process.env.VERCEL_ENV!=="production" || !productionReleased()) return;
  if (source==="recovery") {
    const plan=await introductionPlan(prisma);
    if (!plan) return;
    const now=new Date();
    const window=introductionWindow(now,plan.first,plan.last,plan.daily1020);
    if (!window || +now<window.start) return;
    // Do not start an extra chain while an ordinary wakeup or group break is due.
    const last=await prisma.systemSetting.findUnique({
      where:{category_key:{category:"bulk_automation",key:"intro_tick"}},select:{value:true},
    });
    if (last) {
      const tick=JSON.parse(last.value);
      if (+now < Date.parse(tick.at)+(Number(tick.delay || 0)+120)*1000) return;
    }
  }
  await recordTick(source,"checking",null);
  const delay=await workOne(undefined,undefined,true);
  if (delay!==null) await wakeWorker(delay,true);
  await recordTick(source,delay===null?"idle":"scheduled",delay);
}
