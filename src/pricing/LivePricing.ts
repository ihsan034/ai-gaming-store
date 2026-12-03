import type { Product } from '../types';
import type { LLMClient } from '../ai/LLMClient';
import { getErrorMessage } from '../ai/errors';
import type { PriceMap, PricingStrategy } from './PricingStrategy';
import { CatalogPricing } from './CatalogPricing';
import { extractJsonObject, readPriceEntry, readStoreCount, isSearchSource } from './priceParsing';

// ============================================================
// [Kalıp: STRATEGY — Concrete Strategy #2]
// ============================================================
// Canlı fiyat katalog fiyatının yarısından düşükse reddedilir (taksit tutarı, ikinci el ilan).
// Kesin bir üst sınır yok: RAM/SSD fiyatları gerçekten katlandı (ör. 32GB DDR5 katalogda 4.100 TL,
// Akakçe'de 36.000 TL). Yanlış fiyatlara karşı asıl koruma kaynağın arama sonucu olmasıdır.
export const MIN_PRICE_RATIO = 0.5;

// Tek bir mağazanın aşırı ilanı gerçek piyasa fiyatı sayılmasın diye: canlı fiyat katalog fiyatının bu
// katından fazlaysa hemen kabul edilmez, ayrı bir doğrulama aramasına gider. 28.11.2026'da Akakçe'de
// tek satıcının 42.583 TL'lik ilanı (kit normalde ~6.700 TL) 60.000 TL'lik isteği 96.000 TL'ye çıkarmıştı.
export const OUTLIER_PRICE_RATIO = 3;

// Şüpheli fiyatın kabul edilmesi için, o fiyata yakın (en ucuzun %20'si içinde) stoklu fiyat veren en az
// bu kadar farklı mağaza gerekir. Gerçek piyasa artışı birçok mağazada görünür; tek mağaza fiyatı görünmez.
export const MIN_VERIFYING_STORES = 2;

// Bulunan fiyat 24 saat önbellekte tutulur; aynı ürünün fiyatı her istekte zıplamaz
export const PRICE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedPrice {
    price: number;
    source?: string;
    expiresAt: number;
}

export interface LivePricingOptions {
    // Canlı fiyat bulunamayan ürünler için yedek strateji (varsayılan: katalog fiyatı)
    fallback?: PricingStrategy;
    // Testlerde zamanı kontrol etmek için
    now?: () => number;
    cacheTtlMs?: number;
}

// Fiyat aramasında ürünün nasıl yazılacağı. RAM'de DDR türü model adında yoksa eklenir: Corsair Vengeance
// hem DDR4 hem DDR5 olarak satıldığı için "16GB (2x8) Vengeance 3200MHz" tek başına yanlış ürünün fiyatını getirebilir.
export function describeForPriceSearch(product: Product): string {
    const name = `${product.brand} ${product.model}`;
    const ramType = product.category === 'RAM' ? product.specs.ram_type : undefined;
    return typeof ramType === 'string' && !name.toUpperCase().includes(ramType.toUpperCase())
        ? `${name} ${ramType}`
        : name;
}

// Fiyat aramasının ürün eşleştirme kuralı (hem ilk arama hem doğrulama araması kullanır)
export const EXACT_MATCH_RULE = 'Ürün adındaki model, kapasite, kit düzeni (ör. 2x8 ile 1x16 farklıdır) ve DDR türü birebir eşleşmeli; DDR4 ile DDR5 veya farklı kapasite ya da kit farklı üründür, onların fiyatını kullanma.';

export function buildPriceSearchPrompt(products: Product[]): string {
    const productList = products
        .map(p => `ID${p.id}: ${describeForPriceSearch(p)}`)
        .join('\n');

    return `Türkiye'de şu PC bileşenlerinin güncel, sıfır ürün satış fiyatlarını ara. Her ürün için ayrı arama yap; fiyat karşılaştırma sitelerini (Akakçe, Cimri) ve e-ticaret sitelerini (Hepsiburada, Trendyol, İtopya) kullan:

${productList}

Kurallar:
- Fiyat, ürünün tek seferde ödenen TL fiyatı olmalı; taksit tutarı, ikinci el veya farklı model fiyatı kullanma.
- ${EXACT_MATCH_RULE}
- Her fiyat için o fiyatı gördüğün Google arama sonucunun bağlantısını "source" alanına olduğu gibi kopyala; adres uydurma veya kendin yazma.
- Fiyatı bu aramada gördüğün sonuçlardan al, kendi bilgine dayanarak fiyat yazma.
- Güvenilir bir fiyat bulamadığın ürün için null yaz.

Sadece şu JSON formatında yanıt ver, başka hiçbir şey yazma:
{"ID1": {"price": 4200, "source": "https://..."}, "ID11": null}`;
}

