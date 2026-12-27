import 'dotenv/config';
import path from 'node:path';
import express, { Request, Response } from 'express';
import { GoogleGenAI, GenerateContentParameters, GenerateContentResponse, ThinkingLevel } from '@google/genai';

import { products } from './products';
import { recommendLimiter, LIMITS } from './rateLimit';
import {
    budgetExcess,
    budgetLimit,
    correctionLimit,
    describeForPriceSearch,
    EXACT_MATCH_RULE,
    readBudget,
    isImprovement,
    buildCorrectionPrompt,
    isOutlierPrice,
    isVerifiedPrice,
    readStoreCount,
    buildVerificationPrompt,
    type SuspiciousPrice
} from './budget';
import type {
    Product,
    LivePrices,
    RecommendRequest,
    RecommendResponse,
    ErrorResponse,
    AiRecommendation
} from './types';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY tanımlı değil. .env dosyasına ekleyin.");
    process.exit(1);
}

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
// gemini-2.5-flash yeni API anahtarlarına kapatıldı
const GEMINI_MODEL = 'gemini-3.8-flash';
// Fiyat araması basit bir "bul ve yaz" işi: LOW ile ~10 sn, varsayılanla ~18 sn (ölçüm 26.10.2026).
// Öneri çağrısında düşünme kısılmaz: LOW'da 4 sistemin 4'ü bütçeyi aştı, varsayılanda hepsi doğruydu.
const PRICE_SEARCH_THINKING = ThinkingLevel.LOW;
// BUDGET_CORRECTION=off: toplam bütçe + %3'ü aşınca yapay zekâdan düzeltme istenmez (ek bir Gemini çağrısı olduğu için kapatılabilir)
const BUDGET_CORRECTION_ENABLED = (process.env.BUDGET_CORRECTION ?? 'on').toLowerCase() !== 'off';

// Yapay zekâya sadece piyasada bulunan ürünler gösterilir (stok 0 = artık satılmıyor)
const availableProducts = products.filter(p => p.stock > 0);
// Her öneri isteğinde prompt'a giden katalog: girintisiz ve yapay zekânın kullanmadığı stok alanı olmadan
const catalogForPrompt = JSON.stringify(availableProducts.map(({ stock, ...rest }) => rest));

// Render'da istek kullanıcı → Cloudflare → Render iç ağı → sunucu yolunu izler (loglarla doğrulandı:
// x-forwarded-for = "kullanıcı, cloudflare, 10.x"). 3 adıma güvenince req.ip Cloudflare'in yazdığı
// gerçek kullanıcı IP'si olur; kullanıcının başlığa eklediği sahte IP'ler dikkate alınmaz.
app.set('trust proxy', 3);
// Arayüz ve API aynı adreste olduğu için CORS açılmaz: başka siteler API'yi tarayıcıdan çağıramaz
app.use(express.json({ limit: '10kb' }));
// src/ (tsx) ve dist/ (derlenmiş) klasörlerinden aynı public/ klasörünü bul
app.use(express.static(path.join(__dirname, '..', 'public')));

// Hata nesnesinden HTTP durum kodunu güvenli şekilde oku (Gemini SDK hataları .status taşır)
function getErrorStatus(error: unknown): number | undefined {
    if (typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number') {
        return error.status;
    }
    return undefined;
}

function getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

// ============================================================
// RETRY MEKANİZMASI
// ============================================================
async function callGeminiWithRetry(requestOptions: GenerateContentParameters, maxRetries = 3): Promise<GenerateContentResponse> {
    const baseDelay = 2000;

    for (let attempt = 0; ; attempt++) {
        try {
            const response = await ai.models.generateContent(requestOptions);
            if (attempt > 0) console.log(`✅ Gemini ${attempt + 1}. denemede başarılı.`);
            return response;
        } catch (error) {
            const isRetryable = getErrorStatus(error) === 503;
            const isLastAttempt = attempt === maxRetries;

            if (!isRetryable) throw error;
            if (isLastAttempt) {
                console.error(`❌ Gemini ${maxRetries + 1} deneme sonrasında başarısız.`);
                throw error;
            }

            const delay = baseDelay * Math.pow(2, attempt);
            console.warn(`⚠️ 503 hatası. ${delay / 1000}s sonra tekrar denenecek...`);
            await new Promise(r => setTimeout(r, delay));
        }
    }
}

