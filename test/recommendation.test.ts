import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { RequestHandler } from 'express';
import { MockProviderFactory, MockLLMClient, DEMO_RECOMMENDATION } from '../src/ai/MockProviderFactory';
import { LivePricing } from '../src/pricing/LivePricing';
import { CatalogPricing } from '../src/pricing/CatalogPricing';
import type { PricingStrategy } from '../src/pricing/PricingStrategy';
import { GROUNDING_REDIRECT_PREFIX } from '../src/pricing/priceParsing';
import { correctionLimit } from '../src/validation/BudgetRule';
import { createValidationChain } from '../src/validation/createValidationChain';
import { RecommendationService, RecommendationError } from '../src/RecommendationService';
import { EditBuildService } from '../src/editing/EditBuildService';
import { createApp, mapAiError } from '../src/app';
import { createPricingStrategy } from '../src/composition';
import { products } from '../src/products';
import { byId, GOOD_SYSTEM_IDS, muteConsole } from './helpers';

// Tüm kalıpların birlikte çalıştığı uçtan uca testler (gerçek yapay zekâ yok, hepsi sahte sağlayıcıyla)

muteConsole();

const catalog = products.filter(p => p.stock > 0);

function recommendation(ids: unknown[], extra: Record<string, unknown> = {}): string {
    return JSON.stringify({ recommended_product_ids: ids, ai_explanation: 'açıklama', ...extra });
}

function makeService(recommend: (prompt: string) => string, options: { catalogPricing?: boolean } = {}) {
    const provider = new MockProviderFactory({ recommendation: request => recommend(request.prompt) });
    const service = new RecommendationService({
        recommender: provider.createRecommendationClient(),
        pricing: options.catalogPricing ? new CatalogPricing() : new LivePricing(provider.createPriceSearchClient()),
        validation: createValidationChain(),
        catalog
    });
    return { service, provider };
}

test('Servis: komple sistem önerisi tüm alanlarla döner', async () => {
    const { service } = makeService(() => recommendation(GOOD_SYSTEM_IDS, { budget_tl: 100_000 }));

    const result = await service.recommend('100 bin TL oyun bilgisayarı');

    assert.deepEqual(result.recommended_product_ids, GOOD_SYSTEM_IDS);
    assert.equal(result.total_price, GOOD_SYSTEM_IDS.reduce((sum, id) => sum + byId(id).price, 0));
    assert.equal(result.ai_explanation, 'açıklama');
    assert.equal(result.is_full_system, true);
    assert.deepEqual(result.missing_categories, []);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.price_overrides[1], byId(1).price);
});

test('Servis: sistem talimatı kataloğu ve kuralları içerir, stok alanı içermez', async () => {
    const { service, provider } = makeService(() => recommendation([11]));

    await service.recommend('sadece ekran kartı');
    const request = provider.recommendationClient.calls[0];

    assert.equal(request?.prompt, 'sadece ekran kartı');
    assert.match(request?.systemInstruction ?? '', /UYULMASI ZORUNLU KURALLAR/);
    assert.match(request?.systemInstruction ?? '', /RTX 5070 Dual OC 12GB/);
    assert.doesNotMatch(request?.systemInstruction ?? '', /"stock"/);
});

test('Servis: katalogda olmayan ID atılır, tekrar eden ürün bir kez sayılır', async () => {
    const { service } = makeService(() => recommendation([11, 11, 99999, '11', 'abc']), { catalogPricing: true });

    const result = await service.recommend('ekran kartı');

    assert.deepEqual(result.recommended_product_ids, [11]);
    assert.equal(result.total_price, byId(11).price);
});

test('Servis: stoğu olmayan ürünler önerilemez', async () => {
    const discontinued = products.find(p => p.stock === 0);
    if (!discontinued) return; // katalogda stoğu 0 olan ürün yoksa test anlamsız
    const { service } = makeService(() => recommendation([discontinued.id]));

    assert.deepEqual((await service.recommend('x')).recommended_product_ids, []);
});

test('Servis: tek parça isteği tam sistem sayılmaz', async () => {
    const { service } = makeService(() => recommendation([11]), { catalogPricing: true });

    const result = await service.recommend('sadece ekran kartı');

    assert.equal(result.is_full_system, false);
    assert.deepEqual(result.missing_categories, []);
});

