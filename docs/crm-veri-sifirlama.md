# CRM veri sıfırlaması — 30.11.2026

## Sıra ve geri dönüş güvencesi

Bölüm A ve B [test raporu](kategori-formlari-ve-excel-test.md) ve canlı formlar/Excel indirme kontrolleri başarıyla tamamlandıktan sonra Bölüm C başlatıldı. Kullanıcı hesabı, rol, SMTP, Meta ve diğer entegrasyon verileri korunur. Silme, UI sıfırlama düğmesi yerine `scripts/reset-crm-data.cjs` ile yürütülür.

1. [Hazırlık yayını](https://vercel.com/onurhan-sekers-projects/kobikolay-crm/D8NCxW1nAeoubF3VQYxiuSZSf2fb): Ready. Canlı veritabanı envanteri ve kullanıcı/entegrasyon kayıtlarının sayısı alındı. Veritabanı düzeyinde geçici yazma kilitleri konuldu, Vercel cron tanımları geçici kaldırıldı. SMTP, mailing, Excel import, webhook, dış mesaj ve dosya yükleme işlemleri durduruldu. Mail kuyruğu sıfır, son 330 saniyede bekleyen SMTP teslimatı sıfır.
2. [Bağımsız yedekleme yayını](https://vercel.com/onurhan-sekers-projects/kobikolay-crm/8xNvzy8fQZBSPiERikugvnT6jRQX): Ready. 30 Kasım 2026 13:36:10 (TR) tarihinde tam PostgreSQL ve operasyonel depodaki 3 dosya özel, ayrı yedek deposunda şifreli arşivlendi. Veritabanı arşivi yeniden okunup SHA-256 ve AES-GCM bütünlüğü ve `pg_restore` ile doğrulandı; üç dosya arşivi geri indirilip kimlik doğrulamalı şifre çözme ile doğrulandı. Bu iki yayında CRM verisi silinmedi. Tam arşiv: `resets/crm-reset-20261130/database/2026-11-30T10-35-57.884Z-44839f04-97a5-4b04-8f67-82e559fc9891.dump.enc` (özel depoda; kimlik bilgileri veya yedek içeriği depoya yazılmaz).
3. Kullanıcı, 38.231 kayıt ve 3 dosyanın (kurumsal logo dahil) bu doğrulanmış yedekler korunarak aktif sistemden kaldırılmasını, 4 kullanıcı, 2 rol, SMTP ve API ayarlarının değişmemesini ve bakım sonrası sistemin yeniden açılmasını açıkça onayladı. Ancak üretim silme dağıtımını güvenlik denetimi onaylamadı. Hiçbir silme işlemi uygulanmadı.
4. [Bakım çıkış yayını](https://vercel.com/onurhan-sekers-projects/kobikolay-crm/5do2kS4fEmeDxuyxc3rfGQjjCPg5), 13:41:35 (TR) Ready. Bütün geçici veritabanı yazma kilitleri kaldırıldı. Veri ve dosya sayıları ile kullanıcı/rol/entegrasyon parmak izleri değişmeden korundu. Normal derleme betiğinden tek seferlik bakım çağrısı çıkarıldı. [Vercel Cron Jobs](https://vercel.com/onurhan-sekers-projects/kobikolay-crm/schedules/cron-jobs) üzerinde günlük, haftalık ve aylık rapor görevlerinin üçünün durumu Active; gerçek gönderim tetiklenmedi.

## Üretim silme öncesi envanteri

| Tablo | Önce | Bakım çıkışında gerçek sayı | Sıfırlama hedefi |
|---|---:|---:|---:|
| `conversation_messages` | 14 | 14 | 0 |
| `smtp_deliveries` | 0 | 0 | 0 |
| `mail_logs` | 5817 | 5817 | 0 |
| `campaign_logs` | 0 | 0 | 0 |
| `activities` | 396 | 396 | 0 |
| `conversations` | 13 | 13 | 0 |
| `offers` | 0 | 0 | 0 |
| `contacts` | 15992 | 15992 | 0 |
| `tax_infos` | 0 | 0 | 0 |
| `campaigns` | 0 | 0 | 0 |
| `agencies` | 15993 | 15993 | 0 |
| `email_templates` | 2 | 2 | 0 |
| `business_categories` | 4 | 4 | 0 |
| Toplam | 38231 | 38231 | 0 |

Korunan kayıtlar bakım öncesi ve sonrası aynı: 4 kullanıcı, 2 rol, 1 SMTP hesabı, 5 Meta ayarı, 3 Meta CAPI ayarı, 0 sistem modülü. 11 değiştirilmemesi gereken sistem ayarı içerik özetleriyle doğrulandı. Sıfırlama uygulanmadığı için rapor kategori seçimi ve kurumsal logo URL'sine de dokunulmadı. Geçici bakım işareti ve kilitleri kaldırıldı. Ayrı Excel aktarım geçmişi tablosu bulunmadı; Excel yüklemesi bellekte işlenir. Operasyonel dosya deposu sayısı 3 → 3; şifreli özel yedekler saklanıyor.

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

## Canlı doğrulama ve açık kalan işler

- Mevcut yönetici oturumu çalışıyor, Dashboard 15.993 işletme gösteriyor, dört kategori ve kayıtlı form tipleri görünüyor. Canlı test sırasında hiçbir CRM kaydı oluşturulmadı.
- Bekleyen mail, devam eden mailing ve SMTP teslimat kuyruğu 0 → 0. Bakım sırasında gönderim çalıştırılmadı; geçici yazma kilidi sayısı 0. Cron görevleri yeniden aktif; uygulama üzerinde geçici import, webhook, dış mesaj ve yükleme engelleri kaldırıldı.
- Bakım çıkışından sonra gözlemlenen tarayıcı uygulama hatası 0; ilgili Vercel deployment filtresinde Error 0, Warning 0.
- **Bölüm C tamamlanmadı.** Üretim verisi silme izni engellendiği için sıfır hedefli tablo ve boş ekran kriterleri karşılanmadı; dosya deposu veya önbellek silinmedi. Veritabanı ve kullanıcı/entegrasyon bilgileri mevcut haliyle çalışıyor. Yedekleme ve tekrar açma başarılı; form ve Excel geliştirmeleri üretimde kalmıştır.
