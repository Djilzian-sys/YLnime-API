const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { request } = require('./tunnel');
const { site, headers, isKomikuPage, followSite } = require('./target');

// Pool proxy yang hidup.
//
// server start
//    ├─ baca cache/proxies.json → masuk memori
//    └─ putaran pool (langsung, lalu setiap 30 menit)
//         1. download daftar dari PROXY_SOURCE (boleh beberapa URL, pisah koma)
//         2. buang yang sudah ada di cache (tidak dicek ulang)
//         3. cek sisanya, 50 sekaligus, timeout 12 detik per proxy:
//              GET beranda komiku lewat proxy itu, lolos kalau HTTP 200 DAN
//              <title> berisi "Komiku"
//         4. yang lolos langsung ditulis ke cache/proxies.json
//
// Proxy yang gagal saat dipakai dibuang lewat remove(); kalau hidup lagi,
// putaran berikutnya memasukkannya kembali.

const REFRESH_INTERVAL_MS = 30 * 60 * 1000;
const CHECK_CONCURRENCY = 50;
const CHECK_TIMEOUT_MS = 12000;
const WAIT_FOR_PROXY_MS = 20000;
// Cache kosong di antara putaran: request boleh memicu putaran lebih awal,
// tapi paling sering sekali per jeda ini.
const EARLY_ROUND_GAP_MS = 5 * 60 * 1000;
const LIST_TIMEOUT_MS = 30000;
const CACHE_FILE = path.join(__dirname, '..', 'cache', 'proxies.json');

const live = new Map(); // key → proxy
const waiters = new Set();
let refreshing = null;
let lastRoundEnd = 0;
let writeChain = Promise.resolve();

/** `https://host:port`, `http://user:pass@host:port` atau `host:port`
 *  (= http). socks4/socks5 dan baris lain → null. */
function parseProxy(line) {
    const text = String(line || '').trim();
    if (!text || text.startsWith('#')) return null;
    let url;
    try {
        url = new URL(text.includes('://') ? text : `http://${text}`);
    } catch {
        return null;
    }
    const scheme = url.protocol.slice(0, -1);
    if (scheme !== 'http' && scheme !== 'https') return null;
    if (!url.hostname) return null;
    const port = Number(url.port) || (scheme === 'https' ? 443 : 80);
    const auth = url.username ? `${url.username}${url.password ? `:${url.password}` : ''}@` : '';
    return {
        scheme,
        host: url.hostname.replace(/^\[|\]$/g, ''),
        port,
        user: decodeURIComponent(url.username),
        pass: decodeURIComponent(url.password),
        key: `${scheme}://${url.hostname}:${port}`,
        href: `${scheme}://${auth}${url.hostname}:${port}`,
    };
}

function sourceUrls() {
    return String(process.env.PROXY_SOURCE || '').split(/[\s,]+/).filter(Boolean);
}

/** PROXY_SOURCE diisi: semua request wajib lewat proxy. */
function enabled() {
    return sourceUrls().length > 0;
}

function load() {
    try {
        const list = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
        for (const entry of Array.isArray(list) ? list : []) {
            const proxy = parseProxy(entry);
            if (proxy) live.set(proxy.key, proxy);
        }
    } catch (err) {
        if (err.code !== 'ENOENT') console.warn(`[proxy] cache tidak terbaca: ${err.message}`);
    }
}

/** Tulis isi pool saat ini ke cache (berurutan, lewat file sementara). */
function save() {
    const snapshot = JSON.stringify([...live.values()].map(proxy => proxy.href), null, 2);
    writeChain = writeChain
        .then(async () => {
            await fs.promises.mkdir(path.dirname(CACHE_FILE), { recursive: true });
            // Per proses: beberapa instance (PM2 cluster, dev + prod) bisa
            // menulis bersamaan tanpa saling menimpa file sementara.
            const tmp = `${CACHE_FILE}.${process.pid}.tmp`;
            await fs.promises.writeFile(tmp, snapshot);
            await fs.promises.rename(tmp, CACHE_FILE);
        })
        .catch(err => console.warn(`[proxy] cache gagal ditulis: ${err.message}`));
    return writeChain;
}

