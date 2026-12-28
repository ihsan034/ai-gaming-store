import { test } from 'node:test';
import assert from 'node:assert/strict';
import { products } from '../src/products';
import type { Product } from '../src/types';
import { catalogForPrompt } from '../src/prompt';
import { EditableBuild } from '../src/editing/EditableBuild';
import { UpgradePlanner } from '../src/editing/UpgradePlanner';
import { StorageUpgradePlanner } from '../src/editing/StorageUpgradePlanner';
import { GamingUpgradePlanner } from '../src/editing/GamingUpgradePlanner';
import { createValidationChain } from '../src/validation/createValidationChain';
import { byId, byIds, GOOD_SYSTEM_IDS, makeBuild } from './helpers';

// Template Method kalıbı testi: sıra üst sınıfta sabittir, alt sınıflar yalnızca adımları yazar

const catalog = products.filter(p => p.stock > 0);
const GPU = 11;
const PSU = 41;
const SSD = 51;

const ids = (build: EditableBuild) => build.parts.map(p => p.id);
const goodBuild = () => new EditableBuild(byIds(GOOD_SYSTEM_IDS));
const goodSystemWith = (oldId: number, newId: number) =>
    new EditableBuild(byIds(GOOD_SYSTEM_IDS.map(id => (id === oldId ? newId : id))));

// Paketi çalıştırıp sistemdeki yeni parçayı döndürür
function upgraded(planner: UpgradePlanner, build: EditableBuild, category: string): Product | undefined {
    const command = planner.plan(build);
    assert.ok(command, 'Paket hazırlanmalıydı');
    command.execute();
    return build.parts.find(p => p.category === category);
}

test('UpgradePlanner: adımlar her zaman aynı sırayla çalışır', () => {
    const steps: string[] = [];
    class RecordingPlanner extends UpgradePlanner {
        protected readonly packageName = 'Deneme paketi';
        protected findCandidates() { steps.push('adaylar'); return [byId(55)]; }
        protected override isSuitable() { steps.push('eleme'); return true; }
        protected override chooseBest(parts: readonly Product[]) { steps.push('seçim'); return parts[0]; }
        protected override linkedParts() { steps.push('bağlı parçalar'); return []; }
    }

    assert.match(new RecordingPlanner(catalog).plan(goodBuild())!.description, /^Deneme paketi \(SSD değişti/);
    assert.deepEqual(steps, ['adaylar', 'eleme', 'seçim', 'bağlı parçalar']);
});

test('UpgradePlanner: aday kalmazsa null döner; sistemdeki parça aday olamaz', () => {
    class SamePartPlanner extends UpgradePlanner {
        protected readonly packageName = 'Deneme paketi';
        protected findCandidates() { return [byId(SSD)]; }
    }
    assert.equal(new SamePartPlanner(catalog).plan(goodBuild()), null);
});

test('UpgradePlanner: plan() sistemi değiştirmez, yalnızca komut hazırlar', () => {
    const build = goodBuild();
    assert.ok(new GamingUpgradePlanner(catalog).plan(build));
    assert.ok(new StorageUpgradePlanner(catalog).plan(build));
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

// --- Depolama ---

test('Depolama paketi: 500 GB yerine en ucuz 1 TB gelir (512 GB yükseltme sayılmaz)', () => {
    assert.equal(upgraded(new StorageUpgradePlanner(catalog), goodBuild(), 'SSD')?.id, 53);
});

test('Depolama paketi: 1 TB yerine 2 TB gelir, 2 TB için daha büyüğü yoktur', () => {
    const planner = new StorageUpgradePlanner(catalog);
    assert.equal(upgraded(planner, goodSystemWith(SSD, 53), 'SSD')?.id, 55);
    assert.equal(planner.plan(goodSystemWith(SSD, 55)), null);
});

// --- Oyun ---

test('Oyun paketi: ekran kartı ve yetmeyen güç kaynağı birlikte değişir, birlikte geri alınır', () => {
    const build = goodBuild();
    const command = new GamingUpgradePlanner(catalog).plan(build)!;

    command.execute();
    assert.ok(build.has(13) && build.has(42)); // RX 7600 (550W ister) + 600W güç kaynağı
    assert.ok(!build.has(GPU) && !build.has(PSU));

    command.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('Oyun paketi: güç kaynağı yetiyorsa ona dokunulmaz', () => {
    const build = goodSystemWith(PSU, 49); // 850W
    new GamingUpgradePlanner(catalog).plan(build)!.execute();
    assert.ok(build.has(49));
});

test('Oyun paketi: ekran belleği azaltılmaz', () => {
    // RTX 3060 (12 GB): bir üst sınıflardaki 8 GB kartlar elenir
    assert.equal(upgraded(new GamingUpgradePlanner(catalog), goodSystemWith(GPU, 12), 'GPU')?.id, 70);
});

test('Oyun paketi: ekran kartsız sisteme kart eklenir; güç kaynağı yoksa listeye eklenmez', () => {
    const planner = new GamingUpgradePlanner(catalog);
    const withoutGpu = new EditableBuild(byIds(GOOD_SYSTEM_IDS.filter(id => id !== GPU)));
    assert.equal(upgraded(planner, withoutGpu, 'GPU')?.id, 13);

    const onlyGpu = new EditableBuild([byId(GPU)]);
    planner.plan(onlyGpu)!.execute();
    assert.deepEqual(ids(onlyGpu), [13]);
});

test('Oyun paketi: en üst kartta ve sınıfı bilinmeyen kartta paket çıkmaz', () => {
    const planner = new GamingUpgradePlanner(catalog);
    assert.equal(planner.plan(goodSystemWith(GPU, 20)), null);

    const { performance_tier, ...unknown } = byId(GPU);
    assert.equal(planner.plan(new EditableBuild([unknown])), null);
});

test('Oyun paketi: yeterli güç kaynağı satılmayan kart önerilmez', () => {
    const weakPsuOnly = catalog.filter(p => p.category !== 'Power' || p.id === PSU);
    assert.equal(new GamingUpgradePlanner(weakPsuOnly).plan(goodBuild()), null);
});

test('Oyun paketi: katalogdaki her karttan başlayınca sınıf yükselir ve sistem uyumlu kalır', () => {
    const chain = createValidationChain();
    for (const gpu of catalog.filter(p => p.category === 'GPU')) {
        assert.ok(gpu.performance_tier, `${gpu.model} için performance_tier yazılmalı`);
        const build = goodSystemWith(GPU, gpu.id);
        const command = new GamingUpgradePlanner(catalog).plan(build);
        if (!command) continue;

        command.execute();
        const next = build.parts.find(p => p.category === 'GPU')!;
        assert.ok(next.performance_tier! > gpu.performance_tier, `${gpu.model} → ${next.model}`);
        assert.deepEqual(chain.validate(makeBuild(ids(build)), { budget: null }), [], gpu.model);
    }
});

test('performance_tier yapay zekâya gönderilmez (öneri isteği değişmesin)', () => {
    assert.doesNotMatch(catalogForPrompt(catalog), /performance_tier/);
});
