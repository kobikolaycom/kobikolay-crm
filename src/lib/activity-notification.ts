import { callLabels, turkeyDate } from "./agency-labels";
import { escapeHtml, getBaseUrl } from "./utils";

export type NotificationKind = "TASK_ASSIGNED" | "TASK_COMPLETED" | "CALL_RECORDED";
export const notificationKinds = ["TASK_ASSIGNED", "TASK_COMPLETED", "CALL_RECORDED"] as const;

export function notificationEmail(value: unknown): string|null {
  if(typeof value!=="string")return null;
  const email=value.trim();
  return email.length<=254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ? email : null;
}

export type NotificationContent = {
  kind:NotificationKind; agencyId:string; companyName:string; categoryName:string;
  creatorName:string; assigneeName:string; actorName:string; content:string;
  completionNote?:string|null; callStatus?:string|null; dueDate?:Date|null; occurredAt:Date;
};

export function renderActivityNotification(input:NotificationContent) {
  const {kind}=input;
  const title=kind==="TASK_ASSIGNED"?"Yeni görev atandı":kind==="TASK_COMPLETED"?"Görev tamamlandı":"Görüşme kaydı oluşturuldu";
  const rows:Array<[string,string]>=[["Kategori",input.categoryName],["İşletme",input.companyName]];
  if(kind==="CALL_RECORDED")rows.push(["Personel",input.actorName],["Görüşme sonucu",callLabels[input.callStatus||"unknown"]||"Sonuç kaydedilmedi"]);
  else {
    rows.push(["Görevi atayan",input.creatorName],["Görevin sorumlusu",input.assigneeName]);
    if(kind==="TASK_COMPLETED")rows.push(["Tamamlayan",input.actorName]);
    if(input.dueDate)rows.push(["Görev tarihi",turkeyDate(input.dueDate)]);
  }
  rows.push(["İşlem zamanı (Türkiye)",turkeyDate(input.occurredAt,true)]);
  const description=kind==="CALL_RECORDED"?"Görüşme açıklaması":"Görev açıklaması";
  const sections:Array<[string,string]>=[[description,input.content]];
  if(kind==="TASK_COMPLETED"&&input.completionNote?.trim())sections.push(["Tamamlama notu",input.completionNote]);
  const link=getBaseUrl()+"/agents/"+encodeURIComponent(input.agencyId);
  const subject=(title+" – "+input.companyName).replace(/[\r\n\0]/g," ").slice(0,200);
  const html=`<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;color:#1e293b;border:1px solid #e2e8f0;border-radius:12px;padding:22px"><p style="font-size:12px;color:#64748b;margin:0 0 8px">KobiKolay CRM · İşlem bildirimi</p><h1 style="font-size:22px;color:#0f172a;margin:0 0 16px">${escapeHtml(title)}</h1><table style="width:100%;border-collapse:collapse;font-size:14px">${rows.map(([label,value])=>`<tr><td style="padding:8px 4px;border-bottom:1px solid #e2e8f0;color:#64748b">${escapeHtml(label)}</td><td style="padding:8px 4px;border-bottom:1px solid #e2e8f0;font-weight:600;overflow-wrap:anywhere">${escapeHtml(value)}</td></tr>`).join("")}</table>${sections.map(([label,value])=>`<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin-top:16px"><strong style="font-size:13px;color:#334155">${escapeHtml(label)}</strong><p style="font-size:15px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 0">${escapeHtml(value)}</p></div>`).join("")}<p style="margin:24px 0"><a style="display:inline-block;background:#2563eb;color:white;border-radius:8px;padding:12px 18px;text-decoration:none" href="${escapeHtml(link)}">İşletme kartını aç</a></p><p style="font-size:12px;color:#64748b;margin:0">Otomatik sistem bildirimi · KobiKolay CRM</p></div>`;
  const text=[title,...rows.map(([key,value])=>key+": "+value),...sections.map(([key,value])=>key+":\n"+value),"İşletme kartı: "+link].join("\n\n");
  return {subject,html,text};
}
