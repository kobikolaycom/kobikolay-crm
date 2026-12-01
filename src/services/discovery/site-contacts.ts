import { lookup } from "node:dns/promises";
import * as http from "node:http";
import * as https from "node:https";
import { isIP } from "node:net";
import { foldDiscovery, instagramProfile, phoneValue, publicHttpUrl, publicMailbox, type OpenDiscoveryRecord } from "@/lib/discovery-data";

const userAgent = "KobiKolayCRMDiscovery";
const blockedSites = ["instagram.com","facebook.com","fb.com","linkedin.com","twitter.com","x.com","tiktok.com","youtube.com","google.com","google.com.tr","maps.app.goo.gl","goo.gl","wa.me","whatsapp.com","telegram.me","t.me","linktr.ee","bit.ly"];
const canonicalHost = (host:string)=>host.toLowerCase().replace(/^www\./,"");

// All website requests are restricted to public IPv4 addresses. Resolve once,
// validate, then pin that address at connection time, including on redirects.
export function isPublicIPv4(address:string) {
  if(isIP(address)!==4)return false;
  const [a,b,c]=address.split(".").map(Number);
  return !(a===0||a===10||a===127||a>=224||
    (a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||
    (a===192&&(b===168||(b===0&&(c===0||c===2))||(b===88&&c===99)))||
    (a===198&&(b===18||b===19||(b===51&&c===100)))||(a===203&&b===0&&c===113));
}

function siteURL(value:string, host?:string) {
  const cleaned=publicHttpUrl(value);
  if(!cleaned)throw new Error("Unsupported website URL");
  const url=new URL(cleaned), name=canonicalHost(url.hostname);
  if(isIP(url.hostname)||!/[a-z]/i.test(url.hostname)||/\.(?:local|localhost|internal|test|invalid|onion|lan|home|example)$/i.test(name)||
    blockedSites.some(s=>name===s||name.endsWith("."+s))||(host&&name!==host))throw new Error("Unsupported website host");
  return url;
}

async function withinSignal<T>(promise:Promise<T>, signal:AbortSignal) {
  if(signal.aborted)throw new Error("Request cancelled");
  let onAbort:()=>void=()=>{};
  try {return await Promise.race([promise,new Promise<never>((_,reject)=>{onAbort=()=>reject(new Error("Request timed out"));signal.addEventListener("abort",onAbort,{once:true});})]);}
  finally {signal.removeEventListener("abort",onAbort);}
}

type DocumentResponse={status:number;url:URL;headers:http.IncomingHttpHeaders;body:string};
async function requestDocument(url:URL, signal:AbortSignal, robots:boolean):Promise<DocumentResponse> {
  const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(3500)]);
  const addresses=await withinSignal(lookup(url.hostname,{all:true,family:4}),requestSignal);
  if(!addresses.length||addresses.some(a=>!isPublicIPv4(a.address)))throw new Error("Unsupported website address");
  const address=addresses[0].address;
  return new Promise((resolve,reject)=>{
    const request=(url.protocol==="https:"?https:http).request(url,{
      method:"GET",agent:false,family:4,signal:requestSignal,
      lookup:(_name,_options,callback)=>callback(null,address,4),
      headers:{"User-Agent":`${userAgent}/1.0 (+https://kobikolay.com/)`,Accept:robots?"text/plain":"text/html, application/xhtml+xml","Accept-Encoding":"identity"},
    },response=>{
      const status=response.statusCode||0;
      if(status>=300&&status<400){response.destroy();resolve({status,url,headers:response.headers,body:""});return;}
      if(status!==200){response.destroy();resolve({status,url,headers:response.headers,body:""});return;}
      const contentType=String(response.headers["content-type"]||"");
      const max=robots?64*1024:512*1024;
      if((robots?!/^text\/plain\b/i.test(contentType):! /^(?:text\/html|application\/xhtml\+xml)\b/i.test(contentType)) ||
        (response.headers["content-encoding"]&&response.headers["content-encoding"]!=="identity")||Number(response.headers["content-length"]||0)>max){
        response.destroy();reject(new Error("Unsupported response format"));return;
      }
      const chunks:Buffer[]=[];let bytes=0;
      response.on("data",(data:Buffer)=>{bytes+=data.length;if(bytes>max){response.destroy(new Error("Response too large"));return;}chunks.push(data);});
      response.on("error",reject);
      response.on("aborted",()=>reject(new Error("Response interrupted")));
      response.on("end",()=>{
        const raw=Buffer.concat(chunks);
        const charset=contentType.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1];
        let body:string;
        try{body=new TextDecoder(charset||"utf-8").decode(raw);}catch{body=raw.toString("utf8");}
        resolve({status,url,headers:response.headers,body});
      });
    });
    request.on("error",reject);
    request.end();
  });
}

