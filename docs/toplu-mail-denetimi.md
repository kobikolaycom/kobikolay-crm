# Toplu mail denetimi · 30 Kasım 2026

## Kapatma öncesindeki uygulama

| Kontrol | Durum ve kanıt | Risk ve düzeltme |
|---|---|---|
| Kuyruk ve işleyici | Kısmi. MailingService alıcı listesini ve sırayı campaigns tablosuna yazıyor. MailingComposer her alıcı için step çağırıyor. | Tarayıcı kapanınca iş durur. Kalıcı sunucu kuyruğu kullan. |
| Aralık | Kısmi. Tarayıcı 1 saniye, her 25. alıcıda 5 saniye bekliyor. | Eşzamanlı tarayıcılar hızı artırabilir. Aralığı tüm gönderimler için veritabanında uygula. |
| Günlük limit | Kısmi. PitchService bugünkü SENT ve son saat içindeki PENDING mail_logs kayıtlarında 800 sınırı uyguluyor. | Kategori ve hesap korunmuyor. Her denemeyi üç kotadan düş. |
| Saat penceresi | Yok. | Gece ve hafta sonu mümkün. İstanbul iş takvimi uygula. |
| Sayaç | Kısmi. Türkiye gün başlangıcından itibaren kayıtlar sayılıyor. | Teslimi belirsiz eski rezervasyonlar kapsam dışı kalabilir. Kalıcı deneme tarihi kullan. |
| Gönderici | Kısmi. Kullanıcı tek aktif hesap seçer. Hata sonrası o hesapta durur. | Hesap kotası yok. Yalnızca kullanıcının seçtiği hesaplarda kota denetle. |
| Acil durdurma | Kısmi. Kampanya sahibi kalanları iptal edebilir. | Sistem genelinde duraklatma ve yetkili devam ettirme ekle. |
| Hata ve geri bildirim | Kısmi. Senkron SMTP hatası FAILED olur. Asenkron bounce/şikâyet işleyicisi yok. | SMTP kabulü son teslimat değildir. Sağlayıcı bildirimi ve engel listesi gerekir. |
| Tekrar | Kısmi. İşletme için bir saatlik engel var. | Şablonla kalıcı ilişki yok. İşletme/şablon anahtarı kullan. |
| SPF/DKIM/DMARC | Doğrulanamadı. Olayın gönderici alanı ve DKIM seçicisi bilinmiyor. | Sağlayıcının imzalı teslimat başlığı ve DNS kayıtlarını karşılaştır. |
| Başlatma yetkisi | Kısmi. API aktif oturum istiyor, ayrı başlatma yetkisi aramıyor. Yeni kampanyada ownerId ve gönderimde sentById var. | Yetkiyi ve kategori kapsamını sunucuda denetle. |
| İçerik, ret ve onay | Kısmi. Adres biçimi, kategori ve çıkış kontrolü ile önizleme var. Boş değişkenler varsayılan metinle doldurulabiliyor. | Boş değişkeni reddet. Çıkış bağlantısı ile izin/ret kayıtlarını koru. |
| Sunucusuz çalışma | Kısmi. API süresi 60 saniye; kampanyayı tarayıcı sürdürür. | Bir teslimat için bir kısa iş ve zamanlanmış yeniden uyandırma kullan. |

## Olay

Eski envanterde 5.817 mail_logs, 0 campaign_logs, 0 campaigns ve 0 smtp_deliveries bulunuyordu. Önceki Dashboard doğrulamasında Seyahat Acenteleri TR için 4.765 gönderilmiş kaydı görüldü. Bunlar farklı kapsamlardaki toplamlar. Tek bir kampanyanın sayısı, tarihi, şablonu, göndereni veya alıcıya ulaşan mail sayısı bu toplamlardan çıkarılamaz. Eski sistemde SMTP hesabı gönderim bazında saklanmıyordu. Envanter sırasında bekleyen gönderim sıfırdı. Kaynaklar: docs/crm-veri-sifirlama.md, docs/dashboard-ortak-kategori-raporu.md, docs/smtp-entegrasyon-kontrolu.md.

