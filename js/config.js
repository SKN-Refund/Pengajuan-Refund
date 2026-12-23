/* Isi API_URL dengan URL Web App Google Apps Script (lihat README.md). */
window.APP_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbzbCUF0m3iOM3AETUwa-fACFxmPnrIjg6NzJusSEvwVX4rd_iUeqnw8UC_No-_BFPgn/exec'
};

/* Panggil backend Apps Script. Body dikirim sebagai text/plain supaya tidak kena CORS preflight. */
async function callApi(payload) {
  const url = window.APP_CONFIG.API_URL;
  if (!url) throw new Error('API belum dikonfigurasi. Isi API_URL di js/config.js.');
  const res = await fetch(url, { method: 'POST', body: JSON.stringify(payload) });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error('Respon server tidak valid. Pastikan Web App di-deploy dengan akses "Anyone".');
  }
}
