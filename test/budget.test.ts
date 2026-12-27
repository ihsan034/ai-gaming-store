import { test } from 'node:test';
import assert from 'node:assert/strict';
import { products } from '../src/products';
import type { Product } from '../src/types';
import {
    BUDGET_TOLERANCE,
    CORRECTION_THRESHOLD,
    correctionLimit,
    describeForPriceSearch,
    EXACT_MATCH_RULE,
    MIN_VERIFYING_STORES,
    OUTLIER_PRICE_RATIO,
    budgetExcess,
    budgetLimit,
    buildCorrectionPrompt,
    buildVerificationPrompt,
    isImprovement,
    isOutlierPrice,
    isVerifiedPrice,
    readBudget,
    readStoreCount
} from '../src/budget';

// Bütçe kontrolü ve aykırı fiyat korumasının saf fonksiyonları (sunucu başlatılmaz, Gemini çağrılmaz).
// Çalıştırma: npx tsx --test test/budget.test.ts

function byId(id: number): Product {
    const product = products.find(p => p.id === id);
    if (!product) throw new Error(`Katalogda ${id} numaralı ürün yok`);
    return product;
}

const parts = (ids: number[]) => ids.map(byId);
const total = (ids: number[]) => ids.reduce((sum, id) => sum + byId(id).price, 0);
const GOOD = [1, 11, 22, 32, 41, 51, 57, 61];

test('budgetExcess: aşım ancak %3 payı geçince ve bütçenin tamamına göre bildirilir', () => {
    assert.equal(budgetExcess(62_031, 60_000), 2_031); // 28.12.2026 gerçek denemesi
    assert.equal(budgetExcess(61_801, 60_000), 1_801);
    assert.equal(budgetExcess(61_800, 60_000), 0); // tam sınırda uyarı yok
    assert.equal(budgetExcess(58_950, 60_000), 0);
    assert.equal(budgetExcess(62_031, null), 0);
});

test('budgetLimit: bütçe artı %3 tolerans TL\'ye yuvarlanır', () => {
    assert.equal(BUDGET_TOLERANCE, 0.03);
    assert.equal(budgetLimit(60_000), 61_800);
    assert.equal(budgetLimit(60_000, 0), 60_000);
    assert.equal(budgetLimit(33_333, 0.015), 33_833);
});

test('correctionLimit: düzeltme yalnızca bütçenin %10 üstünde istenir', () => {
    assert.equal(CORRECTION_THRESHOLD, 0.10);
    assert.equal(correctionLimit(60_000), 66_000);
    // 62.762 TL (gerçek deneme) düzeltme gerektirmez, 97.800 TL (28.11 olayı) gerektirir
    assert.ok(62_762 <= correctionLimit(60_000));
    assert.ok(97_800 > correctionLimit(60_000));
});

test('readBudget: yalnızca pozitif sayı bütçe sayılır', () => {
    assert.equal(readBudget(60_000), 60_000);
    assert.equal(readBudget('40000'), 40_000);
    for (const invalid of [null, undefined, 0, -5, 'çok', Number.NaN]) {
        assert.equal(readBudget(invalid), null, `bütçe: ${String(invalid)}`);
    }
});

test('isImprovement: daha ucuz ve kategori eksiltmeyen düzeltme kabul edilir', () => {
    const first = { parts: parts(GOOD), total: total(GOOD) - byId(32).price + 42_583 };
    const swapped = GOOD.map(id => (id === 32 ? 33 : id));

    assert.equal(isImprovement(first, { parts: parts(swapped), total: total(swapped) }), true);
});

test('isImprovement: daha pahalı ya da eşit fiyatlı düzeltme reddedilir', () => {
    const system = { parts: parts(GOOD), total: total(GOOD) };

    assert.equal(isImprovement(system, system), false);
    assert.equal(isImprovement(system, { parts: system.parts, total: system.total + 1 }), false);
});

test('isImprovement: kategori eksilten (ucuz ama eksik) düzeltme reddedilir', () => {
    const first = { parts: parts(GOOD), total: total(GOOD) };
    const withoutPsu = GOOD.filter(id => id !== 41);

    assert.equal(isImprovement(first, { parts: parts(withoutPsu), total: total(withoutPsu) }), false);
    assert.equal(isImprovement(first, { parts: [], total: 0 }), false);
});

