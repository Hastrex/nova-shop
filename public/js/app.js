(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const csrf = document.querySelector('meta[name="csrf"]')?.content || '';
  const LANG = ['en', 'ru'].includes(document.documentElement.lang) ? document.documentElement.lang : 'lv';
  const DICT = {
    lv: {
      own: 'Vārds', added: 'Pievienots grozam', checkout: 'Noformēt →', addedShort: 'Pievienots', toFree: 'Pievienojiet vēl <b>{sum}</b>, lai piegāde būtu bez maksas',
      less: 'Mazāk', more: 'Vairāk', qty: 'Daudzums', perPc: '/ gab.', remove: 'Dzēst', wait: 'Uzgaidiet…',
      left: '— atlikuši {n} gab.', out: 'Nav pieejams', subscribed: 'Paldies! Apstipriniet pierakstīšanos e-pastā ✦',
      remindOk: 'Paldies! Ja pasūtījums netiks noformēts, pēc dažām stundām atgādināsim.', remindErr: 'Neizdevās. Pamēģiniet vēlreiz.',
    },
    en: {
      own: 'Name', added: 'Added to cart', checkout: 'Checkout →', addedShort: 'Added', toFree: 'Add <b>{sum}</b> more for free shipping',
      less: 'Less', more: 'More', qty: 'Quantity', perPc: '/ pc.', remove: 'Remove', wait: 'Please wait…',
      left: '— only {n} left', out: 'Out of stock', subscribed: 'Thank you! Please confirm via the email we sent ✦',
      remindOk: 'Thank you! If you don’t order, we’ll remind you in a few hours.', remindErr: 'Something went wrong. Please try again.',
    },
    ru: {
      own: 'Имя', added: 'Добавлено в корзину', checkout: 'Оформить →', addedShort: 'Добавлено', toFree: 'Добавьте ещё на <b>{sum}</b> для бесплатной доставки',
      less: 'Меньше', more: 'Больше', qty: 'Количество', perPc: '/ шт.', remove: 'Удалить', wait: 'Подождите…',
      left: '— осталось {n} шт.', out: 'Нет в наличии', subscribed: 'Спасибо! Подтвердите подписку в письме, которое мы отправили ✦',
      remindOk: 'Спасибо! Если заказ не будет оформлен, напомним через несколько часов.', remindErr: 'Не получилось. Попробуйте ещё раз.',
    },
  };
  const T = (k, p = {}) => Object.entries(p).reduce((s, [a, b]) => s.split(`{${a}}`).join(b), DICT[LANG][k]);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Корзина (localStorage) ---------- */
  const KEY = 'cart_v1';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const save = (c) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* приватный режим */ } updateCount(); queueSync(); };

  /* Напоминание о корзине: сервер узнаёт о корзине, только если покупатель попросил напомнить
     или вошёл в аккаунт и подписан на новости (тогда у body есть data-cart-sync) */
  const RKEY = 'cart_remind';
  const remindToken = () => { try { return localStorage.getItem(RKEY) || ''; } catch { return ''; } };
  const setRemindToken = (v) => { try { v ? localStorage.setItem(RKEY, v) : localStorage.removeItem(RKEY); } catch { /* noop */ } };
  const post = (url, body) => fetch(url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(body) });
  // Статистика магазина: только суммы за день, без cookies. Считаем, когда человек листает страницу или нажимает.
  const hit = (s) => { post('/api/hit', { s }).catch(() => {}); };
  const ACTS = ['pointerdown', 'keydown', 'scroll'];
  const firstAct = () => {
    ACTS.forEach((e) => removeEventListener(e, firstAct));
    hit(['visit', ...(location.pathname.startsWith('/product/') ? ['product'] : []), ...($('#checkoutForm') && load().length ? ['checkout'] : [])]);
  };
  ACTS.forEach((e) => addEventListener(e, firstAct, { passive: true }));
  let syncT;
  function queueSync() {
    const token = remindToken();
    if (!token && !document.body.hasAttribute('data-cart-sync')) return;
    clearTimeout(syncT);
    syncT = setTimeout(sendSync, 800);
  }
  function sendSync() {
    syncT = null;
    const token = remindToken();
    post('/api/cart/sync', { token, items: load() }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d && token && !d.known && remindToken() === token) setRemindToken('');
    }).catch(() => {});
  }
  addEventListener('pagehide', () => { if (syncT) { clearTimeout(syncT); sendSync(); } });
  function updateCount() {
    const n = load().reduce((a, i) => a + i.qty, 0);
    const b = $('#cartCount');
    if (b) { b.textContent = n; b.classList.toggle('show', n > 0); }
  }
  function add(id, qty = 1, text = '') {
    const c = load();
    const it = c.find((i) => i.id === id && (i.text || '') === text);
    if (it) it.qty = Math.min(99, it.qty + qty); else c.push(text ? { id, qty, text } : { id, qty });
    save(c);
    hit(['cart']);
  }

  let toastT;
  function toast(html) {
    const t = $('#toast');
    if (!t) return;
    t.innerHTML = html;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 3200);
  }

  /* ---------- Имя на товаре: проверка и предпросмотр ---------- */
  const own = $('#ownText'); // поле на странице товара; в наборах — [data-own]
  async function checkOwn(own) {
    const seq = own.seq = (own.seq || 0) + 1;
    const text = own.value.trim();
    const wrap = own.closest('.own'); const box = $('.own-preview', wrap); const err = $('.own-err', wrap);
    if (!text) {
      const empty = own.dataset.empty || ''; // имя обязательно
      box.hidden = true; err.textContent = empty; own.toggleAttribute('aria-invalid', !!empty);
      return empty ? null : '';
    }
    const url = `${own.dataset.url}?text=${encodeURIComponent(text)}`;
    let msg = '';
    try { const r = await fetch(url); if (!r.ok) msg = (await r.json().catch(() => ({}))).error || T('remindErr'); } catch { msg = T('remindErr'); }
    if (seq === own.seq) {
      err.textContent = msg;
      own.toggleAttribute('aria-invalid', !!msg);
      box.hidden = !!msg;
      if (!msg) $('.own-layer', box).src = url;
    }
    if (msg) return null;
    return own.tagName === 'TEXTAREA' ? text.normalize('NFC').replace(/[^\S\n]+/g, ' ') : text.normalize('NFC').replace(/\s+/g, ' ').toLocaleUpperCase('lv');
  }
  $$('#ownText, [data-own]').forEach((el) => {
    let t;
    el.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => checkOwn(el), 350); });
    if (el.value) checkOwn(el); // браузер вернул текст после «Назад»
  });

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-add]');
    if (!btn) return;
    e.preventDefault();
    const text = btn.id === 'addBtn' && own ? await checkOwn(own) : '';
    if (text === null) { own.focus(); return; }
    const qty = btn.id === 'addBtn' ? Math.max(1, parseInt($('#qty')?.value, 10) || 1) : 1;
    add(Number(btn.dataset.add), qty, text);
    toast(`${btn.dataset.image ? `<img src="${esc(btn.dataset.image)}" alt="">` : ''}<div><b>${T('added')}</b><br><span style="opacity:.7">${esc(btn.dataset.title)}</span></div><a href="/cart">${T('checkout')}</a>`);
    if (btn.classList.contains('quick')) {
      const lbl = btn.querySelector('.lbl');
      const old = lbl.textContent;
      btn.classList.add('done'); lbl.textContent = T('addedShort');
      setTimeout(() => { btn.classList.remove('done'); lbl.textContent = old; }, 1600);
    }
  });

  /* ---------- Подарочные наборы ---------- */
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-add-set]');
    if (!btn || btn.disabled) return;
    const items = $$('[data-set-item]', btn.closest('.set')).map((i) => ({ i, field: $('[data-own]', i.closest('.set-item') || i) }));
    btn.disabled = true; // пока проверяем имя, второй раз не добавляем
    const texts = await Promise.all(items.map(({ field }) => (field ? checkOwn(field) : '')));
    btn.disabled = false;
    const bad = texts.indexOf(null);
    if (bad >= 0) { items[bad].field.focus(); return; }
    items.forEach(({ i }, n) => add(Number(i.value), Number(i.dataset.qty) || 1, texts[n]));
    toast(`${btn.dataset.image ? `<img src="${esc(btn.dataset.image)}" alt="">` : ''}<div><b>${T('added')}</b><br><span style="opacity:.7">${esc(btn.dataset.title)}</span></div><a href="/cart">${T('checkout')}</a>`);
  });

  /* ---------- Промокод ---------- */
  const PKEY = 'promo_v1';
  const getPromo = () => { try { return localStorage.getItem(PKEY) || ''; } catch { return ''; } };
  const setPromo = (c) => { try { c ? localStorage.setItem(PKEY, c) : localStorage.removeItem(PKEY); } catch { /* noop */ } };
  // код из ссылки вида ?promo=CODE
  try { const u = new URL(location.href); const pc = u.searchParams.get('promo'); if (pc) setPromo(pc.trim().toUpperCase()); } catch { /* noop */ }

  async function quote() {
    const r = await fetch('/api/cart', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ items: load(), code: getPromo(), country: $('#country_code') ? $('#country_code').value : '' }) });
    if (!r.ok) throw new Error('quote failed');
    return r.json();
  }

  function renderPromo(d) {
    const box = $('#promoBox'); if (!box) return;
    const p = d.promo;
    const msg = $('#promoMsg');
    $('#promoApplied').hidden = !(p && p.ok);
    $('#promoForm').hidden = !!(p && p.ok);
    if (p && p.ok) { $('#promoCode').textContent = p.code; $('#promoLabel').textContent = p.label || ''; msg.textContent = ''; msg.className = 'promo-msg'; }
    else if (p && p.error) { msg.textContent = p.error; msg.className = 'promo-msg err'; setPromo(''); }
    const pf = $('#promoField'); if (pf) pf.value = p && p.ok ? p.code : '';
    const row = $('#sumDiscRow'); if (row) { row.hidden = !(d.promo && d.promo.discount); if (d.promo && d.promo.discount) { $('#sumDisc').textContent = d.promo.discount; if (d.promo.rowLabel) row.firstElementChild.textContent = d.promo.rowLabel; } }
  }
  async function refreshTotals() { if ($('#cartWrap')) await renderCart(); else if ($('#checkoutForm')) { const d = await quote(); fillSummary(d); renderPromo(d); } }
  $('#promoApply')?.addEventListener('click', async () => {
    const v = $('#promoInput').value.trim().toUpperCase(); if (!v) return;
    setPromo(v); await refreshTotals().catch(() => {});
  });
  // Штат нужен только США, Канаде и Австралии
  function toggleState() {
    const box = $('#stateField'); if (!box) return;
    const need = box.dataset.need.split(',').includes($('#country_code').value);
    box.hidden = !need; $('#state').required = need;
  }
  toggleState();
  window.addEventListener('pageshow', toggleState); // браузер вернул страну после «Назад»
  $('#country_code')?.addEventListener('change', () => { toggleState(); refreshTotals().catch(() => {}); });
  $('#promoInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#promoApply').click(); } });
  $('#promoRemove')?.addEventListener('click', async () => { setPromo(''); $('#promoInput').value = ''; await refreshTotals().catch(() => {}); });

  const ownLine = (i) => (i.text ? `<span class="own-line">${esc(i.textLabel || T('own'))}: <b>${esc(i.text)}</b></span>` : '');
  function fillSummary(d) {
    if ($('#ownNote')) $('#ownNote').hidden = !d.personal;
    if ($('#sumSub')) $('#sumSub').textContent = d.subtotal;
    if ($('#sumShip')) $('#sumShip').textContent = d.shipping;
    if ($('#sumTotal')) $('#sumTotal').textContent = d.total;
    if ($('#sumVatRow')) { $('#sumVatRow').hidden = !d.vat; if (d.vat) $('#sumVat').textContent = d.vat; }
    if ($('#customsNote')) $('#customsNote').hidden = !d.outsideEu;
    const fb = $('#freeBar');
    if (fb) {
      fb.hidden = !d.toFree;
      if (d.toFree) { $('#freeText').innerHTML = T('toFree', { sum: esc(d.toFree) }); $('#freeFill').style.width = `${d.freePct}%`; }
    }
  }

  async function renderCart() {
    const wrap = $('#cartWrap');
    if (!wrap) return;
    const d = await quote();
    // синхронизируем с сервером (удалённые товары, остатки)
    save(d.items.map((i) => (i.text ? { id: i.id, qty: i.qty, text: i.text } : { id: i.id, qty: i.qty })));
    $('#cartEmpty').hidden = d.items.length > 0;
    wrap.hidden = d.items.length === 0;
    $('#cartLines').innerHTML = d.items.map((i, n) => `
      <div class="line">
        <a href="/product/${esc(i.slug)}"><img src="${esc(i.image)}" alt=""></a>
        <div><a class="t" href="/product/${esc(i.slug)}">${esc(i.title)}</a>${ownLine(i)}<span class="p">${esc(i.price)} ${T('perPc')}</span></div>
        <div class="r">
          <div class="qty"><button data-cq="${n}" data-d="-1" aria-label="${T('less')}">−</button><input value="${i.qty}" readonly aria-label="${T('qty')}"><button data-cq="${n}" data-d="1" aria-label="${T('more')}">+</button></div>
          <b>${esc(i.line)}</b>
          <button class="rm" data-rm="${n}">${T('remove')}</button>
        </div>
      </div>`).join('');
    fillSummary(d);
    renderPromo(d);
  }

  document.addEventListener('click', (e) => {
    const q = e.target.closest('[data-cq]');
    const rm = e.target.closest('[data-rm]');
    if (!q && !rm) return;
    let c = load();
    if (q) {
      const it = c[Number(q.dataset.cq)]; // строки корзины идут в том же порядке
      if (it) it.qty = Math.max(1, Math.min(99, it.qty + Number(q.dataset.d)));
    } else c = c.filter((i, n) => n !== Number(rm.dataset.rm));
    save(c);
    renderCart();
  });

  async function renderCheckout() {
    const form = $('#checkoutForm');
    if (!form) return;
    const d = await quote();
    if (!d.items.length) { location.href = '/cart'; return; }
    $('#cartField').value = JSON.stringify(load());
    if (!getPromo() && $('#promoField')?.value) setPromo($('#promoField').value);
    $('#miniLines').innerHTML = d.items.map((i) => `<div style="display:flex;gap:12px;align-items:center"><img src="${esc(i.image)}" alt="" style="width:52px;height:52px;border-radius:12px;object-fit:cover"><div style="flex:1;font-size:14px"><b>${esc(i.title)}</b><br>${i.text ? `<span>${esc(i.textLabel || T('own'))}: <b>${esc(i.text)}</b></span><br>` : ''}<span style="color:var(--muted)">${i.qty} × ${esc(i.price)}</span></div><b style="font-size:14px">${esc(i.line)}</b></div>`).join('');
    fillSummary(d);
    renderPromo(d);
    form.addEventListener('submit', () => { $('#cartField').value = JSON.stringify(load()); $('#payBtn').setAttribute('disabled', ''); $('#payBtn').textContent = T('wait'); });
  }

  if ($('[data-clear-cart]')) { save([]); setPromo(''); }

  /* ---------- Товар: галерея и количество ---------- */
  $$('.thumbs button').forEach((b) => b.addEventListener('click', () => {
    $('#mainImg').src = b.dataset.src;
    $$('.thumbs button').forEach((x) => x.classList.toggle('on', x === b));
  }));
  $$('[data-q]').forEach((b) => b.addEventListener('click', () => {
    const i = $('#qty');
    i.value = Math.max(1, Math.min(Number(i.max) || 99, (parseInt(i.value, 10) || 1) + Number(b.dataset.q)));
  }));

  /* ---------- Варианты товара ---------- */
  $$('.vbtn').forEach((b) => b.addEventListener('click', () => {
    $$('.vbtn').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    const add = $('#addBtn');
    add.dataset.add = b.dataset.vid; add.dataset.title = b.dataset.title; add.dataset.image = b.dataset.image;
    const stock = Number(b.dataset.stock);
    add.toggleAttribute('disabled', stock < 1);
    $('#variantName').textContent = b.dataset.label;
    $('#pdpPrice').innerHTML = `<b>${esc(b.dataset.price)}</b>${b.dataset.compare ? `<s>${esc(b.dataset.compare)}</s>` : ''}`;
    $('#stockLine').innerHTML = stock > 0 ? `<span class="stock-ok">${esc($('#stockLine').dataset.in)}${stock < 10 ? ' ' + T('left', { n: stock }) : ''}</span>` : `<span class="status st-cancelled">${T('out')}</span>`;
    const q = $('#qty'); if (q) { q.max = Math.max(1, Math.min(stock, 99)); q.value = Math.min(Number(q.value) || 1, Number(q.max)); }
    if (b.dataset.image) {
      $('#mainImg').src = b.dataset.image;
      $$('.thumbs button').forEach((x) => x.classList.toggle('on', x.dataset.src === b.dataset.image));
    }
    history.replaceState(null, '', `?v=${b.dataset.vid}`);
  }));

  /* ---------- UI ---------- */
  $$('[data-autosubmit]').forEach((el) => el.addEventListener('change', () => el.form.submit()));
  $$('[data-confirm-send]').forEach((b) => b.addEventListener('click', (e) => {
    const sel = b.form.querySelector('select[name=audience]');
    if (!confirm(`Отправить письмо: ${sel.options[sel.selectedIndex].text}?`)) e.preventDefault();
  }));
  $$('form[data-confirm]').forEach((f) => f.addEventListener('submit', (e) => { if (!confirm(f.dataset.confirm)) e.preventDefault(); }));
  const header = $('#header');
  if (header) addEventListener('scroll', () => header.classList.toggle('scrolled', scrollY > 10), { passive: true });
  $('#sideBtn')?.addEventListener('click', () => $('#side').classList.toggle('open'));
  $('#csvFile')?.addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => { $('#csvArea').value = r.result; };
    r.readAsText(f);
  });
  $('#burger')?.addEventListener('click', () => $('#nav').classList.toggle('open'));
  $('#subForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      const r = await fetch('/subscribe', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(new FormData(f)) });
      if (!r.ok) throw new Error();
      f.innerHTML = `<p class="sub-ok">${T('subscribed')}</p>`;
    } catch { btn.disabled = false; f.querySelector('input[type=email]').focus(); }
  });

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -40px' });
    $$('.reveal').forEach((el, i) => { el.style.transitionDelay = `${(i % 4) * 70}ms`; io.observe(el); });
  } else $$('.reveal').forEach((el) => el.classList.add('in'));

  /* ---------- Полоски внизу экрана: сообщение о cookies и кнопка покупки на телефоне ---------- */
  const policy = $('#policy'); const bar = $('#buyBar');
  const dock = () => {
    const h = (el) => (el && !el.hidden ? el.offsetHeight : 0);
    document.documentElement.style.setProperty('--bar', `${h(bar)}px`);
    document.documentElement.style.setProperty('--dock', `${h(bar) + h(policy)}px`);
  };
  addEventListener('resize', dock);
  if (policy) {
    const ver = policy.dataset.version || '1';
    const cookieVer = (document.cookie.match(/(?:^|; )policy_ok=([^;]*)/) || [])[1];
    let stored = null;
    try { stored = localStorage.getItem('policy_ok'); } catch { /* приватный режим */ }
    if (stored !== ver && decodeURIComponent(cookieVer || '') !== ver) {
      policy.hidden = false;
      $('#policyAccept').addEventListener('click', () => {
        try { localStorage.setItem('policy_ok', ver); } catch { /* noop */ }
        document.cookie = `policy_ok=${encodeURIComponent(ver)}; max-age=${365 * 24 * 3600}; path=/; samesite=lax`;
        policy.hidden = true;
        dock();
      });
    }
  }
  const addBtn = $('#addBtn');
  if (bar && addBtn && 'IntersectionObserver' in window) {
    const go = $('#buyBarBtn'); const variants = $('.variant-box');
    let chosen = !variants; // размер или цвет человек должен выбрать сам
    let away = false;
    const sync = () => {
      $('#buyBarPrice').textContent = $('#pdpPrice b')?.textContent || '';
      go.textContent = chosen ? go.dataset.add2 : go.dataset.pick;
      bar.hidden = !away || (addBtn.disabled && chosen);
      dock();
    };
    $$('.vbtn').forEach((b) => b.addEventListener('click', () => { chosen = true; setTimeout(sync); }));
    go.addEventListener('click', () => {
      if (!chosen) return variants.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (own?.required && !own.value.trim()) own.scrollIntoView({ behavior: 'smooth', block: 'center' });
      addBtn.click();
    });
    new IntersectionObserver(([en]) => { away = !en.isIntersecting; sync(); }).observe(addBtn);
  }
  dock();

  $('#remindForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#remindMsg'); const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const r = await post('/api/cart/remind', { email: $('#remindEmail').value, items: load() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { msg.textContent = d.error || T('remindErr'); msg.className = 'promo-msg err'; btn.disabled = false; return; }
      setRemindToken(d.token);
      e.target.hidden = true; $('#remindText').hidden = true;
      msg.textContent = T('remindOk'); msg.className = 'promo-msg';
    } catch { msg.textContent = T('remindErr'); msg.className = 'promo-msg err'; btn.disabled = false; }
  });

  // Ссылка из письма /cart?restore=…: добавляем недостающие товары к тому, что уже в корзине
  async function restoreCart() {
    const u = new URL(location.href); const token = u.searchParams.get('restore');
    if (!token || !$('#cartWrap')) return;
    u.searchParams.delete('restore'); history.replaceState(null, '', u.pathname + u.search);
    const r = await fetch(`/api/cart/saved/${encodeURIComponent(token)}`);
    if (!r.ok) return;
    const c = load();
    for (const i of (await r.json()).items) if (!c.some((x) => x.id === i.id && (x.text || '') === (i.text || ''))) c.push(i);
    save(c);
  }

  updateCount();
  restoreCart().catch(() => {}).then(renderCart).catch(() => {});
  renderCheckout().catch(() => {});
})();

