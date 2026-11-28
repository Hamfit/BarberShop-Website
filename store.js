/* Chairside — persistence layer.
 * Local-first: everything lives in localStorage on this device.
 * JSON export/import is the backup path, because a barber losing the day's
 * ledger to a cleared browser cache is not an acceptable failure mode.
 */
(function (root) {
  'use strict';

  var KEY = 'chairside.state.v1';
  var memory = null; // fallback when localStorage is blocked (private mode, file:// quirks)

  function readRaw() {
    try {
      return root.localStorage.getItem(KEY);
    } catch (e) {
      return memory;
    }
  }

  function writeRaw(value) {
    try {
      root.localStorage.setItem(KEY, value);
    } catch (e) {
      memory = value;
    }
  }

  function defaultServices() {
    return [
      { id: 'svc_skin_fade', name: 'Skin fade', minutes: 45, price: 3500 },
      { id: 'svc_adult', name: 'Adult haircut', minutes: 35, price: 2500 },
      { id: 'svc_youth', name: 'Youth cut', minutes: 25, price: 1500 },
      { id: 'svc_beard', name: 'Beard trim', minutes: 15, price: 1000 },
      { id: 'svc_edge', name: 'Edge up', minutes: 10, price: 700 },
      { id: 'svc_shave', name: 'Hot towel shave', minutes: 30, price: 2500 }
    ];
  }

  function defaultChairs() {
    return [{ id: 'chair_1', name: 'Station 1' }];
  }

  function defaultState() {
    return {
      version: 2,
      settings: {
        shopName: 'Fade Society',
        barberName: '',
        currency: '\u20a6',
        phone: '',
        openHours: 8
      },
      chairs: defaultChairs(),
      services: defaultServices(),
      clients: [],
      queue: [],
      visits: []
    };
  }

  /** Repairs anything missing so old or hand-edited data cannot crash a view. */
  function normalise(state) {
    var base = defaultState();
    if (!state || typeof state !== 'object') return base;

    var out = {
      version: 2,
      settings: Object.assign({}, base.settings, state.settings || {}),
      chairs: [],
      services: [],
      clients: Array.isArray(state.clients) ? state.clients : [],
      queue: Array.isArray(state.queue) ? state.queue : [],
      visits: Array.isArray(state.visits) ? state.visits : []
    };

    /* Earlier builds shipped a placeholder shop name and "Chair 1" stations.
       Carry those forward without touching names the shop chose itself. */
    if (out.settings.shopName === 'Tiidelab BarberShop') out.settings.shopName = 'Fade Society';

    var rawChairs = Array.isArray(state.chairs) && state.chairs.length ? state.chairs : base.chairs;
    out.chairs = rawChairs.map(function (c, i) {
      var name = String((c && c.name) || ('Station ' + (i + 1))).slice(0, 40);
      if (/^Chair \d+$/.test(name)) name = name.replace('Chair', 'Station');
      return {
        id: c && c.id ? c.id : 'chair_' + (i + 1),
        name: name
      };
    });
    var chairIds = out.chairs.map(function (c) { return c.id; });
    var fallbackChair = chairIds[0];

    var rawServices = Array.isArray(state.services) && state.services.length ? state.services : base.services;
    out.services = rawServices.map(function (s, i) {
      return {
        id: s.id || 'svc_' + i,
        name: String(s.name || 'Service'),
        minutes: Math.max(1, Number(s.minutes) || 30),
        price: Math.max(0, Number(s.price) || 0)
      };
    });

    out.queue = out.queue.map(function (q, i) {
      var chairId = chairIds.indexOf(q.chairId) > -1 ? q.chairId : fallbackChair;
      return {
        id: q.id || 'q_' + i,
        name: String(q.name || ''),
        clientId: q.clientId || null,
        serviceId: q.serviceId || (out.services[0] && out.services[0].id),
        chairId: chairId,
        status: q.status || 'waiting',
        order: typeof q.order === 'number' ? q.order : i,
        addedAt: q.addedAt || new Date().toISOString(),
        startedAt: q.startedAt || null
      };
    });

    out.visits = out.visits.map(function (v, i) {
      return {
        id: v.id || 'v_' + i,
        clientId: v.clientId || null,
        name: String(v.name || 'Walk-in'),
        serviceId: v.serviceId || null,
        serviceName: String(v.serviceName || ''),
        chairId: chairIds.indexOf(v.chairId) > -1 ? v.chairId : fallbackChair,
        price: Number(v.price) || 0,
        tip: Number(v.tip) || 0,
        payment: v.payment || 'cash',
        minutes: Number(v.minutes) || 0,
        waitMinutes: typeof v.waitMinutes === 'number' ? v.waitMinutes : null,
        startedAt: v.startedAt || v.doneAt || new Date().toISOString(),
        doneAt: v.doneAt || new Date().toISOString(),
        profile: v.profile || null
      };
    });

    return out;
  }

  function load() {
    var raw = readRaw();
    if (!raw) return defaultState();
    try {
      return normalise(JSON.parse(raw));
    } catch (e) {
      return defaultState();
    }
  }

  function save(state) {
    writeRaw(JSON.stringify(state));
    return state;
  }

  function clear() {
    try {
      root.localStorage.removeItem(KEY);
    } catch (e) { /* ignore */ }
    memory = null;
  }

  function exportJSON(state) {
    return JSON.stringify(state, null, 2);
  }

  /** Returns { ok, state, error } — never throws at the caller. */
  function importJSON(text) {
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: 'That file is not valid JSON.' };
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.services)) {
      return { ok: false, error: 'That looks like a different backup — no services found.' };
    }
    return { ok: true, state: normalise(parsed) };
  }

  /** A believable mid-afternoon with two chairs, so the tool reads in ten seconds. */
  function demoState() {
    var state = defaultState();
    var now = Date.now();
    var iso = function (minutesAgo) { return new Date(now - minutesAgo * 60000).toISOString(); };

    state.settings.barberName = 'Tunde';
    state.settings.phone = '2348031234567';
    state.chairs = [
      { id: 'chair_1', name: 'Tunde' },
      { id: 'chair_2', name: 'Segun' }
    ];

    var c1 = {
      id: 'cli_demo_1', name: 'Ibrahim Salami', phone: '0803 123 4567',
      notes: 'Prefers the chair by the window. Sensitive skin on the nape.',
      cadenceDays: 14, createdAt: iso(60 * 24 * 120),
      profile: { sides: 1, top: 4, nape: 0.5, fade: 'mid', beard: 'shape', lineup: true, part: 'left', notes: 'Scissor work on top, never fully down.' }
    };
    var c2 = {
      id: 'cli_demo_2', name: 'Chidi Okonkwo', phone: '0812 555 9011',
      notes: 'Brings his son on Saturdays.',
      cadenceDays: 21, createdAt: iso(60 * 24 * 200),
      profile: { sides: 0, top: 2, nape: 0, fade: 'skin', beard: 'none', lineup: true, part: 'none', notes: 'Bald fade, sharp corners.' }
    };
    var c3 = {
      id: 'cli_demo_3', name: 'Femi Adeyemi', phone: '0906 774 2200',
      notes: '',
      cadenceDays: 28, createdAt: iso(60 * 24 * 90),
      profile: { sides: 3, top: 6, nape: 2, fade: 'low', beard: 'trim', lineup: false, part: 'right', notes: 'Keeps length, just cleans the shape.' }
    };
    // last seen over a month ago, so the "due for a cut" list has something in it
    var c4 = {
      id: 'cli_demo_4', name: 'Kunle Bakare', phone: '0701 208 3311',
      notes: 'Saturday regular.', cadenceDays: 21, createdAt: iso(60 * 24 * 300),
      profile: { sides: 1.5, top: 5, nape: 1, fade: 'high', beard: 'full', lineup: true, part: 'none', notes: 'Wants the beard squared, keeps the moustache.' }
    };
    state.clients = [c1, c2, c3, c4];

    state.queue = [
      { id: 'q_demo_1', name: 'Chidi Okonkwo', clientId: c2.id, serviceId: 'svc_skin_fade', chairId: 'chair_1', status: 'chair', order: 0, addedAt: iso(38), startedAt: iso(22) },
      { id: 'q_demo_2', name: '', clientId: c1.id, serviceId: 'svc_adult', chairId: 'chair_1', status: 'waiting', order: 1, addedAt: iso(20), startedAt: null },
      { id: 'q_demo_3', name: 'Walk-in — Tobe', clientId: null, serviceId: 'svc_youth', chairId: 'chair_1', status: 'waiting', order: 2, addedAt: iso(12), startedAt: null },
      { id: 'q_demo_4', name: 'Femi Adeyemi', clientId: c3.id, serviceId: 'svc_adult', chairId: 'chair_2', status: 'chair', order: 3, addedAt: iso(26), startedAt: iso(9) },
      { id: 'q_demo_5', name: 'Walk-in — Musa', clientId: null, serviceId: 'svc_beard', chairId: 'chair_2', status: 'waiting', order: 4, addedAt: iso(4), startedAt: null }
    ];

    state.visits = [
      { id: 'v_demo_1', clientId: c3.id, name: 'Femi Adeyemi', serviceId: 'svc_adult', serviceName: 'Adult haircut', chairId: 'chair_2', price: 2500, tip: 500, payment: 'transfer', minutes: 35, waitMinutes: 15, startedAt: iso(150), doneAt: iso(115) },
      { id: 'v_demo_2', clientId: null, name: 'Walk-in — Bayo', serviceId: 'svc_edge', serviceName: 'Edge up', chairId: 'chair_1', price: 700, tip: 0, payment: 'cash', minutes: 10, waitMinutes: 5, startedAt: iso(100), doneAt: iso(90) },
      { id: 'v_demo_3', clientId: c1.id, name: 'Ibrahim Salami', serviceId: 'svc_skin_fade', serviceName: 'Skin fade', chairId: 'chair_1', price: 3500, tip: 700, payment: 'card', minutes: 45, waitMinutes: 22, startedAt: iso(88), doneAt: iso(43) },
      { id: 'v_demo_4', clientId: c4.id, name: 'Kunle Bakare', serviceId: 'svc_adult', serviceName: 'Adult haircut', chairId: 'chair_2', price: 2500, tip: 300, payment: 'cash', minutes: 35, waitMinutes: 10, startedAt: iso(60 * 24 * 34), doneAt: iso(60 * 24 * 34 - 35) }
    ];
    return state;
  }

  var api = {
    KEY: KEY,
    load: load,
    save: save,
    clear: clear,
    normalise: normalise,
    defaultState: defaultState,
    defaultChairs: defaultChairs,
    defaultServices: defaultServices,
    demoState: demoState,
    exportJSON: exportJSON,
    importJSON: importJSON
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ChairsideStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
