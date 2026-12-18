const { getAdminAuth } = require("../helper/firebaseAdmin");

// Verify the Firebase ID token before using its UID to access the account's data.
async function requireUser(req, res, next) {
  const header = String(req.headers.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return res.status(401).json({ status: false, message: "Silakan masuk untuk melanjutkan.", data: null });
  try {
    const claims = await getAdminAuth().verifyIdToken(token);
    req.user = { uid: claims.uid, email: claims.email || "" };
    return next();
  } catch (error) {
    if (error.status === 503) return res.status(503).json({ status: false, message: error.message, data: null });
    if (String(error.code || "").startsWith("auth/")) {
      return res.status(401).json({ status: false, message: "Sesi login tidak valid atau sudah berakhir. Silakan masuk kembali.", data: null });
    }
    console.error("[Firebase Admin Auth]", error.message);
    return res.status(503).json({ status: false, message: "Firebase Admin tidak dapat memverifikasi sesi. Periksa kredensial service account server.", data: null });
  }
}

module.exports = requireUser;
