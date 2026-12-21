import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';
import { CommandCreator, EditRequestError, type EditRequest } from './CommandCreator';
import { AddPartCommand } from './AddPartCommand';

// ============================================================
// [Kalıp: FACTORY METHOD — ConcreteCreator]
// ============================================================
// "Parça ekle" isteğinden AddPartCommand üretir: eklenecek ürünü (newPartId) katalogda bulur ve
// sistemde zaten olmadığını denetler. Üst sınıf (CommandCreator) değişmeden yeni bir işlem türü eklenmiş olur.

export class AddCommandCreator extends CommandCreator {
    protected createCommand(build: EditableBuild, request: EditRequest): BuildCommand {
        const part = this.productFromCatalog(request.newPartId);

        if (build.has(part.id)) {
            throw new EditRequestError(`${part.brand} ${part.model} zaten sistemde.`);
        }
        return new AddPartCommand(build, part);
    }
}