test('describeForPriceSearch: RAM adında DDR türü yoksa eklenir, varsa tekrarlanmaz, diğer kategoriler değişmez', () => {
    assert.equal(describeForPriceSearch(byId(40)), 'G.Skill 32GB (2x16) Trident Z5 RGB 6400MHz DDR5'); // adında DDR yok, eklenir
    assert.equal(describeForPriceSearch(byId(33)), 'Kingston 16GB Fury Beast 3600MHz DDR4'); // adında zaten var
    assert.equal(describeForPriceSearch(byId(38)), 'Corsair 32GB (2x16) Vengeance 5200MHz DDR5');
    assert.equal(describeForPriceSearch(byId(1)), 'AMD Ryzen 5 5600');
});

test('Fiyat arama istemleri DDR türünü ve birebir eşleşme kuralını içerir', () => {
    const prompt = buildVerificationPrompt([{ product: byId(40), firstPrice: 90_000 }]);

    assert.match(prompt, /ID40: G\.Skill 32GB \(2x16\) Trident Z5 RGB 6400MHz DDR5 /);
    assert.ok(prompt.includes(EXACT_MATCH_RULE));
    assert.match(EXACT_MATCH_RULE, /DDR4 ile DDR5/);
});

test('isOutlierPrice: katalogun tam 3 katına kadar normal, üstü şüpheli', () => {
    const catalogPrice = byId(32).price;

    assert.equal(isOutlierPrice(catalogPrice * OUTLIER_PRICE_RATIO, catalogPrice), false);
    assert.equal(isOutlierPrice(catalogPrice * OUTLIER_PRICE_RATIO + 1, catalogPrice), true);
    assert.equal(isOutlierPrice(42_583, catalogPrice), true); // 28.11.2026 olayı
});

test('isVerifiedPrice: normal fiyat her zaman, aykırı fiyat yalnızca birden çok mağazada kabul edilir', () => {
    const catalogPrice = byId(32).price;

    assert.equal(isVerifiedPrice(catalogPrice + 20, 1, catalogPrice), true);
    assert.equal(isVerifiedPrice(42_583, 1, catalogPrice), false);
    assert.equal(isVerifiedPrice(42_583, MIN_VERIFYING_STORES - 1, catalogPrice), false);
    assert.equal(isVerifiedPrice(42_583, MIN_VERIFYING_STORES, catalogPrice), true);
});

test('readStoreCount: eksik, geçersiz ya da 1\'den küçük mağaza sayısı 1 sayılır', () => {
    assert.equal(readStoreCount({ price: 1, stores: 4 }), 4);
    assert.equal(readStoreCount({ price: 1, stores: 2.9 }), 2);
    assert.equal(readStoreCount({ price: 1 }), 1);
    assert.equal(readStoreCount({ price: 1, stores: 0 }), 1);
    assert.equal(readStoreCount({ price: 1, stores: 'çok' }), 1);
    assert.equal(readStoreCount(null), 1);
    assert.equal(readStoreCount(4200), 1);
});

test('buildVerificationPrompt: ürünü, ilk bulunan fiyatı ve mağaza sayısı isteğini içerir', () => {
    const prompt = buildVerificationPrompt([{ product: byId(32), firstPrice: 42_583 }]);

    assert.match(prompt, /ID32: Kingston/);
    assert.match(prompt, /42583 TL/);
    assert.match(prompt, /"stores"/);
    assert.match(prompt, /DOĞRULA/);
});

test('buildCorrectionPrompt: kullanıcının isteğini, bütçeyi ve parçaların güncel fiyatlarını içerir', () => {
    const prompt = buildCorrectionPrompt({
        userPrompt: '60 bin TL oyun bilgisayarı',
        budget: 60_000,
        total: 89_780,
        parts: parts(GOOD),
        prices: { 32: 42_583 }
    });

    assert.match(prompt, /60 bin TL oyun bilgisayarı/);
    assert.match(prompt, /DÜZELTME İSTEĞİ/);
    assert.match(prompt, /bütçe ise 60000 TL/);
    assert.match(prompt, new RegExp(`ID32 .*güncel 42583 TL, katalog ${byId(32).price} TL`));
    assert.match(prompt, /ID1 .*güncel \d+ TL, katalog \d+ TL/); // fiyatı verilmeyen parça katalog fiyatıyla yazılır
});
