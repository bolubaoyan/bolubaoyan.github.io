/* 首页和保研指南共用 CSV 生成的笔记。封面路径均相对于 guide/。 */
(function () {
  'use strict';
  const grid = document.getElementById('notes-grid');
  const list = grid || document.querySelector('[data-notes-limit]');
  if (!list) return;
  const notes = window.BOLU_GUIDE && window.BOLU_GUIDE.notes;
  if (!Array.isArray(notes)) return;
  const base = grid ? document.baseURI : new URL('guide/', document.baseURI);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  // 先排除无效条目，避免空批次或进度计数不准。
  const available = notes.filter(note => {
    if (!note || typeof note.title !== 'string' || !note.title.trim()) return false;
    let url;
    try { url = new URL(note.url); } catch (_) { return false; }
    return url.protocol === 'https:' && (url.hostname === 'xiaohongshu.com' ||
      url.hostname.endsWith('.xiaohongshu.com') || url.hostname === 'xhslink.com');
  });
  // 只把置顶帖提前，组内保留表格中的发布时间顺序。
  const ordered = available.filter(note => note.pinned).concat(available.filter(note => !note.pinned));

  function createCard(note) {
    const card = el('a', grid ? 'note-card' : 'note-link');
    card.href = note.url;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    card.setAttribute('aria-label', (note.pinned ? '置顶，' : '') + note.title);

    const img = el('img', 'note-cover');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    if (note.width && note.height) {
      img.width = note.width;
      img.height = note.height;
    }
    const fallback = () => img.replaceWith(el('span', 'note-cover-fallback', '保研笔记'));
    img.addEventListener('error', fallback, { once:true });
    card.append(img);
    try {
      const src = new URL(note.cover || '../assets/images/notes/' + encodeURIComponent(note.title) + '.png', base);
      if (!['https:', 'http:', 'file:'].includes(src.protocol)) throw new Error('Invalid cover');
      img.src = src.href;
    } catch (_) { fallback(); }

    const copy = el('div', 'note-copy');
    if (note.pinned) (grid ? card : copy).append(el('span', 'pin-label', '置顶'));
    copy.append(el(grid ? 'h2' : 'strong', '', note.title));
    if (note.description && grid) copy.append(el('p', '', note.description));
    card.append(copy);
    if (!grid) card.append(el('span', 'arrow', '↗'));
    return card;
  }

  const limit = Number(list.dataset.notesLimit) || ordered.length;
  if (!grid) {
    for (const note of ordered.slice(0, limit)) list.append(createCard(note));
    return;
  }

  const more = document.getElementById('notes-more');
  let rendered = 0;

  // 预览仍按完整卡片参与瀑布流，只裁切网格底部，展开时原来的列和位置不变。
  function fitPreview() {
    if (rendered === ordered.length) return;
    const cards = grid.children;
    const gap = parseFloat(getComputedStyle(cards[0]).marginBottom);
    let edge = 0;
    for (let i = 0; i < rendered; i++) {
      edge = Math.max(edge, cards[i].offsetTop + cards[i].offsetHeight + gap);
    }
    for (let i = rendered; i < cards.length; i++) {
      cards[i].classList.add('note-preview');
      cards[i].style.setProperty('--rise', (edge - cards[i].offsetTop) + 'px');
    }
    grid.style.setProperty('--notes-edge', edge + 'px');
  }

  // 用小行高的网格按原顺序填入最短一列。无 ResizeObserver 时保留普通网格。
  let observer;
  if ('ResizeObserver' in window) {
    grid.classList.add('masonry');
    const step = parseFloat(getComputedStyle(grid).gridAutoRows);
    observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        const gap = parseFloat(getComputedStyle(entry.target).marginBottom);
        const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.target.offsetHeight;
        const rows = Math.ceil((height + gap) / step);
        entry.target.style.gridRowEnd = 'span ' + Math.max(1, rows);
      }
      fitPreview();
    });
  }

  function showNext() {
    const start = rendered;
    rendered = Math.min(start + limit, ordered.length);
    const end = Math.min(rendered + (more ? 3 : 0), ordered.length);
    for (let i = start; i < end; i++) {
      let card = list.children[i];
      if (!card) {
        card = createCard(ordered[i]);
        list.append(card);
        observer?.observe(card, { box:'border-box' });
      }
      card.inert = i >= rendered;
    }
    if (!more) return;
    more.hidden = rendered === ordered.length;
    if (observer && more.hidden) grid.style.removeProperty('--notes-edge');
    // 让键盘从新一批的第一篇继续浏览，保留当前滚动位置。
    if (start && start < rendered) list.children[start].focus({ preventScroll:true });
  }
  showNext();
  more?.addEventListener('click', showNext);
})();
