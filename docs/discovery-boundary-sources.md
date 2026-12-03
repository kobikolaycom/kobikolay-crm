# Türkiye ilçe sınır kimlikleri

`src/data/discovery-tr-boundaries.json` içindeki 81 il ve 973 ilçe, yalnızca idari adlar ve kimlikler içeren, sürümü sabitlenmiş bir birleşik referans verisidir. İşletme, telefon veya kişi verisi içermez.

## Açık veri ve kaynaklar

- OSM sınır kimlikleri: © OpenStreetMap contributors, [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Atıf: [OpenStreetMap copyright](https://www.openstreetmap.org/copyright). Kaynak: [topografya/veri, v2026.10.0, sinirlar/ozet.json](https://github.com/topografya/veri/blob/v2026.10.0/sinirlar/ozet.json), OSM kesit tarihi 20.10.2026. Bu kaynak, il/ilçe ilişkilerinin mekânsal eşleştirmesini ve kapsam doğrulamasını içerir. Türetilen kimlik dizini ODbL 1.0 kapsamındadır.
- `src/data/discovery-tr-boxes.json`: aynı ODbL kesitinden [ilce-sade.topo.json](https://github.com/topografya/veri/blob/v2026.10.0/sinirlar/ilce-sade.topo.json) (blob `fa1850fd0dc43369ac337ac8349910dfbdce0324`) içindeki 973 Polygon/MultiPolygon geometrisinin çözümlenmiş TopoJSON yaylarından kaba sınır kutuları hesaplanmıştır. OSM ilişki kimliği ve il kodu, mevcut ilçe dizininin tamamıyla doğrulanmıştır. Kutular güney/batı/kuzey/doğu sırasındadır, koordinatlar dışa yuvarlanır. Sorguda 0,1 derece pay eklenir; kutu yalnızca arama adaylarını daraltan performans ipucudur, son seçim güncel OSM ilçe/mahalle alanına göre yapılır. Kaynak sınır büyük ölçüde değişirse dizin güncellenmelidir.
- İlçe adları ve Türkiye API idari kimlikleri: [ubeydeozdmr/turkiye-api, datasets/2025/districts.json](https://github.com/ubeydeozdmr/turkiye-api/blob/main/datasets/2025/districts.json) (MIT). Kesin girdi blob SHA'ları JSON içinde bulunmaktadır. Yalnızca `id`, `name`, `provinceId` kullanılmıştır.

Bağlantılar il plaka kodu ve Türkçe duyarsız normalize ad üzerinden kurulmuştur. Merkez ilçelerinde OSM'nin il adı veya il adı + Merkez yazımı da kabul edilmiştir. Beş doğrulanmış yazım farkı açıkça eşleştirilmiştir: Ağrı/Patnos–Panos, Manisa/Yunusemre–Yunus Emre, Tunceli/Nazımiye–Nazmiye, Yozgat/Sarıkaya–Sarıkaya Deresi, Kırıkkale/Balışeyh–Balışıh. OSM kaynak dokümantasyonu bu ad farklılıklarını belirtir. Sonuç 973 benzersiz idari kimlik ve 973 benzersiz OSM ilçe ilişkisi içermektedir; tüm il gruplarının sayıları iki kaynakla doğrulanmıştır. Veri güncellenirken bu kontroller tekrar yapılmalıdır.

Bu referans resmi harita veya tapu sınırı değildir. OSM idari sınırı bulunamayan/değişen bir bölgede arama başka bir ile/ilçeye genişletilmez. Mahalle adları Türkiye API'den canlı alınır; mahalle sınırı ayrı olarak doğrulanır.

Overture Beta için `src/data/discovery-tr-districts.topo.json`, yukarıdaki ilçe geometrisi kaynağının değiştirilmeyen, 973 geometrili kopyasıdır (Git blob SHA `fa1850fd0dc43369ac337ac8349910dfbdce0324`, 20.10.2026 OSM kesiti, © OpenStreetMap contributors, ODbL 1.0). Overture adayları yalnızca kaba kutuda değil, bu sadeleştirilmiş çokgenin içinde bulunmalıdır. Bu sınır yaklaşık ve tarihsel bir referanstır; kadastro veya güncel resmî idari sınır garantisi değildir. Overture mahalle seçiliyken ayrıca özgün adres metninde açık mahalle işareti ister. OpenStreetMap aramasının canlı kesin alan filtresi değişmemiştir.

## Türkiye API — MIT lisans bildirimi

Copyright (c) 2022-2026 Ubeyde Emir Özdemir

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
