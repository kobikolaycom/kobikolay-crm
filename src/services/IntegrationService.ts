import { createHash, createHmac, randomUUID } from "node:crypto";
import prisma from "@/lib/prisma";
import { SystemSettingService } from "./SystemSettingService";
import { fields, untested, validate, type ApiIntegration, type Fields, type TestState } from "@/lib/integrations/fields";
import { encryptSecret, isSecret } from "@/lib/integrations/crypto.cjs";
import { checkGooglePlaces } from "@/services/discovery/google-places";

export async function readIntegration(section: ApiIntegration) {
  const rows = await prisma.systemSetting.findMany({ where: { category: section } });
  const values: Fields = {};
  const savedSecrets: string[] = [];
  const raw = Object.fromEntries(rows.map(r => [r.key, r.value]));
  for (const { key } of fields[section]) {
    if (isSecret(section, key)) {
      if (raw[key]) savedSecrets.push(key);
    } else values[key] = raw[key] || "";
  }
  const test: TestState = {
    testStatus: raw.testStatus || untested.testStatus, testedAt: raw.testedAt || null, testError: raw.testError || null,
  };
  return { values, savedSecrets, test, version: rows.map(r => r.updatedAt.toISOString()).sort().at(-1) || "" };
}

async function checkGraph(section: Exclude<ApiIntegration, "google_places">, v: Fields): Promise<TestState> {
  let url = "https://graph.facebook.com/v25.0/";
  let request: RequestInit = { method: "GET" };
  const token = section === "whatsapp" ? v.token : section === "meta" ? v.pageToken : v.accessToken;
  if (section === "whatsapp") url += v.phoneId + "?fields=id,display_phone_number";
  if (section === "meta") {
    if (token.startsWith("IG")) url = "https://graph.instagram.com/v25.0/";
    url += v.igAccountId + "?fields=id,username&appsecret_proof=" + createHmac("sha256", v.appSecret).update(token).digest("hex");
  }
  if (section === "meta_capi") {
    url += v.datasetId;
    if (v.testEventCode) {
      url += "/events";
      request = { method: "POST", body: JSON.stringify({
        test_event_code: v.testEventCode,
        data: [{ event_name: "IntegrationTest", action_source: "system_generated", event_id: randomUUID(),
          event_time: Math.floor(Date.now() / 1000), user_data: { external_id: [createHash("sha256").update("crm-connection-test").digest("hex")] } }],
      }) };
    } else url += "?fields=id";
  }
  const testedAt = new Date().toISOString();
  try {
    if (section === "meta") {
      const app = await fetch("https://graph.facebook.com/v25.0/" + v.appId + "?fields=id", {
        headers: { Authorization: "Bearer " + v.appId + "|" + v.appSecret },
        signal: AbortSignal.timeout(9000), redirect: "error", cache: "no-store",
      });
      if (!app.ok || String((await app.json()).id) !== v.appId) {
        return { testStatus: "error", testedAt, testError: "Meta uygulama kimliği ve sırrı doğrulanamadı (HTTP " + app.status + ")." };
      }
    }
    const res = await fetch(url, {
      ...request, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(9000), cache: "no-store", redirect: "error",
    });
    const body = await res.json();
    const expectedId = section === "whatsapp" ? v.phoneId : section === "meta" ? v.igAccountId : v.datasetId;
    const match = section === "meta_capi" && v.testEventCode ? body.events_received > 0 : String(body.id) === expectedId;
    if (res.ok && match) return { testStatus: "connected", testedAt, testError: null };
    const code = Number(body?.error?.code);
    const reason = res.status === 401 || code === 190 ? "Erişim tokenı reddedildi."
      : res.status === 403 || [10, 200].includes(code) ? "Tokenın bu kaynağa erişim izni yok."
      : res.status === 429 ? "Servisin istek sınırına ulaşıldı."
      : "Servis kaynak kimliğini veya test isteğini doğrulamadı.";
    return { testStatus: "error", testedAt, testError: reason + " (HTTP " + res.status + ")" };
  } catch {
    return { testStatus: "error", testedAt, testError: "Servise erişilemedi veya istek zaman aşımına uğradı." };
  }
}

export async function editIntegration(section: ApiIntegration, input: Fields, version: string, testOnly: boolean) {
  const previous = await readIntegration(section);
  if (previous.version !== version) return { error: "Bu entegrasyon başka bir oturumda değişti. Sayfayı yenileyin." };
  const stored = await SystemSettingService.getByCategory(section);
  const values: Fields = {};
  for (const { key } of fields[section]) {
    const inputValue = typeof input[key] === "string" ? input[key].trim() : "";
    values[key] = isSecret(section, key) && !inputValue ? stored[key] || "" : inputValue;
  }
  const errors = validate(section, values);
  if (Object.keys(errors).length) return { errors };
  const test = section === "google_places" ? await checkGooglePlaces(values.apiKey) : await checkGraph(section, values);
  const changed = fields[section].some(({ key }) => values[key] !== (stored[key] || ""));
  if (testOnly && changed) return { test };
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${"crm-integration:" + section}))`;
    const latest = await tx.systemSetting.findFirst({ where: { category: section }, orderBy: { updatedAt: "desc" } });
    if ((latest?.updatedAt.toISOString() || "") !== version) return { error: "Entegrasyon değişti. Sayfayı yenileyin." };
    const entries: Fields = { testStatus: test.testStatus, testedAt: test.testedAt!, testError: test.testError || "" };
    if (!testOnly) {
      for (const { key } of fields[section]) {
        if (values[key] === (stored[key] || "")) continue;
        entries[key] = values[key] && isSecret(section, key) ? encryptSecret(values[key], section + "." + key) : values[key];
      }
    }
    for (const [key, value] of Object.entries(entries)) {
      await tx.systemSetting.upsert({ where: { category_key: { category: section, key } }, create: { category: section, key, value }, update: { value } });
    }
    return { saved: !testOnly, test };
  });
}
