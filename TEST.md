# Test Dokümanı

## Çalıştırma

```bash
npm test            # tüm testler
npm run typecheck   # kaynak ve test dosyaları için tip kontrolü
```

Tek bir test dosyasını çalıştırmak için:

```bash
npx tsx --test test/pricing.test.ts
```

Testler Node.js'in yerleşik test çalıştırıcısını (`node:test`) ve `tsx`'i kullanır; ek bir test kütüphanesi gerekmez. **Hiçbir test gerçek yapay zekâya bağlanmaz ve kredi harcamaz.** Gemini yerine `MockProviderFactory`'nin (bkz. [TASARIM-KALIPLARI.md](TASARIM-KALIPLARI.md), Abstract Factory) sahte istemcileri kullanılır.

## Kapsam

Toplam 190 test, 13 dosya:

| Dosya | Test | Neyi doğrular |
|---|---|---|
| [`adapter.test.ts`](test/adapter.test.ts) | 4 | Adapter: SDK istek ve yanıt biçiminin `LLMClient` arayüzüne çevrilmesi, arama ve düşünme ayarlarının yalnızca istenince eklenmesi |
| [`decorators.test.ts`](test/decorators.test.ts) | 7 | Decorator: 503'te ikiye katlanan bekleme ile yeniden deneme (2 sn, 4 sn, 8 sn), deneme hakkı bitince hatanın iletilmesi, 503 dışı hataların denenmemesi, loglamanın yanıtı değiştirmemesi, iki dekoratörün birlikte çalışması |
| [`factory.test.ts`](test/factory.test.ts) | 8 | Abstract Factory: fabrikaların iki ayrı istemci üretmesi, `AI_PROVIDER` ile seçim, anahtarsız mock, bilinmeyen sağlayıcının reddi |
| [`pricing.test.ts`](test/pricing.test.ts) | 24 | Strategy: katalog fiyatı; canlı fiyatta kaynak doğrulaması, uydurma kaynağın reddi, yarıdan düşük fiyatın reddi, aykırı fiyat koruması (katalogun 3 katından pahalı fiyat birden çok mağazada görünüyorsa kabul, tek mağazadaysa katalog fiyatı ve önbelleğe yazılmama, doğrulama hatasında yedek), RAM'de DDR türü ve birebir eşleşme kuralı, 24 saatlik önbellek, ikinci deneme, hata ve JSON'suz yanıtta yedek fiyat; yanıt ayrıştırma fonksiyonları |
| [`builder.test.ts`](test/builder.test.ts) | 9 | Builder: tekrar eden ürünün atılması, toplam fiyat, tam sistem ve eksik kategori tespiti, dahili grafik istisnası, Director seçimi, `PCBuild`'in değişmezliği |
| [`validation.test.ts`](test/validation.test.ts) | 20 | Chain of Responsibility: her kuralın ayrı testi (soket, bellek tipi, güç kaynağı, soğutucu kademeleri), bütçe kuralı (%3 tolerans payı, sıfır ve geçersiz tolerans, uyarı mesajı, %10 düzeltme eşiği), zincirin ihlalleri birlikte toplaması, yeni halka eklenebilmesi |
| [`recommendation.test.ts`](test/recommendation.test.ts) | 33 | Kalıpların birlikte çalıştığı servis ve HTTP testleri: yanıt alanları, geçersiz ID'ler, bütçe ve uyumluluk uyarıları, bozuk JSON, kod bloğuna sarılı JSON, fiyat araması çökünce yedek, hata kodu çevirisi (429, 503, 400, 500), gerçek Express uygulamasına istek; bütçe düzeltmesi (yalnızca %10'dan fazla aşımda, kabul ve ret koşulları, hata, kapatma) ve 28.11 olayının uçtan uca yeniden üretimi |
| [`editing.test.ts`](test/editing.test.ts) | 15 | Command: parça değiştirme, ekleme ve çıkarma, her komutun geri alınması, çıkarılan parçanın eski sırasına dönmesi, komutun iki kez çalıştırılamaması, art arda işlemlerin ters sırayla geri alınınca ilk sistemi vermesi |
| [`commandCreator.test.ts`](test/commandCreator.test.ts) | 15 | Command (Invoker) ve Factory Method: geçmiş ve geri alma, hata veren komutun geçmişe yazılmaması; istekten doğru komutun üretilmesi, farklı kategori, katalogda olmayan ürün, sistemde olan ürün ve son parça için hata |
| [`composite.test.ts`](test/composite.test.ts) | 8 | Composite: paketin birlikte çalışması ve ters sırayla geri alınması, `BuildEditor` için tek işlem sayılması, bir komut hata verince öncekilerin geri alınması, paket içinde paket, boş paketin reddi |
| [`upgradePlanner.test.ts`](test/upgradePlanner.test.ts) | 20 | Template Method: adımların sabit sırası; oyun, platform ve depolama paketlerinin seçimleri (güç kaynağı, soğutucu, ekran belleği, bellek kapasitesi, dahili grafik); katalogdaki her ekran kartından ve her işlemci, anakart, bellek üçlüsünden başlayınca sonucun doğrulama zincirinden uyarısız geçmesi; performans sınıfının yapay zekâya gönderilmemesi |
| [`editBuild.test.ts`](test/editBuild.test.ts) | 22 | Düzenleme servisi ve HTTP: yükseltme paketleri (tek geri alma, tam paket, bütçe uyarısı, geçersiz paket, parça sınırı), toplamın ve uyarıların yeniden hesaplanması, oturumların birbirini etkilememesi, süre ve sayı sınırları, önerideki canlı fiyatların yeniden aranmaması, hatalı istekte 400, dakikalık sınır |
| [`rateLimit.test.ts`](test/rateLimit.test.ts) | 5 | İstek sınırlayıcı: geçersiz mesajın günlük hakkı tüketmemesi, uzun mesaj, dakikalık sınır, IP'lerin birbirini etkilememesi |

