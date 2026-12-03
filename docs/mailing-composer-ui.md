# Tanıtım e-postası gönder penceresi

## Tasarım

`MailingComposer.tsx` var olan Radix dialog ve menü parçaları, CRM Button/Label bileşenleri ve Lucide ikonlarıyla yenilendi. Masaüstü genişliği 780 px, köşe yarıçapı 16 px, ana seçim alanları ve footer butonları 48 px. Mobil ve tablette modal ekran sınırları içinde kalır; içerik ayrı kaydırılırken başlık ve alt işlemler sabit kalır. Stil değişiklikleri yalnızca ilgili bileşenlerdedir; global CSS ve diğer ekranların tasarımı değişmemiştir.

Kategori kartındaki firma sayısı `/api/mailings` üzerinden veritabanından gelir ve silinmiş kayıtları içermez. Şablonlar seçili kategoriyle sınırlıdır. SMTP ayarında her hesap tek kategoriye veya ayrı Sistem kullanımına atanır. Kategorinin tek aktif hesabı otomatik gelir; mailing penceresinden değiştirilemez. Atamasız ve pasif hesaplar gönderimde kullanılmaz.

Eksik şablonda iki ayrı bağlantı vardır:

- Şablon oluştur: mevcut şablon düzenleyicisini hedef kategori önceden seçili olarak açar.
- Mevcut şablonu ata: kategoriye atanmamış şablonu bağlar. Başka kategoriye bağlı şablon seçilirse mevcut kategori ve geçmiş korunarak içerik hedef kategoriye kopyalanır.

SMTP ayarları mevcut entegrasyon ekranına yönlendirir. Bağlantılar ayrı sekmede açıldığından mevcut mailing seçimi kaybolmaz. Sekmeye geri dönüldüğünde ve pencere görünür durumdayken arka planda güncel seçenekler yeniden alınır. Manuel yenileme de mümkündür. Değişen seçenek veya kayıt sayısı eski önizlemeyi geçersiz kılar.

## Gönderim güvenliği

`MailingRecipientPreview` seçili firma sayısı, biçimsel olarak geçerli e-posta adresli firma sayısı, mevcut güvenlik kontrollerinden geçen alıcı sayısı ve atlanacak firma sayısını ayrı gösterir. Gerçek uygunluk, gönderim planı, hesap/kategori, şablon, gönderen, önceden bekleyen kuyruk ve atlama gerekçeleri mevcut sunucu sonuçlarından alınır.

Şablon ve kategoriye atanmış aktif gönderici olmadan önizleme, uygun alıcı ve geçerli önizleme olmadan onay yapılamaz. Pasif eylemin gerekçesi footer'da yazılıdır. Mevcut güvenlik kilidi, limitler, tekrar gönderim engeli, yetkilendirme ve sunucu onay imzası korunur. Önizleme, onay, kuyruk rezervasyonu ve SMTP teslimi sırasında aynı kategorinin atanmış tek hesabı doğrulanır. Eski uyumsuz kuyruklar başka hesaba geçirilmez. İstemci işlem kilidi çift tıklamayı engeller; aynı önizlemenin yeniden onay denenmesinde aynı işlem kimliği kullanılır.

## İlgili dosyalar

| Dosya | Değişiklik |
| --- | --- |
| `src/components/mailings/MailingComposer.tsx` | Modal tasarımı, seçim, yükleme, güvenli onay ve canlı yapılandırma yenilemesi |
| `src/components/mailings/MailingRecipientPreview.tsx` | Sayaçlar, gönderim özeti, plan ve uyarılar |
| `src/components/mailings/mailing-composer-state.ts` | Seçim koruması ve onay koşulları |
| `src/components/mailings/MailingTemplateAssignment.tsx` | Hedef kategoriye şablon atama/kopyalama |
| `src/app/(authenticated)/mail-sablonlari/page.tsx`, `MailTemplatesClient.tsx`, `actions.ts` | Yalnızca modal bağlantıları için hedef kategoriye özel oluşturma/atama girişleri |
| `src/app/api/mailings/route.ts`, `src/services/SmtpService.ts` | Gerçek firma sayısı ve yapılandırma sürümleri |
| `src/app/api/bulk/route.ts`, `src/services/BulkMailing.ts`, `src/lib/bulk/policy.ts` | Önizlemeye gerçek seçili/geçerli adresli firma sayılarının eklenmesi; aynı e-posta doğrulaması |
| `tests/mailing-composer.test.cjs`, `scripts/test-mailing-composer-*.{cjs,py}`, `scripts/test-bulk-mailing.cjs` | İzole birim, tarayıcı ve mailing regresyonları |

Veritabanı şeması veya yeni ortam değişkeni/bağımlılık gerekmez.

## Test yöntemi

Tarayıcı testleri yalnızca localhost `mailing_modal_fixture` veritabanı ve yerel Next production build ile çalışır. Fixture SMTP bağlantısı sadece loopback doğrulamaya izin verir, bütün mesaj teslimlerini reddeder. Gönderim onayının istemci davranışı tarayıcıda kesilen test isteğiyle doğrulanır; gerçek kuyruk çağrısı yapılmaz. Sunucu gönderim regresyonları ayrı `bulk_test` veritabanı ve sahte SMTP sunucusunda çalışır.

Test kapsamı: 1440, 768 ve 390 px; iki eksik yapılandırma, şablon ve SMTP ekleme; mevcut şablon atama/kopyalama; otomatik yenileme; pasif ve diğer kategoriye ait SMTP hesaplarının dışlanması; otomatik tek gönderici; uygun/geçerli/atlanan firma sayıları; sıfır uygun alıcı; şablon seçimi; eski önizleme geçersizleşmesi; duraklatma; çift tıklama ve aynı işlem kimliğiyle yeniden deneme; kategori erişim yetkisi.

| Doğrulama | Sonuç |
| --- | --- |
| Masaüstü 780 px, tablet 768 px, mobil 390 px | Geçti; 16 px radius, 48 px alt butonlar, içerik taşması yok |
| Eksik şablon, eksik SMTP, ikisi eksik, tam yapılandırma | Geçti |
| Gerçek oluşturma, atama, kaynak şablon korunması, SMTP kaydı ve otomatik yenileme | Geçti |
| Birden fazla şablon seçimi, kategoriye ait tek SMTP, pasif hesap dışlama, değişiklikte eski onay iptali | Geçti |
| Veritabanı sayaçları | Geçti; 4 kayıt (silinmiş firma hariç), 3 geçerli adresli firma, 2 uygun ve 2 atlanan |
| Sıfır uygun alıcı ve duraklatma | Geçti; onay pasif ve gerekçesi görünür |
| İstemci onay/loading/çift tıklama/aynı kimlikle yeniden deneme | Geçti; kesilen test isteği, gerçek kuyruk yok |
| Kategori erişimi | Geçti |
| Var olan mailing güvenlik regresyonları | 12/12 geçti; yalnızca yerel sahte SMTP |
| Birim testleri, TypeScript, production build | 21/21, başarılı |
| İlgili dosyalarda ESLint | Hata ve uyarı yok |

Tüm depo lint taramasında kapsam dışı mevcut 129 hata ve 62 uyarı kalmıştır. İzole fixture doğrulamasında gerçek mail, mail logu, gönderim ve kuyruk kaydı sayısı sıfırdır.