İlk müdahalede start, step, retry ve skip sunucu tarafında kilitlendi. Önizleme ile sahibi tarafından iptal korunuyor. Üretim ve arşiv verilerini derleme günlüklerine çıkaran ve üretim kuyruğunu topluca iptal eden işlem otomatik onay denetiminden geçmedi. Bu işlem çalıştırılmadı. Eski sağlayıcıda kabul edilmiş iletilerin durumu yalnızca sağlayıcı iziyle kesinleştirilebilir.

## Devreye alınan kurallar

**Zorunlu.** İşletme/şablon benzersizlik kısıtı, kategori başına 150 deneme, hesap limiti, kalıcı alıcı kuyruğu, hesap seçimi, imzalı ve kullanıcıya bağlı önizleme, sunucu tarafında 60–180 saniyelik rastgele aralık, adres ve değişken doğrulaması, kullanıcı/hesap/alıcı denetim kayıtları. Özet planı mevcut kuyruğu ve en uzun ayarlı aralığı dikkate alır. Teslimat başarısız olsa da deneme günlük kotadan düşer. Kilit, yeni bir alıcının SMTP'ye teslimini engeller. SMTP sunucusunun kabul ettiği bir ileti geri çağrılamaz.

**Önerilen.** Genel başlangıç kotası 150, İstanbul saatinde hafta içi 09.00–18.00, son 50 sonuçta en az 3 ret/geri dönüşte otomatik durdurma, spam reddi ve şikâyette hemen durdurma. Yeni veya 30 gündür kullanılmayan hesapta ilk hafta 20, sonraki haftalarda 40, 80 ve 150 üst sınırı. Hesap ayarındaki daha düşük sınır her zaman geçerlidir. İzin iptali, ret, şikâyet ve kalıcı geri dönüş adres bazında engellenir. Gönderen, firma iletişim bilgisi ve çıkış bağlantısı her toplu mailde kullanılır. Belirsiz teslimat tekrar denenmez.

**Denetim.** Sol menüde Mailing denetimi ekranı. Aktif kullanıcılar duraklatabilir. Yönetici ayarları değiştirebilir, gerekçeyi inceleyip devam ettirebilir ve son 30 günlük alıcı bazlı kayıtları CSV indirebilir. Mailing geçmişinde yeni kampanyaların seçili hesapları, alıcı toplamı, bekleyenleri ve sonuçları görünür. CSV son 30 gün içinde onaylanan, denenen veya sonuca bağlanan gönderimleri kapsar. Eski günlerin geçmişinde bulunmayan şablon kimlikleri ve teslimat sonuçları yeniden oluşturulamaz.

**İşleyici.** PostgreSQL her alıcının kalıcı durumunu tutar. Vercel Queues kısa işlev çağrılarını zamanlar. Veritabanı kilidi ve ayrı, kalıcı teslim rezervasyonu paralel veya yinelenen çağrıları sınırlar. Tarayıcı kapatılabilir. Günlük kurtarma görevi CRON_SECRET ile korunur ve bekleyen iş varsa işleyiciyi uyandırır. Servis gecikmesi, kapalı pencere veya kota aralığı uzatabilir. Otomatik kampanya oluşturulmaz. Kaynak: https://vercel.com/docs/queues

**Sağlayıcı geri bildirimleri.** Sağlayıcıdan alınan doğrulanmış ret, şikâyet ve kalıcı geri dönüş bilgileri denetim ekranından girilebilir. Gönderim numarası verilmezse tek eşleşme otomatik işlenir. Birden çok olası eşleşmede adres engellenir ve yönetici bildirimi netleştirene kadar kuyruk duraklatılır. Sunucu entegrasyonu için POST /api/bulk/feedback JSON alanları email, kind ve varsa jobId'dir. Türler BOUNCED, REJECTED ve COMPLAINT. Entegrasyon, x-crm-timestamp (Unix saniyesi) ve x-crm-signature (BULK_FEEDBACK_SECRET ile zaman + nokta + ham gövdenin HMAC-SHA256 hex imzası) gönderir. Anahtar yoksa uç nokta kapalıdır. Sağlayıcının yerel bildirimleri için doğrulanmış bir uyarlayıcı gerekir. CRM tek başına alıcı kutusuna teslimi tespit edemez.

