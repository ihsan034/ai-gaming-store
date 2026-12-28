import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BuildCommand } from '../src/editing/BuildCommand';
import { BuildEditor } from '../src/editing/BuildEditor';
import { EditableBuild } from '../src/editing/EditableBuild';
import { CompositeCommand } from '../src/editing/CompositeCommand';
import { ReplacePartCommand } from '../src/editing/ReplacePartCommand';
import { AddPartCommand } from '../src/editing/AddPartCommand';
import { RemovePartCommand } from '../src/editing/RemovePartCommand';
import { byId, byIds, GOOD_SYSTEM_IDS } from './helpers';

// Composite kalıbı testi: bir paket komut, dışarıdan tek bir komut gibi davranır

const GPU = 11;
const NEW_GPU = 17;
const PSU = 41;
const NEW_PSU = 45;
const SSD = 51;
const NEW_SSD = 55;

const ids = (build: EditableBuild) => build.parts.map(p => p.id);
const replace = (build: EditableBuild, oldId: number, newId: number) =>
    new ReplacePartCommand(build, byId(oldId), byId(newId));
const goodBuild = () => new EditableBuild(byIds(GOOD_SYSTEM_IDS));

test('CompositeCommand: bütün parçalar birlikte değişir ve birlikte geri alınır', () => {
    const build = goodBuild();
    const command: BuildCommand = new CompositeCommand('Oyun paketi', [
        replace(build, GPU, NEW_GPU), replace(build, PSU, NEW_PSU)
    ]);

    command.execute();
    assert.ok(build.has(NEW_GPU) && build.has(NEW_PSU));
    assert.ok(!build.has(GPU) && !build.has(PSU));

    command.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('CompositeCommand: BuildEditor paketi tek işlem sayar, tek "geri al" yeter', () => {
    const build = goodBuild();
    const editor = new BuildEditor();

    editor.run(new CompositeCommand('Oyun paketi', [replace(build, GPU, NEW_GPU), replace(build, PSU, NEW_PSU)]));
    assert.equal(editor.descriptions.length, 1);

    editor.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
    assert.equal(editor.canUndo, false);
});

test('CompositeCommand: çocuklar ters sırayla geri alınır (birbirine bağlı işlemler)', () => {
    const build = goodBuild();
    // İkinci ve üçüncü işlem öncekilerin sonucuna dayanır; düz sırayla geri alınsaydı hata verirdi
    const command = new CompositeCommand('Paket', [
        new RemovePartCommand(build, byId(GPU)),
        new AddPartCommand(build, byId(NEW_GPU)),
        replace(build, NEW_GPU, 18)
    ]);

    command.execute();
    assert.ok(build.has(18));

    command.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('CompositeCommand: bir komut başarısız olursa öncekiler geri alınır ve paket geçmişe yazılmaz', () => {
    const build = goodBuild();
    const editor = new BuildEditor();
    const command = new CompositeCommand('Paket', [
        replace(build, GPU, NEW_GPU),
        replace(build, SSD, NEW_SSD),
        new RemovePartCommand(build, byId(NEW_PSU)) // sistemde yok
    ]);

    assert.throws(() => editor.run(command), /parça yok/);

    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
    assert.equal(editor.canUndo, false);
    assert.throws(() => command.undo(), /geri alınamaz/);
});

test('CompositeCommand: paketin içinde paket olabilir (tam paket)', () => {
    const build = goodBuild();
    const gaming = new CompositeCommand('Oyun paketi', [replace(build, GPU, NEW_GPU), replace(build, PSU, NEW_PSU)]);
    const storage = new CompositeCommand('Depolama paketi', [replace(build, SSD, NEW_SSD)]);
    const full = new CompositeCommand('Tam paket', [gaming, storage]);

    full.execute();
    assert.ok([NEW_GPU, NEW_PSU, NEW_SSD].every(id => build.has(id)));

    full.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('CompositeCommand: içteki paket yarıda kalırsa dıştaki paket de bütünüyle geri alınır', () => {
    const build = goodBuild();
    const storage = new CompositeCommand('Depolama paketi', [replace(build, SSD, NEW_SSD)]);
    const broken = new CompositeCommand('Bozuk paket', [
        replace(build, GPU, NEW_GPU), new AddPartCommand(build, byId(PSU)) // zaten sistemde
    ]);

    assert.throws(() => new CompositeCommand('Tam paket', [storage, broken]).execute(), /zaten sistemde/);
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('CompositeCommand: iki kez çalıştırılamaz, geri alınınca yeniden çalıştırılabilir', () => {
    const build = goodBuild();
    const command = new CompositeCommand('Paket', [replace(build, SSD, NEW_SSD)]);

    assert.throws(() => command.undo(), /geri alınamaz/);
    command.execute();
    assert.throws(() => command.execute(), /zaten çalıştırıldı/);

    command.undo();
    command.execute();
    assert.ok(build.has(NEW_SSD));
});

test('CompositeCommand: boş paket reddedilir; açıklama paketin adını ve içindeki işlemleri söyler', () => {
    const build = goodBuild();

    assert.throws(() => new CompositeCommand('Boş', []), /en az bir komut/);
    assert.match(
        new CompositeCommand('Oyun paketi', [replace(build, GPU, NEW_GPU), replace(build, PSU, NEW_PSU)]).description,
        /^Oyun paketi \(GPU değişti: .+; Power değişti: .+\)$/
    );
});
