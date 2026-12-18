// ============================================================
// [Kalıp: COMMAND — Command (arayüz)]
// ============================================================
// Sistem üzerindeki her düzenleme (parça değiştir, ekle, çıkar) bu arayüzü uygulayan bir nesnedir.
// İşlem, parametreleriyle birlikte nesnede saklandığı için çalıştırılabilir, geçmişte tutulabilir ve
// geri alınabilir. Komutu çalıştıran sınıf (Invoker) hangi işlem olduğunu bilmeden execute/undo çağırır.

export interface BuildCommand {
    // Kullanıcıya ve loglara gösterilecek kısa açıklama (ör. "SSD değişti: A → B")
    readonly description: string;
    execute(): void;
    undo(): void;
}
