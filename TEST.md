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

Toplam 110 test, 8 dosya:

| Dosya | Test | Neyi doğrular |
|---|---|---|
| [`adapter.test.ts`](test/adapter.test.ts) | 4 | Adapter: SDK istek ve yanıt biçiminin `LLMClient` arayüzüne çevrilmesi, arama ve düşünme ayarlarının yalnızca istenince eklenmesi |
| [`decorators.test.ts`](test/decorators.test.ts) | 7 | Decorator: 503'te ikiye katlanan bekleme ile yeniden deneme (2 sn, 4 sn, 8 sn), deneme hakkı bitince hatanın iletilmesi, 503 dışı hataların denenmemesi, loglamanın yanıtı değiştirmemesi, iki dekoratörün birlikte çalışması |
| [`factory.test.ts`](test/factory.test.ts) | 8 | Abstract Factory: fabrikaların iki ayrı istemci üretmesi, `AI_PROVIDER` ile seçim, anahtarsız mock, bilinmeyen sağlayıcının reddi |
| [`pricing.test.ts`](test/pricing.test.ts) | 24 | Strategy: katalog fiyatı; canlı fiyatta kaynak doğrulaması, uydurma kaynağın reddi, yarıdan düşük fiyatın reddi, aykırı fiyat koruması (katalogun 3 katından pahalı fiyat birden çok mağazada görünüyorsa kabul, tek mağazadaysa katalog fiyatı ve önbelleğe yazılmama, doğrulama hatasında yedek), RAM'de DDR türü ve birebir eşleşme kuralı, 24 saatlik önbellek, ikinci deneme, hata ve JSON'suz yanıtta yedek fiyat; yanıt ayrıştırma fonksiyonları |
| [`builder.test.ts`](test/builder.test.ts) | 9 | Builder: tekrar eden ürünün atılması, toplam fiyat, tam sistem ve eksik kategori tespiti, dahili grafik istisnası, Director seçimi, `PCBuild`'in değişmezliği |
| [`validation.test.ts`](test/validation.test.ts) | 20 | Chain of Responsibility: her kuralın ayrı testi (soket, bellek tipi, güç kaynağı, soğutucu kademeleri), bütçe kuralı (%3 tolerans payı, sıfır ve geçersiz tolerans, uyarı mesajı, %10 düzeltme eşiği), zincirin ihlalleri birlikte toplaması, yeni halka eklenebilmesi |
| [`recommendation.test.ts`](test/recommendation.test.ts) | 33 | Kalıpların birlikte çalıştığı servis ve HTTP testleri: yanıt alanları, geçersiz ID'ler, bütçe ve uyumluluk uyarıları, bozuk JSON, kod bloğuna sarılı JSON, fiyat araması çökünce yedek, hata kodu çevirisi (429, 503, 400, 500), gerçek Express uygulamasına istek; bütçe düzeltmesi (yalnızca %10'dan fazla aşımda, kabul ve ret koşulları, hata, kapatma) ve 28.11 olayının uçtan uca yeniden üretimi |
| [`rateLimit.test.ts`](test/rateLimit.test.ts) | 5 | İstek sınırlayıcı: geçersiz mesajın günlük hakkı tüketmemesi, uzun mesaj, dakikalık sınır, IP'lerin birbirini etkilememesi |

## Testlerin gerçekten bir şeyi denetlediğinin kontrolü

Geliştirme sırasında dört davranış bilerek bozuldu ve ilgili testlerin başarısız olduğu görüldü, sonra kod geri yüklendi:

| Bozulan davranış | Başarısız olan test |
|---|---|
| Soğutucu kuralında 65W sınırının kaldırılması | `CoolerRule: 125W işlemci çift kule ya da sıvı ister, tek kule yetmez` |
| Fiyat kaynağı doğrulamasının kapatılması | `LivePricing: kaynağı arama sonucu olmayan (uydurma) fiyatı reddedip katalog fiyatına düşer` |
| Dahili grafik istisnasının kaldırılması | `FullSystemDirector: dahili grafikli işlemcide ekran kartı zorunlu değildir` |
| Bütçe düzeltmesinin %10 yerine her bütçe uyarısında (%3) tetiklenmesi | `Bütçe: %3-%10 arası küçük aşımda düzeltme istenmez, sistem korunur ve yalnızca uyarı verilir` |

## Uçtan uca elle kontrol (kredisiz)

Sunucu sahte sağlayıcıyla, API anahtarı olmadan çalıştırılabilir ve arayüz denenebilir:

```bash
# .env dosyasına AI_PROVIDER=mock yazın, sonra:
npm run dev
```

`http://localhost:5000` açılıp bir mesaj gönderildiğinde sabit, uyumlu 8 parçalık demo sistemi gelir; 8 ürün kartı ve toplam fiyat görünür. Bu kontrol 22 Kasım 2026'da yapıldı (sunucu derlenmiş hâliyle çalıştırıldı, tarayıcıda 8 kart ve toplam fiyat doğrulandı).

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

## Kapsam dışı olanlar

- **Gerçek Gemini çağrıları:** Otomatik testlerde `GeminiClientAdapter` yalnızca sahte bir SDK nesnesiyle denenir. Adaptörde ya da sistem talimatında bir değişiklik yapılırsa yukarıdaki gibi tek bir gerçek istekle (yaklaşık 4 TL) elle yeniden denenmelidir.
- **Tarayıcı arayüzü:** `public/script.js` için otomatik test yoktur; arayüz elle denenmiştir.
- **Yük ve performans:** Yanıt süresi ve maliyet ölçümleri gerçek isteklerle elle yapılmıştır, otomatik test değildir.
