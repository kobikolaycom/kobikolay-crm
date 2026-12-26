// When the current live revision already supports the authenticated recovery
// route, it can resume scheduling inside its own production runtime. Never
// include credentials in a URL or the deployment logs.
async function recover(env, request=fetch) {
  if (env.VERCEL_ENV!=="production" || env.VERCEL_GIT_COMMIT_REF!=="main") return;
  const scheduled = /\[recover-intro:(\d{13})\]/.exec(env.VERCEL_GIT_COMMIT_MESSAGE || "");
  if (!scheduled) return;
  const age = Date.now()-Number(scheduled[1]);
  if (age < 0 || age > 30*60000) return;
  if (!env.CRON_SECRET || env.CRM_BULK_RELEASE!=="approved-v1") throw Error("Scheduling is not configured");
  if (env.VERCEL_PROJECT_PRODUCTION_URL && env.VERCEL_PROJECT_PRODUCTION_URL!=="kobikolay-crm.vercel.app")
    throw Error("Unexpected CRM production origin");
  const result=await request("https://kobikolay-crm.vercel.app/api/bulk/recover?scope=intro", {
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(55000),
    headers:{Authorization:"Bearer "+env.CRON_SECRET},
  });
  if (result.status!==204) throw Error("Scheduler could not be reached");
}
module.exports = {recover};
if(require.main===module) recover(process.env).catch(()=>{console.error("Introduction recovery was not confirmed.");process.exitCode=1;});