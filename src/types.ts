// ============================================================
// ORTAK TİPLER
// ============================================================

export type Category = 'CPU' | 'GPU' | 'Motherboard' | 'RAM' | 'Power' | 'SSD' | 'Case' | 'Cooler';

export interface Product {
    id: number;
    category: Category;
    brand: string;
    model: string;
    price: number;
    stock: number;
    // Aynı kategori içinde kaba performans sınıfı (büyük olan hızlı); işlemci ve ekran kartlarında var
    performance_tier?: number;
    specs: Record<string, string | number>;
}

// --- /api/recommend-pc ---

export interface RecommendRequest {
    userPrompt?: string;
}

export interface RecommendResponse {
    recommended_product_ids: number[];
    total_price: number;
    ai_explanation: string;
    price_overrides: Record<number, number>;
    // PCBuild'den (Builder kalıbı) gelir: arayüz artık Türkçe kategori adı eşleştirmesi yapmaz
    is_full_system: boolean;
    missing_categories: Category[];
    // Doğrulama zincirinin (Chain of Responsibility) bulduğu uyumsuzluk ve bütçe uyarıları
    warnings: string[];
    // Yapay zekânın istekten okuduğu bütçe (yoksa null); sistem düzenlenirken bütçe kuralı için geri gönderilir
    budget_tl: number | null;
}

// --- /api/edit-build ---

// Dışarıdan geldiği için alanların tipine güvenilmez; EditBuildService ve CommandCreator'lar denetler
export interface EditBuildRequest {
    // İlk düzenlemede boş; sonraki isteklerde yanıttaki session_id
    sessionId?: unknown;
    // Ekrandaki sistemin parçaları: oturum yoksa bunlardan yeni oturum açılır
    partIds?: unknown;
    budget?: unknown;
    // replace (partId, newPartId) | add (newPartId) | remove (partId) | upgrade (package) | undo
    action?: unknown;
    partId?: unknown;
    newPartId?: unknown;
    // gaming | platform | storage | full
    package?: unknown;
}

export interface EditBuildResponse {
    session_id: string;
    product_ids: number[];
    total_price: number;
    price_overrides: Record<number, number>;
    is_full_system: boolean;
    missing_categories: Category[];
    warnings: string[];
    // Yapılan işlemlerin açıklamaları, eskiden yeniye
    history: string[];
    can_undo: boolean;
}

export interface ErrorResponse {
    error: string;
}

// Gemini'den beklediğimiz JSON (alanlar eksik veya yanlış tipte gelebilir)
export interface AiRecommendation {
    recommended_product_ids?: unknown;
    total_price?: unknown;
    ai_explanation?: unknown;
    budget_tl?: unknown;
}
