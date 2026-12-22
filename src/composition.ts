import { products } from './products';
import { createProviderFromEnv } from './ai/createProviderFromEnv';
import type { AIProviderFactory } from './ai/AIProviderFactory';
import { CatalogPricing } from './pricing/CatalogPricing';
import { LivePricing } from './pricing/LivePricing';
import type { PricingStrategy } from './pricing/PricingStrategy';
import { createValidationChain } from './validation/createValidationChain';
import { RecommendationService } from './RecommendationService';
import { EditBuildService } from './editing/EditBuildService';

// Strategy'nin çalışma zamanında seçildiği yer:
//   PRICING_MODE=live (varsayılan) → Google aramasıyla canlı fiyat
//   PRICING_MODE=catalog           → kataloğa yazılı fiyat (hızlı ve ücretsiz)
export function createPricingStrategy(env: NodeJS.ProcessEnv, provider: AIProviderFactory): PricingStrategy {
    const mode = (env.PRICING_MODE ?? 'live').toLowerCase();

    if (mode === 'catalog') return new CatalogPricing();
    if (mode === 'live') return new LivePricing(provider.createPriceSearchClient());

    throw new Error(`Bilinmeyen PRICING_MODE değeri: "${mode}" (live veya catalog olmalı).`);
}

// Tüm parçaların birbirine bağlandığı tek yer (composition root)
export function createServices(env: NodeJS.ProcessEnv = process.env): {
    recommendation: RecommendationService;
    editing: EditBuildService;
} {
    const provider = createProviderFromEnv(env);
    // İki servis aynı nesneleri paylaşır: önerinin bulduğu canlı fiyat düzenlemede yeniden aranmaz
    const pricing = createPricingStrategy(env, provider);
    const validation = createValidationChain();
    // Yapay zekâya ve düzenlemeye sadece piyasada bulunan ürünler açıktır (stok 0 = artık satılmıyor)
    const catalog = products.filter(p => p.stock > 0);

    const recommendation = new RecommendationService({
        recommender: provider.createRecommendationClient(),
        pricing,
        validation,
        catalog,
        // BUDGET_CORRECTION=off: bütçe %10'dan fazla aşılınca ek yapay zekâ çağrısı (düzeltme) yapılmaz, yalnızca uyarı verilir
        correctOverBudget: (env.BUDGET_CORRECTION ?? 'on').toLowerCase() !== 'off'
    });

    return { recommendation, editing: new EditBuildService({ pricing, validation, catalog }) };
}
