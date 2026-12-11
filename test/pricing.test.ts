import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CatalogPricing } from '../src/pricing/CatalogPricing';
import {
    LivePricing, MIN_PRICE_RATIO, PRICE_CACHE_TTL_MS, OUTLIER_PRICE_RATIO, MIN_VERIFYING_STORES, buildVerificationPrompt,
    buildPriceSearchPrompt, describeForPriceSearch, EXACT_MATCH_RULE
} from '../src/pricing/LivePricing';
import { GROUNDING_REDIRECT_PREFIX, extractJsonObject, readPriceEntry, readStoreCount, isSearchSource } from '../src/pricing/priceParsing';
import { MockLLMClient } from '../src/ai/MockProviderFactory';
import type { LLMResponse } from '../src/ai/LLMClient';
import { byId, byIds, muteConsole } from './helpers';

// Strategy kalıbı testi: aynı arayüzün (PricingStrategy) iki farklı fiyat kaynağı

muteConsole();

const GROUNDED = `${GROUNDING_REDIRECT_PREFIX}test`;

// Her ürün için verilen fiyatı ve kaynağı döndüren sahte arama istemcisi
function priceClient(price: (id: number) => number | null, source: string = GROUNDED, groundingUris: string[] = []) {
    return new MockLLMClient(request => {
        const ids = [...request.prompt.matchAll(/ID(\d+):/g)].map(m => Number(m[1]));
        const body: Record<string, unknown> = {};
        for (const id of ids) {
            const value = price(id);
            body[`ID${id}`] = value === null ? null : { price: value, source };
        }
        return { text: JSON.stringify(body), groundingUris } satisfies LLMResponse;
    });
}

test('CatalogPricing kataloğa yazılı fiyatı döndürür', async () => {
    const prices = await new CatalogPricing().getPrices(byIds([1, 11]));

    assert.deepEqual(prices, { 1: byId(1).price, 11: byId(11).price });
});

test('LivePricing: kaynağı arama sonucu olan canlı fiyatı kabul eder', async () => {
    const pricing = new LivePricing(priceClient(id => byId(id).price + 100));

    assert.deepEqual(await pricing.getPrices(byIds([1])), { 1: byId(1).price + 100 });
});

test('LivePricing: kaynağı arama sonucu olmayan (uydurma) fiyatı reddedip katalog fiyatına düşer', async () => {
    const pricing = new LivePricing(priceClient(id => byId(id).price + 100, 'https://uydurma-site.example/urun'));

    assert.deepEqual(await pricing.getPrices(byIds([1])), { 1: byId(1).price });
});

test('LivePricing: kaynak yanıtın arama kaynakları listesinde varsa kabul edilir', async () => {
    const url = 'https://www.akakce.com/urun';
    const pricing = new LivePricing(priceClient(id => byId(id).price + 5, url, [url]));

    assert.deepEqual(await pricing.getPrices(byIds([1])), { 1: byId(1).price + 5 });
});

test('LivePricing: katalog fiyatının yarısından düşük fiyat (taksit gibi) reddedilir', async () => {
    const tooLow = Math.floor(byId(1).price * MIN_PRICE_RATIO) - 1;
    const pricing = new LivePricing(priceClient(() => tooLow));

    assert.deepEqual(await pricing.getPrices(byIds([1])), { 1: byId(1).price });
});

// --- Aykırı fiyat koruması: katalogun 3 katından pahalı fiyat önce doğrulanır ---

// İlk aramada `first(id)` fiyatını, doğrulama aramasında (isteğin "DOĞRULA" kelimesinden anlaşılır) `verification(id)` cevabını verir
function verifyingClient(first: (id: number) => number, verification: (id: number) => unknown) {
    return new MockLLMClient(request => {
        const ids = [...request.prompt.matchAll(/ID(\d+):/g)].map(m => Number(m[1]));
        const verifying = request.prompt.includes('DOĞRULA');
        const body: Record<string, unknown> = {};
        for (const id of ids) body[`ID${id}`] = verifying ? verification(id) : { price: first(id), source: GROUNDED };
        return JSON.stringify(body);
    });
}

const verified = (price: number, stores: number) => ({ price, stores, source: GROUNDED });

test('LivePricing: katalogun 3 katına kadar fiyat doğrulama olmadan kabul edilir', async () => {
    const client = priceClient(id => Math.floor(byId(id).price * OUTLIER_PRICE_RATIO));
    const prices = await new LivePricing(client).getPrices(byIds([1]));

    assert.equal(client.calls.length, 1);
    assert.deepEqual(prices, { 1: Math.floor(byId(1).price * OUTLIER_PRICE_RATIO) });
});