**Açık kararlar.** Başlangıç limitleri ve saatler yukarıdaki gibidir. DNS doğrulaması gönderici alanında SPF, seçicide DKIM anahtarı ve DMARC politikası arar. Alan sahibi yeni DMARC kaydını izleme politikasında başlatabilir. Var olan daha sıkı politika zayıflatılmaz. Sağlayıcıdaki imzalama ve hizalama teslim edilmiş örneğin başlıklarıyla kontrol edilmelidir. İYS onay/ret süreci, alıcı türü ve hukuki dayanak işletme tarafından teyit edilmelidir. CRM içinde İYS eşitlemesi yapılmaz. Kaynak: https://www.ticaret.gov.tr/ic-ticaret/bilgi-sistemleri/ticari-elektronik-ileti-yonetim-sistemi-iys

## Kabul testleri

Yerel PostgreSQL, kontrollü İstanbul saati, yalnızca 127.0.0.1 üzerinde dinleyen sahte SMTP, example.invalid alıcıları ve izole DNS doğrulayıcısı kullanıldı.

| Test | Gözlenen sonuç | Durum |
|---|---|---|
| T-1 | Önceden 149 deneme varken tek mail çıktı. Sonraki çağrıda 5 alıcı bekledi. | Geçti |
| T-2 | Gece yarısı yeni gün kotası boştu. Teslimat saat 09.00'da devam etti. | Geçti |
| T-3 | Erken çağrı mail göndermedi. Belirlenen zaman 60–180 saniye aralığındaydı. Paralel çağrılar tek teslim yaptı. | Geçti |
| T-4 | Günlük limiti 1 olan hesap ikinci kez kullanılmadı. İkinci seçili hesap kullanıldı. | Geçti |
| T-5 | Saat 18.00'da ve cumartesi günü gönderim olmadı. | Geçti |
| T-6 | Duraklatma sırasında kuyruk korundu. Devam ettirmeden sonra bir alıcı işlendi. | Geçti |
| T-7 | Son 50'de eşik aşıldığında kuyruk durdu. Ayrı SMTP spam reddinde adres engellendi ve gönderim durdu. | Geçti |
| T-8 | Aynı 6 işletme/şablon eşleşmesi ikinci önizlemede uygun bulunmadı. | Geçti |
| T-9 | Eksik yetkili değişkeni ve geçersiz adres ayrı uyarılarla dışlandı. | Geçti |
| T-10 | Geçerli önizleme imzası olmadan onay isteği reddedildi, sıfır iş oluştu. | Geçti |
| T-11 | Başlatan, şablon, kategori, alıcı, seçili/kullanılan hesap ve gönderim zamanları kaydedildi. Sonradan gelen geri dönüş adresi engellendi. | Geçti |
| T-12 | Sahte SMTP beş teslim kabul etti. Gerçek sağlayıcıya ve gerçek alıcıya test maili gitmedi. | Geçti |

Yeni kurulum varsayılan olarak duraklatılır. Güvenli akıştaki ilk gerçek gönderim için alanı doğrulanmış bir SMTP hesabı, yetkili devam kararı ve ayrıca alıcı önizlemesi/onayı gerekir. Kullanıcının son talebiyle geçmiş olay soruşturması kapatıldı.

Canlı denetimde 30 Kasım 2026 tarihinde beş kategori, sıfır SMTP hesabı, sıfır deneme, sıfır kuyruk ve eski sistemde sıfır açık kampanya görüldü. Durum “Duraklatıldı · İlk güvenlik kontrolü” idi. İptal gerektiren açık kampanya bulunmadı.