class SitePermissionError extends Error {}
async function readDocument(initial:URL, host:string, signal:AbortSignal, robots:boolean, permit?:(url:URL)=>Promise<boolean>, requester:typeof requestDocument=requestDocument) {
  let url=initial;
  for(let redirects=0;redirects<=2;redirects++){
    if(permit&&!await permit(url))throw new SitePermissionError("Website crawling not permitted");
    const response=await requester(url,signal,robots);
    if(response.status>=300&&response.status<400&&typeof response.headers.location==="string"){
      const next=siteURL(new URL(response.headers.location,url).href,host);
      if(url.protocol==="https:"&&next.protocol!=="https:")throw new Error("Unsafe redirect");
      url=next;continue;
    }
    if(response.status!==200)throw new Error("Website not available");
    return response;
  }
  throw new Error("Too many redirects");
}

type RobotsRule={allow:boolean;pattern:string};
type RobotsGroup={agents:string[];rules:RobotsRule[];delayed:boolean};
function robotsRules(text:string) {
  const groups:RobotsGroup[]=[];let group:RobotsGroup={agents:[],rules:[],delayed:false};let hasRules=false;
  for(const raw of text.split(/\r?\n/)){
    const line=raw.split("#",1)[0];const match=line.match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if(!match)continue;
    const key=match[1].toLowerCase(),value=match[2];
    if(key==="user-agent"){
      if(hasRules){groups.push(group);group={agents:[],rules:[],delayed:false};hasRules=false;}
      group.agents.push(value.toLowerCase());
    }else if(group.agents.length&&["allow","disallow","crawl-delay"].includes(key)){
      hasRules=true;
      if(key==="crawl-delay"){if(Number(value)>0)group.delayed=true;}
      else group.rules.push({allow:key==="allow",pattern:value});
    }
  }
  if(group.agents.length)groups.push(group);
  const exact=groups.filter(g=>g.agents.some(agent=>agent&&agent!=="*"&&userAgent.toLowerCase().startsWith(agent)));
  return exact.length?exact:groups.filter(g=>g.agents.includes("*"));
}

// Be conservative when no applicable policy exists or the site asks for a
// different crawl schedule. Robots permission is not a licence to reuse data.
export function robotsAllows(text:string,path:string) {
  const groups=robotsRules(text);
  if(!groups.some(g=>g.rules.length)||groups.some(g=>g.delayed))return false;
  const matches=groups.flatMap(g=>g.rules).filter(r=>r.pattern).flatMap(r=>{
    const anchored=r.pattern.endsWith("$");
    const raw=anchored?r.pattern.slice(0,-1):r.pattern;
    const parts=raw.split("*");
    if(!path.startsWith(parts[0]))return [];
    let offset=parts[0].length;
    for(let i=1;i<parts.length;i++){
      const part=parts[i];
      const position=anchored&&i===parts.length-1?path.length-part.length:path.indexOf(part,offset);
      if(position<offset||!path.startsWith(part,position))return [];
      offset=position+part.length;
    }
    return !anchored||offset===path.length?[{...r,length:raw.replace(/\*/g,"").length}]:[];
  }).sort((a,b)=>b.length-a.length||Number(b.allow)-Number(a.allow));
  return matches.length?matches[0].allow:true;
}

