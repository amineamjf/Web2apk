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
