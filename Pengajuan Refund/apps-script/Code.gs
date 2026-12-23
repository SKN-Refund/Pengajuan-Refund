/**
 * Backend Pengajuan Refund (Google Apps Script).
 * - Foto disimpan di Google Drive: folder "Pengajuan Refund - Foto IMEI/<Toko> - <waktu>/<IMEI>.jpg"
 * - Data disimpan di Google Sheet "Pengajuan Refund - Data" (di folder yang sama)
 *
 * Cara pakai: lihat README.md. Jalankan fungsi setup() sekali, lalu Deploy sebagai Web App.
 */

const SHEET_NAME = 'Data';
const HEADERS = ['Tanggal', 'ID Pengajuan', 'Nama Toko', 'IMEI', 'Nama File', 'Link Foto', 'File ID'];
const COL_IMEI = 4;
const MAX_IMEI_PER_PENGAJUAN = 500;
const PROPS = PropertiesService.getScriptProperties();

/** Jalankan SEKALI dari editor Apps Script untuk membuat folder & sheet. */
function setup() {
  let folderId = PROPS.getProperty('ROOT_FOLDER_ID');
  if (!folderId) {
    folderId = DriveApp.createFolder('Pengajuan Refund - Foto IMEI').getId();
    PROPS.setProperty('ROOT_FOLDER_ID', folderId);
  }
  let sheetId = PROPS.getProperty('SHEET_ID');
  if (!sheetId) {
    const ss = SpreadsheetApp.create('Pengajuan Refund - Data');
    sheetId = ss.getId();
    PROPS.setProperty('SHEET_ID', sheetId);
    const sh = ss.getSheets()[0];
    sh.setName(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('B:G').setNumberFormat('@');
    DriveApp.getFileById(sheetId).moveTo(DriveApp.getFolderById(folderId));
  }
  if (!PROPS.getProperty('ADMIN_PASSWORD')) {
    PROPS.setProperty('ADMIN_PASSWORD', 'ganti-password-ini');
  }
  Logger.log('Folder foto : https://drive.google.com/drive/folders/' + folderId);
  Logger.log('Sheet data  : https://docs.google.com/spreadsheets/d/' + sheetId);
  Logger.log('Password admin sekarang: ' + PROPS.getProperty('ADMIN_PASSWORD') +
    '  (ganti di Project Settings > Script Properties > ADMIN_PASSWORD)');
}

function doGet() {
  return json({ ok: true, message: 'API Pengajuan Refund aktif.' });
}

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    switch (req.action) {
      case 'begin': return json(begin(req));
      case 'upload': return json(upload(req));
      case 'list': return json(list(req));
      default: return json({ ok: false, error: 'Aksi tidak dikenal.' });
    }
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err) });
  }
}

/* ---------- Aksi ---------- */

/** Mulai pengajuan: cek IMEI belum pernah diajukan, buat folder pengajuan. */
function begin(req) {
  const toko = cleanToko(req.toko);
  const imeis = Array.isArray(req.imeis) ? req.imeis.map(String) : [];
  if (!toko) return { ok: false, error: 'Nama toko wajib diisi.' };
  if (!imeis.length) return { ok: false, error: 'Daftar IMEI kosong.' };
  if (imeis.length > MAX_IMEI_PER_PENGAJUAN) return { ok: false, error: 'Maksimal ' + MAX_IMEI_PER_PENGAJUAN + ' IMEI per pengajuan.' };
  const bad = imeis.filter(i => !isValidImei(i));
  if (bad.length) return { ok: false, error: 'IMEI tidak valid: ' + bad.slice(0, 5).join(', ') };

  const existing = existingImeis();
  const duplicates = imeis.filter(i => existing.has(i));
  if (duplicates.length) {
    return { ok: false, duplicates: duplicates, error: duplicates.length + ' IMEI sudah pernah diajukan: ' + duplicates.slice(0, 5).join(', ') };
  }

  const stamp = Utilities.formatDate(new Date(), tz(), 'yyyyMMdd-HHmmss');
  const submissionId = 'RF-' + stamp + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const folder = rootFolder().createFolder(toko + ' - ' + stamp);
  return { ok: true, submissionId: submissionId, folderId: folder.getId() };
}

/** Simpan 1 foto + 1 baris data. */
function upload(req) {
  const imei = String(req.imei || '');
  const toko = cleanToko(req.toko);
  if (!isValidImei(imei)) return { ok: false, error: 'IMEI tidak valid.' };
  if (!toko || !req.submissionId || !req.folderId || !req.data) return { ok: false, error: 'Data tidak lengkap.' };

  const folder = DriveApp.getFolderById(req.folderId);
  const parents = folder.getParents();
  if (!parents.hasNext() || parents.next().getId() !== rootFolder().getId()) {
    return { ok: false, error: 'Folder pengajuan tidak valid.' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (existingImeis().has(imei)) return { ok: false, duplicate: true, error: 'IMEI sudah pernah diajukan.' };

    const mime = /^image\/(jpeg|png|webp)$/.test(req.mime) ? req.mime : 'image/jpeg';
    const name = imei + (mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg');
    const blob = Utilities.newBlob(Utilities.base64Decode(req.data), mime, name);
    const file = folder.createFile(blob);

    const sh = sheet();
    const row = sh.getLastRow() + 1;
    const range = sh.getRange(row, 1, 1, HEADERS.length);
    range.setNumberFormats([['yyyy-mm-dd hh:mm:ss', '@', '@', '@', '@', '@', '@']]);
    range.setValues([[new Date(), String(req.submissionId), toko, imei, name, file.getUrl(), file.getId()]]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** Data untuk admin (butuh password). */
function list(req) {
  if (!req.password || req.password !== PROPS.getProperty('ADMIN_PASSWORD')) {
    return { ok: false, error: 'Password salah.' };
  }
  const sh = sheet();
  const n = sh.getLastRow() - 1;
  if (n < 1) return { ok: true, rows: [] };
  const values = sh.getRange(2, 1, n, HEADERS.length).getValues();
  const zone = tz();
  const rows = values.map(v => ({
    tanggal: v[0] instanceof Date ? Utilities.formatDate(v[0], zone, 'yyyy-MM-dd HH:mm:ss') : String(v[0]),
    id: String(v[1]),
    toko: String(v[2]),
    imei: String(v[3]),
    link: String(v[5]),
  }));
  return { ok: true, rows: rows };
}

/* ---------- Helper ---------- */

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function tz() {
  return Session.getScriptTimeZone() || 'Asia/Jakarta';
}

function rootFolder() {
  const id = PROPS.getProperty('ROOT_FOLDER_ID');
  if (!id) throw new Error('Backend belum di-setup. Jalankan fungsi setup() di Apps Script.');
  return DriveApp.getFolderById(id);
}

function sheet() {
  const id = PROPS.getProperty('SHEET_ID');
  if (!id) throw new Error('Backend belum di-setup. Jalankan fungsi setup() di Apps Script.');
  return SpreadsheetApp.openById(id).getSheetByName(SHEET_NAME);
}

function existingImeis() {
  const sh = sheet();
  const n = sh.getLastRow() - 1;
  if (n < 1) return new Set();
  return new Set(sh.getRange(2, COL_IMEI, n, 1).getDisplayValues().map(r => String(r[0]).trim()));
}

function cleanToko(s) {
  return String(s || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

// Hanya cek format 15 digit. IMEI yang check digit-nya tidak cocok tetap diterima
// (di web sudah diberi peringatan ke owner).
function isValidImei(s) {
  return /^\d{15}$/.test(s);
}
