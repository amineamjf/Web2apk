/* Pont Smart Keyboard -> Smart RV 2 : reçoit un compteur (lien smartrv://kb/new?...), préremplit « Ajouter un compteur »,
   puis, après l'ajout, ouvre ce compteur et la caméra pour prendre la photo. Ne modifie aucune autre fonction. */
(function () {
  'use strict';
  var pending = null;
  function toast(m, t) { try { if (typeof showToast === 'function') showToast(m, t || 'info'); } catch (e) {} }
  function setv(id, v) { var e = document.getElementById(id); if (e) e.value = v == null ? '' : v; }
  function parse(u) {
    try {
      var x = new URL(String(u).replace('smartrv://kb/', 'https://kb.local/'));
      var g = function (k) { return x.searchParams.get(k) || ''; };
      return { meter: g('meter'), contract: g('contract'), name: g('name'), address: g('address'), prev: g('prev'), type: g('type') || 'EAU', lat: g('lat'), lon: g('lon') };
    } catch (e) { return null; }
  }
  function dg(v) { return String(v == null ? '' : v).replace(/\D/g, '').replace(/^0+/, ''); }
  function low(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
  function findIdx(d) {
    var n = dg(d.meter), c = dg(d.contract), t = low(d.meter), i, q;
    for (i = 0; i < allMetersData.length; i++) { q = allMetersData[i]; if (q && ((n && dg(q.meter) === n) || (t && low(q.meter) === t))) return i; }
    for (i = 0; i < allMetersData.length; i++) { q = allMetersData[i]; if (q && c && dg(q.contract) === c) return i; }
    if (n.length >= 7) for (i = 0; i < allMetersData.length; i++) { q = allMetersData[i]; var m = dg(q && q.meter); if (m.length >= 7 && (m.endsWith(n) || n.endsWith(m))) return i; }
    return -1;
  }
  function ready() { return typeof openNewMeterModal === 'function' && typeof allMetersData !== 'undefined' && Array.isArray(allMetersData) && document.getElementById('newMeterModal'); }
  var tries = 0;
  function handle(url) {
    var d = parse(url);
    if (!d || !d.meter) return;
    // les données de RV2 peuvent ne pas être encore chargées (démarrage à froid): on attend
    if (!ready() || (allMetersData.length === 0 && tries < 25)) { tries++; setTimeout(function () { handle(url); }, 800); return; }
    tries = 0;
    // compteur déjà présent dans RV2 : on ouvre directement sa carte de saisie (photo et suite à la main)
    try {
      var j = findIdx(d);
      if (j >= 0 && typeof goToMeterFromList === 'function') { goToMeterFromList(j); toast('Compteur ' + d.meter + ' ouvert.', 'success'); return; }
    } catch (e) {}
    pending = d;
    try { if (typeof switchTab === 'function') switchTab('entryPage'); } catch (e) {}
    openNewMeterModal();
    setv('newType', d.type === 'ELEC' ? 'ELEC' : 'EAU');
    setv('newMeter', d.meter); setv('newContract', d.contract); setv('newName', d.name); setv('newAddress', d.address); setv('newPrevIndex', d.prev);
    toast('Compteur reçu de Smart Keyboard : appuyez sur « Ajouter » pour ouvrir sa carte de saisie.', 'success');
  }
  window.addEventListener('kbimport', function () { var u = window.KBPending; window.KBPending = null; if (u) handle(u); });
  // enveloppe unique de l'ajout : après l'ajout, ouverture du compteur puis de la caméra
  function wrap() {
    if (typeof window.addNewMeterSubmit !== 'function' || window.addNewMeterSubmit.__kb) return !!(window.addNewMeterSubmit && window.addNewMeterSubmit.__kb);
    var orig = window.addNewMeterSubmit;
    var w = async function () {
      var p = pending, r = await orig.apply(this, arguments);
      try {
        if (p) {
          var idx = -1;
          for (var i = allMetersData.length - 1; i >= 0; i--) { var m = allMetersData[i]; if (m && m.added && String(m.meter).trim() === p.meter) { idx = i; break; } }
          if (idx >= 0) {
            pending = null;
            if (p.lat && p.lon && !allMetersData[idx].gps) { allMetersData[idx].gps = Number(p.lat).toFixed(6) + ', ' + Number(p.lon).toFixed(6); try { persistCurrentMeter(allMetersData[idx]); } catch (e) {} }
            if (typeof closeNewMeterModal === 'function') closeNewMeterModal();
            goToMeterFromList(idx);   // carte de saisie ouverte; photo et suite à la main
          }
        }
      } catch (e) {}
      return r;
    };
    w.__kb = 1; window.addNewMeterSubmit = w; return true;
  }
  var n = 0, t = setInterval(function () { if (wrap() || ++n > 60) clearInterval(t); }, 500);
  // démarrage à froid : le lien a pu arriver avant le chargement de la page
  setTimeout(function () { var u = window.KBPending; if (u) { window.KBPending = null; handle(u); } }, 1500);
})();

/* Transfert automatique des photos vers Releve Clavier (Smart Keyboard), sans aucun bandeau.
   - Envoie la photo telle que stockee dans RV2 (propre). Le bandeau n'est ajoute qu'a l'export.
   - Declencheurs: apres une photo, a la reprise de l'appli, avant un export, et une fois au demarrage.
   - Une photo deja envoyee (meme contenu) n'est pas renvoyee. Si Releve Clavier n'a pas ce compteur, on reessaie plus tard. */
(function () {
  'use strict';
  var SENT = 'kb_photo_sent', MISS = 'kb_photo_miss', busy = false, timer = null;
  function plug() {
    try { var C = window.Capacitor; if (!C) return null; var P = C.Plugins || {}; return P.KbPhoto || (C.registerPlugin ? C.registerPlugin('KbPhoto') : null); } catch (e) { return null; }
  }
  function load(k) { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (e) { return {}; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function sig(m) { var p = String(m.photo || ''); return String(m.meter) + ':' + p.length + ':' + p.slice(-48); }
  function pending() {
    var out = [], sent = load(SENT), miss = load(MISS), now = Date.now();
    try {
      for (var i = 0; i < allMetersData.length; i++) {
        var m = allMetersData[i];
        if (!m || typeof m.photo !== 'string' || m.photo.indexOf('data:image') !== 0 || m.photo.indexOf(',') < 0) continue;
        var s = sig(m);
        if (sent[String(m.meter)] === s) continue;
        if (miss[s] && now - miss[s] < 30 * 60 * 1000) continue;
        out.push({ m: m, s: s });
      }
    } catch (e) {}
    return out;
  }
  // --- miroir du tableau: compteurs ajoutes / releves / anomalies, dans l'ordre de RV2 ---
  var TSENT = 'kb_tbl_sent';
  function tsig(m) {
    return [m.meter, m.contract, m.name, m.address, m.tour, m.prev, m.current, m.anomaly, m.annotation, m.readAt].join('|');
  }
  // Cycle d'inventaire: la plus recente lecture de RV2 decide. A partir du jour de coupure (18 par defaut) = cycle de ce mois.
  function cycleNow() {
    var best = 0, i, t, cut = parseInt(localStorage.getItem('kb_cut') || '18', 10) || 18;
    try {
      for (i = 0; i < allMetersData.length; i++) {
        var m = allMetersData[i];
        if (!m || m.current === '' || m.current == null || !m.readAt) continue;
        t = Date.parse(m.readAt);
        if (t > best) best = t;
      }
    } catch (e) { return ''; }
    // Cycle annonce par « Archiver et commencer un nouveau relevé » (RV2): il prime tant qu'aucune lecture ne le depasse.
    var forced = ''; try { forced = localStorage.getItem('kb_cycle_forced') || ''; } catch (e) {}
    var res = '';
    if (best) {
      var d = new Date(best), y = d.getFullYear(), mo = d.getMonth() + 1;
      if (d.getDate() < cut) { mo--; if (mo === 0) { mo = 12; y--; } }
      res = y + '-' + (mo < 10 ? '0' : '') + mo;
    }
    return (forced && forced > res) ? forced : res;
  }
  async function syncTableNow(P) {
    var cyc = cycleNow(), cycSeen = load('kb_cycle_sent');
    if (cyc && cycSeen.c !== cyc) save(TSENT, {});   // nouveau cycle: tout le tableau est renvoye
    var sent = load(TSENT), list = [], prevMeter = '', i, m;
    try {
      for (i = 0; i < allMetersData.length; i++) {
        m = allMetersData[i];
        if (!m || m.meter == null || String(m.meter).trim() === '') continue;
        var s = tsig(m), k = String(m.meter);
        if (sent[k] !== s) {
          list.push({ k: k, s: s, o: {
            meter: k, contract: String(m.contract || m.contrat || ''), name: String(m.name || ''), address: String(m.address || ''),
            tour: String(m.tour || ''), prev: m.prev === '' || m.prev == null ? '' : String(m.prev),
            current: m.current === '' || m.current == null ? '' : String(m.current),
            anomaly: String(m.anomaly || ''), annotation: String(m.annotation || ''), readAt: String(m.readAt || ''),
            added: m.added === true, type: String(m.type || ''), prevMeter: prevMeter } });
        }
        prevMeter = k;
      }
    } catch (e) { return; }
    for (var at = 0; at < list.length; at += 300) {
      var chunk = list.slice(at, at + 300);
      var r = await P.syncTable({ items: chunk.map(function (x) { return x.o; }), cycle: cyc });
      if (!r || r.error || !(r.count > 0)) return;   // Releve Clavier absent, occupe (automatisation) ou refus: plus tard
      chunk.forEach(function (x) { sent[x.k] = x.s; });
      save(TSENT, sent);
    }
    if (cyc) save('kb_cycle_sent', { c: cyc });
  }
  // --- retour: les nouveaux index saisis dans Releve Clavier. Jamais de remplacement d'une lecture deja presente dans RV2. ---
  async function pullBack(P) {
    var r = await P.pull();
    if (!r || r.error || !r.json) return;
    var items; try { items = JSON.parse(r.json); } catch (e) { return; }
    if (!Array.isArray(items) || !items.length) return;
    var sel = document.getElementById('anomalySelect'), applied = 0, conflicts = [], i;
    for (i = 0; i < items.length; i++) {
      var it = items[i], idx = findIdx({ meter: it.meter, contract: it.contract });
      if (idx < 0) continue;
      var m = allMetersData[idx], has = m.current !== '' && m.current != null;
      if (String(it.current || '') === '') {   // anomalie seule (lue dans l'application d'origine)
        var an0 = String(it.anomaly || '').trim();
        if (an0 && sel && (!m.anomaly || m.anomaly === 'RAS')) {
          var h0 = '', k0;
          for (k0 = 0; k0 < sel.options.length; k0++) {
            if (low(sel.options[k0].value) === low(an0) || low(sel.options[k0].text) === low(an0)) { h0 = sel.options[k0].value; break; }
          }
          if (h0) { m.anomaly = h0; m.read = true; if (!m.readAt) m.readAt = it.readAt || new Date().toISOString(); try { await persistCurrentMeter(m); applied++; } catch (e) {} }
        }
        continue;
      }
      if (has) {
        if (String(m.current).trim() !== String(it.current).trim()) conflicts.push({ meter: m.meter, rv2: m.current, kb: it.current });
        continue;
      }
      m.current = String(it.current);
      m.read = true;
      m.readAt = it.readAt || new Date().toISOString();
      m.enteredBy = m.enteredBy || 'Releve Clavier';
      var an = String(it.anomaly || '').trim();
      if (an && sel) {
        var hit = '', k;
        for (k = 0; k < sel.options.length; k++) {
          if (low(sel.options[k].value) === low(an) || low(sel.options[k].text) === low(an)) { hit = sel.options[k].value; break; }
        }
        if (hit) m.anomaly = hit; else if (!m.annotation) m.annotation = 'Clavier: ' + an;
      }
      if (it.annotation && !m.annotation) m.annotation = String(it.annotation);
      try { await persistCurrentMeter(m); applied++; } catch (e) {}
    }
    if (conflicts.length) save('kb_conflicts', { at: Date.now(), list: conflicts.slice(0, 200) });
    if (applied || conflicts.length) {
      try { updateCounts(); } catch (e) {}
      try { renderCompactCard(); } catch (e) {}
      toast((applied ? applied + ' index recus de Releve Clavier. ' : '') +
        (conflicts.length ? conflicts.length + ' ecart(s) avec Releve Clavier: aucune lecture RV2 remplacee.' : ''), conflicts.length ? 'info' : 'success');
    }
  }
  async function sync() {
    if (busy) return;
    var P = plug(); if (!P) return;
    busy = true;
    try {
      await syncTableNow(P);
      try { await pullBack(P); } catch (e) {}
      var guard = 0;
      while (guard++ < 40) {
        var list = pending().slice(0, 6); if (!list.length) break;
        var items = list.map(function (x) {
          return { meter: String(x.m.meter || ''), contract: String(x.m.contract || x.m.contrat || ''), data: x.m.photo.split(',')[1] };
        });
        var r = await P.send({ items: items });
        var ok = (r && r.ok) || [], sent = load(SENT), miss = load(MISS);
        if (!r || r.error) { break; }   // Releve Clavier absent ou refus: on reessaie plus tard
        list.forEach(function (x) {
          if (ok.indexOf(String(x.m.meter || '')) >= 0) sent[String(x.m.meter)] = x.s; else miss[x.s] = Date.now();
        });
        save(SENT, sent); save(MISS, miss);
        if (!ok.length) break;
      }
    } catch (e) {} finally { busy = false; }
  }
  function later(ms) { clearTimeout(timer); timer = setTimeout(sync, ms); }
  // --- ALIGNEMENT : RV2 = reference de l'inventaire en cours. Releve Clavier prend exactement les nouveaux index de RV2. ---
  function say(m, t) { try { if (typeof showToast === 'function') showToast(m, t || 'info'); } catch (e) {} }
  async function alignNow() {
    var P = plug();
    if (!P) { say('Releve Clavier : pont indisponible.', 'error'); return; }
    if (busy) { say('Synchronisation en cours : réessayez dans un instant.', 'info'); return; }
    try { if (typeof saveCurrentInputs === 'function') saveCurrentInputs(); } catch (e) {}
    var items = [], read = 0, prevMeter = '', i, m, k;
    for (i = 0; i < allMetersData.length; i++) {
      m = allMetersData[i];
      if (!m || m.meter == null || String(m.meter).trim() === '') continue;
      k = String(m.meter);
      var has = !(m.current === '' || m.current == null);
      if (has) read++;
      items.push({ meter: k, contract: String(m.contract || m.contrat || ''), name: String(m.name || ''), address: String(m.address || ''),
        tour: String(m.tour || ''), prev: m.prev === '' || m.prev == null ? '' : String(m.prev),
        current: has ? String(m.current) : '', anomaly: String(m.anomaly || ''), annotation: String(m.annotation || ''),
        readAt: String(m.readAt || ''), added: m.added === true, type: String(m.type || ''), prevMeter: prevMeter });
      prevMeter = k;
    }
    if (items.length < 50) { say('Tableau RV2 incomplet (' + items.length + ' compteurs) : alignement annulé, rien modifié.', 'error'); return; }
    if (!confirm('Smart RV 2 = référence de l\'inventaire en cours.\n\n' +
      '• ' + read + ' compteur(s) lus dans RV2 : leur nouvel index sera copié dans Releve Clavier (valeurs différentes remplacées).\n' +
      '• Tous les autres « Nouvel index » de Releve Clavier seront VIDÉS.\n\n' +
      'Une copie complète de Releve Clavier est faite d\'abord (Documents/Releve/Sauvegardes). Continuer ?')) return;
    busy = true;
    try {
      say('Alignement en cours… ne quittez pas l\'application.', 'info');
      var r = await P.syncTable({ items: items, cycle: cycleNow(), mirror: true });
      if (!r || r.error || r.refused || !(r.count > 0)) { say('Alignement refusé ou Releve Clavier indisponible : rien n\'a été modifié.', 'error'); return; }
      var sent = {};
      for (i = 0; i < allMetersData.length; i++) { m = allMetersData[i]; if (m && m.meter != null && String(m.meter).trim() !== '') sent[String(m.meter)] = tsig(m); }
      save(TSENT, sent);
      var cyc = cycleNow(); if (cyc) save('kb_cycle_sent', { c: cyc });
      say('Releve Clavier aligné sur RV2 : ' + (r.aligned || 0) + ' index copiés/corrigés, ' + (r.cleared || 0) + ' vidés. Copie de sauvegarde faite.', 'success');
    } catch (e) {
      say('Alignement impossible : rien n\'a été confirmé.', 'error');
    } finally { busy = false; }
  }
  window.kbAlignNow = alignNow;
  function alignRow() {
    var pg = document.getElementById('recordsPage'); if (!pg) return;
    var box = pg.querySelector('.v288-new'); if (!box || box.querySelector('#kbAlignRow')) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'kbAlignRow'; b.className = 'v288-row';
    b.innerHTML = '<span class="v288-ic"><svg viewBox="0 0 24 24"><path d="M4 12h16M14 6l6 6-6 6"/></svg></span><span class="v288-row-t"><b>Aligner Releve Clavier sur RV2</b><small>RV2 = référence : mêmes nouveaux index</small></span><svg class="v288-chev" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>';
    b.addEventListener('click', alignNow);
    var z = box.querySelector('#v427Row'); if (z && z.parentNode) z.parentNode.insertBefore(b, z.nextSibling); else box.appendChild(b);
  }
  function alignInit() { alignRow(); setTimeout(alignRow, 900); setTimeout(alignRow, 2500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alignInit); else alignInit();
  var _rr = window.renderRecordsList; if (typeof _rr === 'function' && !_rr.__kba) { var _w = function () { var x = _rr.apply(this, arguments); try { alignRow(); } catch (e) {} return x; }; _w.__kba = 1; window.renderRecordsList = _w; }
  window.kbSyncPhotos = sync;
  // apres une prise de photo
  function wrapCapture() {
    var o = window.capturePhoto; if (typeof o !== 'function' || o.__kbp) return false;
    var w = async function () { var r = await o.apply(this, arguments); later(1200); return r; };
    w.__kbp = 1; window.capturePhoto = w; return true;
  }
  function wrapExport() {
    var o = window.exportToZip; if (typeof o !== 'function' || o.__kbp) return false;
    var w = function () { try { sync(); } catch (e) {} return o.apply(this, arguments); };
    w.__kbp = 1; window.exportToZip = w; return true;
  }
  var n = 0, t = setInterval(function () { wrapCapture(); wrapExport(); if (++n > 40) clearInterval(t); }, 1500);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') later(2500); });
  setTimeout(sync, 9000);
  // quasi temps reel: toutes les 60 s tant que RV2 est a l'ecran (RV2 ne peut rien faire en arriere-plan)
  setInterval(function () { if (document.visibilityState === 'visible') sync(); }, 60000);
})();
