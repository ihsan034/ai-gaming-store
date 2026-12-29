import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { RequestHandler } from 'express';
import { products } from '../src/products';
import { createApp } from '../src/app';
import { createServices } from '../src/composition';
import { editLimiter, LIMITS } from '../src/rateLimit';
import { MockProviderFactory } from '../src/ai/MockProviderFactory';
import { CatalogPricing } from '../src/pricing/CatalogPricing';
import { LivePricing } from '../src/pricing/LivePricing';
import type { PricingStrategy } from '../src/pricing/PricingStrategy';
import { createValidationChain } from '../src/validation/createValidationChain';
import { RecommendationService } from '../src/RecommendationService';
import { EditRequestError } from '../src/editing/CommandCreator';
import {
    EditBuildService, EDIT_SESSION_TTL_MS, MAX_BUILD_PARTS, MAX_EDIT_SESSIONS
} from '../src/editing/EditBuildService';
import { byId, GOOD_SYSTEM_IDS, muteConsole } from './helpers';

// Düzenleme servisi ve POST /api/edit-build: Command + Factory Method, mevcut fiyat, Builder ve doğrulama ile birlikte

muteConsole();

const catalog = products.filter(p => p.stock > 0);
const SMALL_SSD = 51;
const BIG_SSD = 55;
const CPU = 1;
const GPU = 11;
const NEW_GPU = 17;
const DDR5_RAM = 36;

const swap = (oldId: number, newId: number) => GOOD_SYSTEM_IDS.map(id => (id === oldId ? newId : id));
const total = (ids: number[]) => ids.reduce((sum, id) => sum + byId(id).price, 0);

function makeService(options: { pricing?: PricingStrategy; now?: () => number } = {}) {
    return new EditBuildService({
        pricing: options.pricing ?? new CatalogPricing(),
        validation: createValidationChain(),
        catalog,
        now: options.now
    });
}

test('Düzenleme: yalnızca istenen parça değişir, toplam yeniden hesaplanır', async () => {
    const result = await makeService().edit({
        partIds: GOOD_SYSTEM_IDS, action: 'replace', partId: SMALL_SSD, newPartId: BIG_SSD
    });

    assert.deepEqual(result.product_ids, swap(SMALL_SSD, BIG_SSD));
    assert.equal(result.total_price, total(swap(SMALL_SSD, BIG_SSD)));
    assert.equal(result.price_overrides[BIG_SSD], byId(BIG_SSD).price);
    assert.equal(result.is_full_system, true);
    assert.equal(result.can_undo, true);
    assert.equal(result.history.length, 1);
});

test('Düzenleme: aynı oturumda arka arkaya işlemler birikir ve sondan başa geri alınır', async () => {
    const service = makeService();
    const first = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'replace', partId: SMALL_SSD, newPartId: BIG_SSD });
    const sessionId = first.session_id;

    await service.edit({ sessionId, action: 'remove', partId: GPU });
    const added = await service.edit({ sessionId, action: 'add', newPartId: NEW_GPU });
    assert.equal(added.history.length, 3);
    assert.ok(added.product_ids.includes(NEW_GPU) && !added.product_ids.includes(GPU));

    await service.edit({ sessionId, action: 'undo' });
    await service.edit({ sessionId, action: 'undo' });
    const last = await service.edit({ sessionId, action: 'undo' });

    assert.deepEqual(last.product_ids, GOOD_SYSTEM_IDS);
    assert.equal(last.can_undo, false);
    await assert.rejects(() => service.edit({ sessionId, action: 'undo' }), /Geri alınacak bir işlem yok/);
});

test('Düzenleme: oturumlar birbirini etkilemez', async () => {
    const service = makeService();
    const a = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'remove', partId: GPU });
    const b = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'replace', partId: SMALL_SSD, newPartId: BIG_SSD });

    assert.notEqual(a.session_id, b.session_id);
    assert.ok(b.product_ids.includes(GPU));
});

