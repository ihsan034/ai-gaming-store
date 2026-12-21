import { test } from 'node:test';
import assert from 'node:assert/strict';
import { products } from '../src/products';
import { EditableBuild } from '../src/editing/EditableBuild';
import { BuildEditor } from '../src/editing/BuildEditor';
import { CommandCreator, EditRequestError } from '../src/editing/CommandCreator';
import { ReplaceCommandCreator } from '../src/editing/ReplaceCommandCreator';
import { AddCommandCreator } from '../src/editing/AddCommandCreator';
import { RemoveCommandCreator } from '../src/editing/RemoveCommandCreator';
import { ReplacePartCommand } from '../src/editing/ReplacePartCommand';
import { AddPartCommand } from '../src/editing/AddPartCommand';
import { RemovePartCommand } from '../src/editing/RemovePartCommand';
import { byId, byIds, GOOD_SYSTEM_IDS } from './helpers';

// Command (Invoker) ve Factory Method testleri

const catalog = products.filter(p => p.stock > 0);
const ids = (build: EditableBuild) => build.parts.map(p => p.id);

const SMALL_SSD = 51; // GOOD_SYSTEM_IDS içindeki SSD
const BIG_SSD = 55;
const GPU = 11; // GOOD_SYSTEM_IDS içindeki ekran kartı
const NEW_GPU = 17;

// --- BuildEditor (Invoker) ---

test('BuildEditor: komutu çalıştırır, geçmişe yazar ve son komutu geri alır', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const editor = new BuildEditor();

    editor.run(new ReplacePartCommand(build, byId(SMALL_SSD), byId(BIG_SSD)));
    assert.ok(build.has(BIG_SSD));
    assert.ok(editor.canUndo);

    const undone = editor.undo();
    assert.ok(undone instanceof ReplacePartCommand);
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
    assert.equal(editor.canUndo, false);
});

test('BuildEditor: geri alınacak bir şey yoksa null döner', () => {
    assert.equal(new BuildEditor().undo(), null);
});

test('BuildEditor: farklı komut türlerini bilmeden çalıştırır ve sondan başa geri alır', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const editor = new BuildEditor();

    editor.run(new RemovePartCommand(build, byId(GPU)));
    editor.run(new AddPartCommand(build, byId(NEW_GPU)));
    editor.run(new ReplacePartCommand(build, byId(SMALL_SSD), byId(BIG_SSD)));

    assert.equal(editor.descriptions.length, 3);
    assert.match(editor.descriptions[0] ?? '', /^GPU çıkarıldı/);

    while (editor.canUndo) editor.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('BuildEditor: çalışırken hata veren komut geçmişe yazılmaz', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const editor = new BuildEditor();

    // Sistemde zaten olan parçayı eklemek hata verir
    assert.throws(() => editor.run(new AddPartCommand(build, byId(GPU))), /zaten sistemde/);
    assert.equal(editor.canUndo, false);
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

// --- CommandCreator / ReplaceCommandCreator (Factory Method) ---

test('ReplaceCommandCreator: istekten ReplacePartCommand üretir; komut üretilince henüz çalışmaz', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const creator: CommandCreator = new ReplaceCommandCreator(catalog);

    const command = creator.create(build, { action: 'replace', partId: SMALL_SSD, newPartId: BIG_SSD });

    assert.ok(command instanceof ReplacePartCommand);
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS); // üretmek çalıştırmak değildir

    new BuildEditor().run(command);
    assert.ok(build.has(BIG_SSD));
});

test('ReplaceCommandCreator: sayı yazı olarak gelse de kabul edilir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));

    const command = new ReplaceCommandCreator(catalog).create(build, { partId: String(SMALL_SSD), newPartId: String(BIG_SSD) });

    command.execute();
    assert.ok(build.has(BIG_SSD));
});

test('ReplaceCommandCreator: sistemde olmayan parça, katalogda olmayan ürün ve eksik alan EditRequestError verir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const creator = new ReplaceCommandCreator(catalog);

    for (const request of [
        { partId: BIG_SSD, newPartId: SMALL_SSD },   // değiştirilecek parça sistemde yok
        { partId: SMALL_SSD, newPartId: 99_999 },    // yeni ürün katalogda yok
        { partId: SMALL_SSD },                       // yeni ürün belirtilmemiş
        { newPartId: BIG_SSD },                      // eski parça belirtilmemiş
        { partId: SMALL_SSD, newPartId: 'abc' }
    ]) {
        assert.throws(() => creator.create(build, request), EditRequestError, JSON.stringify(request));
    }
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});

