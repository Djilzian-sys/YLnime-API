(() => {
  const API = "/api/v1";
  const authState = {
    idToken: sessionStorage.getItem("zenkainime.idToken") || "",
    refreshToken: sessionStorage.getItem("zenkainime.refreshToken") || "",
    email: sessionStorage.getItem("zenkainime.email") || "",
    favorites: [],
    activity: [],
  };
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const imageUrl = (url) => {
    if (!url) return "";
    try {
      const parsed = new URL(url, window.location.origin);
      return parsed.protocol === "https:" || parsed.origin === window.location.origin ? parsed.href : "";
    } catch { return ""; }
  };
  const toast = (message) => {
    const node = $("#toast");
    node.textContent = message;
    node.classList.add("show");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => node.classList.remove("show"), 2800);
  };

  function card(anime) {
    const title = anime.title || "Anime";
    const slug = anime.slug || "";
    const thumb = imageUrl(anime.thumb);
    const label = anime.day || anime.type || "ANIME";
    return `<article class="anime-card" tabindex="0" role="button" aria-label="Lihat ${esc(title)}" data-slug="${esc(slug)}" data-title="${esc(title)}"><div class="poster">${thumb ? `<img loading="lazy" src="${esc(thumb)}" alt="Poster ${esc(title)}" onerror="this.remove()">` : ""}<span class="poster-badge">ANIME</span><span class="poster-day">${esc(label)}</span></div><h3>${esc(title)}</h3><p>${esc(anime.type || "Anime series")}</p></article>`;
  }

  function setSession(data) {
    authState.idToken = data.idToken || "";
    authState.refreshToken = data.refreshToken || "";
    authState.email = data.email || authState.email;
    sessionStorage.setItem("zenkainime.idToken", authState.idToken);
    sessionStorage.setItem("zenkainime.refreshToken", authState.refreshToken);
    sessionStorage.setItem("zenkainime.email", authState.email);
    $("#auth-button").textContent = authState.email.split("@")[0] || "Akun";
  }

  function clearSession() {
    authState.idToken = "";
    authState.refreshToken = "";
    authState.email = "";
    authState.favorites = [];
    authState.activity = [];
    sessionStorage.removeItem("zenkainime.idToken");
    sessionStorage.removeItem("zenkainime.refreshToken");
    sessionStorage.removeItem("zenkainime.email");
    $("#auth-button").textContent = "Masuk";
    paintLibrary();
  }

  async function refreshSession() {
    if (!authState.refreshToken) return false;
    try {
      const response = await fetch("/api/auth/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: authState.refreshToken }) });
      const result = await response.json();
      if (!response.ok || !result.status) throw new Error(result.message || "Sesi berakhir.");
      setSession(result.data);
      return true;
    } catch {
      clearSession();
      return false;
    }
  }

  async function request(path, options = {}) {
    const url = path.startsWith("/api/") ? path : `${API}${path}`;
    const { auth, retried, ...fetchOptions } = options;
    const headers = { Accept: "application/json", ...(options.headers || {}) };
    const needsAccountAuth = url === "/api/account" || url.startsWith("/api/account/");
    if (authState.idToken && auth !== false && needsAccountAuth) headers.Authorization = `Bearer ${authState.idToken}`;
    let response = await fetch(url, { ...fetchOptions, headers });
    if (needsAccountAuth && response.status === 401 && authState.refreshToken && retried !== true && await refreshSession()) {
      headers.Authorization = `Bearer ${authState.idToken}`;
      response = await fetch(url, { ...fetchOptions, headers });
    }
    const result = await response.json();
    if (!response.ok || !result.status) throw new Error(result.message || "Permintaan gagal.");
    return result.data;
  }

  function itemsFrom(data) { return Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : []; }
  const mangaState = { page: 0, type: "", hasNext: true, loading: false };
  function mangaCard(manga) {
    const image = imageUrl(manga.thumbnail);
    return `<article class="manga-card" tabindex="0" role="button" aria-label="Baca ${esc(manga.title || "komik")}" data-manga="${esc(manga.slug)}"><div class="manga-cover">${image ? `<img loading="lazy" src="${esc(image)}" alt="Sampul ${esc(manga.title || "komik")}" onerror="this.remove()">` : '<span class="cover-placeholder">ZENKAI<br>COMICS</span>'}<span class="manga-type">${esc(manga.type || "Manga")}</span></div><div class="manga-info"><h3>${esc(manga.title || "Tanpa judul")}</h3><p>${esc(manga.genre || "Komik")}${manga.colored ? " · Berwarna" : ""}</p><span class="chapter-latest">${esc(manga.latest_chapter?.title || "Chapter belum tersedia")}</span></div></article>`;
  }

  const favoriteKey = (mediaType, slug) => `${mediaType}_${slug}`;
  function favoriteButton(mediaType, slug) {
    const active = authState.favorites.some((item) => item.id === favoriteKey(mediaType, slug));
    return `<button type="button" class="favorite-toggle ${active ? "is-saved" : ""}" data-favorite-type="${esc(mediaType)}" data-favorite-slug="${esc(slug)}">${active ? "♥ Tersimpan" : "♡ Simpan favorit"}</button>`;
  }

  function syncFavoriteButtons() {
    document.querySelectorAll(".favorite-toggle").forEach((button) => {
      const saved = authState.favorites.some((item) => item.id === favoriteKey(button.dataset.favoriteType, button.dataset.favoriteSlug));
      button.classList.toggle("is-saved", saved);
      button.textContent = saved ? "♥ Tersimpan" : "♡ Simpan favorit";
    });
  }

  function libraryCard(item, activity = false) {
    const mediaType = item.mediaType || "anime";
    const image = imageUrl(item.thumbnail || item.thumb);
    const positionTitle = activity ? item.positionTitle || "Lanjutkan" : mediaType === "comic" ? "Komik favorit" : "Anime favorit";
    const resumeId = activity ? item.positionId || "" : "";
    return `<article class="library-card" tabindex="0" role="button" data-library-type="${esc(mediaType)}" data-library-slug="${esc(item.slug)}" data-library-title="${esc(item.title)}" data-resume-id="${esc(resumeId)}"><div class="library-thumb">${image ? `<img loading="lazy" src="${esc(image)}" alt="" onerror="this.remove()">` : `<span>${mediaType === "comic" ? "KOMIK" : "ANIME"}</span>`}</div><div class="library-copy"><strong>${esc(item.title || "Tanpa judul")}</strong><span>${esc(positionTitle)}</span></div>${activity ? '<span class="resume-mark">↗</span>' : `<button type="button" class="remove-favorite" data-remove-type="${esc(mediaType)}" data-remove-slug="${esc(item.slug)}" aria-label="Hapus ${esc(item.title)} dari favorit">×</button>`}</article>`;
  }

  function paintLibrary() {
    const favorites = $("#favorite-list");
    const activity = $("#activity-list");
    if (!authState.email) {
      favorites.innerHTML = '<div class="empty-state"><button class="login-prompt" type="button" data-auth-open>Masuk dengan email untuk melihat dan menyimpan favorit.</button></div>';
      activity.innerHTML = '<div class="empty-state"><button class="login-prompt" type="button" data-auth-open>Masuk untuk menyimpan progres tontonan dan bacaan.</button></div>';
      syncFavoriteButtons();
      return;
    }
    if (!authState.favorites.length) favorites.innerHTML = '<div class="empty-state">Belum ada favorit. Buka detail anime atau komik lalu pilih “Simpan favorit”.</div>';
    else {
      const anime = authState.favorites.filter((item) => item.mediaType === "anime");
      const comics = authState.favorites.filter((item) => item.mediaType === "comic");
      favorites.innerHTML = `<div class="favorite-group"><h4>Anime</h4><div class="library-grid">${anime.length ? anime.map((item) => libraryCard(item)).join("") : '<p class="library-empty">Belum ada anime favorit.</p>'}</div></div><div class="favorite-group"><h4>Komik</h4><div class="library-grid">${comics.length ? comics.map((item) => libraryCard(item)).join("") : '<p class="library-empty">Belum ada komik favorit.</p>'}</div></div>`;
    }
    activity.innerHTML = authState.activity.length ? authState.activity.map((item) => libraryCard(item, true)).join("") : '<div class="empty-state">Progres anime dan komik yang dibuka akan muncul di sini.</div>';
    syncFavoriteButtons();
  }

  async function loadAccount() {
    if (!authState.idToken) { clearSession(); return; }
    try {
      const data = await request("/api/account");
      authState.email = data.email || authState.email;
      authState.favorites = Array.isArray(data.favorites) ? data.favorites : [];
      authState.activity = Array.isArray(data.activity) ? data.activity : [];
      sessionStorage.setItem("zenkainime.email", authState.email);
      $("#auth-button").textContent = authState.email.split("@")[0] || "Akun";
      paintLibrary();
    } catch (error) {
      if (!authState.idToken) return;
      toast(error.message || "Data akun gagal dimuat.");
      paintLibrary();
    }
  }

  async function toggleFavorite(media, button) {
    if (!authState.idToken) { openAuthDialog("login"); return; }
    const id = favoriteKey(media.mediaType, media.slug);
    const isSaved = authState.favorites.some((item) => item.id === id);
    button.disabled = true;
    try {
      const savedItem = await request(isSaved
        ? `/api/account/favorites/${encodeURIComponent(media.mediaType)}/${encodeURIComponent(media.slug)}`
        : "/api/account/favorites", {
          method: isSaved ? "DELETE" : "PUT",
          headers: { "Content-Type": "application/json" },
          ...(isSaved ? {} : { body: JSON.stringify(media) }),
        });
      if (isSaved) authState.favorites = authState.favorites.filter((item) => item.id !== id);
      else authState.favorites = [savedItem, ...authState.favorites.filter((item) => item.id !== id)];
      paintLibrary();
      toast(isSaved ? "Dihapus dari favorit." : "Disimpan ke favorit akunmu.");
      if (button.matches(".favorite-toggle")) {
        button.outerHTML = favoriteButton(media.mediaType, media.slug);
        const replacement = $(`.favorite-toggle[data-favorite-type="${CSS.escape(media.mediaType)}"][data-favorite-slug="${CSS.escape(media.slug)}"]`, getDialog());
        replacement?.addEventListener("click", () => toggleFavorite(media, replacement));
      }
    } catch (error) { toast(error.message || "Favorit gagal disimpan."); button.disabled = false; }
  }

  async function saveActivity(activity) {
    if (!authState.idToken || !activity.positionId) return;
    try {
      await request("/api/account/activity", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(activity) });
      await loadAccount();
    } catch (error) { toast(error.message || "Progres gagal disimpan."); }
  }

  async function loadManga(reset = false) {
    const box = $("#manga-cards");
    if (mangaState.loading || (!mangaState.hasNext && !reset)) return;
    if (reset) {
      mangaState.page = 0;
      mangaState.hasNext = true;
      box.innerHTML = '<div class="loading-state">Memuat komik terbaru<span class="loading-dots">...</span></div>';
    }
    mangaState.loading = true;
    const nextPage = mangaState.page + 1;
    const requestedType = mangaState.type;
    try {
      const query = new URLSearchParams({ page: String(nextPage) });
      if (requestedType) query.set("type", requestedType);
      const response = await fetch(`/api/manga/update?${query}`);
      const result = await response.json();
      if (!response.ok || !result.status) throw new Error(result.message || "Komik gagal dimuat.");
      const comics = Array.isArray(result.data) ? result.data : [];
      mangaState.page = nextPage;
      mangaState.hasNext = Boolean(result.pagination?.has_next);
      if (!comics.length && nextPage === 1) box.innerHTML = '<div class="empty-state">Belum ada komik untuk ditampilkan.</div>';
      else if (comics.length) box.insertAdjacentHTML("beforeend", comics.map(mangaCard).join(""));
      $("#manga-more").hidden = !mangaState.hasNext;
      $("#manga-more").textContent = "Muat komik lainnya";
    } catch (error) {
      if (nextPage === 1) {
        box.innerHTML = `<div class="empty-state">${esc(error.message)}. <button class="retry-link manga-retry" type="button">Coba lagi</button></div>`;
        $(".manga-retry", box).addEventListener("click", () => loadManga(true));
      } else {
        $("#manga-more").hidden = false;
        $("#manga-more").textContent = "Gagal memuat. Coba lagi";
      }
      toast(error.message || "Komik gagal dimuat.");
    } finally {
      mangaState.loading = false;
      if (requestedType !== mangaState.type) loadManga(true);
    }
  }

  async function load(path, target, limit = 10) {
    const box = $(target);
    try {
      const items = itemsFrom(await request(path));
      box.classList.toggle("is-expanded", limit === Infinity);
      box.innerHTML = items.length ? items.slice(0, limit).map(card).join("") : '<div class="empty-state">Belum ada anime untuk ditampilkan.</div>';
      return true;
    } catch (error) {
      box.innerHTML = `<div class="empty-state">${esc(error.message)} <a href="" class="retry-link">Muat ulang</a></div>`;
      $(".retry-link", box)?.addEventListener("click", (event) => { event.preventDefault(); load(path, target); });
      return false;
    }
  }

  const latestState = { items: [], page: 0, hasNext: false, loading: false };
  let latestExpanded = false;
  function renderLatest() {
    const box = $("#latest-cards");
    const items = latestExpanded ? latestState.items : latestState.items.slice(0, 10);
    box.classList.toggle("is-expanded", latestExpanded);
    box.innerHTML = items.length ? items.map(card).join("") : '<div class="empty-state">Belum ada episode terbaru untuk ditampilkan.</div>';
    $("#latest-more").hidden = !latestExpanded || !latestState.hasNext;
  }

  async function loadLatestPage(page = 1) {
    if (latestState.loading || (page > 1 && !latestState.hasNext)) return;
    latestState.loading = true;
    const box = $("#latest-cards");
    if (page === 1 && !latestState.items.length) box.innerHTML = '<div class="loading-state">Memuat episode terbaru<span class="loading-dots">...</span></div>';
    const button = $("#latest-more");
    button.disabled = true;
    try {
      const response = await fetch(`${API}/latest?page=${page}`, { headers: { Accept: "application/json" } });
      const result = await response.json();
      if (!response.ok || !result.status) throw new Error(result.message || "Episode terbaru gagal dimuat.");
      const items = Array.isArray(result.data) ? result.data : [];
      latestState.items = page === 1 ? items : latestState.items.concat(items);
      latestState.page = Number(result.pagination?.current_page) || page;
      latestState.hasNext = Boolean(result.pagination?.has_next);
      renderLatest();
    } catch (error) {
      if (page === 1 && !latestState.items.length) box.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
      else toast(error.message || "Episode terbaru gagal dimuat.");
    } finally {
      latestState.loading = false;
      button.disabled = false;
    }
  }

  async function toggleAnimeList(type, button) {
    if (type === "latest") {
      latestExpanded = !latestExpanded;
      renderLatest();
      button.innerHTML = latestExpanded ? 'Ringkas <span>↑</span>' : 'Lihat semua <span>→</span>';
      return;
    }
    const expanded = button.dataset.expanded !== "true";
    const path = type === "ongoing" ? "/ongoing" : "/movie";
    const target = type === "ongoing" ? "#ongoing-cards" : "#movie-cards";
    button.disabled = true;
    const loaded = await load(path, target, expanded ? Infinity : 10);
    if (loaded) {
      button.dataset.expanded = String(expanded);
      button.innerHTML = expanded ? 'Ringkas <span>↑</span>' : 'Lihat semua <span>→</span>';
    }
    button.disabled = false;
  }

  function getDialog() {
    let dialog = $("#anime-dialog");
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.id = "anime-dialog";
    dialog.className = "anime-dialog";
    dialog.innerHTML = '<form method="dialog" class="dialog-panel"><button class="dialog-close" aria-label="Tutup" type="submit">x</button><div class="dialog-content"></div></form>';
    document.body.append(dialog);
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    return dialog;
  }

  async function openAnime(slug, title, resumeEpisodeId = "") {
    if (!slug) return;
    const dialog = getDialog();
    const content = $(".dialog-content", dialog);
    content.innerHTML = `<span class="section-kicker">DETAIL ANIME</span><h2>${esc(title)}</h2><p class="dialog-loading">Memuat daftar episode...</p>`;
    if (!dialog.open) dialog.showModal();
    try {
      const detail = await request(`/detail/${encodeURIComponent(slug)}`);
      const episodes = Array.isArray(detail.episodes) ? detail.episodes : [];
      content.innerHTML = `<span class="section-kicker">${esc(detail.type || "ANIME")}${detail.year ? ` · ${esc(detail.year)}` : ""}</span><h2>${esc(detail.title || title)}</h2>${detail.synopsis ? `<p class="dialog-synopsis">${esc(detail.synopsis)}</p>` : ""}<div class="detail-actions">${favoriteButton("anime", slug)}</div><h3>Daftar episode</h3><div class="dialog-episodes">${episodes.length ? episodes.map((episode) => `<button type="button" class="episode-button" data-episode="${esc(episode.episode_id)}">${esc(episode.episode_title || "Episode")}</button>`).join("") : '<p class="dialog-loading">Daftar episode belum tersedia.</p>'}</div><div class="episode-links" aria-live="polite"></div>`;
      const animeFavorite = $(".favorite-toggle", content);
      animeFavorite?.addEventListener("click", () => toggleFavorite({ mediaType: "anime", slug, title: detail.title || title, thumbnail: detail.thumb || null }, animeFavorite));
      $(".dialog-episodes", content)?.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-episode]");
        if (!button) return;
        const links = $(".episode-links", content);
        links.innerHTML = '<p class="dialog-loading">Memuat tautan episode...</p>';
        try {
          const episode = await request(`/episode/${encodeURIComponent(slug)}/${encodeURIComponent(button.dataset.episode)}`);
          saveActivity({ mediaType: "anime", slug, title: detail.title || title, thumbnail: detail.thumb || null, positionId: episode.episode_id || button.dataset.episode, positionTitle: episode.title || episode.episode_label || button.textContent.trim() });
          const sourceGroups = episode.video_sources || {};
          const sources = Object.values(sourceGroups).flatMap((value) => Array.isArray(value) ? value : []).filter((source) => source && source.url);
          const streaming = Object.values(episode.streaming_links || {}).flatMap((value) => Array.isArray(value) ? value : [value]).filter(Boolean);
          const downloads = Object.values(episode.download_links || {}).flatMap((value) => Array.isArray(value) ? value : [value]).filter(Boolean);
          const linkMarkup = (item, index, kind) => {
            const url = typeof item === "string" ? item : item.url;
            if (!url) return "";
            let safeUrl;
            try { safeUrl = new URL(url, window.location.origin); } catch { return ""; }
            if (safeUrl.protocol !== "https:" && safeUrl.origin !== window.location.origin) return "";
            const label = typeof item === "string" ? `${kind} ${index + 1}` : item.host || item.quality || `${kind} ${index + 1}`;
            return `<a class="episode-link" href="${esc(safeUrl.href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;
          };
          const sourceMarkup = sources.length ? `<div class="player-stage" id="player-stage">Pilih server untuk mulai memutar.</div><h3>Pilih server</h3><div class="episode-link-list">${sources.map((source, index) => `<button class="episode-link source-choice" type="button" data-source="${index}">${esc(source.server || "Server")} · ${esc(source.quality || "Auto")}</button>`).join("")}</div>` : "";
          const linkMarkupList = [...streaming.map((item, index) => linkMarkup(item, index, "Streaming")), ...downloads.map((item, index) => linkMarkup(item, index, "Download"))].join("");
          links.innerHTML = `${sourceMarkup}${linkMarkupList ? `<h3>Tautan streaming / unduh</h3><div class="episode-link-list">${linkMarkupList}</div>` : ""}${!sourceMarkup && !linkMarkupList ? '<p class="dialog-loading">Sumber pemutaran belum tersedia.</p>' : ""}`;
          const playSource = (source) => {
            const stage = $("#player-stage", links);
            if (!stage) return;
            let safeUrl;
            try { safeUrl = new URL(source.url); } catch { stage.textContent = "Alamat server tidak valid."; return; }
            if (safeUrl.protocol !== "https:") { stage.textContent = "Sumber pemutaran tidak aman."; return; }
            if (source.type === "mp4" || source.type === "hls") {
              stage.innerHTML = `<video controls autoplay playsinline src="${esc(safeUrl.href)}">Browser tidak mendukung pemutaran video ini.</video>`;
            } else {
              if (source.type === "pixeldrain") safeUrl.pathname = safeUrl.pathname.replace("/u/", "/api/file/");
              stage.innerHTML = `<iframe title="Pemutar ${esc(source.server || "video")}" src="${esc(safeUrl.href)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe>`;
            }
          };
          $(".source-choice", links)?.addEventListener("click", (event) => {
            const choice = event.target.closest("[data-source]");
            if (choice) playSource(sources[Number(choice.dataset.source)]);
          });
          if (episode.preferred_stream) playSource(episode.preferred_stream);
        } catch (error) { links.innerHTML = `<p class="dialog-loading">${esc(error.message)}</p>`; }
      });
      if (resumeEpisodeId) {
        const resumeButton = [...content.querySelectorAll("[data-episode]")].find((button) => button.dataset.episode === resumeEpisodeId);
        resumeButton?.click();
      }
    } catch (error) {
      content.innerHTML = `<span class="section-kicker">DETAIL ANIME</span><h2>${esc(title)}</h2><p class="dialog-loading">${esc(error.message)}</p>`;
    }
  }

  function renderMangaDetail(manga, resumeChapterId = "") {
    const dialog = getDialog();
    const content = $(".dialog-content", dialog);
    const chapters = Array.isArray(manga.chapters) ? manga.chapters : [];
    content.innerHTML = `<span class="section-kicker">${esc(manga.type || "KOMIK")}${manga.status ? ` · ${esc(manga.status)}` : ""}</span><h2>${esc(manga.title || "Komik")}</h2>${manga.alternative_title ? `<p class="dialog-loading">${esc(manga.alternative_title)}</p>` : ""}${manga.synopsis ? `<p class="dialog-synopsis">${esc(manga.synopsis)}</p>` : ""}<div class="detail-actions">${favoriteButton("comic", manga.slug)}</div><div class="manga-meta">${manga.author ? `<span>Author <b>${esc(manga.author)}</b></span>` : ""}${manga.genres?.length ? `<span>Genre <b>${esc(manga.genres.join(", "))}</b></span>` : ""}<span>Chapter <b>${esc(manga.total_chapters ?? chapters.length)}</b></span></div><h3>Daftar chapter</h3><div class="dialog-chapters"></div><button class="load-chapters" type="button" ${chapters.length <= 60 ? "hidden" : ""}>Tampilkan chapter lainnya</button><div class="comic-reader"></div>`;
    const mangaFavorite = $(".favorite-toggle", content);
    mangaFavorite?.addEventListener("click", () => toggleFavorite({ mediaType: "comic", slug: manga.slug, title: manga.title || "Komik", thumbnail: manga.thumbnail || null }, mangaFavorite));
    const chapterList = $(".dialog-chapters", content);
    let renderedCount = 0;
    const appendChapters = () => {
      const next = chapters.slice(renderedCount, renderedCount + 60);
      chapterList.insertAdjacentHTML("beforeend", next.map((chapter) => `<button class="chapter-button" type="button" data-chapter="${esc(chapter.slug)}">${esc(chapter.title || `Chapter ${chapter.number ?? ""}`)}<span>${esc(chapter.date || "")}</span></button>`).join(""));
      renderedCount += next.length;
      $(".load-chapters", content).hidden = renderedCount >= chapters.length;
    };
    if (chapters.length) appendChapters();
    else chapterList.innerHTML = '<p class="dialog-loading">Chapter belum tersedia.</p>';
    $(".load-chapters", content)?.addEventListener("click", appendChapters);
    chapterList.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-chapter]");
      if (button) await readMangaChapter(button.dataset.chapter, manga);
    });
    if (resumeChapterId) {
      while (renderedCount < chapters.length && ![...chapterList.querySelectorAll("[data-chapter]")].some((button) => button.dataset.chapter === resumeChapterId)) appendChapters();
      [...chapterList.querySelectorAll("[data-chapter]")].find((button) => button.dataset.chapter === resumeChapterId)?.click();
    }
    if (!dialog.open) dialog.showModal();
  }

  async function openManga(slug, resumeChapterId = "") {
    if (!slug) return;
    const dialog = getDialog();
    const content = $(".dialog-content", dialog);
    content.innerHTML = '<p class="dialog-loading">Memuat detail komik...</p>';
    if (!dialog.open) dialog.showModal();
    try { renderMangaDetail(await request(`/api/manga/${encodeURIComponent(slug)}`), resumeChapterId); }
    catch (error) { content.innerHTML = `<p class="dialog-loading">${esc(error.message)}</p>`; }
  }

  async function readMangaChapter(slug, manga) {
    const content = $(".dialog-content", getDialog());
    content.innerHTML = '<p class="dialog-loading">Memuat halaman chapter...</p>';
    try {
      const chapter = await request(`/api/manga/chapter/${encodeURIComponent(slug)}`);
      saveActivity({ mediaType: "comic", slug: manga.slug, title: manga.title || "Komik", thumbnail: manga.thumbnail || null, positionId: chapter.slug || slug, positionTitle: chapter.title || "Chapter" });
      const pageButtons = (position, item) => item ? `<button type="button" class="reader-nav-button" data-page="${esc(item.slug)}">${position === "prev" ? "← Sebelumnya" : "Berikutnya →"}</button>` : '<span></span>';
      const pages = (chapter.images || []).map((url, index) => {
        const image = imageUrl(url);
        return image ? `<img class="comic-page" loading="${index < 3 ? "eager" : "lazy"}" decoding="async" src="${esc(image)}" alt="${esc(chapter.title)} — halaman ${index + 1}" referrerpolicy="no-referrer">` : "";
      }).join("");
      content.innerHTML = `<div class="reader-toolbar"><button type="button" class="reader-back">← Daftar chapter</button><span>${esc(manga.title || chapter.manga?.title || "Komik")}</span></div><h2 class="reader-title">${esc(chapter.title || "Chapter")}</h2><div class="reader-navigation">${pageButtons("prev", chapter.prev)}${pageButtons("next", chapter.next)}</div><div class="comic-pages">${pages || '<p class="dialog-loading">Halaman chapter tidak tersedia.</p>'}</div><div class="reader-navigation reader-navigation-bottom">${pageButtons("prev", chapter.prev)}${pageButtons("next", chapter.next)}</div>`;
      $(".reader-back", content).addEventListener("click", () => renderMangaDetail(manga));
      content.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => readMangaChapter(button.dataset.page, manga)));
      $(".dialog-panel", getDialog()).scrollTop = 0;
    } catch (error) { content.innerHTML = `<p class="dialog-loading">${esc(error.message)}</p><button class="reader-back" type="button">Kembali</button>`; $(".reader-back", content).addEventListener("click", () => renderMangaDetail(manga)); }
  }

  function openAuthDialog(mode = "login") {
    let dialog = $("#auth-dialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "auth-dialog";
      dialog.className = "anime-dialog auth-dialog";
      document.body.append(dialog);
      dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    }
    const accountMode = mode === "account";
    const resetMode = mode === "reset";
    const title = accountMode ? "Akun ZENKAINIME" : resetMode ? "Reset password" : mode === "register" ? "Buat akun" : "Masuk";
    dialog.innerHTML = `<form method="dialog" class="dialog-panel auth-panel"><button class="dialog-close" aria-label="Tutup" type="submit">x</button><span class="section-kicker">AKUN PERSONAL</span><h2>${title}</h2>${accountMode
      ? `<p class="dialog-synopsis">Masuk sebagai <strong>${esc(authState.email)}</strong></p><button class="auth-submit logout-button" type="button" id="logout-button">Keluar dari akun</button>`
      : `<p class="dialog-synopsis">Simpan favorit dan progres anime serta komik di akun emailmu.</p><label class="auth-field">Email<input id="auth-email" type="email" autocomplete="email" required placeholder="nama@email.com"></label>${resetMode ? "" : `<label class="auth-field">Password<input id="auth-password" type="password" minlength="6" autocomplete="${mode === "register" ? "new-password" : "current-password"}" required placeholder="Minimal 6 karakter"></label>`}<p class="auth-message" id="auth-message" role="status"></p><button class="auth-submit" type="button" id="auth-submit">${resetMode ? "Kirim tautan reset" : mode === "register" ? "Buat akun" : "Masuk"}</button><div class="auth-switch">${resetMode ? '<button type="button" data-auth-mode="login">Kembali ke masuk</button>' : mode === "register" ? '<span>Sudah punya akun?</span> <button type="button" data-auth-mode="login">Masuk</button>' : '<button type="button" data-auth-mode="reset">Lupa password?</button><span>Belum punya akun?</span> <button type="button" data-auth-mode="register">Daftar</button>'}</div>`}</form>`;
    if (!dialog.open) dialog.showModal();
    dialog.querySelectorAll("[data-auth-mode]").forEach((button) => button.addEventListener("click", () => openAuthDialog(button.dataset.authMode)));
    $("#logout-button", dialog)?.addEventListener("click", () => { clearSession(); dialog.close(); toast("Kamu sudah keluar."); });
    $("#auth-submit", dialog)?.addEventListener("click", async () => {
      const email = $("#auth-email", dialog).value.trim();
      const password = $("#auth-password", dialog)?.value || "";
      const message = $("#auth-message", dialog);
      const submit = $("#auth-submit", dialog);
      if (!email || (!resetMode && !password)) { message.textContent = "Isi email dan password terlebih dahulu."; return; }
      submit.disabled = true;
      message.textContent = "Menghubungkan ke akun...";
      try {
        const response = await fetch(`/api/auth/${resetMode ? "password-reset" : mode}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(resetMode ? { email } : { email, password }) });
        const result = await response.json();
        if (!response.ok || !result.status) throw new Error(result.message || "Login gagal.");
        if (resetMode) { message.textContent = result.message; return; }
        setSession(result.data);
        dialog.close();
        await loadAccount();
        toast(result.message || "Berhasil masuk.");
      } catch (error) {
        message.textContent = error.message || "Login gagal.";
      } finally { submit.disabled = false; }
    });
    dialog.querySelector(".auth-panel").addEventListener("submit", (event) => {
      event.preventDefault();
      $("#auth-submit", dialog)?.click();
    });
  }

  async function removeFavoriteFromLibrary(button) {
    const item = button.closest(".library-card");
    const mediaType = button.dataset.removeType;
    const slug = button.dataset.removeSlug;
    await toggleFavorite({ mediaType, slug, title: item?.dataset.libraryTitle || "Favorit", thumbnail: null }, button);
  }

  document.addEventListener("click", (event) => {
    const removeButton = event.target.closest("[data-remove-type]");
    if (removeButton) { event.preventDefault(); event.stopPropagation(); removeFavoriteFromLibrary(removeButton); return; }
    const item = event.target.closest(".anime-card");
    if (item) openAnime(item.dataset.slug, item.dataset.title);
    const manga = event.target.closest(".manga-card");
    if (manga) openManga(manga.dataset.manga);
    const libraryItem = event.target.closest(".library-card");
    if (libraryItem) {
      if (libraryItem.dataset.libraryType === "comic") openManga(libraryItem.dataset.librarySlug, libraryItem.dataset.resumeId);
      else openAnime(libraryItem.dataset.librarySlug, libraryItem.dataset.libraryTitle, libraryItem.dataset.resumeId);
    }
    if (event.target.closest("[data-auth-open]")) openAuthDialog("login");
    const nav = event.target.closest(".nav-link");
    if (nav) {
      document.querySelectorAll(".nav-link").forEach((link) => link.classList.toggle("active", link === nav));
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches(".anime-card")) {
      event.preventDefault();
      openAnime(event.target.dataset.slug, event.target.dataset.title);
    }
    if ((event.key === "Enter" || event.key === " ") && event.target.matches(".manga-card")) {
      event.preventDefault();
      openManga(event.target.dataset.manga);
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); $("#search").focus(); }
    if (event.key === "Escape") $("#anime-dialog")?.close();
  });

  const search = $("#search");
  let searchTimer;
  let searchSection;
  search.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    const query = search.value.trim();
    if (query.length < 2) { searchSection?.remove(); searchSection = null; return; }
    searchTimer = window.setTimeout(async () => {
      if (!searchSection) {
        searchSection = document.createElement("section");
        searchSection.className = "section search-results";
        searchSection.innerHTML = '<div class="section-heading"><div><span class="section-kicker">HASIL PENCARIAN</span><h2 class="search-title"></h2></div><button class="text-link clear-search" type="button">Tutup ×</button></div><div class="anime-grid search-grid"></div>';
        $(".section", $("#ongoing").parentElement).before(searchSection);
        $(".clear-search", searchSection).addEventListener("click", () => { searchSection.remove(); searchSection = null; search.value = ""; });
      }
      $(".search-title", searchSection).textContent = `Hasil untuk “${query}”`;
      $(".search-grid", searchSection).innerHTML = '<div class="loading-state">Mencari anime...</div>';
      searchSection.scrollIntoView({ behavior: "smooth", block: "start" });
      try {
        const results = itemsFrom(await request(`/search/${encodeURIComponent(query)}`));
        if (search.value.trim() !== query) return;
        $(".search-grid", searchSection).innerHTML = results.length ? results.slice(0, 20).map(card).join("") : '<div class="empty-state">Tidak ada anime yang cocok dengan pencarian ini.</div>';
      } catch (error) { $(".search-grid", searchSection).innerHTML = `<div class="empty-state">${esc(error.message)}</div>`; }
    }, 350);
  });

  $("#manga-type").addEventListener("change", (event) => {
    mangaState.type = event.target.value;
    loadManga(true);
  });
  $("#manga-more").addEventListener("click", () => loadManga());
  document.querySelectorAll("[data-list-view]").forEach((button) => {
    button.addEventListener("click", () => toggleAnimeList(button.dataset.listView, button));
  });
  $("#latest-more").addEventListener("click", () => loadLatestPage(latestState.page + 1));
  $("#auth-button").addEventListener("click", () => openAuthDialog(authState.idToken ? "account" : "login"));
  if (authState.email) $("#auth-button").textContent = authState.email.split("@")[0] || "Akun";

  load("/ongoing", "#ongoing-cards");
  loadLatestPage(1);
  load("/movie", "#movie-cards");
  loadManga(true);
  if (authState.idToken) loadAccount();
  else paintLibrary();
})();
