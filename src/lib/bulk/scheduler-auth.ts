const repository = "kobikolaycom/kobikolay-crm";
const ref = "refs/heads/main";
export function isIntroductionScheduler(claims: Record<string, unknown>) {
  return claims.repository === repository && claims.repository_id === "1247578400" &&
    claims.repository_owner_id === "270930144" && claims.ref === ref &&
    claims.workflow_ref === repository + "/.github/workflows/agency-introduction.yml@" + ref &&
    ["push","schedule","workflow_dispatch"].includes(String(claims.event_name));
}
