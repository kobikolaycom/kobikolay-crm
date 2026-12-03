// Synthetic shared business in two deliberately differently named categories.
// Only run against the isolated discovery fixture, never production.
const assert=require("node:assert/strict");
const {PrismaClient}=require("@prisma/client");
const {attachBusiness,businessCreateData,toSharedBusiness}=require("../src/services/BusinessIdentityService.ts");
const url=new URL(process.env.DATABASE_URL||"http://invalid");
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/discovery_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL&&!process.env.VERCEL_ENV&&!process.env.CRM_BULK_RELEASE);
const db=new PrismaClient({datasourceUrl:url.href});
const id="category-card-fixture";
const contact={phone:"+902125550123",email:"info@card.example.test",address:"Gül Sokağı",province:"İstanbul",district:"Şişli"};
async function run(){
  if(process.argv[2]==="verify"){
    const row=await db.business.findUniqueOrThrow({where:{id}});
    assert.equal(row.documentNo,"0018675309");
    assert.equal(row.btkZone,"Fixture BTK");
    assert.equal(row.website,"https://card.example.test/");
    assert.equal(row.instagramUrl,"https://www.instagram.com/card_fixture/");
    assert.equal(row.sector,"Sağlık");
    assert.equal(row.authorizedPerson,"Düzenlenen Yetkili");
    assert.deepEqual(row.contacts[0],contact);
    assert.equal(await db.agency.count({where:{businessId:id}}),2);
    assert.equal(await db.mailLog.count(),0);
    console.log("PASS hidden form data preserved by SHORT edit; both memberships retained; zero mail.");
    return;
  }
  const short={id:"category-card-short",name:"Seyahat İsimli Kısa Form Fixture",slug:"category-card-short",formType:"SHORT"};
  const travel={id:"category-card-travel",name:"Kurumsal Tam Form Fixture",slug:"category-card-travel",formType:"TRAVEL_AGENCY"};
  const result=await db.$transaction(async tx=>{
    assert.equal(await tx.business.count({where:{id}}),0);
    await tx.businessCategory.createMany({data:[short,travel]});
    const business=toSharedBusiness(await tx.business.create({data:businessCreateData({id,companyName:"Şeker CRM Kart Fixture",documentNo:"0018675309",authorizedPerson:"Çağrı Şeker",
      website:"https://card.example.test/",btkZone:"Fixture BTK",sector:"Sağlık",instagramUrl:"https://www.instagram.com/card_fixture/",
      contacts:[contact,{phone:"+902125550124",email:null,address:null,province:null,district:"Kadıköy"}],matchKey:null})}));
    return {short:{categoryId:short.id,agencyId:(await attachBusiness(tx,business,short.id,"ACTIVE")).id},travel:{categoryId:travel.id,agencyId:(await attachBusiness(tx,business,travel.id,"ACTIVE")).id}};
  });
  console.log(JSON.stringify(result));
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.$disconnect());
