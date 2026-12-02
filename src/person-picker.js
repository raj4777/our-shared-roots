// Searchable person picker (type to filter, arrow keys / Enter / Esc, click or tap).
//
// One component for the places that pick a person from the tree:
//   - Admin > Share link > "Center the shared tree on"
//   - Family tree > Kinship & Relationship Finder (From / To person)
// Matching is NOT done here: callers pass getRows(query), normally
// filterPeopleForShare() from share-core.js, so Latin and Marathi input are
// matched against both scripts the same way everywhere.
//
// Markup it expects: an <input> and an empty <ul> (usually inside one relative
// wrapper). It adds role/aria attributes itself.

const STYLE_ID = 'person-picker-style';
const CSS = `
.pp-list{list-style:none;margin:0;max-height:14rem;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
.pp-opt{padding:8px 12px;font-size:12px;line-height:1.35;cursor:pointer;color:#1e293b}
.pp-opt .pp-sub{display:block;font-size:11px;color:#64748b}
.pp-opt:hover,.pp-opt.pp-active{background:#f1ece0}
.pp-opt[aria-selected="true"]{font-weight:600}
.pp-empty{padding:8px 12px;font-size:12px;color:#64748b}
.pp-input{font-size:16px}
@media (min-width:640px){.pp-input{font-size:12px}}
@media (pointer:coarse){.pp-opt{min-height:44px;display:flex;flex-direction:column;justify-content:center;font-size:14px}.pp-opt .pp-sub{font-size:12px}}
`;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function ensureStyle(doc) {
  if (!doc || doc.getElementById(STYLE_ID)) return;
  const el = doc.createElement('style');
  el.id = STYLE_ID;
  el.textContent = CSS;
  (doc.head || doc.documentElement).appendChild(el);
}

/**
 * @param {object} opts
 * @param {HTMLInputElement} opts.input
 * @param {HTMLElement} opts.list                      the <ul>
 * @param {HTMLElement} [opts.wrap]                    click outside this closes the list
 * @param {(query:string)=>Array<{id:string,label:string,sub?:string}>} opts.getRows
 * @param {()=>string} opts.getSelectedId
 * @param {()=>string} opts.getSelectedLabel           text shown in the input when not typing
 * @param {(id:string)=>void} opts.onSelect
 * @param {string} [opts.itemAttr]                     data attribute carrying the id on each <li>
 * @param {(selected:boolean)=>string} [opts.optionClass]
 * @param {string|(()=>string)} [opts.emptyText]
 * @param {boolean} [opts.showAllOnFocus]              open with the full list and select the text
 */