// ============================================================
// SADECE ÖNERİLEN ÜRÜNLERİN GERÇEK FİYATINI ÇEKEN FONKSİYON
// ============================================================
// Canlı fiyat katalog fiyatının yarısından düşükse reddedilir (taksit tutarı, ikinci el ilan).
// Kesin bir üst sınır yok: RAM/SSD fiyatları gerçekten katlandı (ör. 32GB DDR5 katalogda 4.100 TL,
// Akakçe'de 36.000 TL). Yanlış fiyatlara karşı asıl koruma kaynağın arama sonucu olmasıdır.
// Katalogun 3 katından pahalı fiyat ise ayrıca doğrulanır (bkz. budget.ts, verifyOutliers).
const MIN_PRICE_RATIO = 0.5;

// Bulunan fiyat 24 saat önbellekte tutulur; aynı ürünün fiyatı her istekte zıplamaz
const PRICE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedPrice {
    price: number;
    source?: string;
    expiresAt: number;
}

const priceCache = new Map<number, CachedPrice>();

// Google aramasının döndürdüğü bağlantılar bu adresle başlar. Modelin kendi yazdığı
// adresler (ör. hepsiburada.com/...) uydurma olabildiği için kaynak sayılmaz.
const GROUNDING_REDIRECT_PREFIX = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/';

function isSearchSource(source: string | undefined, groundingUris: Set<string>): boolean {
    if (!source) return false;
    return source.startsWith(GROUNDING_REDIRECT_PREFIX) || groundingUris.has(source);
}

// Modelin cevabındaki JSON nesnesini çıkar (```json bloğu veya açıklama metni içinde olabilir)
function extractJsonObject(text: string): Record<string, unknown> | null {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
        const parsed: unknown = JSON.parse(text.slice(start, end + 1));
        return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : null;
    } catch {
        return null;
    }
}

// Bir ürünün değeri { "price": 5499, "source": "https://..." } veya düz sayı olarak gelebilir
function readPriceEntry(entry: unknown): { price: number; source?: string } | null {
    if (typeof entry === 'object' && entry !== null && 'price' in entry) {
        const price = Number(entry.price);
        const source = 'source' in entry && typeof entry.source === 'string' ? entry.source : undefined;
        return Number.isFinite(price) && price > 0 ? { price, source } : null;
    }
    const price = Number(entry);
    return Number.isFinite(price) && price > 0 ? { price } : null;
}

// Gemini'nin arama aracıyla gerçekten ziyaret ettiği adresler (fiyat kaynağı doğrulaması bunları kullanır)
function groundingUrisOf(response: GenerateContentResponse): Set<string> {
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    return new Set(
        chunks
            .map(chunk => chunk.web?.uri)
            .filter((uri): uri is string => typeof uri === 'string')
    );
}