test('Düzenleme: doğrulama zinciri yeniden çalışır, uyumsuz parça uyarı verir ve geri alınca uyarı kalkar', async () => {
    const service = makeService();
    // AM4 / DDR4 sisteme DDR5 bellek
    const result = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'replace', partId: 32, newPartId: DDR5_RAM });
    assert.ok(result.warnings.length > 0);

    const undone = await service.edit({ sessionId: result.session_id, action: 'undo' });
    assert.deepEqual(undone.warnings, []);
});

test('Düzenleme: bütçe verilirse aşım uyarısı çıkar ve bütçe oturumda hatırlanır', async () => {
    const service = makeService();
    const budget = total(GOOD_SYSTEM_IDS);

    const first = await service.edit({ partIds: GOOD_SYSTEM_IDS, budget, action: 'remove', partId: GPU });
    assert.deepEqual(first.warnings, []);

    const second = await service.edit({ sessionId: first.session_id, action: 'add', newPartId: NEW_GPU });
    assert.ok(second.warnings.some(w => /bütçe/.test(w)));
});

test('Düzenleme: komple sistemden işlemci çıkarılınca eksik kategori olarak bildirilir', async () => {
    const result = await makeService().edit({ partIds: GOOD_SYSTEM_IDS, action: 'remove', partId: CPU });

    assert.equal(result.is_full_system, false);
    assert.ok(result.missing_categories.includes('CPU'));
});

test('Düzenleme: hatalı istekler EditRequestError verir ve oturumdaki sistemi değiştirmez', async () => {
    const service = makeService();
    const { session_id: sessionId } = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'remove', partId: GPU });

    for (const request of [
        { sessionId, action: 'sil' },
        { sessionId, action: 'constructor' },
        { sessionId },
        { sessionId, action: 'replace', partId: SMALL_SSD, newPartId: NEW_GPU },
        { sessionId, action: 'remove', partId: GPU },
        { action: 'remove', partId: GPU },                                  // oturum da parça listesi de yok
        { partIds: [], action: 'remove', partId: GPU },
        { partIds: 'hepsi', action: 'remove', partId: GPU },
        { partIds: [99_999], action: 'remove', partId: 99_999 },
        { partIds: catalog.map(p => p.id), action: 'remove', partId: GPU }  // bütün katalog
    ]) {
        await assert.rejects(() => service.edit(request), EditRequestError, JSON.stringify(request).slice(0, 80));
    }
    await assert.rejects(() => service.edit(undefined as never), EditRequestError);

    const undone = await service.edit({ sessionId, action: 'undo' });
    assert.deepEqual(undone.product_ids, GOOD_SYSTEM_IDS);
});

test('Düzenleme: sistemdeki parça sayısı sınırı aşılamaz', async () => {
    const full = catalog.slice(0, MAX_BUILD_PARTS).map(p => p.id);
    const extra = catalog[MAX_BUILD_PARTS]!.id;

    await assert.rejects(() => makeService().edit({ partIds: full, action: 'add', newPartId: extra }), /en fazla/);
});

test('Düzenleme: süresi dolan oturum silinir; ekrandaki parçalar gönderilirse yeni oturum açılır', async () => {
    let now = 1_000_000;
    const service = makeService({ now: () => now });
    const first = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'remove', partId: GPU });

    now += EDIT_SESSION_TTL_MS + 1;
    await assert.rejects(() => service.edit({ sessionId: first.session_id, action: 'undo' }), EditRequestError);

    const renewed = await service.edit({
        sessionId: first.session_id, partIds: first.product_ids, action: 'add', newPartId: NEW_GPU
    });
    assert.notEqual(renewed.session_id, first.session_id);
    assert.equal(renewed.history.length, 1);
});

test('Düzenleme: oturum sınırı dolunca en uzun süredir kullanılmayan oturum silinir', async () => {
    const service = makeService();
    const start = () => service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'remove', partId: GPU });
    const oldest = await start();
    const used = await start();
    for (let i = 2; i < MAX_EDIT_SESSIONS; i++) await start();

    // İlk oturum yeniden kullanıldı: artık en eski olan ikincisi
    await service.edit({ sessionId: oldest.session_id, action: 'undo' });
    await start();

    await service.edit({ sessionId: oldest.session_id, action: 'remove', partId: GPU });
    await assert.rejects(() => service.edit({ sessionId: used.session_id, action: 'undo' }), EditRequestError);
});

