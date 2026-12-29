# Tasarım Kalıpları

AI-PC Builder'da on GoF kalıbı kullanılmıştır (üç yaratımsal, üç yapısal, dört davranışsal). İlk altısı dönem projesiyle, Command ve Factory Method "Proje Değişikliği 1" ile, Composite ve Template Method ise "Proje Değişikliği 2" ile eklenmiştir (bkz. [Proje Değişikliği 1](#proje-değişikliği-1--önerilen-sistemi-düzenleme), [Proje Değişikliği 2](#proje-değişikliği-2--tek-tıkla-yükseltme-paketleri)). Bu belge her kalıbın **hangi problemi çözdüğünü**, **hangi sınıflarla uygulandığını** ve **nasıl test edildiğini** gösterir. Kodda her rol, ilgili sınıfın başında `[Kalıp: ...]` yorumuyla işaretlidir.

## Çözülen problemler

Kalıplar uygulanmadan önce kodun büyük kısmı tek bir 390 satırlık `server.ts` içindeydi ve üç sorun vardı:

| Problem | Çözen kalıplar |
|---|---|
| **Model çıktısı doğrulanmıyordu.** Uyumluluk ve bütçe kontrolü yapay zekâya bırakılmıştı; bir testte 30.000 TL bütçeye 43.249 TL'lik, güç kaynağı olmayan bir sistem önerilmişti. | Chain of Responsibility, Builder |
| **Gemini'ye sıkı bağımlılık.** SDK doğrudan çağrılıyordu; model değiştirmek veya kredi harcamadan test yazmak mümkün değildi. | Adapter, Abstract Factory |
| **Kurallar tek rotaya gömülüydü.** Fiyatlama, yeniden deneme ve loglama yaklaşık 100 satırlık tek bir işleyicideydi. | Decorator, Strategy |
| **Öneri değiştirilemiyordu** (Proje Değişikliği 1). Tek bir parçayı değiştirmek isteyen kullanıcı yeni bir öneri istemek zorundaydı: bu yeni bir ücretli yapay zekâ çağrısıydı ve bütün sistem değişebiliyordu. | Command, Factory Method |
| **Birbirine bağlı parçalar tek tek değiştiriliyordu** (Proje Değişikliği 2). Yalnızca işlemci değişince anakart ve bellek uyumsuz kalıyordu; kullanıcı doğru parçaları kendisi bulmak ve vazgeçince birkaç kez "Geri Al"a basmak zorundaydı. | Composite, Template Method |

## Özet tablo

| Grup | Kalıp | Ana sınıflar | Test dosyası |
|---|---|---|---|
| Yaratımsal | Abstract Factory | [`AIProviderFactory`](src/ai/AIProviderFactory.ts), [`GeminiProviderFactory`](src/ai/GeminiProviderFactory.ts), [`MockProviderFactory`](src/ai/MockProviderFactory.ts) | [`factory.test.ts`](test/factory.test.ts) |
| Yaratımsal | Builder | [`PCBuildBuilder`](src/builder/PCBuildBuilder.ts), [`FullSystemDirector`, `PartsOnlyDirector`](src/builder/directors.ts), [`PCBuild`](src/builder/PCBuild.ts) | [`builder.test.ts`](test/builder.test.ts) |
| Yaratımsal | Factory Method | [`CommandCreator`](src/editing/CommandCreator.ts), [`ReplaceCommandCreator`](src/editing/ReplaceCommandCreator.ts), [`AddCommandCreator`](src/editing/AddCommandCreator.ts), [`RemoveCommandCreator`](src/editing/RemoveCommandCreator.ts), [`UpgradeCommandCreator`](src/editing/UpgradeCommandCreator.ts) | [`commandCreator.test.ts`](test/commandCreator.test.ts) |
| Yapısal | Adapter | [`LLMClient`](src/ai/LLMClient.ts), [`GeminiClientAdapter`](src/ai/GeminiClientAdapter.ts) | [`adapter.test.ts`](test/adapter.test.ts) |
| Yapısal | Decorator | [`RetryingLLMClient`](src/ai/RetryingLLMClient.ts), [`LoggingLLMClient`](src/ai/LoggingLLMClient.ts) | [`decorators.test.ts`](test/decorators.test.ts) |
| Yapısal | Composite | [`CompositeCommand`](src/editing/CompositeCommand.ts), [`BuildCommand`](src/editing/BuildCommand.ts) | [`composite.test.ts`](test/composite.test.ts), [`editBuild.test.ts`](test/editBuild.test.ts) |
| Davranışsal | Chain of Responsibility | [`CompatibilityRule`](src/validation/CompatibilityRule.ts), `SocketMatchRule`, `MemoryTypeRule`, `PsuWattageRule`, `CoolerRule`, `BudgetRule` ([`src/validation/`](src/validation)) | [`validation.test.ts`](test/validation.test.ts) |
| Davranışsal | Strategy | [`PricingStrategy`](src/pricing/PricingStrategy.ts), [`CatalogPricing`](src/pricing/CatalogPricing.ts), [`LivePricing`](src/pricing/LivePricing.ts) | [`pricing.test.ts`](test/pricing.test.ts) |
| Davranışsal | Command | [`BuildCommand`](src/editing/BuildCommand.ts), [`ReplacePartCommand`](src/editing/ReplacePartCommand.ts), [`AddPartCommand`](src/editing/AddPartCommand.ts), [`RemovePartCommand`](src/editing/RemovePartCommand.ts), [`BuildEditor`](src/editing/BuildEditor.ts), [`EditableBuild`](src/editing/EditableBuild.ts) | [`editing.test.ts`](test/editing.test.ts), [`editBuild.test.ts`](test/editBuild.test.ts) |
| Davranışsal | Template Method | [`UpgradePlanner`](src/editing/UpgradePlanner.ts), [`GamingUpgradePlanner`](src/editing/GamingUpgradePlanner.ts), [`PlatformUpgradePlanner`](src/editing/PlatformUpgradePlanner.ts), [`StorageUpgradePlanner`](src/editing/StorageUpgradePlanner.ts) | [`upgradePlanner.test.ts`](test/upgradePlanner.test.ts) |