// Katalogdan çok pahalı çıkan (aykırı) fiyatları tek bir ek aramayla doğrular. Fiyat ya katalogun
// OUTLIER_PRICE_RATIO katına inmişse ya da en az MIN_VERIFYING_STORES farklı mağazada görünüyorsa kabul edilir;
// aksi halde (tek mağaza, cevap yok, arama hatası) fiyat önbelleğe yazılmaz ve katalog fiyatı kullanılır.
async function verifyOutliers(suspicious: SuspiciousPrice[], prices: LivePrices, now: number): Promise<void> {
    try {
        console.log(`🔎 ${suspicious.length} şüpheli fiyat için doğrulama araması...`);
        const response = await callGeminiWithRetry({
            model: GEMINI_MODEL,
            contents: buildVerificationPrompt(suspicious),
            config: {
                tools: [{ googleSearch: {} }],
                thinkingConfig: { thinkingLevel: PRICE_SEARCH_THINKING }
            }
        });

        const groundingUris = groundingUrisOf(response);
        const text = response.text || "";
        const parsedOrNull = extractJsonObject(text);
        const parsed = parsedOrNull ?? {};
        // Doğrulama neden başarısız oluyor sorusunu loglardan cevaplayabilmek için ham yanıtın başı yazılır (kaynak adresleri kısaltılır)
        console.log(`   📋 Doğrulama yanıtı (${text.length} karakter, ${groundingUris.size} arama kaynağı, JSON ${parsedOrNull ? "var" : "yok"}): ${text.replace(/https:\/\/vertexaisearch\S*/g, "<kaynak>").replace(/\s+/g, " ").slice(0, 400)}`);

        for (const { product: p, firstPrice } of suspicious) {
            const raw = parsed[`ID${p.id}`];
            const entry = readPriceEntry(raw);
            const label = `ID${p.id} ${p.brand} ${p.model}`;

            if (!entry) {
                console.log(`   ❌ ${label}: ${firstPrice} TL doğrulanamadı, yanıtta bu ürün için fiyat yok; katalog fiyatı kullanılacak`);
                continue;
            }
            if (!isSearchSource(entry.source, groundingUris)) {
                console.log(`   ❌ ${label}: ${firstPrice} TL doğrulanamadı, ${Math.round(entry.price)} TL için kaynak arama sonucu değil (${entry.source ?? "kaynak yok"}); katalog fiyatı kullanılacak`);
                continue;
            }

            const price = Math.round(entry.price);
            const stores = readStoreCount(raw);

            if (price / p.price < MIN_PRICE_RATIO) {
                console.log(`   ❌ ${label}: doğrulama fiyatı ${price} TL reddedildi (katalog ${p.price} TL)`);
                continue;
            }

            if (!isVerifiedPrice(price, stores, p.price)) {
                console.log(`   ❌ ${label}: ${price} TL yalnızca ${stores} mağazada görünüyor, aykırı fiyat sayıldı; katalog fiyatı kullanılacak`);
                continue;
            }

            prices[`ID${p.id}`] = price;
            priceCache.set(p.id, { price, source: entry.source, expiresAt: now + PRICE_CACHE_TTL_MS });
            console.log(`   ✅ ${label}: ${price} TL doğrulandı (${stores} mağaza), kaynak: ${entry.source ?? "yok"}`);
        }
    } catch (err) {
        console.warn("⚠️ Fiyat doğrulaması başarısız, katalog fiyatları kullanılacak:", getErrorMessage(err));
    }
}

