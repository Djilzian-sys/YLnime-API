# Akun email, favorit, dan progres

ZENKAINIME memakai Firebase Authentication untuk akun email/password. API akun memverifikasi Firebase ID token melalui Firebase Admin SDK, lalu menyimpan data ke Cloud Firestore di `users/{uid}`. Password tidak disimpan aplikasi.

## Konfigurasi Firebase

1. Aktifkan **Authentication → Sign-in method → Email/Password** pada project `zenkai-nime`.
2. Buat service account untuk backend dan beri role IAM **Cloud Datastore User** pada project/database Firestore.
3. Untuk server lokal, set `FIREBASE_SERVICE_ACCOUNT_PATH` ke path file JSON service account sebelum menjalankan `npm start`.
4. Untuk deployment, simpan seluruh JSON service account pada environment variable `FIREBASE_SERVICE_ACCOUNT`. Jangan letakkan private key di kode frontend atau commit ke Git.
5. Gunakan `FIRESTORE_DATABASE_ID=default` untuk database yang dibuat untuk ZENKAINIME.
6. Tambahkan `localhost` dan domain website produksi di **Authentication → Settings → Authorized domains**.

`src/constant/firebase.js` berisi konfigurasi web Firebase. Nilai ini bukan service account dan tidak memberi akses Admin ke database.

## Firestore Security Rules

Aturan di `firestore.rules` membatasi akses klien langsung menurut UID. Route akun di backend menggunakan Admin SDK; karena itu Firestore Security Rules tidak mengevaluasi operasi backend tersebut. Backend wajib memverifikasi ID token dan hanya memakai UID dari token terverifikasi sebagai path dokumen. Service account harus diberi IAM role minimum yang diperlukan.

## Data akun

- `users/{uid}/favorites/{anime|comic}_{slug}`: judul anime atau komik favorit.
- `users/{uid}/activity/{anime|comic}_{slug}`: episode anime atau chapter komik terakhir yang dibuka.