Öneri akışında kalıpları birbirine bağlayan sınıf [`RecommendationService`](src/RecommendationService.ts), düzenleme akışında [`EditBuildService`](src/editing/EditBuildService.ts), bağlama işinin yapıldığı yer ise [`composition.ts`](src/composition.ts).

## Kalıp Haritası

Her kalıp için çözülen problem, katılımcı roller ve onları karşılayan sınıflar, değerlendirilen alternatif tasarım ve seçilen çözümün bedeli. UML sınıf diyagramları aşağıdaki kalıp bölümlerinde, sıralama diyagramları "Bir öneri isteğinin yolu" ve "Bir düzenleme isteğinin yolu" bölümlerindedir.

| Kalıp | Çözülen problem | Katılımcı roller ve karşılayan sınıflar | Değerlendirilen alternatif | Seçilen çözümün bedeli |
|---|---|---|---|---|
| **Abstract Factory** | Öneri ve fiyat istemcileri birlikte, aynı sağlayıcıdan gelmeli; gerçek sağlayıcıyı kredi harcamadan değiştirmek gerekiyor | AbstractFactory: `AIProviderFactory`<br>ConcreteFactory: `GeminiProviderFactory`, `MockProviderFactory`<br>AbstractProduct: `LLMClient`<br>ConcreteProduct: `Logging(Retrying(GeminiClientAdapter))`, `MockLLMClient`<br>Client: `composition.ts`, `RecommendationService` | `AI_PROVIDER` değerine göre `if/else` ile doğrudan `new` çağırmak; ya da her istemci için ayrı bir Factory Method | Üç ek sınıf. Tek gerçek sağlayıcı (Gemini) varken fazla görünebilir. Fabrikaya yeni bir ürün tipi (üçüncü istemci) eklemek tüm fabrikaları değiştirir |
| **Builder** | "Tam sistem mi?" bilgisi arayüzde Türkçe kategori adlarıyla hesaplanıyordu; komple ve tek parça istekleri farklı kurulmalı | Builder: `PCBuildBuilder` (soyut Builder arayüzü yok, tek somut builder)<br>Director: `BuildDirector` arayüzü, `FullSystemDirector`, `PartsOnlyDirector`<br>Product: `PCBuild`<br>Client: `RecommendationService` (`selectDirector`) | Hesaplamayı `PCBuild` kurucusuna koymak ya da tek bir `buildSystem()` fonksiyonu yazmak | Küçük bir iş için üç sınıf ve bir arayüz: iki Director arasındaki fark yalnızca "komple sistem kontrolü" adımı. Kalıbın değeri tekrar eden ürünü atması, dahili grafik istisnasını uygulaması ve değişmez bir `PCBuild` üretmesinde; yeni bir istek türü eklenmezse getirisi sınırlı |
| **Adapter** | SDK'nın biçimi (`generateContent`, `groundingMetadata`) tüm koda yayılmıştı | Target: `LLMClient`<br>Adapter: `GeminiClientAdapter`<br>Adaptee: `GoogleGenAI` (SDK)<br>Client: `RecommendationService`, `LivePricing` | SDK'yı doğrudan çağırmak, en fazla bir yardımcı fonksiyonla (Facade) sadeleştirmek | Bir ek katman. Arayüz yalnızca `generate` içerir; SDK'nın akış (stream) gibi özellikleri arayüzde yok, istenirse arayüz genişler. Şimdilik tek bir Adaptee var |
| **Decorator** | Yeniden deneme ve loglama iş mantığının içine gömülüydü | Component: `LLMClient`<br>ConcreteComponent: `GeminiClientAdapter`, `MockLLMClient`<br>ConcreteDecorator: `RetryingLLMClient`, `LoggingLLMClient` (ortak soyut Decorator sınıfı yok, ikisi doğrudan `LLMClient`'ı uygular)<br>Client: `GeminiProviderFactory` zinciri kurar | Kalıtım (`RetryingGeminiClient extends GeminiClientAdapter`): Logging ile Retry kombinasyonları sınıf sayısını patlatır; ya da retry kodunu adaptörün içine gömmek | Zincir sırası önemli (Logging dışta, Retrying içte). Her dekoratör arayüzün tüm metotlarını sarmalamalı (şimdilik tek metot). Çağrı yığını uzar, hata ayıklamak biraz zorlaşır |
| **Chain of Responsibility** | Uyumluluk ve bütçe sunucuda hiç denetlenmiyordu | Handler: `CompatibilityRule` (soyut sınıf)<br>ConcreteHandler: `SocketMatchRule`, `MemoryTypeRule`, `PsuWattageRule`, `CoolerRule`, `BudgetRule`<br>Client: `createValidationChain`, `RecommendationService` | Kural listesi üzerinde döngü (`rules.forEach(...)`) | Bizim zincirde tüm halkalar çalışıp ihlalleri topluyor; klasik CoR'daki "ilk uygun halka işi alıp durur" özelliği kullanılmıyor, bu yüzden davranış bir kural listesi döngüsünden farksız. Kalıp, kuralların bağımsız halkalar olarak eklenip çıkarılabilmesi ve ileride "kritik hatada zinciri kes" gibi bir davranışın eklenebilmesi için seçildi |
| **Strategy** | "Bir ürünün bugünkü fiyatı" tek bir yerde sabitlenmişti | Strategy: `PricingStrategy`<br>ConcreteStrategy: `CatalogPricing`, `LivePricing`<br>Context: `RecommendationService`<br>Client: `composition.ts` stratejiyi seçer | `if (mode === 'live')` dalları ya da bir fonksiyon (lambda) | Bir arayüz ve iki sınıf. `LivePricing` önbellek durumunu tuttuğu için tek örnek yaşatılmalı. Strateji yalnızca sunucu başlarken seçilir, istek başına değil |
| **Command** | Kullanıcı önerilen sistemi parça parça düzenleyip vazgeçince geri alabilmeli; her işlem nasıl geri alınacağını bilmeli | Command: `BuildCommand`<br>ConcreteCommand: `ReplacePartCommand`, `AddPartCommand`, `RemovePartCommand`<br>Invoker: `BuildEditor`<br>Receiver: `EditableBuild`<br>Client: `EditBuildService` | Memento: her işlemden önce parça listesinin tamamının kopyasını saklamak. Liste küçük (en fazla 15 parça) olduğu için bu da çalışırdı ve daha az sınıf isterdi | Üç işlem için bir arayüz ve beş sınıf. Her komut kendi `undo`'sunu doğru yazmak zorunda; yanlış yazılırsa geçmişin tamamı bozulur. Karşılığında her işlemin bir açıklaması (`description`) olur ve kullanıcıya işlem geçmişi gösterilebilir. İleri alma (redo) eklenmedi |
| **Factory Method** | HTTP'den gelen, tipi güvenilmeyen düzenleme isteğinden doğru komut üretilmeli; her işlemin denetimi farklı | Creator: `CommandCreator` (`createCommand` fabrika metodu)<br>ConcreteCreator: `ReplaceCommandCreator`, `AddCommandCreator`, `RemoveCommandCreator`, `UpgradeCommandCreator`<br>Product: `BuildCommand`<br>ConcreteProduct: üç komut sınıfı ve `CompositeCommand`<br>Client: `EditBuildService` | Tek bir fonksiyonda `switch (action)` (Simple Factory); ya da üretimi komutların kurucusuna koymak (komutlar o zaman HTTP isteğini ve kataloğu bilmek zorunda kalırdı) | Her işlem için bir komut sınıfına ek olarak bir oluşturucu sınıfı: paralel iki sınıf ağacı. Üç işlem için `switch` daha kısa olurdu. Hangi oluşturucunun kullanılacağı yine `EditBuildService` içindeki bir eşleme tablosundan seçilir |
| **Composite** | Bir paket birden çok parça değiştirir ama tek işlem gibi çalışmalı, yarıda kalmamalı ve tek seferde geri alınmalı | Component: `BuildCommand`<br>Leaf: `ReplacePartCommand`, `AddPartCommand`, `RemovePartCommand`<br>Composite: `CompositeCommand`<br>Client: `BuildEditor` (çalıştırır ve geri alır); ağacı `UpgradePlanner` ve `UpgradeCommandCreator` kurar | `BuildEditor`'a komut listesi alan ayrı bir `runAll()` eklemek: geçmişin her kaydı "tek komut mu, liste mi?" diye ayrılmak zorunda kalırdı ve paket içinde paket olamazdı | Çocuk ekleme ve çıkarma arayüzde yok, liste yalnızca kurucuda verilir. Paketin açıklaması çocuklarınkini birleştirdiği için uzundur. İç içe yapı şimdilik yalnızca tam pakette kullanılıyor |
| **Template Method** | Her paket aynı sırayla hazırlanır; sıra her pakette yeniden yazılırsa uyumluluk elemesi gibi bir adım birinde unutulabilir | AbstractClass: `UpgradePlanner` (`plan()` şablon metodu)<br>ConcreteClass: `GamingUpgradePlanner`, `PlatformUpgradePlanner`, `StorageUpgradePlanner` | Strategy: adımları ayrı nesneler olarak `plan()`'a vermek. Çalışırken değiştirme ihtiyacı yok ve adımlar aynı pakete ait bilgiyi paylaştığı için nesneler birbirine bağlı kalırdı | Kalıtım: alt sınıflar üst sınıfın adımlarına bağımlıdır, sıra değişirse hepsi etkilenir. TypeScript'te metodu kilitleyen `final` olmadığı için `plan()`'ın ezilmemesi yalnızca kurala bağlıdır. `chooseBest()` kancasını şimdilik yalnızca test kullanıyor |

## Bir öneri isteğinin yolu

```mermaid
flowchart TD
    A[POST /api/recommend-pc] --> B[RecommendationService]
    B --> C["Öneri istemcisi<br/>Logging(Retrying(GeminiClientAdapter))<br/><i>Adapter + Decorator</i>"]
    C --> D[Seçilen ürün ID'leri]
    D --> E["PricingStrategy.getPrices()<br/><i>Strategy: LivePricing veya CatalogPricing</i>"]
    E --> F["Director + PCBuildBuilder → PCBuild<br/><i>Builder</i>"]
    F --> G["Doğrulama zinciri<br/>Socket → Memory → Psu → Cooler → Budget<br/><i>Chain of Responsibility</i>"]
    G --> H["JSON yanıt: ürünler, toplam, is_full_system, warnings"]
    I["AIProviderFactory<br/><i>Abstract Factory</i>"] -. öneri ve fiyat istemcilerini üretir .-> C
```

### Sıralama diyagramı

Aynı isteğin nesneler arasındaki mesaj akışı:

```mermaid
sequenceDiagram
    participant T as Tarayıcı
    participant A as app.ts
    participant S as RecommendationService
    participant R as Öneri istemcisi
    participant P as PricingStrategy
    participant D as Director ve Builder
    participant V as Doğrulama zinciri
    T->>A: POST /api/recommend-pc
    A->>S: recommend(userPrompt)
    S->>R: generate(prompt, sistem talimatı)
    Note over R: Logging, Retrying ve Adapter sırayla çalışır
    R-->>S: JSON (ürün ID'leri, budget_tl)
    S->>P: getPrices(seçilen ürünler)
    P-->>S: PriceMap
    S->>D: construct(parçalar, fiyatlar)
    D-->>S: PCBuild
    S->>V: validate(build, bütçe)
    V-->>S: ihlaller
    S-->>A: RecommendResponse
    A-->>T: JSON yanıt
```

## Bir düzenleme isteğinin yolu

Önerilen sistemi düzenlemek için `POST /api/edit-build` kullanılır. Bu yolda **öneri istenmez**: yapay zekâdan yeni bir sistem gelmez, yalnızca `PRICING_MODE=live` iken fiyatı önbellekte olmayan parça için fiyat araması yapılabilir.

```mermaid
sequenceDiagram
    participant T as Tarayıcı
    participant S as EditBuildService (Client)
    participant F as CommandCreator (Creator)
    participant E as BuildEditor (Invoker)
    participant K as BuildCommand
    participant B as EditableBuild (Receiver)
    T->>S: POST /api/edit-build (action, partId, newPartId, package)
    alt replace, add, remove veya upgrade
        S->>F: create(build, istek)
        F->>F: createCommand() alt sınıfta çalışır
        F-->>S: komut (henüz çalışmadı)
        S->>E: run(komut)
        E->>K: execute()
        K->>B: replacePart / addPart / removePart
        E->>E: komutu geçmişe yazar
    else undo
        S->>E: undo()
        E->>K: son komutun undo() metodu
        K->>B: ters işlem
    end
    Note over S: Fiyat (Strategy), PCBuild (Builder) ve uyarılar (Chain of Responsibility) yeniden hesaplanır
    S-->>T: ürünler, toplam, warnings, history, can_undo
```

## 1. Abstract Factory — sağlayıcı ailesi

**Problem:** Öneri istemcisi ve fiyat arama istemcisi birbirine bağlı iki üründür (ikisi de aynı sağlayıcıdan gelmeli) ve gerçek sağlayıcıyı kredi harcamadan değiştirmek gerekir.

**Çözüm:** `AIProviderFactory` iki ürün üretir: `createRecommendationClient()` ve `createPriceSearchClient()`. `GeminiProviderFactory` Gemini ailesini, `MockProviderFactory` sahte aileyi üretir. Hangisinin kullanılacağı tek yerde, `AI_PROVIDER` ortam değişkeniyle seçilir ([`createProviderFromEnv.ts`](src/ai/createProviderFromEnv.ts)).

```mermaid
classDiagram
    class AIProviderFactory {
        <<abstract>>
        +createRecommendationClient() LLMClient
        +createPriceSearchClient() LLMClient
    }
    class GeminiProviderFactory
    class MockProviderFactory
    AIProviderFactory <|-- GeminiProviderFactory
    AIProviderFactory <|-- MockProviderFactory
```

**Değişime dayanıklılık:** Yeni bir model sağlayıcısı = yeni bir fabrika + yeni bir adaptör. Mevcut kod değişmez.

## 2. Builder — sistemi adım adım kurmak

**Problem:** "Komple sistem" ve "sadece ekran kartı" istekleri farklı kurulur. "Bu bir tam sistem mi?" sorusunu eskiden arayüz Türkçe kategori adlarını eşleştirerek cevaplıyordu.

**Çözüm:** `PCBuildBuilder` parçaları, fiyatları ve "tam sistem kontrolü" adımını sunar. `FullSystemDirector` hepsini sırayla çağırır, `PartsOnlyDirector` kontrol adımını atlar. Sonuç, değişmez bir `PCBuild` nesnesidir; `isFullSystem` ve `missingCategories` buradan gelir. Dahili grafikli işlemcide (`specs.integrated_graphics`) ekran kartı zorunlu sayılmaz.

```mermaid
classDiagram
    class PCBuildBuilder {
        +addPart(part)
        +setPrices(prices)
        +requireCompleteSystem()
        +build() PCBuild
    }
    class BuildDirector {
        <<interface>>
        +construct(parts, prices) PCBuild
    }
    class FullSystemDirector
    class PartsOnlyDirector
    class PCBuild {
        +parts
        +isFullSystem
        +missingCategories
        +totalPrice
    }
    BuildDirector <|.. FullSystemDirector
    BuildDirector <|.. PartsOnlyDirector
    FullSystemDirector ..> PCBuildBuilder
    PartsOnlyDirector ..> PCBuildBuilder
    PCBuildBuilder ..> PCBuild : üretir
```

## 3. Adapter — SDK'yı sistemden saklamak

**Problem:** Gemini SDK'sı doğrudan çağrıldığı için SDK'nın biçimi (`generateContent`, `groundingMetadata`...) tüm koda yayılmıştı.

**Çözüm:** Uygulama yalnızca `LLMClient` arayüzünü bilir. `GeminiClientAdapter` SDK'nın istek ve yanıt biçimini bu arayüze çevirir; JSON yanıt, Google arama aracı ve düşünme seviyesi gibi SDK ayarları yalnızca burada bilinir.

```mermaid
classDiagram
    class LLMClient {
        <<interface>>
        +generate(request) LLMResponse
    }
    class GeminiClientAdapter {
        +generate(request) LLMResponse
    }
    class GoogleGenAI {
        <<Adaptee SDK>>
        +models.generateContent()
    }
    LLMClient <|.. GeminiClientAdapter
    GeminiClientAdapter --> GoogleGenAI : çevirir
```

## 4. Decorator — davranışı iç mantığa dokunmadan eklemek

**Problem:** Yeniden deneme ve loglama iş mantığının içine gömülüydü.

**Çözüm:** `RetryingLLMClient` (503'te bekleyip yeniden dener) ve `LoggingLLMClient` (süre ve sonucu loglar) başka bir `LLMClient`'ı sarar ve aynı arayüzü sunar. İstenen sırayla üst üste takılır: `Logging(Retrying(Adapter))`. Kalıtımla `LoggingRetryingClient` gibi sınıflar türetmek gerekmez.

```mermaid
classDiagram
    class LLMClient {
        <<interface>>
    }
    class GeminiClientAdapter
    class RetryingLLMClient
    class LoggingLLMClient
    LLMClient <|.. GeminiClientAdapter
    LLMClient <|.. RetryingLLMClient
    LLMClient <|.. LoggingLLMClient
    RetryingLLMClient o--> LLMClient : sarar
    LoggingLLMClient o--> LLMClient : sarar
```

**Değişime dayanıklılık:** Önbellek istenirse `CachingLLMClient` yeni bir dekoratör olarak eklenir, mevcut sınıflara dokunulmaz.

## 5. Chain of Responsibility — doğrulama zinciri

**Problem:** Uyumluluk ve bütçe kontrolü yapay zekâya bırakılmıştı; sunucu hiçbir şeyi denetlemiyordu.

**Çözüm:** Her kural bir zincir halkasıdır ve yalnızca kendi kuralını denetler, bulduğunu rapora ekleyip isteği bir sonrakine devreder. Zincir [`createValidationChain.ts`](src/validation/createValidationChain.ts) içinde kurulur:

| Halka | Denetlediği kural |
|---|---|
| `SocketMatchRule` | İşlemci soketi = anakart soketi |
| `MemoryTypeRule` | Bellek tipi anakart ve işlemciyle uyumlu |
| `PsuWattageRule` | Güç kaynağı ≥ ekran kartının önerilen gücü |
| `CoolerRule` | Soğutucu işlemcinin gücüne uygun |
| `BudgetRule` | Gerçek fiyatlı toplam ≤ kullanıcının bütçesi + %3 tolerans payı |

Kullanıcının bütçesini yapay zekâ `budget_tl` alanıyla bildirir (belirtilmediyse `null`, bu durumda bütçe denetlenmez). Bulunan ihlaller yanıtta `warnings` olarak döner ve arayüzde "⚠️ Dikkat" mesajı olarak gösterilir.

**Bütçe düzeltmesi:** Yapay zekâ parçaları katalog fiyatlarıyla seçer, toplam ise canlı fiyatlarla hesaplanır; ikisi arasında fark olabilir. Toplam bütçeyi **%10'dan fazla** aşarsa (`CORRECTION_THRESHOLD`) `RecommendationService` yapay zekâya parçaların güncel fiyatlarını gösterip sistemi yeniden düzenlemesini **bir kez** ister. Düzeltme yalnızca daha ucuzsa, kategori eksiltmiyorsa ve yeni uyumsuzluk getirmiyorsa kabul edilir. %3 ile %10 arasındaki aşımlar yalnızca uyarı alır: gerçek bir denemede %4,6'lık aşımı "düzeltmek" güçlü bir sistemi bütçenin %19 altında, zayıf bir sisteme düşürmüştü. `BUDGET_CORRECTION=off` ile kapatılabilir.

```mermaid
classDiagram
    class CompatibilityRule {
        <<abstract>>
        +setNext(rule) CompatibilityRule
        +validate(build, context) Violation[]
        #check(build, context) Violation[]
    }
    CompatibilityRule <|-- SocketMatchRule
    CompatibilityRule <|-- MemoryTypeRule
    CompatibilityRule <|-- PsuWattageRule
    CompatibilityRule <|-- CoolerRule
    CompatibilityRule <|-- BudgetRule
    CompatibilityRule o--> CompatibilityRule : next
```

**Değişime dayanıklılık:** Yeni bir kural = yeni bir sınıf + `createValidationChain` içine bir satır. [`validation.test.ts`](test/validation.test.ts) bunu gösteren bir test içerir.

## 6. Strategy — fiyat kaynağı

**Problem:** "Bir ürünün bugünkü fiyatı nedir?" sorusunun cevabı tek bir yerde sabitlenmişti.

**Çözüm:** `PricingStrategy` arayüzünün iki gerçekleştirmesi vardır: `CatalogPricing` (kataloğa yazılı fiyat, ücretsiz) ve `LivePricing` (Google aramasıyla doğrulanmış fiyat; kaynak arama sonucu olmalı, katalog fiyatının en az yarısı olmalı, katalogun 3 katından pahalı fiyat ayrı bir doğrulama aramasında en az 2 farklı mağazada görünmeli, 24 saat önbellek, bulunamazsa katalog fiyatına düşer). Aykırı fiyat koruması, 28.11.2026'da tek satıcının 42.583 TL'lik RAM ilanının 60.000 TL'lik bir isteği ~96.000 TL'ye çıkarmasından sonra eklendi. Seçim çalışma zamanında `PRICING_MODE` ortam değişkeniyle yapılır ([`composition.ts`](src/composition.ts)).

```mermaid
classDiagram
    class PricingStrategy {
        <<interface>>
        +getPrices(products) PriceMap
    }
    class CatalogPricing
    class LivePricing
    PricingStrategy <|.. CatalogPricing
    PricingStrategy <|.. LivePricing
    LivePricing --> PricingStrategy : yedek (fallback)
```

**Değişime dayanıklılık:** Kampanya fiyatı gibi yeni bir kaynak = yeni bir strateji sınıfı.

## Proje Değişikliği 1 — önerilen sistemi düzenleme

**Özellik:** Kullanıcı önerilen sistemde bir parçayı aynı kategoriden başka bir ürünle değiştirebilir, parça ekleyebilir, parça çıkarabilir ve son işlemden başlayarak geri alabilir. Her işlemden sonra toplam fiyat ve uyarılar yeniden hesaplanır.

**Mevcut tasarıma etkisi:** Yeni kod `src/editing/` klasöründedir. `PricingStrategy`, Builder ve doğrulama zinciri **değiştirilmeden** yeniden kullanıldı. Mevcut dosyalardaki değişiklikler: `app.ts` (yeni rota), `composition.ts` (iki servis aynı fiyat stratejisini, dolayısıyla aynı önbelleği paylaşır), `rateLimit.ts` (düzenlemenin kendi sınırları), `server.ts`, `types.ts` ve öneri yanıtına eklenen `budget_tl` alanı.

**Arayüz:** Kartlardaki "Değiştir" ve "Çıkar", üstteki "Parça Ekle" ve "Geri Al" düğmeleri ([`public/edit.js`](public/edit.js)) yalnızca bu adrese istek gönderir ve dönen sistemi, uyarıları ve işlem geçmişini gösterir. Komut üretme, çalıştırma ve geri alma sunucudadır; tarayıcıda kalıp mantığı yoktur.

### 7. Command — düzenleme ve geri alma

**Problem:** Değiştirme, ekleme ve çıkarma farklı işlemlerdir ve her birinin geri alınışı farklıdır. İşlem doğrudan listeye uygulansaydı, geri almak için neyin değiştiği bilinemezdi.

**Çözüm:** Her işlem `execute()` ve `undo()` bilen bir nesnedir ve geri almak için gereken bilgiyi kendi içinde saklar: `ReplacePartCommand` eski parçayı, `RemovePartCommand` parçanın listedeki eski sırasını. `BuildEditor` komutları çalıştırıp geçmişte tutar ama hangi komutun ne yaptığını bilmez. Parça listesini asıl değiştiren sınıf `EditableBuild`'dir. Hata veren komut geçmişe yazılmaz.

```mermaid
classDiagram
    class EditBuildService {
        <<Client>>
        +edit(request) EditBuildResponse
    }
    class BuildEditor {
        <<Invoker>>
        -history
        +run(command)
        +undo() BuildCommand
        +canUndo
        +descriptions
    }
    class BuildCommand {
        <<interface>>
        +description
        +execute()
        +undo()
    }
    class ReplacePartCommand {
        -oldPart
        -newPart
    }
    class AddPartCommand {
        -part
    }
    class RemovePartCommand {
        -part
        -removedAt
    }
    class EditableBuild {
        <<Receiver>>
        +parts
        +has(productId)
        +replacePart(oldId, newPart)
        +addPart(part, index)
        +removePart(productId)
    }
    EditBuildService --> BuildEditor : komutu verir
    BuildEditor o--> BuildCommand : geçmiş
    BuildCommand <|.. ReplacePartCommand
    BuildCommand <|.. AddPartCommand
    BuildCommand <|.. RemovePartCommand
    ReplacePartCommand --> EditableBuild
    AddPartCommand --> EditableBuild
    RemovePartCommand --> EditableBuild
```

### 8. Factory Method — istekten komut üretmek

**Problem:** İstek dışarıdan gelir ve tipine güvenilmez (`partId` boş, yazı ya da katalogda olmayan bir numara olabilir). Her işlemin denetimi de farklıdır: değiştirmede kategoriler aynı olmalı, eklemede ürün sistemde zaten bulunmamalı, çıkarmada sistemde en az bir parça kalmalıdır.

**Çözüm:** `CommandCreator` ortak adımları tutar (istek biçimi, ürünü katalogda ve sistemde bulma) ve soyut `createCommand()` metodunu çağırır. Hangi komutun hangi denetimle üretileceğine alt sınıflar karar verir. Hatalı istek `EditRequestError` verir ve kullanıcıya HTTP 400 olarak döner. Oluşturucu komutu yalnızca üretir, çalıştırmaz.

```mermaid
classDiagram
    class CommandCreator {
        <<abstract>>
        +create(build, request) BuildCommand
        #createCommand(build, request)* BuildCommand
        #productFromCatalog(id) Product
        #partInBuild(build, id) Product
    }
    class BuildCommand {
        <<interface>>
    }
    CommandCreator <|-- ReplaceCommandCreator
    CommandCreator <|-- AddCommandCreator
    CommandCreator <|-- RemoveCommandCreator
    CommandCreator <|-- UpgradeCommandCreator
    CommandCreator ..> BuildCommand
    BuildCommand <|.. ReplacePartCommand
    BuildCommand <|.. AddPartCommand
    BuildCommand <|.. RemovePartCommand
    ReplaceCommandCreator ..> ReplacePartCommand : üretir
    AddCommandCreator ..> AddPartCommand : üretir
    RemoveCommandCreator ..> RemovePartCommand : üretir
    BuildCommand <|.. CompositeCommand
    UpgradeCommandCreator ..> CompositeCommand : üretir
```

**Abstract Factory'den farkı:** `AIProviderFactory` birbirine bağlı iki ürünü (öneri ve fiyat istemcisi) aynı aileden üretir. `CommandCreator` tek ürün üretir ve değişen tek adımı alt sınıfa bırakır.

**Değişime dayanıklılık (iki kalıp birlikte):** Yeni bir işlem türü = yeni bir komut sınıfı + yeni bir oluşturucu + `EditBuildService` içindeki eşleme tablosuna bir satır. `BuildEditor`, `CommandCreator` ve diğer komutlar değişmez.

## Proje Değişikliği 2 — tek tıkla yükseltme paketleri

**Özellik:** Kullanıcı birbirine bağlı parçaları tek düğmeyle birlikte yükseltir ve tek "Geri Al" ile hepsini geri alır. Parçaları yapay zekâ değil, katalogdaki bilgilere göre kod seçer.

| Paket (`package`) | Ne değişir |
|---|---|
| Oyun (`gaming`) | Bir üst performans sınıfından en ucuz ekran kartı; yetmiyorsa güç kaynağı. Ekran belleği azaltılmaz. Kart yoksa eklenir |
| Platform (`platform`) | Bir üst sınıftan en ucuz işlemci; uymuyorsa anakart ve bellek, yetmiyorsa soğutucu. Bellek kapasitesi azaltılmaz, ekran kartsız sistemde dahili grafik korunur |
| Depolama (`storage`) | En az 1,5 kat büyük, en ucuz SSD |
| Tam paket (`full`) | Oyun ve depolama paketleri birlikte. Biri uygulanamıyorsa yalnızca diğeri uygulanır |

**Mevcut tasarıma etkisi** (değişen dosyalar):

| | Sınıf ve dosyalar |
|---|---|
| Yeni | `CompositeCommand`, `UpgradePlanner`, `GamingUpgradePlanner`, `PlatformUpgradePlanner`, `StorageUpgradePlanner`, `UpgradeCommandCreator` |
| Değişen | `EditBuildService` (eşleme tablosuna bir satır; parça sayısı sınırı artık işlemden sonra denetleniyor), `CommandCreator.ts` ve `types.ts` (isteğe `package`, ürüne `performance_tier` alanı), `CoolerRule` (ölçüsü `isCoolerEnough` olarak dışarı açıldı), `products.ts` (performans sınıfları), `prompt.ts` (bu alan yapay zekâya gönderilmez), `app.ts` (yalnızca yorum), `public/` (düğmeler) |
| Değişmeyen | `BuildEditor`, `EditableBuild`, üç komut sınıfı, mevcut üç oluşturucu, fiyat stratejileri, Builder ve doğrulama zincirinin kuruluşu |

`BuildEditor`'ın hiç değişmemesi, Değişiklik 1'de Command kalıbının doğru seçildiğini gösterir: paket de onun için sıradan bir komuttur.

### 9. Composite — paket de bir komuttur

**Problem:** "Ekran kartı + güç kaynağı" iki komuttur. Ayrı ayrı çalıştırılsalardı kullanıcı iki kez geri almak zorunda kalır, ikincisi hata verirse sistem yarım değişmiş olurdu.

**Çözüm:** `CompositeCommand` alt komutları tutar ve kendisi de `BuildCommand` arayüzünü uygular. `execute()` çocukları sırayla çalıştırır; biri hata verirse öncekileri geri alır. `undo()` çocukları **ters sırayla** geri alır, çünkü sonraki komut öncekinin sonucuna dayanabilir. Tam paket, içinde iki paket olan bir pakettir.

```mermaid
classDiagram
    class BuildCommand {
        <<interface>>
        +description
        +execute()
        +undo()
    }
    class CompositeCommand {
        -children
        +description
        +execute()
        +undo()
    }
    class BuildEditor {
        <<Client>>
        +run(command)
        +undo()
    }
    BuildCommand <|.. ReplacePartCommand
    BuildCommand <|.. AddPartCommand
    BuildCommand <|.. RemovePartCommand
    BuildCommand <|.. CompositeCommand
    CompositeCommand o--> BuildCommand : çocuklar
    BuildEditor --> BuildCommand
```

Tam paketin nesne ağacı (örnek sistemde):

```mermaid
flowchart TD
    A["Tam paket<br/><i>CompositeCommand</i>"] --> B["Oyun paketi<br/><i>CompositeCommand</i>"]
    A --> C["Depolama paketi<br/><i>CompositeCommand</i>"]
    B --> D["Ekran kartı değişir<br/><i>ReplacePartCommand</i>"]
    B --> E["Güç kaynağı değişir<br/><i>ReplacePartCommand</i>"]
    C --> F["SSD değişir<br/><i>ReplacePartCommand</i>"]
```

**Benzer kalıplardan farkı:** Decorator da sardığı nesneyle aynı arayüzü uygular ama **tek** nesneyi sarıp davranış ekler (`RetryingLLMClient`); Composite **birden çok** nesneyi parça-bütün ilişkisiyle toplar. Chain of Responsibility'de her halka yalnızca bir sonrakini bilir; Composite bütün çocuklarını bilir, onları kendisi çalıştırır ve geri alır.

### 10. Template Method — paket hazırlama sırası

**Problem:** Üç paket de aynı sırayla hazırlanır: adayları bul, uymayanları ele, en uygununu seç, bağlı parçaları ekle, komutu oluştur. Paketler yalnızca adımların içeriğinde ayrılır.

**Çözüm:** `UpgradePlanner.plan()` sırayı bir kez yazar. `findCandidates()` soyuttur, her alt sınıf yazmak zorundadır. `isSuitable()`, `chooseBest()` ve `linkedParts()` varsayılanı olan kancalardır (hook); alt sınıf yalnızca gerekeni değiştirir. En yalın örnek `StorageUpgradePlanner` yalnızca aday bulma adımını yazar.

```mermaid
classDiagram
    class UpgradePlanner {
        <<abstract>>
        #packageName*
        +plan(build) BuildCommand
        #findCandidates(build)* Product[]
        #isSuitable(build, candidate) boolean
        #chooseBest(candidates) Product
        #linkedParts(build, choice) Product[]
    }
    class GamingUpgradePlanner {
        #findCandidates(build)
        #isSuitable(build, gpu)
        #linkedParts(build, gpu)
    }
    class PlatformUpgradePlanner {
        #findCandidates(build)
        #isSuitable(build, cpu)
        #linkedParts(build, cpu)
    }
    class StorageUpgradePlanner {
        #findCandidates(build)
    }
    UpgradePlanner <|-- GamingUpgradePlanner
    UpgradePlanner <|-- PlatformUpgradePlanner
    UpgradePlanner <|-- StorageUpgradePlanner
    UpgradePlanner ..> CompositeCommand : üretir
```

**Benzer kalıplardan farkı:** Strategy algoritmanın **tamamını** nesne vererek değiştirir (`CatalogPricing` / `LivePricing`); Template Method sırayı sabit tutar, **bazı adımları** kalıtımla değiştirir. Factory Method'da (`CommandCreator`) alt sınıfa bırakılan adım yalnızca nesne üretir; burada bırakılan adımlar arama ve seçim yapar.

### Bir paket isteğinin yolu

```mermaid
sequenceDiagram
    participant S as EditBuildService
    participant F as UpgradeCommandCreator
    participant P as UpgradePlanner
    participant E as BuildEditor
    participant C as CompositeCommand
    participant K as Alt komutlar
    S->>F: create(build, package)
    F->>P: plan(build)
    P->>P: findCandidates → isSuitable → chooseBest → linkedParts
    P-->>F: CompositeCommand (ya da null)
    F-->>S: komut
    S->>E: run(komut)
    E->>C: execute()
    C->>K: sırayla execute()
    Note over C,K: Biri hata verirse öncekiler ters sırayla geri alınır
    E->>E: paketi geçmişe tek kayıt olarak yazar
```

**Değişime dayanıklılık (iki kalıp birlikte):** Yeni bir paket (ör. sessizlik paketi) = yeni bir `UpgradePlanner` alt sınıfı + `UpgradeCommandCreator` tablosuna bir satır + arayüze bir düğme. `CompositeCommand`, `BuildEditor` ve diğer paketler değişmez.

## Sınırlar

- **Yükseltme paketleri kaba bir sınıflamaya dayanır:** İşlemci ve ekran kartlarının `performance_tier` değerleri elle verilmiştir, ölçüm sonucu değildir ve oyun performansını esas alır. Kataloğa yeni bir işlemci ya da ekran kartı eklenince bu alan da yazılmalıdır; bir test bunu denetler.
- Paketler parçaları **katalog fiyatına** göre seçer; toplam sonra canlı fiyatla hesaplanır. Paket bütçeye bakmaz: bütçe %3'ten fazla aşılırsa kullanıcı yalnızca uyarılır. Platform paketi DDR4'ten DDR5'e geçerken belirgin biçimde pahalı olabilir.
- Yükseltme paketleri gerçek Gemini fiyat aramasıyla yalnızca bir öneri üzerinde elle denendi (bkz. [TEST.md](TEST.md)).
- **Düzenleme oturumları sunucunun belleğindedir:** 2 saat kullanılmayan oturum silinir, en fazla 500 oturum tutulur ve sunucu yeniden başlarsa geri alma geçmişi kaybolur. İstekle birlikte ekrandaki parçalar da gönderilirse düzenleme yeni bir oturumla sürer, ama eski işlemler artık geri alınamaz.
- Düzenleme uyumsuz bir parçayı **engellemez**, yalnızca uyarır (ör. DDR4 anakarta DDR5 bellek). Aynı üründen ikinci bir adet eklenemez ve bir sistemde en fazla 15 parça olabilir.
- Düzenleme gerçek Gemini fiyat aramasıyla yalnızca iki öneri üzerinde elle denendi (bkz. [TEST.md](TEST.md)).
- Doğrulama zinciri ihlalleri **uyarı olarak bildirir**; sistemi kendisi düzeltmez. Tek istisna bütçedir: toplam bütçeyi %10'dan fazla aşarsa servis yapay zekâdan **bir kez** düzeltme ister. Uyumluluk ihlalleri (soket, bellek, güç kaynağı, soğutucu) için böyle bir yeniden sorma yoktur.
- Aykırı fiyat koruması "kaç mağazada görünüyor" bilgisinde modelin kendi bildirimine dayanır. Koruma devreye girince o parça katalog fiyatıyla hesaplanır; ürün piyasada gerçekten pahalıysa toplam düşük görünebilir. Bu dalda bütçe düzeltmesi gerçek Gemini ile bir kez çalıştı (25.12.2026), aykırı fiyat doğrulaması ise yalnızca sahte sağlayıcıyla test edildi.
- Gerçek sağlayıcı yalnızca Gemini'dir; ikinci bir sağlayıcı (ör. başka bir model) eklenmemiştir. Mimari bunu bir fabrika ve bir adaptörle mümkün kılar.
- Bütçe, yapay zekânın `budget_tl` alanına güvenir; model bütçeyi yanlış okursa `BudgetRule` yanlış karşılaştırma yapar. Gerçek Gemini ile yapılan tek denemede bu alanın doğru doldurulup doldurulmadığı ayrıca doğrulanmamıştır.
- **Tasarımın bilinen bir sızıntısı:** Fiyat kaynağı doğrulaması Gemini'ye özgü iki şey içerir: `GROUNDING_REDIRECT_PREFIX` (Google'ın yönlendirme adresi, `src/pricing/priceParsing.ts`) ve fiyat arama metnindeki "Google arama sonucu" ifadesi (`src/pricing/LivePricing.ts`). Başka bir sağlayıcıya (ör. GPT) geçişte yeni fabrika ve adaptöre ek olarak bu doğrulamanın sağlayıcıya taşınması gerekir; yani geçiş tamamen "iki yeni sınıf"tan ibaret olmaz.
- Sağlayıcı (`AI_PROVIDER`) ve fiyat kaynağı (`PRICING_MODE`) sunucu başlarken seçilir; istek başına değiştirilemez ve arayüzde bir seçici yoktur.
- Builder ve Chain of Responsibility, Kalıp Haritası'nda belirtildiği gibi bu projede en ince uygulanan kalıplardır: Builder'daki iki Director yalnızca bir adımla ayrılır, zincir ise şu an bir kural listesi gibi davranır.