// Bir grup ürünün fiyatını tek bir Gemini isteğiyle arar; kabul edilen fiyatları `prices`'a ve
// önbelleğe yazar, fiyatı bulunamayan veya reddedilen ürünleri döndürür.
async function searchPricesOnce(toSearch: Product[], prices: LivePrices, now: number): Promise<Product[]> {
    const productList = toSearch
        .map(p => `ID${p.id}: ${describeForPriceSearch(p)}`)
        .join('\n');

    const missing: Product[] = [];
    const suspicious: SuspiciousPrice[] = [];

    try {
        const response = await callGeminiWithRetry({
            model: GEMINI_MODEL,
            contents: `Türkiye'de şu PC bileşenlerinin güncel, sıfır ürün satış fiyatlarını ara. Her ürün için ayrı arama yap; fiyat karşılaştırma sitelerini (Akakçe, Cimri) ve e-ticaret sitelerini (Hepsiburada, Trendyol, İtopya) kullan:

${productList}

Kurallar:
- Fiyat, ürünün tek seferde ödenen TL fiyatı olmalı; taksit tutarı, ikinci el veya farklı model fiyatı kullanma.
- ${EXACT_MATCH_RULE}
- Her fiyat için o fiyatı gördüğün Google arama sonucunun bağlantısını "source" alanına olduğu gibi kopyala; adres uydurma veya kendin yazma.
- Fiyatı bu aramada gördüğün sonuçlardan al, kendi bilgine dayanarak fiyat yazma.
- Güvenilir bir fiyat bulamadığın ürün için null yaz.

Sadece şu JSON formatında yanıt ver, başka hiçbir şey yazma:
{"ID1": {"price": 4200, "source": "https://..."}, "ID11": null}`,
            config: {
                tools: [{ googleSearch: {} }],
                thinkingConfig: { thinkingLevel: PRICE_SEARCH_THINKING }
            }
        });

        const groundingUris = groundingUrisOf(response);
        const parsed = extractJsonObject(response.text || "");

        if (!parsed) {
            console.warn("⚠️ Fiyat cevabında JSON bulunamadı.");
            return toSearch;
        }

        toSearch.forEach(p => {
            const entry = readPriceEntry(parsed[`ID${p.id}`]);
            const label = `ID${p.id} ${p.brand} ${p.model}`;

            if (!entry) {
                console.log(`   ➖ ${label}: bulunamadı`);
                missing.push(p);
                return;
            }

            const price = Math.round(entry.price);

            if (!isSearchSource(entry.source, groundingUris)) {
                console.log(`   ❌ ${label}: ${price} TL reddedildi, kaynak arama sonucu değil: ${entry.source ?? "yok"}`);
                missing.push(p);
                return;
            }

            const ratio = price / p.price;
            if (ratio < MIN_PRICE_RATIO) {
                console.log(`   ❌ ${label}: ${price} TL reddedildi (katalog ${p.price} TL), kaynak: ${entry.source ?? "yok"}`);
                missing.push(p);
                return;
            }

            // Katalogdan çok pahalı fiyat hemen kabul edilmez; ayrıca doğrulanır
            if (isOutlierPrice(price, p.price)) {
                console.log(`   ⚠️ ${label}: ${price} TL şüpheli (katalog ${p.price} TL), doğrulanacak`);
                suspicious.push({ product: p, firstPrice: price });
                return;
            }

            prices[`ID${p.id}`] = price;
            priceCache.set(p.id, { price, source: entry.source, expiresAt: now + PRICE_CACHE_TTL_MS });
            console.log(`   ✅ ${label}: ${price} TL, kaynak: ${entry.source ?? "yok"}`);
        });

        // Doğrulanamayan şüpheli fiyatlar `missing`'e girmez: aynı fiyat tekrar gelir, ikinci deneme boşa gider.
        // Fiyatsız kalırlar ve katalog fiyatıyla hesaplanırlar.
        if (suspicious.length > 0) await verifyOutliers(suspicious, prices, now);

        return missing;
    } catch (err) {
        console.warn("⚠️ Fiyat araması başarısız:", getErrorMessage(err));
        return toSearch;
    }
}

async function fetchRealPricesForProducts(selectedProducts: Product[]): Promise<LivePrices> {
    const prices: LivePrices = {};
    const now = Date.now();

    // Önbellekte geçerli fiyatı olan ürünleri tekrar arama
    const toSearch = selectedProducts.filter(p => {
        const cached = priceCache.get(p.id);
        if (cached && cached.expiresAt > now) {
            prices[`ID${p.id}`] = cached.price;
            return false;
        }
        return true;
    });

    if (selectedProducts.length > toSearch.length) {
        console.log(`💾 ${selectedProducts.length - toSearch.length} ürünün fiyatı önbellekten alındı.`);
    }
    if (toSearch.length === 0) return prices;

    console.log(`🔍 ${toSearch.length} ürün için gerçek fiyat aranıyor...`);
    let missing = await searchPricesOnce(toSearch, prices, now);

    // Bulunamayanlar için tek bir ikinci deneme (kota için ürün başına ayrı istek atılmaz)
    if (missing.length > 0) {
        console.log(`🔁 ${missing.length} ürün için ikinci deneme...`);
        missing = await searchPricesOnce(missing, prices, now);
    }

    const found = toSearch.filter(p => prices[`ID${p.id}`] !== undefined).length;
    console.log(`✅ Fiyat araması bitti: ${found}/${toSearch.length} canlı fiyat, ${toSearch.length - found} ürün katalog fiyatında.`);
    return prices;
}

