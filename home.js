// Mr. Sports — página inicial: Lenis + ScrollTrigger e animações das secções.
// gsap, ScrollTrigger e Lenis vêm de <script> clássicos (CDN) carregados antes deste módulo.
const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasGsap = !!(window.gsap && window.ScrollTrigger);

const header = $('.site-header');
const hero = $('#hero');
const rail = $('#rail');

// header fica translúcido depois do hero
const solid = () => header.classList.toggle('is-solid', scrollY > hero.offsetHeight - innerHeight * 0.9);
addEventListener('scroll', solid, { passive: true });
addEventListener('resize', solid);
solid();

// holofote que segue o rato (botões e cartões)
document.addEventListener('pointermove', (e) => {
  const t = e.target.closest?.('[data-spotlight]');
  if (!t) return;
  const r = t.getBoundingClientRect();
  t.style.setProperty('--mx', e.clientX - r.left + 'px');
  t.style.setProperty('--my', e.clientY - r.top + 'px');
  if (e.pointerType === 'mouse' && t.classList.contains('cat')) { // inclinação da camisola segue o rato
    t.style.setProperty('--nx', ((e.clientX - r.left) / r.width * 2 - 1).toFixed(3));
    t.style.setProperty('--ny', ((e.clientY - r.top) / r.height * 2 - 1).toFixed(3));
  }
}, { passive: true });
document.addEventListener('pointerout', (e) => {
  const t = e.target.closest?.('.cat');
  if (t && !t.contains(e.relatedTarget)) { t.style.setProperty('--nx', 0); t.style.setProperty('--ny', 0); }
}, { passive: true });

// carrossel arrastável (rato; em toque o scroll nativo já arrasta)
const tweenScroll = (x) => {
  const max = rail.scrollWidth - rail.clientWidth;
  x = Math.max(0, Math.min(max, x));
  if (reduce || !window.gsap) return rail.scrollTo({ left: x });
  const o = { x: rail.scrollLeft };
  gsap.to(o, { x, duration: 0.9, ease: 'power3.out', overwrite: 'auto', onUpdate: () => (rail.scrollLeft = o.x) });
};
{
  let down = false, sx = 0, sl = 0, lastX = 0, v = 0;
  rail.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    down = true; sx = lastX = e.clientX; sl = rail.scrollLeft; v = 0;
    rail.classList.add('is-drag'); rail.setPointerCapture(e.pointerId);
  });
  rail.addEventListener('pointermove', (e) => {
    if (!down) return;
    v = e.clientX - lastX; lastX = e.clientX;
    rail.scrollLeft = sl - (e.clientX - sx);
  });
  const up = () => {
    if (!down) return;
    down = false; rail.classList.remove('is-drag');
    tweenScroll(rail.scrollLeft - v * 14); // inércia curta
  };
  rail.addEventListener('pointerup', up); rail.addEventListener('pointercancel', up);
  const step = () => (rail.firstElementChild?.getBoundingClientRect().width || 300) + 16;
  $('#rail-prev').addEventListener('click', () => tweenScroll(rail.scrollLeft - step()));
  $('#rail-next').addEventListener('click', () => tweenScroll(rail.scrollLeft + step()));
  const bar = $('#rail-prog');
  const prog = () => {
    const max = rail.scrollWidth - rail.clientWidth || 1;
    bar.style.transform = `scaleX(${0.12 + 0.88 * (rail.scrollLeft / max)})`;
  };
  rail.addEventListener('scroll', prog, { passive: true }); prog();
}

let lenis = null;
if (!reduce && hasGsap && window.Lenis) {
  gsap.registerPlugin(ScrollTrigger);
  lenis = new Lenis({ lerp: 0.08 });
  window.lenis = lenis;
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
} else if (hasGsap) {
  gsap.registerPlugin(ScrollTrigger);
}

// links âncora
$$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
  const id = a.getAttribute('href');
  const t = id.length > 1 && $(id);
  if (!t || !lenis) return; // sem Lenis: âncora nativa + scroll-margin-top
  e.preventDefault();
  lenis.scrollTo(t, { offset: id === '#hero' ? 0 : -header.offsetHeight, duration: 1.6 });
  history.replaceState(null, '', id);
}));

