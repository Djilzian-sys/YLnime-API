const FIREBASE_CONFIG = Object.freeze({
  apiKey: process.env.FIREBASE_WEB_API_KEY || "AIzaSyBoi3uxBMW-4ZOurqhjVNLXcrnkDTL8lUs",
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || "zenkai-nime.firebaseapp.com",
  projectId: process.env.FIREBASE_PROJECT_ID || "zenkai-nime",
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "zenkai-nime.firebasestorage.app",
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "37374264063",
  appId: process.env.FIREBASE_APP_ID || "1:37374264063:web:d290fe511f1fd8c11602ca",
  measurementId: process.env.FIREBASE_MEASUREMENT_ID || "G-HJEME1Z444",
});

module.exports = { FIREBASE_CONFIG };
