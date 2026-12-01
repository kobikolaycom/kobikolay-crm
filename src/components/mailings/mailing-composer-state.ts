import type { MailingProgress } from "@/services/MailingService";

export type MailingContext={
  releaseReason:string|null;
  category:{id:string;name:string;firmCount:number};
  accounts:{id:string;name:string;fromEmail:string;updatedAt:string}[];
  templates:{id:string;name:string;content:string;subject:string|null;isDefault:boolean;updatedAt:string}[];
  run:MailingProgress|null;
};
export type MailingPreview={
  enabled:boolean;
  limitReached:boolean;
  today:number;
  backlog:number;
  schedule:{date:string;count:number}[];
  warnings:{name:string;reason:string}[];
  signature:string;
  categoryName:string;
  templateName:string;
  senderLabel:string;
  selectedCount:number;
  validEmailCount:number;
  recipientCount:number;
  warningCount:number;
  recipients:{id:string;companyName:string;email:string}[];
};
export type MailingConfiguration={
  scope:string;
  context:MailingContext;
  revision:string;
  templateId:string;
  accountIds:string[];
};

export function configurationRevision(context:MailingContext){
  return JSON.stringify([
    context.category,
    context.releaseReason,
    context.templates.map(t=>[t.id,t.name,t.updatedAt,t.isDefault]),
    context.accounts.map(a=>[a.id,a.name,a.fromEmail,a.updatedAt]),
  ]);
}

// Keep explicit selections on refresh; a newly available sole choice can be
// selected automatically. Repeated reads must not reselect a cleared account.
export function reconcileMailingConfiguration(previous:MailingConfiguration|null,scope:string,context:MailingContext):MailingConfiguration{
  const current=previous?.scope===scope?previous:null;
  const oldTemplates=current?.context.templates.map(t=>t.id)||[];
  const oldAccounts=current?.context.accounts.map(a=>a.id)||[];
  const templateChanged=JSON.stringify(oldTemplates)!==JSON.stringify(context.templates.map(t=>t.id));
  const accountChanged=JSON.stringify(oldAccounts)!==JSON.stringify(context.accounts.map(a=>a.id));
  let templateId=context.templates.some(t=>t.id===current?.templateId)?current!.templateId:"";
  let accountIds=context.accounts.filter(a=>current?.accountIds.includes(a.id)).map(a=>a.id);
  if(!templateId&&context.templates.length===1&&(!current||templateChanged))templateId=context.templates[0].id;
  if(!accountIds.length&&context.accounts.length===1&&(!current||accountChanged))accountIds=[context.accounts[0].id];
  return {scope,context,revision:configurationRevision(context),templateId,accountIds};
}

export function mailingPreviewReason(config:MailingConfiguration|null,hasSelection:boolean,loadError:string){
  if(loadError)return "Mailing bilgileri doğrulanamadı. Bilgileri yeniden yükleyin.";
  if(!config)return "Mailing bilgileri yükleniyor.";
  if(!config.context.category.firmCount)return "Bu kategoride henüz işletme bulunmuyor.";
  if(!hasSelection)return "Önce gönderim yapılacak işletmeleri seçin.";
  if(!config.templateId&&!config.accountIds.length)return "Devam etmek için bir e-posta şablonu ve aktif gönderici hesabı seçin.";
  if(!config.templateId)return "Devam etmek için bu kategoriye ait bir e-posta şablonu seçin.";
  if(!config.accountIds.length)return "Devam etmek için en az bir aktif gönderici hesabı seçin.";
  return "";
}
export function mailingConfirmReason(previewReason:string,preview:MailingPreview|null){
  if(previewReason)return previewReason;
  if(!preview)return "Gönderimden önce alıcıları önizleyin.";
  if(!preview.recipientCount)return "Gönderime uygun alıcı bulunamadı. Alıcı önizlemesindeki gerekçeleri kontrol edin.";
  if(!preview.enabled)return "Toplu gönderim güvenlik nedeniyle duraklatıldı. Mailing denetiminden durumunu kontrol edin.";
  return "";
}
export const mailingNumber=(number:number)=>number.toLocaleString("tr-TR");