## Testlerin gerçekten bir şeyi denetlediğinin kontrolü

Geliştirme sırasında aşağıdaki on iki davranış teker teker bilerek bozuldu ve ilgili testlerin başarısız olduğu görüldü, sonra kod geri yüklendi:

| Bozulan davranış | Başarısız olan test |
|---|---|
| Soğutucu kuralında 65W sınırının kaldırılması | `CoolerRule: 125W işlemci çift kule ya da sıvı ister, tek kule yetmez` |
| Fiyat kaynağı doğrulamasının kapatılması | `LivePricing: kaynağı arama sonucu olmayan (uydurma) fiyatı reddedip katalog fiyatına düşer` |
| Dahili grafik istisnasının kaldırılması | `FullSystemDirector: dahili grafikli işlemcide ekran kartı zorunlu değildir` |
| Bütçe düzeltmesinin %10 yerine her bütçe uyarısında (%3) tetiklenmesi | `Bütçe: %3-%10 arası küçük aşımda düzeltme istenmez, sistem korunur ve yalnızca uyarı verilir` |
| Çıkarılan parçanın geri alınınca eski sırasına değil sona konması | `RemovePartCommand: execute parçayı çıkarır, undo aynı sıraya geri koyar` (toplam 6 test) |
| `BuildEditor.undo()` içinde komutun `undo()` metodunun çağrılmaması | `BuildEditor: komutu çalıştırır, geçmişe yazar ve son komutu geri alır` (toplam 8 test) |
| Değiştirmede kategori denetiminin kaldırılması | `ReplaceCommandCreator: farklı kategoriden ürünle değiştirme EditRequestError verir` (toplam 2 test) |
| Son parçanın çıkarılmasını engelleyen denetimin kaldırılması | `RemoveCommandCreator: sistemde olmayan parça ve son parça çıkarılamaz` |
| Paketin çocuklarının ters yerine düz sırayla geri alınması | `CompositeCommand: çocuklar ters sırayla geri alınır (birbirine bağlı işlemler)` |
| Paket yarıda kalınca önceki komutların geri alınmaması | `CompositeCommand: bir komut başarısız olursa öncekiler geri alınır ve paket geçmişe yazılmaz` (toplam 2 test) |
| Oyun paketinde ekran belleği denetiminin kaldırılması | `Oyun paketi: ekran belleği azaltılmaz` |
| Platform paketinde bellek kapasitesi denetiminin kaldırılması | `Platform paketi: bellek kapasitesi azalmaz` |

5-8. satırlar 24 Aralık 2026'da düzenleme özelliği, son dört satır 29 Aralık 2026'da yükseltme paketleri için yapıldı.

## Uçtan uca elle kontrol (kredisiz)

Sunucu sahte sağlayıcıyla, API anahtarı olmadan çalıştırılabilir ve arayüz denenebilir:

```bash
# .env dosyasına AI_PROVIDER=mock yazın, sonra:
npm run dev
```

`http://localhost:5000` açılıp bir mesaj gönderildiğinde sabit, uyumlu 8 parçalık demo sistemi gelir; 8 ürün kartı ve toplam fiyat görünür. Bu kontrol 22 Kasım 2026'da yapıldı (sunucu derlenmiş hâliyle çalıştırıldı, tarayıcıda 8 kart ve toplam fiyat doğrulandı).

