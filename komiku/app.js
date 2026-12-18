// .env dibaca paling awal: services membaca process.env saat dimuat.
try {
    process.loadEnvFile();
} catch (err) {
    if (err.code !== 'ENOENT') throw err;
}

const express = require('express');
const mangaRoutes = require('./routes/manga');
const pool = require('./services/proxyPool');
const { site, LIST_URL } = require('./services/target');

const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.disable('x-powered-by');

app.get('/', (req, res) => {
    res.json({
        status: true,
        message: 'Manga API',
        source: { site: site(), list: LIST_URL },
        proxy: pool.enabled() ? { live: pool.size(), checking: pool.isRefreshing() } : 'nonaktif',
    });
});

app.use('/api/manga', mangaRoutes);

app.use((req, res) => {
    res.status(404).json({ status: false, message: 'Endpoint tidak ditemukan' });
});

// Express 5 meneruskan error dari handler async ke sini.
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.status) {
        if (err.status >= 500) console.warn(`[api] ${req.method} ${req.originalUrl}: ${err.message}`);
        return res.status(err.status).json({ status: false, message: err.message });
    }
    console.error(`[api] ${req.method} ${req.originalUrl}:`, err);
    res.status(500).json({ status: false, message: 'Internal Server Error' });
});

app.listen(PORT, () => {
    console.log(`Manga API jalan di http://localhost:${PORT}`);
    pool.start();
});
