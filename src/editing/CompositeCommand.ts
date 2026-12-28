import type { BuildCommand } from './BuildCommand';

// ============================================================
// [Kalıp: COMPOSITE — Composite]
// ============================================================
// Birden çok komutu tek komut gibi gösterir (ör. "ekran kartı + güç kaynağı" paketi). Kendisi de
// BuildCommand olduğu için BuildEditor paketi tek komuttan ayırt etmez: paket geçmişte tek satırdır ve
// tek "geri al" ile bütünüyle geri alınır. Çocuklar tek komut (Leaf: ReplacePartCommand, AddPartCommand,
// RemovePartCommand) ya da başka bir paket olabilir.
// Component rolü BuildCommand arayüzüdür. Çocuk listesi yalnızca kurucuda verilir; add/remove
// arayüze konmadı, çünkü tek komutlarda bir anlamı olmazdı.

export class CompositeCommand implements BuildCommand {
    readonly description: string;
    private readonly children: readonly BuildCommand[];
    private executed = false;

    constructor(name: string, children: readonly BuildCommand[]) {
        if (children.length === 0) throw new Error('Paket en az bir komut içermeli.');
        this.children = [...children];
        this.description = `${name} (${children.map(child => child.description).join('; ')})`;
    }

    // Ya hepsi çalışır ya hiçbiri: bir çocuk hata verirse ondan önce çalışanlar geri alınır
    execute(): void {
        if (this.executed) throw new Error('Komut zaten çalıştırıldı.');

        const done: BuildCommand[] = [];
        try {
            for (const child of this.children) {
                child.execute();
                done.push(child);
            }
        } catch (error) {
            for (const child of done.reverse()) child.undo();
            throw error;
        }
        this.executed = true;
    }

    // Ters sıra: sonraki komut öncekinin sonucuna dayanıyor olabilir
    undo(): void {
        if (!this.executed) throw new Error('Çalıştırılmamış komut geri alınamaz.');
        for (const child of [...this.children].reverse()) child.undo();
        this.executed = false;
    }
}
