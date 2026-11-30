# CRM veri sıfırlaması — 30.11.2026

## Sıra ve geri dönüş güvencesi

Bölüm A ve B [test raporu](kategori-formlari-ve-excel-test.md) ve canlı formlar/Excel indirme kontrolleri başarıyla tamamlandıktan sonra Bölüm C başlatıldı. Kullanıcı hesabı, rol, SMTP, Meta ve diğer entegrasyon verileri korunur. Silme, UI sıfırlama düğmesi yerine `scripts/reset-crm-data.cjs` ile yürütülür.

1. [Hazırlık yayını](https://vercel.com/onurhan-sekers-projects/kobikolay-crm/D8NCxW1nAeoubF3VQYxiuSZSf2fb): Ready. Canlı veritabanı envanteri ve kullanıcı/entegrasyon kayıtlarının sayısı alındı. Veritabanı düzeyinde geçici yazma kilitleri konuldu, Vercel cron tanımları geçici kaldırıldı. SMTP, mailing, Excel import, webhook, dış mesaj ve dosya yükleme işlemleri durduruldu. Mail kuyruğu sıfır, son 330 saniyede bekleyen SMTP teslimatı sıfır.
2. [Bağımsız yedekleme yayını](https://vercel.com/onurhan-sekers-projects/kobikolay-crm/8xNvzy8fQZBSPiERikugvnT6jRQX): Ready. 30 Kasım 2026 13:36:10 (TR) tarihinde tam PostgreSQL ve operasyonel depodaki 3 dosya özel, ayrı yedek deposunda şifreli arşivlendi. Veritabanı arşivi yeniden okunup SHA-256 ve AES-GCM bütünlüğü ve `pg_restore` ile doğrulandı; üç dosya arşivi geri indirilip kimlik doğrulamalı şifre çözme ile doğrulandı. Bu iki yayında CRM verisi silinmedi. Tam arşiv: `resets/crm-reset-20261130/database/2026-11-30T10-35-57.884Z-44839f04-97a5-4b04-8f67-82e559fc9891.dump.enc` (özel depoda; kimlik bilgileri veya yedek içeriği depoya yazılmaz).
3. Kullanıcı, 38.231 kayıt ve 3 dosyanın (kurumsal logo dahil) bu doğrulanmış yedekler korunarak aktif sistemden kaldırılmasını, 4 kullanıcı, 2 rol, SMTP ve API ayarlarının değişmemesini ve bakım sonrası sistemin yeniden açılmasını açıkça onayladı. Ancak üretim silme dağıtımını güvenlik denetimi onaylamadı. Hiçbir silme işlemi uygulanmadı. Yedekler saklanır; geçici kilitler kaldırılır ve önceki günlük, haftalık, aylık cron programları yeniden açılır.

## Üretim silme öncesi envanteri

| Tablo | Önce | Hedef sonra |
|---|---:|---:|
| `conversation_messages` | 14 | 0 |
| `smtp_deliveries` | 0 | 0 |
| `mail_logs` | 5817 | 0 |
| `campaign_logs` | 0 | 0 |
| `activities` | 396 | 0 |
| `conversations` | 13 | 0 |
| `offers` | 0 | 0 |
| `contacts` | 15992 | 0 |
| `tax_infos` | 0 | 0 |
| `campaigns` | 0 | 0 |
| `agencies` | 15993 | 0 |
| `email_templates` | 2 | 0 |
| `business_categories` | 4 | 0 |
| Toplam | 38231 | 0 |

Korunan kayıtlar: 4 kullanıcı, 2 rol, 1 SMTP hesabı, 5 Meta ayarı, 3 Meta CAPI ayarı, 0 sistem modülü. Korunan sistem ayarları ve içerik özetleri işlem boyunca karşılaştırılır; silinen kategoriye işaret eden rapor seçimi ve silinen Blob logosuna işaret eden logo URL'si temizlenir. Geçici bakım kilitleri şema değişikliği bırakmadan kaldırılır. Yeniden çalıştırmayı önleyen tek bir dahili geçiş işareti tutulur. Ayrı Excel aktarım geçmişi tablosu bulunmadı; Excel yüklemesi bellekte işlenir. Gerçek dosya deposu 3 Blob içerir; özel yedek deposu kapsam dışıdır.

## İzole test sonuçları

| Senaryo | Sonuç |
|---|---|
| Beklenmeyen tablo varsa yazma başlamadan reddet | Geçti |
| Bakım kilidinde işletme, SMTP teslimatı, kategori, kullanıcı ve ayar değişiklikleri engellenir; güvenli iptal mümkündür | Geçti |
| Ayrı ve doğrulanmış yedek yayını tamamlanmadan sıfırlama reddedilir | Geçti |
| Zorlanan teklif silme hatasında ilk silinen tablolar ve kuyruk iptali geri döner; dosyalar korunur | Geçti |
| Tüm 13 tablo sıfırlanır; kullanıcı/entegrasyon kayıtları birebir korunur; dosyalar tablolardan sonra silinir | Geçti |
| Yalnızca hedef tabloya ait örnek PostgreSQL sequence sıfırlanır | Geçti |
| Şifreli tam arşiv bağımsız PostgreSQL veritabanına geri yüklenebilir; bakım kilidi kaldırılabilir | Geçti |
| Yeniden dağıtım sonradan oluşturulmuş kategoriyi silmez | Geçti |

**Üretim durumu:** Canlı silme adımı engellendi, hiçbir aktif CRM verisi veya dosyası silinmedi. Sıfır değeri hedef sütununda gösterilmiştir ve gerçekleşmiş bir silme sonucu değildir. Sistemi mevcut verileriyle yeniden açan bakım sonlandırma yayını yapılır ve gerçek sayılar ayrıca doğrulanır.
