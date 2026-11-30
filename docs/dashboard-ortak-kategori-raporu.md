# Dashboard ve İşlem Geçmişi — ortak kategori filtresi

Tarih: 30.11.2026. Kategori seçilmemişken rapor verisi veya Excel düğmesi render edilmez. Seçim iki ekranın adresinde `kategori=ID` ile taşınır; kategori değiştiğinde tarih/tür/temsilci ve sayfa sıfırlanır. `category_id` rapor API'lerinde zorunludur. Çoklu kategori kimliği ve `all` reddedilir.

## Değiştirilen dosya grupları

| Dosya / dizin | Değişiklik |
|---|---|
| `src/app/(authenticated)/dashboard/{page,loading}.tsx` | Tek kategori seçici, beş doğru toplam, seçili kategoriye bağlı sohbetler, görevler ve son işlemler; eski global kart sorguları yok. Eski görev panelinin tarihe göre sekmeleri ve `DashboardTasksClient.tsx` kaldırıldı. |
| `src/app/(authenticated)/activities/{page,loading}.tsx` | 50 kayıtlık sayfalama, toplam sayaç, tarih, işlem türü ve temsilci filtreleri, Excel, kategoriye özel boş durum. |
| `src/components/reports/` | Aranabilir Türkçe-duyarsız kategori seçici, ortak seçim bağlamı, filtreler, kategoriye ait işlem tablosu ve arka plan Excel indirme bileşeni. |
| `src/components/layout/sidebar.tsx`, `src/app/(authenticated)/layout.tsx` | İki ekran arasında ortak kategori kimliği ile navigasyon. |
| `src/lib/report-access.ts`, `src/lib/report-params.ts` | Güncel rol ve aktif kullanıcı kontrolü, kategori zorunluluğu, URL/filtre doğrulama, İstanbul gün sınırları. |
| `src/services/category-report.ts`, kaldırılan `src/services/DashboardService.ts` | Sunucuda kategori ve tarih kapsamı; gerçek SQL toplama, sabit sıralama, CALL_LOG/görev/hatırlatıcı/not/mail/kampanya alıcısı birleşik işlem listesi, sayfalı satırlar. |
| `src/app/api/dashboard/route.ts`, `src/app/api/activities/route.ts` | Kategori kimliği zorunlu ve erişim kontrollü rapor uçları; 400/403 statüleri. |
| `src/services/report-workbook.ts`, `src/services/report-export.ts`, `src/app/api/reports/export/` | Arka plan Excel işi, sahiplik/kategori doğrulaması, tutarlı okuma, Özet ve İşlemler sayfaları, gerçek toplamla satır sayısı uyuşmazsa dosyayı yayımlamama, özel indirme. |
| `src/app/(authenticated)/settings/roles/`, `src/app/(authenticated)/settings/users/` | Rolün raporlarda tüm kategorilere veya seçili kategorilere erişimi. Yetkisiz rol/personel yönetimi sunucuda reddedilir. Super Admin her kategoriye erişir. |
| `src/components/mailings/DeliveryHistory.tsx`, `src/app/(authenticated)/offers/page.tsx` | Genel SMTP teslimat geçmişi yalnızca mailing/teklif merkezinde kalır. İşlem geçmişine işletmeye bağlı müşteri maili kayıtları dahil edilir. |
| `prisma/schema.prisma`, `prisma/migrations/20261130_category_reports/`, `prisma/deploy.sh` | Rol kapsamı alanları, geçici özel rapor dosya tablosu, 13 indeks ve üretim öncesi şifreli geri okunabilir PostgreSQL yedeği. Mevcut rol ve işletme kayıtları değişmez. |
| `src/app/api/cron/report/route.ts` | Var olan günlük rapor görevi, süresi dolan üretilmiş Excel dosyalarını da temizler; cron saatleri ve gönderim akışı değişmez. |
| `tests/category-report-params.test.cjs`, `scripts/{seed-category-report-fixture,test-category-report-sql}.cjs`, `scripts/test-category-report-ui.py` | Birim, gerçek PostgreSQL sorgu ölçümleri, izole tarayıcı ve XLSX testleri. |

