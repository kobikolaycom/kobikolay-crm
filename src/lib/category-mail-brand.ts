// Mail presentation belongs to the category, not to the SMTP account (which
// may be shared by several unrelated product brands).
export function normalizeMailBrand(value: unknown): string|null {
  if(typeof value!=="string")return null;
  const domain=value.trim().toLowerCase();
  if(domain.length>253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))return null;
  return domain;
}

export function defaultMailBrand(name:string): string|null {
  const key=name.trim().toLocaleLowerCase("tr-TR").normalize("NFKD").replace(/\p{M}/gu,"").replace(/ı/g,"i").replace(/[^a-z0-9]+/g," ").trim();
  // Known CRM product names are defaults only; administrators can override
  // them independently without changing the category name or sender identity.
  const known=[
    ["acente muhasebe","acentemuhasebe.com"], ["acentemuhasebe","acentemuhasebe.com"],
    ["acente yazilim","acenteyazilim.com"], ["acenteyazilim","acenteyazilim.com"],
    ["kobi seyahat","kobiseyahat.com"], ["kobiseyahat","kobiseyahat.com"],
    ["kobi kolay","kobikolay.com"], ["kobikolay","kobikolay.com"],
  ];
  return known.find(([prefix])=>key===prefix||key.startsWith(prefix+" "))?.[1]??null;
}

export function categoryMailBrand(category:{name:string;mailBrand?:string|null}) {
  const domain=normalizeMailBrand(category.mailBrand)??defaultMailBrand(category.name);
  return { title:domain??(category.name.trim()||"KobiKolay"), href:domain?`https://${domain}`:null };
}
