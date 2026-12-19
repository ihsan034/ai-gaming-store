import type { Product } from '../types';

// ============================================================
// [Kalıp: COMMAND — Receiver]
// ============================================================
// Kullanıcının düzenlediği parça listesi. İşi asıl yapan nesnedir: parça değiştirmeyi, eklemeyi ve
// çıkarmayı bilir, ama hangi komutun çağırdığını ve geri alma geçmişini bilmez.
// Fiyat, tam sistem ve uyumluluk burada hesaplanmaz; liste her değişiklikten sonra mevcut
// PricingStrategy, Builder ve doğrulama zincirine verilir.

export class EditableBuild {
    private readonly items: Product[];

    constructor(parts: readonly Product[]) {
        this.items = [...parts];
    }

    // Dışarıya kopya verilir: liste yalnızca aşağıdaki metotlarla değişebilsin
    get parts(): readonly Product[] {
        return [...this.items];
    }

    has(productId: number): boolean {
        return this.items.some(p => p.id === productId);
    }

    // Parçayı aynı sırada yenisiyle değiştirir ve çıkan parçayı döndürür
    replacePart(oldId: number, newPart: Product): Product {
        const index = this.items.findIndex(p => p.id === oldId);
        if (index === -1) throw new Error(`Sistemde ${oldId} numaralı parça yok.`);
        if (oldId !== newPart.id && this.has(newPart.id)) {
            throw new Error(`${newPart.id} numaralı parça zaten sistemde.`);
        }

        const removed = this.items[index]!;
        this.items[index] = newPart;
        return removed;
    }

    // Parçayı verilen sıraya (verilmezse sona) ekler
    addPart(part: Product, index: number = this.items.length): void {
        if (this.has(part.id)) throw new Error(`${part.id} numaralı parça zaten sistemde.`);
        if (!Number.isInteger(index) || index < 0 || index > this.items.length) {
            throw new RangeError(`Geçersiz sıra: ${index}`);
        }
        this.items.splice(index, 0, part);
    }

    // Parçayı çıkarır; geri alınırken aynı yere konabilmesi için sırasını da döndürür
    removePart(productId: number): { part: Product; index: number } {
        const index = this.items.findIndex(p => p.id === productId);
        if (index === -1) throw new Error(`Sistemde ${productId} numaralı parça yok.`);
        const [part] = this.items.splice(index, 1);
        return { part: part!, index };
    }
}
