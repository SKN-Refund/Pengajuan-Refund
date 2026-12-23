/* Halaman admin: ambil data dari backend, filter, export Excel. */
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PREVIEW_LIMIT = 300;
  let allRows = [];

  function setMsg(el, text, type) {
    el.className = 'msg' + (type ? ' ' + type : '');
    el.textContent = text || '';
  }

  async function load(password) {
    const r = await callApi({ action: 'list', password });
    if (!r.ok) throw new Error(r.error || 'Gagal mengambil data.');
    allRows = r.rows;
  }

  function filtered() {
    const from = $('#fFrom').value;
    const to = $('#fTo').value;
    const q = $('#fToko').value.trim().toLowerCase();
    return allRows.filter(r => {
      const d = r.tanggal.slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      if (q && !r.toko.toLowerCase().includes(q) && !r.imei.includes(q)) return false;
      return true;
    });
  }

  function render() {
    const rows = filtered();
    $('#sImei').textContent = rows.length;
    $('#sToko').textContent = new Set(rows.map(r => r.toko.toLowerCase())).size;
    $('#sPengajuan').textContent = new Set(rows.map(r => r.id)).size;
    $('#rows').innerHTML = rows.slice(0, PREVIEW_LIMIT).map((r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${esc(r.tanggal)}</td>
        <td>${esc(r.toko)}</td>
        <td class="imei">${esc(r.imei)}</td>
        <td>${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">Lihat</a>` : ''}</td>
      </tr>`).join('');
    $('#noRows').classList.toggle('hidden', rows.length > 0);
    const more = $('#moreRows');
    more.classList.toggle('hidden', rows.length <= PREVIEW_LIMIT);
    more.textContent = `Menampilkan ${PREVIEW_LIMIT} dari ${rows.length} baris. Semua baris tetap ikut saat export.`;
    $('#btnExport').disabled = rows.length === 0;
  }

  function exportExcel() {
    const rows = filtered();
    const aoa = [['No', 'Tanggal', 'ID Pengajuan', 'Nama Toko', 'IMEI', 'Link Foto']];
    rows.forEach((r, i) => aoa.push([i + 1, r.tanggal, r.id, r.toko, String(r.imei), r.link]));
    const ws = XLSX.utils.aoa_to_sheet(aoa); // IMEI disimpan sebagai teks supaya tidak jadi 3,5E+14
    ws['!cols'] = [{ wch: 5 }, { wch: 20 }, { wch: 26 }, { wch: 30 }, { wch: 18 }, { wch: 50 }];
    ws['!autofilter'] = { ref: ws['!ref'] };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Pengajuan Refund');
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    XLSX.writeFile(wb, `pengajuan-refund-${stamp}.xlsx`);
  }

  async function login(password) {
    setMsg($('#loginMsg'), 'Memuat data...');
    try {
      await load(password);
      sessionStorage.setItem('adminPwd', password);
      $('#loginCard').classList.add('hidden');
      $('#dataCard').classList.remove('hidden');
      setMsg($('#loginMsg'), '');
      render();
    } catch (err) {
      sessionStorage.removeItem('adminPwd');
      setMsg($('#loginMsg'), err.message, 'err');
    }
  }

  $('#loginForm').addEventListener('submit', e => {
    e.preventDefault();
    login($('#pwd').value);
  });
  ['#fFrom', '#fTo', '#fToko'].forEach(s => $(s).addEventListener('input', render));
  $('#btnExport').addEventListener('click', exportExcel);
  $('#btnReload').addEventListener('click', async () => {
    setMsg($('#dataMsg'), 'Memuat ulang...');
    try {
      await load(sessionStorage.getItem('adminPwd'));
      setMsg($('#dataMsg'), '');
      render();
    } catch (err) {
      setMsg($('#dataMsg'), err.message, 'err');
    }
  });
  $('#btnLogout').addEventListener('click', () => {
    sessionStorage.removeItem('adminPwd');
    location.reload();
  });

  const saved = sessionStorage.getItem('adminPwd');
  if (saved) login(saved);
})();
