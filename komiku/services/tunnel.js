const net = require('net');
const tls = require('tls');
const http = require('http');
const zlib = require('zlib');

// Satu GET HTTPS, langsung atau lewat proxy, dengan redirect diikuti.
//
// Lewat proxy:
//   app ──TLS (atau TCP untuk http://)──▶ proxy ──▶ target
//         di dalamnya "CONNECT host:443", lalu TLS kedua langsung ke target.
// Sertifikat proxy tidak dicek (proxy gratis self-signed). Sertifikat target
// dicek, jadi proxy hanya meneruskan data terenkripsi.

const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_DECODED_BYTES = 20 * 1024 * 1024;
const MAX_CONNECT_REPLY_BYTES = 16 * 1024;

const noop = () => {};

function fail(message, code) {
    return Object.assign(new Error(message), { code });
}

/** Menunggu `event` (connect / secureConnect) atau gagal. */
function ready(socket, event) {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            socket.off(event, onReady);
            socket.off('error', onError);
            socket.off('close', onClose);
        };
        const onReady = () => { cleanup(); resolve(); };
        const onError = err => { cleanup(); reject(err); };
        const onClose = () => { cleanup(); reject(fail('koneksi ditutup', 'ECONNRESET')); };
        socket.once(event, onReady);
        socket.once('error', onError);
        socket.once('close', onClose);
    });
}

/** Membaca balasan CONNECT dari proxy sampai baris kosong. */
function readConnectReply(socket) {
    return new Promise((resolve, reject) => {
        let buffer = Buffer.alloc(0);
        const cleanup = () => {
            socket.off('readable', onReadable);
            socket.off('end', onEnd);
            socket.off('close', onEnd);
            socket.off('error', onError);
        };
        const onEnd = () => { cleanup(); reject(fail('proxy menutup koneksi', 'EPROXY')); };
        const onError = err => { cleanup(); reject(err); };
        const onReadable = () => {
            let chunk;
            while ((chunk = socket.read()) !== null) {
                buffer = Buffer.concat([buffer, chunk]);
                const end = buffer.indexOf('\r\n\r\n');
                if (end !== -1) {
                    cleanup();
                    const match = /^HTTP\/1\.[01] (\d{3})/.exec(buffer.subarray(0, end).toString('latin1'));
                    resolve({ status: match ? Number(match[1]) : 0, extra: buffer.length - end - 4 });
                    return;
                }
                if (buffer.length > MAX_CONNECT_REPLY_BYTES) {
                    cleanup();
                    reject(fail('balasan CONNECT terlalu panjang', 'EPROXY'));
                    return;
                }
            }
        };
        socket.on('readable', onReadable);
        socket.once('end', onEnd);
        socket.once('close', onEnd);
        socket.once('error', onError);
    });
}

async function secureTo(host, port, socket, track) {
    const options = { host, servername: net.isIP(host) ? undefined : host, ALPNProtocols: ['http/1.1'] };
    const secure = track(socket ? tls.connect({ ...options, socket }) : tls.connect({ ...options, port }));
    await ready(secure, 'secureConnect');
    return secure;
}

async function tunnel(proxy, host, port, track) {
    const raw = track(proxy.scheme === 'https'
        ? tls.connect({
            host: proxy.host,
            port: proxy.port,
            servername: net.isIP(proxy.host) ? undefined : proxy.host,
            rejectUnauthorized: false,
        })
        : net.connect({ host: proxy.host, port: proxy.port }));
    await ready(raw, proxy.scheme === 'https' ? 'secureConnect' : 'connect');

    const auth = proxy.user
        ? `Proxy-Authorization: Basic ${Buffer.from(`${proxy.user}:${proxy.pass}`).toString('base64')}\r\n`
        : '';
    raw.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}\r\n`);

    const reply = await readConnectReply(raw);
    if (reply.status !== 200) throw fail(`proxy menolak CONNECT (${reply.status || 'balasan aneh'})`, 'EPROXY');
    // Sebelum ClientHello dikirim, proxy yang benar tidak mengirim apa pun lagi.
    if (reply.extra > 0) throw fail('proxy mengirim data sebelum TLS', 'EPROXY');

    return secureTo(host, port, raw, track);
}

function decode(buffer, encoding) {
    const options = { maxOutputLength: MAX_DECODED_BYTES };
    switch (String(encoding || '').trim().toLowerCase()) {
        case 'gzip': return zlib.gunzipSync(buffer, options);
        case 'deflate': return zlib.inflateSync(buffer, options);
        case 'br': return zlib.brotliDecompressSync(buffer, options);
        default: return buffer;
    }
}

async function getOnce(url, proxy, headers, track) {
    const host = url.hostname;
    const port = Number(url.port) || 443;
    const socket = proxy ? await tunnel(proxy, host, port, track) : await secureTo(host, port, null, track);

    return new Promise((resolve, reject) => {
        const req = http.request({
            host,
            port,
            method: 'GET',
            path: `${url.pathname}${url.search}`,
            headers: { Host: url.host, Connection: 'close', 'Accept-Encoding': 'gzip, deflate, br', ...headers },
            // Socket TLS yang sudah tersambung: http di atas TLS = https.
            createConnection: () => socket,
        }, res => {
            const chunks = [];
            let size = 0;
            res.on('data', chunk => {
                size += chunk.length;
                if (size > MAX_BODY_BYTES) {
                    req.destroy(fail('respons terlalu besar', 'EBODY'));
                    return;
                }
                chunks.push(chunk);
            });
            res.on('end', () => {
                try {
                    const body = decode(Buffer.concat(chunks), res.headers['content-encoding']).toString('utf8');
                    resolve({ status: res.statusCode, headers: res.headers, body });
                } catch (err) {
                    reject(fail(`respons rusak: ${err.message}`, 'EDECODE'));
                }
            });
            res.on('error', reject);
        });
        req.on('error', reject);
        req.end();
    });
}

async function follow(startUrl, proxy, headers, track) {
    let url = new URL(startUrl);
    for (let hop = 0; ; hop++) {
        if (url.protocol !== 'https:') throw fail(`redirect ke ${url.protocol} ditolak`, 'EREDIRECT');
        const res = await getOnce(url, proxy, headers, track);
        const location = res.headers.location;
        if (res.status >= 300 && res.status < 400 && location) {
            if (hop >= MAX_REDIRECTS) throw fail('terlalu banyak redirect', 'EREDIRECT');
            url = new URL(location, url);
            continue;
        }
        return { ...res, url: url.href };
    }
}

/**
 * GET `url` (https), redirect diikuti lewat proxy yang sama.
 * @param {string} url
 * @param {{proxy?: object|null, timeoutMs: number, headers?: object}} options
 *   timeoutMs berlaku untuk seluruh request, termasuk redirect.
 * @returns {Promise<{status: number, headers: object, body: string, url: string}>}
 *   url = alamat terakhir setelah redirect.
 */
function request(url, { proxy = null, timeoutMs, headers = {} }) {
    const sockets = new Set();
    const track = socket => {
        // Error tetap diteruskan lewat ready()/http; listener ini hanya
        // mencegah crash saat socket error setelah request selesai.
        socket.on('error', noop);
        sockets.add(socket);
        return socket;
    };
    let timer;
    const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(fail(`timeout ${timeoutMs / 1000} detik`, 'ETIMEDOUT')), timeoutMs);
    });
    return Promise.race([follow(url, proxy, headers, track), deadline]).finally(() => {
        clearTimeout(timer);
        for (const socket of sockets) socket.destroy();
    });
}

module.exports = { request };