test('Servis: eksik parçalı sistem raporlanır', async () => {
    const { service } = makeService(() => recommendation(GOOD_SYSTEM_IDS.filter(id => id !== 41)), { catalogPricing: true });

    const result = await service.recommend('sistem');

    assert.equal(result.is_full_system, false);
    assert.deepEqual(result.missing_categories, ['Power']);
});

test('Servis: bütçeyi aşan öneri için uyarı üretir', async () => {
    const { service } = makeService(() => recommendation(GOOD_SYSTEM_IDS, { budget_tl: 10_000 }), { catalogPricing: true });

    const result = await service.recommend('10 bin TL');

    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0] ?? '', /bütçe/);
});

// --- Bütçe düzeltmesi: toplam bütçeyi %10'dan fazla aşarsa yapay zekâdan tek bir düzeltme istenir ---

// Katalog fiyatını kullanır, ama belirtilen ürünlerin fiyatını değiştirir (canlı fiyat sıçramasını taklit eder)
function pricingWith(overrides: Record<number, number>): PricingStrategy {
    return {
        name: 'test',
        getPrices: async parts => Object.fromEntries(parts.map(p => [p.id, overrides[p.id] ?? p.price]))
    };
}

const SPIKE = { 32: 42_583 }; // 28.11.2026: tek satıcının 16GB DDR4 kiti için istediği fiyat
const WITH_KINGSTON = GOOD_SYSTEM_IDS.map(id => (id === 32 ? 33 : id)); // 16GB DDR4 Kingston, normal fiyatlı
const GOOD_TOTAL = GOOD_SYSTEM_IDS.reduce((sum, id) => sum + byId(id).price, 0);
const isCorrection = (prompt: string) => prompt.includes('DÜZELTME İSTEĞİ');

function budgetService(
    recommend: (prompt: string) => string,
    options: { overrides?: Record<number, number>; correctOverBudget?: boolean } = {}
) {
    const recommender = new MockLLMClient(request => recommend(request.prompt));
    const service = new RecommendationService({
        recommender,
        pricing: pricingWith(options.overrides ?? {}),
        validation: createValidationChain(),
        catalog,
        correctOverBudget: options.correctOverBudget
    });
    return { service, recommender };
}

test('Bütçe: tek parçanın fiyatı fırlayıp bütçeyi %10\'dan fazla aşınca düzeltme istenir ve daha ucuz sistem döner', async () => {
    const { service, recommender } = budgetService(
        prompt => isCorrection(prompt)
            ? recommendation(WITH_KINGSTON, { budget_tl: 60_000, ai_explanation: 'düzeltilmiş sistem' })
            : recommendation(GOOD_SYSTEM_IDS, { budget_tl: 60_000 }),
        { overrides: SPIKE }
    );

    const result = await service.recommend('60 bin TL oyun bilgisayarı');

    assert.equal(recommender.calls.length, 2);
    assert.deepEqual(result.recommended_product_ids, WITH_KINGSTON);
    assert.equal(result.total_price, WITH_KINGSTON.reduce((sum, id) => sum + byId(id).price, 0));
    assert.equal(result.ai_explanation, 'düzeltilmiş sistem');
    assert.deepEqual(result.warnings, []);
});

test('Bütçe: %3-%10 arası küçük aşımda düzeltme istenmez, sistem korunur ve yalnızca uyarı verilir', async () => {
    // Gerçek deneme: 60.000 TL'ye 62.762 TL (%4,6) çıkmıştı; düzeltme güçlü sistemi zayıf bir sisteme düşürmüştü
    const budget = Math.round(GOOD_TOTAL / 1.05); // toplam bütçenin yaklaşık %5 üstünde
    assert.ok(GOOD_TOTAL <= correctionLimit(budget));
    const { service, recommender } = budgetService(() => recommendation(GOOD_SYSTEM_IDS, { budget_tl: budget }));

    const result = await service.recommend('x');

    assert.equal(recommender.calls.length, 1);
    assert.deepEqual(result.recommended_product_ids, GOOD_SYSTEM_IDS);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0] ?? '', /bütçe/);
});