// ============================================================
// ÖNERİNİN FİYATLANIP SİSTEME DÖNÜŞTÜRÜLMESİ VE BÜTÇE DÜZELTMESİ
// ============================================================
interface PricedRecommendation {
    products: Product[];
    totalPrice: number;
    priceOverrides: Record<number, number>;
    explanation: string;
}

// Gemini'nin önerdiği ID'leri kataloğa göre doğrular, sadece bu ürünlerin gerçek fiyatını arar ve toplamı hesaplar
async function priceRecommendation(result: AiRecommendation): Promise<PricedRecommendation> {
    const recommendedIds: unknown[] = Array.isArray(result.recommended_product_ids)
        ? result.recommended_product_ids
        : [];
    const explanation = typeof result.ai_explanation === 'string' && result.ai_explanation
        ? result.ai_explanation
        : "Sisteminiz başarıyla oluşturuldu.";

    // Ürün ID'lerini veritabanına göre doğrula
    const products: Product[] = [];
    recommendedIds.forEach(id => {
        const product = availableProducts.find(p => p.id === Number(id));
        if (product) {
            // Aynı ürün iki kez önerilirse toplam fiyata iki kez yazılmasın
            if (!products.includes(product)) products.push(product);
        } else {
            console.warn(`⚠️ Geçersiz ürün ID'si önerildi: ${id}`);
        }
    });

    // 2. AŞAMA: Sadece önerilen ürünler için gerçek fiyat ara
    const realPrices = await fetchRealPricesForProducts(products);

    // Gerçek fiyatlarla toplam fiyatı ve override map'i oluştur
    let totalPrice = 0;
    const priceOverrides: Record<number, number> = {};

    products.forEach(p => {
        const realPrice = realPrices[`ID${p.id}`] || p.price;
        totalPrice += realPrice;
        priceOverrides[p.id] = realPrice;
    });

    return { products, totalPrice, priceOverrides, explanation };
}

// Toplam bütçe + tolerans payını aşınca Gemini'ye güncel fiyatları gösterip sistemi yeniden düzenletir (yalnızca bir kez).
// Düzeltme daha kötüyse (daha pahalı ya da kategori eksik) ya da başarısız olursa null döner, ilk öneri korunur.
async function tryBudgetCorrection(
    userPrompt: string,
    budget: number,
    first: PricedRecommendation,
    systemInstruction: string
): Promise<PricedRecommendation | null> {
    try {
        console.log(`🔧 Toplam ${first.totalPrice} TL, bütçe ${budget} TL: yapay zekâdan düzeltme isteniyor...`);
        const response = await callGeminiWithRetry({
            model: GEMINI_MODEL,
            contents: buildCorrectionPrompt({
                userPrompt,
                budget,
                total: first.totalPrice,
                parts: first.products,
                prices: first.priceOverrides
            }),
            config: { systemInstruction, responseMimeType: "application/json" }
        });

        let text = response.text?.trim() || "";
        if (text.startsWith("```")) text = text.replace(/^```json\s*/i, "").replace(/```$/, "").trim();
        const parsed: unknown = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') throw new Error("Düzeltme yanıtı nesne değil");

        const corrected = await priceRecommendation(parsed as AiRecommendation);
        const better = isImprovement(
            { parts: first.products, total: first.totalPrice },
            { parts: corrected.products, total: corrected.totalPrice }
        );

        if (!better) {
            console.log(`🔧 Düzeltme işe yaramadı (${corrected.totalPrice} TL), ilk öneri korunuyor.`);
            return null;
        }
        console.log(`🔧 Düzeltme uygulandı: ${first.totalPrice} TL → ${corrected.totalPrice} TL`);
        return corrected;
    } catch (error) {
        console.warn("⚠️ Bütçe düzeltmesi başarısız, ilk öneri korunuyor:", getErrorMessage(error));
        return null;
    }
}