function wakeWaiters() {
    for (const done of [...waiters]) done();
}

async function check(proxy) {
    const url = site('/');
    try {
        const res = await request(url, { proxy, timeoutMs: CHECK_TIMEOUT_MS, headers: headers() });
        if (res.status !== 200 || !isKomikuPage(res)) return false;
        followSite(url, res.url);
        return true;
    } catch {
        return false;
    }
}

async function fetchList(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
}

async function runRound() {
    const started = Date.now();
    const candidates = new Map();
    for (const url of sourceUrls()) {
        try {
            for (const line of (await fetchList(url)).split(/\r?\n/)) {
                const proxy = parseProxy(line);
                if (proxy && !live.has(proxy.key)) candidates.set(proxy.key, proxy);
            }
        } catch (err) {
            console.warn(`[proxy] daftar ${url} gagal diunduh: ${err.message}`);
        }
    }

    const queue = [...candidates.values()];
    let next = 0;
    let passed = 0;
    const worker = async () => {
        while (next < queue.length) {
            const proxy = queue[next++];
            if (await check(proxy)) {
                passed += 1;
                live.set(proxy.key, proxy);
                save();
                wakeWaiters();
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, queue.length) }, worker));
    const seconds = Math.round((Date.now() - started) / 1000);
    console.log(`[proxy] putaran selesai: ${passed} lolos dari ${queue.length} dicek, cache ${live.size} proxy (${seconds} detik)`);
}

/** Satu putaran pool; dipanggil saat putaran masih jalan → putaran yang sama. */
function refresh() {
    if (!enabled()) return Promise.resolve();
    if (!refreshing) {
        refreshing = runRound()
            .catch(err => console.warn(`[proxy] putaran gagal: ${err.message}`))
            .finally(() => {
                refreshing = null;
                lastRoundEnd = Date.now();
                wakeWaiters();
            });
    }
    return refreshing;
}

/** Proxy acak dari cache, atau null kalau cache kosong. */
function pick() {
    if (!live.size) return null;
    const list = [...live.values()];
    return list[crypto.randomInt(list.length)];
}

/** Gagal saat dipakai: keluar dari cache (file ikut diperbarui). */
function remove(proxy) {
    if (proxy && live.delete(proxy.key)) save();
}

/** Cache kosong: tunggu (paling lama `ms`) sampai pool menemukan proxy.
 *  Tidak ada putaran berjalan → selesai langsung (atau mulai putaran baru
 *  kalau putaran terakhir sudah lewat EARLY_ROUND_GAP_MS). */
function waitForProxy(ms = WAIT_FOR_PROXY_MS) {
    if (live.size) return Promise.resolve(true);
    if (!refreshing && Date.now() - lastRoundEnd >= EARLY_ROUND_GAP_MS) refresh();
    if (!refreshing) return Promise.resolve(false);
    return new Promise(resolve => {
        const done = () => {
            clearTimeout(timeout);
            waiters.delete(done);
            resolve(live.size > 0);
        };
        const timeout = setTimeout(done, ms);
        waiters.add(done);
    });
}

function start() {
    load();
    if (!enabled()) {
        console.log('[proxy] PROXY_SOURCE kosong: request langsung tanpa proxy');
        return;
    }
    console.log(`[proxy] ${live.size} proxy dari cache`);
    refresh();
    setInterval(refresh, REFRESH_INTERVAL_MS).unref();
}

module.exports = {
    start,
    refresh,
    pick,
    remove,
    waitForProxy,
    enabled,
    size: () => live.size,
    isRefreshing: () => Boolean(refreshing),
    parseProxy,
};
