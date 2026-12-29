const test=require("node:test");
const assert=require("node:assert/strict");
const load=require("./helpers/load-module.cjs");
const assignments=load("lib/integrations/smtp-assignment.ts",{});

test("assignment selection distinguishes systems, categories and unassigned legacy accounts",()=>{
  const {parseSmtpAssignment,assignmentValue,SYSTEM_SMTP_ASSIGNMENT,UNASSIGNED_SMTP,SYSTEM_SMTP_ROLE,singleSenderMatches}=assignments;
  assert.equal(parseSmtpAssignment("",false),null);
  assert.equal(parseSmtpAssignment(UNASSIGNED_SMTP,false),null);
  assert.deepEqual(parseSmtpAssignment(UNASSIGNED_SMTP,true),{categoryIds:[],systemRole:null});
  assert.deepEqual(parseSmtpAssignment(SYSTEM_SMTP_ASSIGNMENT,false),{categoryIds:[],systemRole:SYSTEM_SMTP_ROLE});
  assert.deepEqual(parseSmtpAssignment("category-a",false),{categoryIds:["category-a"],systemRole:null});
  assert.deepEqual(parseSmtpAssignment('["category-b","category-a","category-a"]',false),{categoryIds:["category-a","category-b"],systemRole:null});
  assert.equal(parseSmtpAssignment('["__system__","category-a"]',true),null);
  assert.equal(parseSmtpAssignment('[]',true),null);
  assert.equal(assignmentValue({categories:[{id:"category-a"}],systemRole:null}),"category-a");
  assert.equal(assignmentValue({categories:[{id:"category-b"},{id:"category-a"}],systemRole:null}),'["category-a","category-b"]');
  assert.equal(assignmentValue({systemRole:SYSTEM_SMTP_ROLE}),SYSTEM_SMTP_ASSIGNMENT);
  assert.equal(singleSenderMatches("a",["a"]),true);
  for(const invalid of [[],["b"],["a","b"],["a","a"],null]) assert.equal(singleSenderMatches("a",invalid),false);
});

test("last SMTP lookup fails closed for foreign, unassigned, passive and system accounts",async()=>{
  const accounts=[
    {id:"a",categories:["category-a","category-shared"],active:true,systemRole:null},
    {id:"b",categories:["category-b"],active:true,systemRole:null},
    {id:"system",categories:[],active:true,systemRole:assignments.SYSTEM_SMTP_ROLE},
    {id:"unassigned",categories:[],active:true,systemRole:null},
    {id:"passive",categories:["category-c"],active:false,systemRole:null},
  ];
  const used=[];
  const {MailService}=load("services/MailService.ts",{
    "@/lib/prisma":{default:{
      smtpAccount:{findFirst:async({where})=>accounts.find(a=>a.active===where.active&&(!where.id||a.id===where.id)&&
        a.systemRole===where.systemRole&&(where.categories.some?a.categories.includes(where.categories.some.id):!a.categories.length))||null},
      smtpDelivery:{create:async({data})=>({id:"delivery",...data}),update:async()=>{}},
    }},
    "@/lib/crm-reset-maintenance":{crmResetPaused:async()=>false},
    "@/lib/integrations/smtp-assignment":assignments,
    "@/lib/bulk/smtp-rejection":load("lib/bulk/smtp-rejection.ts",{}),
    "./SmtpService":{accountPassword:()=>undefined,createMailTransport:account=>({sendMail:async()=>used.push(account.id),close(){}})},
  });
  const mail={to:"recipient@example.invalid",subject:"Fixture",text:"Fixture"};
  await MailService.sendEmail({...mail,categoryId:"category-a",accountId:"a"});
  await MailService.sendEmail({...mail,categoryId:"category-shared",accountId:"a"});
  for(const accountId of ["b","system","unassigned","passive"])
    await assert.rejects(MailService.sendEmail({...mail,categoryId:"category-a",accountId}),/SMTP hesabı bulunamadı/);
  await assert.rejects(MailService.sendEmail({...mail,categoryId:"category-c"}),/SMTP hesabı bulunamadı/);
  await assert.rejects(MailService.sendEmail({...mail,accountId:"a"}),/Sistem SMTP/);
  await MailService.sendEmail(mail);
  assert.deepEqual(used,["a","a","system"]);
});
