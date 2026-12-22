import type { AiRecommendation, Product, RecommendResponse } from './types';
import type { LLMClient } from './ai/LLMClient';
import type { PricingStrategy } from './pricing/PricingStrategy';
import type { CompatibilityRule, Violation } from './validation/CompatibilityRule';
import { BUDGET_RULE_NAME, correctionLimit } from './validation/BudgetRule';
import type { PCBuild } from './builder/PCBuild';
import { selectDirector } from './builder/directors';
import { buildSystemInstruction, buildCorrectionPrompt } from './prompt';
import { getErrorMessage } from './ai/errors';

// Öneri akışında beklenen, kullanıcıya anlatılabilir hata (HTTP durum koduyla birlikte)
export class RecommendationError extends Error {
    constructor(readonly status: number, message: string) {
        super(message);
        this.name = 'RecommendationError';
    }
}

export interface RecommendationDeps {
    // Abstract Factory'den gelen, Decorator'larla sarılmış öneri istemcisi
    recommender: LLMClient;
    // Strategy: fiyat kaynağı
    pricing: PricingStrategy;
    // Chain of Responsibility: doğrulama zincirinin ilk halkası
    validation: CompatibilityRule;
    // Yapay zekâya gösterilen ürünler (piyasada olmayanlar çıkarılmış)
    catalog: Product[];
    // Toplam bütçeyi %10'dan fazla aşarsa yapay zekâdan bir kez düzeltme iste (varsayılan: açık).
    // Her düzeltme ek bir yapay zekâ çağrısı demektir; BUDGET_CORRECTION=off ile kapatılabilir.
    correctOverBudget?: boolean;
}

// Bir önerinin fiyatlanıp kurulmuş ve doğrulanmış hali
interface Assembled {
    build: PCBuild;
    violations: Violation[];
    explanation: string;
}

const isBudgetViolation = (violation: Violation): boolean => violation.rule === BUDGET_RULE_NAME;

// Tüm öneri akışını yönetir. Eskiden tek bir rota işleyicisine gömülü olan fiyatlama, doğrulama ve
// parsing işleri artık kendi sınıflarına devredilir; bu sınıf yalnızca sırayı yönetir.
export class RecommendationService {
    private readonly systemInstruction: string;

    constructor(private readonly deps: RecommendationDeps) {
        this.systemInstruction = buildSystemInstruction(deps.catalog);
    }

    async recommend(userPrompt: string): Promise<RecommendResponse> {
        // 1. AŞAMA: yapay zekâdan ürün önerisi al
        const response = await this.deps.recommender.generate({
            prompt: userPrompt,
            systemInstruction: this.systemInstruction
        });
        const result = this.parseRecommendation(response.text);
        const budget = this.readBudget(result.budget_tl);

        // 2. AŞAMA: fiyat (Strategy), sistemi kur (Builder), doğrula (Chain of Responsibility)
        let final = await this.assemble(result, budget);

        // Seçim katalog fiyatlarıyla yapıldı; canlı fiyatlar toplamı bütçenin %10'dan fazla üstüne taşıdıysa
        // tek bir düzeltme denenir. %3-%10 arası küçük aşımlar yalnızca uyarıyla bırakılır (BudgetRule):
        // gerçek bir denemede 62.762 TL'lik sistem, "düzeltilince" 48.327 TL'lik zayıf bir sisteme düşmüştü.
        if (budget !== null && this.deps.correctOverBudget !== false && final.build.totalPrice > correctionLimit(budget)) {
            final = await this.tryCorrection(userPrompt, budget, final) ?? final;
        }

        if (final.violations.length > 0) {
            console.warn(`⚠️ Doğrulama uyarıları: ${final.violations.map(v => v.message).join(' | ')}`);
        }

        const { build } = final;
        return {
            recommended_product_ids: build.parts.map(p => p.id),
            total_price: build.totalPrice,
            ai_explanation: final.explanation,
            price_overrides: build.priceMap(),
            is_full_system: build.isFullSystem,
            missing_categories: [...build.missingCategories],
            warnings: final.violations.map(v => v.message),
            budget_tl: budget
        };
    }

