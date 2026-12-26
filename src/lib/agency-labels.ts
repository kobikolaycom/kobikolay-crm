export const mailStateLabels:Record<string,string> = {
  none:"Gönderim yok",SENT:"SMTP kabulü",PENDING:"Bekliyor",QUEUED:"Kuyrukta",DISPATCHING:"İşleniyor",
  FAILED:"Başarısız",ERROR:"Hata",REJECTED:"Reddedildi",BOUNCED:"Geri döndü",COMPLAINT:"Şikâyet",SKIPPED:"Atlandı",
};
export const engagementLabels:Record<string,string> = {
  no_mail:"Gönderim yok",sent_only:"Gönderildi",opened:"Açıldı",clicked:"Link tıklandı",
  demo_clicked:"Demo linkine tıklayanlar",demo_no_click:"Demo linki gönderildi, tıklama kaydı yok",
  pending:"Bekliyor",failed:"Başarısız",unsubscribed:"Abonelikten ayrıldı",unknown:"Bilinmiyor",
};
export const callLabels:Record<string,string> = {
  none:"Henüz aranmadı",unknown:"Sonuç kaydedilmedi",REACHED:"Ulaşıldı",NO_ANSWER:"Cevap yok",
  BUSY:"Meşgul",WRONG_NUMBER:"Yanlış numara",GOOD:"İyi",NORMAL:"Tekrar aranacak",BAD:"Olumsuz",
};
export const callOutcomeOptions = (["REACHED","NO_ANSWER","BUSY","WRONG_NUMBER","GOOD","NORMAL","BAD"] as const)
  .map(value => ({ value, label: callLabels[value] }));
export const agencyStatusLabels:Record<string,string> = {
  ACTIVE:"Aktif",PASSIVE:"Pasif",LEAD:"Potansiyel",BLOCKED:"Engelli",REJECTED:"Reddedildi",DELETED:"Silindi",
};
export function turkeyDate(value?:string|Date|null,includeTime=false) {
  return value ? new Date(value).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit",
    ...(includeTime?{hour:"2-digit",minute:"2-digit"}:{})}) : "—";
}