test('LivePricing: katalogdan 3 kat pahalı fiyat birden çok mağazada görünüyorsa kabul edilir (gerçek piyasa artışı)', async () => {
    // Örnek: 32 GB DDR5 katalogda 4.100 TL iken Akakçe'de 36.000 TL oldu
    const client = verifyingClient(id => byId(id).price * 9, id => verified(byId(id).price * 9, MIN_VERIFYING_STORES));
    const pricing = new LivePricing(client);

    assert.deepEqual(await pricing.getPrices(byIds([1])), { 1: byId(1).price * 9 });
    assert.equal(client.calls.length, 2);

    // Doğrulanan fiyat önbelleğe yazılır, tekrar arama yapılmaz
    await pricing.getPrices(byIds([1]));
    assert.equal(client.calls.length, 2);
});

test('LivePricing: katalogdan 3 kat pahalı fiyat tek mağazadaysa aykırı sayılır, katalog fiyatı kullanılır ve önbelleğe yazılmaz', async () => {
    // 28.11.2026: Akakçe'de tek satıcının 42.583 TL'lik ilanı, kit normalde ~6.700 TL
    const client = verifyingClient(id => byId(id).price * 6, id => verified(byId(id).price * 6, 1));
    const pricing = new LivePricing(client);

    assert.deepEqual(await pricing.getPrices(byIds([1])), { 1: byId(1).price });
    assert.equal(client.calls.length, 2); // ilk arama + doğrulama, "bulunamadı" ikinci denemesi yok

    // Önbelleğe yazılmadı: ilan düzelirse bir sonraki istek yeni fiyatı bulabilsin
    await pricing.getPrices(byIds([1]));
    assert.equal(client.calls.length, 4);
});

test('LivePricing: doğrulama aramasında normal fiyat bulunursa o fiyat kabul edilir', async () => {
    const client = verifyingClient(id => byId(id).price * 6, id => verified(byId(id).price + 20, 1));

    assert.deepEqual(await new LivePricing(client).getPrices(byIds([1])), { 1: byId(1).price + 20 });
});

test('LivePricing: mağaza sayısı bildirilmezse şüpheli fiyat doğrulanmış sayılmaz', async () => {
    const client = verifyingClient(id => byId(id).price * 6, id => ({ price: byId(id).price * 6, source: GROUNDED }));

    assert.deepEqual(await new LivePricing(client).getPrices(byIds([1])), { 1: byId(1).price });
});

test('LivePricing: doğrulama cevabı yok, kaynaksız ya da arama hatalıysa katalog fiyatı kullanılır', async () => {
    const noAnswer = verifyingClient(id => byId(id).price * 6, () => null);
    const noSource = verifyingClient(id => byId(id).price * 6, id => ({ price: byId(id).price * 6, stores: 5, source: 'https://uydurma.example' }));
    const crashing = new MockLLMClient(request => {
        if (request.prompt.includes('DOĞRULA')) throw new Error('ağ hatası');
        return JSON.stringify({ ID1: { price: byId(1).price * 6, source: GROUNDED } });
    });

    for (const client of [noAnswer, noSource, crashing]) {
        assert.deepEqual(await new LivePricing(client).getPrices(byIds([1])), { 1: byId(1).price });
    }
});

test('LivePricing: aykırı fiyat yalnızca kendi ürününü etkiler, diğer fiyatlar canlı kalır', async () => {
    const client = verifyingClient(id => (id === 1 ? byId(1).price * 6 : byId(id).price + 7), id => verified(byId(id).price * 6, 1));

    assert.deepEqual(await new LivePricing(client).getPrices(byIds([1, 11])), { 1: byId(1).price, 11: byId(11).price + 7 });
});

test('buildVerificationPrompt: ürünü, ilk bulunan fiyatı ve mağaza sayısı isteğini içerir', () => {
    const prompt = buildVerificationPrompt([{ product: byId(32), firstPrice: 42_583 }]);

    assert.match(prompt, /ID32: /);
    assert.match(prompt, /42583 TL/);
    assert.match(prompt, /"stores"/);
    assert.match(prompt, /DOĞRULA/);
});

test('LivePricing: bulunan fiyat önbellekten gelir, ikinci istek yapay zekâya gitmez', async () => {
    const client = priceClient(id => byId(id).price + 1);
    const pricing = new LivePricing(client);

    await pricing.getPrices(byIds([1]));
    const second = await pricing.getPrices(byIds([1]));

    assert.equal(client.calls.length, 1);
    assert.deepEqual(second, { 1: byId(1).price + 1 });
});

test('LivePricing: önbellek 24 saat sonra geçersiz olur', async () => {
    let now = 1_000_000;
    const client = priceClient(id => byId(id).price + 1);
    const pricing = new LivePricing(client, { now: () => now });

    await pricing.getPrices(byIds([1]));
    now += PRICE_CACHE_TTL_MS + 1;
    await pricing.getPrices(byIds([1]));

    assert.equal(client.calls.length, 2);
});

