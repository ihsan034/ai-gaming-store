import { randomUUID } from 'node:crypto';
import type { EditBuildRequest, EditBuildResponse, Product } from '../types';
import type { PricingStrategy } from '../pricing/PricingStrategy';
import type { CompatibilityRule } from '../validation/CompatibilityRule';
import { FullSystemDirector, selectDirector, type BuildDirector } from '../builder/directors';
import { BuildEditor } from './BuildEditor';
import { EditableBuild } from './EditableBuild';
import { EditRequestError, type CommandCreator } from './CommandCreator';
import { ReplaceCommandCreator } from './ReplaceCommandCreator';
import { AddCommandCreator } from './AddCommandCreator';
import { RemoveCommandCreator } from './RemoveCommandCreator';
import { UpgradeCommandCreator } from './UpgradeCommandCreator';

// Kullanılmayan düzenleme oturumu 2 saat sonra silinir; bellekte en fazla bu kadar oturum tutulur
export const EDIT_SESSION_TTL_MS = 2 * 60 * 60 * 1000;
export const MAX_EDIT_SESSIONS = 500;
// Bir sistemde en fazla bu kadar parça olabilir (tek istekle bütün kataloğun fiyatı aratılamasın)
export const MAX_BUILD_PARTS = 15;

export interface EditBuildDeps {
    // Öneri servisiyle AYNI nesne olmalı: canlı fiyat önbelleği ortak kullanılır
    pricing: PricingStrategy;
    validation: CompatibilityRule;
    catalog: readonly Product[];
    // Testlerde zamanı kontrol etmek için
    now?: () => number;
}

// Bir kullanıcının düzenlediği sistem ve geri alma geçmişi
interface EditSession {
    id: string;
    build: EditableBuild;
    editor: BuildEditor;
    budget: number | null;
    // Komple sistem olarak başlayan düzenleme, işlemci çıkarılsa bile komple sistem sayılır (eksik kategori bildirilir)
    startedAsSystem: boolean;
    lastUsedAt: number;
}

// ============================================================
// [Kalıp: COMMAND — Client]
// ============================================================
// Düzenleme isteğini işler: isteğin türüne göre oluşturucuyu (Factory Method) seçer, üretilen komutu
// Invoker'a (BuildEditor) verir. Sonra mevcut fiyat stratejisi, Builder ve doğrulama zinciri yeniden çalışır.
// Yapay zekâdan yeni bir öneri istenmez. Oturumlar bellekte durur; sunucu yeniden başlarsa silinir.
export class EditBuildService {
    private readonly sessions = new Map<string, EditSession>();
    private readonly creators: ReadonlyMap<unknown, CommandCreator>;
    private readonly now: () => number;

    constructor(private readonly deps: EditBuildDeps) {
        this.now = deps.now ?? Date.now;
        // Yeni bir işlem türü = yeni bir CommandCreator alt sınıfı + buraya bir satır
        this.creators = new Map<unknown, CommandCreator>([
            ['replace', new ReplaceCommandCreator(deps.catalog)],
            ['add', new AddCommandCreator(deps.catalog)],
            ['remove', new RemoveCommandCreator(deps.catalog)],
            ['upgrade', new UpgradeCommandCreator(deps.catalog)]
        ]);
    }

    async edit(request: EditBuildRequest): Promise<EditBuildResponse> {
        if (typeof request !== 'object' || request === null) throw new EditRequestError('Düzenleme isteği geçersiz.');

        const session = this.findSession(request.sessionId) ?? this.startSession(request);
        this.apply(session, request);
        // Oturum ancak ilk işlem başarılı olunca saklanır; hatalı istekler belleği doldurmaz
        this.store(session);
        return this.summarize(session);
    }

    private apply(session: EditSession, request: EditBuildRequest): void {
        if (request.action === 'undo') {
            if (!session.editor.undo()) throw new EditRequestError('Geri alınacak bir işlem yok.');
            return;
        }

        const creator = this.creators.get(request.action);
        if (!creator) throw new EditRequestError('Geçersiz işlem: replace, add, remove, upgrade veya undo olmalı.');

        session.editor.run(creator.create(session.build, request));
        // Paketler de parça ekleyebildiği için sınır işlemden sonra denetlenir; aşılırsa işlem geri alınır
        if (session.build.parts.length > MAX_BUILD_PARTS) {
            session.editor.undo();
            throw new EditRequestError(`Bir sistemde en fazla ${MAX_BUILD_PARTS} parça olabilir.`);
        }
    }

    private async summarize(session: EditSession): Promise<EditBuildResponse> {
        const parts = [...session.build.parts];
        // Fiyat beklenirken gelen ikinci bir istek oturumu değiştirebilir; geçmiş de parçalarla aynı anda okunur
        const history = session.editor.descriptions;

        const prices = await this.deps.pricing.getPrices(parts);
        const director: BuildDirector = session.startedAsSystem ? new FullSystemDirector() : selectDirector(parts);
        const build = director.construct(parts, prices);
        const violations = this.deps.validation.validate(build, { budget: session.budget });

        return {
            session_id: session.id,
            product_ids: build.parts.map(p => p.id),
            total_price: build.totalPrice,
            price_overrides: build.priceMap(),
            is_full_system: build.isFullSystem,
            missing_categories: [...build.missingCategories],
            warnings: violations.map(v => v.message),
            history,
            can_undo: history.length > 0
        };
    }

    // --- Oturumlar ---

    private findSession(id: unknown): EditSession | undefined {
        if (typeof id !== 'string') return undefined;
        const session = this.sessions.get(id);
        if (!session) return undefined;
        if (this.now() - session.lastUsedAt > EDIT_SESSION_TTL_MS) {
            this.sessions.delete(id);
            return undefined;
        }
        return session;
    }

    // Oturum yoksa (ilk düzenleme ya da sunucu yeniden başladıysa) ekrandaki parçalardan yeni oturum açılır
    private startSession(request: EditBuildRequest): EditSession {
        const parts = this.readParts(request.partIds);
        const budget = Number(request.budget);
        return {
            id: randomUUID(),
            build: new EditableBuild(parts),
            editor: new BuildEditor(),
            budget: Number.isFinite(budget) && budget > 0 ? budget : null,
            startedAsSystem: selectDirector(parts) instanceof FullSystemDirector,
            lastUsedAt: this.now()
        };
    }

    private readParts(ids: unknown): Product[] {
        if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BUILD_PARTS) {
            throw new EditRequestError(`Düzenlenecek sistemin parçaları (en az 1, en fazla ${MAX_BUILD_PARTS}) gönderilmeli.`);
        }
        return [...new Set(ids)].map(id => {
            const product = this.deps.catalog.find(p => p.id === id);
            if (!product) throw new EditRequestError(`Katalogda ${String(id)} numaralı ürün yok.`);
            return product;
        });
    }

    private store(session: EditSession): void {
        session.lastUsedAt = this.now();
        // Silip yeniden eklemek oturumu sona taşır: Map'in başındaki her zaman en uzun süredir kullanılmayandır
        this.sessions.delete(session.id);
        this.sessions.set(session.id, session);

        for (const [id, { lastUsedAt }] of this.sessions) {
            const expired = this.now() - lastUsedAt > EDIT_SESSION_TTL_MS;
            if (!expired && this.sessions.size <= MAX_EDIT_SESSIONS) break;
            this.sessions.delete(id);
        }
    }
}
