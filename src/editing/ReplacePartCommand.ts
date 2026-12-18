import type { Product } from '../types';
import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';

// ============================================================
// [Kalıp: COMMAND — ConcreteCommand]
// ============================================================
// Bir parçayı aynı kategoriden başka bir parçayla değiştirir (ör. 512 GB SSD → 2 TB SSD).
// Geri almak için gereken bilgi (eski parça) komutun içinde saklanır; Receiver bunu tutmaz.

export class ReplacePartCommand implements BuildCommand {
    readonly description: string;
    private executed = false;

    constructor(
        private readonly build: EditableBuild,
        private readonly oldPart: Product,
        private readonly newPart: Product
    ) {
        if (oldPart.category !== newPart.category) {
            throw new Error(`${oldPart.category} parçası yalnızca aynı kategoriden bir parçayla değiştirilebilir (${newPart.category} verildi).`);
        }
        this.description = `${oldPart.category} değişti: ${oldPart.brand} ${oldPart.model} → ${newPart.brand} ${newPart.model}`;
    }

    execute(): void {
        if (this.executed) throw new Error('Komut zaten çalıştırıldı.');
        this.build.replacePart(this.oldPart.id, this.newPart);
        this.executed = true;
    }

    undo(): void {
        if (!this.executed) throw new Error('Çalıştırılmamış komut geri alınamaz.');
        this.build.replacePart(this.newPart.id, this.oldPart);
        this.executed = false;
    }
}
