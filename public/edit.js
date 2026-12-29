// =========================================================
// --- ÖNERİLEN SİSTEMİ DÜZENLEME ---
// =========================================================
// Düğmeler yalnızca istek gönderir. Komutun üretilmesi (Factory Method), çalıştırılması ve geri
// alınması (Command) sunucudadır (src/editing/). script.js'ten sonra yüklenir ve onun değişkenlerini kullanır.

const editBar = document.getElementById('editBar');
const undoBtn = document.getElementById('undoBtn');
const addPartBtn = document.getElementById('addPartBtn');
const editStatus = document.getElementById('editStatus');
const editHistory = document.getElementById('editHistory');
const pickerModal = document.getElementById('pickerModal');
const pickerTitle = document.getElementById('pickerTitle');
const pickerCategory = document.getElementById('pickerCategory');
const pickerList = document.getElementById('pickerList');

// Ekrandaki sistem: { ids, budget, sessionId, missing }. Yeni bir öneri gelince yeni bir nesne olur.
let currentBuild = null;
let isEditing = false;

// Yeni öneri geldiğinde script.js çağırır: eski düzenleme oturumu bırakılır
function startEditing(ids, budget, missingCategories) {
    currentBuild = { ids, budget, sessionId: undefined, missing: missingCategories };
    editBar.style.display = ids.length > 0 ? 'block' : 'none';
    pickerModal.style.display = 'none';
    showHistory([]);
    showEditStatus('');
}

function showEditStatus(text) {
    editStatus.textContent = text;
    editStatus.style.display = text ? 'block' : 'none';
}

function showHistory(history) {
    undoBtn.disabled = history.length === 0;
    editHistory.replaceChildren(...history.map(description => {
        const item = document.createElement('li');
        // Sunucu kategoriyi koduyla yazar ("Case çıkarıldı: ..."); ekranda Türkçe adı gösterilir.
        // Paket açıklamasında birden çok işlem olabilir: "Oyun paketi (GPU değişti: ...; Power değişti: ...)"
        item.textContent = description.replace(/(\w+)(?= (?:değişti|eklendi|çıkarıldı): )/g, code => categoryTranslations[code] || code);
        return item;
    }));
    // Son işlem (geri alınacak olan) görünsün
    editHistory.scrollTop = editHistory.scrollHeight;
}

// edit: { action, partId, newPartId, package } — action dışındakiler işlem türüne göre bulunur
async function sendEdit(edit) {
    if (!currentBuild || isEditing) return;

    const build = currentBuild;
    isEditing = true;
    editBar.classList.add('busy');
    productsGrid.classList.add('busy');
    showEditStatus('Sistem güncelleniyor...');

    try {
        const response = await fetch('/api/edit-build', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // partIds: sunucu oturumu unuttuysa ekrandaki sistemden yeni oturum açabilsin
            body: JSON.stringify({ ...edit, sessionId: build.sessionId, partIds: build.ids, budget: build.budget })
        });
        const data = await response.json();

        // Cevap beklenirken yeni bir öneri geldiyse bu sonuç artık ekrandaki sisteme ait değildir
        if (build !== currentBuild) return;

        if (!response.ok) {
            // Sunucuda geri alınacak işlem kalmamış (ör. oturum silinmiş): ekrandaki geçmiş de geçersizdir
            if (edit.action === 'undo' && response.status === 400) showHistory([]);
            showEditStatus('Hata: ' + data.error);
            return;
        }

        build.sessionId = data.session_id;
        build.ids = data.product_ids;
        build.missing = data.missing_categories;

        // Düzenlenen sistemde parça eksilse bile toplam görünür, kullanıcı değişikliğin etkisini görsün
        renderProducts(data.product_ids, data.total_price, data.price_overrides, true);
        showHistory(data.history);

        const notes = [...data.warnings];
        if (data.missing_categories.length > 0) {
            notes.push('Eksik parça: ' + data.missing_categories.map(c => categoryTranslations[c] || c).join(', ') + '.');
        }
        showEditStatus(notes.length > 0 ? '⚠️ Dikkat: ' + notes.join(' ') : '');
    } catch (error) {
        console.error("Düzenleme hatası:", error);
        if (build === currentBuild) showEditStatus('Sunucuya bağlanılamadı, sistem değişmedi.');
    } finally {
        isEditing = false;
        editBar.classList.remove('busy');
        productsGrid.classList.remove('busy');
    }
}

// --- ÜRÜN SEÇME PENCERESİ ---

// oldPart verilirse "değiştir" (aynı kategori), verilmezse "ekle" (kategori seçilir)
function openPicker(oldPart) {
    if (!currentBuild || isEditing) return;

    pickerTitle.textContent = oldPart ? `${oldPart.brand} ${oldPart.model} yerine` : 'Parça ekle';
    pickerCategory.style.display = oldPart ? 'none' : 'block';

    if (!oldPart) {
        pickerCategory.replaceChildren(...Object.values(categoryTranslations).map(name => new Option(name, name)));
        // Eksik bir parça varsa liste onunla açılır
        const missing = currentBuild.missing[0];
        if (missing) pickerCategory.value = categoryTranslations[missing];
    }

    pickerCategory.onchange = () => fillPicker(oldPart, pickerCategory.value);
    fillPicker(oldPart, oldPart ? oldPart.category : pickerCategory.value);
    pickerModal.style.display = 'flex';
}

function fillPicker(oldPart, category) {
    const options = allProducts
        .filter(p => p.category === category && p.stock > 0 && !currentBuild.ids.includes(p.id))
        .sort((a, b) => a.price - b.price);

    pickerList.replaceChildren(...options.map(product => {
        const button = document.createElement('button');
        button.className = 'picker-item';

        const name = document.createElement('span');
        name.textContent = `${product.brand} ${product.model}`;
        const price = document.createElement('strong');
        price.textContent = `${product.price.toLocaleString('tr-TR')} TL`;
        button.append(name, price);

        button.addEventListener('click', () => {
            pickerModal.style.display = 'none';
            sendEdit(oldPart
                ? { action: 'replace', partId: oldPart.id, newPartId: product.id }
                : { action: 'add', newPartId: product.id });
        });
        return button;
    }));

    if (options.length === 0) pickerList.textContent = 'Bu kategoride seçilebilecek başka ürün yok.';
    pickerList.scrollTop = 0;
}

// --- DÜĞMELER ---

undoBtn.addEventListener('click', () => sendEdit({ action: 'undo' }));
addPartBtn.addEventListener('click', () => openPicker());

// Yükseltme paketleri: hangi parçaların değişeceğine sunucu karar verir
document.getElementById('upgradeActions').addEventListener('click', (e) => {
    const button = e.target.closest('[data-package]');
    if (button) sendEdit({ action: 'upgrade', package: button.dataset.package });
});

productsGrid.addEventListener('click', (e) => {
    const button = e.target.closest('.edit-btn');
    if (!button) return;

    const partId = Number(button.dataset.id);
    if (button.dataset.action === 'remove') {
        sendEdit({ action: 'remove', partId });
    } else {
        const part = allProducts.find(p => p.id === partId);
        if (part) openPicker(part);
    }
});

document.getElementById('closePicker').addEventListener('click', () => { pickerModal.style.display = 'none'; });
pickerModal.addEventListener('click', (e) => {
    if (e.target === pickerModal) pickerModal.style.display = 'none';
});
