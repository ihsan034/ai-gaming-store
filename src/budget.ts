import type { Product } from './types';

// Bütçe kontrolü ve aykırı fiyat korumasının yan etkisiz (saf) parçaları. server.ts bunları kullanır;
// ayrı dosyada olmaları sunucuyu başlatmadan test edilebilmelerini sağlar (test/budget.test.ts).

// ------------------------------------------------------------
// Bütçe
// ------------------------------------------------------------

// Toplam, bütçenin bu oranı kadar üstüne çıkabilir (%3). Canlı fiyatlar kataloğa göre biraz oynadığı
// için "bütçeyi bir lira bile aşma" demek her istekte ek bir yapay zekâ çağrısı üretirdi.
export const BUDGET_TOLERANCE = 0.03;

// Bütçe + tolerans payı = kabul edilen en yüksek toplam (TL'ye yuvarlanır)
export function budgetLimit(budget: number, tolerance: number = BUDGET_TOLERANCE): number {
    return Math.round(budget * (1 + tolerance));
}

// Düzeltme yalnızca bütçe bu oranda (%10) aşılınca istenir. Küçük aşımlarda (ör. %4,6) düzeltme gereksiz ve
// zararlıydı: gerçek denemede 62.762 TL'lik güçlü sistem 48.327 TL'lik zayıf bir sisteme düştü (bütçenin %19 altı).
// 28.11 olayındaki aşım ise %60'tı; asıl onu aykırı fiyat koruması engeller, düzeltme yalnızca büyük aşımlar içindir.
export const CORRECTION_THRESHOLD = 0.10;

// Bu toplamın üstünde düzeltme istenir
export function correctionLimit(budget: number): number {
    return budgetLimit(budget, CORRECTION_THRESHOLD);
}

// Kullanıcıya gösterilecek aşım tutarı (TL). Bütçe yoksa ya da toplam tolerans payı içindeyse 0 döner
export function budgetExcess(total: number, budget: number | null): number {
    return budget !== null && total > budgetLimit(budget) ? total - budget : 0;
}

// Bütçe pozitif bir sayı değilse (null, yazı, 0...) bütçe kontrolü yapılmaz
export function readBudget(value: unknown): number | null {
    const budget = Number(value);
    return value !== null && value !== undefined && Number.isFinite(budget) && budget > 0 ? budget : null;
}

export interface PricedSystem {
    parts: readonly Product[];
    total: number;
}

// Düzeltme ancak daha ucuzsa ve ilk sistemdeki hiçbir kategoriyi eksiltmiyorsa kabul edilir
export function isImprovement(first: PricedSystem, corrected: PricedSystem): boolean {
    const correctedCategories = new Set(corrected.parts.map(p => p.category));
    return corrected.total < first.total
        && first.parts.every(p => correctedCategories.has(p.category));
}

export interface CorrectionContext {
    userPrompt: string;
    budget: number;
    total: number;
    parts: readonly Product[];
    // Parça başına güncel (canlı) fiyat: ürün id → TL
    prices: Readonly<Record<number, number>>;
}

// Toplam bütçeyi aşınca yapay zekâdan bir kez düzeltme istemek için: ilk istek + güncel fiyatlar + hedef
export function buildCorrectionPrompt(context: CorrectionContext): string {
    const list = context.parts
        .map(p => `- ID${p.id} ${p.brand} ${p.model} (${p.category}): güncel ${context.prices[p.id] ?? p.price} TL, katalog ${p.price} TL`)
        .join('\n');

    return `${context.userPrompt}

DÜZELTME İSTEĞİ: Önerdiğin sistemin güncel mağaza fiyatlarıyla toplamı ${context.total} TL çıktı, bütçe ise ${context.budget} TL. Katalog fiyatları bazı ürünlerde eskimiş. Önerdiğin parçaların güncel fiyatları:
${list}

Sistemi, güncel fiyatlarla toplamı ${context.budget} TL'yi aşmayacak şekilde yeniden düzenle. Güncel fiyatı katalogdan çok yükselmiş parçaları daha ucuz ve uyumlu alternatiflerle değiştir; diğer parçaları, uyumluluğu ve kategorileri koru (parça çıkarma). Yeni seçtiğin parçaların fiyatı da katalogdan biraz yüksek çıkabilir, payını bırak. Aynı JSON formatında yanıt ver ve budget_tl alanına ${context.budget} yaz.`;
}

// ------------------------------------------------------------
// Aykırı fiyat koruması
// ------------------------------------------------------------

// Tek bir mağazanın aşırı ilanı gerçek piyasa fiyatı sayılmasın diye: canlı fiyat katalog fiyatının bu
// katından fazlaysa hemen kabul edilmez, ayrı bir doğrulama aramasına gider. 28.11.2026'da Akakçe'de
// tek satıcının 42.583 TL'lik ilanı (kit normalde ~6.700 TL) 60.000 TL'lik isteği 96.000 TL'ye çıkarmıştı.
export const OUTLIER_PRICE_RATIO = 3;

// Şüpheli fiyatın kabul edilmesi için, o fiyata yakın (en ucuzun %20'si içinde) stoklu fiyat veren en az
// bu kadar farklı mağaza gerekir. Gerçek piyasa artışı (ör. DDR5) birçok mağazada görünür; tek ilan görünmez.
export const MIN_VERIFYING_STORES = 2;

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

export function isOutlierPrice(price: number, catalogPrice: number): boolean {
    return price / catalogPrice > OUTLIER_PRICE_RATIO;
}

// Doğrulama aramasında bulunan fiyat kabul edilir mi? Katalogun 3 katına inmişse ya da yeterince mağazada görünüyorsa.
export function isVerifiedPrice(price: number, stores: number, catalogPrice: number): boolean {
    return !isOutlierPrice(price, catalogPrice) || stores >= MIN_VERIFYING_STORES;
}

// Doğrulama aramasında modelin bildirdiği "bu fiyata yakın fiyat veren farklı mağaza sayısı".
// Eksik, geçersiz veya 1'den küçükse 1 sayılır: doğrulanamayan fiyat tek mağaza fiyatı gibi ele alınır.
export function readStoreCount(entry: unknown): number {
    if (typeof entry !== 'object' || entry === null || !('stores' in entry)) return 1;
    const stores = Math.floor(Number(entry.stores));
    return Number.isFinite(stores) && stores >= 1 ? stores : 1;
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
