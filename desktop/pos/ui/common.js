/* Dùng chung cho các trang cục bộ của app ChumChum POS. Không thư viện ngoài (chạy được khi mất mạng). */
(function () {
  const T = () => window.__TAURI__;
  const cc = {
    invoke(cmd, args) {
      const t = T();
      if (!t) return Promise.reject(new Error('Không chạy trong app ChumChum POS'));
      return t.core.invoke(cmd, args).catch((e) => {
        throw new Error(typeof e === 'string' ? e : (e && e.message) || String(e));
      });
    },
    listen(event, cb) {
      const t = T();
      if (!t) return () => {};
      let off = null;
      t.event.listen(event, (e) => cb(e.payload)).then((u) => (off = u));
      return () => off && off();
    },
    emit(event, payload) {
      const t = T();
      if (t) t.event.emit(event, payload).catch(() => {});
    },
    /** 50.000 đ */
    vnd(n) {
      return Math.round(Number(n) || 0).toLocaleString('vi-VN') + ' đ';
    },
    num(n) {
      return Math.round(Number(n) || 0).toLocaleString('vi-VN');
    },
    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    },
    /** Bỏ dấu tiếng Việt để tìm kiếm */
    fold(s) {
      return String(s || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase();
    },
    /** 'YYYY-MM-DD HH:mm:ss' theo giờ máy */
    nowWall() {
      const d = new Date();
      const p = (x) => String(x).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    },
    /** 'YYYY-MM-DD HH:mm:ss' → 'dd/mm/yyyy HH:mm' */
    fmtWall(s) {
      const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(String(s || ''));
      return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : String(s || '');
    },
    toast(msg, type) {
      let box = document.getElementById('cc-toasts');
      if (!box) {
        box = document.createElement('div');
        box.id = 'cc-toasts';
        document.body.appendChild(box);
      }
      const el = document.createElement('div');
      el.className = 'cc-toast ' + (type || 'info');
      el.textContent = msg;
      box.appendChild(el);
      setTimeout(() => el.remove(), type === 'error' ? 6000 : 3000);
    },
  };
  // Phím tắt mở Cài đặt máy POS ở mọi trang cục bộ
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey && e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        cc.invoke('open_settings').catch(() => {});
      }
    },
    true
  );
  window.cc = cc;
})();
