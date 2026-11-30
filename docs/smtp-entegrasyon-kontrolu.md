# SMTP hesapları ve mailing göndericisi

## Değişiklik öncesi envanter

| Soru | Önceki sürümde bulunan davranış |
|---|---|
| Kaç SMTP hesabı tanımlanabiliyordu? | Tek bir ayar grubu vardı. Yeni değerler önceki hesabın üzerine yazılıyordu. |
| Mailing göndericisi seçiliyor muydu? | Tüm gönderimler aynı SMTP ayarını kullanıyordu. |
| Hangi hesaptan gönderildiği biliniyor muydu? | Mail kaydındaki `sentById` işlemi yapan CRM kullanıcısını gösteriyordu. SMTP hesabı kaydedilmiyordu. |
| Şifreler nerede tutuluyordu? | SMTP şifresi ve API tokenları PostgreSQL’de `system_settings.value` içinde düz metin olarak tutuluyor, eski ayarlar servisi bunları tarayıcıya döndürüyordu. |
| Form neredeydi? | Ayarlar → Entegrasyonlar sayfasında tüm bağlantıların formları birlikte bulunuyordu. |

| Eski bağlantı | Alanlar | Değerlendirme ve değişiklik |
|---|---|---|
| E-posta (SMTP) | Gönderen adı, gönderici e-posta adresi, sunucu, port, bağlantı güvenliği, kullanıcı adı, şifre | Yedi alan da gerekli. Eski gönderim servisi güvenliği porttan çıkarıyordu. Yeni servis seçilen güvenlik türünü kullanıyor. |
| E-posta (SMTP) | Test alıcı adresi | Gereksiz. Kalıcı ayarlarda kullanılmıyordu. Yeni test sunucuyla bağlantı kurup oturum açıyor. |
| E-posta (SMTP) | Hesap adı, yanıt adresi, aktif/pasif | Eksikti. Hesap adı zorunlu, yanıt adresi isteğe bağlı. Yeni hesap aktif açılıyor. |
| WhatsApp Business | Telefon numarası kimliği, erişim tokenı, webhook doğrulama tokenı | Telefon numarasının Graph API üzerinden okunmasıyla bağlantı sınanıyor. |
| Meta / Instagram | Uygulama kimliği, uygulama sırrı, sayfa erişim tokenı, Instagram işletme kimliği, webhook doğrulama tokenı | Bağlantı testi hem uygulama kimliğini hem Instagram hesabına erişimi doğruluyor. |
| Meta Conversions API | Veri kümesi kimliği, erişim tokenı, isteğe bağlı test olay kodu | Test kodu girilirse test olayı gönderiliyor. Kod boşsa veri kümesine okuma isteği yapılıyor. |

## Değişen dosyalar ve kullanım

| Dosya veya dizin | Görevi |
|---|---|
| `src/app/(authenticated)/settings/integrations/`, `src/app/api/settings/integrations/`, `src/lib/integrations/fields.ts` | URL ile açılan dört sekme, yalnızca ilgili alanlar, doğrulama, test sonucu ve zamanı, kaydet/vazgeç. Eski iki test adresi ortak yetkili servise taşındı. |
| `src/app/(authenticated)/settings/{page.tsx,SystemMode.tsx}` | Mevcut test modu ve bakım kontrollerini genel ayarlarda gösteriyor. |
| `src/services/{IntegrationService,SmtpService,SystemSettingService}.ts`, `src/lib/integrations/crypto.cjs` | Bağımsız hesap yönetimi, API testleri, sırların şifrelenmesi, çakışan düzenlemelerin denetimi ve kullanımda olan hesabın silinmesine karşı kontrol. |
| `src/lib/webhook-verify.ts`, `src/app/api/webhooks/`, `src/services/{InstagramService,MetaConversionsService}.ts` | Saklanan anahtarlarla doğrulama ve hassas verileri içermeyen hata kayıtları. |
| `src/components/mailings/MailingComposer.tsx`, `src/app/(authenticated)/agents/`, `src/app/api/mailings/`, `src/services/{MailingService,PitchService,CampaignService}.ts` | İşletmeler listesinden veya işletme detayından kategoriye ait şablon ve aktif gönderici seçimi, alıcı onayı ve kesilen mailingi yönetme. |
| `src/services/{MailService,AgencyService,DashboardService}.ts`, `src/components/mailings/DeliveryHistory.tsx`, `src/app/(authenticated)/{offers,activities}/page.tsx` | Teslim sırasında kullanılan hesabı kaydetme ve gönderim geçmişlerinde gösterme. Hesap silinse de geçmişteki ad ve adres saklanıyor. |
| `prisma/schema.prisma`, `prisma/migrations/20261130_smtp_accounts/`, `package.json`, `vercel.json` | Hesaplar, gönderim kayıtları, mailing ilerleme bilgisi, şifreli tam yedek ve geri yükleme, üretim derlemesinde geçiş ve anahtar kontrolü. |
| `tests/integration-secrets.test.cjs` | Şifreleme, yanlış anahtar, bozuk veri ve hesaplar arasında şifreli değerin taşınması için birim testleri. |

