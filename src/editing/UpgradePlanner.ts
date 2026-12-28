import type { Category, Product } from '../types';
import type { BuildCommand } from './BuildCommand';
import type { EditableBuild } from './EditableBuild';
import { CompositeCommand } from './CompositeCommand';
import { AddPartCommand } from './AddPartCommand';
import { ReplacePartCommand } from './ReplacePartCommand';

// ============================================================
// [Kalıp: TEMPLATE METHOD — AbstractClass]
// ============================================================
// Bir yükseltme paketini hazırlar. Adımların sırası her pakette aynıdır ve yalnızca burada, plan()
// içinde yazılıdır: adayları bul → uymayanları ele → en uygununu seç → bağlı parçaları ekle → komutu oluştur.
// Alt sınıflar yalnızca kendilerine özgü adımları yazar; sırayı değiştiremez, bir adımı atlayamaz.
// Parçaları yapay zekâ değil, katalogdaki bilgilere göre bu kod seçer.

export abstract class UpgradePlanner {
    // Paketin kullanıcıya gösterilen adı (ör. "Oyun paketi")
    protected abstract readonly packageName: string;

    constructor(protected readonly catalog: readonly Product[]) {}

    // [Kalıp: TEMPLATE METHOD — template method]
    // Komut yalnızca hazırlanır, çalıştırılmaz. Daha iyi bir parça yoksa null döner.
    plan(build: EditableBuild): BuildCommand | null {
        const candidates = this.findCandidates(build);
        const suitable = candidates.filter(part => !build.has(part.id) && this.isSuitable(build, part));
        const choice = this.chooseBest(suitable);
        if (!choice) return null;

        const parts = [choice, ...this.linkedParts(build, choice)];
        return new CompositeCommand(this.packageName, parts.map(part => this.commandFor(build, part)));
    }

    // --- Alt sınıfların yazmak zorunda olduğu adım ---

    // Sistemdeki parçadan daha iyi olan katalog ürünleri
    protected abstract findCandidates(build: EditableBuild): Product[];

    // --- Kancalar (hook): varsayılanı uygun değilse alt sınıf değiştirir ---

    // Aday bu sistemde kullanılabilir mi?
    protected isSuitable(_build: EditableBuild, _candidate: Product): boolean {
        return true;
    }

    // Bir üst seviyeye en ucuz geçiş; kullanıcı düğmeye yeniden basarak daha da yükseltebilir
    protected chooseBest(candidates: readonly Product[]): Product | undefined {
        return this.cheapest(candidates);
    }

    // Seçilen parça yüzünden değişmesi gereken diğer parçalar
    protected linkedParts(_build: EditableBuild, _choice: Product): Product[] {
        return [];
    }

    // --- Ortak yardımcılar ---

    protected currentPart(build: EditableBuild, category: Category): Product | undefined {
        return build.parts.find(part => part.category === category);
    }

    protected cheapest(parts: readonly Product[]): Product | undefined {
        return [...parts].sort((a, b) => a.price - b.price)[0];
    }

    // Sistemde aynı kategoriden parça varsa değiştirir, yoksa ekler
    private commandFor(build: EditableBuild, part: Product): BuildCommand {
        const current = this.currentPart(build, part.category);
        return current ? new ReplacePartCommand(build, current, part) : new AddPartCommand(build, part);
    }
}
