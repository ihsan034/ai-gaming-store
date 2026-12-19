import type { Product } from '../types';
import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';

// ============================================================
// [Kalıp: COMMAND — ConcreteCommand]
// ============================================================
// Sistemden bir parça çıkarır. Geri almak için parçanın listedeki eski sırası komutta saklanır,
// böylece undo parçayı sona değil, çıktığı yere geri koyar.

export class RemovePartCommand implements BuildCommand {
    readonly description: string;
    private removedAt: number | null = null;

    constructor(
        private readonly build: EditableBuild,
        private readonly part: Product
    ) {
        this.description = `${part.category} çıkarıldı: ${part.brand} ${part.model}`;
    }

    execute(): void {
        if (this.removedAt !== null) throw new Error('Komut zaten çalıştırıldı.');
        this.removedAt = this.build.removePart(this.part.id).index;
    }

    undo(): void {
        if (this.removedAt === null) throw new Error('Çalıştırılmamış komut geri alınamaz.');
        this.build.addPart(this.part, this.removedAt);
        this.removedAt = null;
    }
}