const decodeEntities=(value:string)=>value.replace(/&(?:amp|quot|apos|lt|gt|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi,key=>{
  const named:Record<string,string>={"&amp;":"&","&quot;":'"',"&apos;":"'","&lt;":"<","&gt;":">","&nbsp;":" "};
  if(named[key.toLowerCase()])return named[key.toLowerCase()];
  const code=key[2].toLowerCase()==="x"?parseInt(key.slice(3,-1),16):parseInt(key.slice(2,-1),10);
  return code>0&&code<=0x10ffff?String.fromCodePoint(code):"";
});
function attrs(tag:string) {
  const output:Record<string,string>={};
  for(const match of tag.matchAll(/\b([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))output[match[1].toLowerCase()]=decodeEntities(match[2]??match[3]??match[4]);
  return output;
}
const restrictive=(value:string)=>/(?:^|[\s,;:])(?:none|noindex|nofollow|noarchive|nosnippet|noai|noimageai)(?:$|[\s,;])/.test(value.toLowerCase());

export function readPageContacts(html:string, pageUrl:string, robotsHeader="") {
  const base=new URL(pageUrl), host=canonicalHost(base.hostname);
  const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi," ");
  const forbidden=restrictive(robotsHeader)||[...markup.matchAll(/<meta\b[^>]*>/gi)].some(m=>{
    const a=attrs(m[0]);return /^(robots|kobikolaycrmdiscovery)$/i.test(a.name||"")&&restrictive(a.content||"");
  });
  let email="",phone="",instagramUsername="",instagramUrl="",contactUrl="";
  if(forbidden)return {forbidden,email,phone,instagramUsername,instagramUrl,contactUrl};
  function companyEmail(value:string){
    const candidate=publicMailbox(value), domain=candidate.split("@")[1];
    return domain&&(domain===host||host.endsWith("."+domain)||domain.endsWith("."+host))?candidate:"";
  }
  for(const link of markup.matchAll(/<a\b([^>]*)>/gi)){
    const a=attrs(link[1]),href=a.href?.trim();
    if(!href||/(?:^|\s)nofollow(?:$|\s)/i.test(a.rel||""))continue;
    if(/^mailto:/i.test(href)&&!email){try{email=companyEmail(decodeURIComponent(href.slice(7).split("?")[0]));}catch{/* invalid public address */}}
    if(/^tel:/i.test(href)&&!phone){try{phone=phoneValue(decodeURIComponent(href.slice(4)));}catch{/* invalid public phone */}}
    try{
      const u=new URL(href,base);const social=instagramProfile(u.href);
      if(social.url&&!instagramUrl){instagramUsername=social.username;instagramUrl=social.url;}
      if(!contactUrl&&canonicalHost(u.hostname)===host&&u.href!==base.href&&["http:","https:"].includes(u.protocol)&&
        /(?:iletisim|contact|bize ulasin)/i.test(foldDiscovery(u.pathname+" "+markup.slice((link.index||0)+link[0].length,(link.index||0)+link[0].length+180).split(/<\/a\s*>/i,1)[0].replace(/<[^>]*>/g," ")))){
        const next=siteURL(u.href,host);next.search="";next.hash="";contactUrl=next.href;
      }
    }catch{/* no navigation for invalid/unrelated URLs */}
  }
  if(!email){const visible=decodeEntities(markup.replace(/<[^>]*>/g," "));
    for(const candidate of visible.matchAll(/[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d-]+(?:\.[a-z\d-]+)+/gi)) {email=companyEmail(candidate[0]);if(email)break;}}
  return {forbidden,email,phone,instagramUsername,instagramUrl,contactUrl};
}

export async function enrichOpenRecord(record:OpenDiscoveryRecord, signal?:AbortSignal, requester:typeof requestDocument=requestDocument):Promise<OpenDiscoveryRecord> {
  if(record.websiteState!=="pending")return record;
  // No Instagram or other social network is ever requested. Only the listed
  // business website, robots.txt and one same-site contact page can be read.
  const timeout=AbortSignal.timeout(10500), combined=signal?AbortSignal.any([signal,timeout]):timeout;
  const next:OpenDiscoveryRecord={...record};
  try{
    const listed=siteURL(record.website), host=canonicalHost(listed.hostname);
    const policies=new Map<string,string>();
    const permitted=async(url:URL)=>{
      if(!policies.has(url.origin)){
        try{const robots=siteURL(url.origin+"/robots.txt",host);const policy=await readDocument(robots,host,combined,true,undefined,requester);policies.set(url.origin,policy.body);}
        catch{return false;}
      }
      return robotsAllows(policies.get(url.origin)!,url.pathname+url.search);
    };
    const homepage=new URL(listed.href);homepage.search="";
    const home=await readDocument(homepage,host,combined,false,permitted,requester);
    const apply=(doc:DocumentResponse)=>{
      const found=readPageContacts(doc.body,doc.url.href,String(doc.headers["x-robots-tag"]||""));
      if(found.forbidden)throw new SitePermissionError("Website crawling not permitted");
      if(!next.email&&found.email){next.email=found.email;next.emailSource=doc.url.href;}
      if(!next.phone&&found.phone){next.phone=found.phone;next.phoneSource=doc.url.href;}
      if(!next.instagramUrl&&found.instagramUrl){next.instagramUsername=found.instagramUsername;next.instagramUrl=found.instagramUrl;next.instagramSource=doc.url.href;}
      return found;
    };
    const homeData=apply(home);
    if(homeData.contactUrl&&(!next.email||!next.phone||!next.instagramUrl)){
      try{apply(await readDocument(siteURL(homeData.contactUrl,host),host,combined,false,permitted,requester));}catch{/* keep only explicitly available homepage information */}
    }
    return {...next,websiteState:"checked"};
  }catch(error){return {...record,websiteState:error instanceof SitePermissionError?"not_allowed":"unavailable"};}
}
