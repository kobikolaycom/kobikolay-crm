# İşletme çalışma alanı

## Veri modeli ve geçiş

- `Business` ortak işletme kimliği, ortak form ve iletişim değerlerinin kaynağıdır.
- Mevcut `Agency.id` değerleri kategori ilişkisinin kimliği olarak korunur. Temsilci, satış aşaması, aktif/pasif durum, ret kaydı, aktivite, mail, not ve diğer ilişkiler bu kimlikte tutulur.
- Mevcut rapor ve mailing servislerinin kullandığı ortak Agency/Contact alanları, ortak işletme düzenlenirken aynı transaction içinde güncellenir. Kategoriye özgü geçmiş bu güncellemeye dahil edilmez.
- `20261201_business_workspace/migration.sql` eklemeli ve yeniden çalıştırılabilir bir geçiştir. Eski kimlikler, kişiler, kategoriler ve geçmişler silinmez. Sadece güvenilir belge veya tam iletişim eşleşmesi bulunan, ortak alanları çakışmayan ve kategorileri farklı eski kayıtlar aynı ortak kimliğe bağlanır. Çelişen veriler birleştirilmez; Excel önizlemesinde belirsiz eşleşmeler raporlanır. Eski satış aşamaları tahmin edilmez.
- Vercel build komutu mevcut `prisma/deploy.sh` üzerinden geçişi otomatik uygular. Yeni gizli anahtar/servis gerekmez; mevcut Auth.js anahtarı onay imzalarında kullanılır. Önceki sürüme kod bazında geri dönüş için eski alanlar korunur. Ortak tabloyu silen otomatik rollback uygulanmaz.

## İşletme ekranı

- Genel, Mailing ve Satış ve arama görünümleri, kategori bazlı sunucu sorgusu ve 25/50/100/250 kayıtlık sayfalama.
- Ekran ilk erişilebilir kategoriyle açılır. Liste, filtreler, toplu seçim ve Excel çıktısı seçilen kategorideki kayıtları kullanır. Kategorisiz kayıtlar listelenmez.
- Sütunlar, yoğunluk ve kaydedilmiş görünümler kullanıcı hesabında saklanır. Aktif kategori, arama ve filtreler URL'de tutulur.
- Detay panelinde ortak düzenleme, kategoriye bağlı temsilci, satış aşaması, arama, not ve takip işlemleri.
- Mevcut sayfa seçimi, açık filtreli tüm kayıt seçimi ve hariç tutmalar ayrı tutulur. Filtreli seçim sunucuda çözülür. Silme/kategori çıkarma/atama işlemleri sunucu önizlemesi ve onay imzasıyla yapılır.
- Excel form tipinden üretilen şablon, alan eşleme ve önizleme, ayrı yeni/bağlanan/mevcut/hatalı kayıt sayıları. Eski kısa Excel şablonları şehir sütunu olmadan da okunabilir. Kategori dışa aktarımında form sütunları Veri sayfasında, kategoriye özel süreç bilgileri ayrı sayfadadır.
- Mailing, mevcut onay ve kuyruk güvenlik katmanını kullanır. Bu geliştirme yeni gönderim servisi veya otomatik mail başlatmaz.

## İzole doğrulama

Testler canlı CRM'e bağlanmaz. `scripts/test-business-workspace.cjs` yalnızca localhost üzerindeki `agency_workspace_fixture` veritabanına izin verir. Önce bir önceki sürümün şemasını boş bir PostgreSQL veritabanına uygulayıp `seed` aşamasını çalıştırın; geçiş iki kez uygulanır ve 15.025 sentetik işletme eklenir. Ardından yerel production build'i başlatıp:

```sh
node --import tsx scripts/test-business-workspace.cjs api
python scripts/test-business-workspace-ui.py
node --import tsx scripts/test-business-workspace.cjs mail-preview
```

Tarayıcı testleri 1440, 1280 ve 390 pikselde yapılır. İkinci tarayıcı çalıştırmasından önce `reset-ui` aşaması yalnızca bu sentetik fixture'ın tercihlerini ve test kayıtlarını sıfırlar. `mail-preview` herhangi bir gerçek gönderim yapmaz; kapalı yayın kilidini doğrular.

Kapsam: ortak kimlik ve kategori izolasyonu, tekrarlanan Excel aktarımı, çakışma koruması, birleşik filtreler, Türkçe arama, sayfalama, satış notu ve takip, ortak düzenleme, kısmi silme/çıkarma sonuçları, yetki, seçili/filtreli Excel, mailing önizleme ve kayıtlı tercihler.

Yerel doğrulama sonuçları:

| Kontrol | Sonuç |
| --- | --- |
| Eski şemadan geçiş (iki kez), Prisma şema farkı | Başarılı; fark yok, eski kimlikler ve geçmişler korundu |
| Ortak işletme ve ayrı kategori süreçleri, Excel tekrar aktarımı | Başarılı |
| 15.025 işletmeli kombinasyon sorgusu | Başarılı; filtreli sorgu yaklaşık 396 ms (yerel PostgreSQL) |
| Filtreli Excel: 7.511 kayıt, seçili Excel: 1 kayıt | Başarılı; sayaç ve satır sayısı eşleşti |
| Kategori çıkarma ve tam silme, geçmiş koruması, kısmi sonuç, yetki | Başarılı (yalnızca sentetik kayıtlar) |
| Gerçek tarayıcı: 1440/1280/390 piksel, panel odak/kaydırma, filtre ve seçim | Başarılı |
| Mevcut seyahat acentesi/üç kategori Excel ve kısa form sektör regresyonu | Başarılı |
| Mailing T-1–T-12, kuyruk kilidi, seçili filtre önizlemesi | Başarılı; yalnızca sahte/loopback SMTP, gerçek gönderim yok |
| TypeScript, production build, birim testler | Başarılı; 16/16 birim testi |

ESLint yapılandırması kurulu Next.js sürümünün flat config biçimine güncellendi. Değiştirilen dosyalarda lint hatası yoktur; eski sidebar logo görüntülerine ait dört uyarı devam eder. Tüm depodaki kapsam dışı eski lint hataları ayrıca korunmuştur.

Yeni şema ile eski modeldeki tek seferlik sıfırlama betiği doğrudan yeniden kullanılmamalıdır. Gelecekte ayrı bir yetkili veri sıfırlaması istenirse ortak işletme tablosu ve o tarihteki tüm güncel kuyruk tabloları ayrıca envantere alınmalıdır.