### Sistem düzenleme

22 Aralık 2026'da sunucu sahte sağlayıcıyla çalıştırıldı ve `POST /api/edit-build` elle denendi:

| Adım | Toplam | Sonuç |
|---|---|---|
| Öneri alındı | 52.592 TL | |
| SSD değiştirildi | 68.100 TL | Yalnızca SSD değişti |
| Bellek DDR5 ile değiştirildi | 74.674 TL | Uyumluluk uyarıları geldi |
| İki kez geri alındı | 52.592 TL | İlk sisteme dönüldü |
| Üçüncü kez geri alındı | | "Geri alınacak bir işlem yok." hatası |

25 Aralık 2026'da aynı özellik tarayıcıdaki düğmelerle, yine sahte sağlayıcıyla denendi:

| Denenen | Sonuç |
|---|---|
| SSD değiştir, DDR5 bellek seç, işlemciyi çıkar, işlemci ekle | Kartlar, toplam, uyarılar ve geçmiş her adımda yenilendi |
| Dört kez "Geri Al" | İlk sisteme (52.592 TL) dönüldü, düğme pasif oldu |
| "Çıkar"a art arda iki kez basmak | Tek istek gitti, tek parça çıktı |
| Oturum silinmişken "Geri Al" | Anlaşılır hata; düzenlemeye yeni oturumla devam edilebildi |
| Düzenleme sürerken yeni öneri istemek | Yeni öneri ekranda kaldı, eski düzenlemenin sonucu onu bozmadı |

### Yükseltme paketleri

29 Aralık 2026'da sunucu sahte sağlayıcı ve katalog fiyatıyla (`AI_PROVIDER=mock`, `PRICING_MODE=catalog`) çalıştırıldı, düğmeler tarayıcıda denendi. İlk sistem 52.592 TL:

| Denenen | Toplam | Sonuç |
|---|---|---|
| Oyun | 49.702 TL | RX 6600 → RX 7600 ve 500W → 600W; katalogda RX 7600 daha ucuz olduğu için toplam düştü |
| Geri Al (bir kez) | 52.592 TL | İki parça birlikte geri döndü |
| Platform | 62.588 TL | İşlemci, anakart ve bellek birlikte değişti, uyumluluk uyarısı çıkmadı |
| Depolama (iki kez) | 78.096 TL | 500 GB → 1 TB → 2 TB |
| Depolama (üçüncü kez) | 78.096 TL | "Daha iyi ve uyumlu bir parça bulunamadı" hatası, sistem değişmedi |
| Üç kez Geri Al, sonra Tam paket | 53.214 TL | Ekran kartı, güç kaynağı ve SSD tek işlemde değişti |

Düğmelere art arda iki kez basmak tek işlem yaptı. 390 piksel genişlikte yatay taşma olmadı.

## Gerçek Gemini ile tek istek (elle)

22 Kasım 2026'da, kalıplar uygulandıktan sonra, derlenmiş sunucu gerçek Gemini sağlayıcısıyla (`AI_PROVIDER` varsayılanı) çalıştırıldı ve tek bir istek gönderildi: "40 bin TL ye oyun bilgisayari topla".

| Ölçüm | Sonuç |
|---|---|
| Toplam süre | 46 sn (öneri 27 sn, fiyat araması 18 sn) |
| Önerilen sistem | Ryzen 5 5600, RTX 3050 6GB, MSI A520M-A Pro, 8GB DDR4, 600W güç kaynağı, 512GB SSD, kasa, soğutucu |
| Toplam fiyat | 39.513 TL (bütçe 40.000 TL) |
| Canlı fiyat | 8 üründen 8'i arama kaynağıyla doğrulandı |
| `is_full_system` | `true`, eksik kategori yok |
| Doğrulama uyarıları | Yok |

Bu, `GeminiClientAdapter`'ın gerçek SDK ile çalıştığını (JSON yanıt, Google arama aracı, arama kaynaklarının okunması) gösterir. Tek istek olduğu için istatistiksel bir ölçüm değildir. Bu istekte yapay zekânın `budget_tl` alanını doğru doldurup doldurmadığı ayrıca doğrulanmadı; toplam bütçenin altında olduğu için bütçe uyarısı da çıkmadı.

## Gerçek Gemini ile sistem düzenleme (elle)