test('Bütçe: düzeltme isteği kullanıcının isteğini, bütçeyi ve parçaların güncel fiyatlarını içerir', async () => {
    const { service, recommender } = budgetService(
        prompt => isCorrection(prompt) ? recommendation(WITH_KINGSTON) : recommendation(GOOD_SYSTEM_IDS, { budget_tl: 60_000 }),
        { overrides: SPIKE }
    );

    await service.recommend('60 bin TL oyun bilgisayarı');
    const correction = recommender.calls[1];

    assert.match(correction?.prompt ?? '', /60 bin TL oyun bilgisayarı/);
    assert.match(correction?.prompt ?? '', /bütçe ise 60000 TL/);
    assert.match(correction?.prompt ?? '', new RegExp(`ID32 .*güncel 42583 TL, katalog ${byId(32).price} TL`));
    assert.equal(correction?.systemInstruction, recommender.calls[0]?.systemInstruction);
});

test('Bütçe: toplam bütçenin %3 tolerans payı içindeyse düzeltme istenmez ve uyarı çıkmaz', async () => {
    const budget = Math.ceil(GOOD_TOTAL / 1.02); // toplam bütçenin yaklaşık %2 üstünde
    const { service, recommender } = budgetService(() => recommendation(GOOD_SYSTEM_IDS, { budget_tl: budget }));

    const result = await service.recommend('x');

    assert.equal(recommender.calls.length, 1);
    assert.equal(result.total_price, GOOD_TOTAL);
    assert.deepEqual(result.warnings, []);
});

test('Bütçe: bütçe belirtilmediyse düzeltme istenmez', async () => {
    const { service, recommender } = budgetService(() => recommendation(GOOD_SYSTEM_IDS, { budget_tl: null }), { overrides: SPIKE });

    assert.deepEqual((await service.recommend('x')).warnings, []);
    assert.equal(recommender.calls.length, 1);
});

test('Bütçe: düzeltme de bütçeyi aşıyorsa ilk öneri korunur ve uyarı verilir (en fazla bir düzeltme)', async () => {
    const { service, recommender } = budgetService(
        () => recommendation(GOOD_SYSTEM_IDS, { budget_tl: 60_000 }), // düzeltme isteğine de aynı sistemi verir
        { overrides: SPIKE }
    );

    const result = await service.recommend('x');

    assert.equal(recommender.calls.length, 2);
    assert.deepEqual(result.recommended_product_ids, GOOD_SYSTEM_IDS);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0] ?? '', /bütçe/);
});

test('Bütçe: düzeltme parça (kategori) eksiltiyorsa kabul edilmez', async () => {
    const { service } = budgetService(
        prompt => isCorrection(prompt) ? recommendation([1, 22]) : recommendation(GOOD_SYSTEM_IDS, { budget_tl: 60_000 }),
        { overrides: SPIKE }
    );

    const result = await service.recommend('x');

    assert.deepEqual(result.recommended_product_ids, GOOD_SYSTEM_IDS);
    assert.equal(result.is_full_system, true);
    assert.equal(result.warnings.length, 1);
});

test('Bütçe: düzeltme yeni uyumsuzluk getiriyorsa kabul edilmez', async () => {
    // Daha ucuz ama DDR5 bellek (id 36) AM4 anakart ve işlemciyle uyumsuz
    const incompatible = GOOD_SYSTEM_IDS.map(id => (id === 32 ? 36 : id));
    const { service } = budgetService(
        prompt => isCorrection(prompt) ? recommendation(incompatible) : recommendation(GOOD_SYSTEM_IDS, { budget_tl: 60_000 }),
        { overrides: { ...SPIKE, 36: 1_000 } }
    );

    const result = await service.recommend('x');

    assert.deepEqual(result.recommended_product_ids, GOOD_SYSTEM_IDS);
});

test('Bütçe: düzeltme isteği hata verirse ya da bozuk JSON dönerse ilk öneri uyarıyla korunur', async () => {
    for (const failure of [
        () => { throw Object.assign(new Error('kota'), { status: 429 }); },
        () => 'bu JSON değil'
    ]) {
        const { service } = budgetService(
            prompt => isCorrection(prompt) ? failure() : recommendation(GOOD_SYSTEM_IDS, { budget_tl: 60_000 }),
            { overrides: SPIKE }
        );

        const result = await service.recommend('x');

        assert.deepEqual(result.recommended_product_ids, GOOD_SYSTEM_IDS);
        assert.equal(result.warnings.length, 1);
    }
});

test('Bütçe: correctOverBudget=false iken ek yapay zekâ çağrısı yapılmaz, yalnızca uyarı verilir', async () => {
    const { service, recommender } = budgetService(
        () => recommendation(GOOD_SYSTEM_IDS, { budget_tl: 60_000 }),
        { overrides: SPIKE, correctOverBudget: false }
    );

    const result = await service.recommend('x');

    assert.equal(recommender.calls.length, 1);
    assert.equal(result.warnings.length, 1);
});

