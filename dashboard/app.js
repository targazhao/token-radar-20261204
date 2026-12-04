// Token Radar's dashboard (model radar-2). It reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a filterable table, a per-protocol detail view with the
// model's own inputs and the protocol's farm plan, the live-token view and the method page.
// No network: every byte it shows is in data.js. The page recomputes each row's implied value
// from the snapshot figures, so the screen and board.json are visibly the same arithmetic.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var rows = DATA.rows || [];
  var live = DATA.live || [];
  var model = DATA.model || {};
  var cal = DATA.calibration || { global_median: 0.2, multiples: {}, counts: {} };
  var watch = {};
  (DATA.watchlist || []).forEach(function (s) { watch[s] = true; });
  var state = { q: '', category: 'all', chain: 'all', watchlist: false, tab: 'board', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // The model in one function, the same arithmetic main.ts runs: TVL x the category multiple
  // the snapshot calibrated, x growth, x maturity, x breadth. Returns the value and each factor.
  function impliedOf(row) {
    var growth = Math.min(model.growth_cap === undefined ? 100 : model.growth_cap,
      Math.max(model.growth_floor === undefined ? -50 : model.growth_floor,
        row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * (model.growth_weight === undefined ? 0.6 : model.growth_weight);
    var age = row.age_days === null || row.age_days === undefined ? (model.unknown_age_days === undefined ? 365 : model.unknown_age_days) : row.age_days;
    var maturity = (model.maturity_floor === undefined ? 0.6 : model.maturity_floor) +
      (Math.min(Math.max(age, 0), model.maturity_days === undefined ? 1095 : model.maturity_days) /
        (model.maturity_days === undefined ? 1095 : model.maturity_days)) * (model.maturity_range === undefined ? 0.4 : model.maturity_range);
    var breadth = (model.breadth_floor === undefined ? 0.85 : model.breadth_floor) +
      (Math.min((row.chains || []).length, model.breadth_chains === undefined ? 10 : model.breadth_chains) /
        (model.breadth_chains === undefined ? 10 : model.breadth_chains)) * (model.breadth_range === undefined ? 0.15 : model.breadth_range);
    var cat = row.category_multiple === undefined ? cal.global_median : row.category_multiple;
    return { value: Math.max(1, Math.round(row.tvl_usd * cat * growthMult * maturity * breadth)),
      cat: cat, growth: growth, growthMult: growthMult, maturity: maturity, breadth: breadth, age: age };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var p = new URLSearchParams(hash);
    if (p.get('q')) state.q = p.get('q');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('watchlist') === '1') state.watchlist = true;
    if (p.get('p')) state.selected = p.get('p');
    else state.selected = null;
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.tab !== 'board') p.set('tab', state.tab);
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.watchlist) p.set('watchlist', '1');
    if (state.sort !== 'implied') p.set('sort', state.sort);
    if (state.selected) p.set('p', state.selected);
    var h = p.toString();
    history.replaceState(null, '', h ? '#' + h : window.location.pathname + window.location.search);
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watchlist && !isWatch(r)) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    var dir = state.dir;
    list.sort(function (a, b) {
      var va, vb;
      if (key === 'implied') { va = a.implied_value_usd; vb = b.implied_value_usd; }
      else if (key === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
      else if (key === 'change') { va = a.change_7d === null ? -999 : a.change_7d; vb = b.change_7d === null ? -999 : b.change_7d; }
      else if (key === 'age') { va = a.age_days === null ? -1 : a.age_days; vb = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'name') { va = a.name.toLowerCase(); vb = b.name.toLowerCase(); }
      else if (key === 'category') { va = (a.category || '').toLowerCase(); vb = (b.category || '').toLowerCase(); }
      else if (key === 'rank') { va = a.rank; vb = b.rank; }
      else { va = a.implied_value_usd; vb = b.implied_value_usd; }
      if (va < vb) return -dir;
      if (va > vb) return dir;
      return a.rank - b.rank;
    });
    return list;
  }
  function isWatch(r) {
    if (watch[r.slug]) return true;
    return false;
  }

  function pctClass(n) {
    if (n === null || n === undefined) return 'flat';
    return n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
  }

  function renderStats() {
    var pre = rows.length;
    var stats = document.getElementById('stats');
    stats.innerHTML = '';
    var items = [
      ['Scanned', '758'],
      ['Pre-token', '342'],
      ['Watchlist', String(DATA.watchlist_size || 40)],
      ['Board rows', String(pre)],
      ['Live set aside', String(DATA.live_size || 0)],
    ];
    items.forEach(function (it) {
      var d = el('div', {}, el('dt', { text: it[0] }), el('dd', { text: it[1] }));
      stats.appendChild(d);
    });
  }

  function renderControls() {
    var cats = {};
    var chains = {};
    rows.forEach(function (r) {
      cats[r.category || 'Uncategorised'] = true;
      (r.chains || []).forEach(function (c) { chains[c] = true; });
    });
    var catSel = document.getElementById('category');
    catSel.innerHTML = '<option value="all">All categories</option>' +
      Object.keys(cats).sort().map(function (c) {
        return '<option value="' + esc(c) + '"' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');
    var chSel = document.getElementById('chain');
    chSel.innerHTML = '<option value="all">All chains</option>' +
      Object.keys(chains).sort().map(function (c) {
        return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');
    document.getElementById('q').value = state.q;
    document.getElementById('watchlist').checked = state.watchlist;
    document.getElementById('sort').value = state.sort;
  }

  function renderTable() {
    var list = filtered();
    var tbody = document.getElementById('rows');
    tbody.innerHTML = '';
    list.forEach(function (r) {
      var tr = el('tr', { 'data-slug': r.slug, onclick: function () { select(r.slug); } });
      if (state.selected === r.slug) tr.className = 'sel';
      tr.appendChild(el('td', { text: String(r.rank) }));
      var nameCell = el('td', {});
      nameCell.appendChild(document.createTextNode(r.name));
      if (isWatch(r)) nameCell.appendChild(el('span', { 'class': 'wl', text: 'WATCH' }));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', {}, el('span', { 'class': 'cat', text: r.category || 'Uncategorised' })));
      tr.appendChild(el('td', { text: (r.chains || []).slice(0, 3).join(', ') + ((r.chains || []).length > 3 ? ' +' + ((r.chains || []).length - 3) : '') }));
      tr.appendChild(el('td', { 'class': 'num', text: fmtUsd(r.tvl_usd) }));
      tr.appendChild(el('td', { 'class': 'num ' + pctClass(r.change_7d), text: fmtPct(r.change_7d) }));
      tr.appendChild(el('td', { 'class': 'num', text: fmtAge(r.age_days) }));
      tr.appendChild(el('td', { 'class': 'num implied', text: fmtUsd(r.implied_value_usd) }));
      tbody.appendChild(tr);
    });
    document.getElementById('count').textContent = list.length + ' of ' + rows.length + ' rows';
    document.getElementById('boardnote').textContent =
      'Implied value is this radar\u2019s own claim from the snapshot: TVL \u00d7 the category multiple the live market sets \u00d7 growth \u00d7 maturity \u00d7 breadth. ' +
      'A protocol \u201crecords no token\u201d when DefiLlama carries no market cap, CoinGecko id or symbol for it; that is not proof it has none. Snapshot ' + DATA.as_of + '.';
  }

  function factorCard(label, value, note, frac, cls) {
    var bar = el('div', { 'class': 'bar' }, el('i', { 'class': cls || '', style: 'width:' + Math.max(4, Math.min(100, Math.round(frac * 100))) + '%' }));
    return el('div', { 'class': 'factor' }, el('b', { text: value }), el('span', { text: label }), el('span', { text: note }), bar);
  }

  function renderDetail() {
    var box = document.getElementById('detail');
    var row = null;
    if (state.selected) {
      for (var i = 0; i < rows.length; i++) if (rows[i].slug === state.selected) { row = rows[i]; break; }
    }
    if (!row) { box.hidden = true; box.innerHTML = ''; return; }
    var v = impliedOf(row);
    var match = v.value === row.implied_value_usd;
    box.hidden = false;
    box.innerHTML = '';
    var h = el('h2', {}, document.createTextNode('#' + row.rank + ' ' + row.name),
      el('span', { 'class': 'cat', text: row.category || 'Uncategorised' }));
    box.appendChild(h);
    box.appendChild(el('p', { 'class': 'sub', text:
      'TVL ' + fmtUsd(row.tvl_usd) + '  ·  7d ' + fmtPct(row.change_7d) + '  ·  age ' + fmtAge(row.age_days) +
      '  ·  chains ' + (row.chains || []).join(', ') + '  ·  records no token (no market cap, CoinGecko id or symbol).' }));
    box.appendChild(el('h3', { text: 'Why it is worth ' + fmtUsd(row.implied_value_usd) }));
    var grid = el('div', { 'class': 'factors' });
    grid.appendChild(factorCard('Category multiple', '×' + v.cat.toFixed(3),
      (row.category || 'Uncategorised') + ' live median, shrunk to the market', Math.min(1, v.cat / 1.2), ''));
    grid.appendChild(factorCard('Growth', '×' + v.growthMult.toFixed(3),
      '7d ' + fmtPct(v.growth) + ' clamped to [' + (model.growth_floor === undefined ? -50 : model.growth_floor) + ', ' + (model.growth_cap === undefined ? 100 : model.growth_cap) + ']%',
      Math.min(1, Math.max(0, (v.growthMult - 0.7) / 0.9)), v.growthMult >= 1 ? 'g' : 'r'));
    grid.appendChild(factorCard('Maturity', '×' + v.maturity.toFixed(3),
      fmtAge(v.age) + ' with no token on record', (v.maturity - 0.6) / 0.4, ''));
    grid.appendChild(factorCard('Breadth', '×' + v.breadth.toFixed(3),
      (row.chains || []).length + ' chain' + ((row.chains || []).length === 1 ? '' : 's'), (v.breadth - 0.85) / 0.15, ''));
    grid.appendChild(factorCard('Implied value', fmtUsd(row.implied_value_usd),
      'TVL × multiple × growth × maturity × breadth', 1, ''));
    box.appendChild(grid);
    box.appendChild(el('p', { 'class': 'math', html:
      esc(fmtUsd(row.tvl_usd)) + ' × ' + v.cat.toFixed(3) + ' × ' + v.growthMult.toFixed(3) + ' × ' +
      v.maturity.toFixed(3) + ' × ' + v.breadth.toFixed(3) + ' = ' + esc(fmtUsd(v.value)) +
      (match ? '  <span class="ok">✓ matches board.json</span>' : '  (board.json carries ' + esc(fmtUsd(row.implied_value_usd)) + ')') }));
    box.appendChild(el('h3', { text: 'How to farm it' }));
    var ol = el('ol', { 'class': 'steps' });
    (row.farm_steps || []).forEach(function (s) {
      var li = el('li', {});
      li.textContent = s;
      ol.appendChild(li);
    });
    box.appendChild(ol);
    box.appendChild(el('p', { 'class': 'note', text:
      'This is the radar\u2019s own plan, derived from the protocol\u2019s category, chains, TVL and age. It is not financial advice, and a token may never be issued.' }));
  }

  function renderLive() {
    var box = document.getElementById('liveview');
    box.innerHTML = '';
    box.appendChild(el('h2', { text: 'Live tokens — the market\u2019s own values' }));
    box.appendChild(el('p', { text:
      'These protocols already trade, so the board shows what the market pays for them instead of a model\u2019s guess. ' +
      'Their market-cap / TVL ratios are what calibrate the board\u2019s category multiples.' }));
    var t = el('table', {});
    var thead = el('thead', {}, el('tr', {},
      el('th', { text: 'Protocol' }), el('th', { text: 'Category' }),
      el('th', { 'class': 'num', text: 'TVL' }), el('th', { 'class': 'num', text: 'Market cap' }),
      el('th', { 'class': 'num', text: 'Mcap / TVL' }), el('th', { 'class': 'num', text: '7d' })));
    t.appendChild(thead);
    var tb = el('tbody', {});
    live.forEach(function (r) {
      var ratio = r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd) : null;
      tb.appendChild(el('tr', {},
        el('td', { text: r.name }),
        el('td', {}, el('span', { 'class': 'cat', text: r.category || 'Uncategorised' })),
        el('td', { 'class': 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { 'class': 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { 'class': 'num', text: ratio === null ? 'n/a' : ratio.toFixed(2) + '×' }),
        el('td', { 'class': 'num ' + pctClass(r.change_7d), text: fmtPct(r.change_7d) })));
    });
    t.appendChild(tb);
    box.appendChild(t);
  }

  function renderMethod() {
    var box = document.getElementById('methodview');
    box.innerHTML = '';
    box.appendChild(el('h2', { text: 'How the model works' }));
    box.appendChild(el('p', { html:
      'The board ranks pre-token protocols by <b>implied value</b>: what a token would be worth if the protocol\u2019s record stayed as it is. ' +
      'It does not predict whether or when a token is issued. Every number below is computed from the sealed snapshot dated ' + esc(DATA.as_of) + '.' }));
    box.appendChild(el('p', { 'class': 'math', text: 'implied = TVL × category_multiple × growth × maturity × breadth' }));
    var items = [
      ['Category multiple', 'The median market-cap / TVL of the live protocols in the same category, shrunk toward the global median (' + cal.global_median.toFixed(3) + '×) with 4 pseudo-observations and winsorised to [0.05, 1.20]. A category with one wild observation cannot set the price of a whole sector; a category with no live protocol uses the global median.'],
      ['Growth', '1 + clamp(7-day TVL change, −50%, +100%) × 0.6. A protocol shrinking 10% in a week is marked down; one growing 10% is marked up.'],
      ['Maturity', '0.6 + min(age in days, 1095) / 1095 × 0.4. A protocol that has run longer with no token on record has had more time to earn one; unknown age counts as 365 days.'],
      ['Breadth', '0.85 + 0.15 × min(chains, 10) / 10. A protocol live on more chains reaches more users.'],
    ];
    items.forEach(function (it) {
      box.appendChild(el('p', { html: '<b>' + esc(it[0]) + '.</b> ' + esc(it[1]) }));
    });
    box.appendChild(el('h2', { text: 'Category multiples from the snapshot' }));
    var t = el('table', {});
    t.appendChild(el('thead', {}, el('tr', {},
      el('th', { text: 'Category' }), el('th', { 'class': 'num', text: 'Multiple' }), el('th', { 'class': 'num', text: 'Live protocols' }))));
    var tb = el('tbody', {});
    Object.keys(cal.multiples).sort(function (a, b) { return (cal.counts[b] || 0) - (cal.counts[a] || 0); }).forEach(function (c) {
      tb.appendChild(el('tr', {},
        el('td', { text: c }),
        el('td', { 'class': 'num', text: cal.multiples[c].toFixed(3) + '×' }),
        el('td', { 'class': 'num', text: String(cal.counts[c] || 0) })));
    });
    t.appendChild(tb);
    box.appendChild(t);
    box.appendChild(el('p', { html:
      'Watchlist rule: TVL at or above $50,000,000, no token recorded, and not a wrapped, staked or bridged product of a protocol whose token already trades. ' +
      'The watchlist is a floor, never a ceiling: the board also ranks 160 pre-token protocols below it, chosen by implied value. ' +
      'Live-token protocols are never ranked on the board; they appear only in the Live tokens view, at the market\u2019s own values.' }));
  }

  function renderTabs() {
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === state.tab);
    });
    document.getElementById('controls').style.display = state.tab === 'board' ? '' : 'none';
    document.querySelector('.tablewrap').style.display = state.tab === 'board' ? '' : 'none';
    document.getElementById('boardnote').style.display = state.tab === 'board' ? '' : 'none';
    document.getElementById('liveview').hidden = state.tab !== 'live';
    document.getElementById('methodview').hidden = state.tab !== 'method';
    if (state.tab === 'live') renderLive();
    if (state.tab === 'method') renderMethod();
  }

  function select(slug) {
    state.selected = state.selected === slug ? null : slug;
    writeHash();
    renderTable();
    renderDetail();
    if (state.selected) {
      var box = document.getElementById('detail');
      if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderAll() {
    renderStats();
    renderControls();
    renderTabs();
    renderTable();
    renderDetail();
  }

  readHash();
  renderAll();

  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; writeHash(); renderTable(); });
  document.getElementById('category').addEventListener('change', function (e) { state.category = e.target.value; writeHash(); renderTable(); });
  document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; writeHash(); renderTable(); });
  document.getElementById('watchlist').addEventListener('change', function (e) { state.watchlist = e.target.checked; writeHash(); renderTable(); });
  document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; writeHash(); renderTable(); });
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { state.tab = b.getAttribute('data-tab'); writeHash(); renderTabs(); });
  });
  document.querySelectorAll('#table thead th').forEach(function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-sort');
      if (!key) return;
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' || key === 'category' ? 1 : -1; }
      document.getElementById('sort').value = state.sort;
      writeHash();
      renderTable();
    });
  });
  window.addEventListener('hashchange', function () { readHash(); renderAll(); });

  document.getElementById('foot').innerHTML =
    'Source: <b>' + esc(DATA.source) + '</b> · snapshot ' + esc(DATA.as_of) +
    ' · floor $' + Number(DATA.floor_usd || 0).toLocaleString('en-US') +
    ' · model <b>' + esc(DATA.model_version || '') + '</b> · implied values are this radar\u2019s own claims, never make.fun\u2019s.';
  document.getElementById('board').setAttribute('aria-busy', 'false');
})();