25 Aralık 2026'da sunucu gerçek Gemini ve canlı fiyatla çalıştırıldı, düzenleme tarayıcıdaki düğmelerle iki öneri üzerinde denendi.

**1. "60 bin TL ye oyun bilgisayarı topla"** (yapay zekâ bütçeyi `budget_tl: 60000` olarak doğru okudu)

| Adım | Toplam | Canlı fiyat araması | Sonuç |
|---|---|---|---|
| Öneri | 62.607 TL | 8 ürün | %4,3 aşım: yalnızca uyarı |
| SSD: 512 GB → 2 TB | 81.317 TL | 1 ürün (7 fiyat önbellekten), 4,4 sn | Bütçe uyarısı güncellendi |
| İşlemci: Ryzen 5 5600 → 7500F | 81.905 TL | 1 ürün, 4,2 sn | Soket ve bellek uyumsuzluğu uyarıları |
| Kasa çıkarıldı | 78.526 TL | Yok, 0,1 sn | "Eksik parça" uyarısı |
| Üç kez geri alındı | 62.607 TL | Yok, 0,1 sn | İlk sisteme dönüldü |

**2. "sadece ekran kartı istiyorum, 35 bin TL"**

| Adım | Toplam | Sonuç |
|---|---|---|
| Öneri | 29.999 TL | İlk seçim 44.520 TL çıktı; bütçe düzeltmesi çalıştı ve daha ucuz bir kart seçildi |
| Tek parçayı çıkarma | 29.999 TL | "Sistemdeki son parça çıkarılamaz." |
| Güç kaynağı eklendi | 33.638 TL | 1 ürünün fiyatı arandı |
| Geri alındı | 29.999 TL | İlk hâline dönüldü |

Düzenlemelerin hiçbirinde yapay zekâdan yeni öneri istenmedi; geri alma ve çıkarma hiç yapay zekâ çağrısı yapmadı.

## Gerçek Gemini ile yükseltme paketleri (elle)

29 Aralık 2026'da sunucu gerçek Gemini ve canlı fiyatla çalıştırıldı, dört paket sitedeki düğmelerle tek bir öneri üzerinde denendi: "60 bin TL ye oyun bilgisayarı topla" (`budget_tl: 60000` doğru okundu, öneri 61 sn sürdü).

| Adım | Toplam | Canlı fiyat araması | Sonuç |
|---|---|---|---|
| Öneri | 62.788 TL | 8 ürün | Ryzen 5 5600 ve RTX 5060; %4,6 aşım: yalnızca uyarı |
| Oyun paketi | 75.433 TL | 1 ürün, 5,1 sn | RTX 5060 → RX 9060 XT 16GB; 600W güç kaynağı yettiği için değişmedi |
| Geri Al | 62.788 TL | Yok | İlk sisteme dönüldü |
| Platform paketi | 72.972 TL | 3 ürün, 6,7 sn | Ryzen 5 7500F, B650M-R anakart ve 16 GB DDR5 birlikte geldi, uyumluluk uyarısı çıkmadı |
| Depolama paketi | 78.823 TL | 1 ürün, 4,1 sn | 512 GB → 1 TB |
| İki kez Geri Al | 62.788 TL | Yok | İlk sisteme dönüldü |
| Tam paket | 81.284 TL | Yok (fiyatlar önbellekten) | Ekran kartı ve SSD tek işlemde değişti |
| Geri Al | 62.788 TL | Yok | Tek adımda ilk sisteme dönüldü |

Aranan 13 ürünün hepsinin fiyatı arama kaynağıyla doğrulandı. Paketlerin hiçbirinde yapay zekâdan yeni öneri istenmedi. Bütçe aşıldığı için her adımda bütçe uyarısı gösterildi. RX 9060 XT katalogda 36.598 TL iken canlı fiyatı 46.800 TL çıktı: paketler parçayı katalog fiyatına göre seçtiği için gerçek toplam beklenenden yüksek olabilir.

## Kapsam dışı olanlar

- **Gerçek Gemini çağrıları:** Otomatik testlerde `GeminiClientAdapter` yalnızca sahte bir SDK nesnesiyle denenir. Adaptörde ya da sistem talimatında bir değişiklik yapılırsa yukarıdaki gibi tek bir gerçek istekle (yaklaşık 4 TL) elle yeniden denenmelidir.
- **Tarayıcı arayüzü:** `public/script.js` ve `public/edit.js` için otomatik test yoktur; arayüz elle denenmiştir.
- **Yük ve performans:** Yanıt süresi ve maliyet ölçümleri gerçek isteklerle elle yapılmıştır, otomatik test değildir.
