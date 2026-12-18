const pool = require('./proxyPool');
const { request } = require('./tunnel');
const { headers, followSite } = require('./target');

// GET halaman komiku lewat proxy acak dari pool.
//
// Gagal (koneksi error, timeout, HTTP 403/407/429/5xx, atau HTTP 200 yang
// bukan halaman komiku) → proxy dibuang dari cache, coba proxy lain,
// maksimal MAX_ATTEMPTS. HTTP 404 dan sejenisnya tidak diulang: sertifikat
// komiku diverifikasi di ujung tunnel, jadi jawaban itu pasti dari komiku
// sendiri dan proxy lain akan mendapat jawaban yang sama.
// PROXY_SOURCE kosong → langsung tanpa proxy.

const TIMEOUT_MS = 15000;
const MAX_ATTEMPTS = 3;

class UpstreamError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

const isProxyFault = status => status === 403 || status === 407 || status === 429 || status >= 500;

/** 'ok' | 'fault' (coba proxy lain) | UpstreamError (jawaban final komiku). */
function judge(res, isValid) {
    if (res.status >= 200 && res.status < 300) return isValid(res) ? 'ok' : 'fault';
    if (isProxyFault(res.status)) return 'fault';
    if (res.status === 404 || res.status === 410) return new UpstreamError('Tidak ditemukan di komiku', 404);
    return new UpstreamError(`komiku membalas HTTP ${res.status}`, 502);
}

function faultReason(res) {
    return res.status >= 200 && res.status < 300 ? `bukan halaman komiku (HTTP ${res.status})` : `HTTP ${res.status}`;
}

async function getDirect(url, isValid) {
    let res;
    try {
        res = await request(url, { timeoutMs: TIMEOUT_MS, headers: headers() });
    } catch (err) {
        throw new UpstreamError(`Gagal menghubungi komiku (${err.code || err.message})`, 502);
    }
    const verdict = judge(res, isValid);
    if (verdict instanceof UpstreamError) throw verdict;
    if (verdict === 'fault') throw new UpstreamError(`komiku menolak request (${faultReason(res)})`, 502);
    followSite(url, res.url);
    return res;
}

/**
 * GET `url`, redirect diikuti.
 * @param {string} url
 * @param {(res) => boolean} isValid  true kalau body HTTP 2xx memang halaman yang diharapkan
 * @returns {Promise<{status: number, body: string, url: string}>} url = alamat akhir
 */
async function getHtml(url, isValid) {
    if (!pool.enabled()) return getDirect(url, isValid);

    const reasons = [];
    let waited = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        let proxy = pool.pick();
        if (!proxy && !waited) {
            waited = true;
            await pool.waitForProxy();
            proxy = pool.pick();
        }
        if (!proxy) {
            const why = reasons.length
                ? reasons.join(', ')
                : pool.isRefreshing() ? 'pool masih mengecek daftar' : 'tidak ada yang lolos cek';
            throw new UpstreamError(`Belum ada proxy hidup (${why})`, 503);
        }

        let res;
        try {
            res = await request(url, { proxy, timeoutMs: TIMEOUT_MS, headers: headers() });
        } catch (err) {
            pool.remove(proxy);
            reasons.push(err.code || err.message);
            continue;
        }

        const verdict = judge(res, isValid);
        if (verdict === 'fault') {
            pool.remove(proxy);
            reasons.push(faultReason(res));
            continue;
        }
        if (verdict instanceof UpstreamError) throw verdict;
        followSite(url, res.url);
        return res;
    }
    throw new UpstreamError(`Gagal setelah ${MAX_ATTEMPTS} percobaan proxy (${reasons.join(', ')})`, 502);
}

module.exports = { getHtml, UpstreamError };
