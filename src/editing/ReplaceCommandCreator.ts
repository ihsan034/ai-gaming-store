import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';
import { CommandCreator, EditRequestError, type EditRequest } from './CommandCreator';
import { ReplacePartCommand } from './ReplacePartCommand';

// ============================================================
// [Kalıp: FACTORY METHOD — ConcreteCreator]
// ============================================================
// "Parça değiştir" isteğinden ReplacePartCommand üretir: sistemdeki parçayı (partId) ve yerine
// gelecek katalog ürününü (newPartId) bulur, kategorilerinin aynı olduğunu denetler.

export class ReplaceCommandCreator extends CommandCreator {
    protected createCommand(build: EditableBuild, request: EditRequest): BuildCommand {
        const oldPart = this.partInBuild(build, request.partId);
        const newPart = this.productFromCatalog(request.newPartId);

        if (oldPart.category !== newPart.category) {
            throw new EditRequestError(`${oldPart.category} parçası yalnızca aynı kategoriden bir ürünle değiştirilebilir (${newPart.category} seçildi).`);
        }
        return new ReplacePartCommand(build, oldPart, newPart);
    }
}