// Copy-to-clipboard buttons (admin share card, product page share row)
// Фото к отзыву: уменьшаем в браузере до 1000 px. Вместе с размером уходят и скрытые данные снимка (место съёмки).
(() => {
  const box = document.getElementById('rvPhoto'); if (!box || !window.createImageBitmap) return;
  const [file, out] = box.querySelectorAll('input'); const note = box.querySelector('[role=status]'); const prev = box.querySelector('.rv-preview'); const btn = box.closest('form').querySelector('button.accent'); const hint = note.textContent;
  let job = 0; box.hidden = false;
  const clear = () => { out.value = ''; prev.hidden = true; note.textContent = hint; };
  prev.querySelector('button').addEventListener('click', () => { job++; file.value = ''; clear(); btn.disabled = false; file.focus(); });
  file.addEventListener('change', async () => {
    const my = ++job; clear(); const f = file.files[0]; if (!f) { btn.disabled = false; return; }
    btn.disabled = true;
    try {
      const bmp = await createImageBitmap(f); const k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      let url = ''; for (const q of [0.82, 0.65, 0.45]) { url = c.toDataURL('image/jpeg', q); if (url.length < 900000) break; }
      if (my !== job) return;
      if (!url.startsWith('data:image/jpeg') || url.length >= 900000) throw new Error('size');
      out.value = url; prev.querySelector('img').src = url; prev.hidden = false;
    } catch { if (my === job) { file.value = ''; note.textContent = box.dataset.err; } }
    if (my === job) btn.disabled = false;
  });
})();

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b || !navigator.clipboard) return;
  navigator.clipboard.writeText(b.dataset.copy).then(() => {
    if (b.dataset.copied) {
      b.classList.add('copied'); b.setAttribute('title', b.dataset.copied);
      setTimeout(() => { b.classList.remove('copied'); b.setAttribute('title', b.getAttribute('aria-label') || ''); }, 1800);
      return;
    }
    const old = b.textContent; b.textContent = '✓ ' + old.replace(/^\S+\s/, ''); setTimeout(() => { b.textContent = old; }, 1500);
  });
});
