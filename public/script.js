// --- HTML ELEMENTLERİNİ SEÇME ---
const requestForm = document.getElementById('requestForm');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const statusBox = document.getElementById('status');
const resultSection = document.getElementById('result');
const resultTitle = document.getElementById('resultTitle');
const resultText = document.getElementById('resultText');
const resultCase = document.getElementById('resultCase');
const scene = document.getElementById('scene');
const productsGrid = document.getElementById('productsGrid');
const totalPriceContainer = document.getElementById('totalPriceContainer');
const totalPriceSpan = document.getElementById('totalPrice');
const budgetNote = document.getElementById('budgetNote');
const addAllBtn = document.getElementById('addAllBtn');

// Backend'den dinamik olarak çekeceğimiz ürün havuzu
let allProducts = [];

// Ekrandaki önerinin ürünleri ve gerçek fiyatları ({ productId: fiyat }) — sepete de bu fiyat yazılır
let currentProductIds = [];
let currentPriceOverrides = {};

// Tam bir sistemde bulunması gereken kategoriler
const requiredCategories = ['CPU', 'GPU', 'Motherboard', 'RAM', 'Power', 'SSD', 'Case', 'Cooler'];

async function loadProducts() {
    try {
        const response = await fetch('/api/products');
        allProducts = await response.json();
    } catch (error) {
        console.error("Ürünler yüklenirken hata oluştu:", error);
    }
}

// Sayfa yüklendiğinde ürünleri yükle ve boş kasayı göster
loadProducts();
document.getElementById('emptyCase').innerHTML = drawPcCase([], 'Parçaların yerleşeceği boş bilgisayar kasası');

// --- GÖNDERME FONKSİYONU ---
// Cevap beklenirken ikinci bir (ücretli) istek gönderilmesin
let isSending = false;

async function handleSend() {
    const text = userInput.value.trim();
    if (!text || isSending) return;

    isSending = true;
    sendBtn.disabled = true;
    resultSection.classList.add('waiting');
    showStatus('Parçalar seçiliyor ve güncel fiyatlar aranıyor. Bu yaklaşık yarım dakika sürebilir.', 'loading');

    try {
        const response = await fetch('/api/recommend-pc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userPrompt: text })
        });

        const data = await response.json();

        if (data.error) {
            showStatus(data.error, 'error');
            return;
        }

        // Sayfa açıldıktan sonra katalog güncellendiyse yeni ürünleri tanımak için listeyi yeniden yükle
        const ids = data.recommended_product_ids || [];
        if (ids.some(id => !allProducts.some(p => p.id === id))) {
            await loadProducts();
        }

        showStatus('');
        // AI mesajındaki markdown (**) işaretleri temizlenir
        resultTitle.innerText = text;
        resultText.innerText = String(data.ai_explanation || '').replace(/\*\*/g, '');
        renderProducts(ids, data.total_price, data.price_overrides || {});
        // Canlı fiyatlar bütçeyi tolerans payından fazla aştıysa sunucu aşım tutarını bildirir
        budgetNote.hidden = !data.budget_excess;
        budgetNote.innerText = data.budget_excess ? `Bütçeni ${data.budget_excess.toLocaleString('tr-TR')} TL aşıyor` : '';

    } catch (error) {
        console.error("Hata:", error);
        showStatus('Sunucuya bağlanılamadı. İnternet bağlantını kontrol edip yeniden dene.', 'error');
    } finally {
        isSending = false;
        sendBtn.disabled = false;
        resultSection.classList.remove('waiting');
    }
}

// İstek kutusunun altındaki durum satırı; boş metin satırı gizler. type: 'loading' veya 'error'
function showStatus(message, type = '') {
    statusBox.innerText = message;
    statusBox.className = `status ${type}`;
    statusBox.hidden = !message;
}

// --- ÖNERİLEN ÜRÜNLERİ DİNAMİK OLARAK BASMA ---
// Kartta gösterilen kısa teknik bilgi
function describeSpecs(product) {
    const specs = product.specs || {};
    const details = {
        CPU: [specs.socket, specs.power, specs.integrated_graphics && 'dahili grafik'],
        GPU: [specs.vram && `${specs.vram} bellek`],
        Motherboard: [specs.socket, specs.ram_type],
        RAM: [specs.ram_type],
        Power: [specs.wattage && `${specs.wattage}W`],
        SSD: [specs.capacity, specs.interface || specs.read_speed],
        Case: [specs.form_factor],
        Cooler: [specs.type]
    }[product.category] || [];
    return details.filter(Boolean).join(', ');
}

// Gerçek piyasa fiyatı varsa onu, yoksa katalog fiyatını kullan
function shownPrice(product) {
    return currentPriceOverrides[product.id] || product.price;
}

