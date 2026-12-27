// --- KASA ÇİZİMİ VE KATEGORİ SİMGELERİ ---
// Çizimler temsilîdir, gerçek ürün fotoğrafı değildir. Kategori adları katalogdaki adlarla aynıdır (CPU, GPU...).

const categoryLabels = {
    CPU: 'İşlemci',
    GPU: 'Ekran kartı',
    Motherboard: 'Anakart',
    RAM: 'Bellek',
    Power: 'Güç kaynağı',
    SSD: 'Depolama',
    Case: 'Kasa',
    Cooler: 'Soğutucu'
};

const categoryIcons = {
    CPU: '<rect x="12" y="12" width="20" height="20" rx="2"/><rect x="18" y="18" width="8" height="8"/><path d="M17 12V6m5 6V6m5 6V6M17 38v-6m5 6v-6m5 6v-6M12 17H6m6 5H6m6 5H6m32-10h-6m6 5h-6m6 5h-6"/>',
    GPU: '<path d="M5 9v28M5 12h34v18H5"/><circle cx="16" cy="21" r="5.5"/><circle cx="30" cy="21" r="5.5"/><path d="M11 30v4h14v-4"/>',
    Motherboard: '<rect x="7" y="5" width="30" height="34" rx="2"/><rect x="13" y="10" width="10" height="10"/><path d="M28 10v12M32 10v12M13 27h18M13 32h18"/>',
    RAM: '<path d="M4 14h36v14H4zM8 28v4h12v-4m4 0v4h12v-4"/><path d="M9 18h5v6H9zm10 0h5v6h-5zm10 0h5v6h-5z"/>',
    Power: '<rect x="5" y="10" width="34" height="24" rx="2"/><circle cx="17" cy="22" r="8"/><path d="M17 14v16M9 22h16M30 17h5m-5 5h5m-5 5h5"/>',
    SSD: '<rect x="4" y="15" width="36" height="14" rx="2"/><path d="M9 19h8v6H9zm12 0h8v6h-8zM35 15v14"/>',
    Case: '<rect x="11" y="4" width="22" height="36" rx="2"/><circle cx="22" cy="16" r="6"/><circle cx="22" cy="30" r="4"/>',
    Cooler: '<circle cx="22" cy="22" r="16"/><circle cx="22" cy="22" r="4"/><path d="M22 18c-2-6 1-10 5-11M26 22c6-2 10 1 11 5M22 26c2 6-1 10-5 11M18 22c-6 2-10-1-11-5"/>'
};

function categoryIcon(category) {
    return `<svg class="part-icon" viewBox="0 0 44 44" aria-hidden="true">${categoryIcons[category] || ''}</svg>`;
}

// Yedi kanatlı fan
function drawFan(x, y, r, blade = '#4fb3e8', back = '#10223a') {
    const shape = `M${x} ${y - r * .2}C${x + r * .45} ${y - r * .3} ${x + r * .72} ${y - r * .62} ${x + r * .4} ${y - r * .85}`
        + `C${x + r * .2} ${y - r * .9} ${x + r * .02} ${y - r * .88} ${x - r * .05} ${y - r * .86}`
        + `C${x + r * .2} ${y - r * .6} ${x + r * .05} ${y - r * .4} ${x} ${y - r * .2}`;
    const blades = [0, 1, 2, 3, 4, 5, 6]
        .map(i => `<path d="${shape}" fill="${blade}" transform="rotate(${i * 360 / 7} ${x} ${y})"/>`).join('');
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${back}"/>${blades}`
        + `<circle cx="${x}" cy="${y}" r="${r * .26}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${r * .1}" fill="#ff7a1a"/>`;
}

