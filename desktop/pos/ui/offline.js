/*
 * Màn BÁN OFFLINE của app máy POS — dùng khi mất kết nối máy chủ.
 * Dữ liệu: cache.json (menu, tồn còn bán, mẫu bill, ca đang mở, thu ngân) do trang web lưu lúc còn mạng.
 * Đơn: mang về, tiền mặt. Lưu vào hàng đợi của app → trang web tự gửi lên máy chủ khi có mạng lại.
 */
(function () {
  const $ = (id) => document.getElementById(id);
  const CACHE_OLD_HOURS = 12;
  const AUTO_ONLINE_SECONDS = 10;

  let cache = null;
  let cfg = {};
  let menu = [];
  let soldSinceCache = {}; // id món → SL đã bán offline sau lúc lưu dữ liệu
  let cart = [];
  let cat = '';
  let online = false;
  let autoTimer = null;
  let paying = false;

  // ───────────── Dữ liệu ─────────────

  async function load() {
    [cache, cfg] = await Promise.all([cc.invoke('offline_cache_get').catch(() => null), cc.invoke('get_config').catch(() => ({}))]);
    if (!cache || !Array.isArray(cache.menu)) {
      notice('red', 'Máy chưa có dữ liệu bán offline (menu, giá). Cần kết nối mạng và mở trang bán hàng ít nhất 1 lần.');
      $('grid').innerHTML = '';
      return;
    }
    menu = cache.menu;
    $('who').textContent = [cache.storeName, cache.shift ? `Ca ${cache.shift.code}` : 'CHƯA MỞ CA', cache.cashier].filter(Boolean).join(' · ');
    await refreshOrders();
    renderCats();
    renderGrid();
    renderCart();
    checkNotices();
  }

  async function refreshOrders() {
    const list = await cc.invoke('offline_orders_list').catch(() => []);
    soldSinceCache = {};
    const since = Number(cache && cache.savedAt) || 0;
    let pending = 0;
    for (const o of list) {
      if (o.syncStatus !== 'synced') pending++;
      if (o.voided || Number(o.savedAt) < since) continue;
      for (const it of o.items || []) soldSinceCache[it.menuItemId] = (soldSinceCache[it.menuItemId] || 0) + Number(it.qty || 0);
    }
    $('pendingBadge').textContent = pending;
    $('pendingBadge').classList.toggle('hidden', !pending);
    return list;
  }

  function checkNotices() {
    if (!cache) return;
    if (!cache.shift) {
      notice('red', 'Lúc mất mạng chưa có ca bán hàng nào đang mở — không bán offline được. Mở ca cần có mạng.');
      return;
    }
    const ageH = (Date.now() - Number(cache.savedAt || 0)) / 3600000;
    if (ageH > CACHE_OLD_HOURS) {
      notice('amber', `Dữ liệu menu / giá lưu từ ${new Date(Number(cache.savedAt)).toLocaleString('vi-VN')} — có thể đã cũ.`);
      return;
    }
    notice(null);
  }

  /** Còn bán được: null = món không theo dõi tồn (bán tự do) */
  function remaining(id) {
    const s = cache && cache.stock ? cache.stock[String(id)] : undefined;
    if (s === undefined || s === null) return null;
    const inCart = cart.filter((l) => l.id === id).reduce((a, l) => a + l.qty, 0);
    return Number(s) - (soldSinceCache[id] || 0) - inCart;
  }

  // ───────────── Giao diện ─────────────

  function notice(tone, html) {
    const el = $('notice');
    if (!tone) return el.classList.add('hidden');
    el.className = 'notice ' + tone;
    el.innerHTML = html;
  }

  function renderCats() {
    const cats = [...new Set(menu.map((m) => m.category || 'Khác'))];
    $('cats').innerHTML = [`<button data-c="" class="${cat ? '' : 'on'}">Tất cả</button>`]
      .concat(cats.map((c) => `<button data-c="${cc.esc(c)}" class="${c === cat ? 'on' : ''}">${cc.esc(c)}</button>`))
      .join('');
  }

  function filtered() {
    const q = cc.fold($('search').value.trim());
    return menu.filter((m) => {
      if (cat && (m.category || 'Khác') !== cat) return false;
      if (!q) return true;
      return cc.fold(m.name).includes(q) || cc.fold(m.code).includes(q) || cc.fold(m.barcode).includes(q);
    });
  }

  function renderGrid() {
    const list = filtered();
    if (!list.length) {
      $('grid').innerHTML = '<div class="empty">Không có món phù hợp</div>';
      return;
    }
    $('grid').innerHTML = list
      .map((m) => {
        const r = remaining(m.id);
        const out = r !== null && r <= 0;
        const s = r === null ? '' : out ? 'Hết' : `Còn ${cc.num(r)}`;
        return `<button class="item${out ? ' out' : ''}" data-id="${m.id}">
          <span class="n">${cc.esc(m.name)}</span>
          <span class="p"><span>${cc.vnd(m.price)}</span><span class="s">${s}</span></span></button>`;
      })
      .join('');
  }

  function total() {
    return cart.reduce((a, l) => a + Math.round(l.qty * l.price), 0);
  }

  function renderCart() {
    if (!cart.length) {
      $('lines').innerHTML = '<div class="empty">Chọn món bên trái hoặc quét mã vạch</div>';
    } else {
      $('lines').innerHTML = cart
        .map(
          (l, i) => `<div class="line">
            <div class="r1"><span>${cc.esc(l.name)}</span><span>${cc.vnd(l.qty * l.price)}</span></div>
            <div class="r2">
              <button class="btn" data-dec="${i}">−</button><span class="q">${cc.num(l.qty)}</span><button class="btn" data-inc="${i}">+</button>
              <button class="btn btn-danger" data-del="${i}" title="Bỏ món">✕</button>
              <span class="price">${cc.vnd(l.price)} / ${cc.esc(l.unit || 'cái')}</span>
            </div></div>`
        )
        .join('');
    }
    $('total').textContent = cc.vnd(total());
    $('btnPay').disabled = !cart.length || !cache || !cache.shift;
    pushDisplay('order');
  }

  /** Gửi màn hình khách (cửa sổ khách ở chế độ offline mở customer.html) */
  function pushDisplay(mode, cash) {
    const lines = cart.map((l) => ({ name: l.name, qty: l.qty, subtotal: Math.round(l.qty * l.price) }));
    cc.emit('cc-offline-display', { mode: lines.length ? mode : 'idle', lines, total: total(), cash });
  }

  function add(m) {
    if (!cache || !cache.shift) return cc.toast('Chưa mở ca — không bán được', 'error');
    const r = remaining(m.id);
    if (r !== null && r <= 0) return cc.toast(`"${m.name}" đã hết hàng`, 'error');
    const ex = cart.find((l) => l.id === m.id);
    if (ex) ex.qty += 1;
    else cart.push({ id: m.id, code: m.code, name: m.name, unit: m.unit, price: m.price, qty: 1 });
    renderCart();
    renderGrid();
  }

  // ───────────── Sự kiện ─────────────

  $('cats').onclick = (e) => {
    const b = e.target.closest('button[data-c]');
    if (!b) return;
    cat = b.dataset.c;
    renderCats();
    renderGrid();
  };
  $('grid').onclick = (e) => {
    const b = e.target.closest('.item');
    if (!b) return;
    const m = menu.find((x) => x.id === Number(b.dataset.id));
    if (m) add(m);
  };
  $('search').oninput = renderGrid;
  $('search').onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    const raw = $('search').value.trim();
    if (!raw) return;
    const q = cc.fold(raw);
    // Máy quét mã vạch: khớp đúng mã vạch / mã món trước
    let m = menu.find((x) => (x.barcode && cc.fold(x.barcode) === q) || (x.code && cc.fold(x.code) === q));
    if (!m) {
      const list = filtered();
      if (list.length === 1) m = list[0];
    }
    if (m) {
      add(m);
      $('search').value = '';
      renderGrid();
    } else {
      cc.toast(/^U\d{7}$/i.test(raw) ? 'Tem từng chiếc bánh cần có mạng để kiểm tra — quét mã món hoặc chọn trên lưới' : `Không tìm thấy món "${raw}"`, 'error');
      $('search').select();
    }
  };
  $('lines').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.inc !== undefined) {
      const l = cart[Number(b.dataset.inc)];
      const r = remaining(l.id);
      if (r !== null && r <= 0) return cc.toast(`"${l.name}" không còn đủ hàng`, 'error');
      l.qty += 1;
    } else if (b.dataset.dec !== undefined) {
      const l = cart[Number(b.dataset.dec)];
      l.qty -= 1;
      if (l.qty <= 0) cart.splice(Number(b.dataset.dec), 1);
    } else if (b.dataset.del !== undefined) {
      cart.splice(Number(b.dataset.del), 1);
    }
    renderCart();
    renderGrid();
  };
  $('btnClear').onclick = () => {
    if (cart.length && !confirm('Xoá toàn bộ món trong đơn?')) return;
    cart = [];
    renderCart();
    renderGrid();
  };

  // ───────────── Thu tiền ─────────────

  function quickAmounts(t) {
    const set = new Set([t]);
    for (const step of [10000, 20000, 50000, 100000, 200000, 500000]) set.add(Math.ceil(t / step) * step);
    return [...set].filter((v) => v >= t).sort((a, b) => a - b).slice(0, 6);
  }

  function parseMoney(s) {
    return Number(String(s || '').replace(/[^\d]/g, '')) || 0;
  }

  function updateChange() {
    const t = total();
    const got = parseMoney($('cashIn').value);
    const change = got - t;
    $('cashChange').textContent = change >= 0 ? cc.vnd(change) : `Thiếu ${cc.vnd(-change)}`;
    $('cashChange').style.color = change >= 0 ? '#15803d' : '#b91c1c';
    $('cashOk').disabled = change < 0 || paying;
    pushDisplay('cash', { received: got, change: Math.max(0, change) });
  }

  $('btnPay').onclick = () => {
    if (!cart.length) return;
    const t = total();
    $('cashTotal').textContent = cc.vnd(t);
    $('cashIn').value = cc.num(t);
    $('quick').innerHTML = quickAmounts(t)
      .map((v) => `<button data-v="${v}">${cc.num(v)}</button>`)
      .join('');
    open('cashModal');
    updateChange();
    setTimeout(() => $('cashIn').select(), 50);
  };
  $('quick').onclick = (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    $('cashIn').value = cc.num(Number(b.dataset.v));
    updateChange();
  };
  $('cashIn').oninput = () => {
    const v = parseMoney($('cashIn').value);
    $('cashIn').value = v ? cc.num(v) : '';
    updateChange();
  };
  $('cashIn').onkeydown = (e) => e.key === 'Enter' && !$('cashOk').disabled && $('cashOk').click();

  $('cashOk').onclick = async () => {
    if (paying) return;
    const t = total();
    const got = parseMoney($('cashIn').value);
    if (got < t) return;
    paying = true;
    $('cashOk').disabled = true;
    try {
      const order = await cc.invoke('offline_order_save', {
        order: {
          storeId: cache.storeId,
          shiftId: cache.shift ? cache.shift.id : null,
          createdBy: cache.cashier || '',
          paidAt: cc.nowWall(),
          items: cart.map((l) => ({ menuItemId: l.id, code: l.code, name: l.name, unit: l.unit, qty: l.qty, price: l.price })),
          subtotal: t,
          finalAmount: t,
          cashReceived: got,
          cashChange: got - t,
        },
      });
      close('cashModal');
      cc.invoke('drawer_open', { reason: 'cash' }).catch((e) => cc.toast('Không mở được két: ' + e.message, 'error'));
      pushDisplay('paid', { received: got, change: got - t });
      cc.toast(`Đã lưu đơn ${order.code}`, 'success');
      if (cfg.offlineAutoPrint !== false) printReceipt(order).catch((e) => cc.toast('In bill lỗi: ' + e.message, 'error'));
      cart = [];
      $('total').textContent = cc.vnd(0);
      $('lines').innerHTML = '<div class="empty">Chọn món bên trái hoặc quét mã vạch</div>';
      $('btnPay').disabled = true;
      await refreshOrders();
      renderGrid();
      $('search').focus();
    } catch (e) {
      cc.toast('Không lưu được đơn: ' + e.message, 'error');
    } finally {
      paying = false;
      $('cashOk').disabled = false;
    }
  };

  // ───────────── Bill ─────────────

  function receiptHtml(o) {
    const t = (cache && cache.template) || {};
    const k57 = String(t.PaperSize || 'k80').toLowerCase() === 'k57';
    const w = k57 ? 48 : 72;
    const fs = k57 ? 11 : 12;
    const row = (a, b, bold) => `<div style="display:flex;justify-content:space-between;gap:6px${bold ? ';font-weight:700' : ''}"><span>${a}</span><span style="white-space:nowrap">${b}</span></div>`;
    const lines = (o.items || [])
      .map(
        (it) => `<div style="margin:3px 0"><div>${cc.esc(it.name)}</div>${row(
          `${cc.num(it.qty)} × ${cc.num(it.price)}`,
          cc.num(Math.round(it.qty * it.price))
        )}</div>`
      )
      .join('');
    return {
      width: k57 ? 58 : 80,
      body: `<div style="width:${w}mm;font-family:Arial,Helvetica,sans-serif;font-size:${fs}px;color:#000;line-height:1.35;padding:1mm 0">
        <div style="text-align:center;font-weight:700;font-size:${fs + 4}px">${cc.esc(t.ShopName || 'CHUM CHUM BAKERY')}</div>
        ${t.ShopAddress ? `<div style="text-align:center">${cc.esc(t.ShopAddress)}</div>` : ''}
        ${t.ShopPhone ? `<div style="text-align:center">ĐT: ${cc.esc(t.ShopPhone)}</div>` : ''}
        <div style="text-align:center;font-weight:700;font-size:${fs + 2}px;margin-top:6px">${cc.esc(t.HeaderTitle || 'PHIẾU THANH TOÁN')}</div>
        <div style="text-align:center">Số: ${cc.esc(o.code)}${o.voided ? ' — ĐÃ HUỶ' : ''}</div>
        <div style="text-align:center">${cc.esc(cc.fmtWall(o.paidAt))}</div>
        ${t.ShowCashier !== false && o.createdBy ? `<div>Thu ngân: ${cc.esc(o.createdBy)}</div>` : ''}
        <div style="border-top:1px dashed #000;margin:5px 0"></div>
        ${lines}
        <div style="border-top:1px dashed #000;margin:5px 0"></div>
        ${row('TỔNG CỘNG', cc.vnd(o.finalAmount), true)}
        ${row('Tiền mặt khách đưa', cc.num(o.cashReceived))}
        ${row('Tiền thừa', cc.num(o.cashChange))}
        <div style="border-top:1px dashed #000;margin:5px 0"></div>
        ${t.WifiInfo ? `<div style="text-align:center">${cc.esc(t.WifiInfo)}</div>` : ''}
        <div style="text-align:center;font-weight:700;margin-top:4px">${cc.esc(t.FooterMessage || 'Cảm ơn Quý khách!')}</div>
      </div>`,
    };
  }

  async function printReceipt(o) {
    const r = receiptHtml(o);
    await cc.invoke('print_html', { job: { kind: 'receipt', styles: '', body: r.body, widthMm: r.width } });
  }

  // ───────────── Danh sách đơn offline ─────────────

  async function showOrders() {
    const list = await refreshOrders();
    const st = (o) =>
      o.voided && o.syncStatus !== 'synced'
        ? '<span class="pill amber">Đã huỷ · chờ đồng bộ</span>'
        : o.syncStatus === 'synced'
          ? `<span class="pill green">Đã đồng bộ${o.voided ? ' (huỷ)' : ''}</span>`
          : o.syncStatus === 'error'
            ? `<span class="pill red" title="${cc.esc(o.lastError || '')}">Lỗi đồng bộ</span>`
            : '<span class="pill amber">Chờ đồng bộ</span>';
    $('ordersTbl').innerHTML = list.length
      ? '<tr><th>Số đơn</th><th>Giờ bán</th><th>Món</th><th class="num">Tiền</th><th>Trạng thái</th><th></th></tr>' +
        list
          .slice(0, 200)
          .map(
            (o) => `<tr>
          <td>${cc.esc(o.code)}</td><td>${cc.esc(cc.fmtWall(o.paidAt))}</td>
          <td>${cc.esc((o.items || []).map((i) => `${i.name} ×${cc.num(i.qty)}`).join(', '))}</td>
          <td class="num">${cc.vnd(o.finalAmount)}</td><td>${st(o)}</td>
          <td style="white-space:nowrap"><button class="btn" data-print="${cc.esc(o.offlineId)}">In lại</button>
          ${o.syncStatus !== 'synced' && !o.voided ? `<button class="btn btn-danger" data-void="${cc.esc(o.offlineId)}">Huỷ</button>` : ''}</td></tr>`
          )
          .join('')
      : '<tr><td class="empty">Chưa có đơn bán offline</td></tr>';
    $('ordersTbl').dataset.list = '';
    $('ordersTbl')._list = list;
    open('ordersModal');
  }
  $('btnOrders').onclick = showOrders;
  $('ordersTbl').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const list = $('ordersTbl')._list || [];
    if (b.dataset.print) {
      const o = list.find((x) => x.offlineId === b.dataset.print);
      if (o) printReceipt(o).then(() => cc.toast('Đã in lại bill', 'success')).catch((er) => cc.toast(er.message, 'error'));
    } else if (b.dataset.void) {
      const reason = prompt('Lý do huỷ đơn (đã trả lại tiền cho khách):');
      if (!reason || !reason.trim()) return;
      try {
        await cc.invoke('offline_order_void', { offlineId: b.dataset.void, reason: reason.trim() });
        cc.toast('Đã huỷ đơn', 'success');
        showOrders();
        renderGrid();
      } catch (er) {
        cc.toast(er.message, 'error');
      }
    }
  };

  // ───────────── Hộp thoại ─────────────

  function open(id) {
    $(id).classList.remove('hidden');
    cancelAuto();
  }
  function close(id) {
    $(id).classList.add('hidden');
    if (id === 'cashModal') pushDisplay('order');
  }
  document.querySelectorAll('.modal-bg').forEach((bg) => {
    bg.addEventListener('click', (e) => {
      if (e.target === bg || e.target.closest('[data-close]')) close(bg.id);
    });
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelectorAll('.modal-bg:not(.hidden)').forEach((m) => close(m.id));
  });

  // ───────────── Mạng ─────────────

  function setNet(v) {
    online = !!v;
    $('net').className = 'pill ' + (online ? 'green' : 'red');
    $('netText').textContent = online ? 'Đã có mạng' : 'Mất kết nối máy chủ';
    $('btnOnline').disabled = !online;
    if (online) maybeAutoOnline();
    else cancelAuto();
  }

  function busy() {
    return cart.length > 0 || paying || document.querySelector('.modal-bg:not(.hidden)');
  }

  /** Có mạng lại + đang không bán dở → tự về bán online sau vài giây (trang web sẽ gửi đơn offline lên) */
  function maybeAutoOnline() {
    if (autoTimer || busy()) return;
    let left = AUTO_ONLINE_SECONDS;
    const tick = () => {
      if (!online || busy()) return cancelAuto();
      notice('green', `Đã có mạng lại — tự về bán online sau ${left} giây. <button class="btn btn-sm" id="autoGo">Về ngay</button><button class="btn btn-sm" id="autoStay">Ở lại</button>`);
      $('autoGo').onclick = goOnline;
      $('autoStay').onclick = () => {
        cancelAuto();
        stayed = true;
      };
      if (left-- <= 0) return goOnline();
      autoTimer = setTimeout(tick, 1000);
    };
    if (stayed) return;
    tick();
  }
  let stayed = false;

  function cancelAuto() {
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = null;
    if (cache) checkNotices();
  }

  function goOnline() {
    cancelAuto();
    if (cart.length && !confirm('Đơn đang bán dở sẽ bị bỏ. Về bán online?')) return;
    cc.invoke('go_online').catch((e) => cc.toast(e.message, 'error'));
  }

  $('btnOnline').onclick = goOnline;
  $('btnRetry').onclick = async () => {
    $('btnRetry').disabled = true;
    try {
      const ok = await cc.invoke('net_check');
      stayed = false;
      setNet(ok);
      cc.toast(ok ? 'Đã kết nối được máy chủ' : 'Vẫn chưa kết nối được máy chủ', ok ? 'success' : 'error');
    } finally {
      $('btnRetry').disabled = false;
    }
  };
  $('btnSettings').onclick = () => cc.invoke('open_settings');
  $('btnMin').onclick = () => cc.invoke('window_minimize').catch((e) => cc.toast(e.message, 'error'));
  $('btnQuit').onclick = async () => {
    if (!confirm('Tắt phần mềm bán hàng?')) return;
    try {
      await cc.invoke('app_quit', { pin: null });
    } catch (e) {
      if (e.message !== 'PIN_REQUIRED') return cc.toast(e.message, 'error');
      const pin = prompt('Nhập mã PIN để tắt phần mềm');
      if (pin == null) return;
      cc.invoke('app_quit', { pin }).catch((err) => cc.toast(err.message, 'error'));
    }
  };

  cc.listen('cc-net', (s) => setNet(s && s.online));
  load().then(() => cc.invoke('net_status').then((s) => setNet(s.online)).catch(() => {}));
  $('search').focus();
})();
