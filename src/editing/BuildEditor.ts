import type { BuildCommand } from './BuildCommand';

// ============================================================
// [Kalıp: COMMAND — Invoker]
// ============================================================
// Komutları çalıştırır ve geçmişte tutar. Hangi komutun ne yaptığını bilmez; yalnızca BuildCommand
// arayüzünü (execute/undo) tanır. Bu sayede yeni bir düzenleme türü eklemek bu sınıfı değiştirmez.

export class BuildEditor {
    private readonly history: BuildCommand[] = [];

    // Komutu çalıştırır; yalnızca başarıyla çalışan komut geçmişe yazılır
    run(command: BuildCommand): void {
        command.execute();
        this.history.push(command);
    }

    // Son komutu geri alır ve onu döndürür; geri alınacak bir şey yoksa null döner
    undo(): BuildCommand | null {
        const command = this.history.pop();
        if (!command) return null;
        command.undo();
        return command;
    }

    get canUndo(): boolean {
        return this.history.length > 0;
    }

    // Kullanıcıya gösterilecek işlem geçmişi, eskiden yeniye
    get descriptions(): string[] {
        return this.history.map(command => command.description);
    }
}
