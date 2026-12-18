const cheerio = require('cheerio');
const { getHtml, UpstreamError } = require('./httpClient');
const { LIST_URL, site, isKomikuPage, isListFragment } = require('./target');

// Komiku memuat daftar update 10 judul per halaman.
const LIST_PAGE_SIZE = 10;
const TYPES = ['manga', 'manhwa', 'manhua'];

const clean = text => String(text || '').replace(/\s+/g, ' ').trim();

/** Segmen path dari href komiku (relatif atau absolut), sudah di-decode. */
function pathParts(href) {
    if (!href) return null;
    try {
        return new URL(href, site('/')).pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
        return null;
    }
}

/** /manga/<slug>/ → slug */
function mangaSlug(href) {
    const parts = pathParts(href);
    return parts && parts.length === 2 && parts[0] === 'manga' ? parts[1] : null;
}

/** /<slug-chapter>/ → slug */
function chapterSlug(href) {
    const parts = pathParts(href);
    return parts && parts.length === 1 ? parts[0] : null;
}

/** Gambar tanpa parameter resize komiku (?resize=450,235, ?w=500): ukuran asli. */
function originalImage(src) {
    if (!src) return null;
    try {
        const url = new URL(src, site('/'));
        url.search = '';
        return url.href;
    } catch {
        return src;
    }
}

const mangaUrl = slug => site(`/manga/${encodeURIComponent(slug)}/`);
const chapterUrl = slug => site(`/${encodeURIComponent(slug)}/`);

function chapterNumber(title) {
    const match = /chapter\s*(\d+(?:[.,]\d+)?)/i.exec(title || '');
    return match ? Number(match[1].replace(',', '.')) : null;
}

/** "06/11/2026" → "2026-11-06" */
function isoDate(text) {
    const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(clean(text));
    return match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : null;
}

function chapterRef(a) {
    const slug = chapterSlug(a.attr('href'));
    if (!slug) return null;
    const title = clean(a.find('span').last().text()) || clean(a.text());
    return { slug, title, number: chapterNumber(title), url: chapterUrl(slug) };
}

function parseUpdates(html) {
    const $ = cheerio.load(html);
    return $('.bge').map((_, el) => {
        const card = $(el);
        const slug = mangaSlug(card.find('.bgei a').first().attr('href') || card.find('.kan a').first().attr('href'));
        if (!slug) return null;

        const info = card.find('.tpe1_inf');
        // "Drama | 39 menit lalu | Berwarna" (bagian terakhir tidak ada untuk komik hitam putih)
        const meta = card.find('.judul2').text().split('|').map(clean).filter(Boolean);
        const chapterLink = label => card.find('.new1 a')
            .filter((__, a) => clean($(a).find('span').first().text()).startsWith(label))
            .first();

        return {
            slug,
            title: clean(card.find('.kan h3').text()),
            thumbnail: originalImage(card.find('.bgei img').attr('src')),
            type: clean(info.find('b').text()) || null,
            genre: meta[0] || clean(info.clone().children().remove().end().text()) || null,
            colored: meta.includes('Berwarna'),
            description: clean(card.find('.kan p').text()) || null,
            updated: meta[1] || null,
            first_chapter: chapterRef(chapterLink('Awal')),
            latest_chapter: chapterRef(chapterLink('Terbaru')),
            url: mangaUrl(slug),
        };
    }).get().filter(Boolean);
}