test('Düzenleme: önerinin bulduğu canlı fiyatlar yeniden aranmaz, yalnızca yeni parça aranır; öneri istenmez', async () => {
    const provider = new MockProviderFactory();
    const pricing = new LivePricing(provider.createPriceSearchClient());
    const recommendation = new RecommendationService({
        recommender: provider.createRecommendationClient(), pricing, validation: createValidationChain(), catalog
    });

    const recommended = await recommendation.recommend('oyun bilgisayarı');
    assert.equal(provider.priceSearchClient.calls.length, 1);

    await makeService({ pricing }).edit({
        partIds: recommended.recommended_product_ids, action: 'replace', partId: SMALL_SSD, newPartId: BIG_SSD
    });

    assert.equal(provider.priceSearchClient.calls.length, 2);
    const searched = [...provider.priceSearchClient.calls[1]!.prompt.matchAll(/ID(\d+):/g)].map(m => Number(m[1]));
    assert.deepEqual(searched, [BIG_SSD]);
    assert.equal(provider.recommendationClient.calls.length, 1);
});

// --- Yükseltme paketleri ---

test('Paket: oyun paketi tek işlemdir, tek geri almayla sistem ilk hâline döner', async () => {
    const service = makeService();
    const upgraded = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'upgrade', package: 'gaming' });

    assert.ok(!upgraded.product_ids.includes(GPU) && !upgraded.product_ids.includes(41)); // kart ve güç kaynağı değişti
    assert.equal(upgraded.history.length, 1);
    assert.equal(upgraded.total_price, total(upgraded.product_ids));
    assert.deepEqual(upgraded.warnings, []);

    const undone = await service.edit({ sessionId: upgraded.session_id, action: 'undo' });
    assert.deepEqual(undone.product_ids, GOOD_SYSTEM_IDS);
    assert.equal(undone.can_undo, false);
});

test('Paket: platform ve depolama paketleri uyumlu bir sistem bırakır', async () => {
    for (const name of ['platform', 'storage']) {
        const result = await makeService().edit({ partIds: GOOD_SYSTEM_IDS, action: 'upgrade', package: name });
        assert.notDeepEqual(result.product_ids, GOOD_SYSTEM_IDS);
        assert.equal(result.is_full_system, true);
        assert.deepEqual(result.warnings, [], name);
    }
});

test('Paket: tam paket oyun ve depolama paketlerini içerir ve tek seferde geri alınır', async () => {
    const service = makeService();
    const full = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'upgrade', package: 'full' });

    assert.match(full.history[0]!, /^Tam paket \(Oyun paketi \(.+\); Depolama paketi \(.+\)\)$/);
    assert.ok(![GPU, 41, SMALL_SSD].some(id => full.product_ids.includes(id)));

    const undone = await service.edit({ sessionId: full.session_id, action: 'undo' });
    assert.deepEqual(undone.product_ids, GOOD_SYSTEM_IDS);
});

test('Paket: tam pakette SSD zaten en büyükse yalnızca oyun paketi uygulanır', async () => {
    const result = await makeService().edit({ partIds: swap(SMALL_SSD, BIG_SSD), action: 'upgrade', package: 'full' });
    assert.match(result.history[0]!, /^Oyun paketi/);
    assert.ok(result.product_ids.includes(BIG_SSD));
});

test('Paket: tek tek düzenleme ile paket aynı oturumda birlikte kullanılabilir', async () => {
    const service = makeService();
    const replaced = await service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'replace', partId: 57, newPartId: 58 });
    const sessionId = replaced.session_id;
    await service.edit({ sessionId, action: 'upgrade', package: 'gaming' });

    const undone = await service.edit({ sessionId, action: 'undo' });
    assert.deepEqual(undone.product_ids, replaced.product_ids);
    assert.equal(undone.history.length, 1);
});