if (reduce || !hasGsap) {
  // tudo visível, sem animações
} else {
  const split = (el, chars) => {
    const txt = el.textContent.trim();
    el.setAttribute('aria-label', txt);
    el.innerHTML = txt.split(/\s+/).map((w) =>
      `<span class="w" aria-hidden="true">${chars ? [...w].map((c) => `<span class="c">${c}</span>`).join('') : `<span class="c">${w}</span>`}</span>`
    ).join(' ');
    return $$('.c', el);
  };

  // holofote de cada secção desliza com o scroll
  $$('[data-spot]').forEach((s) => gsap.fromTo(s, { '--spot-x': '12%' }, {
    '--spot-x': '88%', ease: 'none',
    scrollTrigger: { trigger: s, start: 'top bottom', end: 'bottom top', scrub: 1 },
  }));

  // eyebrows: a linha desenha-se
  $$('.eyebrow').forEach((e) => gsap.from($('.eb-line', e), {
    scaleX: 0, duration: 1.1, ease: 'expo.out', scrollTrigger: { trigger: e, start: 'top 88%' },
  }));

  // 01 COLEÇÃO — palavras sobem da máscara, texto desfoca para nítido, cartões abrem em cortina
  {
    const words = split($('#colecao-title'));
    gsap.from(words, { yPercent: 115, rotate: 7, duration: 1.3, ease: 'expo.out', stagger: 0.12,
      scrollTrigger: { trigger: '#colecao-title', start: 'top 85%' } });
    gsap.from('#colecao-lead', { opacity: 0, filter: 'blur(14px)', y: 24, duration: 1.4, ease: 'power3.out',
      scrollTrigger: { trigger: '#colecao-lead', start: 'top 88%' } });
    const cards = $$('.cat');
    gsap.from(cards, { clipPath: 'inset(100% 0% 0% 0%)', duration: 1.3, ease: 'expo.inOut', stagger: 0.14,
      scrollTrigger: { trigger: '#cats', start: 'top 80%' } });
    // a camisola sobe da base do cartão sob o holofote; o texto entra depois
    gsap.from($$('#cats .cat-stage'), { yPercent: 28, scale: 0.86, opacity: 0, duration: 1.2, ease: 'expo.out', stagger: 0.14, delay: 0.5,
      scrollTrigger: { trigger: '#cats', start: 'top 80%' } });
    gsap.from($$('#cats .cat-body'), { y: 24, opacity: 0, duration: 0.9, ease: 'power3.out', stagger: 0.14, delay: 0.75,
      scrollTrigger: { trigger: '#cats', start: 'top 80%' } });
    // camisolas penduradas: balançam a partir do topo, em leque, cada uma com o seu atraso (mola)
    const kick = [7, -6, 8];
    const swing = (c, out) => $$('.cat-img', c).forEach((im, i) => {
      const r0 = +im.dataset.r, x0 = +im.dataset.x;
      gsap.killTweensOf(im);
      gsap.to(im, { '--dx': (out ? x0 * 1.1 : x0) + '%', duration: out ? 0.6 : 0.8, ease: 'power3.out', delay: i * 0.05 });
      gsap.fromTo(im, { '--r': r0 + (out ? kick[i % 3] : 0) + 'deg' }, { '--r': r0 + 'deg', duration: out ? 2.2 : 0.9, ease: out ? 'elastic.out(1,.28)' : 'power3.out', delay: i * 0.09 });
    });
    cards.forEach((c) => {
      c.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && swing(c, true));
      c.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && swing(c, false));
      c.addEventListener('focus', () => swing(c, true));
      c.addEventListener('blur', () => swing(c, false));
      // toque: balança uma vez ao entrar no ecrã, depois da cortina
      ScrollTrigger.create({ trigger: c, start: 'top 75%', once: true, onEnter: () => gsap.delayedCall(1.1, () => swing(c, true)) });
    });
    // paralaxe de scroll: o palco desliza mais devagar que o cartão
    $$('#cats .cat').forEach((c) => gsap.fromTo($('.cat-stage', c), { y: 14 }, { y: -14, ease: 'none',
      scrollTrigger: { trigger: c, start: 'top bottom', end: 'bottom top', scrub: 0.8 } }));
    gsap.from('#btn-colecao', { clipPath: 'inset(0% 50% 0% 50% round 999px)', duration: 1.2, ease: 'expo.out',
      scrollTrigger: { trigger: '#btn-colecao', start: 'top 92%' } });
  }

  // 02 PREÇÁRIO — dígitos rodam como odómetro, linhas varrem da esquerda, selo carimba
  {
    const strips = [];
    $$('[data-price]').forEach((el) => {
      const s = el.dataset.price;
      el.setAttribute('aria-label', s);
      el.innerHTML = [...s].map((ch) => /\d/.test(ch)
        ? `<span class="d" aria-hidden="true"><span class="strip" data-t="${ch}">${'01234567890123456789'.replace(/\d/g, (n) => `<i>${n}</i>`)}</span></span>`
        : `<span class="sep${ch === '€' ? ' eur' : ''}" aria-hidden="true">${ch}</span>`).join('');
    });
    $$('.strip').forEach((s) => strips.push(s));
    const tl = gsap.timeline({ scrollTrigger: { trigger: '#board', start: 'top 72%' } });
    tl.from('.board-head, .row', { clipPath: 'inset(0% 100% 0% 0%)', duration: 0.9, ease: 'power4.inOut', stagger: 0.12 })
      .fromTo(strips, { yPercent: 0 }, {
        yPercent: (i, t) => -(10 + +t.dataset.t) * 5,
        duration: 1.8, ease: 'power3.inOut', stagger: { each: 0.035, from: 'start' },
      }, 0.35)
      .from('.seal', { scale: 2.6, rotate: -50, opacity: 0, duration: 0.7, ease: 'back.out(2.2)' }, '-=0.9');
  }

  // 03 COMO ENCOMENDAR — linha desenha-se com o scroll, passos entram de lados opostos
  {
    gsap.fromTo('.steps-line i', { scaleY: 0 }, { scaleY: 1, ease: 'none',
      scrollTrigger: { trigger: '#steps', start: 'top 60%', end: 'bottom 70%', scrub: 0.6 } });
    const wide = innerWidth >= 900;
    $$('.step').forEach((st, i) => {
      const dir = wide ? (i % 2 ? -1 : 1) * -90 : 40;
      gsap.from(st.children, { x: dir, opacity: 0, duration: 1.1, ease: 'power3.out', stagger: 0.1,
        scrollTrigger: { trigger: st, start: 'top 80%' } });
      ScrollTrigger.create({ trigger: st, start: 'top 62%', toggleClass: { targets: st, className: 'is-on' } });
    });
    gsap.from('.msg span', { opacity: 0, x: -14, duration: 0.5, ease: 'power2.out', stagger: 0.28,
      scrollTrigger: { trigger: '.msg', start: 'top 85%' } });
    gsap.from('#note', { clipPath: 'inset(0% 100% 0% 0% round 999px)', duration: 1.1, ease: 'expo.out',
      scrollTrigger: { trigger: '#note', start: 'top 92%' } });
  }

  // 04 PONTOS DE ENTREGA — o mapa 3D (map.js) anima os pins; aqui só a lista
  {
    gsap.from('#places li', { x: 60, opacity: 0, duration: 1, ease: 'power3.out', stagger: 0.15,
      scrollTrigger: { trigger: '#places', start: 'top 82%' } });
  }

  // 05 CLIENTES — cartões varrem em 3D da direita
  gsap.from('.ph', { rotateY: -38, x: 160, opacity: 0, transformOrigin: '0% 50%', duration: 1.4, ease: 'power3.out', stagger: 0.11,
    scrollTrigger: { trigger: '#rail', start: 'top 85%' } });

  // RODAPÉ — título letra a letra a partir do centro; faixa desliza com o scroll
  {
    const chars = split($('#foot-title'), true);
    gsap.from(chars, { yPercent: 120, scale: 0.6, opacity: 0, duration: 1.1, ease: 'expo.out', stagger: { each: 0.035, from: 'center' },
      scrollTrigger: { trigger: '#foot-title', start: 'top 88%' } });
    gsap.from('.foot-actions > *', { y: 30, opacity: 0, duration: 1, ease: 'power3.out', stagger: 0.15,
      scrollTrigger: { trigger: '.foot-actions', start: 'top 92%' } });
  }

  addEventListener('load', () => ScrollTrigger.refresh());
}