// priceOverrides: { productId: gercekFiyat } — gerçek piyasa fiyatları
function renderProducts(productIds, totalPrice, priceOverrides = {}) {
    currentPriceOverrides = priceOverrides;
    const products = productIds.map(id => allProducts.find(p => p.id === id)).filter(Boolean);
    currentProductIds = products.map(p => p.id);

    const categories = [...new Set(products.map(p => p.category))];
    // Dahili grafikli işlemci varsa ekran kartsız sistem de tam sistemdir
    const hasIntegratedGraphics = products.some(p => p.specs?.integrated_graphics);
    const isFullSystem = requiredCategories.every(category =>
        categories.includes(category) || (category === 'GPU' && hasIntegratedGraphics));

    totalPriceContainer.hidden = !isFullSystem;
    if (isFullSystem) totalPriceSpan.innerText = totalPrice.toLocaleString('tr-TR');
    addAllBtn.hidden = products.length < 2;

    scene.hidden = products.length === 0;
    resultCase.innerHTML = drawPcCase(categories, 'Önerilen parçaların kasadaki yeri');
    productsGrid.innerHTML = products.map(product => `
        <li class="product-card" data-category="${product.category}">
            ${categoryIcon(product.category)}
            <div>
                <small>${categoryLabels[product.category] || product.category}</small>
                <h3>${product.brand} ${product.model}</h3>
                <small>${describeSpecs(product)}</small>
            </div>
            <div class="product-foot">
                <span class="price">${shownPrice(product).toLocaleString('tr-TR')} TL</span>
                <button class="buy-btn" type="button" data-id="${product.id}" aria-label="${product.brand} ${product.model} sepete ekle">Ekle</button>
            </div>
        </li>
    `).join('');

    resultSection.hidden = false;
    document.body.classList.add('has-result');
    // Telefonda klavyeyi kapat, sonucu baştan göster
    userInput.blur();
    window.scrollTo({ top: 0 });
}

// --- KARTTAKİ PARÇAYI KASADA GÖSTERME ---
// category boşsa vurgu kaldırılır
function highlightPart(category) {
    const drawing = resultCase.querySelector('.pc-case');
    if (!drawing) return;
    drawing.classList.toggle('focused', Boolean(category));
    drawing.classList.toggle('show-cpu', category === 'CPU');
    drawing.querySelectorAll('[data-part]').forEach(part =>
        part.classList.toggle('on', part.dataset.part === category));
    productsGrid.querySelectorAll('.product-card').forEach(card =>
        card.classList.toggle('selected', card.dataset.category === category));
}

// Fareyle üstüne gelme, klavyeyle gezinme ve telefonda dokunma aynı vurguyu yapar
['mouseover', 'focusin', 'click'].forEach(eventName =>
    productsGrid.addEventListener(eventName, (e) => {
        const card = e.target.closest('.product-card');
        if (card) highlightPart(card.dataset.category);
    }));
productsGrid.addEventListener('mouseleave', () => highlightPart(null));

// --- EVENT LISTENERS ---
requestForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleSend();
});

// Örnek istekler yalnızca kutuyu doldurur; ücretli isteği kullanıcı kendisi gönderir
document.getElementById('examples').addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON') return;
    userInput.value = e.target.innerText;
    userInput.focus();
});

// =========================================================
// --- ÜYELİK VE SEPET SİSTEMİ (LOCAL STORAGE DESTEKLİ) ---
// =========================================================

const loginBtn = document.getElementById('loginBtn');
const loginLabel = document.getElementById('loginLabel');
const welcomeMsg = document.getElementById('welcomeMsg');
const loggedInUserSpan = document.getElementById('loggedInUser');
const cartCountSpan = document.getElementById('cartCount');
const cartBtn = document.getElementById('cartBtn');
const ordersBtn = document.getElementById('ordersBtn');

// Modal Elementleri
const loginModal = document.getElementById('loginModal');
const closeModal = document.getElementById('closeModal');
const authForm = document.getElementById('authForm');
const submitLoginBtn = document.getElementById('submitLoginBtn');
const emailInput = document.getElementById('emailInput');
const passwordInput = document.getElementById('passwordInput');

// Yeni Eklenen Elementler
const nameGroup = document.getElementById('nameGroup');
const nameInput = document.getElementById('nameInput');
const confirmPasswordGroup = document.getElementById('confirmPasswordGroup');
const confirmPasswordInput = document.getElementById('confirmPasswordInput');
const authMessage = document.getElementById('authMessage');

