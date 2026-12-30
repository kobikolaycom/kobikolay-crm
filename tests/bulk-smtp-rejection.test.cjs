const {test} = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const {classifySmtpRejection,mailingRateRisk,permanentRecipientPrefix} = load("lib/bulk/smtp-rejection.ts",{});
const smtp = (response, responseCode=550, command="RCPT TO") => classifySmtpRejection({response,responseCode,command});
const sent = n => Array.from({length:n},()=>({state:"SENT"}));
const hard = n => Array.from({length:n},()=>({state:"REJECTED",detail:smtp("550 5.1.1 The email account does not exist").detail}));
const unknown = n => Array.from({length:n},()=>({state:"REJECTED",detail:"SMTP sunucusu isteği reddetti (550)."}));

test("explicit permanent destination errors are isolated and stored without raw SMTP text",()=>{
  for(const code of ["5.1.1","5.1.2","5.1.3","5.1.6"]){
    const result=smtp("550 "+code+" customer@example.invalid confidential-provider-text");
    assert.equal(result.kind,"recipient");
    assert.ok(result.detail.startsWith(permanentRecipientPrefix));
    assert.ok(result.detail.includes(code));
    assert.doesNotMatch(result.detail,/customer|confidential/);
  }
  assert.equal(smtp("550 5.1.1 No such user",550,"DATA").kind,"recipient");
  assert.equal(smtp("550 No such user").kind,"recipient");
});
test("policy, spam, quota and temporary reputation failures are never marked invalid recipients",()=>{
  for(const response of ["550 5.7.1 spam","550 5.7.26 unauthenticated","550 5.1.1 sender blocked","550 daily sending limit exceeded","550 unsolicited"]){
    assert.equal(smtp(response).kind,"policy");
  }
  assert.equal(smtp("421 4.7.0 temporary policy",421,"DATA").kind,"policy");
});
test("bare 550, sender failure, mailbox full, temporary rejection and unknown details remain conservative",()=>{
  for(const [message,code,command] of [["550 rejected",550,"RCPT TO"],["550 5.1.1 invalid user",550,"MAIL FROM"],["552 5.2.2 mailbox full",552,"RCPT TO"],["450 no such user",450,"RCPT TO"]]){
    assert.equal(smtp(message,code,command).kind,"unknown");
  }
  assert.equal(classifySmtpRejection({code:"ETIMEDOUT"}).kind,"unknown");
});
test("3 known hard bounces in 50 continue; 3 unclassified rejections in 50 stop",()=>{
  assert.equal(mailingRateRisk([...hard(3),...sent(47)]),null);
  assert.equal(mailingRateRisk([...unknown(3),...sent(47)]),"unknown");
  assert.equal(mailingRateRisk([...unknown(2),...sent(48)]),null);
  assert.equal(mailingRateRisk([...hard(3),...unknown(2),...sent(45)]),null);
  // A new confirmed address error cannot increase the unknown rate after resume.
  assert.equal(mailingRateRisk([...unknown(3),...hard(1),...sent(46)],false),null);
  assert.equal(mailingRateRisk([...unknown(3),...hard(3),...sent(44)],false),"list");
  assert.equal(mailingRateRisk([...hard(6),...sent(44)]),"list");
  assert.equal(mailingRateRisk([...hard(8),...sent(1)]),null);
  assert.equal(mailingRateRisk([...sent(9),{state:"COMPLAINT",detail:permanentRecipientPrefix}]),"unknown");
  assert.equal(mailingRateRisk([...sent(9),{state:"BOUNCED",detail:permanentRecipientPrefix}]),"unknown");
});

test("only an unambiguous sender quota refusal is eligible for a fresh claim",()=>{
  const responseCode=550,command="DATA";
  const gmail=response=>classifySmtpRejection({response,responseCode,command},"smtp.gmail.com");
  assert.equal(gmail("550-5.4.5 Daily user sending limit exceeded").kind,"quota");
  assert.equal(gmail("550 5.4.5").kind,"quota");
  assert.equal(smtp("550 5.4.5 Daily SMTP relay limit exceeded for user",550,"MAIL FROM").kind,"quota");
  assert.equal(smtp("550 5.4.5").kind,"policy");
  assert.equal(gmail("550 5.4.5 5.7.1 spam").kind,"policy");
  assert.equal(gmail("550 5.4.5 sender blocked").kind,"policy");
  assert.equal(gmail("550 5.4.5 5.1.1").kind,"policy");
  assert.equal(gmail("550 Daily user sending limit exceeded").kind,"policy");
  assert.notEqual(smtp("5.4.5 Daily user sending limit exceeded",450,"DATA").kind,"quota");
  assert.notEqual(smtp("5.4.5 Daily user sending limit exceeded",550,"AUTH").kind,"quota");
  assert.notEqual(classifySmtpRejection({code:"ETIMEDOUT",command},"smtp.gmail.com").kind,"quota");
  assert.doesNotMatch(gmail("550 5.4.5 personal@example.invalid").detail,/personal/);
});
