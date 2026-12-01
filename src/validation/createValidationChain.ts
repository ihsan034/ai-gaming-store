import type { CompatibilityRule } from './CompatibilityRule';
import { SocketMatchRule } from './SocketMatchRule';
import { MemoryTypeRule } from './MemoryTypeRule';
import { PsuWattageRule } from './PsuWattageRule';
import { CoolerRule } from './CoolerRule';
import { BudgetRule, BUDGET_TOLERANCE } from './BudgetRule';

// Zinciri kurar ve ilk halkayı döndürür. Yeni kural = yeni halka: tek satır eklemek yeter.
export function createValidationChain(budgetTolerance: number = BUDGET_TOLERANCE): CompatibilityRule {
    const first = new SocketMatchRule();
    first
        .setNext(new MemoryTypeRule())
        .setNext(new PsuWattageRule())
        .setNext(new CoolerRule())
        .setNext(new BudgetRule(budgetTolerance));
    return first;
}