export interface SuspiciousPrice {
    product: Product;
    firstPrice: number;
}

// Katalogdan çok pahalı çıkan fiyatları doğrulatan arama isteği. Cevapta fiyatla birlikte "kaç farklı
// mağazada bu fiyata yakın stoklu ilan var" bilgisi istenir.
export function buildVerificationPrompt(items: readonly SuspiciousPrice[]): string {
    const productList = items
        .map(({ product: p, firstPrice }) =>
            `ID${p.id}: ${describeForPriceSearch(p)} (ilk bulunan fiyat: ${firstPrice} TL, katalog fiyatı: ${p.price} TL)`)
        .join('\n');

    return `Türkiye'de şu PC bileşenlerinin fiyatını DOĞRULA. İlk aramada fiyatlar kataloğumuzdan çok yüksek çıktı; tek bir mağazanın aşırı ilanı olabilir:

${productList}

Her ürün için fiyat karşılaştırma sitelerine (Akakçe, Cimri) ve e-ticaret sitelerine (Hepsiburada, Trendyol, İtopya, MediaMarkt, Vatan) bak ve şunları bildir:
- "price": ürünün stokta olan en düşük güncel, sıfır, tek seferde ödenen TL fiyatı (taksit, ikinci el veya farklı model değil). ${EXACT_MATCH_RULE}
- "stores": ürünü stokta satan ve fiyatı "price" değerinden en fazla %20 yüksek olan FARKLI mağaza sayısı ("price" veren mağaza dahil). Yalnızca tek mağaza varsa 1 yaz.
- "source": fiyatı gördüğün Google arama sonucunun bağlantısı; olduğu gibi kopyala, adres uydurma.
Güvenilir bir fiyat bulamadığın ürün için null yaz.

Sadece şu JSON formatında yanıt ver, başka hiçbir şey yazma:
{"ID1": {"price": 4200, "stores": 3, "source": "https://..."}, "ID11": null}`;
}

export class LivePricing implements PricingStrategy {
    readonly name = 'live';

    private readonly cache = new Map<number, CachedPrice>();
    private readonly fallback: PricingStrategy;
    private readonly now: () => number;
    private readonly cacheTtlMs: number;

    constructor(private readonly client: LLMClient, options: LivePricingOptions = {}) {
        this.fallback = options.fallback ?? new CatalogPricing();
        this.now = options.now ?? Date.now;
        this.cacheTtlMs = options.cacheTtlMs ?? PRICE_CACHE_TTL_MS;
    }

    async getPrices(products: Product[]): Promise<PriceMap> {
        const prices: PriceMap = {};
        const now = this.now();

        // Önbellekte geçerli fiyatı olan ürünleri tekrar arama
        const toSearch = products.filter(p => {
            const cached = this.cache.get(p.id);
            if (cached && cached.expiresAt > now) {
                prices[p.id] = cached.price;
                return false;
            }
            return true;
        });

        if (products.length > toSearch.length) {
            console.log(`💾 ${products.length - toSearch.length} ürünün fiyatı önbellekten alındı.`);
        }

        if (toSearch.length > 0) {
            console.log(`🔍 ${toSearch.length} ürün için gerçek fiyat aranıyor...`);
            let missing = await this.searchOnce(toSearch, prices, now);

            // Bulunamayanlar için tek bir ikinci deneme (kota için ürün başına ayrı istek atılmaz)
            if (missing.length > 0) {
                console.log(`🔁 ${missing.length} ürün için ikinci deneme...`);
                missing = await this.searchOnce(missing, prices, now);
            }

            const found = toSearch.filter(p => prices[p.id] !== undefined).length;
            console.log(`✅ Fiyat araması bitti: ${found}/${toSearch.length} canlı fiyat, ${toSearch.length - found} ürün katalog fiyatında.`);
        }

        // Canlı fiyatı bulunamayanlar yedek stratejiye düşer
        const unresolved = products.filter(p => prices[p.id] === undefined);
        if (unresolved.length > 0) Object.assign(prices, await this.fallback.getPrices(unresolved));

        return prices;
    }

