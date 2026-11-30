# İşletme kategorisi form tipleri ve Excel

## Değişiklikler

| Dosya veya dizin | Değişiklik |
|---|---|
| `prisma/schema.prisma`, `prisma/migrations/20261130_business_form_types/` | Zorunlu ve değiştirilemeyen form tipi. Eski kategorilerin kayıtlı görünümü bir defaya mahsus geçişte korunur. Üretim geçişi özel depoya doğrulanmış şifreli tam yedek alır. |
| `prisma/migrations/20261130_smtp_accounts/{apply,vercel-backup}.cjs`, `prisma/deploy.sh`, `vercel.json` | Mevcut özel yedek mekanizmasının form tipi geçişinde yeniden kullanılması. Vercel komut uzunluğu sınırına uygun ortak üretim derleme betiği. |
| `prisma/seed.ts`, `prisma/migrate-categories.ts` | Önceden tanımlı kurulum kayıtları açık form tipi sağlıyor. |
| `src/services/BusinessCategoryService.ts`, `src/app/(authenticated)/categories/` | Kategori form tipi seçimi ve saklanması, kayıt sonrası salt okunur gösterim. |
| `src/lib/business-forms.ts` | Her formun alan sırası, etiketi, zorunluluğu, örnek değeri ve biçim bilgisi için ortak tanım. |
| `src/app/(authenticated)/agents/{AgentsTableClient.tsx,actions.ts,[id]/AgencyDetailClient.tsx}` | Ekleme, düzenleme ve detayda kayıtlı form tipi; kısa form düzenlemelerinde eski detay verilerinin korunması. |
| `src/lib/business-excel.ts`, `src/app/api/agencies/import/` | Kategoriye göre Veri ve Açıklama sayfalarından örnek dosya, başlık doğrulaması, örnek satır atlama, tutarlı işletme/kişi içe aktarımı. |
| `src/app/api/agencies/export/route.ts`, `src/services/agency-list.ts` | Liste filtrelerini koruyarak form tipine uygun tam veya kısa Excel sütunları. |
| `tests/business-forms.test.cjs` | Ortak alan tanımı, örnek ve dışa aktarma uyumu, hatalı başlıklar için kalıcı birim testleri. |

## Form alanları

Seyahat Acentesi Formu: Firma Adı *, TÜRSAB / Belge No *, Yetkili Kişi, Telefon *, E-posta *, Adres, İl, İlçe, Web Sitesi, BTK Bölgesi.

Kısa Form: İşletme adı *, Adres, Telefon *, E-posta *, Yetkili kişi adı.

Yıldız zorunlu alanı belirtir. Seçili kategori Excel dosyasının bağlamıdır; ayrıca kategori sütunu gerekmez.

## Test sonuçları

| Test | Gerçek sonuç | Durum |
|---|---|---|
| T-A1 | Form tipi seçilmeden kaydetme düğmesi kapalı. Veritabanı da türü boş olan kaydı reddetti. | Geçti |
| T-A2 | Oteller Avrupa ve Güneş İş Ortakları TRAVEL_AGENCY türüyle on alanı açtı, kayıtlar bu alanlarla oluştu. | Geçti |
| T-A3 | Seyahat Acentesi adlı SHORT kategorisinde yalnızca beş alan açıldı. | Geçti |
| T-A4 | Düzenleme ekranı form tipini salt okunur gösterdi. PostgreSQL tür değişimini reddetti. Kategori adı değişse de tür aynı kaldı. | Geçti |
| T-A5 | Çalışan kaynak kodda eski ad/slug sınıflandırma işlevleri ve ad üzerinden form seçimi araması sıfır sonuç. Eski davranışın bir defalık aktarımı yalnızca tarihli SQL geçişinde bulunur. | Geçti |
| T-A6 | Excel penceresinde kategori boşken indirme ve yükleme kapalı. Kategorisiz indirme API'si HTTP 400 döndürdü. | Geçti |
| T-A7 | İki örnek dosyanın başlıkları ve sırası, ortak tanım ve karşılık gelen dışa aktarım ile eşleşti. Açıklama sayfalarının her alanı doğrulandı. | Geçti |
| T-A8 | İki doldurulmuş dosya tarayıcıdan yüklendi. İki işletme doğru kategorilere kaydedildi. Başında ÖRNEK olan satırlar atlandı ve her yüklemede sayı gösterildi. | Geçti |
| T-A9 | Eksik, değiştirilmiş, fazla, yinelenmiş ve yanlış sıradaki sütunlar HTTP 400 ile reddedildi. Başka formun dosyası da reddedildi. Ön/son kayıt sayısı aynıydı. | Geçti |
| T-A10 | İki XLSX, bağımsız OpenPyXL okuyucu ve ZIP/XML denetiminden geçti. LibreOffice Calc dosyaları açıp yeniden kaydetti ve her iki sayfadaki tüm değerler eşleşti. Türkçe karakterler ve metin biçiminde baştaki sıfırlar korundu. | Geçti |
| T-A11 | Tam form 10, kısa form 5 sütunla yalnızca seçili kategorinin filtreli kayıtlarını verdi. | Geçti |

24 uçtan uca kontrol ve 7 birim testi başarılı. Eski kısa form işletmesi düzenlendiğinde eski belge numarası, web sitesi, BTK ve il bilgisi korundu. Mükerrer belge numarası içe aktarılmadı ve yabancı anahtarsız kişi oluşmadı. Türkçe işletme araması ve filtreli Excel satır sayısı eşleşti. Yeni kategoriye bağlanan şablonla bir test e-postası, seçili gönderici üzerinden izole SMTP sunucusuna ulaştı. Üretim veritabanına test kaydı veya ileti eklenmedi.

## Üretim yayını (Bölüm B)

- [PR #4](https://github.com/kobikolaycom/kobikolay-crm/pull/4) ve `b70a2819d812938540159543884cdf65fab3a6db` üretime alındı. [Vercel dağıtımı](https://vercel.com/onurhan-sekers-projects/kobikolay-crm/JAthHHsPebFJNC3QRJBnnNvQnJoX) Ready; zorunlu/değişmez form tipi geçişi doğrulandı.
- Canlı oturumda kategoriler listelendi. Yeni kategori ekranında tür seçilmeden kaydetme kapalı, iki tür seçildiğinde açık; taslak kaydedilmeden kapatıldı.
- Canlı Seyahat Acenteleri TR formunda 10, B2B Sistemi TR kısa formunda 5 alan açıldı.
- Kategorisiz indir/yükle devre dışı. Canlıdan indirilen iki `.xlsx` ayrı ayrı açıldı: Veri ve Açıklama sayfaları, sırasıyla 10/5 alan, ÖRNEK satırı, Türkçe başlıklar ve 11/6 açıklama satırı doğrulandı.
- Canlıda kayıt oluşturulmadı. A ve B tamamlandıktan sonra veri sıfırlaması hazırlığı başladı.
