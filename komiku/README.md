# Manga API

REST API manga komiku (`https://komiku.org`), semua request ke sumber lewat pool proxy.

```
npm install
cp .env.example .env
npm start            # atau: npm run dev
```

## Endpoint

| Endpoint | Isi |
|---|---|
| `GET /api/manga/update?page=1` | Update terbaru, urut chapter terbaru, 10 judul per halaman |
| `GET /api/manga/update?page=1&type=manhwa` | Difilter tipe: `manga`, `manhwa` atau `manhua` |
| `GET /api/manga/:slug` | Detail manga + semua chapter |
| `GET /api/manga/chapter/:slug` | Gambar chapter + prev/next |
| `GET /` | Status: domain sumber, jumlah proxy hidup |

Slug = bagian URL komiku:

- `https://komiku.org/manga/komik-one-piece-indo/` → `/api/manga/komik-one-piece-indo`
- `https://komiku.org/one-piece-chapter-1198/` → `/api/manga/chapter/one-piece-chapter-1198`

Ada slug berhuruf non-ASCII (`tokyo卍revengers`); kirim ter-encode seperti URL biasa.

Format respons: `{ status: true, message, data, pagination? }`; error: `{ status: false, message }` dengan HTTP 400 (input salah), 404 (tidak ada di komiku), 502/503 (proxy/sumber gagal).

`pagination` di update berisi `current_page`, `per_page` dan `has_next`. Komiku tidak memberi jumlah halaman; lewat halaman terakhir hasilnya `data: []`.

## Sumber data

- Daftar update: `LIST_URL` (`https://api.komiku.org/manga/page/N/`), potongan HTML yang dimuat komiku lewat htmx.
- Detail dan chapter: halaman `SITE_URL` (`https://komiku.org`).
- Gambar (`img.komiku.org`, `thumbnail.komiku.*`) bisa dibuka langsung tanpa Referer.

Redirect selalu diikuti. Kalau request ke `SITE_URL` berakhir di domain lain (komiku pindah domain), domain baru dipakai seterusnya dan disimpan di `cache/site.json`.

## Proxy

1. **Daftar**: `PROXY_SOURCE` (satu atau beberapa URL, pisah koma), satu proxy per baris. `https://` = koneksi ke proxy pakai TLS, `http://` atau tanpa skema = TCP biasa, `socks4://`/`socks5://` dilewati.
2. **Pool** ([services/proxyPool.js](services/proxyPool.js)): saat start, `cache/proxies.json` dibaca ke memori. Lalu langsung dan setiap 30 menit: daftar diunduh, yang sudah ada di cache dilewati, sisanya dicek 50 sekaligus (timeout 12 detik) dengan GET beranda komiku lewat proxy itu. Lolos kalau HTTP 200 dan `<title>` berisi "Komiku"; yang lolos langsung ditulis ke cache.
3. **Koneksi** ([services/tunnel.js](services/tunnel.js)): TLS ke proxy → `CONNECT komiku.org:443` → TLS kedua langsung ke komiku. Sertifikat komiku diverifikasi, sertifikat proxy tidak (proxy gratis self-signed). Proxy tidak bisa membaca atau mengubah isi.
4. **Request** ([services/httpClient.js](services/httpClient.js)): proxy acak, timeout 15 detik. Gagal (koneksi error, timeout, HTTP 403/407/429/5xx, HTTP 200 yang bukan halaman komiku) → proxy dibuang dari cache, coba proxy lain, maksimal 3 kali. HTTP 404 tidak diulang: jawaban itu pasti dari komiku sendiri.
5. **Cache kosong**: request menunggu paling lama 20 detik selama pool mengecek, lalu `Belum ada proxy hidup (...)`. Tidak ada putaran yang berjalan dan putaran terakhir lebih dari 5 menit lalu → request memulai putaran baru.
6. **`PROXY_SOURCE` kosong**: request langsung tanpa proxy.

| Konstanta | File | Nilai |
|---|---|---|
| `REFRESH_INTERVAL_MS` | proxyPool.js | 30 menit |
| `CHECK_CONCURRENCY` | proxyPool.js | 50 |
| `CHECK_TIMEOUT_MS` | proxyPool.js | 12 detik |
| `WAIT_FOR_PROXY_MS` | proxyPool.js | 20 detik |
| `EARLY_ROUND_GAP_MS` | proxyPool.js | 5 menit |
| `TIMEOUT_MS` | httpClient.js | 15 detik |
| `MAX_ATTEMPTS` | httpClient.js | 3 |