test('ReplaceCommandCreator: farklı kategoriden ürünle değiştirme EditRequestError verir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));

    assert.throws(
        () => new ReplaceCommandCreator(catalog).create(build, { partId: SMALL_SSD, newPartId: NEW_GPU }),
        (error: unknown) => error instanceof EditRequestError && /aynı kategoriden/.test(error.message)
    );
});

test('CommandCreator: istek nesne değilse EditRequestError verir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const creator = new ReplaceCommandCreator(catalog);

    for (const request of [null, undefined, 'replace', 5]) {
        assert.throws(() => creator.create(build, request as never), EditRequestError);
    }
});

test('CommandCreator: yalnızca kendisine verilen katalogdaki (satıştaki) ürünler seçilebilir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    // BIG_SSD satıştan kalkmış gibi: oluşturucunun kataloğunda yok
    const creator = new ReplaceCommandCreator(catalog.filter(p => p.id !== BIG_SSD));

    assert.throws(() => creator.create(build, { partId: SMALL_SSD, newPartId: BIG_SSD }), EditRequestError);
});

// --- AddCommandCreator / RemoveCommandCreator (Factory Method) ---

const WITHOUT_GPU = GOOD_SYSTEM_IDS.filter(id => id !== GPU);

test('AddCommandCreator: istekten AddPartCommand üretir', () => {
    const build = new EditableBuild(byIds(WITHOUT_GPU));

    const command = new AddCommandCreator(catalog).create(build, { action: 'add', newPartId: NEW_GPU });

    assert.ok(command instanceof AddPartCommand);
    command.execute();
    assert.ok(build.has(NEW_GPU));
});

test('AddCommandCreator: katalogda olmayan ya da zaten sistemde olan ürün EditRequestError verir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const creator = new AddCommandCreator(catalog);

    assert.throws(() => creator.create(build, { newPartId: 99_999 }), EditRequestError);
    assert.throws(() => creator.create(build, {}), EditRequestError);
    assert.throws(
        () => creator.create(build, { newPartId: GPU }),
        (error: unknown) => error instanceof EditRequestError && /zaten sistemde/.test(error.message)
    );
});

test('RemoveCommandCreator: istekten RemovePartCommand üretir', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));

    const command = new RemoveCommandCreator(catalog).create(build, { action: 'remove', partId: GPU });

    assert.ok(command instanceof RemovePartCommand);
    command.execute();
    assert.deepEqual(ids(build), WITHOUT_GPU);
});

test('RemoveCommandCreator: sistemde olmayan parça ve son parça çıkarılamaz', () => {
    const creator = new RemoveCommandCreator(catalog);

    assert.throws(() => creator.create(new EditableBuild(byIds(GOOD_SYSTEM_IDS)), { partId: NEW_GPU }), EditRequestError);
    assert.throws(
        () => creator.create(new EditableBuild(byIds([GPU])), { partId: GPU }),
        (error: unknown) => error instanceof EditRequestError && /son parça/.test(error.message)
    );
});

test('Factory Method: üst sınıf aynı create() ile her alt sınıftan farklı komut alır, hepsi aynı Invoker ile geri alınır', () => {
    const build = new EditableBuild(byIds(GOOD_SYSTEM_IDS));
    const editor = new BuildEditor();
    const steps: [CommandCreator, object][] = [
        [new RemoveCommandCreator(catalog), { partId: GPU }],
        [new AddCommandCreator(catalog), { newPartId: NEW_GPU }],
        [new ReplaceCommandCreator(catalog), { partId: SMALL_SSD, newPartId: BIG_SSD }]
    ];

    // Çağıran kod hangi alt sınıfla çalıştığını bilmez; ürettiği komut türü alt sınıfa bağlıdır
    const kinds = steps.map(([creator, request]) => {
        const command = creator.create(build, request);
        editor.run(command);
        return command.constructor.name;
    });

    assert.deepEqual(kinds, ['RemovePartCommand', 'AddPartCommand', 'ReplacePartCommand']);
    while (editor.canUndo) editor.undo();
    assert.deepEqual(ids(build), GOOD_SYSTEM_IDS);
});
