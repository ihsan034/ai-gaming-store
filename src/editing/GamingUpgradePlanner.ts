import type { Product } from '../types';
import type { EditableBuild } from './EditableBuild';
import { UpgradePlanner } from './UpgradePlanner';
import { specNumber } from '../validation/specs';

// Ekran kartsız sistem en alt sınıf sayılır: eklenecek kart en alt sınıftaki karttan iyi olur
const NO_GPU_TIER = 1;

// ============================================================
// [Kalıp: TEMPLATE METHOD — ConcreteClass]
// ============================================================
// Oyun paketi: bir üst performans sınıfından ekran kartı ve gerekiyorsa ona yetecek güç kaynağı.

export class GamingUpgradePlanner extends UpgradePlanner {
    protected readonly packageName = 'Oyun paketi';

    protected findCandidates(build: EditableBuild): Product[] {
        const current = this.currentPart(build, 'GPU');
        const tier = current ? current.performance_tier : NO_GPU_TIER;
        // Sınıfı bilinmeyen kart karşılaştırılamaz: yanlışlıkla daha yavaş bir kart önermektense öneri verilmez
        if (tier === undefined) return [];
        return this.catalog.filter(part => part.category === 'GPU' && (part.performance_tier ?? 0) > tier);
    }

    // Ekran belleği azalmamalı; sistemde güç kaynağı varsa ona yetecek bir güç kaynağı bulunabilmeli
    protected override isSuitable(build: EditableBuild, gpu: Product): boolean {
        const current = this.currentPart(build, 'GPU');
        if (current && (specNumber(gpu, 'vram') ?? 0) < (specNumber(current, 'vram') ?? 0)) return false;
        return !this.needsNewPsu(build, gpu) || this.psuFor(gpu) !== undefined;
    }

    protected override linkedParts(build: EditableBuild, gpu: Product): Product[] {
        if (!this.needsNewPsu(build, gpu)) return [];
        const psu = this.psuFor(gpu);
        return psu ? [psu] : [];
    }

    // Tek parça isteyen kullanıcının listesine güç kaynağı eklenmez; yalnızca var olan yetersizse değişir
    private needsNewPsu(build: EditableBuild, gpu: Product): boolean {
        const psu = this.currentPart(build, 'Power');
        return psu !== undefined && !this.isEnough(psu, gpu);
    }

    private psuFor(gpu: Product): Product | undefined {
        return this.cheapest(this.catalog.filter(part => part.category === 'Power' && this.isEnough(part, gpu)));
    }

    // PsuWattageRule ile aynı ölçü: güç, kartın önerilen değerinden düşük olmamalı
    private isEnough(psu: Product, gpu: Product): boolean {
        return (specNumber(psu, 'wattage') ?? 0) >= (specNumber(gpu, 'power_recommendation') ?? 0);
    }
}
