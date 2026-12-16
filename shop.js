const SHEET_URL = ''; // URL CSV publicado da Google Sheet; vazio → products.csv (fallback sample.csv)
const IG_USER = 'mr_sports.pt';

// ---------- lógica pura (testável em Node) ----------

// shortcut: parser mínimo (aspas, "" escapado, CRLF/LF); sem suporte a delimitadores diferentes de vírgula.
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ''));
}

const num = v => { const n = parseFloat(String(v ?? '').replace(/[€\s]/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };

export function toProducts(rows) {
  const [head = [], ...body] = rows;
  const h = head.map(x => x.trim().toLowerCase());
  return body.map(r => {
    const o = {}; h.forEach((k, i) => { o[k] = (r[i] ?? '').trim(); });
    return {
      id: o.id, nome: o.nome, clube: o.clube, categoria: o.categoria,
      preco: num(o.preco) ?? 0,
      preco_personalizada: num(o.preco_personalizada),
      tamanhos: o.tamanhos ? o.tamanhos.split('|').map(t => t.trim()).filter(Boolean) : [],
      imagem: o.imagem,
      ativo: o.ativo.toLowerCase() === 'sim',
    };
  });
}

export async function loadProducts(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return toProducts(parseCSV(await res.text()));
}

const cents = n => Math.round(n * 100);
export const cartTotal = cart => cart.reduce((s, i) => s + cents(i.preco) * i.qtd, 0) / 100;
export const euro = n => n.toFixed(2).replace('.', ',') + '€';

export function buildMessage(cart, ponto) {
  const lines = cart.map(i => {
    const parts = [`${i.qtd}x ${i.nome}`, i.tamanho];
    if (i.personalizacao) parts.push(`"${i.personalizacao}"`);
    parts.push(euro(cents(i.preco) * i.qtd / 100));
    return parts.join(' — ');
  });
  return ['Olá Mr.Sports! Quero encomendar:', ...lines, `Total: ${euro(cartTotal(cart))}`, `Ponto de entrega: ${ponto || '___'}`].join('\n');
}

// camisolas na mão -> linhas do carrinho + o que falta escolher
// opt = { [id]: { size, pers, nome, num } }
export function handLines(items, opt) {
  const lines = [], missing = [];
  for (const p of items) {
    const o = opt[p.id] || {};
    const pers = o.pers && p.preco_personalizada != null ? `${o.nome || ''} ${o.num || ''}`.trim().toUpperCase() : null;
    if (!o.size) missing.push({ id: p.id, nome: p.nome, what: 'tamanho' });
    if (pers === '') missing.push({ id: p.id, nome: p.nome, what: 'nome' });
    lines.push({ id: p.id, nome: p.nome, tamanho: o.size || null, personalizacao: pers || null, preco: pers ? p.preco_personalizada : p.preco, qtd: 1 });
  }
  return { lines, missing };
}

export function addLines(cart, lines) {
  for (const l of lines) {
    const ex = cart.find(i => i.id === l.id && i.tamanho === l.tamanho && i.personalizacao === l.personalizacao);
    if (ex) ex.qtd = Math.min(20, ex.qtd + l.qtd); else cart.push({ ...l });
  }
  return cart;
}

// ---------- DOM ----------
if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const KEY = 'mrsport-cart';
  const coarse = matchMedia('(pointer: coarse)').matches;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let products = [], cart = [], ids = [], inspId = null, lastFocus = null;
  const opt = {};
  const byId = id => products.find(x => x.id === id);
  const fire = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

  try { cart = JSON.parse(localStorage.getItem(KEY)) || []; } catch { cart = []; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch {} };

  let tt;
  const toast = (msg, big, ms = 2200) => {
    const t = $('toast'); t.textContent = msg; t.classList.toggle('big', !!big); t.classList.add('show');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms);
  };

  const HINT = coarse ? 'Arrasta para percorrer · toca numa camisola para a tirar' : 'Arrasta para percorrer · clica numa camisola para a tirar';
  const HINT_HAND = coarse ? 'Toca na camisola da mão para a ver em 3D' : 'Clica na camisola da mão para a ver em 3D · no lugar vazio para a devolver';
  $('hint').textContent = HINT;

  // ---------- mão ----------
  const handEl = $('hand'), list = $('h-list'), addBtn = $('h-add');
  const unitOf = (p, o) => (o.pers && p.preco_personalizada != null) ? p.preco_personalizada : p.preco;

  function sizeButtons(box, p, o, onPick) {
    box.replaceChildren(...p.tamanhos.map(t => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = t; b.setAttribute('aria-pressed', String(o.size === t));
      b.onclick = () => { o.size = t; box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); onPick(); };
      return b;
    }));
  }

  function itemEl(id) {
    const p = byId(id), o = opt[id];
    const li = document.createElement('li');
    li.className = 'h-item'; li.dataset.id = id;
    li.innerHTML = '<img class="h-thumb" alt="" decoding="async"><div class="h-info"><p class="h-name"></p><p class="h-price"></p><p class="h-need">Falta o tamanho</p></div>' +
      '<div class="sizes" role="group"></div>' +
      '<label class="toggle"><input type="checkbox"><span></span></label>' +
      '<div class="pers" hidden><input type="text" maxlength="12" placeholder="Nome" autocomplete="off"><input type="text" inputmode="numeric" maxlength="2" placeholder="Nº" autocomplete="off"></div>' +
      '<div class="h-actions"><button type="button" class="link h-3d">Ver em 3D</button><button type="button" class="link h-back">Devolver</button></div>';
    li.querySelector('img').src = p.imagem;
    li.querySelector('.h-name').textContent = p.nome;
    const price = li.querySelector('.h-price');
    const drawPrice = () => { price.textContent = euro(unitOf(p, o)); };
    drawPrice();
    const sizes = li.querySelector('.sizes');
    sizes.setAttribute('aria-label', `Tamanho da ${p.nome}`);
    sizeButtons(sizes, p, o, () => { updateFoot(); drawInspect(); });
    const tog = li.querySelector('.toggle'), chk = tog.querySelector('input'), pers = li.querySelector('.pers');
    const [nome, num] = pers.querySelectorAll('input');
    if (p.preco_personalizada == null) tog.hidden = true;
    tog.querySelector('span').textContent = `Nome e número · ${euro(p.preco_personalizada ?? 0)}`;
    chk.checked = !!o.pers; pers.hidden = !o.pers; nome.value = o.nome || ''; num.value = o.num || '';
    nome.setAttribute('aria-label', `Nome na ${p.nome}`); num.setAttribute('aria-label', `Número na ${p.nome}`);
    chk.onchange = () => { o.pers = chk.checked; pers.hidden = !o.pers; drawPrice(); updateFoot(); if (o.pers) nome.focus(); };
    nome.oninput = () => { o.nome = nome.value; updateFoot(); };
    num.oninput = () => { num.value = num.value.replace(/\D/g, ''); o.num = num.value; updateFoot(); };
    li.querySelector('.h-3d').onclick = e => { lastFocus = e.currentTarget; fire('jersey:inspect', { id }); };
    const backBtn = li.querySelector('.h-back');
    backBtn.setAttribute('aria-label', `Devolver ${p.nome} ao varão`);
    backBtn.onclick = () => fire('jersey:release', { id });
    return li;
  }

  function updateFoot() {
    const items = ids.map(byId).filter(Boolean), n = items.length;
    const { lines, missing } = handLines(items, opt);
    const ms = missing.filter(m => m.what === 'tamanho'), mp = missing.filter(m => m.what === 'nome');
    list.querySelectorAll('.h-item').forEach(li => {
      li.classList.toggle('need-size', ms.some(m => m.id === li.dataset.id));
      li.classList.toggle('need-name', mp.some(m => m.id === li.dataset.id));
    });
    const parts = [];
    if (ms.length) parts.push(ms.length === 1 ? `o tamanho da ${ms[0].nome}` : `${ms.length} tamanhos`);
    if (mp.length) parts.push(mp.length === 1 ? `o nome ou número da ${mp[0].nome}` : `${mp.length} personalizações`);
    const many = parts.length > 1 || ms.length > 1 || mp.length > 1;
    $('h-msg').textContent = parts.length ? `${many ? 'Faltam' : 'Falta'} ${parts.join(' e ')}.` : `Total ${euro(cartTotal(lines))}`;
    $('h-msg').classList.toggle('warn', parts.length > 0);
    addBtn.disabled = parts.length > 0 || !n;
    addBtn.textContent = n > 1 ? `Adicionar ${n} ao carrinho` : 'Adicionar ao carrinho';
  }

  function renderHand() {
    const n = ids.length;
    handEl.classList.toggle('open', n > 0); handEl.inert = n === 0;
    if (!n) handEl.classList.remove('expanded');
    $('h-count').textContent = n;
    list.replaceChildren(...ids.map(itemEl));
    updateFoot();
    $('hint').textContent = n ? HINT_HAND : HINT;
  }

  window.addEventListener('jersey:hand', e => {
    const prev = ids.length;
    ids = (e.detail?.ids || []).filter(byId);
    for (const k in opt) if (!ids.includes(k)) delete opt[k];
    ids.forEach(id => { opt[id] ||= { size: null, pers: false, nome: '', num: '' }; });
    renderHand();
    if (ids.length > prev) list.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
  });

  $('h-toggle').onclick = () => {
    const on = handEl.classList.toggle('expanded');
    $('h-toggle').setAttribute('aria-expanded', String(on));
  };

  addBtn.onclick = () => {
    const items = ids.map(byId).filter(Boolean);
    const { lines, missing } = handLines(items, opt);
    if (missing.length || !lines.length) return;
    addLines(cart, lines); save(); renderCart();
    const btn = $('cart-btn'), r = btn.getBoundingClientRect();
    fire('hand:clear', { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    toast(lines.length > 1 ? `${lines.length} camisolas no carrinho` : 'Camisola no carrinho');
    if (!still()) setTimeout(() => btn.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }, { transform: 'scale(1)' }],
      { duration: 360, easing: 'cubic-bezier(.23,1,.32,1)' }), 640);
  };

  // ---------- inspeção ----------
  const inspEl = $('inspect');
  function drawInspect() {
    const p = byId(inspId); if (!p) return;
    const o = opt[inspId];
    $('i-clube').textContent = p.clube; $('i-nome').textContent = p.nome;
    $('i-preco').textContent = euro(o ? unitOf(p, o) : p.preco);
    const box = $('i-sizes');
    box.hidden = !o;
    if (o) sizeButtons(box, p, o, () => { renderHand(); });
  }
  window.addEventListener('jersey:inspect', e => {
    inspId = e.detail?.id ?? null;
    if (!byId(inspId)) {
      inspId = null;
      if (!inspEl.hidden) { inspEl.hidden = true; lastFocus?.focus?.({ preventScroll: true }); lastFocus = null; }
      return;
    }
    lastFocus ||= document.activeElement;
    drawInspect();
    inspEl.hidden = false;
    $('i-back').focus({ preventScroll: true });
  });
  $('i-back').onclick = () => fire('jersey:inspect', { id: null });

  // ---------- carrinho ----------
  const cartEl = $('cart'), send = $('c-send');
  function renderCart() {
    $('cart-count').textContent = cart.reduce((s, i) => s + i.qtd, 0);
    const ul = $('c-lines'); ul.replaceChildren();
    cart.forEach((it, idx) => {
      const li = document.createElement('li');
      const meta = [it.tamanho, it.personalizacao && `"${it.personalizacao}"`].filter(Boolean).join(' · ');
      li.innerHTML = '<div><div class="l-name"></div><div class="l-meta"></div></div><div class="l-price"></div>' +
        '<div class="l-ctrl"><div class="qty"><button type="button" aria-label="Menos">−</button><output></output><button type="button" aria-label="Mais">+</button></div>' +
        '<button type="button" class="l-rm">Remover</button></div>';
      li.querySelector('.l-name').textContent = it.nome;
      li.querySelector('.l-meta').textContent = meta;
      li.querySelector('.l-price').textContent = euro(cents(it.preco) * it.qtd / 100);
      li.querySelector('output').textContent = it.qtd;
      const [minus, plus] = li.querySelectorAll('.qty button');
      minus.setAttribute('aria-label', `Menos ${it.nome}`); plus.setAttribute('aria-label', `Mais ${it.nome}`);
      const rm = li.querySelector('.l-rm'); rm.setAttribute('aria-label', `Remover ${it.nome}`);
      minus.onclick = () => { if (it.qtd > 1) it.qtd--; else cart.splice(idx, 1); save(); renderCart(); };
      plus.onclick = () => { it.qtd = Math.min(20, it.qtd + 1); save(); renderCart(); };
      rm.onclick = () => { cart.splice(idx, 1); save(); renderCart(); };
      ul.append(li);
    });
    $('c-total').textContent = euro(cartTotal(cart));
    send.disabled = cart.length === 0;
  }
  function openCart() {
    if (inspId) fire('jersey:inspect', { id: null });
    cartEl.classList.add('open'); cartEl.inert = false; $('backdrop').hidden = false;
    $('cart-btn').setAttribute('aria-expanded', 'true'); $('c-close').focus({ preventScroll: true });
  }
  function closeCart() {
    if (!cartEl.classList.contains('open')) return;
    cartEl.classList.remove('open'); cartEl.inert = true; $('backdrop').hidden = true;
    $('cart-btn').setAttribute('aria-expanded', 'false'); $('cart-btn').focus({ preventScroll: true });
  }
  $('cart-btn').onclick = openCart;
  $('c-close').onclick = closeCart;
  $('backdrop').onclick = closeCart;
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (inspId) fire('jersey:inspect', { id: null });
    else if (cartEl.classList.contains('open')) closeCart();
    else if (handEl.classList.contains('expanded')) $('h-toggle').click();
  });

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    ta.remove(); return ok;
  }
  send.onclick = async () => {
    if (!cart.length) return;
    const ok = await copyText(buildMessage(cart, $('c-ponto').value));
    toast(ok ? 'Mensagem copiada. É só colar e enviar na conversa.' : 'Não deu para copiar. Escreve o pedido na conversa.', true, 6000);
    const url = 'https://ig.me/m/' + IG_USER;
    if (!window.open(url, '_blank')) location.href = url;
  };

  // arranque
  renderCart();
  (async () => {
    try {
      products = (await loadProducts(SHEET_URL || 'products.csv').catch(() => loadProducts('sample.csv'))).filter(p => p.ativo);
      const { initScene } = await import('./scene.js');
      initScene($('scene'), products);
    } catch (err) {
      console.error(err);
      const el = $('load-error');
      el.textContent = 'Não foi possível carregar as camisolas. Tenta recarregar a página.';
      el.hidden = false; $('hint').hidden = true;
    }
  })();
}
