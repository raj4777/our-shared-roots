/* Apply the saved color theme before first paint, and wire the header toggle.
   First visit is Light (normal mode). The device color scheme is ignored.
   Legacy 'system'/'auto' (and any other unknown) values are migrated to light. */
(function (global) {
  var KEY = 'osr_theme_v1';
  var LABELS = {
    light: 'Theme: Light',
    dark: 'Theme: Dark'
  };

  function normalize(value) {
    return value === 'dark' ? 'dark' : 'light';
  }

  function migrateStored() {
    try {
      var value = global.localStorage.getItem(KEY);
      if (value === 'light' || value === 'dark') return value;
      if (value === 'system' || value === 'auto' || (value != null && value !== '')) {
        try { global.localStorage.setItem(KEY, 'light'); } catch (e) {}
      }
      return 'light';
    } catch (e) {
      return 'light';
    }
  }

  function safeGet() {
    try { return normalize(global.localStorage.getItem(KEY)); }
    catch (e) { return 'light'; }
  }

  function safeSet(mode) {
    try { global.localStorage.setItem(KEY, normalize(mode)); } catch (e) {}
  }

  function apply(mode, opts) {
    var nextMode = normalize(mode);
    if (!opts || opts.persist !== false) safeSet(nextMode);
    var html = document.documentElement;
    html.setAttribute('data-theme', nextMode);
    html.setAttribute('data-theme-mode', nextMode);
    html.style.colorScheme = nextMode;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', nextMode === 'dark' ? '#16151c' : '#2E3A59');
    syncButtons();
    return { mode: nextMode, theme: nextMode };
  }

  function syncButtons() {
    var mode = safeGet();
    var label = LABELS[mode] || LABELS.light;
    var next = mode === 'dark' ? 'light' : 'dark';
    var aria = label + '. Click to switch to ' + next + ' mode.';
    document.querySelectorAll('#btn-theme-toggle').forEach(function (btn) {
      btn.setAttribute('title', label);
      btn.setAttribute('aria-label', aria);
      btn.setAttribute('data-theme-mode', mode);
      btn.setAttribute('aria-pressed', mode === 'dark' ? 'true' : 'false');
      btn.querySelectorAll('[data-theme-icon]').forEach(function (icon) {
        var on = icon.getAttribute('data-theme-icon') === mode;
        icon.classList.toggle('hidden', !on);
        icon.setAttribute('aria-hidden', on ? 'false' : 'true');
      });
    });
  }

  function toggle() {
    var next = safeGet() === 'dark' ? 'light' : 'dark';
    apply(next);
    syncButtons();
    return next;
  }

  var api = {
    key: KEY,
    getMode: safeGet,
    resolved: function () { return safeGet(); },
    apply: apply,
    toggle: toggle,
    cycle: toggle,
    syncButtons: syncButtons,
    labels: LABELS
  };
  global.OSRTheme = api;
  migrateStored();
  apply(safeGet(), { persist: false });

  function onReady() {
    syncButtons();
    document.querySelectorAll('#btn-theme-toggle').forEach(function (btn) {
      if (btn.getAttribute('data-theme-bound') === '1') return;
      btn.setAttribute('data-theme-bound', '1');
      btn.addEventListener('click', function () { toggle(); });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady);
  else onReady();
})(window);