// ============================================================
// ROTALAR
// ============================================================

app.get('/', (req: Request, res: Response) => {
    res.send('AI-Powered PC Store Backend Çalışıyor!');
});

app.get('/api/products', (req: Request, res: Response<Product[]>) => {
    res.json(products);
});

app.post('/api/recommend-pc', recommendLimiter, async (
    req: Request<{}, RecommendResponse | ErrorResponse, RecommendRequest>,
    res: Response<RecommendResponse | ErrorResponse>
) => {
    try {
        const { userPrompt } = req.body ?? {};

        if (!userPrompt) {
            return res.status(400).json({ error: "Lütfen yapay zekaya bir mesaj gönderin." });
        }

        const systemInstruction = `
        Sen bir bilgisayar donanımı uzmanısın ve bir e-ticaret sitesinin akıllı sistem toplama asistanısın.
        Görevin, kullanıcının isteklerine (bütçe, oyun/program tercihleri, özel istekler) en uygun bilgisayar sistemini oluşturmaktır.

        AŞAĞIDAKİ ÜRÜN HAVUZUNU KULLANMAK ZORUNDASIN. Havuzda olmayan hiçbir ürünü listeye ekleme:
        ${catalogForPrompt}

        UYULMASI ZORUNLU KURALLAR:
        1. Toplam sistem fiyatı kullanıcının belirttiği bütçeyi kesinlikle AŞMAMALIDIR.
        2. Seçtiğin parçalar birbiriyle uyumlu olmalıdır (AM4↔AM4↔DDR4, AM5↔AM5↔DDR5, LGA1700↔LGA1700).
        3. Kullanıcı komple bir bilgisayar toplamak istiyorsa sistemde mutlaka en az 1 adet CPU, 1 adet GPU, 1 adet Motherboard, 1 adet RAM, 1 adet Power (PSU), 1 adet SSD, 1 adet Case ve 1 adet Cooler (işlemci soğutucu) bulunmalıdır. Katalogdaki işlemciler soğutucusuz satılır.
           İSTİSNA: specs'inde integrated_graphics olan işlemcilerde (i5-12400, Ryzen 5 8600G) GPU zorunlu değildir. Bütçe ekran kartlı bir sisteme yetmiyorsa ekran kartsız sistem kur ve açıklamada dahili grafiğin neleri kaldırabileceğini, ileride ekran kartı eklenebileceğini belirt. Bütçe kartlı sisteme yetiyorsa ve kullanıcı oyun oynamak istiyorsa ekran kartı ekle.
           Önemli: bu istisna yalnızca integrated_graphics alanı olan işlemciler içindir; diğer işlemcilerle her zaman GPU seç.
        4. Kullanıcı sadece belirli bir parça istiyorsa (Örn: "sadece ekran kartı göster") sadece o kategorileri listele.
        5. Soğutucu işlemcinin gücüne uygun olmalıdır: 65W işlemciye herhangi bir soğutucu; 105W-120W işlemciye en az "Hava - tek kule"; 125W işlemciye (i5-14600K, i7-14700K) "Hava - çift kule" veya sıvı; i9-14900K'ya sıvı soğutucu (tercihen 360mm).
        6. Güç kaynağının gücü, ekran kartının power_recommendation değerinden düşük olmamalıdır.
        7. Isınma endişesi varsa açıklamada belirt.
        8. Kullanıcı bir bütçe belirttiyse budget_tl alanına bunu TL cinsinden tek bir sayı olarak yaz (ör. "40 bin" → 40000); bütçe belirtmediyse null yaz.

        YANIT FORMATI (sadece JSON, markdown yok):
        {
          "recommended_product_ids": [1, 11, 22, 32, 41, 51, 57, 61],
          "total_price": 22400,
          "budget_tl": 25000,
          "ai_explanation": "Kullanıcıya sistemin neden seçildiğini açıklayan kısa ve profesyonel bir Türkçe mesaj."
        }`;

        // 1. AŞAMA: Gemini'den ürün önerisi al
        const response = await callGeminiWithRetry({
            model: GEMINI_MODEL,
            contents: userPrompt,
            config: {
                systemInstruction,
                responseMimeType: "application/json"
            }
        });

        let aiResponseText = response.text?.trim() || "";
        if (aiResponseText.startsWith("```")) {
            aiResponseText = aiResponseText.replace(/^```json\s*/i, "").replace(/```$/, "").trim();
        }

        let resultJson: AiRecommendation;
        try {
            resultJson = JSON.parse(aiResponseText);
        } catch (parseError) {
            console.error("JSON Parse Hatası:", parseError, "Ham metin:", aiResponseText);
            return res.status(500).json({ error: "Yapay zeka geçersiz JSON döndü. Lütfen tekrar deneyin." });
        }

        if (!resultJson || typeof resultJson !== 'object') {
            return res.status(500).json({ error: "Geçersiz yanıt formatı alındı." });
        }

        // 2. AŞAMA: önerilen ürünler için gerçek fiyat ve toplam
        let system = await priceRecommendation(resultJson);

        // Seçim katalog fiyatlarıyla yapıldı; canlı fiyatlar toplamı bütçeyi %10'dan fazla aştıysa tek bir düzeltme denenir.
        // Küçük aşımlar olduğu gibi bırakılır: düzeltme sistemi gereğinden fazla ucuzlatıyordu.
        const budget = readBudget(resultJson.budget_tl);
        if (budget !== null && BUDGET_CORRECTION_ENABLED && system.totalPrice > correctionLimit(budget)) {
            system = await tryBudgetCorrection(userPrompt, budget, system, systemInstruction) ?? system;
        }
        const excess = budgetExcess(system.totalPrice, budget);
        if (budget !== null && excess > 0) {
            console.warn(`⚠️ Toplam ${system.totalPrice} TL, bütçe ${budget} TL'yi (tolerans payıyla ${budgetLimit(budget)} TL) aşıyor.`);
        }

        return res.json({
            recommended_product_ids: system.products.map(p => p.id),
            total_price: system.totalPrice,
            ai_explanation: system.explanation,
            price_overrides: system.priceOverrides,
            budget_excess: excess
        });

    } catch (error) {
        console.error("AI Hatası:", error);

        let errorMessage = "Yapay zeka yanıt oluştururken beklenmedik bir hata oluştu. Lütfen tekrar deneyin.";
        let statusCode = 500;

        const status = getErrorStatus(error);
        if (status === 429) {
            errorMessage = "Yapay zeka kullanım kotası sınırına ulaşıldı. Lütfen birkaç dakika sonra tekrar deneyin.";
            statusCode = 429;
        } else if (status === 503) {
            errorMessage = "Yapay zeka sunucuları şu anda aşırı yoğun. Tüm yeniden deneme girişimleri başarısız oldu.";
            statusCode = 503;
        } else if (status === 400) {
            errorMessage = "Yapay zekaya gönderilen istek geçersiz veya çok uzun. Lütfen daha kısa ve net yazın.";
            statusCode = 400;
        }

        return res.status(statusCode).json({ error: errorMessage });
    }
});

app.listen(PORT, () => {
    console.log(`✅ Sunucu ${PORT} portunda başarıyla başlatıldı.`);
    console.log(`🛡️ Sınırlar: IP başına ${LIMITS.perIpPerMinute}/dk ve ${LIMITS.perIpPerDay}/gün, toplam ${LIMITS.globalPerDay}/gün, mesaj ${LIMITS.maxPromptLength} karakter.`);
});