test('LivePricing: fiyatı bulunamayan ürün için bir kez daha arar, yine yoksa katalog fiyatını kullanır', async () => {
    const client = priceClient(id => (id === 1 ? null : byId(id).price + 7));
    const prices = await new LivePricing(client).getPrices(byIds([1, 11]));

    assert.equal(client.calls.length, 2);
    assert.deepEqual(prices, { 1: byId(1).price, 11: byId(11).price + 7 });
});

test('LivePricing: arama hata verirse sistem çökmez, katalog fiyatı kullanılır', async () => {
    const failing = new MockLLMClient(() => { throw new Error('ağ hatası'); });

    assert.deepEqual(await new LivePricing(failing).getPrices(byIds([1])), { 1: byId(1).price });
});

test('LivePricing: JSON içermeyen yanıt katalog fiyatına düşer', async () => {
    const client = new MockLLMClient(() => 'üzgünüm, fiyat bulamadım');

    assert.deepEqual(await new LivePricing(client).getPrices(byIds([1])), { 1: byId(1).price });
});

test('priceParsing: JSON kod bloğu ve açıklama metni içinden çıkarılır', () => {
    assert.deepEqual(extractJsonObject('```json\n{"a": 1}\n```'), { a: 1 });
    assert.deepEqual(extractJsonObject('İşte sonuç: {"a": 2} umarım yardımcı olur'), { a: 2 });
    assert.equal(extractJsonObject('JSON yok'), null);
    assert.equal(extractJsonObject('{bozuk'), null);
});

test('priceParsing: fiyat girdisi nesne veya düz sayı olabilir, geçersizler reddedilir', () => {
    assert.deepEqual(readPriceEntry({ price: 4200, source: 's' }), { price: 4200, source: 's' });
    assert.deepEqual(readPriceEntry(4200), { price: 4200 });
    assert.equal(readPriceEntry(null), null);
    assert.equal(readPriceEntry({ price: -5 }), null);
    assert.equal(readPriceEntry('abc'), null);
});

// --- Ürün tarifi: RAM'de DDR türü ve birebir eşleşme kuralı ---

test('describeForPriceSearch: RAM adında DDR türü yoksa eklenir, varsa tekrarlanmaz, diğer kategoriler değişmez', () => {
    // Adında DDR yazmayan RAM'e katalogdaki ram_type eklenir (aynı seri DDR4 ve DDR5 olarak satılabiliyor)
    assert.equal(describeForPriceSearch(byId(40)), 'G.Skill 32GB (2x16) Trident Z5 RGB 6400MHz DDR5');
    assert.equal(describeForPriceSearch(byId(33)), 'Kingston 16GB Fury Beast 3600MHz DDR4'); // adında zaten var
    assert.equal(describeForPriceSearch(byId(38)), 'Corsair 32GB (2x16) Vengeance 5200MHz DDR5');
    assert.equal(describeForPriceSearch(byId(1)), 'AMD Ryzen 5 5600');
});

test('Fiyat arama ve doğrulama istemleri DDR türünü ve birebir eşleşme kuralını içerir', () => {
    const search = buildPriceSearchPrompt(byIds([40]));
    const verification = buildVerificationPrompt([{ product: byId(40), firstPrice: 190_000 }]);

    assert.match(search, /ID40: G\.Skill 32GB \(2x16\) Trident Z5 RGB 6400MHz DDR5\n/);
    assert.match(verification, /ID40: G\.Skill 32GB \(2x16\) Trident Z5 RGB 6400MHz DDR5 \(/);
    assert.ok(search.includes(EXACT_MATCH_RULE));
    assert.ok(verification.includes(EXACT_MATCH_RULE));
    assert.match(EXACT_MATCH_RULE, /DDR4 ile DDR5/);
});

test('priceParsing: mağaza sayısı eksik, geçersiz ya da 1\'den küçükse 1 sayılır', () => {
    assert.equal(readStoreCount({ price: 1, stores: 4 }), 4);
    assert.equal(readStoreCount({ price: 1, stores: 2.9 }), 2);
    assert.equal(readStoreCount({ price: 1 }), 1);
    assert.equal(readStoreCount({ price: 1, stores: 0 }), 1);
    assert.equal(readStoreCount({ price: 1, stores: 'çok' }), 1);
    assert.equal(readStoreCount(null), 1);
    assert.equal(readStoreCount(4200), 1);
});

test('priceParsing: kaynak yalnızca Google yönlendirmesi veya yanıttaki kaynaklarsa geçerlidir', () => {
    assert.equal(isSearchSource(undefined, new Set()), false);
    assert.equal(isSearchSource('https://hepsiburada.com/x', new Set()), false);
    assert.equal(isSearchSource(`${GROUNDING_REDIRECT_PREFIX}abc`, new Set()), true);
    assert.equal(isSearchSource('https://a.example', new Set(['https://a.example'])), true);
});
