const cheerio = require("cheerio");
const { fetchPage } = require("../helper/fetcher");
const {
  parsePageNumber,
  parseAnimeCards,
  parsePagination,
} = require("../helper/parser");
const { BASE_URL } = require("../constant/config");

/**
 * Scrape latest uploaded anime from /baru.php
 * @param {number|string} [page=1] Optional page number
 * @returns {Promise<{ items: Array, pagination: object }>} Latest anime list and pagination
 */
async function scrapeLatest(page = 1, options = {}) {
  const pageCount = Number(options && options.pages) || 1;
  if (pageCount > 1) {
    const count = Math.min(Math.max(1, Math.floor(pageCount)), 25);
    const pages = await Promise.all(
      Array.from({ length: count }, (_, i) => scrapeLatest(i + 1, { forceRefresh: options.forceRefresh }))
    );
    const items = pages.flatMap((result) => result.items);
    return {
      items: items.slice(0, 500),
      pagination: { current_page: 1, pages_fetched: pages.length, total_items: Math.min(items.length, 500), has_next: pages.at(-1)?.pagination?.has_next || false },
    };
  }
  const pageNum = parsePageNumber(page);
  const url =
    pageNum > 1
      ? `${BASE_URL}/baru.php?page=${pageNum}`
      : `${BASE_URL}/baru.php`;

  try {
    const html = await fetchPage(url, 600, {
      forceRefresh: Boolean(options && options.forceRefresh),
    });
    const $ = cheerio.load(html);
    return {
      items: parseAnimeCards($, null, { includeDay: true }),
      pagination: parsePagination($, pageNum),
    };
  } catch (error) {
    console.error(`[scrapeLatest] ${url}:`, error.message);
    throw error;
  }
}

module.exports = { scrapeLatest };
