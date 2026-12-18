const axios = require("axios");
const { FIREBASE_CONFIG } = require("../constant/firebase");

const IDENTITY_URL = "https://identitytoolkit.googleapis.com/v1";
const SECURE_TOKEN_URL = "https://securetoken.googleapis.com/v1/token";

function apiKey() {
  const value = String(FIREBASE_CONFIG.apiKey || "").trim();
  if (!value) {
    const error = new Error("Login email belum dikonfigurasi di server.");
    error.status = 503;
    throw error;
  }
  return value;
}

function firebaseError(error, operation) {
  const code = String(error.response?.data?.error?.message || "");
  const upstreamStatus = Number(error.response?.status || 0);
  const messages = {
    EMAIL_EXISTS: [409, "Email sudah terdaftar."],
    INVALID_EMAIL: [400, "Format email tidak valid."],
    WEAK_PASSWORD: [400, "Password minimal 6 karakter."],
    MISSING_EMAIL: [400, "Alamat email belum diisi."],
    MISSING_PASSWORD: [400, "Password belum diisi."],
    EMAIL_NOT_FOUND: [401, "Email atau password salah."],
    INVALID_PASSWORD: [401, "Email atau password salah."],
    INVALID_LOGIN_CREDENTIALS: [401, "Email atau password salah."],
    USER_DISABLED: [403, "Akun ini dinonaktifkan."],
    TOO_MANY_ATTEMPTS_TRY_LATER: [429, "Terlalu banyak percobaan. Coba lagi nanti."],
    EXPIRED_OOB_CODE: [400, "Tautan verifikasi sudah kedaluwarsa."],
    OPERATION_NOT_ALLOWED: [503, "Aktifkan Email/Password pada Firebase Authentication → Sign-in method."],
    ADMIN_ONLY_OPERATION: [503, "Aktifkan provider Email/Password pada Firebase Authentication."],
    CONFIGURATION_NOT_FOUND: [503, `Konfigurasi Authentication tidak ditemukan untuk project ${FIREBASE_CONFIG.projectId}. Pastikan API key dan Project ID berasal dari project Firebase yang sama, lalu buka Authentication → Get started.`],
    PROJECT_NOT_FOUND: [503, "Project Firebase pada konfigurasi website tidak ditemukan."],
    API_KEY_INVALID: [503, "Firebase Web API key tidak valid. Periksa Project settings → General."],
    INVALID_API_KEY: [503, "Firebase Web API key tidak valid. Periksa Project settings → General."],
    API_KEY_HTTP_REFERRER_BLOCKED: [503, "API key memblokir request server. Periksa Application restrictions pada Google Cloud API credentials."],
    API_KEY_SERVICE_BLOCKED: [503, "API key belum diizinkan memakai Identity Toolkit API."],
  };
  const [status, message] = messages[code] || [502, `Firebase menolak ${operation} (${code || `HTTP ${upstreamStatus || "tidak diketahui"}`}). Periksa konfigurasi Firebase Authentication.`];
  console.warn(`[FirebaseAuth] ${operation} failed: ${code || `HTTP ${upstreamStatus || "network error"}`}`);
  const result = new Error(message);
  result.status = status;
  return result;
}

async function identityRequest(method, body) {
  try {
    const response = await axios.post(`${IDENTITY_URL}/${method}?key=${encodeURIComponent(apiKey())}`, body, { timeout: 10000 });
    return response.data;
  } catch (error) {
    if (error.status === 503) throw error;
    throw firebaseError(error, method);
  }
}

function sendAuthResult(res, result, message) {
  return res.json({
    status: true,
    message,
    data: {
      idToken: result.idToken,
      refreshToken: result.refreshToken,
      expiresIn: Number(result.expiresIn) || 3600,
      localId: result.localId,
      email: result.email,
    },
  });
}

async function register(req, res, next) {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ status: false, message: "Masukkan alamat email yang valid.", data: null });
  if (password.length < 6) return res.status(400).json({ status: false, message: "Password minimal 6 karakter.", data: null });

  try {
    const result = await identityRequest("accounts:signUp", { email, password, returnSecureToken: true });
    let emailVerificationSent = false;
    try {
      await identityRequest("accounts:sendOobCode", { requestType: "VERIFY_EMAIL", idToken: result.idToken });
      emailVerificationSent = true;
    } catch (error) {
      console.warn("[auth] Email verifikasi tidak terkirim:", error.message);
    }
    return res.status(201).json({
      status: true,
      message: emailVerificationSent ? "Akun dibuat. Silakan cek email untuk verifikasi." : "Akun dibuat.",
      data: { ...result, emailVerificationSent },
    });
  } catch (error) { return next(error); }
}

async function login(req, res, next) {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (!email || !password) return res.status(400).json({ status: false, message: "Email dan password wajib diisi.", data: null });
  try {
    return sendAuthResult(res, await identityRequest("accounts:signInWithPassword", { email, password, returnSecureToken: true }), "Berhasil masuk.");
  } catch (error) { return next(error); }
}

async function refresh(req, res, next) {
  const refreshToken = String(req.body?.refreshToken || "").trim();
  if (!refreshToken) return res.status(400).json({ status: false, message: "Sesi login tidak ditemukan.", data: null });
  try {
    const response = await axios.post(`${SECURE_TOKEN_URL}?key=${encodeURIComponent(apiKey())}`, new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(), { timeout: 10000, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    const result = response.data;
    return res.json({
      status: true,
      message: "Sesi diperbarui.",
      data: { idToken: result.id_token, refreshToken: result.refresh_token, expiresIn: Number(result.expires_in) || 3600, localId: result.user_id, email: result.user_email },
    });
  } catch (error) { return next(error.status === 503 ? error : firebaseError(error, "refresh sesi")); }
}

async function passwordReset(req, res, next) {
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ status: false, message: "Masukkan alamat email yang valid.", data: null });
  try {
    await identityRequest("accounts:sendOobCode", { requestType: "PASSWORD_RESET", email });
    return res.json({ status: true, message: "Jika email terdaftar, tautan reset password akan dikirim.", data: null });
  } catch (error) {
    if (error.status >= 500) return next(error);
    return res.json({ status: true, message: "Jika email terdaftar, tautan reset password akan dikirim.", data: null });
  }
}

module.exports = { register, login, refresh, passwordReset };
