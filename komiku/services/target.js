const fs = require('fs');
const path = require('path');

// Target: komiku.org (SITE_URL, halaman detail dan chapter) dan
// api.komiku.org (LIST_URL, daftar update yang dimuat situs lewat htmx).
//
// Redirect selalu diikuti. Kalau request ke SITE_URL berakhir di domain lain
// (komiku pindah domain), domain baru dipakai untuk request berikutnya dan
// disimpan di cache/site.json.

const trimSlash = url => url.replace(/\/+$/, '');
const CONFIGURED_SITE = trimSlash(process.env.SITE_URL || 'https://komiku.org');
const LIST_URL = trimSlash(process.env.LIST_URL || 'https://api.komiku.org');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const SITE_CACHE_FILE = path.join(__dirname, '..', 'cache', 'site.json');

let siteUrl = CONFIGURED_SITE;
try {
    const cached = JSON.parse(fs.readFileSync(SITE_CACHE_FILE, 'utf8'));
    // Cache hanya berlaku untuk SITE_URL yang sama; SITE_URL baru di .env menang.
    if (cached.from === CONFIGURED_SITE && /^https:\/\//.test(cached.url)) siteUrl = cached.url;
} catch {
    // belum ada cache
}

function site(pathname = '') {
    return `${siteUrl}${pathname}`;
}

function headers() {
    return {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
        Referer: `${siteUrl}/`,
    };
}

/** Halaman komiku asli: <title> berisi "Komiku". Halaman lain (challenge,
 *  halaman blokir) dianggap gagal. */
const isKomikuPage = res => /<title>[^<]*komiku/i.test(res.body);

/** Potongan daftar dari api.komiku.org: berisi kartu `bge`. Halaman yang
 *  sudah lewat batas dibalas 404, bukan 200 kosong. */
const isListFragment = res => res.body.includes('class="bge"');

/** Request ke situs berakhir di domain lain → pakai domain itu seterusnya. */
function followSite(requestedUrl, finalUrl) {
    const from = new URL(requestedUrl).origin;
    const to = new URL(finalUrl).origin;
    if (from !== siteUrl || to === siteUrl || !to.startsWith('https://')) return;
    console.log(`[site] ${siteUrl} redirect ke ${to}`);
    siteUrl = to;
    fs.promises.mkdir(path.dirname(SITE_CACHE_FILE), { recursive: true })
        .then(() => fs.promises.writeFile(SITE_CACHE_FILE, JSON.stringify({ from: CONFIGURED_SITE, url: to }, null, 2)))
        .catch(err => console.warn(`[site] cache gagal ditulis: ${err.message}`));
}

module.exports = { LIST_URL, site, headers, isKomikuPage, isListFragment, followSite };