test('Paket: bütçeyi aşan paket uygulanır ama uyarı verir', async () => {
    const result = await makeService().edit({
        partIds: GOOD_SYSTEM_IDS, budget: total(GOOD_SYSTEM_IDS), action: 'upgrade', package: 'platform'
    });
    assert.ok(result.warnings.some(w => /bütçe/.test(w)));
});

test('Paket: bilinmeyen paket ve yükseltilecek parça olmaması anlaşılır hata verir', async () => {
    const service = makeService();
    for (const name of [undefined, 'constructor', 'hepsi']) {
        await assert.rejects(() => service.edit({ partIds: GOOD_SYSTEM_IDS, action: 'upgrade', package: name }),
            { name: 'EditRequestError', message: /Geçersiz paket/ });
    }
    await assert.rejects(() => service.edit({ partIds: swap(SMALL_SSD, BIG_SSD), action: 'upgrade', package: 'storage' }),
        { name: 'EditRequestError', message: /bulunamadı/ });
});

test('Paket: parça sınırını aşan paket uygulanmaz ve sistem değişmez', async () => {
    const service = makeService();
    // Ekran kartsız ve tam sınırda bir liste: oyun paketi kart eklemek ister
    const spare = catalog.filter(p => p.category !== 'GPU').slice(0, MAX_BUILD_PARTS + 1).map(p => p.id);
    const first = await service.edit({ partIds: spare.slice(1), action: 'remove', partId: spare[1] });
    const full = await service.edit({ sessionId: first.session_id, action: 'add', newPartId: spare[0] });
    assert.equal(full.product_ids.length, MAX_BUILD_PARTS);

    await assert.rejects(() => service.edit({ sessionId: full.session_id, action: 'upgrade', package: 'gaming' }), /en fazla/);

    const undone = await service.edit({ sessionId: full.session_id, action: 'undo' });
    assert.deepEqual(undone.product_ids, first.product_ids);
});

// --- HTTP ---

async function withServer(run: (post: (path: string, body: unknown) => Promise<{ status: number; json: any }>) => Promise<void>, limiter?: RequestHandler) {
    const pass: RequestHandler = (_req, _res, next) => next();
    const { recommendation, editing } = createServices({ AI_PROVIDER: 'mock' });
    const server = createApp({
        service: recommendation, editService: editing, products, limiter: pass, editRequestLimiter: limiter ?? pass
    }).listen(0);
    await once(server, 'listening');
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
        await run(async (path, body) => {
            const response = await fetch(baseUrl + path, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            });
            return { status: response.status, json: await response.json() };
        });
    } finally {
        server.close();
    }
}

test('HTTP: öneri al, parçayı değiştir, geri al', async () => {
    await withServer(async post => {
        const recommended = await post('/api/recommend-pc', { userPrompt: 'oyun bilgisayarı' });
        assert.equal(recommended.json.budget_tl, null);

        const edited = await post('/api/edit-build', {
            partIds: recommended.json.recommended_product_ids, action: 'replace', partId: SMALL_SSD, newPartId: BIG_SSD
        });
        assert.equal(edited.status, 200);
        assert.ok(edited.json.product_ids.includes(BIG_SSD));

        const undone = await post('/api/edit-build', { sessionId: edited.json.session_id, action: 'undo' });
        assert.deepEqual(undone.json.product_ids, recommended.json.recommended_product_ids);
        assert.equal(undone.json.total_price, recommended.json.total_price);
    });
});

test('HTTP: hatalı düzenleme isteği 400 ve anlaşılır mesaj alır', async () => {
    await withServer(async post => {
        const { status, json } = await post('/api/edit-build', { partIds: GOOD_SYSTEM_IDS, action: 'undo' });

        assert.equal(status, 400);
        assert.match(json.error, /Geri alınacak/);
    });
});

test('HTTP: düzenleme istekleri IP başına dakikada sınırlıdır', async () => {
    await withServer(async post => {
        const body = { partIds: GOOD_SYSTEM_IDS, action: 'remove', partId: GPU };
        for (let i = 0; i < LIMITS.editPerIpPerMinute; i++) {
            assert.equal((await post('/api/edit-build', body)).status, 200);
        }
        assert.equal((await post('/api/edit-build', body)).status, 429);
    }, editLimiter);
});
