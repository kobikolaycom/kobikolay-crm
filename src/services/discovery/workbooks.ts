import * as XLSX from "xlsx";
import { mapSearchLink, OSM_CREDIT, OSM_LICENSE, type OpenDiscoveryRecord } from "@/lib/discovery-data";

export const discoveryHeaders=["İşletme adı","Adres","Ülke","İl","İlçe","Mahalle","Sektör","Telefon","E-posta","Web sitesi","Instagram kullanıcı adı","Instagram bağlantısı","Google Haritalar arama bağlantısı (doğrulanmamış)","Kaynak işletme bağlantısı","Telefon kaynağı","E-posta kaynağı","Instagram kaynağı","Gözlem tarihi (UTC)","Kaynak / atıf","Lisans"];
export function discoveryCells(record:OpenDiscoveryRecord){
  return [record.companyName,record.address,record.country,record.province,record.district,record.neighborhood,record.sector,record.phone,record.email,record.website,
    record.instagramUsername,record.instagramUrl,mapSearchLink(record),record.sourceUrl,record.phoneSource,record.emailSource,record.instagramSource,record.observedAt,OSM_CREDIT,OSM_LICENSE];
}
function csvCell(value:string){
  const safe=/^[\s\uFEFF]*[=+@-]/.test(value)||/^[\t\r\n]/.test(value)?"'"+value:value;
  return '"'+safe.replace(/"/g,'""')+'"';
}
export function discoveryCsv(records:OpenDiscoveryRecord[]){
  return "\uFEFF"+[discoveryHeaders,...records.map(discoveryCells)].map(row=>row.map(csvCell).join(",")).join("\r\n");
}
export function discoveryWorkbook(records:OpenDiscoveryRecord[]){
  const workbook=XLSX.utils.book_new();
  const data=XLSX.utils.aoa_to_sheet([discoveryHeaders,...records.map(discoveryCells)]);
  data["!cols"]=[42,48,20,20,22,25,25,24,35,40,25,45,52,45,45,45,45,26,35,45].map(wch=>({wch}));
  XLSX.utils.book_append_sheet(workbook,data,"İşletmeler");
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
    ["Kaynak","Kullanım koşulu"],[OSM_CREDIT,OSM_LICENSE],["Veri lisansı","Open Database License (ODbL) 1.0; dışarıya veri paylaşımında atıf ve uygulanabilir aynı lisans şartlarını koruyun."],
    ["Web sitesi bilgileri","İşletmenin erişimine izin verilen açık iletişim sayfalarında yayınladığı kurumsal bilgiler; kaynak bağlantıları her satırdadır."],
    ["Google Haritalar","Arama bağlantısı bağımsız açık kaynak verisinden oluşturulur; doğrulanmış Google Places kaydı değildir. Google Places sonuçları bu dosyaya alınmaz."],
    ["İletişim","Herkese açık iletişim bilgisi elektronik pazarlama onayı değildir. Gönderimden önce izin ve uygulanabilir kuralları kontrol edin."],
  ]),"Kaynak ve lisans");
  return XLSX.write(workbook,{type:"buffer",bookType:"xlsx",compression:true}) as Buffer;
}

// Preserve the form-specific worksheet columns of the existing CRM exports.
export function appendDiscoverySources(workbook:XLSX.WorkBook,sources:{businessId:string;record:OpenDiscoveryRecord}[]){
  if(!sources.length)return;
  const sheet=XLSX.utils.aoa_to_sheet([["CRM işletme kimliği",...discoveryHeaders],...sources.map(source=>[source.businessId,...discoveryCells(source.record)])]);
  XLSX.utils.book_append_sheet(workbook,sheet,"Keşif kaynakları");
}
