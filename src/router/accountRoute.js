const express = require("express");
const requireUser = require("../middleware/requireUser");
const { listUserCollection, putUserDocument, deleteUserDocument } = require("../helper/firestoreRest");

const router = express.Router();
const MEDIA_TYPES = new Set(["anime", "comic"]);
const SLUG_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}._~-]{0,299}$/u;
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function validMedia(body) {
  const mediaType = String(body?.mediaType || "").toLowerCase();
  const slug = String(body?.slug || "").trim();
  const title = String(body?.title || "").trim();
  if (!MEDIA_TYPES.has(mediaType)) return { error: "Tipe media harus anime atau comic." };
  if (!SLUG_PATTERN.test(slug)) return { error: "ID judul tidak valid." };
  if (!title || title.length > 240) return { error: "Judul wajib diisi dan maksimal 240 karakter." };
  const thumbnail = String(body?.thumbnail || "").trim();
  // Some catalogue sources return HTTP or relative image URLs. A cover is
  // optional, so don't block saving a favorite when its image URL is unusable.
  return { mediaType, slug, title, thumbnail: /^https:\/\//i.test(thumbnail) ? thumbnail : null };
}

router.use(requireUser);

router.get("/", asyncRoute(async (req, res) => {
  const [favorites, activity] = await Promise.all([
    listUserCollection(req.user.uid, "favorites"),
    listUserCollection(req.user.uid, "activity"),
  ]);
  res.json({
    status: true,
    message: "Data akun berhasil diambil.",
    data: { uid: req.user.uid, email: req.user.email || "", favorites, activity },
  });
}));

router.put("/favorites", asyncRoute(async (req, res) => {
  const media = validMedia(req.body);
  if (media.error) return res.status(400).json({ status: false, message: media.error, data: null });
  const id = `${media.mediaType}_${media.slug}`;
  const now = new Date().toISOString();
  const saved = await putUserDocument(req.user.uid, "favorites", id, {
    id,
    ...media,
    createdAt: now,
    updatedAt: now,
  });
  res.json({ status: true, message: "Ditambahkan ke favorit.", data: saved });
}));

router.delete("/favorites/:mediaType/:slug", asyncRoute(async (req, res) => {
  const mediaType = String(req.params.mediaType || "").toLowerCase();
  const slug = String(req.params.slug || "");
  if (!MEDIA_TYPES.has(mediaType) || !SLUG_PATTERN.test(slug)) {
    return res.status(400).json({ status: false, message: "ID favorit tidak valid.", data: null });
  }
  await deleteUserDocument(req.user.uid, "favorites", `${mediaType}_${slug}`);
  res.json({ status: true, message: "Dihapus dari favorit.", data: null });
}));

router.put("/activity", asyncRoute(async (req, res) => {
  const media = validMedia(req.body);
  if (media.error) return res.status(400).json({ status: false, message: media.error, data: null });
  const positionId = String(req.body?.positionId || "").trim();
  const positionTitle = String(req.body?.positionTitle || "").trim();
  if (!SLUG_PATTERN.test(positionId) || positionTitle.length > 240) {
    return res.status(400).json({ status: false, message: "Episode atau chapter tidak valid.", data: null });
  }
  const id = `${media.mediaType}_${media.slug}`;
  const value = {
    id,
    ...media,
    positionId,
    positionTitle,
    updatedAt: new Date().toISOString(),
  };
  await putUserDocument(req.user.uid, "activity", id, value);
  res.json({
    status: true,
    message: "Progres tontonan dan bacaan tersimpan.",
    data: { id, ...media, positionId, positionTitle },
  });
}));

module.exports = router;