// Kasayı çizer. filled: sistemde bulunan kategoriler; olmayanların yeri kesik çizgiyle boş gösterilir.
// Her parçanın "outline" sınıflı ana şekli, boş yuvada ve parça seçilince çerçeve olarak kullanılır.
function drawPcCase(filled = [], label = 'Bilgisayar kasası') {
    const part = (category, content) =>
        `<g data-part="${category}" class="${filled.includes(category) ? '' : 'empty'}">${content}</g>`;
    const vents = Array.from({ length: 26 }, (_, row) =>
        [354, 366, 378].map(x => `<circle cx="${x}" cy="${56 + row * 14.4}" r="2.6"/>`).join('')).join('');
    // Aynı sayfada iki kasa olabildiği için renk geçişlerinin adları çakışmasın
    const id = 'c' + Math.random().toString(36).slice(2, 8);

    return `<svg class="pc-case" viewBox="0 0 420 480" role="img" aria-label="${label}">
        <defs>
            <linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#d9e5ee"/></linearGradient>
            <linearGradient id="${id}i" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d3eaf7"/><stop offset="1" stop-color="#a9d3ea"/></linearGradient>
        </defs>
        <ellipse cx="210" cy="466" rx="186" ry="8" fill="#10223a" opacity=".16"/>
        <g data-part="Case">
            <path d="M44 450h56v14H50zM320 450h56l-6 14h-50z" fill="#10223a"/>
            <rect x="20" y="14" width="380" height="438" rx="18" fill="url(#${id}b)" stroke="#a9bccb" stroke-width="2"/>
            <path d="M60 22h70" stroke="#a9bccb" stroke-width="4" stroke-linecap="round"/><circle cx="352" cy="23" r="4" fill="#ff7a1a"/>
            <rect x="36" y="36" width="292" height="400" rx="10" fill="url(#${id}i)" stroke="#8fb0c5" stroke-width="2"/>
            <path d="M342 50v372" stroke="#c0d0dc" stroke-width="2"/><g fill="#a9bccb">${vents}</g>
        </g>
        ${part('Motherboard', `<rect class="outline" x="50" y="50" width="196" height="256" rx="6" fill="#17375a"/><path d="M50 62h18v84H50z" fill="#c3d5e2"/><path d="M80 58h92v14H80zM76 78h14v66H76zM84 186h148v7H84zM84 284h148v7H84zM190 212h34v34h-34z" fill="#54718c"/>`)}
        ${part('CPU', `<rect class="outline" x="98" y="80" width="72" height="72" rx="5" fill="#2f7d5b"/><rect x="108" y="90" width="52" height="52" rx="5" fill="#eef3f7" stroke="#b7c7d3" stroke-width="2"/><path d="M118 108h32M118 117h24M118 126h28" stroke="#7b91a4" stroke-width="4" stroke-linecap="round"/><path d="M101 149h9l-9-9z" fill="#ffd166"/>`)}
        ${part('Cooler', `<rect class="outline" x="90" y="72" width="88" height="88" rx="10" fill="#fff"/>${drawFan(134, 116, 39)}`)}
        ${part('RAM', `<path class="outline" d="M190 68h13v98h-13zM212 68h13v98h-13z" fill="#ff7a1a"/><path d="M190 68h13v12h-13zM212 68h13v12h-13z" fill="#ffc08f"/>`)}
        ${part('SSD', `<rect class="outline" x="84" y="262" width="104" height="16" rx="3" fill="#ffd166"/><path d="M92 266h22v8H92zM120 266h22v8h-22z" fill="#10223a"/>`)}
        ${part('GPU', `<path d="M42 188h8v72h-8z" fill="#7b91a4"/><rect class="outline" x="50" y="186" width="248" height="66" rx="10" fill="#f7fafc"/><path d="M50 240h248v2q0 10-10 10H60q-10 0-10-10z" fill="#4fb3e8"/><path d="M160 196h34v36h-34z" fill="#d9e5ee"/>${drawFan(110, 213, 25)}${drawFan(244, 213, 25)}`)}
        <g data-part="Case"><path d="M36 330h292v96q0 10-10 10H46q-10 0-10-10z" fill="#f3f8fb"/><path d="M36 330h292" stroke="#8fb0c5" stroke-width="2"/></g>
        ${part('Power', `<rect class="outline" x="50" y="344" width="136" height="80" rx="8" fill="#10223a"/>${drawFan(98, 384, 30, '#7fc6ec', '#1f4468')}<path d="M144 364h28v5h-28zM144 376h28v5h-28zM144 388h18v5h-18z" fill="#ff7a1a"/>`)}
        <path d="M120 37h72L92 329H37V280z" fill="#fff" opacity=".13"/>
    </svg>`;
}
