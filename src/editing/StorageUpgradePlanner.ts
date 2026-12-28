import type { Product } from '../types';
import type { EditableBuild } from './EditableBuild';
import { UpgradePlanner } from './UpgradePlanner';
import { specText } from '../validation/specs';

// Yeni SSD en az bu kadar kat büyük olmalı: 500 GB → 512 GB gerçek bir yükseltme değildir
const MIN_CAPACITY_RATIO = 1.5;

// Katalogdaki kapasiteyi GB'a çevirir ("500GB" → 500, "2TB" → 2000)
function capacityGb(ssd: Product): number {
    const match = /^(\d+)\s*(GB|TB)$/i.exec(specText(ssd, 'capacity') ?? '');
    if (!match) return 0;
    return Number(match[1]) * (match[2]!.toUpperCase() === 'TB' ? 1000 : 1);
}

// ============================================================
// [Kalıp: TEMPLATE METHOD — ConcreteClass]
// ============================================================
// Depolama paketi: daha büyük bir SSD. Başka parçaya bağlı olmadığı için yalnızca aday bulma adımını yazar.

export class StorageUpgradePlanner extends UpgradePlanner {
    protected readonly packageName = 'Depolama paketi';

    protected findCandidates(build: EditableBuild): Product[] {
        const current = this.currentPart(build, 'SSD');
        const minimum = current ? capacityGb(current) * MIN_CAPACITY_RATIO : 0;
        return this.catalog.filter(part => part.category === 'SSD' && capacityGb(part) >= minimum);
    }
}
