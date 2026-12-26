import { createRemoteJWKSet, jwtVerify } from "jose";
import { isIntroductionScheduler } from "@/lib/bulk/scheduler-auth";
import { workOne } from "@/services/BulkWorker";
import { productionReleased } from "@/services/BulkMailing";

export const maxDuration=60;
const issuer="https://token.actions.githubusercontent.com";
const audience="urn:kobikolay-crm:production:agency-introduction";
const keys=createRemoteJWKSet(new URL(issuer+"/.well-known/jwks"));

// The scheduler supplies no addresses, content, dates or limits. All selection
// and pacing decisions belong to the same transaction as regular queue ticks.
export async function POST(request:Request) {
  const denied=()=>new Response(null,{status:403});
  if (process.env.VERCEL_ENV!=="production" || !productionReleased()) return denied();
  const bearer=request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ") || bearer.length>8192) return denied();
  try {
    const {payload}=await jwtVerify(bearer.slice(7),keys,{
      issuer,audience,algorithms:["RS256"],maxTokenAge:"90s",
      requiredClaims:["exp","iat","sub","repository_id","workflow_ref","ref"],
    });
    if (!isIntroductionScheduler(payload)) return denied();
  } catch { return denied(); }
  const delay=await workOne(undefined,undefined,true);
  const headers=new Headers({"Cache-Control":"private, no-store"});
  if(delay!==null) headers.set("Retry-After",String(Math.min(600,Math.max(1,delay))));
  return new Response(null,{status:204,headers});
}