// Sayfa yüklendiğinde tarayıcı hafızasından verileri çek
let currentUser = JSON.parse(localStorage.getItem('user')) || null;
let cart = JSON.parse(localStorage.getItem('cart')) || [];

// Arayüzü hafızadaki verilere göre güncelle
function updateAuthUI() {
    const label = currentUser ? 'Çıkış yap' : 'Giriş yap';
    loginLabel.innerText = label;
    loginBtn.setAttribute('aria-label', label);
    // Telefonda yalnızca simge görünür: çıkış, giriş düğmesiyle karışmasın
    loginBtn.querySelector('path').setAttribute('d', currentUser ? 'M10 4H4v16h6M15 8l4 4-4 4M19 12H9' : 'M4 21c0-4 3.5-7 8-7s8 3 8 7');
    loginBtn.querySelector('circle').style.display = currentUser ? 'none' : '';
    welcomeMsg.hidden = !currentUser;
    ordersBtn.hidden = !currentUser;
    if (currentUser) loggedInUserSpan.innerText = currentUser.name || currentUser.email.split('@')[0];
    cartCountSpan.innerText = cart.length;
}
updateAuthUI();

// Özel Bildirim/Hata Mesajı Yönetimi
function showAuthMessage(msg, type = 'error') {
    if (!authMessage) return;
    authMessage.innerText = msg;
    authMessage.style.display = 'block';
    authMessage.classList.toggle('success', type === 'success');
}

function clearAuthMessage() {
    if (authMessage) {
        authMessage.style.display = 'none';
        authMessage.innerText = '';
    }
}

// Modal Aç / Kapat / Çıkış Yap
let authMode = 'login';

function setAuthMode(mode) {
    authMode = mode;
    const isSignup = mode === 'signup';
    clearAuthMessage();
    document.getElementById('authTitle').innerText = isSignup ? 'Kayıt ol' : 'Giriş yap';
    submitLoginBtn.innerText = isSignup ? 'Kayıt ol' : 'Giriş yap';
    nameGroup.style.display = isSignup ? 'flex' : 'none';
    confirmPasswordGroup.style.display = isSignup ? 'flex' : 'none';
    document.getElementById('authToggleText').innerText = isSignup ? 'Zaten hesabın var mı?' : 'Hesabın yok mu?';
    document.getElementById('toggleAuthBtn').innerText = isSignup ? 'Giriş yap' : 'Kayıt ol';
}

function openLogin(message = '') {
    setAuthMode('login');
    if (message) showAuthMessage(message);
    loginModal.style.display = 'flex';
    emailInput.focus();
}

document.getElementById('toggleAuthBtn').addEventListener('click', () => {
    setAuthMode(authMode === 'login' ? 'signup' : 'login');
});

loginBtn.addEventListener('click', () => {
    if (!currentUser) {
        openLogin();
    } else {
        localStorage.removeItem('user');
        localStorage.removeItem('cart');
        currentUser = null;
        cart = [];
        updateAuthUI();
    }
});

closeModal.addEventListener('click', () => {
    loginModal.style.display = 'none';
    emailInput.value = '';
    passwordInput.value = '';
    if (nameInput) nameInput.value = '';
    if (confirmPasswordInput) confirmPasswordInput.value = '';
    clearAuthMessage();
});

// Form Gönderimi (Giriş Yap veya Kayıt Ol)
authForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = emailInput.value.trim();
    const pass = passwordInput.value.trim();

    clearAuthMessage();

    if (authMode === 'signup') {
        const name = nameInput.value.trim();
        const confirmPass = confirmPasswordInput.value.trim();

        if (!name || !email || !pass || !confirmPass) { showAuthMessage("Lütfen tüm alanları doldur."); return; }
        if (name.length < 3) { showAuthMessage("Ad soyad en az 3 karakter olmalı."); return; }
        if (!email.includes('@')) { showAuthMessage("Lütfen geçerli bir e-posta adresi gir."); return; }
        if (pass.length < 6) { showAuthMessage("Şifren en az 6 karakter olmalı."); return; }
        if (pass !== confirmPass) { showAuthMessage("Şifreler uyuşmuyor."); return; }

        const registeredUsers = JSON.parse(localStorage.getItem('registeredUsers')) || [];
        const userExists = registeredUsers.some(user => user.email.toLowerCase() === email.toLowerCase());

        if (userExists) { showAuthMessage("Bu e-posta adresi zaten kayıtlı."); return; }

        registeredUsers.push({ name, email, password: pass });
        localStorage.setItem('registeredUsers', JSON.stringify(registeredUsers));

        showAuthMessage("Kayıt tamam, giriş ekranı açılıyor...", "success");

        setTimeout(() => {
            setAuthMode('login');
            emailInput.value = email;
            passwordInput.value = '';
            if (nameInput) nameInput.value = '';
            if (confirmPasswordInput) confirmPasswordInput.value = '';
        }, 1500);

    } else {
        if (!email || !pass) { showAuthMessage("Lütfen e-posta ve şifreni gir."); return; }

        const registeredUsers = JSON.parse(localStorage.getItem('registeredUsers')) || [];
        const user = registeredUsers.find(u => u.email.toLowerCase() === email.toLowerCase() && u.password === pass);

        if (user) {
            currentUser = { email: user.email, name: user.name };
            localStorage.setItem('user', JSON.stringify(currentUser));
            loginModal.style.display = 'none';
            emailInput.value = '';
            passwordInput.value = '';
            updateAuthUI();
        } else {
            showAuthMessage("E-posta veya şifre hatalı.");
        }
    }
});

