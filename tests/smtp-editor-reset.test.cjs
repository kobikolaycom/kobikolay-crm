const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

const fields = load("lib/integrations/fields.ts", {});
const assignment = load("lib/integrations/smtp-assignment.ts", {});
const step = () => new Promise(resolve => setImmediate(resolve));
const fixtureAccount = {
  id: "account-a", updatedAt: "v1", active: true, hasPassword: true, name: "Örnek A",
  fromName: "Örnek", fromEmail: "first@example.invalid", host: "smtp.example.invalid",
  port: 465, security: "TLS", username: "first@example.invalid", replyTo: null,
  dailyLimit: 150, dkimSelector: "", categories: [{id: "a", name: "Kategori A"}], systemRole: null,
  testStatus: "connected", testedAt: null, testError: null,
};

function find(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(node => find(node, predicate));
  if (!tree || typeof tree !== "object") return [];
  return [...(predicate(tree) ? [tree] : []), ...find(tree.props?.children, predicate)];
}

test("SMTP lists reload and the editor resets only after a successful save", async t => {
  // Render the real client component with isolated state, effects, and API responses.
  const slots = [];
  let cursor = 0, firstEffect, effectIndex = 0, refreshes = 0;
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => { slots[index] = typeof value === "function" ? value(slots[index]) : value; }];
    },
    useRef(initial) {
      const index = cursor++;
      return slots[index] ??= {current: initial};
    },
    useCallback: fn => fn,
    useEffect(fn) { if (effectIndex++ === 0 && !firstEffect) firstEffect = fn; },
  };
  const jsx = (type, props) => ({type, props});
  const ui = Object.fromEntries(["Button", "Input", "Label", "ResponsiveSelect", "Skeleton",
    "Dialog", "DialogContent", "DialogHeader", "DialogTitle", "DialogFooter"].map(name => [name, name]));
  const accounts = [{...fixtureAccount}];
  const categories = [
    {id: "a", name: "Kategori A", smtpAccountId: "account-a"},
    {id: "b", name: "Kategori B", smtpAccountId: null},
    {id: "c", name: "Kategori C", smtpAccountId: null},
  ];
  let rejectSave = false, failReload = false;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (typeof url === "string" && url.includes("?tab=smtp")) {
      return failReload ? Response.json({error: "fixture failure"}, {status: 503}) : Response.json({accounts,categories});
    }
    const body = JSON.parse(init.body);
    requests.push(body);
    if (body.action === "test") return Response.json({test: {testStatus:"connected",testedAt:null,testError:null}});
    if (rejectSave) return Response.json({error:"fixture save failure"}, {status:409});
    const id = body.id || "account-b";
    const selected = assignment.parseSmtpAssignment(body.values.assignment,true).categoryIds;
    for(const category of categories)if(selected.includes(category.id))category.smtpAccountId=id;
    else if(category.smtpAccountId===id)category.smtpAccountId=null;
    const updated = {...fixtureAccount, ...body.values, id, updatedAt: "v2", hasPassword: true,
      categories: categories.filter(c=>selected.includes(c.id)).map(c=>({id:c.id,name:c.name})), testStatus:"connected"};
    delete updated.password;
    const index = accounts.findIndex(a => a.id === id);
    if (index >= 0) accounts[index] = updated;
    else accounts.push(updated);
    return Response.json({saved:true,id,test:{testStatus:"connected",testedAt:null,testError:null}});
  });
  Object.defineProperty(globalThis.navigator, "onLine", {value:true, configurable:true});
  globalThis.window = {matchMedia: () => ({matches:false}),location:{search:"?categoryId=b"}};
  t.after(() => { delete globalThis.navigator.onLine; delete globalThis.window; });
  const {IntegrationTabs} = load("app/(authenticated)/settings/integrations/IntegrationTabs.tsx", {
    react, "react/jsx-runtime": {jsx,jsxs:jsx,Fragment:"Fragment"},
    "next/navigation":{usePathname:()=>"/settings/integrations/eposta",useRouter:()=>({refresh:()=>refreshes++})},
    ...Object.fromEntries(["button","input","label","responsive-select","skeleton","dialog"].map(path=>["@/components/ui/"+path,ui])),
    "@/lib/integrations/fields":fields, "@/lib/integrations/smtp-assignment":assignment,
  });
  function render() { cursor = 0; effectIndex = 0; return IntegrationTabs(); }
  const button = name => find(render(), node=>node.type==="Button" && node.props.children===name)[0];
  const value = key => find(render(), node=>node.props?.id==="field-"+key)[0].props;
  const heading = title => find(render(), node=>node.type==="h2" && node.props.children===title).length;
  function save() { find(render(), node=>node.type==="form")[0].props.onSubmit({preventDefault(){}}); }
  function change(key, next) {
    const p = value(key);
    p.onChange(key==="assignment" || key==="security" ? next : {target:{value:next}});
  }
  render();
  firstEffect();
  await step();
  assert.equal(heading("Yeni SMTP hesabı"),1);
  assert.equal(value("name").value,"");
  assert.equal(value("assignment").value,"b","A new category opens a preselected SMTP draft");
  assert.equal(value("assignment").choices.find(c=>c.value==="a").disabled,true);
  button("Düzenle / test et").props.onClick();
  assert.equal(heading("SMTP hesabını düzenle"),1);
  assert.equal(value("name").value,"Örnek A");
  button("Bağlantıyı test et").props.onClick();
  await step();
  assert.equal(heading("SMTP hesabını düzenle"),1);
  change("name","Örnek A güncel");
  change("assignment","c");
  rejectSave = true;
  save();
  await step();
  assert.equal(value("name").value,"Örnek A güncel");
  assert.equal(heading("SMTP hesabını düzenle"),1);
  rejectSave = false;
  save();
  await step();
  assert.equal(heading("Yeni SMTP hesabı"),1);
  assert.equal(value("name").value,"");
  assert.equal(value("password").value,"");
  assert.equal(value("password").placeholder,undefined);
  assert.equal(refreshes,1);
  assert.deepEqual(assignment.parseSmtpAssignment(requests.filter(r=>r.action==="save").at(-1).values.assignment,true).categoryIds,["a","c"]);
  assert.equal(categories.find(c=>c.id==="a").smtpAccountId,"account-a");
  assert.equal(categories.find(c=>c.id==="c").smtpAccountId,"account-a");
  assert.equal(find(render(), n=>n.type==="strong"&&n.props.children==="Örnek A güncel").length,1);
  for (const [key,next] of Object.entries({assignment:"b",name:"Örnek B",fromName:"Örnek",fromEmail:"new@example.invalid",
    host:"smtp.example.invalid",username:"new@example.invalid",password:"fixture-only"})) change(key,next);
  button("Bağlantıyı test et").props.onClick();
  await step();
  assert.equal(value("name").value,"Örnek B");
  assert.equal(value("password").value,"fixture-only");
  save();
  await step();
  assert.equal(value("name").value,"");
  assert.equal(value("password").value,"");
  assert.equal(value("assignment").value,"");
  assert.equal(value("assignment").choices.find(c=>c.value==="b").disabled,true);
  assert.equal(value("dailyLimit").value,"150");
  assert.equal(value("port").value,"587");
  assert.equal(value("security").value,"STARTTLS");
  assert.equal(requests.filter(r=>r.action==="save").at(-1).id,undefined);
  assert.equal(find(render(),n=>n.type==="strong"&&n.props.children==="Örnek B").length,1);
  // If the write succeeded but the refresh failed, do not offer the saved credentials again.
  button("Düzenle / test et").props.onClick();
  failReload = true;
  save();
  await step();
  assert.equal(value("name").value,"");
  assert.equal(heading("Yeni SMTP hesabı"),1);
  assert.ok(find(render(),n=>n.props?.role==="status"&&typeof n.props.children==="string"&&n.props.children.includes("Liste yenilenemedi")).length);
});