    private async assemble(result: AiRecommendation, budget: number | null): Promise<Assembled> {
        const recommendedIds: unknown[] = Array.isArray(result.recommended_product_ids)
            ? result.recommended_product_ids
            : [];
        const explanation = typeof result.ai_explanation === 'string' && result.ai_explanation
            ? result.ai_explanation
            : "Sisteminiz başarıyla oluşturuldu.";

        // Ürün ID'lerini kataloğa göre doğrula; Builder tekrar edenleri zaten atar
        const selected: Product[] = [];
        for (const id of recommendedIds) {
            const product = this.deps.catalog.find(p => p.id === Number(id));
            if (product) selected.push(product);
            else console.warn(`⚠️ Geçersiz ürün ID'si önerildi: ${id}`);
        }

        // Sadece önerilen ürünler için fiyat (Strategy)
        const prices = await this.deps.pricing.getPrices(selected);

        // Builder: seçilen parçalar ve fiyatlardan sistemi kur
        const build = selectDirector(selected).construct(selected, prices);

        // Chain of Responsibility: uyumluluk ve bütçe kuralları
        return { build, violations: this.deps.validation.validate(build, { budget }), explanation };
    }

    // Yapay zekâya güncel fiyatları gösterip sistemi bütçeye göre yeniden düzenlemesini ister (yalnızca bir kez).
    // Düzeltme daha kötüyse ya da başarısız olursa null döner ve ilk öneri uyarılarıyla birlikte korunur.
    private async tryCorrection(userPrompt: string, budget: number, first: Assembled): Promise<Assembled | null> {
        try {
            console.log(`🔧 Toplam ${first.build.totalPrice} TL, bütçe ${budget} TL: yapay zekâdan düzeltme isteniyor...`);
            const response = await this.deps.recommender.generate({
                prompt: buildCorrectionPrompt({
                    userPrompt,
                    budget,
                    total: first.build.totalPrice,
                    parts: first.build.parts,
                    prices: first.build.priceMap()
                }),
                systemInstruction: this.systemInstruction
            });
            const corrected = await this.assemble(this.parseRecommendation(response.text), budget);

            if (!this.isImprovement(first, corrected)) {
                console.log(`🔧 Düzeltme işe yaramadı (${corrected.build.totalPrice} TL), ilk öneri korunuyor.`);
                return null;
            }
            console.log(`🔧 Düzeltme uygulandı: ${first.build.totalPrice} TL → ${corrected.build.totalPrice} TL`);
            return corrected;
        } catch (error) {
            console.warn("⚠️ Bütçe düzeltmesi başarısız, ilk öneri korunuyor:", getErrorMessage(error));
            return null;
        }
    }

    // Düzeltme ancak daha ucuzsa, kategori eksiltmiyorsa ve yeni uyumluluk sorunu eklemiyorsa kabul edilir
    private isImprovement(first: Assembled, corrected: Assembled): boolean {
        const categories = (assembled: Assembled) => new Set(assembled.build.parts.map(p => p.category));
        const otherViolations = (assembled: Assembled) => assembled.violations.filter(v => !isBudgetViolation(v)).length;
        const correctedCategories = categories(corrected);

        return corrected.build.totalPrice < first.build.totalPrice
            && [...categories(first)].every(category => correctedCategories.has(category))
            && otherViolations(corrected) <= otherViolations(first);
    }

    private parseRecommendation(rawText: string): AiRecommendation {
        let text = rawText.trim();
        if (text.startsWith("```")) {
            text = text.replace(/^```json\s*/i, "").replace(/```$/, "").trim();
        }

        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch (parseError) {
            console.error("JSON Parse Hatası:", parseError, "Ham metin:", text);
            throw new RecommendationError(500, "Yapay zeka geçersiz JSON döndü. Lütfen tekrar deneyin.");
        }

        if (!parsed || typeof parsed !== 'object') {
            throw new RecommendationError(500, "Geçersiz yanıt formatı alındı.");
        }
        return parsed as AiRecommendation;
    }

    // Bütçe pozitif bir sayı değilse (null, yazı, 0...) bütçe kontrolü yapılmaz
    private readBudget(value: unknown): number | null {
        const budget = Number(value);
        return value !== null && value !== undefined && Number.isFinite(budget) && budget > 0 ? budget : null;
    }
}
