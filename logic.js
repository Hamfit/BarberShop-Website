/* Chairside — pure domain logic.
 * No DOM, no storage. Everything here is a pure function of state + now,
 * so it can be reasoned about (and tested) on its own.
 *
 * The shop can have several chairs; every queue entry belongs to one, and all
 * wait estimates are per chair so two barbers never borrow each other's line.
 */
(function (root) {
  'use strict';

  var GUARDS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
  var DAY_MS = 86400000;

  /* ---------- ids & formatting ---------- */

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function money(value, symbol) {
    symbol = symbol == null ? '\u20a6' : symbol;
    var v = Number(value);
    if (!isFinite(v)) v = 0;
    var negative = v < 0;
    v = Math.abs(v);
    var text = v.toFixed(2).replace(/\.00$/, '');
    var bits = text.split('.');
    bits[0] = bits[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (negative ? '-' : '') + symbol + bits.join('.');
  }

  function minutesLabel(m) {
    var v = Math.max(0, Math.round(Number(m) || 0));
    if (v === 0) return 'now';
    if (v < 60) return v + ' min';
    var h = Math.floor(v / 60);
    var rest = v % 60;
    return h + 'h' + (rest ? ' ' + (rest < 10 ? '0' + rest : rest) + 'm' : '');
  }

  function clockLabel(date) {
    return new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function dayKey(date) {
    var d = new Date(date);
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function daysBetween(a, b) {
    var d1 = new Date(a);
    var d2 = new Date(b);
    d1.setHours(0, 0, 0, 0);
    d2.setHours(0, 0, 0, 0);
    return Math.round((d2 - d1) / DAY_MS);
  }

  function plural(n, one, many) {
    return n === 1 ? one : (many || one + 's');
  }

  /* ---------- lookups ---------- */

  function serviceById(state, id) {
    var list = (state && state.services) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function clientById(state, id) {
    var list = (state && state.clients) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function entryDuration(state, entry) {
    var svc = serviceById(state, entry.serviceId);
    return svc ? Number(svc.minutes) || 30 : 30;
  }

  function entryPrice(state, entry) {
    var svc = serviceById(state, entry.serviceId);
    return svc ? Number(svc.price) || 0 : 0;
  }

  function entryLabel(state, entry) {
    if (entry && entry.clientId) {
      var c = clientById(state, entry.clientId);
      if (c) return c.name;
    }
    return (entry && entry.name) || 'Walk-in';
  }

  /* ---------- chairs ---------- */

  function chairs(state) {
    var list = state && state.chairs;
    if (Array.isArray(list) && list.length) return list;
    return [{ id: 'chair_1', name: 'Chair 1' }];
  }

  function chairById(state, chairId) {
    var list = chairs(state);
    for (var i = 0; i < list.length; i++) if (list[i].id === chairId) return list[i];
    return null;
  }

  function chairName(state, chairId) {
    var chair = chairById(state, chairId);
    return chair ? chair.name : chairs(state)[0].name;
  }

  /* ---------- queue ---------- */

  function sortByOrder(list) {
    return list.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  }

  function queueByStatus(state, status) {
    var out = [];
    var q = (state && state.queue) || [];
    for (var i = 0; i < q.length; i++) if (q[i].status === status) out.push(q[i]);
    return sortByOrder(out);
  }

  /** The entry currently in a given chair. */
  function chairFor(state, chairId) {
    var inChair = queueByStatus(state, 'chair');
    for (var i = 0; i < inChair.length; i++) {
      if (!chairId || inChair[i].chairId === chairId) return inChair[i];
    }
    return null;
  }

  /** Everyone waiting, optionally for one chair only. */
  function waitingIn(state, chairId) {
    var all = queueByStatus(state, 'waiting');
    if (!chairId) return all;
    return all.filter(function (entry) { return entry.chairId === chairId; });
  }

  function waiting(state) {
    return queueByStatus(state, 'waiting');
  }

  function chairRemaining(state, chairId, now) {
    var current = chairFor(state, chairId);
    if (!current) return 0;
    var started = current.startedAt || current.addedAt;
    var elapsed = ((now || Date.now()) - new Date(started).getTime()) / 60000;
    return Math.max(0, entryDuration(state, current) - elapsed);
  }

  /** Minutes until this waiting entry would sit down, within its own chair. */
  function estimateWait(state, entryId, now) {
    now = now || Date.now();
    var all = waiting(state);
    var entry = null;
    for (var i = 0; i < all.length; i++) if (all[i].id === entryId) entry = all[i];
    if (!entry) return 0;

    var base = chairRemaining(state, entry.chairId, now);
    var line = waitingIn(state, entry.chairId);
    for (var k = 0; k < line.length; k++) {
      if (line[k].id === entryId) return Math.round(base);
      base += entryDuration(state, line[k]);
    }
    return Math.round(base);
  }

  /** How long until this chair's line is empty. */
  function chairDrain(state, chairId, now) {
    now = now || Date.now();
    var total = chairRemaining(state, chairId, now);
    var line = waitingIn(state, chairId);
    for (var i = 0; i < line.length; i++) total += entryDuration(state, line[i]);
    return Math.round(total);
  }

  /** The busiest chair sets the shop's quoted wait. */
  function shopDrain(state, now) {
    var list = chairs(state);
    var worst = 0;
    for (var i = 0; i < list.length; i++) {
      worst = Math.max(worst, chairDrain(state, list[i].id, now));
    }
    return worst;
  }

  /** Where a new walk-in should sit: the chair that frees up first. */
  function bestChair(state, now) {
    var list = chairs(state);
    var best = list[0].id;
    var bestDrain = Infinity;
    for (var i = 0; i < list.length; i++) {
      var drain = chairDrain(state, list[i].id, now);
      if (drain < bestDrain) { bestDrain = drain; best = list[i].id; }
    }
    return best;
  }

  function queuePosition(state, entryId) {
    var all = waiting(state);
    var entry = null;
    for (var i = 0; i < all.length; i++) if (all[i].id === entryId) entry = all[i];
    if (!entry) return 0;
    var line = waitingIn(state, entry.chairId);
    for (var k = 0; k < line.length; k++) if (line[k].id === entryId) return k + 1;
    return 0;
  }

  /* ---------- ledger ---------- */

  function visitsForDay(state, day) {
    var out = [];
    var visits = (state && state.visits) || [];
    for (var i = 0; i < visits.length; i++) {
      if (dayKey(visits[i].doneAt || visits[i].startedAt) === day) out.push(visits[i]);
    }
    out.sort(function (a, b) { return new Date(b.doneAt) - new Date(a.doneAt); });
    return out;
  }

  function ledger(state, day) {
    var visits = visitsForDay(state, day);
    var totals = {
      cuts: visits.length, revenue: 0, tips: 0, total: 0, chairMinutes: 0,
      cash: 0, card: 0, transfer: 0, waits: [], byChair: {}
    };
    for (var i = 0; i < visits.length; i++) {
      var v = visits[i];
      var price = Number(v.price) || 0;
      var tip = Number(v.tip) || 0;
      totals.revenue += price;
      totals.tips += tip;
      totals.total += price + tip;
      totals.chairMinutes += Number(v.minutes) || 0;
      var method = v.payment || 'cash';
      if (totals[method] === undefined) totals[method] = 0;
      totals[method] += price + tip;
      if (typeof v.waitMinutes === 'number') totals.waits.push(v.waitMinutes);

      var chairId = v.chairId || chairs(state)[0].id;
      if (!totals.byChair[chairId]) totals.byChair[chairId] = { cuts: 0, total: 0, tips: 0 };
      totals.byChair[chairId].cuts += 1;
      totals.byChair[chairId].total += price + tip;
      totals.byChair[chairId].tips += tip;
    }
    totals.avgTicket = visits.length ? totals.total / visits.length : 0;
    totals.avgWait = totals.waits.length
      ? totals.waits.reduce(function (a, b) { return a + b; }, 0) / totals.waits.length
      : 0;
    var open = Number(state.settings && state.settings.openHours) || 8;
    var capacity = open * 60 * chairs(state).length;
    totals.utilisation = capacity > 0 ? Math.min(1, totals.chairMinutes / capacity) : 0;
    totals.visits = visits;
    return totals;
  }

  /* ---------- clients ---------- */

  function clientStats(state, clientId) {
    var visits = [];
    var all = (state && state.visits) || [];
    for (var i = 0; i < all.length; i++) if (all[i].clientId === clientId) visits.push(all[i]);
    visits.sort(function (a, b) { return new Date(b.doneAt) - new Date(a.doneAt); });
    var spend = 0;
    for (var k = 0; k < visits.length; k++) spend += (Number(visits[k].price) || 0) + (Number(visits[k].tip) || 0);
    var last = visits.length ? visits[0].doneAt : null;
    var client = clientById(state, clientId);
    var cadence = client && client.cadenceDays ? client.cadenceDays : 21;
    var since = last ? daysBetween(last, Date.now()) : null;
    return {
      visits: visits,
      count: visits.length,
      spend: spend,
      lastVisit: last,
      daysSince: since,
      dueIn: since === null ? null : cadence - since,
      isDue: since !== null && since >= cadence,
      cadence: cadence
    };
  }

  function dueClients(state) {
    var out = [];
    var clients = (state && state.clients) || [];
    for (var i = 0; i < clients.length; i++) {
      var s = clientStats(state, clients[i].id);
      if (s.isDue) out.push({ client: clients[i], stats: s });
    }
    out.sort(function (a, b) { return b.stats.daysSince - a.stats.daysSince; });
    return out;
  }

  /* ---------- cut profile ---------- */

  function normaliseProfile(profile) {
    var p = profile || {};
    function guard(v, fallback) {
      var n = parseFloat(v);
      if (!isFinite(n) || n < 0) return fallback;
      return n > 8 ? 8 : n;
    }
    return {
      sides: guard(p.sides, 1),
      top: guard(p.top, 4),
      nape: guard(p.nape, 0.5),
      fade: p.fade || 'mid',
      beard: p.beard || 'none',
      lineup: p.lineup !== false,
      part: p.part || 'none',
      notes: p.notes || ''
    };
  }

  function guardLabel(g) {
    if (g === 0) return 'skin';
    if (g === 0.5) return '0.5';
    return String(g);
  }

  function summaryLine(profile) {
    var p = normaliseProfile(profile);
    var bits = [];
    if (p.fade && p.fade !== 'none') bits.push(p.fade + ' fade');
    bits.push('#' + guardLabel(p.sides) + ' sides');
    bits.push('#' + guardLabel(p.top) + ' top');
    if (p.beard && p.beard !== 'none') bits.push(p.beard + ' beard');
    if (p.lineup) bits.push('lineup');
    if (p.part !== 'none') bits.push(p.part + ' part');
    return bits.join(' \u00b7 ');
  }

  /** Brass intensity rises as the guard gets shorter — more clipper work, stronger mark. */
  function zoneFill(guard) {
    var g = Math.max(0, Math.min(8, Number(guard) || 0));
    var alpha = 0.12 + 0.58 * (1 - g / 8);
    return 'rgba(201,162,74,' + alpha.toFixed(3) + ')';
  }

  var HEAD_PATH =
    'M100 14 C152 14 180 52 180 100 C180 130 170 156 152 178 ' +
    'C137 197 120 209 100 209 C80 209 63 197 48 178 ' +
    'C30 156 20 130 20 100 C20 52 48 14 100 14 Z';

  /**
   * A side-spec diagram of the cut: three guarded zones, fade height,
   * lineup edge and beard, drawn as an SVG string.
   */
  function cutBlueprint(profile, options) {
    var p = normaliseProfile(profile);
    var opts = options || {};
    var id = opts.id || uid('bp');
    var W = 200, H = 230;
    var topEdge = 86;
    var sideEdge = 162;
    var fadeY = { none: sideEdge, skin: 106, high: 122, mid: 140, low: 156 }[p.fade] || 140;

    var svg = [];
    svg.push('<svg class="blueprint" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Cut blueprint: ' +
      escapeAttr(summaryLine(p)) + '">');
    svg.push('<defs>');
    svg.push('<clipPath id="' + id + '-head"><path d="' + HEAD_PATH + '"/></clipPath>');
    svg.push('<linearGradient id="' + id + '-fade" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="rgba(201,162,74,' + (0.05 + 0.55 * (1 - p.sides / 8)).toFixed(3) + ')"/>' +
      '<stop offset="1" stop-color="rgba(201,162,74,0.02)"/></linearGradient>');
    svg.push('</defs>');

    svg.push('<g clip-path="url(#' + id + '-head)">');
    svg.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#15181e"/>');

    svg.push('<rect x="0" y="0" width="' + W + '" height="' + topEdge + '" fill="' + zoneFill(p.top) + '"/>');
    svg.push('<rect x="0" y="' + topEdge + '" width="' + W + '" height="' + (sideEdge - topEdge) + '" fill="' + zoneFill(p.sides) + '"/>');
    svg.push('<rect x="0" y="' + sideEdge + '" width="' + W + '" height="' + (H - sideEdge) + '" fill="' + zoneFill(p.nape) + '"/>');

    if (p.fade !== 'none') {
      svg.push('<rect x="0" y="' + fadeY + '" width="' + W + '" height="' + (sideEdge - fadeY) + '" fill="url(#' + id + '-fade)"/>');
      svg.push('<line x1="18" y1="' + fadeY + '" x2="182" y2="' + fadeY + '" stroke="rgba(232,225,210,0.55)" stroke-width="1" stroke-dasharray="3 4"/>');
    }

    svg.push('<line x1="0" y1="' + topEdge + '" x2="' + W + '" y2="' + topEdge + '" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>');
    svg.push('<line x1="0" y1="' + sideEdge + '" x2="' + W + '" y2="' + sideEdge + '" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>');
    svg.push('</g>');

    svg.push('<path d="' + HEAD_PATH + '" fill="none" stroke="rgba(232,225,210,0.85)" stroke-width="1.6"/>');

    if (p.lineup) {
      svg.push('<path d="M42 96 C56 74 76 62 100 62 C124 62 144 74 158 96" fill="none" stroke="#c9a24a" stroke-width="1.8" opacity="0.9"/>');
    }
    if (p.part !== 'none') {
      var partX = p.part === 'left' ? 74 : p.part === 'right' ? 126 : 100;
      svg.push('<line x1="' + partX + '" y1="30" x2="' + partX + '" y2="72" stroke="rgba(232,225,210,0.5)" stroke-width="1.4" stroke-dasharray="5 3"/>');
    }
    if (p.beard !== 'none') {
      var strength = p.beard === 'full' ? 0.5 : p.beard === 'shape' ? 0.34 : 0.2;
      svg.push('<path d="M46 150 C54 190 74 212 100 212 C126 212 146 190 154 150 C140 176 122 188 100 188 C78 188 60 176 46 150 Z" fill="rgba(201,162,74,' + strength + ')"/>');
    }

    function label(y, name, guard) {
      return '<text x="100" y="' + (y - 8) + '" text-anchor="middle" font-family="ui-monospace,monospace" font-size="9" letter-spacing="1.6" fill="rgba(232,225,210,0.55)">' + name + '</text>' +
        '<text x="100" y="' + (y + 12) + '" text-anchor="middle" font-family="ui-monospace,monospace" font-size="17" font-weight="600" fill="#f4efe6">#' + guardLabel(guard) + '</text>';
    }
    svg.push(label(48, 'TOP', p.top));
    svg.push(label(122, 'SIDES', p.sides));
    svg.push(label(190, 'NAPE', p.nape));

    svg.push('</svg>');
    return svg.join('');
  }

  function escapeAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- validation ---------- */

  function cleanText(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 80);
  }

  function positiveNumber(value, fallback) {
    var n = parseFloat(value);
    if (!isFinite(n) || n < 0) return fallback;
    return n;
  }

  var api = {
    GUARDS: GUARDS,
    uid: uid,
    money: money,
    minutesLabel: minutesLabel,
    clockLabel: clockLabel,
    dayKey: dayKey,
    daysBetween: daysBetween,
    plural: plural,
    serviceById: serviceById,
    clientById: clientById,
    entryDuration: entryDuration,
    entryPrice: entryPrice,
    entryLabel: entryLabel,
    chairs: chairs,
    chairById: chairById,
    chairName: chairName,
    queueByStatus: queueByStatus,
    chairFor: chairFor,
    waiting: waiting,
    waitingIn: waitingIn,
    chairRemaining: chairRemaining,
    estimateWait: estimateWait,
    chairDrain: chairDrain,
    shopDrain: shopDrain,
    bestChair: bestChair,
    queuePosition: queuePosition,
    visitsForDay: visitsForDay,
    ledger: ledger,
    clientStats: clientStats,
    dueClients: dueClients,
    normaliseProfile: normaliseProfile,
    guardLabel: guardLabel,
    summaryLine: summaryLine,
    cutBlueprint: cutBlueprint,
    cleanText: cleanText,
    positiveNumber: positiveNumber
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ChairsideLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