## Kategori kapsamına alınan veya kaldırılan global göstergeler

| Gösterge | Yeni hesap |
|---|---|
| Toplam İşletme | Seçili kategori ve DELETED olmayan firmalar. Kategori seçici aynı sayımı kullanır. |
| Aktif Sohbetler | Bu firmalara bağlı, açık, not türünde olmayan, mesaj içeren sohbetler. |
| Bekleyen Görev | Bu firmalara bağlı PENDING görev ve hatırlatıcıların gerçek toplamı; eski sınırlı listelerin uzunluğu kullanılmaz. |
| Gönderilen Tanıtım | Kategorideki firmalara ait SENT mail kayıtları + eski SENT kampanya alıcı kayıtları; kampanyanın kendisi ek bir mail olarak sayılmaz. |
| Yapılan Arama | Kategorideki firmaların CALL_LOG kayıtları. |
| Son sohbetler / görevler / işlemler | Aynı kategori bağlantısıyla sınırlandırılır. Son İşlemler toplamı ayrı gösterilir, dashboard'da 10 satır örneği, işlem geçmişinde 50'lik sayfalar. |
| Eski global `getRecentCampaigns`, `getRecentNotes`, `getStats`, `getRecentActivities`, üç görev sorgusu | Kategorisiz DashboardService kaldırıldı; rapor servisinde geçerli tek kategori zorunlu. |
| Genel e-posta teslimatları, sistem raporları ve global mailing göstergeleri | Dashboard ve İşlem Geçmişi kapsamı dışı. Mail/teklif merkezi ve gönderim sınırı davranışı korunur. |

İşlem geçmişi, aktivite, manuel not, müşteri `mail_logs` ve `campaign_logs` kayıtlarını birleştirir. `smtp_deliveries` yalnızca bağlı mail kaydının gönderici/alıcı bilgisi için kullanılır; sistem rapor e-postaları ve kategorisiz görüşmeler dışarıda bırakılır. İşlemin kategorisi işletmenin güncel kategori üyeliğidir. Tarih filtresi kayıt oluşturma tarihidir ve İstanbul yerel günlerinin başlangıç/bitiş sınırlarını kullanır. Temsilci filtresi işletmenin kayıtlı temsilcisidir (Atanmamış dahil). Liste ve Excel aynı kapsamı kullanır.

### Yetki ve Excel

Rol Yönetimi > Dashboard ve İşlem Geçmişi — kategori erişimi: mevcut rollerde tüm kategorilere erişim geriye dönük korunur; yönetici seçili kategorileri belirleyebilir. Kullanıcıda işletme görüntüleme ve Excel için mevcut dışa aktarma yetkisi aranır. Yetki her sunucu isteğinde güncel rol kaydından kontrol edilir. Kategori izin kapsamı bu iki rapor ve rapor Excel çıktıları için uygulanır. Excel işi oluşturulurken, dosya hazırlanırken ve indirilirken kategori/izin kontrolü yapılır. Dosya yalnızca işin sahibi tarafından erişilebilir, genel Blob URL'si yoktur. Üretilmiş dosya bir saat için kullanılabilir; süresi dolunca yeni işte ve var olan günlük cron'da temizlenir. Sayı değiştiyse kullanıcıdan ekranı yenilemesi istenir, yanlış sayıda Excel verilmez.

## Test raporu (izole PostgreSQL 17 ve gerçek Chromium, production build)

Veri seti: 6.200 A, 4.200 B firma kaydı, bir kategorisiz firma; DELETED olan 5 firma hariç geçerli A 6.197, B 4.198. 10.401 aktivite, 10.400 mail logu, not, sohbet, eski kampanya logu ve sistem maili örneği. Canlı kayıt veya canlı gönderim kullanılmadı.

