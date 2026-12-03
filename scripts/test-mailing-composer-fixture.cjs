// Synthetic data only. The browser may exercise setup and preview, never
// real mail delivery. The fake SMTP server accepts verification but no message.
const assert=require("node:assert/strict");
const {PrismaClient}=require("@prisma/client");
const bcrypt=require("bcryptjs");
const {encryptSecret}=require("../src/lib/integrations/crypto.cjs");
const url=new URL(process.env.DATABASE_URL||"http://invalid");
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.pathname,"/mailing_modal_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL&&!process.env.VERCEL_ENV);
const db=new PrismaClient({datasourceUrl:url.href});
const phase=process.argv[2];

async function seed(){
  assert.equal(await db.user.count(),0);
  const role=await db.role.create({data:{name:"Super Admin",permissions:["*"]}});
  const password=bcrypt.hashSync("mailing-fixture-password",10);
  await db.user.create({data:{id:"fixture-admin",email:"admin@example.invalid",name:"Fixture Yönetici",password,roleId:role.id}});
  const restricted=await db.role.create({data:{name:"Restricted fixture",permissions:["agents:view","campaigns:manage"],reportAllCategories:false,reportCategoryIds:["fixture-existing"]}});
  await db.user.create({data:{email:"restricted@example.invalid",name:"Fixture Restricted",password,roleId:restricted.id}});
  const categories=[
    ["fixture-create","Acente Yazılım Tanıtım Listesi"],["fixture-assign","Acente Muhasebe"],["fixture-existing","Kobi Seyahat Corporate"],["fixture-zero","Adres Kontrolü"],["fixture-copy","Sağlık Kuruluşları"],
  ];
  await db.businessCategory.createMany({data:categories.map(([id,name],sortOrder)=>({id,name,slug:id,formType:"SHORT",sortOrder}))});
  async function add(categoryId,id,companyName,emails,status="PASSIVE",isUnsubscribed=false){
    await db.agency.create({data:{id,categoryId,companyName,documentNo:id,status,isUnsubscribed,
      contacts:{create:emails.map(email=>({email,phone:"02121234567",province:"İstanbul"}))}}});
  }
  await add("fixture-create","eligible-1","Ağız ve Diş Sağlığı Fixture",["info@example.invalid"]);
  await add("fixture-create","eligible-2","Çığ Seyahat Fixture",["bad","contact@example.invalid","second@example.invalid"]);
  await add("fixture-create","invalid-1","Geçersiz Adres Fixture",["invalid"]);
  await add("fixture-create","optout-1","Ret Bildirimi Fixture",["optout@example.invalid"],"ACTIVE",true);
  await add("fixture-create","deleted-1","Silinmiş Fixture",["deleted@example.invalid"],"DELETED");
  for(const [category,id,name,email] of [
    ["fixture-assign","assign-firm","Muhasebe Fixture","muhasebe@example.invalid"],
    ["fixture-existing","existing-firm","Corporate Fixture","corporate@example.invalid"],
    ["fixture-zero","zero-firm","Geçersiz Fixture","bad-address"],
    ["fixture-copy","copy-firm","Sağlık Fixture","saglik@example.invalid"],
  ])await add(category,id,name,[email]);
  await db.emailTemplate.createMany({data:[
    {id:"unassigned-template",name:"Atanmamış Tanıtım",category:"offer_intro",content:"Sayın {{companyName}}",subject:"Tanıtım",categoryId:null},
    {id:"existing-template",name:"Kurumsal Tanıtım",category:"promotion_intro",content:"Sayın {{companyName}}",subject:"Kurumsal Tanıtım",categoryId:"fixture-existing"},
    {id:"zero-template",name:"Adres Kontrol Şablonu",category:"offer_intro",content:"Sayın {{companyName}}",categoryId:"fixture-zero"},
  ]});
  await db.bulkPolicy.create({data:{id:1,paused:false}});
  await addAccount("inactive-fixture","Pasif Fixture",false);
  console.log("Seeded synthetic category/recipient cases; zero active SMTP accounts.");
}
async function addAccount(id,name,active,categoryId){
  const account=await db.smtpAccount.create({data:{
    id,name,fromName:name,fromEmail:id+"@example.invalid",host:"127.0.0.1",port:2529,security:"NONE",username:id,
    password:encryptSecret("fixture-only","smtp."+id),active,
  }});
  if(categoryId)await db.businessCategory.update({where:{id:categoryId},data:{smtpAccountId:account.id}});
  return account;
}
async function verify(){
  assert.equal(await db.bulkJob.count(),0,"Browser regression must not queue a real job.");
  assert.equal(await db.bulkRun.count(),0);
  assert.equal(await db.mailLog.count(),0);
  assert.equal(await db.smtpDelivery.count(),0);
  assert.equal(await db.emailTemplate.count({where:{categoryId:"fixture-create",name:"Fixture Yeni Tanıtım"}}),1);
  assert.equal((await db.emailTemplate.findUniqueOrThrow({where:{id:"unassigned-template"}})).categoryId,"fixture-assign");
  assert.equal((await db.emailTemplate.findUniqueOrThrow({where:{id:"existing-template"}})).categoryId,"fixture-existing");
  assert.equal(await db.emailTemplate.count({where:{categoryId:"fixture-copy",name:"Kurumsal Tanıtım"}}),1);
  assert.equal(await db.smtpAccount.count({where:{name:"Fixture Satış",active:true,testStatus:"connected"}}),1);
  assert.equal((await db.businessCategory.findUniqueOrThrow({where:{id:"fixture-create"},include:{smtpAccount:true}})).smtpAccount.name,"Fixture Satış");
  console.log("PASS persisted template creation/assignment/copy, verified local SMTP setup and no queued or delivered real mail.");
}
async function templateOptions(){
  await db.businessCategory.create({data:{id:"fixture-no-template",name:"Şablonsuz Fixture",slug:"fixture-no-template",formType:"SHORT"}});
  await db.agency.create({data:{id:"no-template-firm",categoryId:"fixture-no-template",companyName:"Şablonsuz Firma",documentNo:"no-template-firm",contacts:{create:{email:"no-template@example.invalid",phone:"02121234567"}}}});
  await db.emailTemplate.create({data:{id:"alternate-template",categoryId:"fixture-existing",category:"promotion_intro",name:"Alternatif Kurumsal Şablon",subject:"Alternatif",content:"Sayın {{companyName}}"}});
  await addAccount("no-template-sender","Şablonsuz Gönderici",true,"fixture-no-template");
  await addAccount("zero-sender","Adres Kontrol Göndericisi",true,"fixture-zero");
}
async function smtp(){
  const {SMTPServer}=require("smtp-server");
  const server=new SMTPServer({
    disabledCommands:["STARTTLS"],
    onAuth:(auth,session,callback)=>callback(null,{user:"fixture"}),
    onRcptTo:(address,session,callback)=>callback(Error("Fixture rejects all delivery.")),
    onData:(stream,session,callback)=>{stream.resume();stream.on("end",()=>callback(Error("No deliveries allowed.")));},
  });
  await new Promise(resolve=>server.listen(2529,"127.0.0.1",resolve));
  console.log("Loopback SMTP verification fixture ready; delivery rejected.");
}
async function main(){
  if(phase==="seed")return seed();
  if(phase==="smtp")return smtp();
  if(phase==="second")return addAccount("second-fixture","Fixture Destek",true,"fixture-existing");
  if(phase==="disable-first"||phase==="enable-first")return db.smtpAccount.updateMany({where:{name:"Fixture Satış"},data:{active:phase==="enable-first"}});
  if(phase==="pause"||phase==="resume")return db.bulkPolicy.update({where:{id:1},data:{paused:phase==="pause"}});
  if(phase==="disable-second")return db.smtpAccount.update({where:{id:"second-fixture"},data:{active:false}});
  if(phase==="template-options")return templateOptions();
  if(phase==="verify")return verify();
  throw Error("Invalid fixture phase.");
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.$disconnect());
