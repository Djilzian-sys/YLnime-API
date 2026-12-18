const fs = require("fs");
const path = require("path");
const { cert, getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");
const { FIREBASE_CONFIG } = require("../constant/firebase");

function readServiceAccount() {
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  if (raw) {
    const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    return JSON.parse(json);
  }

  const configuredPath = String(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "").trim();
  if (configuredPath) {
    const absolutePath = path.resolve(configuredPath);
    return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
  }

  const error = new Error("Set FIREBASE_SERVICE_ACCOUNT or FIREBASE_SERVICE_ACCOUNT_PATH for Firebase Admin.");
  error.status = 503;
  throw error;
}

function getAdminApp() {
  const existing = getApps().find((app) => app.name === "[DEFAULT]");
  if (existing) return existing;

  const serviceAccount = readServiceAccount();
  if (serviceAccount.project_id !== FIREBASE_CONFIG.projectId) {
    const error = new Error(`Firebase service account project_id must be ${FIREBASE_CONFIG.projectId}.`);
    error.status = 503;
    throw error;
  }

  return initializeApp({
    credential: cert(serviceAccount),
    projectId: FIREBASE_CONFIG.projectId,
  });
}

function getAdminAuth() {
  return getAuth(getAdminApp());
}

function getAdminFirestore() {
  const databaseId = process.env.FIRESTORE_DATABASE_ID || "default";
  return getFirestore(getAdminApp(), databaseId);
}

module.exports = { getAdminAuth, getAdminFirestore };
