import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';
import { CommandCreator, EditRequestError, type EditRequest } from './CommandCreator';
import { RemovePartCommand } from './RemovePartCommand';

// ============================================================
// [Kalıp: FACTORY METHOD — ConcreteCreator]
// ============================================================
// "Parça çıkar" isteğinden RemovePartCommand üretir: çıkarılacak parçayı (partId) sistemde bulur.
// Son parça çıkarılamaz; boş bir sistemin fiyatı ve uyumluluğu hesaplanamaz.

export class RemoveCommandCreator extends CommandCreator {
    protected createCommand(build: EditableBuild, request: EditRequest): BuildCommand {
        const part = this.partInBuild(build, request.partId);

        if (build.parts.length === 1) {
            throw new EditRequestError('Sistemdeki son parça çıkarılamaz.');
        }
        return new RemovePartCommand(build, part);
    }
}
