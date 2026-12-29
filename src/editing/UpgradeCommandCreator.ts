import type { Product } from '../types';
import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';
import { CommandCreator, EditRequestError, type EditRequest } from './CommandCreator';
import { CompositeCommand } from './CompositeCommand';
import type { UpgradePlanner } from './UpgradePlanner';
import { GamingUpgradePlanner } from './GamingUpgradePlanner';
import { PlatformUpgradePlanner } from './PlatformUpgradePlanner';
import { StorageUpgradePlanner } from './StorageUpgradePlanner';

// ============================================================
// [Kalıp: FACTORY METHOD — ConcreteCreator]
// ============================================================
// "Paketle yükselt" isteğinden (package: gaming | platform | storage | full) bir paket komutu üretir.
// Parçaları ilgili UpgradePlanner (Template Method) seçer. Tam paket, oyun ve depolama paketlerini
// içine alan bir pakettir (Composite içinde Composite).

export class UpgradeCommandCreator extends CommandCreator {
    // Paket adı → içindeki hazırlayıcılar. Yeni paket = yeni UpgradePlanner alt sınıfı + buraya bir satır
    private readonly packages: ReadonlyMap<unknown, readonly UpgradePlanner[]>;

    constructor(catalog: readonly Product[]) {
        super(catalog);
        const gaming = new GamingUpgradePlanner(catalog);
        const storage = new StorageUpgradePlanner(catalog);
        this.packages = new Map<unknown, readonly UpgradePlanner[]>([
            ['gaming', [gaming]],
            ['platform', [new PlatformUpgradePlanner(catalog)]],
            ['storage', [storage]],
            ['full', [gaming, storage]]
        ]);
    }

    protected createCommand(build: EditableBuild, request: EditRequest): BuildCommand {
        const planners = this.packages.get(request.package);
        if (!planners) throw new EditRequestError('Geçersiz paket: gaming, platform, storage veya full olmalı.');

        const commands = planners.map(planner => planner.plan(build)).filter(command => command !== null);
        const [first] = commands;
        if (!first) throw new EditRequestError('Bu sistem için katalogda daha iyi ve uyumlu bir parça bulunamadı.');

        // Tam pakette biri bulunamazsa (ör. SSD zaten en büyüğü) yalnızca diğeri uygulanır
        return commands.length === 1 ? first : new CompositeCommand('Tam paket', commands);
    }
}
