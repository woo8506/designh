/* designh store — static app (no build step)
   데이터: ./products.json  (새 상품은 여기에 항목 하나만 추가하면 됩니다) */

(() => {
  'use strict';

  const CATEGORY_ORDER = ['오디오', '테크·충전', '홈카페·조명', '가전·데스크', '가방·정리'];
  const ALL = '전체';
  const DEALS = '할인상품';
  const NEW_WINDOW_DAYS = 14;

  // 최근 48시간 클릭 카운터 (Cloudflare Worker + KV) — 실패해도 조용히 무시
  const CLICK_API = 'https://designh-click-counter.woo8506.workers.dev';
  const CLICK_TIMEOUT_MS = 3500;

  const $ = (sel, root = document) => root.querySelector(sel);
  const won = new Intl.NumberFormat('ko-KR');
  const formatPrice = (n) => `${won.format(n)}원`;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const PLACEHOLDER =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
        '<rect width="400" height="400" fill="#f5f5f3"/>' +
        '<g fill="none" stroke="#c9c9c5" stroke-width="6">' +
        '<circle cx="176" cy="232" r="60"/><path d="M236 232V104" stroke-linecap="round"/></g>' +
        '<text x="200" y="362" text-anchor="middle" font-family="Pretendard, Arial, sans-serif" ' +
        'font-size="22" fill="#a6a6a2" letter-spacing="-0.5">designh</text>' +
      '</svg>'
    );

  const state = {
    products: [],
    category: ALL,
    query: '',
  };

  let toastTimer = null;

  /* ───────────────────────── 데이터 로드 ───────────────────────── */
  async function load() {
    try {
      const res = await fetch('./products.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error('products.json must be an array');

      state.products = data
        .filter((p) => p && p.id && p.name && p.link && p.image)
        .map(normalize)
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

      init();
      refreshClickCounts();
    } catch (err) {
      console.error('[designh] 상품 목록을 불러오지 못했습니다.', err);
      const grid = $('#grid');
      if (grid) {
        grid.innerHTML =
          '<div class="state">상품 목록을 불러오지 못했습니다. 파일을 HTTP 서버로 열었는지(예: Vercel 배포) 확인한 뒤 새로고침해 주세요.</div>';
      }
    }
  }

  function normalize(p) {
    const image = /^(https?:|data:|\/\/)/.test(p.image || '')
      ? p.image
      : `./${String(p.image).replace(/^\.?\//, '')}`;
    return {
      ...p,
      image,
      imageAlt: p.imageAlt || `${p.name} 제품 이미지`,
      tags: Array.isArray(p.tags) ? p.tags : [],
      // 최근 2일간 클릭수 — 없거나 null·비숫자면 0으로 취급
      clicks2d: toCount(p.clicks2d),
      _search: [p.name, p.brand, p.category, p.blurb, ...(p.tags || [])]
        .join(' ')
        .toLowerCase(),
    };
  }

  function toCount(v) {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /* ───────────────── 최근 48시간 클릭수 (Cloudflare Worker + KV) ───────────────── */
  async function refreshClickCounts() {
    if (!CLICK_API) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CLICK_TIMEOUT_MS);
    try {
      const res = await fetch(`${CLICK_API}/counts`, { cache: 'no-store', signal: ctrl.signal });
      if (!res.ok) return;
      const counts = await res.json();
      if (!counts || typeof counts !== 'object') return;

      let changed = false;
      state.products.forEach((p) => {
        const next = toCount(counts[p.id]);
        if (next !== p.clicks2d) {
          p.clicks2d = next;
          changed = true;
        }
      });
      // 추천 상품 순서만 최신 클릭순으로 다시 그림
      if (changed) renderPicks();
    } catch (_) {
      // 타임아웃·네트워크 오류 시 조용히 products.json 기준 순서 유지
    } finally {
      clearTimeout(timer);
    }
  }

  function sendClick(id) {
    if (!CLICK_API || !id) return;
    const url = `${CLICK_API}/click?id=${encodeURIComponent(id)}`;
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(url)) return;
    } catch (_) { /* fetch로 재시도 */ }
    try {
      fetch(url, { method: 'POST', keepalive: true, mode: 'no-cors' }).catch(() => {});
    } catch (_) { /* 클릭 집계 실패는 무시 */ }
  }

  function setupClickTracking() {
    const handle = (e) => {
      if (e.type === 'auxclick' && e.button !== 1) return;
      if (e.type === 'click' && e.button !== 0) return;
      const link = e.target && e.target.closest ? e.target.closest('a[data-product-id]') : null;
      if (!link) return;
      sendClick(link.getAttribute('data-product-id'));
    };
    document.addEventListener('click', handle, true);
    document.addEventListener('auxclick', handle, true);
  }

  /* ───────────────────────── 가격 표시 ───────────────────────── */
  function discountRate(p) {
    if (!p.price || !p.originalPrice || p.originalPrice <= p.price) return 0;
    return Math.round((1 - p.price / p.originalPrice) * 100);
  }

  function discountAmount(p) {
    if (!p.price || !p.originalPrice || p.originalPrice <= p.price) return 0;
    return p.originalPrice - p.price;
  }

  function isDeal(p) {
    return discountRate(p) > 0;
  }

  /* 할인율 내림차순 → 할인 금액 내림차순 → 최신순 */
  function sortDeals(list) {
    return list.slice().sort((a, b) =>
      discountRate(b) - discountRate(a) ||
      discountAmount(b) - discountAmount(a) ||
      String(b.date || '').localeCompare(String(a.date || ''))
    );
  }

  function priceHtml(p) {
    if (p.price == null) {
      return `<span class="card__ask">쿠팡에서 가격 확인</span>`;
    }
    const off = discountRate(p);
    return (
      `<strong>${formatPrice(p.price)}</strong>` +
      (p.originalPrice ? `<s class="card__was">${formatPrice(p.originalPrice)}</s>` : '') +
      (off ? `<span class="card__off">${off}%</span>` : '')
    );
  }

  function isNew(p) {
    if (!p.date) return false;
    const t = Date.parse(p.date);
    if (Number.isNaN(t)) return false;
    return Date.now() - t <= NEW_WINDOW_DAYS * 24 * 60 * 60 * 1000 && Date.now() >= t;
  }

  /* ───────────────────────── 이미지 fallback ───────────────────────── */
  function bindImageFallback(root) {
    root.querySelectorAll('img:not([data-bound])').forEach((img) => {
      img.dataset.bound = '1';
      img.addEventListener('error', function onError() {
        this.removeEventListener('error', onError);
        this.src = PLACEHOLDER;
        this.classList.add('is-placeholder');
      });
    });
  }

  /* ───────────────────────── 최근 올라온 상품 ───────────────────────── */
  function renderSpotlight() {
    const el = $('#spotlight');
    const latest = state.products[0];
    if (!el) return;
    if (!latest) {
      el.hidden = true;
      return;
    }
    el.href = latest.link;
    el.dataset.productId = latest.id;
    el.target = '_blank';
    el.rel = 'noopener noreferrer sponsored';
    el.setAttribute('aria-label', `${latest.name} — 쿠팡에서 보기 (새 창)`);
    el.innerHTML = `
      <span class="spotlight__thumb">
        <img src="${esc(latest.image)}" alt="${esc(latest.imageAlt)}" width="800" height="800">
      </span>
      <span class="spotlight__body">
        <span class="spotlight__label"><span class="spotlight__dot" aria-hidden="true"></span>최근 올라온 상품</span>
        <span class="spotlight__name">${esc(latest.name)}</span>
        <span class="spotlight__price">${priceHtml(latest)}</span>
      </span>
      <svg class="spotlight__arrow" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M7 17 17 7"/><path d="M8 7h9v9"/>
      </svg>`;
    el.hidden = false;
    bindImageFallback(el);
  }

  /* ───────────────────────── 추천 상품 가로 스크롤 ───────────────────────── */
  function renderPicks() {
    const track = $('#picksTrack');
    if (!track) return;
    const picks = state.products.filter((p) => p.pick);
    const base = picks.length ? picks : state.products;
    // 최근 2일간 클릭수(clicks2d) 많은 순 → 동점이면 최신순
    const list = base.slice().sort((a, b) =>
      (b.clicks2d - a.clicks2d) || String(b.date || '').localeCompare(String(a.date || ''))
    );

    track.innerHTML = list.map((p) => {
      const meta = p.price != null
        ? `<span class="pick__price">${formatPrice(p.price)}</span>`
        : `<span class="pick__price">가격 확인</span>`;
      return `
        <a class="pick" href="${esc(p.link)}" data-product-id="${esc(p.id)}" target="_blank" rel="noopener noreferrer sponsored"
           aria-label="${esc(p.name)} — 쿠팡에서 보기 (새 창)">
          <span class="pick__media">
            <img src="${esc(p.image)}" alt="${esc(p.imageAlt)}" loading="lazy" width="800" height="800">
          </span>
          <span class="pick__name">${esc(p.name)}</span>
          <span class="pick__meta"><span class="pick__cat">${esc(p.category)}</span>${meta}</span>
        </a>`;
    }).join('');

    bindImageFallback(track);
    updateCarouselNav();
  }

  /* ───────────────────────── 할인 상품 가로 스크롤 ───────────────────────── */
  function renderDeals() {
    const section = $('#dealsSection');
    const track = $('#dealsTrack');
    if (!section || !track) return;

    const deals = sortDeals(state.products.filter(isDeal));
    if (!deals.length) {
      track.innerHTML = '';
      section.hidden = true;
      return;
    }

    track.innerHTML = deals.map((p) => {
      const off = discountRate(p);
      return `
        <a class="pick deal" href="${esc(p.link)}" data-product-id="${esc(p.id)}" target="_blank" rel="noopener noreferrer sponsored"
           aria-label="${esc(p.name)} — ${off}% 할인, 쿠팡에서 보기 (새 창)">
          <span class="pick__media">
            <img src="${esc(p.image)}" alt="${esc(p.imageAlt)}" loading="lazy" width="800" height="800">
            <span class="deal__badge">${off}%</span>
          </span>
          <span class="pick__cat deal__cat">${esc(p.category || '')}</span>
          <span class="pick__name">${esc(p.name)}</span>
          <span class="deal__price">
            <strong class="deal__now">${formatPrice(p.price)}</strong>
            <s class="deal__was">${formatPrice(p.originalPrice)}</s>
          </span>
        </a>`;
    }).join('');

    section.hidden = false;
    bindImageFallback(track);
    updateCarouselNav();
  }

  const carousels = [];

  function setupCarousel(trackSel, prevSel, nextSel) {
    const track = $(trackSel);
    const prev = $(prevSel);
    const next = $(nextSel);
    if (!track || !prev || !next) return;

    carousels.push({ track, prev, next });

    const page = () => Math.max(240, Math.round(track.clientWidth * 0.82));
    prev.addEventListener('click', () => track.scrollBy({ left: -page(), behavior: 'smooth' }));
    next.addEventListener('click', () => track.scrollBy({ left: page(), behavior: 'smooth' }));

    let raf = 0;
    track.addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        updateNav(track, prev, next);
      });
    }, { passive: true });
  }

  function updateNav(track, prev, next) {
    const max = track.scrollWidth - track.clientWidth;
    if (max <= 2) {
      prev.disabled = true;
      next.disabled = true;
      return;
    }
    prev.disabled = track.scrollLeft <= 2;
    next.disabled = track.scrollLeft >= max - 2;
  }

  function updateCarouselNav() {
    carousels.forEach(({ track, prev, next }) => updateNav(track, prev, next));
  }

  function setupCarousels() {
    setupCarousel('#picksTrack', '#carouselPrev', '#carouselNext');
    setupCarousel('#dealsTrack', '#dealsPrev', '#dealsNext');

    window.addEventListener('resize', updateCarouselNav);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(updateCarouselNav).catch(() => {});
    }
    updateCarouselNav();
  }

  /* ───────────────────────── 카테고리 칩 ───────────────────────── */
  function categories() {
    const present = [...new Set(state.products.map((p) => p.category).filter(Boolean))];
    const ordered = CATEGORY_ORDER.filter((c) => present.includes(c));
    const rest = present.filter((c) => !CATEGORY_ORDER.includes(c));
    return [ALL, DEALS, ...ordered, ...rest];
  }

  function renderChips() {
    const wrap = $('#chips');
    if (!wrap) return;
    wrap.innerHTML = categories().map((c) => {
      const selected = state.category === c;
      return `<button class="chip" type="button" role="tab" data-category="${esc(c)}"
                aria-selected="${selected}">${esc(c)}</button>`;
    }).join('');

    wrap.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.category = chip.dataset.category || ALL;
        renderChips();
        renderGrid();
      });
    });
  }

  /* ───────────────────────── 필터 + 그리드 ───────────────────────── */
  function filtered() {
    const terms = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = state.products.filter((p) => {
      if (state.category === DEALS) {
        if (!isDeal(p)) return false;
      } else if (state.category !== ALL && p.category !== state.category) {
        return false;
      }
      if (!terms.length) return true;
      return terms.every((t) => p._search.includes(t));
    });
    // 할인상품 칩은 할인율 큰 순서, 그 외에는 최신순(데이터 순서) 유지
    return state.category === DEALS ? sortDeals(list) : list;
  }

  function renderGrid() {
    const grid = $('#grid');
    const countEl = $('#catalogCount');
    const emptyEl = $('#emptyState');
    if (!grid) return;

    const items = filtered();
    const latestId = state.products[0] && state.products[0].id;

    if (countEl) {
      const total = state.products.length;
      countEl.textContent = items.length === total ? `${total}` : `${items.length}/${total}`;
    }

    if (!items.length) {
      grid.innerHTML = '';
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    grid.innerHTML = items.map((p) => `
      <article class="card">
        <a class="card__link" href="${esc(p.link)}" data-product-id="${esc(p.id)}" target="_blank" rel="noopener noreferrer sponsored"
           aria-label="${esc(p.name)} — 쿠팡에서 보기 (새 창)">
          <span class="card__media">
            <img src="${esc(p.image)}" alt="${esc(p.imageAlt)}" loading="lazy" width="800" height="800">
            ${p.id === latestId ? '<span class="card__badge">NEW</span>' : ''}
          </span>
          <span class="card__body">
            <span class="card__cat">${esc(p.category || '')}</span>
            <span class="card__name">${esc(p.name)}</span>
            <span class="card__price">${priceHtml(p)}</span>
          </span>
        </a>
      </article>`).join('');

    bindImageFallback(grid);
  }

  /* ───────────────────────── 검색 ───────────────────────── */
  function setupSearch() {
    const input = $('#searchInput');
    const clearBtn = $('#searchClear');
    const resetBtn = $('#resetFilter');
    if (!input) return;

    const sync = () => {
      state.query = input.value;
      if (clearBtn) clearBtn.hidden = input.value.length === 0;
      renderGrid();
    };

    input.addEventListener('input', sync);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && input.value) {
        input.value = '';
        sync();
      }
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        input.value = '';
        sync();
        input.focus();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        input.value = '';
        state.query = '';
        state.category = ALL;
        if (clearBtn) clearBtn.hidden = true;
        renderChips();
        renderGrid();
      });
    }
  }

  /* ───────────────────────── 공유 + 토스트 ───────────────────────── */
  function showToast(message) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-show'), 2400);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
    return ok;
  }

  async function shareStore() {
    const url = location.href;
    const data = {
      title: document.title,
      text: 'designh — 디자인과 마감이 좋은 테크·라이프스타일 큐레이션',
      url,
    };

    if (navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        // 공유 시트 호출 실패 시 아래 복사로 이어서 처리
      }
    }

    try {
      const ok = await copyText(url);
      showToast(ok ? '링크를 복사했습니다' : '주소창의 링크를 복사해 주세요');
    } catch (_) {
      showToast('주소창의 링크를 복사해 주세요');
    }
  }

  function setupShare() {
    const btn = $('#shareBtn');
    if (btn) btn.addEventListener('click', shareStore);
  }

  /* ───────────────────────── 초기화 ───────────────────────── */
  function init() {
    const heroCount = $('#heroCount');
    if (heroCount) heroCount.textContent = `${state.products.length} ITEMS`;

    renderSpotlight();
    renderPicks();
    renderDeals();
    renderChips();
    renderGrid();
    setupCarousels();
    setupSearch();
    setupShare();
    setupClickTracking();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', load, { once: true });
  } else {
    load();
  }
})();