test('Bütçe: 28.11 olayı — tek mağazadaki 42.583 TL fiyat doğrulamada elenir, 60 bin TL isteği bütçede kalır', async () => {
    // Uçtan uca: gerçek LivePricing, sahte yapay zekâ. İlk arama aykırı fiyatı bulur, doğrulama "tek mağaza" der.
    const provider = new MockProviderFactory({
        recommendation: () => recommendation(GOOD_SYSTEM_IDS, { budget_tl: 60_000 }),
        priceSearch: request => {
            const ids = [...request.prompt.matchAll(/ID(\d+):/g)].map(m => Number(m[1]));
            const verifying = request.prompt.includes('DOĞRULA');
            return JSON.stringify(Object.fromEntries(ids.map(id => [
                `ID${id}`,
                { price: id === 32 ? 42_583 : byId(id).price, stores: 1, source: `${GROUNDING_REDIRECT_PREFIX}${verifying ? 'v' : 'p'}${id}` }
            ])));
        }
    });
    const service = new RecommendationService({
        recommender: provider.createRecommendationClient(),
        pricing: new LivePricing(provider.createPriceSearchClient()),
        validation: createValidationChain(),
        catalog
    });

    const result = await service.recommend('60 bin TL oyun bilgisayarı');

    assert.equal(result.price_overrides[32], byId(32).price);
    assert.deepEqual(result.warnings, []);
    assert.equal(provider.recommendationClient.calls.length, 1); // fiyat düzeldiği için düzeltme gerekmedi
});

test('Servis: uyumsuz parçalar için uyarı üretir', async () => {
    // AM4 işlemci + AM5 anakart
    const { service } = makeService(() => recommendation([1, 25, 32, 41, 51, 57, 61]), { catalogPricing: true });

    const result = await service.recommend('sistem');

    assert.ok(result.warnings.some(w => /soket/i.test(w)));
});

test('Servis: bütçe geçerli bir sayı değilse bütçe denetlenmez', async () => {
    for (const budget of [null, 'çok', 0, -5, undefined]) {
        const { service } = makeService(() => recommendation(GOOD_SYSTEM_IDS, { budget_tl: budget }), { catalogPricing: true });
        assert.deepEqual((await service.recommend('x')).warnings, [], `bütçe: ${String(budget)}`);
    }
});

test('Servis: kod bloğuna sarılı JSON yanıt işlenir', async () => {
    const { service } = makeService(() => '```json\n' + recommendation([11]) + '\n```', { catalogPricing: true });

    assert.deepEqual((await service.recommend('x')).recommended_product_ids, [11]);
});

test('Servis: açıklama yoksa varsayılan mesaj kullanılır', async () => {
    const { service } = makeService(() => JSON.stringify({ recommended_product_ids: [11] }), { catalogPricing: true });

    assert.equal((await service.recommend('x')).ai_explanation, 'Sisteminiz başarıyla oluşturuldu.');
});

test('Servis: geçersiz JSON 500 hatası verir', async () => {
    const { service } = makeService(() => 'bu JSON değil');

    await assert.rejects(() => service.recommend('x'), (error: unknown) =>
        error instanceof RecommendationError && error.status === 500 && /geçersiz JSON/.test(error.message));
});

test('Servis: JSON ama nesne olmayan yanıt 500 hatası verir', async () => {
    const { service } = makeService(() => '123');

    await assert.rejects(() => service.recommend('x'), (error: unknown) =>
        error instanceof RecommendationError && error.status === 500);
});

test('Servis: fiyat araması çökerse katalog fiyatıyla yine de cevap verir', async () => {
    const provider = new MockProviderFactory({
        recommendation: () => recommendation([11]),
        priceSearch: () => { throw new Error('arama çöktü'); }
    });
    const service = new RecommendationService({
        recommender: provider.createRecommendationClient(),
        pricing: new LivePricing(provider.createPriceSearchClient()),
        validation: createValidationChain(),
        catalog
    });

    assert.equal((await service.recommend('x')).total_price, byId(11).price);
});

test('Servis: öneri istemcisinin hatası olduğu gibi yukarı iletilir', async () => {
    const service = new RecommendationService({
        recommender: new MockLLMClient(() => { throw Object.assign(new Error('kota'), { status: 429 }); }),
        pricing: new CatalogPricing(),
        validation: createValidationChain(),
        catalog
    });

    await assert.rejects(() => service.recommend('x'), (error: any) => error.status === 429);
});

