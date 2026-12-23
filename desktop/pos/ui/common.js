/* Dùng chung cho các trang cục bộ của app ChumChum POS. Không thư viện ngoài (chạy được khi mất mạng). */
(function () {
  const T = () => window.__TAURI__;
  const ICONS = {
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    min: '<path d="M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
    print: '<path d="M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z"/>',
  };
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
    icon(name) {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
    },
    /**
     * Hộp hỏi trong app (thay confirm / prompt của trình duyệt: nút to, hiện đúng trên màn toàn màn hình).
     * Không có `input` → trả true / false. Có `input` → trả chuỗi đã nhập, bấm Huỷ → null.
     */
    ask({ title, body, ok = 'Đồng ý', cancel = 'Huỷ', danger, input }) {
      return new Promise((resolve) => {
        const bg = document.createElement('div');
        bg.className = 'modal-bg';
        bg.style.zIndex = 200;
        bg.innerHTML = `<form class="modal small" role="dialog" aria-modal="true" aria-label="${cc.esc(title)}">
          <div class="modal-body"><h2 style="margin:0 0 8px;font-size:19px">${cc.esc(title)}</h2>
            ${body ? `<p class="muted" style="margin:0;font-size:15px">${cc.esc(body)}</p>` : ''}
            ${input ? `<label class="field" style="margin:14px 0 0"><span>${cc.esc(input.label)}</span><input class="input" type="${input.type || 'text'}" ${input.type === 'password' ? 'inputmode="numeric"' : ''} placeholder="${cc.esc(input.placeholder || '')}" /></label>
            <div class="quick-row">${(input.options || []).map((o) => `<button type="button" class="btn" data-o="${cc.esc(o)}">${cc.esc(o)}</button>`).join('')}</div>` : ''}
          </div>
          <div class="modal-foot"><button type="button" class="btn" data-no>${cc.esc(cancel)}</button><button class="btn ${danger ? 'btn-bad' : 'btn-primary'}">${cc.esc(ok)}</button></div></form>`;
        const back = document.activeElement;
        const field = bg.querySelector('input');
        const done = (v) => {
          bg.remove();
          window.removeEventListener('keydown', key, true);
          if (back && back.focus) back.focus();
          resolve(v);
        };
        const no = () => done(input ? null : false);
        const key = (e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopImmediatePropagation();
          no();
        };
        window.addEventListener('keydown', key, true);
        bg.querySelector('[data-no]').onclick = no;
        bg.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { field.value = b.dataset.o; field.focus(); }));
        bg.querySelector('form').onsubmit = (e) => {
          e.preventDefault();
          if (input && !field.value.trim()) return field.focus();
          done(input ? field.value.trim() : true);
        };
        document.body.appendChild(bg);
        (field || bg.querySelector(danger ? '[data-no]' : '.modal-foot .btn:last-child')).focus();
      });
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
        box.setAttribute('role', 'status');
        document.body.appendChild(box);
      }
      box.innerHTML = ''; // chỉ giữ thông báo mới nhất, không chồng nhau che món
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
  // Nút khai báo data-icon="tên" → tự chèn icon
  document.querySelectorAll('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', cc.icon(el.dataset.icon)));
})();
