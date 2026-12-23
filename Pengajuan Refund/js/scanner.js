/* Membaca IMEI dari foto: barcode dulu (cepat & akurat), lalu OCR teks kalau perlu. */
const Scanner = (() => {
  let ocrWorker = null;
  let ocrLoading = null;
  let zxReader = null;

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('File bukan gambar yang bisa dibaca')); };
      img.src = url;
    });
  }

  function toCanvas(src, maxDim) {
    const w0 = src.naturalWidth || src.width;
    const h0 = src.naturalHeight || src.height;
    const s = Math.min(1, maxDim / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * s));
    c.height = Math.max(1, Math.round(h0 * s));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  function rotate90(src) {
    const c = document.createElement('canvas');
    c.width = src.height;
    c.height = src.width;
    const ctx = c.getContext('2d');
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(src, 0, 0);
    return c;
  }

  function grayData(canvas, x, y, w, h) {
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h).data;
    const g = new Uint8ClampedArray(w * h);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) {
      g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    }
    return g;
  }

  function getZxReader() {
    if (zxReader || !window.ZXing) return zxReader;
    const Z = window.ZXing;
    const hints = new Map();
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.EAN_13,
      Z.BarcodeFormat.ITF, Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.DATA_MATRIX,
    ]);
    zxReader = new Z.MultiFormatReader();
    zxReader.setHints(hints);
    return zxReader;
  }

  function zxDecodeResult(canvas, x, y, w, h) {
    const reader = getZxReader();
    if (!reader) return null;
    try {
      const Z = window.ZXing;
      const src = new Z.RGBLuminanceSource(grayData(canvas, x, y, w, h), w, h);
      const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(src));
      return reader.decodeWithState(bmp);
    } catch (e) {
      return null; // tidak ada barcode di area ini
    }
  }

  function zxDecode(canvas, x, y, w, h) {
    const r = zxDecodeResult(canvas, x, y, w, h);
    return r ? r.getText() : null;
  }

  // Dus HP biasanya punya beberapa barcode (IMEI 1, IMEI 2, EAN, ...). ZXing hanya
  // mengembalikan satu per panggilan, jadi barcode yang sudah terbaca ditutup putih
  // lalu gambar di-scan ulang sampai tidak ada barcode lagi.
  function decodeAll(src, onText, maxRounds = 14) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0);
    for (let round = 0; round < maxRounds; round++) {
      const res = zxDecodeResult(c, 0, 0, c.width, c.height);
      if (!res) return;
      if (onText(res.getText())) return; // sudah ketemu yang dicari
      const pts = res.getResultPoints().filter(Boolean);
      if (!pts.length) return;
      const xs = pts.map(p => p.getX());
      const ys = pts.map(p => p.getY());
      let x0 = Math.min(...xs), x1 = Math.max(...xs);
      let y0 = Math.min(...ys), y1 = Math.max(...ys);
      const bw = Math.max(10, x1 - x0);
      if (y1 - y0 < 4) {
        // Barcode 1D: titik hasil hanya di satu baris. Cari tinggi barcode dengan
        // membandingkan baris di atas/bawah dengan baris yang terbaca.
        [y0, y1] = barcodeRows(ctx, Math.round(x0), Math.round(x1), Math.round((y0 + y1) / 2), c.height);
      }
      const padX = bw * 0.06 + 4;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x0 - padX, y0 - 3, bw + padX * 2, y1 - y0 + 6);
    }
  }

  function barcodeRows(ctx, x0, x1, yRef, H) {
    const w = Math.max(1, x1 - x0);
    const row = y => grayData(ctx.canvas, x0, y, w, 1);
    const ref = row(yRef);
    const similar = y => {
      const r = row(y);
      let diff = 0;
      for (let i = 0; i < w; i++) diff += Math.abs(r[i] - ref[i]);
      return diff / w < 45;
    };
    let top = yRef, bot = yRef;
    const limit = Math.round(w * 0.6);
    while (top > 0 && yRef - top < limit && similar(top - 1)) top--;
    while (bot < H - 1 && bot - yRef < limit && similar(bot + 1)) bot++;
    return [top, bot];
  }

  // Potongan horizontal (stiker dus biasanya berisi beberapa barcode bertumpuk).
  function regions(canvas) {
    const { width: W, height: H } = canvas;
    const list = [];
    const sh = Math.round(H * 0.3);
    for (let k = 0; k < 5; k++) {
      const y = Math.min(H - sh, Math.round(H * 0.175 * k));
      list.push([0, y, W, sh]);
    }
    return list;
  }

  // Perkiraan kemiringan foto (derajat) lewat profil proyeksi: sudut yang membuat
  // baris teks/barcode paling "rapi" mendatar. Cepat (~20 ms) karena di gambar kecil.
  function estimateSkew(src) {
    const s = 500 / Math.max(src.width, src.height);
    const w = Math.round(src.width * s), h = Math.round(src.height * s);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    const pts = [];
    for (let y = 1; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = g[y * w + x];
        if (v < 100 && g[(y - 1) * w + x] - v > 60) pts.push(x - w / 2, y - h / 2);
      }
    }
    let best = 0, bestScore = -1;
    for (let a = -20; a <= 20; a += 0.5) {
      const r = (a * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
      const bins = new Float32Array(h * 2 + 10);
      for (let i = 0; i < pts.length; i += 2) bins[Math.round(pts[i] * sn + pts[i + 1] * cs + h)]++;
      let score = 0;
      for (const b of bins) score += b * b;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  function rotateBy(src, deg) {
    const r = (deg * Math.PI) / 180;
    const cs = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r));
    const c = document.createElement('canvas');
    c.width = Math.round(src.width * cs + src.height * sn);
    c.height = Math.round(src.width * sn + src.height * cs);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(r);
    ctx.drawImage(src, -src.width / 2, -src.height / 2);
    return c;
  }

  async function nativeDetect(canvas) {
    if (!('BarcodeDetector' in window)) return [];
    try {
      const det = new window.BarcodeDetector();
      const found = await det.detect(canvas);
      return found.map(f => f.rawValue);
    } catch (e) {
      return [];
    }
  }

  async function getOcr(onProgress) {
    if (ocrWorker) return ocrWorker;
    if (!ocrLoading) {
      onProgress && onProgress('Menyiapkan pembaca teks (sekali saja, butuh beberapa detik)...');
      ocrLoading = window.Tesseract.createWorker('eng').then(w => (ocrWorker = w));
    }
    return ocrLoading;
  }

  // Grayscale + perluas kontras + perbesar kalau kecil, supaya digit lebih tajam untuk OCR.
  function preprocess(canvas) {
    const scale = canvas.width < 1400 ? 1400 / canvas.width : 1;
    const c = document.createElement('canvas');
    c.width = Math.round(canvas.width * scale);
    c.height = Math.round(canvas.height * scale);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, c.width, c.height);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    let min = 255, max = 0;
    const g = new Uint8ClampedArray(d.length / 4);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
      if (g[j] < min) min = g[j];
      if (g[j] > max) max = g[j];
    }
    const range = Math.max(1, max - min);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const v = ((g[j] - min) * 255) / range;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  /**
   * Scan satu foto.
   * expected: IMEI yang dicari (berhenti cepat kalau salah satunya ketemu).
   * Hasil: { matches, text, thumb, method }
   */
  async function scan(file, expected, onProgress) {
    const img = await loadImage(file);
    const canvas = toCanvas(img, 1800);
    const thumb = toCanvas(img, 160).toDataURL('image/jpeg', 0.7);
    const texts = [];
    const done = method => ({ matches: IMEI.findMatches(texts.join('\n'), expected), text: texts.join('\n'), thumb, method });
    const hit = () => IMEI.findMatches(texts.join('\n'), expected).length > 0;

    // 1) Barcode
    onProgress && onProgress('Membaca barcode...');
    texts.push(...await nativeDetect(canvas));
    if (hit()) return done('barcode');

    for (const cv of [canvas, rotate90(canvas)]) {
      let found = false;
      decodeAll(cv, t => { texts.push(t); return (found = hit()); });
      if (found) return done('barcode');
      await new Promise(r => setTimeout(r)); // beri napas ke UI
      for (const [x, y, w, h] of regions(cv)) {
        const t = zxDecode(cv, x, y, w, h);
        if (t) {
          texts.push(t);
          if (hit()) return done('barcode');
        }
      }
    }

    // 2) OCR teks
    if (window.Tesseract) {
      const worker = await getOcr(onProgress);
      onProgress && onProgress('Membaca angka di foto (OCR)...');
      // Luruskan foto yang miring dulu; OCR gagal kalau teks miring > ~5°.
      const skew = estimateSkew(canvas);
      const straight = Math.abs(skew) >= 1 ? rotateBy(canvas, skew) : canvas;
      const attempts = [
        [straight, { tessedit_pageseg_mode: '3', tessedit_char_whitelist: '' }],
        [preprocess(straight), { tessedit_pageseg_mode: '3', tessedit_char_whitelist: '0123456789' }],
        [straight, { tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' }],
      ];
      if (straight !== canvas) attempts.push([canvas, { tessedit_pageseg_mode: '3', tessedit_char_whitelist: '' }]);
      for (const [img, params] of attempts) {
        await worker.setParameters(params);
        texts.push((await worker.recognize(img)).data.text);
        if (hit()) return done('ocr');
      }
    }

    return done(null);
  }

  // Kompres foto untuk diupload (maks 1600px, JPEG) -> base64 tanpa prefix.
  async function compress(file) {
    const img = await loadImage(file);
    const c = toCanvas(img, 1600);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }

  return { scan, compress };
})();