// Ürün Sepete Ekleme
function addToCart(productIds, button) {
    if (!currentUser) {
        openLogin('Sepete eklemek için önce giriş yap.');
        return;
    }

    productIds.forEach(id => {
        const product = allProducts.find(p => p.id === id);
        // Kartta gösterilen fiyat neyse sepete de o fiyat yazılır
        if (product) cart.push({ ...product, price: shownPrice(product) });
    });
    localStorage.setItem('cart', JSON.stringify(cart));
    updateAuthUI();

    const originalText = button.innerText;
    button.innerText = 'Eklendi';
    button.disabled = true;
    setTimeout(() => {
        button.innerText = originalText;
        button.disabled = false;
    }, 1000);
}

productsGrid.addEventListener('click', (e) => {
    if (e.target.classList.contains('buy-btn')) addToCart([Number(e.target.dataset.id)], e.target);
});

addAllBtn.addEventListener('click', () => {
    // Tek tek eklenmiş parçalar ikinci kez eklenmesin
    addToCart(currentProductIds.filter(id => !cart.some(item => item.id === id)), addAllBtn);
});

// Sepet Butonuna Tıklayınca Checkout Sayfasına Git
cartBtn.addEventListener('click', () => {
    if (!currentUser) {
        openLogin('Sepetini görmek için önce giriş yap.');
        return;
    }
    window.location.href = '/cart.html';
});

// --- SİPARİŞ GEÇMİŞİ MODAL VE LİSTELEME MANTIĞI ---
const ordersModal = document.getElementById('ordersModal');
const closeOrdersModal = document.getElementById('closeOrdersModal');
const ordersList = document.getElementById('ordersList');

if (ordersBtn) {
    ordersBtn.addEventListener('click', () => {
        renderOrders();
        ordersModal.style.display = 'flex';
    });
}

if (closeOrdersModal) {
    closeOrdersModal.addEventListener('click', () => {
        ordersModal.style.display = 'none';
    });
}

window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    ordersModal.style.display = 'none';
    loginModal.style.display = 'none';
});

window.addEventListener('click', (e) => {
    if (e.target === ordersModal) ordersModal.style.display = 'none';
    if (e.target === loginModal) loginModal.style.display = 'none';
});

// Kullanıcının yazdığı metni (adres, telefon) HTML'e basmadan önce kaçışla
function escapeHtml(text) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
    return String(text).replace(/[&<>"']/g, m => map[m]);
}

function renderOrders() {
    if (!ordersList || !currentUser) return;

    ordersList.innerHTML = '';
    const orders = JSON.parse(localStorage.getItem('orders')) || [];
    const userOrders = orders.filter(o => o.userEmail === currentUser.email);

    if (userOrders.length === 0) {
        ordersList.innerHTML = '<p class="muted">Henüz siparişin yok.</p>';
        return;
    }

    userOrders.reverse().forEach(order => {
        const orderBox = document.createElement('div');
        orderBox.className = 'order';

        const itemsHtml = order.items.map(item => `
            <div class="order-row">
                <span>${escapeHtml(item.brand)} ${escapeHtml(item.model)}</span>
                <span>${item.price.toLocaleString('tr-TR')} TL</span>
            </div>
        `).join('');

        orderBox.innerHTML = `
            <div class="order-row head">
                <span>${escapeHtml(order.id)}</span>
                <span>${escapeHtml(order.date)} ${escapeHtml(order.time)}</span>
            </div>
            ${itemsHtml}
            <div class="order-row total">
                <span>Toplam</span>
                <span>${order.total.toLocaleString('tr-TR')} TL</span>
            </div>
            <p class="order-address">${escapeHtml(order.phone)}<br>${escapeHtml(order.address)}</p>
        `;
        ordersList.appendChild(orderBox);
    });
}