## İzole test sonuçları

Testlerde PostgreSQL, üretim modunda çalışan CRM, Chromium, iki ayrı SMTP test sunucusu ve yerel Graph API yanıtları kullanıldı. Alıcılar test alan adındaydı.

| Senaryo | Beklenen ve gözlenen sonuç | Durum |
|---|---|---|
| Sekme, adres, yenileme | Eski adres E-posta sekmesine yönlendi. Dört sekmede doğru alanlar açıldı. Yenilemede seçili sekme korundu. | Geçti |
| Kaydedilmemiş değişiklik | Sekmeye tıklamada ve tarayıcının geri düğmesinde uyarı çıktı. Kaydet yalnızca o entegrasyonu güncelledi. Vazgeç eski değeri korudu. | Geçti |
| SMTP hesapları ve formu | İki farklı sunucuda kimlik doğrulama başarılı oldu. Ulaşılamayan üçüncü hesap gerekçe ve test saatiyle kaydoldu. Şifre düzenlemede boştu. Eksik alanların ayrı uyarıları çıktı. | Geçti |
| Bağlantı güvenliği | SSL/TLS ve STARTTLS bağlantıları kuruldu. STARTTLS zorunluyken şifresiz sunucu reddedildi. Kayıtlı şifre farklı SMTP sunucusu için kullanılamadı. | Geçti |
| API sekmeleri | Üç entegrasyonda başarı, birinde yetki reddi işlendi. Son test saati ve hata nedeni gösterildi. Form verileri ve hata yanıtları kaydedilmiş sırları içermedi. | Geçti |
| Kategori, şablon ve alıcı | Başka kategoriye ait şablon ve genel şablon reddedildi. Diğer kategorideki işletme ve abonelikten çıkan alıcı önizleme dışında kaldı. Gönderim anında değişen abonelik tercihi de uygulandı. | Geçti |
| Aktif hesap seçimi | Sıfır aktif hesapta ayar bağlantısı çıktı. Tek aktif hesap otomatik seçildi. İki aktif hesapta seçim boştu. Pasif hesap göndericide görünmedi ve API’de reddedildi. | Geçti |
| Onay ve tekrar | Alıcılar ve sayıları özette görüldü. Aynı onay iki defa geldiğinde tek mailing oluşturuldu. Aynı alıcıya üç eşzamanlı istek tek teslim oluşturdu. | Geçti |
| SMTP hatası ve kullanıcı kararı | İkinci alıcı reddedildiğinde gönderim durdu. Hesap değişmedi. Aynı hesapla devam edildiğinde üç alıcıya birer e-posta ulaştı. Ayrı denemelerde alıcı atlama ve kalanları durdurma doğrulandı. Belirsiz teslim kendiliğinden tekrarlanmadı. | Geçti |
| Kullanımdaki hesabı silme ve geçmiş | Açık veya duraklatılmış mailing’de silme engellendi. Tamamlanınca hesap silinebildi. Gönderici, mailing ve işlem geçmişinde görünmeye devam etti. Dört SMTP kabulüne karşılık dört başarılı teslim kaydı vardı. | Geçti |
| Yetkiler ve Excel | Yönetim yetkisi olmayan kullanıcı entegrasyonlara erişemedi. Başkasının mailing’i yönetilemedi. İşletme Excel dosyasında beklenen altı işletme sütunu vardı. | Geçti |
| Veritabanı geçişi ve geri yükleme | Şifreli tam yedekten boş veritabanına eski SMTP ayarı ve altı işletme geri yüklendi. Geçişte bir SMTP hesabı ve altı API sırrı şifrelendi. Geçiş tekrarında hesap çoğalmadı. Yanlış anahtar, değiştirilmiş yedek ve düz metin sır yazımı reddedildi. | Geçti |
| Derleme | Birim testleri ile üretim derleme zinciri, SMTP geçişi ve önceki şablon geçişinin kontrolleriyle tamamlandı. | Geçti |

Üretime özgü doğrulama için Vercel proje erişimi, üretim anahtarı ve canlı veritabanı kullanılır. Yukarıdaki sonuçlar izole test ortamına aittir. Geçiş ve geri dönüş adımları [geçiş kılavuzunda](../prisma/migrations/20261130_smtp_accounts/README.md) bulunur.
