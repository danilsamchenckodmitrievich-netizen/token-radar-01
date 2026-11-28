// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, the live-token and set-aside lanes, the validation and integrity
// strips, and a per-protocol detail view with the model's own inputs and a costed farm plan.
// No network: every byte it shows is in data.js.
//
// The page recomputes a row's implied value from the snapshot figures (impliedOf) and checks
// the number board.json carries, so the page's code and the board's data are visibly the same
// arithmetic. The farm plan is NOT regenerated here: main.ts writes each row's farm_steps into
// data.js and the page renders them. The economics are the same: the lead number is net $
// profit (and $ per month), not $/hour, under the scenario stated in the model section.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var PAGE_SIZE = 50;
  var state = { q: '', category: 'all', chain: 'all', scope: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, page: 1, farmableOnly: true, netPositive: false };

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
  function fmtOdds(o) { return Math.round(o * 100) + '%'; }
  function fmtProfit(n) { return (n >= 0 ? '+' : '') + '$' + n.toFixed(2); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // The model in one function: the page recomputes a row from the snapshot figures.
  // No growth term: growth is shown on the board but never priced.
  function impliedOf(row) {
    var ifLaunches = Math.max(1, Math.round(row.tvl_usd * DATA.fit.anchor_ratio));
    return Math.max(1, Math.round(ifLaunches * row.launch_odds));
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

  // ---- hash: read, validate, write ----

  var SORTS = ['implied', 'mcap', 'tvl', 'growth', 'age', 'name', 'odds', 'net', 'rank'];
  // Which sort keys each tab supports. A key a tab cannot sort by is disabled in the
  // Sort dropdown with a note — never silently remapped onto another field (radar-4
  // mapped age/odds/net/rank onto TVL on the Live and Set-aside tabs).
  var TAB_SORTS = {
    'pre-token': ['implied', 'rank', 'tvl', 'growth', 'age', 'odds', 'net', 'name'],
    live: ['mcap', 'tvl', 'growth', 'name'],
    excluded: ['tvl', 'name'],
  };
  var TAB_DEFAULT_SORT = { 'pre-token': 'implied', live: 'mcap', excluded: 'tvl' };
  function effectiveSort() {
    var supported = TAB_SORTS[state.tab];
    return supported.indexOf(state.sort) >= 0 ? state.sort : TAB_DEFAULT_SORT[state.tab];
  }
  // Statistically tied ranks: for each farmable row, the ranks whose honest range
  // directly overlaps this row's own honest range (walked outward from the row; the
  // intersecting ranks are contiguous because implied values fall with rank). A row
  // with a wider interval than one rank is "tied with ranks X–Y". The ranges are
  // about x3.6 either way, so the intervals are wide — that is the honest statement.
  var TIED = (function () {
    var farmable = DATA.rows.filter(function (r) { return !r.reality_flag; });
    var map = {};
    farmable.forEach(function (r, i) {
      var a = i, z = i;
      while (a > 0 && farmable[a - 1].implied_high_usd >= r.implied_low_usd && farmable[a - 1].implied_low_usd <= r.implied_high_usd) a--;
      while (z < farmable.length - 1 && farmable[z + 1].implied_high_usd >= r.implied_low_usd && farmable[z + 1].implied_low_usd <= r.implied_high_usd) z++;
      if (z > a) map[r.slug] = [farmable[a].rank, farmable[z].rank];
    });
    return map;
  })();
  var SCOPES = ['all', 'watchlist', 'early'];
  var TABS = ['pre-token', 'live', 'excluded'];
  var CATEGORIES = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; })));
  var CHAINS = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains || []; })));
  var SLUGS = new Set(DATA.rows.map(function (r) { return r.slug; }));

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    var q = params.get('q');
    if (q !== null) state.q = q.slice(0, 200);
    var p = params.get('p');
    state.selected = p !== null && SLUGS.has(p) ? p : null;
    var cat = params.get('category');
    state.category = cat !== null && (cat === 'all' || CATEGORIES.indexOf(cat) >= 0) ? cat : 'all';
    var ch = params.get('chain');
    state.chain = ch !== null && (ch === 'all' || CHAINS.indexOf(ch) >= 0) ? ch : 'all';
    var sc = params.get('scope');
    state.scope = sc !== null && SCOPES.indexOf(sc) >= 0 ? sc : 'all';
    var tb = params.get('tab');
    state.tab = tb !== null && TABS.indexOf(tb) >= 0 ? tb : 'pre-token';
    var so = params.get('sort');
    state.sort = so !== null && SORTS.indexOf(so) >= 0 ? so : 'implied';
    var pg = params.get('page');
    var n = pg !== null ? parseInt(pg, 10) : 1;
    state.page = isFinite(n) && n >= 1 ? n : 1;
    state.farmableOnly = params.get('farmable') !== '0';
    state.netPositive = params.get('netpos') === '1';
    state.dir = (state.sort === 'name' || state.sort === 'rank') ? 1 : -1;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.scope !== 'all') params.set('scope', state.scope);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (!state.farmableOnly) params.set('farmable', '0');
    if (state.netPositive) params.set('netpos', '1');
    if (state.page > 1) params.set('page', String(state.page));
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function matchesCommon(r) {
    if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
    if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
    var q = state.q.trim().toLowerCase();
    if (!q) return true;
    var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }
  // Rank tiers: the implied range is about x3.6 either way, so neighbouring ranks overlap
  // and a tier says more than a single rank. A = ranks 1-10, B = 11-50, C = the rest.
  function tierOf(rank) { return rank <= 10 ? 'A' : rank <= 50 ? 'B' : 'C'; }
  function baseRows() {
    return DATA.rows.filter(function (r) {
      if (state.netPositive && !(r.farm && r.farm.net_profit_usd > 0)) return false;
      if (state.scope === 'watchlist' && !r.on_watchlist) return false;
      // "Early" is the below-floor radar: above-floor parent-uncheckable rows belong to "All".
      if (state.scope === 'early' && (r.on_watchlist || r.parent_uncheckable)) return false;
      return matchesCommon(r);
    });
  }
  function preRows() {
    // Farmable-only is a real filter, on by default: unchecking it shows the
    // already-trading rows too (radar-4 excluded them first, so the checkbox did nothing).
    return baseRows().filter(function (r) { return !state.farmableOnly || !r.reality_flag; });
  }
  // Nulls sort last in both directions; the slug breaks ties so the order is stable.
  function cmpVal(av, bv) {
    var aNull = av === null || av === undefined;
    var bNull = bv === null || bv === undefined;
    if (aNull && bNull) return 0;
    if (aNull) return 1;
    if (bNull) return -1;
    if (av < bv) return -state.dir;
    if (av > bv) return state.dir;
    return 0;
  }
  function sortedPre(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d; bv = b.change_7d; }
      else if (key === 'age') { av = a.age_days; bv = b.age_days; }
      else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; }
      else if (key === 'net') { av = a.reality_flag ? null : a.farm.net_profit_usd; bv = b.reality_flag ? null : b.farm.net_profit_usd; }
      else if (key === 'rank') { av = a.rank; bv = b.rank; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      var c = cmpVal(av, bv);
      if (c !== 0) return c;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function noChainsText() {
    var t = DATA.fit.tests.filter(function (x) { return x.term === 'No chains'; })[0];
    if (!t) return '';
    return t.walk_forward.toFixed(4) + ' vs the shipped ' + DATA.fit.walk_forward.median_abs_log_error.toFixed(4);
  }

  // ---- static panels filled once ----

  function fillMeta() {
    document.getElementById('meta-snapshot').textContent = 'Snapshot ' + DATA.as_of;
    document.getElementById('meta-model').textContent = DATA.model_version + ' model · fitted on ' + DATA.fit.peers + ' launched peers';
    document.getElementById('foot-date').textContent = DATA.as_of;
    var facts = document.getElementById('facts');
    var wf = DATA.fit.walk_forward.median_abs_log_error;
    var cards = [
      ['Watchlist covered', DATA.watchlist_covered + ' / ' + DATA.watchlist_size, 'watchlist slugs found on the board'],
      ['Board rows', String(DATA.board_size), DATA.watchlist_size + ' watchlist + ' + DATA.early_size + ' early + ' + DATA.parent_uncheckable_size + ' parent-uncheckable'],
      ['Protocols accounted', DATA.accounted_total + ' / ' + DATA.total_protocols, 'ranked + live + set aside'],
      ['Total expected value', fmtUsd(DATA.total_implied_usd), 'odds-weighted, farmable rows only — already-trading rows excluded'],
      ['Median launch odds', fmtOdds(DATA.median_odds), 'across the farmable board'],
      ['Walk-forward error', '≈×' + Math.exp(wf).toFixed(1) + ' either way', 'median log error ' + wf],
    ];
    cards.forEach(function (c) {
      facts.appendChild(el('div', { class: 'fact' }, el('span', { text: c[0] }), el('b', { text: c[1] }), el('span', { text: c[2] })));
    });
    document.getElementById('int-total').textContent = String(DATA.total_protocols);
    var lanes = document.getElementById('lanes');
    [
      ['Ranked — the board', String(DATA.board_size), DATA.watchlist_size + ' watchlist (' + DATA.reality_flag_size + ' reality-flagged) + ' + DATA.early_size + ' early + ' + DATA.parent_uncheckable_size + ' parent-uncheckable'],
      ['Live token', String(DATA.live_size), DATA.live_with_mcap + ' carry a market cap; the rest record a token with no cap'],
      ['Set aside — pre-token', String(DATA.excluded_size), 'wrapped, staked, bridged, versioned or exchange-named, with the reason'],
      ['Total in the snapshot', String(DATA.total_protocols), 'ranked + live + set aside — nothing unaccounted'],
    ].forEach(function (l) {
      lanes.appendChild(el('div', { class: 'lane' }, el('b', { text: l[0] }), el('span', { class: 'lane-n', text: l[1] }), el('span', { class: 'sub', text: l[2] })));
    });
    document.getElementById('int-note').textContent =
      'The live lane is priced at the market’s own values, never a model’s. The set-aside lane names the rule that left each protocol out — including three stable-token products (avUSD, thUSD, USDCx) whose token already trades. ' + DATA.parent_uncheckable_size + ' ranked rows are flagged “parent uncheckable”: the house watchlist left them out for a parent-protocol reason the snapshot cannot re-check (it carries no parent record), so they are ranked here with the flag rather than hidden. ' + DATA.reality_flag_size + ' watchlist rows are reality-flagged: the snapshot records no token for them, yet their product already trades — the board flags them rather than hiding them, and their farm plan is an advisory, never a deposit step.';
    document.getElementById('val-lede').textContent =
      'Fitted on ' + DATA.fit.peers + ' launched peers. Anchor ratio ' + DATA.fit.anchor_ratio.toFixed(4) + ' (the peers’ geometric-mean market-cap/TVL; the median is ' + DATA.fit.median_ratio.toFixed(4) + '). Walk-forward median error ' + DATA.fit.walk_forward.median_abs_log_error + ' log on ' + DATA.fit.walk_forward.n + ' later-listed peers; leave-one-out ' + DATA.fit.leave_one_out.median_abs_log_error + ' log on ' + DATA.fit.leave_one_out.n + ' peers. The geometric mean beats the median on both tests, but a seeded paired bootstrap (2,000 resamples) puts the walk-forward difference at 95% CI [' + DATA.fit.bootstrap.wf_geo_minus_median_ci[0].toFixed(4) + ', ' + DATA.fit.bootstrap.wf_geo_minus_median_ci[1].toFixed(4) + '] and the leave-one-out difference at [' + DATA.fit.bootstrap.loo_geo_minus_median_ci[0].toFixed(4) + ', ' + DATA.fit.bootstrap.loo_geo_minus_median_ci[1].toFixed(4) + '] — both include zero, so the switch rests on the better point estimate, not a proven gap. The table shows every candidate and its verdict.';
    var vb = document.getElementById('val-body');
    DATA.fit.tests.forEach(function (t) {
      vb.appendChild(el('tr', null,
        el('td', { text: t.term }),
        el('td', { class: 'num', text: t.walk_forward.toFixed(3) }),
        el('td', { class: 'num', text: t.leave_one_out.toFixed(3) }),
        el('td', { text: t.kept })
      ));
    });
    document.getElementById('val-note').textContent =
      'Category offsets were tested separately, on the shipped geometric-mean anchor: walk-forward error ' + DATA.fit.category_test.without.toFixed(3) + ' without them, ' + DATA.fit.category_test.with.toFixed(3) + ' with them — they made the error worse, so the price carries no category term. The “No chains” OLS variant even beats the shipped anchor walk-forward (' + noChainsText() + '), but loses leave-one-out, so it stays out: a term ships only when it wins both tests. Growth is shown on the board but NOT priced: growers’ median log-ratio runs ' + DATA.fit.growth_split.direction_log.toFixed(2) + ' above shrinkers’, yet a continuous growth term (OLS slope ' + DATA.fit.growth_continuous.beta.toFixed(4) + ') wins walk-forward by only ' + (DATA.fit.walk_forward.median_abs_log_error - DATA.fit.growth_continuous.walk_forward).toFixed(4) + ' log — bootstrap 95% CI [' + DATA.fit.bootstrap.wf_growth_minus_geo_ci[0].toFixed(4) + ', ' + DATA.fit.bootstrap.wf_growth_minus_geo_ci[1].toFixed(4) + '] — and loses leave-one-out (' + DATA.fit.growth_continuous.leave_one_out.toFixed(4) + ' vs ' + DATA.fit.leave_one_out.median_abs_log_error.toFixed(4) + '), so it was dropped. The old binary ±8% term scored ' + DATA.fit.growth_old_walk_forward.toFixed(4) + ' walk-forward, worse than the shipped ' + DATA.fit.walk_forward.median_abs_log_error.toFixed(4) + '.';
    var ab = document.getElementById('age-body');
    DATA.age_bands.forEach(function (b) {
      ab.appendChild(el('tr', null,
        el('td', { text: b.label }),
        el('td', { class: 'num', text: String(b.n) }),
        el('td', { class: 'num', text: (b.rate * 100).toFixed(0) + '%' }),
        el('td', { class: 'num', text: b.hazard_per_year.toFixed(3) + '/yr' }),
        el('td', { class: 'num', text: '×' + b.factor.toFixed(2) })
      ));
    });
    document.getElementById('formula').textContent =
      'implied = round( tvl_usd × ' + DATA.fit.anchor_ratio.toFixed(4) + ' × launch odds )      range = implied × exp(±' + DATA.fit.walk_forward.median_abs_log_error + ')';
    document.getElementById('model-price').textContent =
      'The anchor is the geometric-mean market-cap/TVL ratio of the ' + DATA.fit.peers + ' comparable launched peers: ' + DATA.fit.anchor_ratio.toFixed(4) + ' (the median is ' + DATA.fit.median_ratio.toFixed(4) + '). A protocol’s launch, if it launches, is priced at about ' + Math.round(DATA.fit.anchor_ratio * 100) + ' cents per dollar of TVL — then weighted by its launch odds. The geometric mean beats the median on both held-out tests; the bootstrap intervals above say the gap is a point-estimate win, not a proven one. No slope is used: every fitted slope failed at least one held-out test. The anchor and the odds are carried at full precision in the data, so a recompute from the shipped figures reproduces every implied value to the dollar; the numbers here are rounded to four decimals for reading.';
    var ab2 = document.getElementById('already-body');
    DATA.rows.filter(function (r) { return r.reality_flag; }).forEach(function (r) {
      ab2.appendChild(el('tr', null,
        el('td', null, el('a', { href: '#p=' + r.slug, onclick: function (e) { e.preventDefault(); openDetail(r.slug); } }, r.name)),
        el('td', { class: 'sub', text: r.reality_flag }),
        el('td', { class: 'num', text: fmtUsd(r.implied_value_usd) }),
        el('td', { class: 'num', text: fmtOdds(r.launch_odds) })
      ));
    });
    buildChart();
  }

  // ---- top-10 ranges chart (log scale, whiskers) ----

  // Wrap a chart label onto two lines at a word boundary — never truncate with an ellipsis.
  function wrapName(name) {
    var words = name.split(' ');
    if (name.length <= 16 || words.length < 2) return [name];
    var mid = Math.ceil(words.length / 2);
    return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
  }
  function buildChart() {
    var host = document.getElementById('chart');
    if (!host) return;
    // Farmable rows only: already-trading rows carry odds 0 and no honest range to draw.
    var top = DATA.rows.filter(function (r) { return !r.reality_flag; }).slice(0, 10);
    var lo = Math.min.apply(null, top.map(function (r) { return r.implied_low_usd; }));
    var hi = Math.max.apply(null, top.map(function (r) { return r.implied_high_usd; }));
    var W = 960, H = 340, L = 190, R = 120, T = 8, B = 26;
    var logLo = Math.log10(lo), logHi = Math.log10(hi);
    var x = function (v) { return L + ((Math.log10(v) - logLo) / (logHi - logLo)) * (W - L - R); };
    var rowH = (H - T - B) / top.length;
    var out = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Top 10 farmable protocols by implied value, with the honest range for each" style="width:100%;height:auto;display:block">';
    out += '<text x="' + L + '" y="' + (H - 6) + '" fill="#93a3bb" font-size="11">log scale — whisker: honest range (walk-forward error, about ×' + Math.exp(DATA.fit.walk_forward.median_abs_log_error).toFixed(1) + ' either way); dot: implied value</text>';
    top.forEach(function (r, i) {
      var y = T + rowH * i + rowH / 2;
      var x1 = x(r.implied_low_usd), x2 = x(r.implied_high_usd), xm = x(r.implied_value_usd);
      var lines = wrapName(r.name);
      var label = lines.map(function (ln, k) { return '<tspan x="' + (L - 10) + '" dy="' + (k === 0 ? (lines.length > 1 ? -2 : 4) : 13) + '">' + esc(ln) + '</tspan>'; }).join('');
      out += '<text text-anchor="end" fill="#e8eef8" font-size="12" y="' + y.toFixed(1) + '">' + label + '</text>';
      out += '<line x1="' + x1.toFixed(1) + '" y1="' + y.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="#2e4465" stroke-width="3" stroke-linecap="round"/>';
      out += '<line x1="' + x1.toFixed(1) + '" y1="' + (y - 5).toFixed(1) + '" x2="' + x1.toFixed(1) + '" y2="' + (y + 5).toFixed(1) + '" stroke="#64748f" stroke-width="2"/>';
      out += '<line x1="' + x2.toFixed(1) + '" y1="' + (y - 5).toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + (y + 5).toFixed(1) + '" stroke="#64748f" stroke-width="2"/>';
      out += '<circle cx="' + xm.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="5" fill="#34d399"/>';
      out += '<text x="' + (x2 + 8).toFixed(1) + '" y="' + (y + 4) + '" fill="#93a3bb" font-size="11">' + esc(fmtUsd(r.implied_value_usd)) + '</text>';
      out += '<title>' + esc(r.name + ': ' + fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd)) + '</title>';
    });
    out += '</svg>';
    host.innerHTML = out;
  }

  // ---- controls ----

  function fillControls() {
    var catSel = document.getElementById('category');
    catSel.appendChild(el('option', { value: 'all', text: 'All categories' }));
    CATEGORIES.slice().sort().forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c })); });
    catSel.value = state.category;
    catSel.addEventListener('change', function () { state.category = catSel.value; state.page = 1; writeHash(); render(); });
    var chainSel = document.getElementById('chain');
    chainSel.appendChild(el('option', { value: 'all', text: 'All chains' }));
    CHAINS.slice().sort().forEach(function (c) { chainSel.appendChild(el('option', { value: c, text: c })); });
    chainSel.value = state.chain;
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; state.page = 1; writeHash(); render(); });
    var q = document.getElementById('q');
    q.value = state.q;
    q.addEventListener('input', function () { state.q = q.value; state.page = 1; writeHash(); render(); });
    var sortSel = document.getElementById('sort');
    sortSel.value = state.sort;
    sortSel.addEventListener('change', function () { state.sort = sortSel.value; state.dir = (state.sort === 'name' || state.sort === 'rank') ? 1 : -1; state.page = 1; writeHash(); render(); });
    var scopeBtns = { all: 'scope-all', watchlist: 'scope-watchlist', early: 'scope-early' };
    Object.keys(scopeBtns).forEach(function (s) {
      document.getElementById(scopeBtns[s]).addEventListener('click', function () { state.scope = s; state.page = 1; writeHash(); render(); });
    });
    var tabBtns = { 'pre-token': 'tab-pre', live: 'tab-live', excluded: 'tab-excluded' };
    Object.keys(tabBtns).forEach(function (t) {
      document.getElementById(tabBtns[t]).addEventListener('click', function () { state.tab = t; state.page = 1; writeHash(); render(); });
    });
    document.getElementById('clear-filters').addEventListener('click', function () {
      state.q = ''; state.category = 'all'; state.chain = 'all'; state.scope = 'all'; state.farmableOnly = false; state.netPositive = false; state.page = 1; writeHash(); render();
    });
    var farmBox = document.getElementById('f-farmable');
    farmBox.checked = state.farmableOnly;
    farmBox.addEventListener('change', function () { state.farmableOnly = farmBox.checked; state.page = 1; writeHash(); render(); });
    var netBox = document.getElementById('f-net');
    netBox.checked = state.netPositive;
    netBox.addEventListener('change', function () { state.netPositive = netBox.checked; state.page = 1; writeHash(); render(); });
  }

  // The Sort dropdown shows only the current tab's keys as enabled; the rest are
  // disabled with a note, and the control always shows the sort actually applied.
  function syncSortOptions() {
    var sel = document.getElementById('sort');
    var supported = TAB_SORTS[state.tab];
    for (var i = 0; i < sel.options.length; i++) {
      var opt = sel.options[i];
      if (!opt.getAttribute('data-label')) opt.setAttribute('data-label', opt.textContent);
      var ok = supported.indexOf(opt.value) >= 0;
      opt.disabled = !ok;
      opt.textContent = ok ? opt.getAttribute('data-label') : opt.getAttribute('data-label') + ' — not on this tab';
    }
    sel.value = state.sort;
  }

  function syncControls() {
    document.getElementById('q').value = state.q;
    document.getElementById('category').value = state.category;
    document.getElementById('chain').value = state.chain;
    syncSortOptions();
    var scopeBtns = { all: 'scope-all', watchlist: 'scope-watchlist', early: 'scope-early' };
    Object.keys(scopeBtns).forEach(function (s) { document.getElementById(scopeBtns[s]).setAttribute('aria-pressed', state.scope === s ? 'true' : 'false'); });
    var tabBtns = { 'pre-token': 'tab-pre', live: 'tab-live', excluded: 'tab-excluded' };
    Object.keys(tabBtns).forEach(function (t) { document.getElementById(tabBtns[t]).setAttribute('aria-pressed', state.tab === t ? 'true' : 'false'); });
    document.getElementById('f-farmable').checked = state.farmableOnly;
    document.getElementById('f-net').checked = state.netPositive;
  }

  // ---- tables ----

  function sortHeader(key, label, cls) {
    return el('th', { scope: 'col', class: cls || null },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = (key === 'name' || key === 'rank') ? 1 : -1; } state.page = 1; writeHash(); render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' ↓' : ' ↑' }) : null
      )
    );
  }

  // The range whisker scale is fixed across the farmable board: its lowest low to its highest
  // high, on a log scale (already-trading rows at $1 would stretch it to nothing).
  var farmableRows = DATA.rows.filter(function (r) { return !r.reality_flag; });
  var rangeLo = Math.log10(Math.min.apply(null, farmableRows.map(function (r) { return r.implied_low_usd; })));
  var rangeHi = Math.log10(Math.max.apply(null, farmableRows.map(function (r) { return r.implied_high_usd; })));
  var boardMax = DATA.rows.length > 0 ? DATA.rows[0].implied_value_usd : 1;
  function rangePos(v) { return ((Math.log10(v) - rangeLo) / (rangeHi - rangeLo)) * 100; }

  function badgeFor(r) {
    var out = [];
    if (r.reality_flag) out.push(el('span', { class: 'badge reality', text: 'reality check' }));
    else if (r.parent_uncheckable) out.push(el('span', { class: 'badge parent', text: 'parent uncheckable' }));
    out.push(el('span', { class: 'badge ' + (r.on_watchlist ? 'watch' : 'early'), text: r.on_watchlist ? 'watchlist' : 'early' }));
    return out;
  }

  // The table caption always names the live sort: "strongest implied value first" is
  // only true when the board is actually sorted by implied value.
  function sortPhrase(key, dir) {
    if (key === 'implied') return 'strongest implied value first';
    if (key === 'mcap') return 'largest market cap first';
    if (key === 'tvl') return 'largest TVL first';
    if (key === 'growth') return 'highest 7-day growth first';
    if (key === 'age') return dir < 0 ? 'oldest first' : 'youngest first';
    if (key === 'odds') return 'highest launch odds first';
    if (key === 'net') return 'highest net profit first';
    if (key === 'rank') return 'in rank order';
    if (key === 'name') return dir < 0 ? 'in reverse alphabetical order' : 'alphabetically';
    return 'strongest implied value first';
  }
  function tableCaption() {
    if (state.tab === 'live') return 'Token on record: these protocols already trade or record a token, so their market cap — where one is recorded — is a fact, not a model. They are set aside from the pre-token ranking. Sorted by ' + sortPhrase(effectiveSort(), state.dir) + '.';
    if (state.tab === 'excluded') return 'Pre-token protocols the rule set aside, with the reason each was left out. They are counted here, not hidden. Sorted by ' + sortPhrase(effectiveSort(), state.dir) + '.';
    return 'Pre-token protocols, ' + sortPhrase(effectiveSort(), state.dir) + '. Select a row for its model breakdown, costed farm verdict and farm plan.';
  }

  function boardTable() {
    var list = sortedPre(preRows());
    var head = document.getElementById('head-row');
    head.textContent = '';
    var cap = document.querySelector('#board-table caption');
    cap.textContent = tableCaption();
    [sortHeader('rank', 'Rank'), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL', 'col-tvl'), sortHeader('growth', '7d', 'col-growth'), sortHeader('age', 'Age', 'col-age'), sortHeader('odds', 'Odds', 'col-odds'), sortHeader('implied', 'Implied value'), sortHeader('net', 'Net profit @ 25k farmers')].forEach(function (th) { head.appendChild(th); });
    var tbody = document.getElementById('tbody');
    tbody.textContent = '';
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * PAGE_SIZE;
    var pageRows = list.slice(start, start + PAGE_SIZE);
    pageRows.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var net = r.reality_flag ? null : r.farm.net_profit_usd;
      var lo = rangePos(r.implied_low_usd), hi = rangePos(r.implied_high_usd), mid = rangePos(r.implied_value_usd);
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num' }, el('div', { class: 'rank-cell' },
          el('b', { text: 'Tier ' + r.tier + ' · Rank ' + r.rank }),
          TIED[r.slug] ? el('span', { class: 'sub tied', text: 'statistically tied with ranks ' + TIED[r.slug][0] + '–' + TIED[r.slug][1] }) : null
        )),
        el('td', null, el('div', { class: 'name' },
          el('b', null, r.name, badgeFor(r)),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num col-tvl', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num col-growth ' + growthClass, text: growth }),
        el('td', { class: 'num col-age', text: fmtAge(r.age_days) }),
        el('td', { class: 'num col-odds', text: fmtOdds(r.launch_odds) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / boardMax) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }),
          el('div', { class: 'range', title: 'Honest range ' + fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd) },
            el('i', { class: 'whisker', style: 'left:' + lo.toFixed(1) + '%;width:' + Math.max(1, hi - lo).toFixed(1) + '%' }),
            el('i', { class: 'mark', style: 'left:' + mid.toFixed(1) + '%' })
          ),
          el('span', { class: 'range-text', text: fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd) })
        )),
        el('td', { class: 'num ' + (net === null ? '' : net >= 0 ? 'pos' : 'neg'), text: net === null ? '—' : fmtProfit(net) })
      );
      tbody.appendChild(tr);
    });
    // The counter counts the farmable rows of the filtered base, before the
    // farmable-only filter itself: "191 farmable of 195", not "of 191".
    var base = baseRows();
    var farmable = base.filter(function (r) { return !r.reality_flag; }).length;
    return { n: list.length, pages: pages, start: start, farmable: farmable, total: base.length };
  }

  // Each tab sorts only by keys its rows carry. Unsupported keys are disabled in the
  // Sort dropdown (see syncSortOptions) — never silently remapped onto TVL.
  function sortOther(list, isLive) {
    var key = effectiveSort();
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'growth') { av = a.change_7d; bv = b.change_7d; }
      else if (key === 'mcap') { av = a.mcap_usd === null ? 0 : a.mcap_usd; bv = b.mcap_usd === null ? 0 : b.mcap_usd; }
      else { av = a.tvl_usd; bv = b.tvl_usd; }
      var c = cmpVal(av, bv);
      if (c !== 0) return c;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function liveTable() {
    var list = sortOther(DATA.live.filter(matchesCommon), true);
    var head = document.getElementById('head-row');
    head.textContent = '';
    document.querySelector('#board-table caption').textContent = tableCaption();
    head.appendChild(el('th', { scope: 'col', text: 'Status' }));
    head.appendChild(sortHeader('name', 'Protocol'));
    head.appendChild(sortHeader('tvl', 'TVL'));
    head.appendChild(sortHeader('growth', '7d'));
    head.appendChild(sortHeader('mcap', 'Market cap'));
    head.appendChild(el('th', { scope: 'col', text: 'Token' }));
    var tbody = document.getElementById('tbody');
    tbody.textContent = '';
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * PAGE_SIZE;
    list.slice(start, start + PAGE_SIZE).forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: r.mcap_usd !== null ? 'already trades' : 'token on record' }))
      ));
    });
    return { n: list.length, pages: pages, start: start };
  }

  function excludedTable() {
    var list = sortOther(DATA.excluded.filter(matchesCommon), false);
    var head = document.getElementById('head-row');
    head.textContent = '';
    document.querySelector('#board-table caption').textContent = tableCaption();
    head.appendChild(sortHeader('name', 'Protocol'));
    head.appendChild(sortHeader('tvl', 'TVL'));
    head.appendChild(el('th', { scope: 'col', text: 'Category' }));
    head.appendChild(el('th', { scope: 'col', text: 'Why set aside' }));
    var tbody = document.getElementById('tbody');
    tbody.textContent = '';
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * PAGE_SIZE;
    list.slice(start, start + PAGE_SIZE).forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: 'on ' + (r.chains && r.chains.length ? r.chains.join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { text: r.category || 'Other' }),
        el('td', { class: 'sub', text: r.reason })
      ));
    });
    return { n: list.length, pages: pages, start: start };
  }

  function renderPager(info) {
    var pager = document.getElementById('pager');
    pager.textContent = '';
    if (info.pages <= 1) return;
    var prev = el('button', { type: 'button', class: 'pager-btn', text: '← Prev', disabled: state.page <= 1 ? '' : null, onclick: function () { if (state.page > 1) { state.page--; writeHash(); render(); } } });
    var next = el('button', { type: 'button', class: 'pager-btn', text: 'Next →', disabled: state.page >= info.pages ? '' : null, onclick: function () { if (state.page < info.pages) { state.page++; writeHash(); render(); } } });
    pager.appendChild(prev);
    for (var p = 1; p <= info.pages; p++) {
      (function (page) {
        pager.appendChild(el('button', { type: 'button', class: 'pager-btn' + (page === state.page ? ' current' : ''), text: String(page), 'aria-current': page === state.page ? 'page' : null, onclick: function () { state.page = page; writeHash(); render(); } }));
      })(p);
    }
    pager.appendChild(next);
    pager.appendChild(el('span', { class: 'pager-label', text: 'Page ' + state.page + ' of ' + info.pages }));
  }

  // ---- detail ----

  var dialog = document.getElementById('detail');
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var recomputed = impliedOf(row);
    var steps = row.farm_steps || [];
    var f = row.farm;
    var inner = el('div', { class: 'detail-inner' });
    inner.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'rank-line', text: 'Tier ' + row.tier + ' · Rank ' + row.rank + ' of ' + DATA.board_size + (TIED[row.slug] ? ' · statistically tied with ranks ' + TIED[row.slug][0] + '–' + TIED[row.slug][1] : '') + (row.on_watchlist ? ' · watchlist' : row.parent_uncheckable ? ' · parent-uncheckable' : ' · early') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    if (row.reality_flag) {
      inner.appendChild(el('div', { class: 'warning', role: 'alert' },
        el('b', { text: 'REALITY CHECK — ' }),
        document.createTextNode(row.reality_flag + '. The farm plan below is an advisory, not a deposit plan: do not send funds to farm a launch that has already happened (or, for Lightning Network, that cannot exist).')
      ));
    }
    if (row.parent_uncheckable) {
      inner.appendChild(el('div', { class: 'note', role: 'note' },
        el('b', { text: 'Parent uncheckable — ' }),
        document.createTextNode('Excluded by the house watchlist (parent protocol) — the snapshot carries no parent record, so this rule can’t be re-checked here. The row is ranked with this flag rather than hidden.')
      ));
    }
    var cols = el('div', { class: 'detail-cols' });
    var left = el('div', null);
    left.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: '7-day growth (not priced)' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) + (row.age_unknown ? ' (unknown — oldest-band factor applied)' : '') })),
        el('div', null, el('span', { text: 'Anchor ratio (fitted)' }), el('b', { class: 'num', text: DATA.fit.anchor_ratio.toFixed(4) })),
        el('div', null, el('span', { text: 'Launch odds' }), el('b', { class: 'num', text: fmtOdds(row.launch_odds) })),
        el('div', null, el('span', { text: 'Age-hazard factor' }), el('b', { class: 'num', text: '×' + row.age_factor.toFixed(2) })),
        el('div', null, el('span', { text: 'If it launches' }), el('b', { class: 'num', text: fmtUsd(row.if_launches_usd) })),
        el('div', { class: 'wide' }, el('span', { text: 'Implied value (expected)' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        el('div', { class: 'wide' }, el('span', { text: 'Honest range (walk-forward error)' }), el('b', { class: 'num', text: fmtUsd(row.implied_low_usd) + ' – ' + fmtUsd(row.implied_high_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') })
    ));
    if (row.token_doubt) {
      left.appendChild(el('div', { class: 'note', role: 'note' },
        el('b', { text: 'Research contradicts model — odds halved — ' }),
        document.createTextNode(row.token_doubt + ' Base odds ' + fmtOdds(row.odds_before_doubt) + ' → ' + fmtOdds(row.launch_odds) + '.')
      ));
    }
    if (row.reality_flag) {
      left.appendChild(el('section', { class: 'detail-section' },
        el('h3', { text: 'Farm verdict' }),
        el('div', { class: 'equation' },
          el('div', { class: 'wide' }, el('span', { text: 'Verdict' }), el('b', { text: f.verdict }))
        ),
        el('p', { class: 'sub', text: 'No capital, no hours and no payout are costed for this row: there is no launch to farm.' })
      ));
    } else {
      left.appendChild(el('section', { class: 'detail-section' },
        el('h3', { text: 'Farm verdict — costed' }),
        el('div', { class: 'equation' },
          el('div', { class: 'wide' }, el('span', { text: 'Net profit (25,000-farmer scenario)' }), el('b', { class: 'num', text: fmtProfit(f.net_profit_usd) })),
          el('div', { class: 'wide' }, el('span', { text: 'Profit per month' }), el('b', { class: 'num', text: fmtProfit(f.profit_per_month_usd) + ' / month' })),
          el('div', null, el('span', { text: 'Capital' }), el('b', { class: 'num', text: '$' + f.capital_usd })),
          el('div', null, el('span', { text: 'Gas' }), el('b', { class: 'num', text: '$' + f.gas_usd })),
          el('div', null, el('span', { text: 'Time' }), el('b', { class: 'num', text: f.hours + ' hrs · ' + f.hold_days + 'd' })),
          el('div', null, el('span', { text: 'Opportunity cost' }), el('b', { class: 'num', text: '$' + f.opportunity_cost_usd })),
          el('div', null, el('span', { text: 'Total cost (@ $25/hr)' }), el('b', { class: 'num', text: '$' + f.total_cost_usd })),
          el('div', { class: 'wide' }, el('span', { text: 'Payout at 5,000 / 25,000 / 100,000 farmers' }), el('b', { class: 'num', text: '$' + f.scenario_payout_5k_usd + '  /  $' + f.scenario_payout_usd + '  /  $' + f.scenario_payout_100k_usd })),
          el('div', { class: 'wide' }, el('span', { text: 'Verdict' }), el('b', { text: f.verdict }))
        ),
        el('p', { class: 'sub', text: 'Scenario: the airdrop pool is 7% of the expected launch value, split among the farmers shown; time at $25/hr, locked capital at 5% a year. The same scenario prices every row, so rows compare.' }),
        el('p', { class: 'sub', text: 'Hours break down as a ' + f.hours_base + ' hr base (research, bridging, setup, claiming and unwinding — the setup, deposit, claim and logging steps sit inside it) plus ' + f.weeks + ' × 10 min of weekly actions (' + f.hours_weekly + ' hrs) = ' + f.hours + ' hrs. The hold itself is ' + f.hold_days + ' calendar days, not active hours.' })
      ));
    }
    cols.appendChild(left);
    cols.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: row.reality_flag ? 'Advisory — not a farm plan' : 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    inner.appendChild(cols);
    dialog.appendChild(inner);
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  // ---- render ----

  function render() {
    // A sort key the current tab cannot sort by falls back to the tab's default,
    // visibly: the dropdown shows the default, disabled options say so.
    state.sort = effectiveSort();
    // A hash without p= clears the selection — and closes a dialog left open by an
    // earlier hash, instead of leaving it over the new view.
    if (!state.selected && dialog.open) dialog.close();
    syncControls();
    var table = document.getElementById('board-table');
    table.setAttribute('data-tab', state.tab);
    var info = state.tab === 'pre-token' ? boardTable() : state.tab === 'live' ? liveTable() : excludedTable();
    var total = state.tab === 'pre-token' ? DATA.board_size : state.tab === 'live' ? DATA.live_size : DATA.excluded_size;
    var first = info.n === 0 ? 0 : info.start + 1;
    var last = Math.min(info.n, info.start + PAGE_SIZE);
    if (state.tab === 'pre-token') {
      document.getElementById('count').textContent = info.n === 0
        ? '0 of ' + info.farmable + ' farmable of ' + info.total + ' shown'
        : first + '–' + last + ' of ' + info.farmable + ' farmable of ' + info.total + ' shown (page ' + state.page + ' of ' + info.pages + ')';
    } else {
      document.getElementById('count').textContent = info.n === 0 ? '0 of ' + total + ' shown' : first + '–' + last + ' of ' + info.n + ' shown (page ' + state.page + ' of ' + info.pages + ')';
    }
    document.getElementById('empty').hidden = info.n !== 0;
    document.getElementById('table-panel').style.display = info.n === 0 ? 'none' : '';
    renderPager(info);
    app.setAttribute('aria-busy', 'false');
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  fillMeta();
  fillControls();
  render();
  // Same-tab #p= / #q= navigation, and bare section ids (#integrity, #validation, #model).
  window.addEventListener('hashchange', function () { readHash(); render(); });
  if (window.location.hash && window.location.hash.indexOf('=') === -1) {
    var target = document.getElementById(window.location.hash.slice(1));
    if (target) target.scrollIntoView();
  }
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();

