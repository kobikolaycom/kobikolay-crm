const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
function load(filename){
  const out={exports:{}};
  new Function("module","exports","require",ts.transpileModule(
    fs.readFileSync(path.join(__dirname,"..",filename),"utf8"),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(out,out.exports,require);
  return out.exports;
}
const {reconcileMailingConfiguration,mailingPreviewReason,mailingConfirmReason,configurationRevision}=load("src/components/mailings/mailing-composer-state.ts");
const loadModule=require("./helpers/load-module.cjs");
const {isValidRecipientEmail,recipientProblem}=loadModule("lib/bulk/policy.ts",{"./window":loadModule("lib/bulk/window.ts",{})});
const category={id:"c",name:"Şirketler",firmCount:4};
const template={id:"t",name:"Tanıtım",content:"Merhaba",subject:"Merhaba",updatedAt:"v1",isDefault:false};
const sender={id:"s",name:"Satış",fromEmail:"sender@example.invalid",updatedAt:"v1"};
const context=(templates=[],accounts=[])=>({category,templates,accounts,run:null});
test("missing configuration blocks preview, new sole choices are selected on refresh",()=>{
  const empty=reconcileMailingConfiguration(null,"scope",context());
  assert.match(mailingPreviewReason(empty,true,""),/şablonu ve kategoriye atanmış aktif gönderici/);
  const withTemplate=reconcileMailingConfiguration(empty,"scope",context([template]));
  assert.equal(withTemplate.templateId,"t");
  assert.match(mailingPreviewReason(withTemplate,true,""),/aktif SMTP hesabı/);
  const configured=reconcileMailingConfiguration(withTemplate,"scope",context([template],[sender]));
  assert.deepEqual(configured.accountIds,["s"]);
  assert.equal(mailingPreviewReason(configured,true,""),"");
});
test("the only assigned sender is automatic; missing or multiple accounts fail closed",()=>{
  const initial=reconcileMailingConfiguration(null,"scope",context([template],[sender]));
  const unselected={...initial,accountIds:[]};
  assert.deepEqual(reconcileMailingConfiguration(unselected,"scope",context([template],[sender])).accountIds,["s"]);
  const other={...sender,id:"s2"};
  const both=reconcileMailingConfiguration(initial,"scope",context([template],[sender,other]));
  assert.deepEqual(both.accountIds,[]);
  const selected={...both,accountIds:["s","s2"]};
  assert.deepEqual(reconcileMailingConfiguration(selected,"scope",context([template],[other])).accountIds,["s2"]);
  const unrelated=reconcileMailingConfiguration(selected,"other",context([template],[sender,other]));
  assert.deepEqual(unrelated.accountIds,[]);
  assert.deepEqual(reconcileMailingConfiguration(initial,"scope",context([template],[])).accountIds,[]);
});
test("configuration revision changes when the real count or template/account versions change",()=>{
  const data=context([template],[sender]);
  const key=configurationRevision(data);
  assert.equal(key,configurationRevision(context([template],[sender])));
  assert.notEqual(key,configurationRevision({...data,category:{...category,firmCount:5}}));
  assert.notEqual(key,configurationRevision(context([{...template,updatedAt:"v2"}],[sender])));
  assert.notEqual(key,configurationRevision(context([template],[{...sender,updatedAt:"v2"}])));
});
test("confirmation remains blocked without preview, eligible recipients or delivery release",()=>{
  assert.match(mailingConfirmReason("",null),/önizleyin/);
  assert.match(mailingConfirmReason("",{recipientCount:0,enabled:true}),/uygun alıcı bulunamadı/);
  assert.match(mailingConfirmReason("",{recipientCount:2,enabled:false}),/duraklatıldı/);
  assert.equal(mailingConfirmReason("",{recipientCount:2,enabled:true}),"");
  assert.equal(mailingConfirmReason("Bağlantı gerekli",{recipientCount:2,enabled:true}),"Bağlantı gerekli");
});
test("format validity is distinct from recipient eligibility and uses the existing delivery check",()=>{
  assert.equal(isValidRecipientEmail("valid@example.invalid"),true);
  assert.equal(isValidRecipientEmail("x".repeat(255)+"@example.invalid"),false);
  assert.equal(isValidRecipientEmail("bad address@example.invalid"),false);
  assert.equal(isValidRecipientEmail("not-an-email"),false);
  const business={companyName:"Firma",authorizedPerson:null,documentNo:"1",unsubscribeToken:"fixture"};
  assert.equal(recipientProblem("{{companyName}}",business,"valid@example.invalid"),null);
  assert.match(recipientProblem("{{authorizedPerson}}",business,"valid@example.invalid"),/Boş/);
});
