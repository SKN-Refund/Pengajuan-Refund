/* Logika IMEI: validasi, parsing, dan pencocokan teks hasil scan. */
const IMEI = (() => {
  // IMEI = 15 digit dengan check digit Luhn.
  function luhnValid(s) {
    if (!/^\d{15}$/.test(s)) return false;
    let sum = 0;
    for (let i = 0; i < 15; i++) {
      let d = +s[14 - i];
      if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    return sum % 10 === 0;
  }

  function normalize(raw) {
    return String(raw == null ? '' : raw).replace(/\D/g, '');
  }

  // Alasan ditolak, atau null kalau formatnya bisa diterima (15 digit).
  function invalidReason(digits) {
    if (digits.length !== 15) return `harus 15 digit (terbaca ${digits.length})`;
    return null;
  }

  // Peringatan (tetap boleh dipakai) kalau check digit tidak cocok.
  function checkWarning(digits) {
    if (luhnValid(digits)) return null;
    return 'digit terakhir (check digit) tidak cocok, kemungkinan ada angka salah ketik';
  }

  // Huruf yang sering salah dibaca OCR sebagai angka.
  const CONFUSABLE = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', i: '1', '|': '1', '!': '1', S: '5', s: '5', B: '8', Z: '2', z: '2', G: '6', b: '6', g: '9', q: '9', T: '7' };

  // Ubah teks bebas jadi beberapa "aliran digit" supaya IMEI yang dicetak
  // dengan spasi/strip/pindah baris tetap bisa ditemukan.
  function digitStreams(text) {
    const lines = String(text || '').split(/\r?\n/);
    const raw = lines.map(l => l.replace(/\D/g, ''));
    const mapped = lines.map(l => l.replace(/./g, c => CONFUSABLE[c] || c).replace(/\D/g, ''));
    return [raw.join('|'), raw.join(''), mapped.join('|'), mapped.join('')];
  }

  // IMEI dari daftar `expected` yang muncul di teks.
  function findMatches(text, expected) {
    if (!expected || !expected.length) return [];
    const streams = digitStreams(text);
    return expected.filter(imei => streams.some(s => s.includes(imei)));
  }

  // Semua nomor 15 digit valid-Luhn yang terbaca (untuk pesan "tidak ada di daftar").
  function findCandidates(text) {
    const out = new Set();
    for (const s of digitStreams(text).filter((_, i) => i % 2 === 0)) {
      for (const run of s.split('|')) {
        for (let i = 0; i + 15 <= run.length; i++) {
          const c = run.slice(i, i + 15);
          if (luhnValid(c)) out.add(c);
        }
      }
    }
    return [...out];
  }

  return { luhnValid, normalize, invalidReason, checkWarning, findMatches, findCandidates };
})();