export function createPersonPicker(opts) {
  const input = opts.input;
  const list = opts.list;
  const doc = input.ownerDocument;
  const wrap = opts.wrap || input.parentElement;
  const itemAttr = opts.itemAttr || 'data-person-id';
  const optionClass = opts.optionClass || (() => 'pp-opt');
  const emptyTextOf = () => (typeof opts.emptyText === 'function' ? opts.emptyText() : (opts.emptyText || 'No matching people'));
  const showAllOnFocus = !!opts.showAllOnFocus;

  let query = null;        // null = show the selected label; string = the user is typing
  let rows = [];
  let active = -1;
  let suppressFocusOpen = false;

  ensureStyle(doc);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-haspopup', 'listbox');
  if (list.id) input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('spellcheck', 'false');
  list.classList.add('pp-list');

  const isOpen = () => !list.classList.contains('hidden');

  function paint() {
    if (query === null) input.value = opts.getSelectedLabel() || '';
  }

  function setActive(i, scroll) {
    active = i;
    const items = list.querySelectorAll('[role="option"]');
    items.forEach((li, idx) => {
      const on = idx === i;
      li.classList.toggle('pp-active', on);
    });
    const li = items[i];
    if (li) {
      input.setAttribute('aria-activedescendant', li.id);
      if (scroll && typeof li.scrollIntoView === 'function') li.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function render() {
    const selected = opts.getSelectedId();
    list.innerHTML = rows.length
      ? rows.map((r, i) => `<li role="option" id="${esc((list.id || 'pp') + '-opt-' + i)}" ${itemAttr}="${esc(r.id)}" class="${esc(optionClass(r.id === selected))}" aria-selected="${r.id === selected ? 'true' : 'false'}">${esc(r.label)}${r.sub ? `<span class="pp-sub">${esc(r.sub)}</span>` : ''}</li>`).join('')
      : `<li class="pp-empty" role="presentation">${esc(emptyTextOf())}</li>`;
  }

  function open(q, preferSelected) {
    rows = opts.getRows(q) || [];
    render();
    list.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
    let idx = -1;
    if (rows.length) {
      idx = preferSelected ? rows.findIndex((r) => r.id === opts.getSelectedId()) : -1;
      if (idx < 0) idx = 0;
    }
    setActive(idx, true);
  }

  function close() {
    list.classList.add('hidden');
    list.innerHTML = '';
    rows = [];
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function reset() {
    close();
    query = null;
    paint();
  }

  function choose(id) {
    close();
    query = null;
    opts.onSelect(id);
    paint();
  }

  input.addEventListener('focus', () => {
    if (suppressFocusOpen) return;
    if (showAllOnFocus) {
      query = '';
      open('', true);
      try { input.select(); } catch (e) { /* not selectable */ }
    } else {
      query = input.value || '';
      open(query, false);
    }
  });
  input.addEventListener('click', () => {
    if (isOpen()) return;
    query = showAllOnFocus ? '' : (input.value || '');
    open(query, showAllOnFocus);
    if (showAllOnFocus) { try { input.select(); } catch (e) { /* ignore */ } }
  });
  input.addEventListener('input', () => {
    query = input.value;
    open(query, false);
  });
  input.addEventListener('keydown', (e) => {
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen()) {
        if (query === null) query = '';
        open(query, query === '');
        return;
      }
      if (!rows.length) return;
      const n = rows.length;
      const next = k === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1);
      setActive(next, true);
    } else if (k === 'Enter') {
      if (isOpen() && active >= 0 && rows[active]) {
        e.preventDefault();
        e.stopPropagation();
        choose(rows[active].id);
      }
    } else if (k === 'Escape') {
      if (isOpen()) {
        // Close only the list; do not let the dialog around it close too.
        e.preventDefault();
        e.stopPropagation();
        reset();
      } else if (query !== null) {
        reset();
      }
    } else if (k === 'Tab') {
      if (isOpen() || query !== null) reset();
    }
  });
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[' + itemAttr + ']');
    if (!li) return;
    e.preventDefault(); // keep focus on the input
    choose(li.getAttribute(itemAttr));
  });
  list.addEventListener('mousemove', (e) => {
    const li = e.target.closest('[role="option"]');
    if (!li) return;
    const idx = Array.prototype.indexOf.call(list.querySelectorAll('[role="option"]'), li);
    if (idx >= 0 && idx !== active) setActive(idx, false);
  });
  doc.addEventListener('mousedown', (e) => {
    if (wrap && !wrap.contains(e.target) && (isOpen() || query !== null)) reset();
  });
  doc.addEventListener('touchstart', (e) => {
    if (wrap && !wrap.contains(e.target) && (isOpen() || query !== null)) reset();
  }, { passive: true });

  return {
    open: (q) => { query = q == null ? '' : q; open(query, false); },
    close,
    reset,
    paint,
    isOpen,
    isTyping: () => query !== null,
    rows: () => rows.slice(),
    activeIndex: () => active,
    // Move focus into the input without opening the list (for dialogs that open with the picker ready).
    focusQuietly() {
      suppressFocusOpen = true;
      try { input.focus(); input.select(); } finally { suppressFocusOpen = false; }
    }
  };
}
