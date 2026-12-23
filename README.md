# Pengajuan Refund

Web untuk owner toko mengajukan refund per IMEI:

1. Owner isi **nama toko**.
2. Owner isi **daftar IMEI**: ketik manual atau upload Excel (bisa banyak).
3. Owner upload **foto IMEI** (1 foto = 1 IMEI). Web membaca IMEI di foto (barcode lalu OCR) dan mencocokkannya otomatis dengan daftar.
4. Tombol **Kirim** baru aktif kalau semua IMEI sudah cocok dengan fotonya.
5. Foto disimpan di **Google Drive**, data disimpan di **Google Sheet**.
6. Admin membuka `admin.html` untuk melihat data dan **export Excel** (nama toko + IMEI).

```
index.html            halaman owner toko
admin.html            halaman admin (pakai password)
css/style.css
js/config.js          << isi API_URL di sini
js/imei.js            validasi & pencocokan IMEI
js/scanner.js         baca barcode / OCR dari foto
js/app.js             logika halaman owner
js/admin.js           logika halaman admin
apps-script/Code.gs   backend (di-copy ke Google Apps Script, TIDAK ikut dipakai GitHub)
```

---

## Langkah 1: Siapkan backend (Google Apps Script)

1. Buka https://script.google.com, lalu klik **New project**.
2. Hapus isi `Code.gs` bawaan, lalu **copy-paste seluruh isi** `apps-script/Code.gs`. Klik **Save**.
3. Di toolbar, pilih fungsi **`setup`** lalu klik **Run**. Izinkan akses (Review permissions, pilih akun, Advanced, Go to project, Allow).
   - Ini membuat folder Drive **"Pengajuan Refund - Foto IMEI"** dan Sheet **"Pengajuan Refund - Data"** di dalamnya.
   - Link folder & sheet muncul di **Execution log**.
4. Ganti password admin: menu **Project Settings** (ikon gerigi), lalu **Script Properties**, ubah nilai `ADMIN_PASSWORD`.
5. Klik **Deploy**, lalu **New deployment**. Pilih tipe **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Klik **Deploy**, lalu copy **Web app URL** (berakhiran `/exec`).
6. Buka `js/config.js`, lalu isi:
   ```js
   API_URL: 'https://script.google.com/macros/s/XXXXXXXX/exec'
   ```

> Kalau nanti `Code.gs` diubah: **Deploy**, lalu **Manage deployments**, klik ikon edit, pilih Version **New version**, lalu **Deploy**. URL tetap sama.

## Langkah 2: Hosting di GitHub Pages

1. Buat repository baru di GitHub (misal `pengajuan-refund`), **Public**.
2. Upload semua file di folder ini (boleh tanpa folder `apps-script`) lewat **Add file** lalu **Upload files**, kemudian **Commit**.
3. Buka **Settings**, lalu **Pages**. Di Source pilih **Deploy from a branch**, Branch **main** dan folder **/ (root)**, lalu **Save**.
4. Tunggu 1–2 menit. Web aktif di:
   - Owner toko: `https://<username>.github.io/pengajuan-refund/`
   - Admin: `https://<username>.github.io/pengajuan-refund/admin.html`

## Cara pakai

**Owner toko**
- Excel: semua sel berisi nomor 15 digit akan diambil sebagai IMEI. Ada tombol *Download template Excel*.
- IMEI dicek otomatis: harus 15 digit. Kalau digit terakhir (check digit) tidak cocok, IMEI tetap masuk tapi diberi tanda ⚠ sebagai peringatan kemungkinan salah ketik.
- Foto yang paling mudah dibaca: **stiker barcode di dus** atau **screenshot layar `*#06#`**. Foto harus jelas, tidak buram, dan tidak miring jauh.
- Foto yang tidak cocok muncul di daftar "Foto yang tidak cocok" beserta alasannya. Owner bisa juga upload foto per baris IMEI.
- IMEI yang sudah pernah diajukan sebelumnya akan ditolak server.

**Admin**
- Masuk dengan password dari Script Properties.
- Filter per tanggal, nama toko, atau IMEI, lalu klik **Export Excel**. Kolom: No, Tanggal, ID Pengajuan, Nama Toko, IMEI, Link Foto.
- Data mentah juga bisa dibuka langsung di Google Sheet "Pengajuan Refund - Data".

## Catatan

- Pembacaan foto berjalan di browser HP/PC owner, jadi tidak ada biaya server. Saat pertama kali OCR dipakai, browser mengunduh data OCR (sekitar beberapa MB), berikutnya lebih cepat.
- Foto dikompres ke maksimal 1600px sebelum diupload supaya hemat kuota dan cepat.
- URL Apps Script terlihat publik di `config.js`. Siapa pun yang tahu URL bisa mengirim pengajuan, tapi **data hanya bisa dibaca dengan password admin**.
- Kuota Google gratis: ruang Drive akun Google kamu (15 GB bersama Gmail) dan batas harian Apps Script. Untuk ratusan pengajuan per hari biasanya cukup.
