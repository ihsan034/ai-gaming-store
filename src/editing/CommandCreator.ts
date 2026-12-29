import type { Product } from '../types';
import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';

// Kullanıcının düzenleme isteği (ör. { action: "replace", partId: 51, newPartId: 55 }).
// Alanlar dışarıdan geldiği için tipleri burada güvenilir değildir; oluşturucular denetler.
export interface EditRequest {
    action?: unknown;
    partId?: unknown;
    newPartId?: unknown;
    // Yalnızca upgrade işleminde: gaming | platform | storage | full
    package?: unknown;
}

// Kullanıcının hatalı isteği (HTTP 400'e çevrilir); programdaki hatalardan ayırmak için ayrı tip
export class EditRequestError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'EditRequestError';
    }
}

// ============================================================
// [Kalıp: FACTORY METHOD — Creator]
// ============================================================
// Düzenleme isteğinden bir komut (BuildCommand) üretir. Ortak adımlar (isteğin biçimi, ürünün
// katalogda ve sistemde bulunması) bu üst sınıftadır. Hangi komutun üretileceğine alt sınıflar
// createCommand() fabrika metodunu gerçekleyerek karar verir; yeni bir işlem türü yeni bir alt sınıftır.

export abstract class CommandCreator {
    constructor(private readonly catalog: readonly Product[]) {}

    // Dışarıdan çağrılan işlem: isteği denetler, fabrika metodunu çağırır.
    // Komut yalnızca üretilir, çalıştırılmaz; çalıştırmak Invoker'ın (BuildEditor) işidir.
    create(build: EditableBuild, request: EditRequest): BuildCommand {
        if (typeof request !== 'object' || request === null) {
            throw new EditRequestError('Düzenleme isteği geçersiz.');
        }
        return this.createCommand(build, request);
    }

    // [Kalıp: FACTORY METHOD — factory method] Alt sınıflar hangi komutu üreteceklerine burada karar verir
    protected abstract createCommand(build: EditableBuild, request: EditRequest): BuildCommand;

    // Ürünü satıştaki katalogdan bulur
    protected productFromCatalog(id: unknown): Product {
        const product = this.catalog.find(p => p.id === Number(id));
        if (!product || id === null || id === undefined || id === '') {
            throw new EditRequestError(`Katalogda ${String(id)} numaralı ürün yok.`);
        }
        return product;
    }

    // Parçayı düzenlenen sistemde bulur
    protected partInBuild(build: EditableBuild, id: unknown): Product {
        const part = build.parts.find(p => p.id === Number(id));
        if (!part || id === null || id === undefined || id === '') {
            throw new EditRequestError(`Sistemde ${String(id)} numaralı parça yok.`);
        }
        return part;
    }
}
