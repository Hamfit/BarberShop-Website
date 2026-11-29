/* Chairside — app shell, routing and views.
 * Vanilla ES2017. No framework, no build step, no network calls.
 */
(function () {
  'use strict';

  var L = window.ChairsideLogic;
  var S = window.ChairsideStore;

  var state = S.load();
  var route = { name: 'queue', id: null };
  var sheet = null;
  var toastTimer = null;
  var checkinTicket = null;
  var checkinTimer = null;

  /* ---------------- utilities ---------------- */

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(n) { return L.money(n, state.settings.currency); }

  /* ---------------- presentation helpers ---------------- */

  var CHAIR_PHOTOS = ['assets/barber-tunde.jpg', 'assets/barber-segun.jpg'];

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/);
    var first = parts[0] ? parts[0].charAt(0) : '\u00b7';
    var last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
    return (first + last).toUpperCase();
  }

  function tone(name) {
    var s = String(name || '');
    var sum = 0;
    for (var i = 0; i < s.length; i++) sum += s.charCodeAt(i);
    return sum % 5;
  }

  function chairPhoto(index) {
    return CHAIR_PHOTOS[index % CHAIR_PHOTOS.length];
  }

  function greeting() {
    var h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  /** Number spans that count up when a view is painted. */
  function countSpan(value, kind) {
    var n = Number(value) || 0;
    var text = kind === 'money' ? money(n) : kind === 'pct' ? Math.round(n) + '%' : String(Math.round(n));
    return '<span data-count="' + n + '" data-kind="' + (kind || 'int') + '">' + text + '</span>';
  }

  function queueHero(now) {
    var chairList = L.chairs(state);
    var waiting = L.waiting(state).length;
    var data = L.ledger(state, L.dayKey(now));
    var who = state.settings.barberName ? greeting() + ', ' + state.settings.barberName : state.settings.shopName;
    var line = waiting
      ? waiting + ' ' + L.plural(waiting, 'client') + ' waiting \u00b7 the queue clears in ' + L.minutesLabel(L.shopDrain(state, now))
      : 'The queue is clear. Add a walk-in, or let the door kiosk take them.';

    return '<section class="hero">' +
              '<img class="hero__img" src="assets/hero-shop.jpg" alt="" fetchpriority="high">' +
      '<div class="hero__scrim"></div>' +
      '<div class="hero__actions">' +
        '<a class="hero__chip" href="#/display">Customer display</a>' +
        '<a class="hero__chip" href="#/checkin">Door kiosk</a>' +
      '</div>' +
      '<div class="hero__body">' +
        '<p class="hero__kicker"><i class="pulse"></i>' + esc(chairList.length + ' ' + L.plural(chairList.length, 'station') + ' \u00b7 open now') + '</p>' +
        '<h1 class="hero__title">' + esc(who) + '</h1>' +
        '<p class="hero__sub">' + esc(line) + '</p>' +
        '<div class="hero__stats">' +
          '<div class="hero__stat"><span class="hero__stat-value">' + countSpan(data.total, 'money') + '</span><span class="hero__stat-label">taken today</span></div>' +
          '<div class="hero__stat"><span class="hero__stat-value">' + countSpan(data.cuts, 'int') + '</span><span class="hero__stat-label">cuts</span></div>' +
          '<div class="hero__stat"><span class="hero__stat-value">' + countSpan(waiting, 'int') + '</span><span class="hero__stat-label">waiting</span></div>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function save() { S.save(state); }

  function toast(message) {
    var el = $('#toast');
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 2600);
  }

  function serviceName(id) {
    var svc = L.serviceById(state, id);
    return svc ? svc.name : 'Service';
  }

  /* ---------------- directory helpers ---------------- */

  var SERVICE_IMAGES = (S && S.SERVICE_IMAGES) || [];
  var VENDOR_COVERS = (S && S.VENDOR_COVERS) || [];
  var PIN_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/></svg>';

  function serviceImage(svc) {
    return (svc && svc.image) || 'assets/services/haircut.jpg';
  }

  function validServiceImage(src) {
    for (var i = 0; i < SERVICE_IMAGES.length; i++) {
      if (SERVICE_IMAGES[i].src === src) return true;
    }
    return false;
  }

  /** The current shop, in the same shape as a directory listing. */
  function ownVendor() {
    var profile = state.vendor || {};
    return {
      id: 'self',
      name: state.settings.shopName,
      area: profile.area || '',
      address: profile.address || '',
      about: profile.about || '',
      cover: profile.cover || 'assets/hero-shop.jpg',
      phone: state.settings.phone || '',
      published: !!profile.published,
      own: true,
      services: state.services
    };
  }

  function vendorById(id) {
    if (!id || id === 'self') return ownVendor();
    for (var i = 0; i < state.vendors.length; i++) {
      if (state.vendors[i].id === id) return state.vendors[i];
    }
    return null;
  }

  /** Published listings: the shop itself first, then other salons. */
  function marketplaceVendors() {
    var list = [];
    if (state.vendor && state.vendor.published) list.push(ownVendor());
    for (var i = 0; i < state.vendors.length; i++) {
      if (state.vendors[i].published) list.push(state.vendors[i]);
    }
    return list;
  }

  function startingPrice(services) {
    var low = null;
    for (var i = 0; i < services.length; i++) {
      var price = Number(services[i].price) || 0;
      if (low === null || price < low) low = price;
    }
    return low;
  }

  /** One service, photo first, used on both the booking page and a salon page. */
  function serviceCard(svc) {
    return '<article class="svc-card">' +
      '<img class="svc-card__img" src="' + esc(serviceImage(svc)) + '" alt="" loading="lazy">' +
      '<div class="svc-card__body">' +
        '<span>' + esc(svc.minutes) + ' min</span>' +
        '<strong>' + esc(svc.name) + '</strong>' +
        '<b>' + money(svc.price) + '</b>' +
      '</div>' +
    '</article>';
  }

  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function parseHash() {
    var raw = (location.hash || '#/queue').replace(/^#\/?/, '');
    var bits = raw.split('/').filter(Boolean);
    if (!bits.length) return { name: 'queue', id: null };
    return { name: bits[0], id: bits[1] || null };
  }

  /** Absolute URL of the app, without the hash, for QR codes and sharing. */
  function appUrl() {
    if (location.protocol === 'file:') return '';
    return location.origin + location.pathname.replace(/index\.html$/, '');
  }

  /* ---------------- mutations ---------------- */

  function nextOrder() {
    var max = -1;
    state.queue.forEach(function (q) { if (q.order > max) max = q.order; });
    return max + 1;
  }

  function enqueue(entry) {
    state.queue.push(Object.assign({
      id: L.uid('q'),
      name: '',
      clientId: null,
      serviceId: state.services[0] ? state.services[0].id : null,
      chairId: L.bestChair(state),
      status: 'waiting',
      order: nextOrder(),
      addedAt: new Date().toISOString(),
      startedAt: null
    }, entry));
    save();
  }

  function entryById(id) {
    var found = null;
    state.queue.forEach(function (q) { if (q.id === id) found = q; });
    return found;
  }

  function startEntry(id) {
    var entry = entryById(id);
    if (!entry) return;
    var occupant = L.chairFor(state, entry.chairId);
    if (occupant && occupant.id !== id) {
      toast(L.chairName(state, entry.chairId) + ' is still busy.');
      return;
    }
    entry.status = 'chair';
    entry.startedAt = new Date().toISOString();
    save();
    render();
  }

  function completeEntry(id, payload) {
    var entry = entryById(id);
    if (!entry) return;

    var startedAt = entry.startedAt || new Date().toISOString();
    var doneAt = new Date().toISOString();
    var minutes = Math.max(1, Math.round((new Date(doneAt) - new Date(startedAt)) / 60000));
    var client = entry.clientId ? L.clientById(state, entry.clientId) : null;
    var label = L.entryLabel(state, entry);

    state.visits.push({
      id: L.uid('v'),
      clientId: entry.clientId,
      name: label,
      serviceId: entry.serviceId,
      serviceName: serviceName(entry.serviceId),
      chairId: entry.chairId,
      price: payload.price,
      tip: payload.tip,
      payment: payload.payment,
      minutes: minutes,
      waitMinutes: Math.max(0, Math.round((new Date(startedAt) - new Date(entry.addedAt)) / 60000)),
      startedAt: startedAt,
      doneAt: doneAt,
      profile: client && client.profile ? client.profile : null
    });

    state.queue = state.queue.filter(function (q) { return q.id !== id; });
    save();
    closeSheet();
    render();
    toast(label + ' done \u2014 ' + money(payload.price + payload.tip));
    celebrate();
  }

  function dropEntry(id, status) {
    state.queue = state.queue.filter(function (q) { return q.id !== id; });
    save();
    render();
    if (status === 'noshow') toast('Marked as no-show.');
  }

  function moveEntry(id, direction) {
    var entry = entryById(id);
    if (!entry) return;
    var list = L.waitingIn(state, entry.chairId);
    var index = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) index = i;
    var swap = index + direction;
    if (index < 0 || swap < 0 || swap >= list.length) return;
    var a = list[index].order;
    list[index].order = list[swap].order;
    list[swap].order = a;
    save();
    render();
  }

  /* ---------------- sheets ---------------- */

  function openSheet(html) {
    sheet = html;
    $('#sheet').innerHTML = html;
    $('#sheet').classList.add('is-open');
    document.body.classList.add('has-sheet');
    var focusable = $('#sheet input, #sheet select, #sheet textarea');
    if (focusable) focusable.focus();
  }

  function closeSheet() {
    sheet = null;
    $('#sheet').innerHTML = '';
    $('#sheet').classList.remove('is-open');
    document.body.classList.remove('has-sheet');
  }

  function settleSheet(id) {
    var entry = entryById(id);
    if (!entry) return;
    var price = L.entryPrice(state, entry);
    var label = L.entryLabel(state, entry);

    openSheet(
      '<form class="sheet__card" data-form="settle" data-id="' + esc(id) + '">' +
        '<div class="sheet__head">' +
          '<div><p class="label">Finish cut \u00b7 ' + esc(L.chairName(state, entry.chairId)) + '</p><h2>' + esc(label) + '</h2></div>' +
          '<button type="button" class="icon" data-action="sheet-close" aria-label="Close">&times;</button>' +
        '</div>' +
        '<p class="muted">' + esc(serviceName(entry.serviceId)) + ' \u00b7 on the floor ' +
          L.minutesLabel((Date.now() - new Date(entry.startedAt || Date.now())) / 60000) + '</p>' +
        '<div class="field"><label for="s-price">Price</label>' +
          '<input id="s-price" name="price" type="number" min="0" step="50" value="' + price + '" required></div>' +
        '<div class="field"><label>Tip</label>' +
          '<div class="chips">' +
            '<button type="button" class="chip" data-tip="0">No tip</button>' +
            '<button type="button" class="chip" data-tip="10">10%</button>' +
            '<button type="button" class="chip" data-tip="15">15%</button>' +
            '<button type="button" class="chip" data-tip="20">20%</button>' +
          '</div>' +
          '<input id="s-tip" name="tip" type="number" min="0" step="50" value="0"></div>' +
        '<div class="settle-total"><span class="label">Total</span><strong id="s-total">' + money(price) + '</strong></div>' +
        '<div class="field"><label>Paid with</label>' +
          '<select name="payment">' +
            '<option value="cash">Cash</option>' +
            '<option value="card">Card</option>' +
            '<option value="transfer">Transfer</option>' +
          '</select></div>' +
        '<button class="btn btn--primary btn--wide">Complete cut</button>' +
      '</form>'
    );
  }

  function clientSheet(client) {
    var c = client || { name: '', phone: '', notes: '', cadenceDays: 21 };
    var isNew = !client;
    openSheet(
      '<form class="sheet__card" data-form="client-save" data-id="' + esc(client ? client.id : '') + '">' +
        '<div class="sheet__head">' +
          '<h2>' + (isNew ? 'New client' : 'Edit client') + '</h2>' +
          '<button type="button" class="icon" data-action="sheet-close" aria-label="Close">&times;</button>' +
        '</div>' +
        '<div class="field"><label for="c-name">Name</label>' +
          '<input id="c-name" name="name" value="' + esc(c.name) + '" required maxlength="60"></div>' +
        '<div class="field"><label for="c-phone">Phone</label>' +
          '<input id="c-phone" name="phone" value="' + esc(c.phone || '') + '" inputmode="tel" maxlength="30"></div>' +
        '<div class="field"><label for="c-cadence">Cut every (days)</label>' +
          '<input id="c-cadence" name="cadenceDays" type="number" min="7" max="120" value="' + (c.cadenceDays || 21) + '"></div>' +
        '<div class="field"><label for="c-notes">Notes</label>' +
          '<textarea id="c-notes" name="notes" rows="3" maxlength="400">' + esc(c.notes || '') + '</textarea></div>' +
        '<button class="btn btn--primary btn--wide">' + (isNew ? 'Add client' : 'Save client') + '</button>' +
      '</form>'
    );
  }

  function profileSheet(clientId) {
    var client = L.clientById(state, clientId);
    if (!client) return;
    var p = L.normaliseProfile(client.profile);

    function guardSelect(name, value) {
      return '<select name="' + name + '">' + L.GUARDS.map(function (g) {
        return '<option value="' + g + '"' + (g === value ? ' selected' : '') + '>#' + L.guardLabel(g) + '</option>';
      }).join('') + '</select>';
    }

    openSheet(
      '<form class="sheet__card sheet__card--wide" data-form="profile-save" data-id="' + esc(clientId) + '">' +
        '<div class="sheet__head">' +
          '<div><p class="label">Cut blueprint</p><h2>' + esc(client.name) + '</h2></div>' +
          '<button type="button" class="icon" data-action="sheet-close" aria-label="Close">&times;</button>' +
        '</div>' +
        '<div class="blueprint-wrap" id="bp-preview">' + L.cutBlueprint(p, { id: 'bp-live' }) + '</div>' +
        '<div class="grid-2">' +
          '<div class="field"><label>Sides</label>' + guardSelect('sides', p.sides) + '</div>' +
          '<div class="field"><label>Top</label>' + guardSelect('top', p.top) + '</div>' +
          '<div class="field"><label>Nape</label>' + guardSelect('nape', p.nape) + '</div>' +
          '<div class="field"><label>Fade</label><select name="fade">' +
            ['none', 'low', 'mid', 'high', 'skin'].map(function (f) {
              return '<option value="' + f + '"' + (p.fade === f ? ' selected' : '') + '>' + f + '</option>';
            }).join('') + '</select></div>' +
          '<div class="field"><label>Beard</label><select name="beard">' +
            ['none', 'trim', 'shape', 'full'].map(function (b) {
              return '<option value="' + b + '"' + (p.beard === b ? ' selected' : '') + '>' + b + '</option>';
            }).join('') + '</select></div>' +
          '<div class="field"><label>Part</label><select name="part">' +
            ['none', 'left', 'middle', 'right'].map(function (v) {
              return '<option value="' + v + '"' + (p.part === v ? ' selected' : '') + '>' + v + '</option>';
            }).join('') + '</select></div>' +
        '</div>' +
        '<label class="check"><input type="checkbox" name="lineup"' + (p.lineup ? ' checked' : '') + '> Line up the edge</label>' +
        '<div class="field"><label for="p-notes">Barber notes</label>' +
          '<textarea id="p-notes" name="notes" rows="2" maxlength="300">' + esc(p.notes) + '</textarea></div>' +
        '<button class="btn btn--primary btn--wide">Save blueprint</button>' +
      '</form>'
    );
  }

  /* ---------------- views: queue ---------------- */

  function queueItem(entry, index, total, now) {
    var wait = L.estimateWait(state, entry.id, now);
    var client = entry.clientId ? L.clientById(state, entry.clientId) : null;
    var quick = client && client.profile ? L.summaryLine(client.profile) : '';
    var label = L.entryLabel(state, entry);
    return '<li class="queue__item" draggable="true" data-queue-id="' + esc(entry.id) + '">' +
      '<span class="queue__grip" aria-hidden="true">\u22ee\u22ee</span>' +
      '<span class="queue__avatar" data-tone="' + tone(label) + '">' + esc(initials(label)) + '</span>' +
      '<div class="queue__who">' +
        '<strong>' + esc(label) + '</strong>' +
        '<span>' + esc(serviceName(entry.serviceId)) + ' \u00b7 ' + L.minutesLabel(wait) + ' wait' +
          (quick ? ' \u00b7 <em>' + esc(quick) + '</em>' : '') + '</span>' +
      '</div>' +
      '<div class="queue__actions">' +
        '<button class="icon" data-action="queue-up" data-id="' + esc(entry.id) + '" aria-label="Move up"' + (index === 0 ? ' disabled' : '') + '>&uarr;</button>' +
        '<button class="icon" data-action="queue-down" data-id="' + esc(entry.id) + '" aria-label="Move down"' + (index === total - 1 ? ' disabled' : '') + '>&darr;</button>' +
        '<button class="btn btn--small" data-action="queue-start" data-id="' + esc(entry.id) + '">Start</button>' +
      '</div>' +
    '</li>';
  }

  function chairCard(chair, index, now) {
    var current = L.chairFor(state, chair.id);
    var line = L.waitingIn(state, chair.id);
    var drain = L.chairDrain(state, chair.id, now);

    var head =
      '<div class="chair-card__head">' +
        '<img class="chair-card__face" src="' + chairPhoto(index) + '" alt="" loading="lazy" width="42" height="42">' +
        '<div class="chair-card__id">' +
          '<span class="chair-card__name">' + esc(chair.name) + '</span>' +
          '<span class="chair-card__meta">' + (current ? 'cutting' : 'open') +
            (line.length ? ' \u00b7 ' + line.length + ' waiting \u00b7 ' + L.minutesLabel(drain) + ' to clear' : ' \u00b7 nobody waiting') +
          '</span>' +
        '</div>' +
        '<span class="pill ' + (current ? 'pill--busy' : 'pill--open') + '">' + (current ? 'cutting' : 'open') + '</span>' +
      '</div>';

    var body;
    if (current) {
      var elapsed = Math.max(0, (now - new Date(current.startedAt || current.addedAt).getTime()) / 60000);
      var duration = L.entryDuration(state, current);
      var pct = Math.min(100, (elapsed / duration) * 100);
      var over = elapsed > duration;
      var client = current.clientId ? L.clientById(state, current.clientId) : null;
      var circumference = 2 * Math.PI * 34;
      body =
        '<div class="now">' +
          '<div class="now__info">' +
            '<div class="now__name">' + esc(L.entryLabel(state, current)) + '</div>' +
            '<div class="now__meta">' + esc(serviceName(current.serviceId)) + ' \u00b7 ' + money(L.entryPrice(state, current)) +
              ' \u00b7 <span class="amber">' + L.minutesLabel(elapsed) + ' in</span>' + (over ? ' \u00b7 over' : '') + '</div>' +
            '<div class="progress' + (over ? ' progress--over' : '') + '">' +
              '<span data-progress="' + esc(chair.id) + '" style="width:' + pct.toFixed(1) + '%"></span></div>' +
            '<div class="chair-card__foot">' +
              '<button class="btn btn--primary" data-action="queue-done" data-id="' + esc(current.id) + '">Complete cut</button>' +
              '<button class="btn btn--small" data-action="queue-noshow" data-id="' + esc(current.id) + '">No-show</button>' +
              '<button class="btn btn--small btn--ghost" data-action="queue-remove" data-id="' + esc(current.id) + '">Remove</button>' +
            '</div>' +
          '</div>' +
          '<div class="ring' + (over ? ' ring--over' : '') + '" data-ring="' + esc(chair.id) + '">' +
            '<svg viewBox="0 0 84 84" aria-hidden="true">' +
              '<circle class="ring__track" cx="42" cy="42" r="34"/>' +
              '<circle class="ring__fill" cx="42" cy="42" r="34" stroke-dasharray="' + circumference.toFixed(2) +
                '" stroke-dashoffset="' + (circumference * (1 - pct / 100)).toFixed(2) + '"/>' +
            '</svg>' +
            '<span class="ring__label"><b data-ring-mins>' + Math.round(elapsed) + 'm</b>' +
              '<small data-ring-cap>' + (over ? 'over' : 'cutting') + '</small></span>' +
          '</div>' +
        '</div>' +
        (client && client.profile
          ? '<div class="now__blueprint">' + L.cutBlueprint(client.profile, { id: 'bp-' + chair.id }) +
            '<p class="blueprint-caption">' + esc(L.summaryLine(client.profile)) + '</p></div>'
          : '');
    } else {
      body =
        '<div class="empty">' +
          '<p class="empty__title">Station is open</p>' +
          '<p class="muted">' + (line.length ? 'Call ' + esc(L.entryLabel(state, line[0])) + ' in when you are ready.' : 'Nobody waiting \u2014 add a walk-in above.') + '</p>' +
          (line.length
            ? '<button class="btn btn--primary" data-action="queue-start" data-id="' + esc(line[0].id) + '">Start ' + esc(L.entryLabel(state, line[0])) + '</button>'
            : '') +
        '</div>';
    }

    var listHtml = line.length
      ? '<div class="divider"></div>' +
        '<div class="queue-head"><span class="label">Waiting</span><span class="label">' + line.length + ' in line</span></div>' +
        '<ol class="queue">' + line.map(function (entry, i) {
          return queueItem(entry, i, line.length, now);
        }).join('') + '</ol>'
      : '';

    return '<section class="chair-card' + (current ? ' chair-card--busy' : '') + '">' +
      head +
      '<div class="chair-card__body">' + body + listHtml + '</div>' +
    '</section>';
  }

  function viewQueue() {
    var now = Date.now();
    var chairList = L.chairs(state);
    var totalWaiting = L.waiting(state).length;
    var chairOptions = chairList.length > 1
      ? '<label class="quickadd__field"><span>Station</span>' +
        '<select name="chairId"><option value="">Any station</option>' +
        chairList.map(function (c) {
          return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
        }).join('') + '</select></label>'
      : '';

    return '' +
      '<div class="stack">' +
        queueHero(now) +
        '<form class="quickadd" data-form="queue-add">' +
          '<div class="quickadd__row' + (chairOptions ? ' quickadd__row--3' : '') + '">' +
            '<label class="quickadd__field"><span>Walk-in</span>' +
              '<input name="name" placeholder="Name, or &ldquo;red cap&rdquo;" list="client-list" autocomplete="off" maxlength="60" required></label>' +
            '<label class="quickadd__field"><span>Service</span>' +
              '<select name="serviceId">' +
                state.services.map(function (s) {
                  return '<option value="' + esc(s.id) + '">' + esc(s.name) + ' \u00b7 ' + s.minutes + 'm</option>';
                }).join('') +
              '</select></label>' +
            chairOptions +
            '<button class="btn btn--primary">Add to queue</button>' +
          '</div>' +
          '<datalist id="client-list">' + state.clients.map(function (c) {
            return '<option value="' + esc(c.name) + '"></option>';
          }).join('') + '</datalist>' +
        '</form>' +

        '<div class="panel__head panel__head--bare">' +
          '<span class="label">' + chairList.length + ' ' + L.plural(chairList.length, 'station') + '</span>' +
          '<span class="muted">' + totalWaiting + ' waiting \u00b7 clears in ' + L.minutesLabel(L.shopDrain(state, now)) + '</span>' +
        '</div>' +

        '<div class="chairs">' + chairList.map(function (chair, i) {
          return chairCard(chair, i, now);
        }).join('') + '</div>' +
      '</div>';
  }

  /* ---------------- views: clients ---------------- */

  function viewClients() {
    var query = (viewClients.query || '').toLowerCase();
    var due = L.dueClients(state);

    var clients = state.clients.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    if (query) {
      clients = clients.filter(function (c) {
        return (c.name + ' ' + (c.phone || '')).toLowerCase().indexOf(query) > -1;
      });
    }

    var rows = clients.length
      ? clients.map(function (c) {
          var stats = L.clientStats(state, c.id);
          var flag = stats.isDue
            ? '<span class="badge badge--due">due ' + Math.max(0, stats.daysSince - stats.cadence) + 'd</span>'
            : stats.lastVisit
              ? '<span class="badge">' + stats.daysSince + 'd ago</span>'
              : '<span class="badge">new</span>';
          return '<li class="client-row">' +
            '<span class="queue__avatar" data-tone="' + tone(c.name) + '">' + esc(initials(c.name)) + '</span>' +
            '<a class="client-row__main" href="#/clients/' + esc(c.id) + '">' +
              '<strong>' + esc(c.name) + '</strong>' +
              '<span>' + esc(c.profile ? L.summaryLine(c.profile) : 'No blueprint yet') + '</span>' +
            '</a>' +
            '<div class="client-row__side">' + flag +
              '<span class="muted">' + money(stats.spend) + '</span>' +
            '</div>' +
          '</li>';
        }).join('')
      : '<p class="muted pad">No clients yet. Add one, or tap a walk-in from the queue.</p>';

    return '' +
      '<div class="stack">' +
        '<div class="toolbar">' +
          '<input class="search" type="search" placeholder="Search clients" value="' + esc(viewClients.query || '') + '" data-input="client-search">' +
          '<button class="btn btn--primary" data-action="client-new">New client</button>' +
        '</div>' +
        (due.length
          ? '<section class="panel panel--accent">' +
              '<div class="panel__head"><span class="label">Due for a cut</span><span class="muted">' + due.length + ' ' + L.plural(due.length, 'client') + '</span></div>' +
              '<div class="chips">' + due.slice(0, 8).map(function (d) {
                return '<a class="chip chip--link" href="#/clients/' + esc(d.client.id) + '">' + esc(d.client.name) + ' \u00b7 ' + d.stats.daysSince + 'd</a>';
              }).join('') + '</div>' +
            '</section>'
          : '') +
        '<section class="panel"><ul class="client-list">' + rows + '</ul></section>' +
      '</div>';
  }

  function viewClient(id) {
    var client = L.clientById(state, id);
    if (!client) return '<p class="muted pad">That client no longer exists.</p>';
    var stats = L.clientStats(state, id);
    var inQueue = state.queue.some(function (q) { return q.clientId === id && (q.status === 'waiting' || q.status === 'chair'); });

    var history = stats.visits.length
      ? stats.visits.slice(0, 12).map(function (v) {
          return '<li class="visit">' +
            '<div><strong>' + esc(v.serviceName || serviceName(v.serviceId)) + '</strong>' +
            '<span>' + new Date(v.doneAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) +
            ' \u00b7 ' + v.minutes + ' min' + (v.waitMinutes != null ? ' \u00b7 waited ' + v.waitMinutes + 'm' : '') + '</span></div>' +
            '<div class="visit__amount">' + money(v.price + v.tip) + '</div>' +
          '</li>';
        }).join('')
      : '<p class="muted pad">First visit still to come.</p>';

    return '' +
      '<div class="stack">' +
        '<a class="back" href="#/clients">&larr; All clients</a>' +
        '<section class="panel">' +
          '<div class="panel__head">' +
            '<div class="client-hero">' +
              '<span class="client-hero__avatar">' + esc(initials(client.name)) + '</span>' +
              '<div><h2 class="client-name">' + esc(client.name) + '</h2>' +
              '<p class="muted">' + (client.phone ? esc(client.phone) + ' \u00b7 ' : '') + 'every ' + stats.cadence + ' days</p></div>' +
            '</div>' +
            '<div class="row row--tight">' +
              '<button class="btn btn--small" data-action="client-edit" data-id="' + esc(client.id) + '">Edit</button>' +
            '</div>' +
          '</div>' +
          '<div class="stat-row">' +
            '<div class="stat"><span class="stat__value">' + stats.count + '</span><span class="stat__label">visits</span></div>' +
            '<div class="stat"><span class="stat__value">' + money(stats.spend) + '</span><span class="stat__label">lifetime</span></div>' +
            '<div class="stat"><span class="stat__value">' + (stats.lastVisit ? stats.daysSince + 'd' : '\u2014') + '</span><span class="stat__label">since last</span></div>' +
            '<div class="stat"><span class="stat__value">' + (stats.isDue ? 'now' : (stats.dueIn != null ? stats.dueIn + 'd' : '\u2014')) + '</span><span class="stat__label">due in</span></div>' +
          '</div>' +
        '</section>' +

        '<section class="panel">' +
          '<div class="panel__head">' +
            '<span class="label">Cut blueprint</span>' +
            '<button class="btn btn--small" data-action="client-profile" data-id="' + esc(client.id) + '">' +
              (client.profile ? 'Edit' : 'Create') + '</button>' +
          '</div>' +
          (client.profile
            ? '<div class="blueprint-wrap">' + L.cutBlueprint(client.profile, { id: 'bp-client' }) + '</div>' +
              '<p class="blueprint-caption">' + esc(L.summaryLine(client.profile)) + '</p>' +
              (client.profile.notes ? '<p class="muted pad">' + esc(client.profile.notes) + '</p>' : '')
            : '<p class="muted pad">No blueprint saved. Record the guards once and every future cut is a glance, not a conversation.</p>') +
        '</section>' +

        '<section class="panel">' +
          '<div class="panel__head">' +
            '<span class="label">History</span>' +
            (inQueue
              ? '<span class="badge badge--live">in queue</span>'
              : '<button class="btn btn--small btn--primary" data-action="client-queue" data-id="' + esc(client.id) + '">Add to queue</button>') +
          '</div>' +
          '<ul class="visit-list">' + history + '</ul>' +
          (client.notes ? '<p class="muted pad">' + esc(client.notes) + '</p>' : '') +
        '</section>' +
      '</div>';
  }

  /* ---------------- views: ledger ---------------- */

  function viewLedger() {
    var today = L.dayKey(Date.now());
    var data = L.ledger(state, today);
    var chairList = L.chairs(state);

    var tiles = [
      { label: 'Cuts', value: countSpan(data.cuts, 'int') },
      { label: 'Average ticket', value: countSpan(data.avgTicket, 'money') },
      { label: 'Tips', value: countSpan(data.tips, 'money') },
      { label: 'Station use', value: countSpan(data.utilisation * 100, 'pct') }
    ];

    var methods = ['cash', 'card', 'transfer'].map(function (m) { return { key: m, value: data[m] || 0 }; });
    var methodMax = Math.max(1, methods[0].value, methods[1].value, methods[2].value);
    var methodBars = methods.map(function (m, i) {
      return '<div class="chart__col">' +
        '<div class="chart__track"><div class="chart__bar" data-tone="' + i + '" style="height:' +
          Math.max(4, Math.round((m.value / methodMax) * 96)) + 'px"></div></div>' +
        '<span class="chart__cap">' + esc(m.key) + '</span>' +
        '<span class="chart__cap" style="color:var(--paper)">' + money(m.value) + '</span>' +
      '</div>';
    }).join('');

    var chairMax = Math.max(1, chairList.reduce(function (max, c) {
      var row = data.byChair[c.id] || { total: 0 };
      return Math.max(max, row.total);
    }, 0));
    var chairBars = chairList.map(function (chair, i) {
      var row = data.byChair[chair.id] || { cuts: 0, total: 0 };
      return '<div class="chart__col">' +
        '<div class="chart__track"><div class="chart__bar" data-tone="' + (i % 3) + '" style="height:' +
          Math.max(4, Math.round((row.total / chairMax) * 88)) + 'px"></div></div>' +
        '<span class="chart__cap">' + esc(chair.name) + '</span>' +
        '<span class="chart__cap" style="color:var(--paper)">' + money(row.total) + '</span>' +
        '<span class="chart__cap" style="color:var(--faint)">' + row.cuts + ' ' + L.plural(row.cuts, 'cut') + '</span>' +
      '</div>';
    }).join('');

    var rows = data.visits.length
      ? data.visits.map(function (v) {
          return '<li class="visit">' +
            '<div><strong>' + esc(v.name) + '</strong>' +
            '<span>' + esc(v.serviceName || serviceName(v.serviceId)) + ' \u00b7 ' +
            L.clockLabel(v.doneAt) + ' \u00b7 ' + v.payment + '</span></div>' +
            '<div class="visit__amount">' + money(v.price + v.tip) + '</div>' +
          '</li>';
        }).join('')
      : '<p class="muted pad">No cuts logged yet today.</p>';

    return '' +
      '<div class="stack">' +
        '<section class="ledger-hero">' +
          '<div>' +
            '<p class="label">Today \u00b7 ' + new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) + '</p>' +
            '<div class="ledger-hero__value">' + countSpan(data.total, 'money') + '</div>' +
            '<p class="muted" style="margin:6px 0 0">' + money(data.revenue) + ' in cuts \u00b7 ' + money(data.tips) + ' in tips \u00b7 ' +
              (data.avgWait ? Math.round(data.avgWait) + 'm average wait' : 'no waits logged') + '</p>' +
          '</div>' +
          '<button class="btn btn--small" data-action="ledger-copy">Copy summary</button>' +
        '</section>' +

        '<div class="tiles">' + tiles.map(function (t) {
          return '<div class="tile"><span class="tile__value">' + t.value + '</span>' +
            '<span class="tile__label">' + t.label + '</span></div>';
        }).join('') + '</div>' +

        '<section class="panel">' +
          '<div class="panel__head"><span class="label">How they paid</span>' +
            '<span class="muted">' + data.cuts + ' ' + L.plural(data.cuts, 'cut') + ' banked</span></div>' +
          '<div class="chart">' + methodBars + '</div>' +
        '</section>' +

        '<section class="panel">' +
          '<div class="panel__head"><span class="label">By station</span>' +
            '<span class="muted">' + Math.round(data.utilisation * 100) + '% of open hours on the floor</span></div>' +
          '<div class="chart">' + chairBars + '</div>' +
        '</section>' +

        '<section class="panel">' +
          '<div class="panel__head"><span class="label">Cuts today</span><span class="muted">' + data.cuts + ' done</span></div>' +
          '<ul class="visit-list">' + rows + '</ul>' +
        '</section>' +
      '</div>';
  }

  /* ---------------- views: settings ---------------- */

  function qrSvg(text, px) {
    if (typeof window.qrcode !== 'function' || !text) return '';
    var qr;
    try {
      qr = window.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
    } catch (e) {
      return '';
    }
    var n = qr.getModuleCount();
    var margin = 4;
    var total = n + margin * 2;
    var cells = [];
    for (var row = 0; row < n; row++) {
      for (var col = 0; col < n; col++) {
        if (qr.isDark(row, col)) {
          cells.push('<rect x="' + (col + margin) + '" y="' + (row + margin) + '" width="1" height="1"/>');
        }
      }
    }
    return '<svg class="qr" viewBox="0 0 ' + total + ' ' + total + '" width="' + (px || 150) + '" height="' + (px || 150) + '" role="img" aria-label="QR code">' +
      '<rect width="' + total + '" height="' + total + '" fill="#ffffff"/>' +
      '<g fill="#0e1013">' + cells.join('') + '</g></svg>';
  }

  function sharePanel() {
    var base = appUrl();
    if (!base) {
      return '<section class="panel"><div class="panel__head"><span class="label">Share &amp; QR</span></div>' +
        '<p class="muted pad">QR codes need the site opened over http or https, not from a file on disk.</p></section>';
    }
    var checkinUrl = base + '#/checkin';
    var bookUrl = base + '#/book';
    var phoneSet = !!(state.settings.phone && state.settings.phone.replace(/\D/g, '').length >= 8);

    return '<section class="panel">' +
      '<div class="panel__head"><span class="label">Share &amp; QR</span><span class="muted">print these</span></div>' +
      '<div class="qr-grid">' +
        '<figure class="qr-card">' + qrSvg(checkinUrl, 150) +
          '<figcaption><strong>Check-in tablet</strong>' +
          '<span>Open on the tablet at the door. Walk-ins add themselves to the queue.</span></figcaption>' +
          '<button class="btn btn--small" data-action="copy-link" data-url="' + esc(checkinUrl) + '">Copy link</button>' +
        '</figure>' +
        '<figure class="qr-card">' + qrSvg(bookUrl, 150) +
          '<figcaption><strong>Client phones</strong>' +
          '<span>Printed on a card by the mirror. Opens the booking page and sends a WhatsApp request.</span></figcaption>' +
          '<button class="btn btn--small" data-action="copy-link" data-url="' + esc(bookUrl) + '">Copy link</button>' +
        '</figure>' +
      '</div>' +
      (phoneSet ? '' : '<p class="muted pad">Add the shop WhatsApp number below so booking requests have somewhere to go.</p>') +
    '</section>';
  }

  function viewSettings() {
    var s = state.settings;
    var v = state.vendor || {};
    var services = state.services.map(function (svc) {
      return '<li class="service-row">' +
        '<img class="service-thumb" src="' + esc(serviceImage(svc)) + '" alt="" loading="lazy">' +
        '<div class="service-row__main"><strong>' + esc(svc.name) + '</strong>' +
        '<span>' + svc.minutes + ' min \u00b7 ' + money(svc.price) + '</span></div>' +
        '<button class="icon" data-action="service-delete" data-id="' + esc(svc.id) + '" aria-label="Remove service">&times;</button>' +
      '</li>';
    }).join('');

    var coverOptions = VENDOR_COVERS.map(function (cover) {
      return '<option value="' + esc(cover.src) + '"' + (cover.src === v.cover ? ' selected' : '') + '>' +
        esc(cover.label) + '</option>';
    }).join('');

    var imageOptions = '<option value="">Match to the service name</option>' + SERVICE_IMAGES.map(function (image) {
      return '<option value="' + esc(image.src) + '">' + esc(image.label) + '</option>';
    }).join('');

    var profileUrl = appUrl() ? appUrl() + '#/salon/self' : '';

    var chairRows = L.chairs(state).map(function (chair) {
      var count = state.queue.filter(function (q) {
        return q.chairId === chair.id && (q.status === 'waiting' || q.status === 'chair');
      }).length;
      return '<li class="service-row">' +
        '<input class="chair-name" data-chair-rename="' + esc(chair.id) + '" value="' + esc(chair.name) + '" maxlength="40" aria-label="Chair name">' +
        '<div class="row row--tight">' +
          '<span class="badge">' + count + ' active</span>' +
          '<button class="icon" data-action="chair-remove" data-id="' + esc(chair.id) + '" aria-label="Remove chair">&times;</button>' +
        '</div>' +
      '</li>';
    }).join('');

    return '' +
      '<div class="stack">' +
        '<section class="panel">' +
          '<div class="panel__head"><span class="label">Shop</span></div>' +
          '<form class="form-grid" data-form="settings-save">' +
            '<div class="field"><label for="st-shop">Shop name</label>' +
              '<input id="st-shop" name="shopName" value="' + esc(s.shopName) + '" maxlength="60"></div>' +
            '<div class="field"><label for="st-barber">Barber on the floor</label>' +
              '<input id="st-barber" name="barberName" value="' + esc(s.barberName || '') + '" maxlength="40" placeholder="Your name"></div>' +
            '<div class="field"><label for="st-currency">Currency symbol</label>' +
              '<input id="st-currency" name="currency" value="' + esc(s.currency) + '" maxlength="4"></div>' +
            '<div class="field"><label for="st-phone">WhatsApp number</label>' +
              '<input id="st-phone" name="phone" value="' + esc(s.phone || '') + '" inputmode="tel" placeholder="2348031234567" maxlength="20"></div>' +
            '<div class="field"><label for="st-hours">Open hours (for station use)</label>' +
              '<input id="st-hours" name="openHours" type="number" min="1" max="24" value="' + (s.openHours || 8) + '"></div>' +
            '<button class="btn btn--primary">Save shop settings</button>' +
          '</form>' +
        '</section>' +

        '<section class="panel">' +
          '<div class="panel__head">' +
            '<span class="label">Public salon profile</span>' +
            '<span class="badge' + (v.published ? ' badge--live' : '') + '">' + (v.published ? 'Listed' : 'Draft') + '</span>' +
          '</div>' +
          '<p class="muted pad">Customers see this in the salon directory, with your shop name, services and prices.</p>' +
          '<form class="form-grid" data-form="vendor-save">' +
            '<div class="field field--full"><label for="v-about">Short description</label>' +
              '<textarea id="v-about" name="about" maxlength="280" rows="2" placeholder="What the shop is known for">' + esc(v.about || '') + '</textarea></div>' +
            '<div class="field"><label for="v-area">Area</label>' +
              '<input id="v-area" name="area" value="' + esc(v.area || '') + '" maxlength="60" placeholder="Lekki Phase 1, Lagos"></div>' +
            '<div class="field"><label for="v-address">Street address</label>' +
              '<input id="v-address" name="address" value="' + esc(v.address || '') + '" maxlength="120" placeholder="14 Admiralty Way"></div>' +
            '<div class="field"><label for="v-cover">Cover photo</label>' +
              '<select id="v-cover" name="cover">' + coverOptions + '</select></div>' +
            '<label class="check field--full"><input type="checkbox" name="published"' + (v.published ? ' checked' : '') + '> List this salon in the public directory</label>' +
            '<button class="btn btn--primary">Save profile</button>' +
          '</form>' +
          '<div class="profile-links">' +
            '<a class="btn btn--small" href="#/salon/self">Preview profile</a>' +
            (profileUrl ? '<button class="btn btn--small" data-action="copy-link" data-url="' + esc(profileUrl) + '">Copy public link</button>' : '') +
          '</div>' +
        '</section>' +

        '<section class="panel">' +
          '<div class="panel__head"><span class="label">Stations</span><span class="muted">one line each</span></div>' +
          '<ul class="service-list">' + chairRows + '</ul>' +
          '<form class="service-add service-add--pair" data-form="chair-add">' +
            '<input name="name" placeholder="Station or barber name" maxlength="40" required>' +
            '<button class="btn">Add station</button>' +
          '</form>' +
        '</section>' +

        '<section class="panel">' +
          '<div class="panel__head"><span class="label">Services &amp; prices</span></div>' +
          '<ul class="service-list">' + services + '</ul>' +
          '<form class="service-add" data-form="service-add">' +
            '<input name="name" placeholder="Service name" maxlength="40" required>' +
            '<input name="minutes" type="number" min="5" max="240" placeholder="min" value="30" required>' +
            '<input name="price" type="number" min="0" step="50" placeholder="price" required>' +
            '<select name="image" aria-label="Service photo">' + imageOptions + '</select>' +
            '<button class="btn">Add</button>' +
          '</form>' +
        '</section>' +

        sharePanel() +

        '<section class="panel">' +
          '<div class="panel__head"><span class="label">Your data</span><span class="muted">stored on this device</span></div>' +
          '<p class="muted pad">Everything lives in this browser. Export a backup before switching phones or clearing the browser.</p>' +
          '<div class="row row--wrap">' +
            '<button class="btn" data-action="data-export">Export backup</button>' +
            '<button class="btn" data-action="data-import">Import backup</button>' +
            '<button class="btn" data-action="data-demo">Load demo day</button>' +
            '<button class="btn btn--danger" data-action="data-reset">Reset everything</button>' +
          '</div>' +
          '<input type="file" accept="application/json,.json" id="import-file" hidden>' +
        '</section>' +
      '</div>';
  }

  /* ---------------- views: customer display ---------------- */

  function viewDisplay() {
    var now = Date.now();
    var chairList = L.chairs(state);

    var blocks = chairList.map(function (chair) {
      var current = L.chairFor(state, chair.id);
      var line = L.waitingIn(state, chair.id);
      var next = line[0] || null;
      var onChair = current
        ? Math.max(0, Math.round((now - new Date(current.startedAt || current.addedAt).getTime()) / 60000))
        : 0;
      return '<div class="display__now">' +
        '<p class="display__label">' + esc(chair.name) + '</p>' +
        '<p class="display__name' + (current ? '' : ' display__name--idle') + '">' +
          (current ? esc(L.entryLabel(state, current)) : 'Open') + '</p>' +
        '<p class="display__service">' +
          (current
            ? esc(serviceName(current.serviceId)) + ' \u00b7 ' + L.minutesLabel(onChair) + ' in'
            : 'Next client, come on in') + '</p>' +
        (next
          ? '<p class="display__nextup">Up next: ' + esc(L.entryLabel(state, next)) +
            ' \u00b7 ' + L.minutesLabel(L.estimateWait(state, next.id, now)) + '</p>'
          : '<p class="display__nextup">No one waiting</p>') +
      '</div>';
    }).join('');

    return '' +
      '<div class="display">' +
        '<img class="display__bg" src="assets/hero-shop.jpg" alt="" aria-hidden="true">' +
        '<header class="display__head">' +
          '<span class="display__shop">' + esc(state.settings.shopName) + '</span>' +
          '<span class="display__clock" data-live-clock>' + L.clockLabel(now) + '</span>' +
        '</header>' +
        '<div class="display__body display__body--chairs' + (chairList.length > 1 ? ' display__body--multi' : '') + '">' + blocks + '</div>' +
        '<footer class="display__foot">' +
          '<span>' + (state.settings.barberName ? 'Barber: ' + esc(state.settings.barberName) : '') + '</span>' +
          '<span class="muted">walk-ins welcome</span>' +
          '<a class="display__exit" href="#/queue" aria-label="Exit display mode">&times;</a>' +
        '</footer>' +
      '</div>';
  }

  /* ---------------- views: check-in kiosk ---------------- */

  function viewCheckin() {
    var chairList = L.chairs(state);

    if (checkinTicket) {
      return '<img class="kiosk-bg" src="assets/hero-shop.jpg" alt="" aria-hidden="true">' +
        '<div class="kiosk">' +
        '<div class="kiosk__card kiosk__card--ticket">' +
          '<p class="label">You are in the queue</p>' +
          '<p class="ticket__pos">#' + checkinTicket.position + '</p>' +
          '<p class="ticket__name">' + esc(checkinTicket.name) + '</p>' +
          '<p class="ticket__wait">about ' + L.minutesLabel(checkinTicket.wait) + '</p>' +
          '<p class="muted">' + esc(checkinTicket.chair) + '</p>' +
          '<button class="btn btn--primary btn--xl" data-action="checkin-reset">Next customer</button>' +
        '</div>' +
      '</div>';
    }

    return '<img class="kiosk-bg" src="assets/hero-shop.jpg" alt="" aria-hidden="true">' +
      '<div class="kiosk">' +
      '<div class="kiosk__card">' +
        '<p class="kiosk__shop">' + esc(state.settings.shopName) + '</p>' +
        '<p class="kiosk__sub">Walk-in check-in</p>' +
        '<form class="kiosk__form" data-form="checkin">' +
          '<input class="kiosk__input" name="name" placeholder="Your name" required autocomplete="off" maxlength="40">' +
          '<div class="pick-grid">' +
            state.services.map(function (svc, i) {
              return '<label class="pick">' +
                '<input type="radio" name="serviceId" value="' + esc(svc.id) + '"' + (i === 0 ? ' checked' : '') + '>' +
                '<span class="pick__name">' + esc(svc.name) + '</span>' +
                '<span class="pick__meta">' + svc.minutes + ' min \u00b7 ' + money(svc.price) + '</span>' +
              '</label>';
            }).join('') +
          '</div>' +
          (chairList.length > 1
            ? '<select name="chairId"><option value="">Whichever station is free first</option>' +
              chairList.map(function (c) {
                return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
              }).join('') + '</select>'
            : '') +
          '<button class="btn btn--primary btn--xl">Join the queue</button>' +
        '</form>' +
      '</div>' +
    '</div>';
  }

  /* ---------------- views: salon directory ---------------- */

  function vendorCard(v) {
    var services = v.services || [];
    var from = startingPrice(services);
    var menu = services.slice(0, 3).map(function (svc) {
      return '<li><span>' + esc(svc.name) + '</span><b>' + money(svc.price) + '</b></li>';
    }).join('');

    return '<a class="vendor-card" href="#/salon/' + esc(v.id) + '">' +
      '<div class="vendor-card__media">' +
        '<img src="' + esc(v.cover) + '" alt="" loading="lazy">' +
        '<span class="vendor-card__area">' + PIN_ICON + esc(v.area || 'Location not added') + '</span>' +
      '</div>' +
      '<div class="vendor-card__body">' +
        '<div class="vendor-card__title">' +
          '<h2>' + esc(v.name) + '</h2>' +
          (v.own ? '<span class="badge badge--live">Your salon</span>' : v.sample ? '<span class="badge">Sample</span>' : '') +
        '</div>' +
        (v.address ? '<p class="vendor-card__address">' + esc(v.address) + '</p>' : '') +
        (menu
          ? '<ul class="vendor-card__services">' + menu + '</ul>'
          : '<p class="muted">Menu not added yet.</p>') +
        '<div class="vendor-card__foot">' +
          '<span>' + services.length + ' ' + L.plural(services.length, 'service') + '</span>' +
          (from === null ? '' : '<span>from ' + money(from) + '</span>') +
        '</div>' +
      '</div>' +
    '</a>';
  }

  function viewSalons() {
    var vendors = marketplaceVendors();
    var hasSamples = state.vendors.some(function (v) { return v.sample; });
    var draftNote = state.vendor && state.vendor.published ? '' :
      '<a class="market-strip" href="#/settings">' +
        '<span><strong>Own a barbershop?</strong> Publish a public profile with your area, address and menu.</span>' +
        '<span class="market-strip__go">Set it up &rarr;</span>' +
      '</a>';

    return '<div class="stack market">' +
      '<section class="market-hero">' +
        '<p class="label">The salon directory</p>' +
        '<h1>Find your next cut.</h1>' +
        '<p class="muted">Barbershops on the platform \u2014 see where they are, what they cut and what it costs before you go.</p>' +
        (vendors.length
          ? '<p class="market-count">' + vendors.length + ' ' + L.plural(vendors.length, 'salon') + ' listed</p>'
          : '') +
      '</section>' +
      draftNote +
      (vendors.length
        ? '<div class="vendor-grid">' + vendors.map(vendorCard).join('') + '</div>'
        : '<section class="panel empty"><p class="empty__title">No salons listed yet</p>' +
          '<p class="muted">Publish your salon profile from Shop and it will appear here.</p>' +
          '<a class="btn" href="#/settings">Open Shop settings</a></section>') +
      ((vendors.length && hasSamples)
        ? '<p class="market-note">Sample listings show how the directory works. Publish your own salon from Shop to join the directory.</p>'
        : '') +
    '</div>';
  }

  function viewSalon(id) {
    var v = vendorById(id);
    if (!v || (!v.published && !v.own)) {
      return '<div class="stack"><section class="panel empty">' +
        '<p class="empty__title">That salon is not listed</p>' +
        '<p class="muted">It may have been removed or set back to a draft.</p>' +
        '<a class="btn" href="#/salons">Browse the directory</a>' +
      '</section></div>';
    }

    var services = v.services || [];
    var from = startingPrice(services);
    var facts = '';
    if (v.area) facts += '<div><span class="label">Neighbourhood</span><strong>' + esc(v.area) + '</strong></div>';
    if (v.address) facts += '<div><span class="label">Address</span><strong>' + esc(v.address) + '</strong></div>';
    facts += '<div><span class="label">Contact</span><strong>' + (v.phone ? esc(v.phone) : 'Not added yet') + '</strong></div>';
    if (v.own) {
      facts += '<div><span class="label">Open hours</span><strong>' +
        (Number(state.settings.openHours) || 8) + ' hours a day</strong></div>';
    }

    return '<div class="stack">' +
      '<section class="salon-hero">' +
        '<img class="salon-hero__img" src="' + esc(v.cover) + '" alt="" fetchpriority="high">' +
        '<div class="salon-hero__body">' +
          '<a class="back salon-hero__back" href="#/salons">&larr; All salons</a>' +
          '<p class="label">' + esc(v.area || 'Location not added') + '</p>' +
          '<h1 class="salon-hero__name">' + esc(v.name) + '</h1>' +
          '<p class="salon-hero__address">' + PIN_ICON + '<span>' + esc(v.address || 'Address not added') + '</span></p>' +
          (v.own
            ? '<span class="badge' + (v.published ? ' badge--live' : '') + '">' +
              (v.published ? 'Listed in the directory' : 'Draft \u2014 preview only') + '</span>'
            : v.sample ? '<span class="badge">Sample listing</span>' : '') +
        '</div>' +
      '</section>' +

      '<section class="panel">' +
        '<div class="panel__head"><span class="label">The salon</span>' +
          (from === null ? '' : '<span class="muted">from ' + money(from) + '</span>') +
        '</div>' +
        '<p class="salon-about">' + esc(v.about || 'This salon has not added a description yet.') + '</p>' +
        '<div class="salon-facts">' + facts + '</div>' +
      '</section>' +

      '<section class="panel">' +
        '<div class="panel__head"><span class="label">Services &amp; prices</span>' +
          '<span class="muted">' + services.length + ' ' + L.plural(services.length, 'service') + '</span></div>' +
        (services.length
          ? '<div class="svc-cards">' + services.map(serviceCard).join('') + '</div>'
          : '<p class="muted pad">No services on the menu yet.</p>') +
      '</section>' +

      '<div class="salon-actions">' +
        (v.own
          ? '<a class="btn btn--primary" href="#/book">Request a cut</a>' +
            '<a class="btn" href="#/settings">Edit salon profile</a>'
          : '<a class="btn" href="#/salons">Back to the directory</a>') +
      '</div>' +
      (v.sample ? '<p class="market-note">Sample listing for the directory demo. Booking is not connected for this salon.</p>' : '') +
    '</div>';
  }

  /* ---------------- views: booking page ---------------- */

  function viewBook() {
    var s = state.settings;
    var digits = (s.phone || '').replace(/\D/g, '');
    var phoneSet = digits.length >= 8;
    var whens = ['As soon as possible', 'In about an hour', 'This evening', 'Tomorrow morning'];

    return '<div class="booking">' +
      '<section class="booking__hero">' +
        '<img src="assets/tools.jpg" alt="">' +
        '<div class="booking__head">' +
          '<p class="kiosk__shop">' + esc(s.shopName) + '</p>' +
          '<p class="kiosk__sub">Request a cut</p>' +
        '</div>' +
      '</section>' +

      '<div class="svc-cards">' + state.services.map(serviceCard).join('') + '</div>' +

      '<form class="booking__form" data-form="book">' +
        '<div class="field"><label for="bk-name">Your name</label>' +
          '<input id="bk-name" name="name" required maxlength="60" autocomplete="name" placeholder="So the barber knows who is coming"></div>' +
        '<div class="field"><label for="bk-service">Service</label>' +
          '<select id="bk-service" name="serviceId">' + state.services.map(function (svc) {
            return '<option value="' + esc(svc.id) + '">' + esc(svc.name) + ' \u00b7 ' + money(svc.price) + '</option>';
          }).join('') + '</select></div>' +
        '<div class="field"><label>When</label>' +
          '<input type="hidden" name="when" value="' + esc(whens[0]) + '">' +
          '<div class="chips">' + whens.map(function (w, i) {
            return '<button type="button" class="chip' + (i === 0 ? ' is-active' : '') + '" data-when="' + esc(w) + '">' + esc(w) + '</button>';
          }).join('') + '</div></div>' +
        '<button class="btn btn--primary btn--xl"' + (phoneSet ? '' : ' disabled') + '>Send request on WhatsApp</button>' +
      '</form>' +
      (phoneSet
        ? '<p class="muted booking__note">This opens WhatsApp with your request. The shop replies to confirm the slot \u2014 nothing is booked until they do.</p>'
        : '<p class="muted booking__note">The shop has not added a WhatsApp number yet, so requests cannot be sent.</p>') +
      '<div class="booking__links">' +
        '<a class="booking__back" href="#/salons">Browse other salons</a>' +
        '<a class="booking__back" href="#/queue">Shop staff: open the console</a>' +
      '</div>' +
    '</div>';
  }

  /* ---------------- render ---------------- */

  function render() {
    var view = $('#view');
    var navName = route.name === 'salon' ? 'salons' : route.name;
    $$('[data-nav]').forEach(function (link) {
      link.classList.toggle('is-active', link.getAttribute('data-nav') === navName);
    });

    var isDisplay = route.name === 'display';
    var isBare = isDisplay || route.name === 'checkin' || route.name === 'book';

    document.body.classList.toggle('display-mode', isDisplay);
    document.body.classList.toggle('bare-mode', isBare);
    $('#topbar').hidden = isBare;
    $('#shop-name').textContent = state.settings.shopName;

    var title = state.settings.shopName;
    if (route.name === 'salons') title = 'Salons \u00b7 ' + title;
    else if (route.name === 'salon') {
      var listing = vendorById(route.id);
      if (listing) title = listing.name;
    }
    document.title = title;

    if (route.name === 'queue') view.innerHTML = viewQueue();
    else if (route.name === 'clients' && route.id) view.innerHTML = viewClient(route.id);
    else if (route.name === 'clients') view.innerHTML = viewClients();
    else if (route.name === 'ledger') view.innerHTML = viewLedger();
    else if (route.name === 'settings') view.innerHTML = viewSettings();
    else if (route.name === 'salons') view.innerHTML = viewSalons();
    else if (route.name === 'salon') view.innerHTML = viewSalon(route.id);
    else if (route.name === 'display') view.innerHTML = viewDisplay();
    else if (route.name === 'checkin') view.innerHTML = viewCheckin();
    else if (route.name === 'book') view.innerHTML = viewBook();
    else view.innerHTML = viewQueue();

    animateCounts();
    tick();
  }

  /** Numbers roll up to their value once per paint. */
  function animateCounts() {
    if (typeof requestAnimationFrame !== 'function') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    $$('[data-count]').forEach(function (el) {
      var target = Number(el.getAttribute('data-count')) || 0;
      if (!target) return;
      var kind = el.getAttribute('data-kind') || 'int';
      var started = null;
      var duration = 650;

      function frame(ts) {
        if (started === null) started = ts;
        var p = Math.min(1, (ts - started) / duration);
        var eased = 1 - Math.pow(1 - p, 3);
        var value = target * eased;
        el.textContent = kind === 'money' ? money(Math.round(value)) : kind === 'pct' ? Math.round(value) + '%' : String(Math.round(value));
        if (p < 1) requestAnimationFrame(frame);
      }

      requestAnimationFrame(frame);
    });
  }

  /** A short brass-and-cream burst when a cut is banked or a client checks in. */
  function celebrate() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var wrap = document.createElement('div');
    wrap.className = 'confetti';
    var colors = ['#e0a94a', '#f6cd85', '#f7f0e4', '#7fc39a', '#c98f3f'];

    for (var i = 0; i < 34; i++) {
      var bit = document.createElement('i');
      bit.style.left = (8 + Math.random() * 84) + '%';
      bit.style.backgroundColor = colors[i % colors.length];
      bit.style.setProperty('--dx', (Math.random() * 190 - 95).toFixed(0) + 'px');
      bit.style.setProperty('--rot', (360 + Math.random() * 540).toFixed(0) + 'deg');
      bit.style.animationDelay = (Math.random() * 0.18).toFixed(2) + 's';
      bit.style.width = (4 + Math.random() * 5).toFixed(0) + 'px';
      wrap.appendChild(bit);
    }

    document.body.appendChild(wrap);
    setTimeout(function () {
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }, 1900);
  }

  var lastDay = L.dayKey(Date.now());

  /** Cheap updates that should not blow away input focus. */
  function tick() {
    var now = Date.now();
    $$('[data-live-clock]').forEach(function (el) { el.textContent = L.clockLabel(now); });

    $$('[data-progress]').forEach(function (bar) {
      var chairId = bar.getAttribute('data-progress');
      var current = L.chairFor(state, chairId);
      if (!current) return;
      var elapsed = (now - new Date(current.startedAt || current.addedAt).getTime()) / 60000;
      var duration = L.entryDuration(state, current);
      bar.style.width = Math.min(100, (elapsed / duration) * 100).toFixed(1) + '%';
    });

    /* Live ring around each busy chair: one repaint a second, no full render. */
    $$('[data-ring]').forEach(function (ring) {
      var chairId = ring.getAttribute('data-ring');
      var current = L.chairFor(state, chairId);
      if (!current) return;
      var elapsed = Math.max(0, (now - new Date(current.startedAt || current.addedAt).getTime()) / 60000);
      var duration = L.entryDuration(state, current);
      var pct = Math.min(100, (elapsed / duration) * 100);
      var over = elapsed > duration;
      var circumference = 2 * Math.PI * 34;
      var fill = ring.querySelector('.ring__fill');
      if (fill) fill.setAttribute('stroke-dashoffset', (circumference * (1 - pct / 100)).toFixed(2));
      ring.classList.toggle('ring--over', over);
      var mins = ring.querySelector('[data-ring-mins]');
      var cap = ring.querySelector('[data-ring-cap]');
      if (mins) mins.textContent = Math.round(elapsed) + 'm';
      if (cap) cap.textContent = over ? 'over' : 'cutting';
    });

    var today = L.dayKey(now);
    if (today !== lastDay) {
      lastDay = today;
      render();
    }
  }

  /* ---------------- drag to reorder the queue ---------------- */

  var dragEntryId = null;

  /** Drop `id` onto `targetId`: same chair reorders, another chair transfers. */
  function reorderEntry(id, targetId) {
    var entry = entryById(id);
    var target = entryById(targetId);
    if (!entry || !target || entry.id === target.id) return;
    if (entry.status !== 'waiting' || target.status !== 'waiting') return;

    var fromChair = entry.chairId;
    var list = L.waitingIn(state, target.chairId).filter(function (q) { return q.id !== entry.id; });
    var at = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === target.id) at = i;
    if (at < 0) return;

    entry.chairId = target.chairId;
    list.splice(at, 0, entry);
    list.forEach(function (q, index) { q.order = index; });

    if (fromChair !== target.chairId) {
      L.waitingIn(state, fromChair).forEach(function (q, index) { q.order = index; });
    }

    save();
    render();
    toast(entry.chairId === fromChair
      ? 'Queue reordered.'
      : L.entryLabel(state, entry) + ' moved to ' + L.chairName(state, entry.chairId) + '.');
  }

  /* Decorative photography: if a file is missing or blocked, hide the frame
     rather than letting the browser print alt text over the design. */
  document.addEventListener('error', function (event) {
    var el = event.target;
    if (el && el.tagName === 'IMG') el.classList.add('is-missing');
  }, true);

  document.addEventListener('dragstart', function (event) {
    var item = event.target.closest('[data-queue-id]');
    if (!item) return;
    dragEntryId = item.getAttribute('data-queue-id');
    item.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try { event.dataTransfer.setData('text/plain', dragEntryId); } catch (e) { /* older Safari */ }
    }
  });

  document.addEventListener('dragend', function () {
    dragEntryId = null;
    $$('.queue__item').forEach(function (item) { item.classList.remove('is-dragging', 'is-dropzone'); });
  });

  document.addEventListener('dragover', function (event) {
    if (!dragEntryId) return;
    var item = event.target.closest('[data-queue-id]');
    if (!item) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    $$('.queue__item.is-dropzone').forEach(function (el) { if (el !== item) el.classList.remove('is-dropzone'); });
    item.classList.add('is-dropzone');
  });

  document.addEventListener('drop', function (event) {
    var item = event.target.closest('[data-queue-id]');
    if (!item || !dragEntryId) return;
    event.preventDefault();
    var moving = dragEntryId;
    dragEntryId = null;
    item.classList.remove('is-dropzone');
    reorderEntry(moving, item.getAttribute('data-queue-id'));
  });

  /* ---------------- events ---------------- */

  document.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-action]');
    var tipBtn = event.target.closest('[data-tip]');
    var whenBtn = event.target.closest('[data-when]');
    if (!btn && !tipBtn && !whenBtn) return;
    var action = btn ? btn.getAttribute('data-action') : '';
    var id = btn ? btn.getAttribute('data-id') : null;

    if (whenBtn) {
      var bookForm = whenBtn.closest('[data-form="book"]');
      if (bookForm) {
        bookForm.elements.when.value = whenBtn.getAttribute('data-when');
        $$('[data-when]', bookForm).forEach(function (b) { b.classList.toggle('is-active', b === whenBtn); });
      }
      return;
    }

    switch (action) {
      case 'sheet-close':
        closeSheet();
        break;
      case 'queue-start':
        startEntry(id);
        break;
      case 'queue-done':
        settleSheet(id);
        break;
      case 'queue-noshow':
        dropEntry(id, 'noshow');
        break;
      case 'queue-remove':
        dropEntry(id);
        break;
      case 'queue-up':
        moveEntry(id, -1);
        break;
      case 'queue-down':
        moveEntry(id, 1);
        break;
      case 'client-new':
        clientSheet(null);
        break;
      case 'client-edit':
        clientSheet(L.clientById(state, id));
        break;
      case 'client-profile':
        profileSheet(id);
        break;
      case 'client-queue': {
        var client = L.clientById(state, id);
        enqueue({ clientId: id, name: client ? client.name : '', chairId: L.bestChair(state) });
        toast((client ? client.name : 'Client') + ' added to ' + L.chairName(state, L.bestChair(state)) + '.');
        go('#/queue');
        break;
      }
      case 'service-delete':
        state.services = state.services.filter(function (s) { return s.id !== id; });
        save();
        render();
        toast('Service removed.');
        break;
      case 'chair-remove': {
        var active = state.queue.filter(function (q) {
          return q.chairId === id && (q.status === 'waiting' || q.status === 'chair');
        });
        if (active.length) {
          toast('Finish or move that station\u2019s clients first.');
          break;
        }
        if (L.chairs(state).length === 1) {
          toast('The shop needs at least one station.');
          break;
        }
        state.chairs = state.chairs.filter(function (c) { return c.id !== id; });
        save();
        render();
        toast('Station removed.');
        break;
      }
      case 'copy-link':
        copyText(btn.getAttribute('data-url') || '', 'Link copied.');
        break;
      case 'checkin-reset':
        checkinTicket = null;
        clearTimeout(checkinTimer);
        render();
        break;
      case 'data-export':
        exportBackup();
        break;
      case 'data-import':
        $('#import-file').click();
        break;
      case 'data-demo': {
        state = S.demoState();
        save();
        render();
        toast('Demo day loaded.');
        break;
      }
      case 'data-reset': {
        if (confirm('Delete all clients, queue and history on this device? Export a backup first if you need one.')) {
          state = S.defaultState();
          save();
          render();
          toast('Everything cleared.');
        }
        break;
      }
      case 'ledger-copy':
        copySummary();
        break;
    }

    if (tipBtn) {
      var priceInput = $('#s-price');
      var tipInput = $('#s-tip');
      var pct = Number(tipBtn.getAttribute('data-tip'));
      tipInput.value = Math.round((Number(priceInput.value) || 0) * pct / 100);
      $$('[data-tip]').forEach(function (b) { b.classList.toggle('is-active', b === tipBtn); });
    }
  });

  document.addEventListener('submit', function (event) {
    var form = event.target.closest('[data-form]');
    if (!form) return;
    event.preventDefault();
    var data = new FormData(form);
    var kind = form.getAttribute('data-form');
    var id = form.getAttribute('data-id');

    if (kind === 'queue-add') {
      var typed = L.cleanText(data.get('name'), 60);
      if (!typed) return;
      var match = state.clients.filter(function (c) {
        return c.name.toLowerCase() === typed.toLowerCase();
      })[0];
      if (!match) {
        match = {
          id: L.uid('cli'),
          name: typed,
          phone: '',
          notes: '',
          cadenceDays: 21,
          createdAt: new Date().toISOString(),
          profile: null
        };
        state.clients.push(match);
      }
      var chosenChair = data.get('chairId') || L.bestChair(state);
      enqueue({ clientId: match.id, name: match.name, serviceId: data.get('serviceId'), chairId: chosenChair });
      form.reset();
      render();
      toast(match.name + ' \u2192 ' + L.chairName(state, chosenChair) + ', ' +
        L.minutesLabel(L.chairDrain(state, chosenChair)) + ' to clear.');
      return;
    }

    if (kind === 'checkin') {
      var ciName = L.cleanText(data.get('name'), 40);
      if (!ciName) return;
      var ciChair = data.get('chairId') || L.bestChair(state);
      var client = state.clients.filter(function (c) {
        return c.name.toLowerCase() === ciName.toLowerCase();
      })[0];
      if (!client) {
        client = {
          id: L.uid('cli'),
          name: ciName,
          phone: '',
          notes: 'Checked in at the door.',
          cadenceDays: 21,
          createdAt: new Date().toISOString(),
          profile: null
        };
        state.clients.push(client);
      }
      var entry = {
        id: L.uid('q'),
        clientId: client.id,
        name: client.name,
        serviceId: data.get('serviceId'),
        chairId: ciChair
      };
      enqueue(entry);
      checkinTicket = {
        name: client.name,
        position: L.queuePosition(state, entry.id),
        wait: L.estimateWait(state, entry.id),
        chair: L.chairName(state, ciChair)
      };
      render();
      clearTimeout(checkinTimer);
      checkinTimer = setTimeout(function () {
        checkinTicket = null;
        if (route.name === 'checkin') render();
      }, 20000);
      celebrate();
      return;
    }

    if (kind === 'book') {
      var bName = L.cleanText(data.get('name'), 60);
      var svc = L.serviceById(state, data.get('serviceId'));
      var when = data.get('when');
      var digits = (state.settings.phone || '').replace(/\D/g, '');
      var message = 'Hi ' + state.settings.shopName + ', I would like a cut.\n' +
        'Name: ' + bName + '\n' +
        'Service: ' + (svc ? svc.name : 'Cut') + '\n' +
        'When: ' + when;
      if (digits.length < 8) {
        copyText(message, 'No shop number set — request copied instead.');
        return;
      }
      window.open('https://wa.me/' + digits + '?text=' + encodeURIComponent(message), '_blank', 'noopener');
      toast('Opening WhatsApp with your request.');
      return;
    }

    if (kind === 'settle') {
      completeEntry(id, {
        price: L.positiveNumber(data.get('price'), 0),
        tip: L.positiveNumber(data.get('tip'), 0),
        payment: data.get('payment')
      });
      return;
    }

    if (kind === 'client-save') {
      var name = L.cleanText(data.get('name'), 60);
      if (!name) return;
      var existing = id ? L.clientById(state, id) : null;
      if (existing) {
        existing.name = name;
        existing.phone = L.cleanText(data.get('phone'), 30);
        existing.notes = L.cleanText(data.get('notes'), 400);
        existing.cadenceDays = Math.max(7, Math.min(120, Number(data.get('cadenceDays')) || 21));
      } else {
        state.clients.push({
          id: L.uid('cli'),
          name: name,
          phone: L.cleanText(data.get('phone'), 30),
          notes: L.cleanText(data.get('notes'), 400),
          cadenceDays: Math.max(7, Math.min(120, Number(data.get('cadenceDays')) || 21)),
          createdAt: new Date().toISOString(),
          profile: null
        });
      }
      save();
      closeSheet();
      render();
      toast(existing ? 'Client updated.' : 'Client added.');
      return;
    }

    if (kind === 'profile-save') {
      var profileClient = L.clientById(state, id);
      if (!profileClient) return;
      profileClient.profile = L.normaliseProfile({
        sides: data.get('sides'),
        top: data.get('top'),
        nape: data.get('nape'),
        fade: data.get('fade'),
        beard: data.get('beard'),
        part: data.get('part'),
        lineup: data.get('lineup') === 'on',
        notes: L.cleanText(data.get('notes'), 300)
      });
      save();
      closeSheet();
      render();
      toast('Blueprint saved \u2014 ' + L.summaryLine(profileClient.profile));
      return;
    }

    if (kind === 'vendor-save') {
      var area = L.cleanText(data.get('area'), 60);
      var published = data.get('published') === 'on';
      if (published && !area) {
        toast('Add an area before publishing your salon.');
        return;
      }
      var cover = data.get('cover');
      var coverOk = VENDOR_COVERS.some(function (c) { return c.src === cover; });
      state.vendor = {
        published: published,
        area: area,
        address: L.cleanText(data.get('address'), 120),
        about: L.cleanText(data.get('about'), 280),
        cover: coverOk ? cover : state.vendor.cover
      };
      save();
      render();
      toast(published ? 'Salon profile published.' : 'Salon profile saved as a draft.');
      return;
    }

    if (kind === 'settings-save') {
      state.settings.shopName = L.cleanText(data.get('shopName'), 60) || state.settings.shopName;
      state.settings.barberName = L.cleanText(data.get('barberName'), 40);
      state.settings.currency = L.cleanText(data.get('currency'), 4) || state.settings.currency;
      state.settings.phone = L.cleanText(data.get('phone'), 20).replace(/[^\d+]/g, '');
      state.settings.openHours = Math.max(1, Math.min(24, Number(data.get('openHours')) || 8));
      save();
      render();
      toast('Shop settings saved.');
      return;
    }

    if (kind === 'chair-add') {
      var chairLabel = L.cleanText(data.get('name'), 40);
      if (!chairLabel) return;
      state.chairs.push({ id: L.uid('chair'), name: chairLabel });
      save();
      render();
      toast('Station added.');
      return;
    }

    if (kind === 'service-add') {
      var serviceNameValue = L.cleanText(data.get('name'), 40);
      if (!serviceNameValue) return;
      var serviceImageValue = data.get('image');
      if (!validServiceImage(serviceImageValue)) serviceImageValue = S.imageForService(serviceNameValue);
      state.services.push({
        id: L.uid('svc'),
        name: serviceNameValue,
        minutes: Math.max(5, Math.min(240, Number(data.get('minutes')) || 30)),
        price: L.positiveNumber(data.get('price'), 0),
        image: serviceImageValue
      });
      save();
      render();
      toast('Service added.');
      return;
    }
  });

  document.addEventListener('input', function (event) {
    var target = event.target;

    if (target.id === 's-price' || target.id === 's-tip') {
      var totalEl = $('#s-total');
      if (totalEl) {
        var priceEl = $('#s-price');
        var tipEl = $('#s-tip');
        totalEl.textContent = money((Number(priceEl && priceEl.value) || 0) + (Number(tipEl && tipEl.value) || 0));
      }
      return;
    }

    if (target.matches('[data-input="client-search"]')) {
      viewClients.query = target.value;
      var pos = target.selectionStart;
      render();
      var next = $('[data-input="client-search"]');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      return;
    }

    var form = target.closest('[data-form="profile-save"]');
    if (!form) return;
    var preview = $('#bp-preview');
    if (!preview) return;
    preview.innerHTML = L.cutBlueprint({
      sides: form.elements.sides.value,
      top: form.elements.top.value,
      nape: form.elements.nape.value,
      fade: form.elements.fade.value,
      beard: form.elements.beard.value,
      part: form.elements.part.value,
      lineup: form.elements.lineup.checked
    }, { id: 'bp-live' });
  });

  document.addEventListener('change', function (event) {
    var target = event.target;

    if (target.id === 'import-file' && target.files && target.files[0]) {
      var file = target.files[0];
      var reader = new FileReader();
      reader.onload = function () {
        var result = S.importJSON(String(reader.result));
        if (!result.ok) { toast(result.error); return; }
        state = result.state;
        save();
        render();
        toast('Backup restored.');
      };
      reader.readAsText(file);
      return;
    }

    if (target.matches('[data-chair-rename]')) {
      var chairId = target.getAttribute('data-chair-rename');
      var chair = L.chairById(state, chairId);
      if (!chair) return;
      var name = L.cleanText(target.value, 40);
      if (!name || name === chair.name) { target.value = chair.name; return; }
      chair.name = name;
      save();
      render();
      toast('Station renamed.');
    }
  });

  window.addEventListener('storage', function (event) {
    if (event.key !== S.KEY) return;
    state = S.load();
    render();
  });

  window.addEventListener('hashchange', function () {
    route = parseHash();
    if (route.name !== 'checkin') {
      checkinTicket = null;
      clearTimeout(checkinTimer);
    }
    closeSheet();
    render();
  });

  /* ---------------- data helpers ---------------- */

  function copyText(text, message) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(message); },
        function () { window.prompt('Copy:', text); });
    } else {
      window.prompt('Copy:', text);
    }
  }

  function exportBackup() {
    var blob = new Blob([S.exportJSON(state)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'fade-society-' + L.dayKey(Date.now()) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Backup downloaded.');
  }

  function copySummary() {
    var data = L.ledger(state, L.dayKey(Date.now()));
    var lines = [
      state.settings.shopName + ' \u2014 ' + new Date().toLocaleDateString(),
      'Cuts: ' + data.cuts,
      'Takings: ' + money(data.revenue),
      'Tips: ' + money(data.tips),
      'Total: ' + money(data.total),
      'Cash ' + money(data.cash || 0) + ' \u00b7 Card ' + money(data.card || 0) + ' \u00b7 Transfer ' + money(data.transfer || 0)
    ];
    copyText(lines.join('\n'), 'Day summary copied.');
  }

  /* ---------------- boot ---------------- */

  var booted = false;

  function boot() {
    if (booted) return;
    booted = true;
    route = parseHash();
    render();
    setInterval(tick, 1000);

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline mode is a bonus, not a requirement */ });
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();
})();
