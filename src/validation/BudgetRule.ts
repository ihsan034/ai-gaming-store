import type { PCBuild } from '../builder/PCBuild';
import { CompatibilityRule, type ValidationContext, type Violation } from './CompatibilityRule';

export const BUDGET_RULE_NAME = 'BudgetRule';

// Toplam, bütçenin bu oranı kadar üstüne çıkabilir (%3). Canlı fiyatlar kataloğa göre biraz oynadığı için
// "bütçeyi bir lira bile aşma" demek her istekte uyarı üretirdi. Bu oran yalnızca UYARI eşiğidir.
export const BUDGET_TOLERANCE = 0.03;

// Yapay zekâdan düzeltme istemek için ayrı, daha yüksek eşik (%10). Küçük aşımlar düzeltilmez:
// gerçek bir denemede 62.762 TL'lik (%4,6 aşım) sistem, "düzeltilince" 48.327 TL'lik zayıf bir sisteme düşmüştü.
export const CORRECTION_THRESHOLD = 0.10;

// Bütçe + oran = kabul edilen en yüksek toplam (TL'ye yuvarlanır)
export function budgetLimit(budget: number, tolerance: number = BUDGET_TOLERANCE): number {
    return Math.round(budget * (1 + tolerance));
}

// Bu toplamın üstünde yapay zekâdan düzeltme istenir
export function correctionLimit(budget: number): number {
    return budgetLimit(budget, CORRECTION_THRESHOLD);
}

// [Kalıp: CHAIN OF RESPONSIBILITY — Concrete Handler]
// Gerçek (canlı) fiyatlarla hesaplanan toplam, kullanıcının bütçesini ve tolerans payını aşmamalı.
// Bütçe belirtilmediyse denetlenmez.
export class BudgetRule extends CompatibilityRule {
    constructor(private readonly tolerance: number = BUDGET_TOLERANCE) {
        super();
        if (!Number.isFinite(tolerance) || tolerance < 0) {
            throw new RangeError(`Bütçe toleransı 0 veya daha büyük bir sayı olmalı: ${tolerance}`);
        }
    }

    protected check(build: PCBuild, context: ValidationContext): Violation[] {
        if (context.budget === null) return [];

        const limit = budgetLimit(context.budget, this.tolerance);
        if (build.totalPrice <= limit) return [];

        const total = build.totalPrice.toLocaleString('tr-TR');
        const budget = context.budget.toLocaleString('tr-TR');
        const toleranceNote = this.tolerance > 0
            ? ` (%${Math.round(this.tolerance * 100)} tolerans payıyla üst sınır ${limit.toLocaleString('tr-TR')} TL)`
            : '';
        return [{
            rule: BUDGET_RULE_NAME,
            message: `Toplam fiyat ${total} TL, belirtilen bütçe olan ${budget} TL'yi aşıyor${toleranceNote}.`
        }];
    }
}