test('mapAiError: SDK hata kodları kullanıcıya anlatılabilir mesajlara çevrilir', () => {
    assert.equal(mapAiError(Object.assign(new Error('x'), { status: 429 })).status, 429);
    assert.equal(mapAiError(Object.assign(new Error('x'), { status: 503 })).status, 503);
    assert.equal(mapAiError(Object.assign(new Error('x'), { status: 400 })).status, 400);
    assert.equal(mapAiError(new Error('bilinmeyen')).status, 500);
    assert.deepEqual(mapAiError(new RecommendationError(500, 'özel')), { status: 500, message: 'özel' });
});

test('createPricingStrategy: PRICING_MODE ile Strategy çalışma zamanında seçilir', () => {
    const provider = new MockProviderFactory();

    assert.ok(createPricingStrategy({}, provider) instanceof LivePricing);
    assert.ok(createPricingStrategy({ PRICING_MODE: 'live' }, provider) instanceof LivePricing);
    assert.ok(createPricingStrategy({ PRICING_MODE: 'catalog' }, provider) instanceof CatalogPricing);
    assert.throws(() => createPricingStrategy({ PRICING_MODE: 'x' }, provider), /Bilinmeyen PRICING_MODE/);
});

// --- HTTP katmanı: gerçek Express uygulaması, geçici porta bağlanır ---

async function withServer(
    service: RecommendationService,
    run: (baseUrl: string) => Promise<void>,
    limiter: RequestHandler = (_req, _res, next) => next()
): Promise<void> {
    const editService = new EditBuildService({ pricing: new CatalogPricing(), validation: createValidationChain(), catalog });
    const server = createApp({ service, editService, products, limiter }).listen(0);
    await once(server, 'listening');
    try {
        await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    } finally {
        server.close();
    }
}

async function post(baseUrl: string, body: unknown) {
    const response = await fetch(`${baseUrl}/api/recommend-pc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return { status: response.status, json: await response.json() as any };
}

test('HTTP: POST /api/recommend-pc önerinin tüm alanlarını döndürür', async () => {
    const { service } = makeService(() => DEMO_RECOMMENDATION);

    await withServer(service, async baseUrl => {
        const { status, json } = await post(baseUrl, { userPrompt: 'oyun bilgisayarı' });

        assert.equal(status, 200);
        assert.deepEqual(json.recommended_product_ids, [1, 11, 22, 32, 41, 51, 57, 61]);
        assert.equal(json.is_full_system, true);
        assert.deepEqual(json.warnings, []);
        assert.equal(typeof json.total_price, 'number');
    });
});

test('HTTP: boş mesaj 400 alır ve yapay zekâya gitmez', async () => {
    const { service, provider } = makeService(() => DEMO_RECOMMENDATION);

    await withServer(service, async baseUrl => {
        const { status, json } = await post(baseUrl, {});

        assert.equal(status, 400);
        assert.match(json.error, /mesaj/);
        assert.equal(provider.recommendationClient.calls.length, 0);
    });
});

test('HTTP: yapay zekâ kotası dolunca 429 ve anlaşılır mesaj döner', async () => {
    const service = new RecommendationService({
        recommender: new MockLLMClient(() => { throw Object.assign(new Error('kota'), { status: 429 }); }),
        pricing: new CatalogPricing(),
        validation: createValidationChain(),
        catalog
    });

    await withServer(service, async baseUrl => {
        const { status, json } = await post(baseUrl, { userPrompt: 'x' });

        assert.equal(status, 429);
        assert.match(json.error, /kota/);
    });
});

test('HTTP: GET /api/products katalogun tamamını döndürür', async () => {
    const { service } = makeService(() => DEMO_RECOMMENDATION);

    await withServer(service, async baseUrl => {
        const list = await (await fetch(`${baseUrl}/api/products`)).json() as unknown[];

        assert.equal(list.length, products.length);
    });
});

test('HTTP: ana sayfa arayüz dosyasını sunar', async () => {
    const { service } = makeService(() => DEMO_RECOMMENDATION);

    await withServer(service, async baseUrl => {
        const response = await fetch(`${baseUrl}/`);

        assert.equal(response.status, 200);
        assert.match(await response.text(), /AI Powered PC Store/);
    });
});
