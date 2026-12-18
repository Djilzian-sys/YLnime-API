const express = require('express');
const komiku = require('../services/komiku');

const router = express.Router();

// Slug = bagian URL komiku: /manga/<slug>/ dan /<slug-chapter>/.
// Huruf apa pun (ada slug seperti "tokyo卍revengers"), angka, - . _ ~
const SLUG = /^[\p{L}\p{N}][\p{L}\p{N}._~-]{0,299}$/u;

function badRequest(res, message) {
    return res.status(400).json({ status: false, message });
}

// Route ini juga dipasang di Express 4 pada aplikasi utama.
const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

// /api/manga/update?page=1[&type=manga|manhwa|manhua]
router.get('/update', asyncRoute(async (req, res) => {
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isInteger(page) || page < 1) return badRequest(res, 'page harus bilangan bulat >= 1');

    const type = req.query.type ? String(req.query.type).toLowerCase() : null;
    if (type && !komiku.TYPES.includes(type)) return badRequest(res, `type harus salah satu: ${komiku.TYPES.join(', ')}`);

    const { data, hasNext } = await komiku.getUpdates(page, type);
    res.json({
        status: true,
        message: 'Update manga berhasil diambil',
        data,
        pagination: { current_page: page, per_page: komiku.LIST_PAGE_SIZE, has_next: hasNext },
    });
}));

// /api/manga/chapter/:slug (sebelum /:slug supaya "chapter" tidak dianggap slug)
router.get('/chapter/:slug', asyncRoute(async (req, res) => {
    if (!SLUG.test(req.params.slug)) return badRequest(res, 'Slug chapter tidak valid');
    const data = await komiku.getChapter(req.params.slug);
    res.json({ status: true, message: 'Chapter berhasil diambil', data });
}));

// /api/manga/:slug
router.get('/:slug', asyncRoute(async (req, res) => {
    if (!SLUG.test(req.params.slug)) return badRequest(res, 'Slug manga tidak valid');
    const data = await komiku.getManga(req.params.slug);
    res.json({ status: true, message: 'Detail manga berhasil diambil', data });
}));

module.exports = router;
