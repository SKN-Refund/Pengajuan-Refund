/* Halaman pengajuan untuk owner toko. */
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = {
    // { imei, file, thumb, method, uploaded, note, scanning }
    items: [],
    unmatched: [], // { name, thumb, reason }
    busy: false,
    submission: null, // { id, folderId, toko }
  };

  function setMsg(el, html, type) {
    el.className = 'msg' + (type ? ' ' + type : '');
    el.innerHTML = html || '';
  }

  /* ---------- Input IMEI ---------- */

  function addImeis(values) {
    const res = { added: 0, dup: 0, invalid: [], warned: [] };
    for (const v of values) {
      const raw = String(v).trim();
      const digits = IMEI.normalize(raw);
      if (!digits) continue;
      const reason = IMEI.invalidReason(digits);
      if (reason) { res.invalid.push({ raw, reason }); continue; }
      if (state.items.some(i => i.imei === digits)) { res.dup++; continue; }
      const warn = IMEI.checkWarning(digits);
      if (warn) res.warned.push(digits);
      state.items.push({ imei: digits, file: null, thumb: null, method: null, uploaded: false, note: '', warn });
      res.added++;
    }
    render();
    return res;
  }

  function reportAdd(res, source) {
    const parts = [];
    if (res.added) parts.push(`<b>${res.added} IMEI</b> ditambahkan dari ${source}.`);
    if (res.dup) parts.push(`${res.dup} IMEI dilewati karena sudah ada di daftar.`);
    if (!res.added && !res.dup && !res.invalid.length) parts.push(`Tidak ada IMEI yang ditemukan di ${source}.`);
    let html = parts.join(' ');
    const list = arr => arr.slice(0, 20).map(x => `<li>${x}</li>`).join('') +
      (arr.length > 20 ? `<li>...dan ${arr.length - 20} lainnya</li>` : '');
    if (res.warned.length) {
      html += `<br><b>⚠ ${res.warned.length} IMEI tetap ditambahkan, tapi digit terakhirnya tidak cocok.</b> ` +
        'Kemungkinan ada angka yang salah ketik, cek lagi di dus/HP:<ul>' + list(res.warned) + '</ul>';
    }
    if (res.invalid.length) {
      html += `<br><b>${res.invalid.length} IMEI tidak ditambahkan:</b><ul>` +
        list(res.invalid.map(x => `${esc(x.raw)} — ${esc(x.reason)}`)) + '</ul>';
    }
    const problem = res.invalid.length || res.warned.length;
    setMsg($('#imeiMsg'), html, problem ? 'warn' : res.added ? 'ok' : 'warn');
  }

  $('#btnAddImei').addEventListener('click', () => {
    const ta = $('#imeiText');
    const values = ta.value.split(/[\n,;]+/);
    const res = addImeis(values);
    reportAdd(res, 'input manual');
    // sisakan hanya yang tidak valid supaya mudah diperbaiki
    ta.value = res.invalid.map(x => x.raw).join('\n');
  });

  function cellToString(v) {
    if (typeof v === 'number') return Number.isInteger(v) ? BigInt(v).toString() : String(v);
    return String(v == null ? '' : v);
  }

  $('#excelInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const values = [];
      for (const name of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
        for (const row of rows) {
          for (const cell of row) {
            const s = cellToString(cell);
            // ambil sel yang kelihatan seperti nomor IMEI (abaikan header/teks lain)
            if (IMEI.normalize(s).length >= 10) values.push(s);
          }
        }
      }
      reportAdd(addImeis(values), `file "${esc(file.name)}"`);
    } catch (err) {
      setMsg($('#imeiMsg'), 'Gagal membaca file Excel: ' + esc(err.message), 'err');
    }
  });

  $('#btnTemplate').addEventListener('click', () => {
    const ws = XLSX.utils.aoa_to_sheet([['IMEI']]);
    ws['!cols'] = [{ wch: 22 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'IMEI');
    XLSX.writeFile(wb, 'template-imei.xlsx');
  });

  /* ---------- Foto ---------- */

  async function handlePhotos(files) {
    files = [...files].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|bmp)$/i.test(f.name));
    if (!files.length) return;
    if (!state.items.length) {
      setMsg($('#procStatus'), 'Isi daftar IMEI dulu (langkah 2), baru unggah foto.', 'warn');
      return;
    }
    setBusy(true);
    let ok = 0, fail = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const prefix = `Foto ${i + 1}/${files.length} (${esc(file.name)}): `;
      try {
        const pending = state.items.filter(it => !it.file).map(it => it.imei);
        const all = state.items.map(it => it.imei);
        const r = await Scanner.scan(file, pending, step => setMsg($('#procStatus'), prefix + step));
        if (r.matches.length) {
          const item = state.items.find(it => it.imei === r.matches[0]);
          Object.assign(item, { file, thumb: r.thumb, method: r.method, note: '', uploaded: false });
          ok++;
        } else {
          const already = IMEI.findMatches(r.text, all);
          const cands = IMEI.findCandidates(r.text);
          let reason;
          if (already.length) reason = `IMEI ${already[0]} sudah punya foto.`;
          else if (cands.length) reason = `IMEI terbaca (${cands.slice(0, 2).join(', ')}) tidak ada di daftar.`;
          else reason = 'IMEI tidak terbaca. Pastikan foto jelas, tidak buram, dan angka/barcode IMEI terlihat.';
          state.unmatched.push({ name: file.name, thumb: r.thumb, reason });
          fail++;
        }
      } catch (err) {
        state.unmatched.push({ name: file.name, thumb: null, reason: err.message });
        fail++;
      }
      render();
    }
    setBusy(false);
    setMsg($('#procStatus'),
      `Selesai: ${ok} foto cocok` + (fail ? `, ${fail} foto tidak cocok (lihat daftar di bawah).` : '.'),
      fail ? 'warn' : 'ok');
  }

  $('#photoInput').addEventListener('change', e => {
    const files = [...e.target.files];
    e.target.value = '';
    handlePhotos(files);
  });

  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', e => handlePhotos(e.dataTransfer.files));

  // Upload foto per baris: harus berisi IMEI baris itu.
  const rowInput = $('#rowPhotoInput');
  rowInput.addEventListener('change', async e => {
    const file = e.target.files[0];
    const imei = rowInput.dataset.imei;
    e.target.value = '';
    const item = state.items.find(it => it.imei === imei);
    if (!file || !item) return;
    setBusy(true);
    item.scanning = true;
    item.note = '';
    render();
    try {
      const r = await Scanner.scan(file, [imei], step => setMsg($('#procStatus'), `IMEI ${imei}: ${step}`));
      if (r.matches.length) {
        Object.assign(item, { file, thumb: r.thumb, method: r.method, uploaded: false });
        setMsg($('#procStatus'), `Foto cocok dengan IMEI ${imei}.`, 'ok');
      } else {
        item.note = 'Foto terakhir tidak berisi IMEI ini. Coba foto yang lebih jelas.';
        setMsg($('#procStatus'), `Foto tidak cocok dengan IMEI ${imei}.`, 'err');
      }
    } catch (err) {
      item.note = err.message;
    }
    item.scanning = false;
    setBusy(false);
    render();
  });

  function removeImei(imei) {
    const item = state.items.find(it => it.imei === imei);
    if (!item) return;
    if (item.file && !confirm(`IMEI ${imei} sudah punya foto yang cocok. Tetap hapus?`)) return;
    state.items = state.items.filter(it => it.imei !== imei);
    setMsg($('#imeiMsg'), `IMEI ${imei} dihapus dari daftar.`);
    render();
  }

  $('#imeiTable tbody').addEventListener('click', e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn || state.busy) return;
    const imei = btn.dataset.imei;
    if (btn.dataset.act === 'photo') {
      rowInput.dataset.imei = imei;
      rowInput.click();
    } else if (btn.dataset.act === 'remove') {
      removeImei(imei);
    }
  });

  $('#imeiChips').addEventListener('click', e => {
    const btn = e.target.closest('button[data-imei]');
    if (!btn || state.busy) return;
    removeImei(btn.dataset.imei);
  });

  $('#btnClearImei').addEventListener('click', () => {
    if (state.busy || !state.items.length) return;
    if (!confirm(`Hapus semua ${state.items.length} IMEI (beserta foto yang sudah dicocokkan)?`)) return;
    state.items = [];
    setMsg($('#imeiMsg'), 'Semua IMEI dihapus.');
    render();
  });

  $('#btnClearUnmatched').addEventListener('click', () => { state.unmatched = []; render(); });
  $('#unmatchedList').addEventListener('click', e => {
    const btn = e.target.closest('button[data-i]');
    if (!btn) return;
    state.unmatched.splice(+btn.dataset.i, 1);
    render();
  });

  /* ---------- Render ---------- */

  function statusCell(it) {
    if (it.scanning) return '<span class="badge busy">Memeriksa...</span>';
    if (it.dupServer) return '<span class="badge err">Sudah pernah diajukan</span>';
    if (it.uploaded) return '<span class="badge ok">Terkirim</span>';
    if (it.file) return `<span class="badge ok">Cocok ✓</span>`;
    return '<span class="badge wait">Menunggu foto</span>' + (it.note ? `<span class="row-note">${esc(it.note)}</span>` : '');
  }

  function render() {
    const tbody = $('#imeiTable tbody');
    tbody.innerHTML = state.items.map((it, i) => `
      <tr>
        <td>${i + 1}</td>
        <td class="imei">${it.imei}${it.warn ? '<span class="row-warn">⚠ cek lagi, kemungkinan salah ketik</span>' : ''}</td>
        <td>${it.thumb ? `<img class="thumb" src="${it.thumb}" alt="">` : '<div class="nothumb">+</div>'}</td>
        <td>${statusCell(it)}</td>
        <td class="actions">
          <button class="btn small" data-act="photo" data-imei="${it.imei}" type="button">${it.file ? 'Ganti foto' : 'Upload foto'}</button>
          <button class="btn small danger" data-act="remove" data-imei="${it.imei}" type="button" title="Hapus IMEI">✕</button>
        </td>
      </tr>`).join('');
    $('#imeiListBox').classList.toggle('hidden', state.items.length === 0);
    $('#imeiCount').textContent = state.items.length;
    $('#imeiChips').innerHTML = state.items.map((it, i) => `
      <li class="${it.file ? 'has-photo' : ''} ${it.warn ? 'warn' : ''}"
          title="${it.warn ? 'Peringatan: ' + it.warn : it.file ? 'Sudah ada foto yang cocok' : 'Belum ada foto'}">
        <span class="no">${i + 1}.</span>${it.warn ? '⚠ ' : ''}${it.imei}
        <button type="button" data-imei="${it.imei}" aria-label="Hapus IMEI ${it.imei}">✕</button>
      </li>`).join('');

    $('#emptyRow').classList.toggle('hidden', state.items.length > 0);
    $('#imeiTable').classList.toggle('hidden', state.items.length === 0);

    const matched = state.items.filter(it => it.file).length;
    const total = state.items.length;
    $('#summary').innerHTML = total
      ? `${matched} dari ${total} IMEI sudah cocok dengan foto
         <div class="bar-wrap"><div class="bar-fill" style="width:${(matched / total) * 100}%"></div></div>`
      : '';

    $('#unmatchedBox').classList.toggle('hidden', state.unmatched.length === 0);
    $('#unmatchedList').innerHTML = state.unmatched.map((u, i) => `
      <li>
        ${u.thumb ? `<img class="thumb" src="${u.thumb}" alt="">` : '<div class="nothumb">!</div>'}
        <div style="flex:1"><b>${esc(u.name)}</b><span>${esc(u.reason)}</span></div>
        <button class="btn small" data-i="${i}" type="button">✕</button>
      </li>`).join('');

    updateSubmit();
  }

  function updateSubmit() {
    const toko = $('#toko').value.trim();
    const total = state.items.length;
    const missing = state.items.filter(it => !it.file).length;
    const dups = state.items.filter(it => it.dupServer).length;
    let hint = '';
    if (!toko) hint = 'Isi nama toko.';
    else if (!total) hint = 'Tambahkan minimal 1 IMEI.';
    else if (dups) hint = `Hapus ${dups} IMEI yang sudah pernah diajukan.`;
    else if (missing) hint = `${missing} IMEI belum punya foto yang cocok.`;
    else hint = `Siap mengirim ${total} IMEI.`;
    $('#submitHint').textContent = hint;
    $('#btnSubmit').disabled = state.busy || !toko || !total || missing > 0 || dups > 0;
  }

  function setBusy(b) {
    state.busy = b;
    $('#photoInput').disabled = b;
    $('#dropzone').style.opacity = b ? 0.6 : 1;
    updateSubmit();
  }

  $('#toko').addEventListener('input', updateSubmit);

  /* ---------- Kirim ---------- */

  function setProgress(done, total) {
    $('#progress').classList.remove('hidden');
    $('#progress .bar').style.width = (total ? (done / total) * 100 : 0) + '%';
  }

  $('#btnSubmit').addEventListener('click', async () => {
    const toko = $('#toko').value.trim();
    setBusy(true);
    setMsg($('#submitMsg'), 'Memeriksa data...');
    try {
      if (!state.submission) {
        const r = await callApi({ action: 'begin', toko, imeis: state.items.map(it => it.imei) });
        if (!r.ok) {
          if (r.duplicates && r.duplicates.length) {
            state.items.forEach(it => { it.dupServer = r.duplicates.includes(it.imei); });
            render();
          }
          throw new Error(r.error || 'Server menolak pengajuan.');
        }
        state.submission = { id: r.submissionId, folderId: r.folderId, toko };
      }
      const total = state.items.length;
      let done = state.items.filter(it => it.uploaded).length;
      setProgress(done, total);
      for (const it of state.items) {
        if (it.uploaded) continue;
        setMsg($('#submitMsg'), `Mengunggah foto ${done + 1} dari ${total}...`);
        const data = await Scanner.compress(it.file);
        const r = await callApi({
          action: 'upload',
          submissionId: state.submission.id,
          folderId: state.submission.folderId,
          toko: state.submission.toko,
          imei: it.imei,
          mime: 'image/jpeg',
          data,
        });
        if (!r.ok) {
          if (r.duplicate) { it.dupServer = true; render(); }
          throw new Error(`IMEI ${it.imei}: ${r.error || 'gagal diunggah'}`);
        }
        it.uploaded = true;
        done++;
        setProgress(done, total);
        render();
      }
      $('#formView').classList.add('hidden');
      $('#doneView').classList.remove('hidden');
      $('#doneText').innerHTML = `ID pengajuan <b>${esc(state.submission.id)}</b><br>` +
        `Toko <b>${esc(state.submission.toko)}</b> — ${total} IMEI beserta fotonya sudah tersimpan.`;
      window.scrollTo(0, 0);
    } catch (err) {
      setMsg($('#submitMsg'), esc(err.message) +
        (state.submission ? '<br>Foto yang sudah terkirim tidak akan dikirim ulang. Klik <b>Kirim pengajuan</b> lagi untuk melanjutkan.' : ''), 'err');
    } finally {
      setBusy(false);
    }
  });

  render();
})();
