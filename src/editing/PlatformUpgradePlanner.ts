import type { Product } from '../types';
import type { EditableBuild } from './EditableBuild';
import { UpgradePlanner } from './UpgradePlanner';
import { specText } from '../validation/specs';
import { isCoolerEnough } from '../validation/CoolerRule';

// Bellek kapasitesi katalogda model adının başında yazar ("32GB (2x16) Vengeance ..." → 32)
function memoryGb(ram: Product): number {
    return Number(/^(\d+)GB/.exec(ram.model)?.[1] ?? 0);
}

// İşlemcinin desteklediği bellek tipleri ("DDR4/DDR5" → iki tip)
function memoryTypes(cpu: Product): string[] {
    return specText(cpu, 'ram_type')?.split('/') ?? [];
}

// ============================================================
// [Kalıp: TEMPLATE METHOD — ConcreteClass]
// ============================================================
// Platform paketi: bir üst sınıftan işlemci ve onunla uyumlu anakart, bellek ve soğutucu.
// Yeni işlemciyle zaten uyumlu olan parçalara dokunulmaz.

export class PlatformUpgradePlanner extends UpgradePlanner {
    protected readonly packageName = 'Platform paketi';

    protected findCandidates(build: EditableBuild): Product[] {
        const tier = this.currentPart(build, 'CPU')?.performance_tier;
        // İşlemci yoksa ya da sınıfı bilinmiyorsa neyin daha iyi olduğu söylenemez
        if (tier === undefined) return [];
        return this.catalog.filter(part => part.category === 'CPU' && (part.performance_tier ?? 0) > tier);
    }

    // Ekran kartsız sistem görüntüsüz kalmamalı ve bağlı parçaların hepsi katalogda bulunmalı
    protected override isSuitable(build: EditableBuild, cpu: Product): boolean {
        const current = this.currentPart(build, 'CPU');
        const usesIntegratedGraphics = !this.currentPart(build, 'GPU') && !!current?.specs.integrated_graphics;
        if (usesIntegratedGraphics && !cpu.specs.integrated_graphics) return false;
        return this.findLinkedParts(build, cpu) !== null;
    }

    protected override linkedParts(build: EditableBuild, cpu: Product): Product[] {
        return this.findLinkedParts(build, cpu) ?? [];
    }

    // Değişmesi gereken parçalar; uyumlu bir parça katalogda yoksa null
    private findLinkedParts(build: EditableBuild, cpu: Product): Product[] | null {
        const boardAndMemory = this.findBoardAndMemory(build, cpu);
        if (!boardAndMemory) return null;

        const cooler = this.currentPart(build, 'Cooler');
        if (!cooler || isCoolerEnough(cooler, cpu)) return boardAndMemory;

        const newCooler = this.cheapest(this.catalog.filter(p => p.category === 'Cooler' && isCoolerEnough(p, cpu)));
        return newCooler ? [...boardAndMemory, newCooler] : null;
    }

    // Anakart ve bellek aynı bellek tipinde olmalı, bu yüzden birlikte seçilir.
    // Sistemde olmayan parça eklenmez: eksik parçayı kullanıcı kendisi seçer.
    private findBoardAndMemory(build: EditableBuild, cpu: Product): Product[] | null {
        const board = this.currentPart(build, 'Motherboard');
        const ram = this.currentPart(build, 'RAM');
        const socket = specText(cpu, 'socket');

        const fits = (part: Product, type: string) =>
            specText(part, 'socket') === socket && specText(part, 'ram_type') === type;

        // Eldeki anakartı, olmazsa eldeki belleği koruyan tip önce denenir
        const keeps = (type: string) => (board && fits(board, type) ? 2 : 0) + (ram && specText(ram, 'ram_type') === type ? 1 : 0);
        const types = memoryTypes(cpu).sort((a, b) => keeps(b) - keeps(a));

        for (const type of types) {
            const changes: (Product | undefined)[] = [];
            if (board && !fits(board, type)) {
                changes.push(this.cheapest(this.catalog.filter(p => p.category === 'Motherboard' && fits(p, type))));
            }
            if (ram && specText(ram, 'ram_type') !== type) {
                // Yeni bellek eskisinden küçük olmamalı
                changes.push(this.cheapest(this.catalog.filter(p =>
                    p.category === 'RAM' && specText(p, 'ram_type') === type && memoryGb(p) >= memoryGb(ram))));
            }
            const found = changes.filter(part => part !== undefined);
            if (found.length === changes.length) return found;
        }
        return null;
    }
}