    // Bir grup ürünün fiyatını tek bir istekle arar; kabul edilen fiyatları `prices`'a ve
    // önbelleğe yazar, fiyatı bulunamayan veya reddedilen ürünleri döndürür.
    private async searchOnce(toSearch: Product[], prices: PriceMap, now: number): Promise<Product[]> {
        const missing: Product[] = [];
        const suspicious: SuspiciousPrice[] = [];

        try {
            const response = await this.client.generate({ prompt: buildPriceSearchPrompt(toSearch) });
            const groundingUris = new Set(response.groundingUris);
            const parsed = extractJsonObject(response.text);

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

                if (price / p.price < MIN_PRICE_RATIO) {
                    console.log(`   ❌ ${label}: ${price} TL reddedildi (katalog ${p.price} TL), kaynak: ${entry.source ?? "yok"}`);
                    missing.push(p);
                    return;
                }

                // Katalogdan çok pahalı fiyat hemen kabul edilmez; ayrıca doğrulanır
                if (price / p.price > OUTLIER_PRICE_RATIO) {
                    console.log(`   ⚠️ ${label}: ${price} TL şüpheli (katalog ${p.price} TL), doğrulanacak`);
                    suspicious.push({ product: p, firstPrice: price });
                    return;
                }

                prices[p.id] = price;
                this.cache.set(p.id, { price, source: entry.source, expiresAt: now + this.cacheTtlMs });
                console.log(`   ✅ ${label}: ${price} TL, kaynak: ${entry.source ?? "yok"}`);
            });

            // Doğrulanamayan şüpheli fiyatlar `missing`'e girmez: aynı fiyat tekrar gelir, ikinci deneme boşa gider.
            // Fiyatsız kalırlar ve yedek stratejiye (katalog fiyatı) düşerler.
            if (suspicious.length > 0) await this.verifyOutliers(suspicious, prices, now);

            return missing;
        } catch (err) {
            console.warn("⚠️ Fiyat araması başarısız:", getErrorMessage(err));
            return toSearch;
        }
    }

    // Şüpheli fiyatları tek bir ek aramayla doğrular. Fiyat ya katalogun OUTLIER_PRICE_RATIO katına
    // inmişse ya da en az MIN_VERIFYING_STORES farklı mağazada görünüyorsa kabul edilir; aksi halde
    // (tek mağaza, cevap yok, arama hatası) fiyat önbelleğe yazılmaz ve katalog fiyatı kullanılır.
    private async verifyOutliers(suspicious: SuspiciousPrice[], prices: PriceMap, now: number): Promise<void> {
        try {
            console.log(`🔎 ${suspicious.length} şüpheli fiyat için doğrulama araması...`);
            const response = await this.client.generate({ prompt: buildVerificationPrompt(suspicious) });
            const groundingUris = new Set(response.groundingUris);
            const parsedOrNull = extractJsonObject(response.text);
            const parsed = parsedOrNull ?? {};
            // Doğrulama neden başarısız oluyor sorusunu loglardan cevaplayabilmek için ham yanıtın başı yazılır
            console.log(`   📋 Doğrulama yanıtı (${response.text.length} karakter, ${groundingUris.size} arama kaynağı, JSON ${parsedOrNull ? "var" : "yok"}): ${response.text.replace(/https:\/\/vertexaisearch\S*/g, "<kaynak>").replace(/\s+/g, " ").slice(0, 400)}`);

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

                if (price / p.price > OUTLIER_PRICE_RATIO && stores < MIN_VERIFYING_STORES) {
                    console.log(`   ❌ ${label}: ${price} TL yalnızca ${stores} mağazada görünüyor, aykırı fiyat sayıldı; katalog fiyatı kullanılacak`);
                    continue;
                }

                prices[p.id] = price;
                this.cache.set(p.id, { price, source: entry.source, expiresAt: now + this.cacheTtlMs });
                console.log(`   ✅ ${label}: ${price} TL doğrulandı (${stores} mağaza), kaynak: ${entry.source ?? "yok"}`);
            }
        } catch (err) {
            console.warn("⚠️ Fiyat doğrulaması başarısız, katalog fiyatları kullanılacak:", getErrorMessage(err));
        }
    }
}