/** Update terbaru (urut chapter terbaru), opsional difilter tipe. */
async function getUpdates(page, type) {
    // api.komiku.org di-cache LiteSpeed (page 1 sampai 1 jam), jadi tanpa ini
    // datanya ketinggalan dari beranda. `_` berganti tiap menit: cache
    // terlewati, tapi request dalam menit yang sama tetap kena cache.
    const bust = Math.floor(Date.now() / 60000);
    const query = `?orderby=modified${type ? `&tipe=${type}` : ''}&_=${bust}`;
    const url = page === 1 ? `${LIST_URL}/manga/${query}` : `${LIST_URL}/manga/page/${page}/${query}`;
    let res;
    try {
        res = await getHtml(url, isListFragment);
    } catch (err) {
        // Lewat halaman terakhir: komiku membalas 404.
        if (err.status === 404) return { data: [], hasNext: false };
        throw err;
    }
    const pages = [...res.body.matchAll(/hx-get="[^"]*\/manga\/page\/(\d+)\//g)].map(m => Number(m[1]));
    return { data: parseUpdates(res.body), hasNext: pages.some(n => n > page) };
}

async function getManga(slug) {
    const res = await getHtml(mangaUrl(slug), isKomikuPage);
    const $ = cheerio.load(res.body);
    if (!$('#Daftar_Chapter').length && !$('table.inftable').length) {
        throw new UpstreamError('Bukan halaman manga komiku', 404);
    }

    const info = {};
    $('table.inftable tr').each((_, tr) => {
        const cells = $(tr).find('td');
        info[clean(cells.eq(0).text()).replace(/:$/, '')] = cells.eq(1);
    });
    const field = key => (info[key] ? clean(info[key].text()) || null : null);

    const chapters = $('#Daftar_Chapter tr').map((_, tr) => {
        const row = $(tr);
        const ref = chapterRef(row.find('td.judulseries a').first());
        return ref ? { ...ref, date: isoDate(row.find('td.tanggalseries').text()) } : null;
    }).get().filter(Boolean);

    return {
        slug,
        title: field('Judul') || clean($('h1 [itemprop="name"]').text()),
        alternative_title: field('Judul Alternatif'),
        thumbnail: originalImage($('#Informasi .ims img').attr('src') || $('meta[property="og:image"]').attr('content')),
        type: field('Tipe'),
        theme: field('Tema'),
        genres: info.Genre ? info.Genre.find('li').map((_, li) => clean($(li).text())).get() : [],
        author: field('Author'),
        status: field('Status'),
        age_rating: field('Rating'),
        reading_direction: field('Cara Baca'),
        synopsis: clean($('p.desc').first().text()) || null,
        total_chapters: chapters.length,
        first_chapter: chapters.length ? chapters[chapters.length - 1] : null,
        latest_chapter: chapters[0] || null,
        chapters,
        url: mangaUrl(slug),
    };
}

async function getChapter(slug) {
    const res = await getHtml(chapterUrl(slug), isKomikuPage);
    const $ = cheerio.load(res.body);
    const reader = $('#Baca_Komik');
    if (!reader.length) throw new UpstreamError('Bukan halaman chapter komiku', 404);

    const navSlug = label => chapterSlug($(`a[aria-label="${label}"]`).first().attr('href'));
    const list = $('a[aria-label="List"]').first();
    const title = clean($('h1').first().text());
    const valueChapter = $('[valueChapter]').first().attr('valueChapter');
    const images = reader.find('img.klazy')
        .map((_, img) => $(img).attr('src') || $(img).attr('data-src'))
        .get()
        .filter(src => /^https?:\/\//.test(src) && !src.includes('/asset/img/'));
    const prev = navSlug('Prev');
    const next = navSlug('Next');

    return {
        slug,
        title,
        number: chapterNumber(title) ?? (valueChapter ? Number(valueChapter) || null : null),
        date: (/"datePublished":"([^"]+)"/.exec(res.body) || [])[1] || null,
        manga: { slug: mangaSlug(list.attr('href')), title: clean(list.attr('title')) || null },
        images,
        prev: prev ? { slug: prev, url: chapterUrl(prev) } : null,
        next: next ? { slug: next, url: chapterUrl(next) } : null,
        url: chapterUrl(slug),
    };
}

module.exports = { getUpdates, getManga, getChapter, TYPES, LIST_PAGE_SIZE };