| Test | Beklenen / gerçekleşen | Durum |
|---|---|---|
| T-1 | İki raporda kategori yokken veri ve Excel yok; seçim mesajı var. | Geçti |
| T-2 | A SQL / ekran: işletme 6.197, sohbet 10, görev 2.655, gönderim 5.401, arama 3.100. Bütün değerler eşleşti. | Geçti |
| T-3 | Dashboard A → geçmiş A, toplam 12.774, sayfada 50, başka kategori yok. | Geçti |
| T-4 | Geçmiş B → dashboard B: 4.198, 10, 1.798, 3.723, 2.100. SQL ile aynı. | Geçti |
| T-5 | Seçimi kaldır → URL parametresi yok, iki ekranda boş durum. | Geçti |
| T-6 | İki ekran tam tarayıcı yenilemesiyle aynı seçimi korudu. | Geçti |
| T-7 | Kategori sayıları A 6.197, B 4.198, boş 0; Türkçe karakter duyarsız arama doğrulandı. | Geçti |
| T-8 | Dashboard kategori değişimi en çok 460,9 ms; işlem geçmişi navigasyonu en çok 871,8 ms. 2 saniye hedefinin altında. | Geçti |
| T-9 | Kısıtlı rol yalnız A listeler, B için dashboard/geçmiş/Excel 403, başka sahibin dosyası 404, yetkisiz sayfa seçimi temizlendi. | Geçti |
| T-10 | Dashboard, geçmiş, Excel iş oluşturma ve sorgulama/indirme kategorisiz 400, çift kategori de 400. | Geçti |
| T-11 | Tek Dashboard filtre alanı, her kart/görev/sohbet/son işlem seçili kategoriye bağlı; sistem maili görünmüyor. | Geçti |
| T-12 | Son 7 gün + Çağrı + Şule Temsilci: SQL 137, ekran 137; sayfalama filtre değişiminde 1'e döndü. | Geçti |
| T-13 | Filtreli Excel 137 işlem satırı, Özet 137, ekran 137; başka kategori veya başka türe ait satır yok. | Geçti |
| T-14 | Dashboard 12.774 satır 4.504,6 ms, İşlem Geçmişi 12.774 satır 3.952,4 ms, arka plan işi ve gerçek XLSX indirme tamamlandı. | Geçti |

SQL ölçümü: gerçek rapor servisinde 30 PostgreSQL sorgusu, en yavaş sorgu 29 ms. Üç A/üç B örneğinde dashboard hizmeti 12–49 ms, geçmiş sayfası 16–24 ms aralığında. Tam tarayıcı geçiş süreleri dashboard [161,1; 460,9; 183,6; 189,9] ms, işlem geçmişi [125,3; 856,7; 115,3; 871,8] ms. API dashboard en fazla 48,3 ms. Bu süreler yerel izole production build ölçümleridir, değişken internet gecikmesini kapsamaz.

Ek testler: erişim Rol Yönetimi ekranından kaldırılınca mevcut session ve önceden hazırlanmış Excel 403; boş ve silinen kategorilerde doğru boş durum/uyarı; canlı listeye benzer yeni firma ekleme sonrası refresh ile güncel toplam; değişmiş sayaçla Excel yayımlanmıyor; formüle benzeyen kullanıcı hücre metni formül değil metin; tarayıcı uygulama hatası 0. Şema geçişi mevcut şemadan iki kez uygulanmış, legacy rol korunmuş; `prisma migrate diff` fark bulmamıştır. `npm run build` başarılı, `npm test` 12/12 (önceki 7 dahil), 14/14 kabul testi.

## Canlı kontrol

Testlerden sonra üretim dağıtımında migration, 13 indeks ve bağımsız kategori SQL sayılarını doğrular. T-2, T-3 ve T-4 gerçek verilerle, kayıt oluşturmadan veya mail göndermeden kontrol edilecektir. Canlı dağıtım ve sonuçlar ayrıca teslimde belgelenecektir.
