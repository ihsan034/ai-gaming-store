import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditableBuild } from '../src/editing/EditableBuild';
import { ReplacePartCommand } from '../src/editing/ReplacePartCommand';
import { AddPartCommand } from '../src/editing/AddPartCommand';
import { RemovePartCommand } from '../src/editing/RemovePartCommand';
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

// --- Ekleme ve çıkarma ---

// GOOD_SYSTEM_IDS içinde ekran kartı RX 6600 (11); ekran kartsız sisteme eklenecek kart: RTX 5070 (17)
const GPU = 11;
const NEW_GPU = 17;
const WITHOUT_GPU = GOOD_SYSTEM_IDS.filter(id => id !== GPU);

test('EditableBuild: parça sona ya da verilen sıraya eklenir; olan parça ve geçersiz sıra reddedilir', () => {
    const build = new EditableBuild(byIds(WITHOUT_GPU));

    build.addPart(byId(NEW_GPU), 1);
    assert.equal(build.parts[1]?.id, NEW_GPU);

    build.addPart(byId(GPU));
    assert.equal(build.parts.at(-1)?.id, GPU);

    assert.throws(() => build.addPart(byId(NEW_GPU)), /zaten sistemde/);
    assert.throws(() => new EditableBuild([]).addPart(byId(GPU), 1), RangeError);
});

test('EditableBuild: çıkarılan parça ve sırası döner; olmayan parça çıkarılamaz', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));

    const { part, index } = build.removePart(GPU);

    assert.equal(part.id, GPU);
    assert.equal(index, GOOD_SYSTEM_IDS.indexOf(GPU));
    assert.ok(!build.has(GPU));
    assert.throws(() => build.removePart(GPU), /parça yok/);
});

test('AddPartCommand: execute parçayı ekler, undo çıkarır', () => {
    const build = new EditableBuild(byIds(WITHOUT_GPU));
    const command: BuildCommand = new AddPartCommand(build, byId(NEW_GPU));

    command.execute();
    assert.ok(build.has(NEW_GPU));

    command.undo();
    assert.deepEqual(ids(build), WITHOUT_GPU);
});

test('RemovePartCommand: execute parçayı çıkarır, undo aynı sıraya geri koyar', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const command: BuildCommand = new RemovePartCommand(build, byId(GPU));

    command.execute();
    assert.deepEqual(ids(build), WITHOUT_GPU);

    command.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS); // sona değil, eski yerine döndü
});

test('Ekleme ve çıkarma komutları: iki kez çalıştırma ve çalıştırılmadan geri alma reddedilir', () => {
    const commands: BuildCommand[] = [
        new AddPartCommand(new EditableBuild(byIds(WITHOUT_GPU)), byId(NEW_GPU)),
        new RemovePartCommand(new EditableBuild(byIds(GOOD_SYSTEM_IDS)), byId(GPU))
    ];

    for (const command of commands) {
        assert.throws(() => command.undo(), /geri alınamaz/);
        command.execute();
        assert.throws(() => command.execute(), /zaten çalıştırıldı/);
    }
});

test('Komutlar arka arkaya uygulanıp ters sırayla geri alınınca sistem ilk hâline döner', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const done: BuildCommand[] = [
        new RemovePartCommand(build, byId(GPU)),
        new AddPartCommand(build, byId(NEW_GPU)),
        new ReplacePartCommand(build, byId(SMALL_SSD), byId(BIG_SSD))
    ];

    done.forEach(command => command.execute());
    assert.ok(build.has(NEW_GPU) && build.has(BIG_SSD) && !build.has(GPU));

    [...done].reverse().forEach(command => command.undo());
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('Ekleme ve çıkarma komutlarının açıklaması işlemi ve parçayı söyler', () => {
    assert.match(new AddPartCommand(new EditableBuild([]), byId(NEW_GPU)).description, /^GPU eklendi: Asus RTX 5070/);
    assert.match(new RemovePartCommand(new EditableBuild([]), byId(GPU)).description, /^GPU çıkarıldı: /);
});
