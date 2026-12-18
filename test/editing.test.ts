import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditableBuild } from '../src/editing/EditableBuild';
import { ReplacePartCommand } from '../src/editing/ReplacePartCommand';
import type { BuildCommand } from '../src/editing/BuildCommand';
import { byId, byIds, GOOD_SYSTEM_IDS } from './helpers';

// Command kalıbı testi: düzenleme bir nesnedir, çalıştırılır ve geri alınır

const ids = (build: EditableBuild) => build.parts.map(p => p.id);

// GOOD_SYSTEM_IDS içindeki SSD: Crucial 500GB P3 Plus (51); yerine Kingston KC3000 2TB (55)
const SMALL_SSD = 51;
const BIG_SSD = 55;

test('EditableBuild: parça aynı sırada değişir ve çıkan parça döner', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));

    const removed = build.replacePart(SMALL_SSD, byId(BIG_SSD));

    assert.equal(removed.id, SMALL_SSD);
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS.map(id => (id === SMALL_SSD ? BIG_SSD : id)));
});

test('EditableBuild: sistemde olmayan parça değiştirilemez, sistemdeki bir parça ikinci kez eklenemez', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));

    assert.throws(() => build.replacePart(BIG_SSD, byId(SMALL_SSD)), /parça yok/);
    assert.throws(() => build.replacePart(SMALL_SSD, byId(1)), /zaten sistemde/);
});

test('EditableBuild: parts dışarıya kopya verir, liste dışarıdan değiştirilemez', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));

    (build.parts as unknown as unknown[]).pop();

    assert.equal(build.parts.length, GOOD_SYSTEM_IDS.length);
});

test('ReplacePartCommand: execute parçayı değiştirir, undo eski hâline döndürür', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const command: BuildCommand = new ReplacePartCommand(build, byId(SMALL_SSD), byId(BIG_SSD));

    command.execute();
    assert.ok(build.has(BIG_SSD));
    assert.ok(!build.has(SMALL_SSD));

    command.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('ReplacePartCommand: geri alınan komut yeniden çalıştırılabilir (ileri al)', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const command = new ReplacePartCommand(build, byId(SMALL_SSD), byId(BIG_SSD));

    command.execute();
    command.undo();
    command.execute();

    assert.ok(build.has(BIG_SSD));
});

test('ReplacePartCommand: farklı kategoriden parçayla değiştirme reddedilir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));

    // SSD yerine ekran kartı
    assert.throws(() => new ReplacePartCommand(build, byId(SMALL_SSD), byId(17)), /aynı kategoriden/);
});

test('ReplacePartCommand: iki kez çalıştırma ve çalıştırılmadan geri alma reddedilir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const command = new ReplacePartCommand(build, byId(SMALL_SSD), byId(BIG_SSD));

    assert.throws(() => command.undo(), /geri alınamaz/);
    command.execute();
    assert.throws(() => command.execute(), /zaten çalıştırıldı/);
});

test('ReplacePartCommand: açıklama kategoriyi, eski ve yeni parçayı söyler', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const command = new ReplacePartCommand(build, byId(SMALL_SSD), byId(BIG_SSD));

    assert.match(command.description, /^SSD değişti: .*500GB.* → .*2TB/);
});
