import type { Product } from '../types';
import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';

// ============================================================
// [Kalıp: COMMAND — ConcreteCommand]
// ============================================================
// Sisteme bir parça ekler (ör. ekran kartsız sisteme ekran kartı). Geri alınınca parça çıkarılır.
// Eklenen parçanın uyumu ve bütçeye etkisi burada değil, düzenlemeden sonra doğrulama zincirinde denetlenir.

export class AddPartCommand implements BuildCommand {
    readonly description: string;
    private executed = false;

    constructor(
        private readonly build: EditableBuild,
        private readonly part: Product
    ) {
        this.description = `${part.category} eklendi: ${part.brand} ${part.model}`;
    }

    execute(): void {
        if (this.executed) throw new Error('Komut zaten çalıştırıldı.');
        this.build.addPart(this.part);
        this.executed = true;
    }

    undo(): void {
        if (!this.executed) throw new Error('Çalıştırılmamış komut geri alınamaz.');
        this.build.removePart(this.part.id);
        this.executed = false;
    }
}
