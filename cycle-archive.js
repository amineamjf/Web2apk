/* V157 : « Archiver et commencer un nouveau relevé » (Smart RV 2).
   Charge apres kb-bridge.js par le workflow de build. Ne modifie aucune fonction existante :
   ajoute un bouton dans la section « Sauvegarde » du menu et la fonction window.v157ArchiveCycle. */
/* V157 : « Archiver et commencer un nouveau relevé ».
   1) copie de sécurité (sauvegarde automatique) ; sans elle, rien n'est modifié.
   2) copie complète de la tournée dans « Historique des relevés » (photos comprises).
   3) pour chaque compteur lu : le nouvel index est gardé dans m.history (mois de la lecture) pour l'estimation,
      puis devient l'ancien index ; la saisie repart vide. Compteur non lu : ancien index inchangé.
   4) le nouveau cycle est annoncé à Releve Clavier par kb-bridge.js (kb_cycle_forced). */
(function(){
  'use strict';
  var MOIS=['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  var running=false;
  function p2(n){ return n<10?'0'+n:''+n; }
  function cutDay(){ var c=parseInt(localStorage.getItem('kb_cut')||'18',10); return c>0?c:18; }
  function cycleOfDate(d){ var y=d.getFullYear(), mo=d.getMonth()+1; if(d.getDate()<cutDay()){ mo--; if(mo===0){ mo=12; y--; } } return y+'-'+p2(mo); }
  function nextCycle(c){ var a=String(c||'').split('-'), y=Number(a[0]), m=Number(a[1]); if(!(y>0&&m>=1&&m<=12)) return ''; if(++m===13){ m=1; y++; } return y+'-'+p2(m); }
  function isNum(v){ return v!==''&&v!=null&&isFinite(Number(v)); }
  function currentCycle(list){
    var best=0, i, t, forced='', d;
    for(i=0;i<list.length;i++){ var m=list[i]; if(!m||!isNum(m.current)||!m.readAt) continue; t=Date.parse(m.readAt); if(t>best) best=t; }
    try{ forced=localStorage.getItem('kb_cycle_forced')||''; }catch(e){}
    d=cycleOfDate(best?new Date(best):new Date());
    return (forced&&forced>d)?forced:d;
  }
  async function putAll(records){
    var db=await openDataDB();
    var tx=db.transaction(STORE_METER,'readwrite'), store=tx.objectStore(STORE_METER);
    store.clear();
    records.forEach(function(r){ store.put(r); });
    await new Promise(function(res,rej){ tx.oncomplete=res; tx.onerror=function(){ rej(tx.error||new Error('Enregistrement impossible')); }; tx.onabort=function(){ rej(tx.error||new Error('Enregistrement annulé')); }; });
  }
  async function safetyCopy(){
    var ab=window.SRPAutoBackup; if(!ab||typeof ab.snapshot!=='function') return null;
    var id=await ab.snapshot('Avant archivage',false);
    if(!id){ await new Promise(function(r){ setTimeout(r,2000); }); id=await ab.snapshot('Avant archivage',false); }
    return id;
  }
  window.v157ArchiveCycle=async function(){
    if(running) return;
    var list=Array.isArray(allMetersData)?allMetersData:[];
    if(!list.length){ showToast('Aucune tournée à archiver.','warn'); return; }
    var cur=currentCycle(list), nxt=nextCycle(cur);
    if(!nxt){ showToast('Cycle actuel inconnu : rien n’a été modifié.','error'); return; }
    var lus=0; list.forEach(function(m){ if(m&&isNum(m.current)) lus++; });
    if(!confirm('Archiver le relevé '+cur+' ?\n\n'+lus+' index lus sur '+list.length+' compteurs sont gardés dans l’historique de chaque compteur (pour l’estimation).\nNouvel index devient Ancien index, la saisie repart vide.\nCompteurs non lus : Ancien index inchangé.\n\nUne copie de sécurité est faite avant.')) return;
    running=true;
    try{
      setBusy(true,'Archivage','Copie de sécurité…');
      try{ if(typeof window.kbSyncPhotos==='function') await window.kbSyncPhotos(); }catch(e){}
      var bid=await safetyCopy();
      if(!bid){ setBusy(false); showToast('Copie de sécurité impossible : rien n’a été modifié. Réessayez.','error'); return; }
      setBusy(true,'Archivage','Archivage du relevé…');
      var now=new Date();
      var snap={ id:'hist_'+Date.now(), label:'Relevé '+cur, importedAt:now.toISOString(), count:list.length,
                 meters:list.map(function(m){ return JSON.parse(JSON.stringify(m)); }) };
      var db=await openDataDB();
      var tx=db.transaction(STORE_HISTORY,'readwrite'); tx.objectStore(STORE_HISTORY).put(snap);
      await new Promise(function(res,rej){ tx.oncomplete=res; tx.onerror=function(){ rej(tx.error||new Error('Archive impossible')); }; tx.onabort=function(){ rej(tx.error||new Error('Archive annulée')); }; });
      var written=0, kept=0;
      var fresh=list.map(function(m){
        var n=Object.assign({},m);
        if(isNum(m.current)){
          var v=Number(m.current), d=m.readAt?new Date(m.readAt):now; if(isNaN(d.getTime())) d=now;
          var key=MOIS[d.getMonth()];
          n.history=(m.history&&typeof m.history==='object'&&!Array.isArray(m.history))?Object.assign({},m.history):{};
          var old=n.history[key];
          if(typeof old==='number'&&isFinite(old)){ if(old!==v) kept++; } else { n.history[key]=v; written++; }
          n.prev=v;
          if(m.readAt) n.prevReadAt=m.readAt;
        }
        n.current=''; n.read=false; n.anomaly='RAS'; n.annotation='Aucune'; n.photo='';
        delete n.readAt; delete n.enteredBy; delete n.importedRead;
        return n;
      });
      var records=fresh.map(function(m){ var x=normalizeMeter(m); x.id=meterDBId(x); return x; });
      setBusy(true,'Archivage','Enregistrement…');
      await putAll(records);
      allMetersData=records.map(function(r){ var y=Object.assign({},r); delete y.id; return y; });
      try{ localStorage.setItem('kb_cycle_forced',nxt); }catch(e){}
      dataVersion++; filterCache={version:0,eau:null,elec:null};
      setBusy(false);
      try{ updateCounts(); renderControlPage(); switchTab('entryPage'); }catch(e){}
      showToast('Relevé '+cur+' archivé. '+written+' index ajoutés à l’historique'+(kept?' ('+kept+' valeurs de mois déjà présentes conservées)':'')+'. Nouveau cycle : '+nxt+'.','success');
      setTimeout(function(){ try{ if(typeof window.kbSyncPhotos==='function') window.kbSyncPhotos(); }catch(e){} },1500);
    }catch(e){
      setBusy(false);
      showToast('Archivage interrompu : '+(e&&e.message||e)+'. Vérifiez la tournée ; la copie de sécurité est dans « Sauvegardes automatiques ».','error');
    }finally{ running=false; }
  };
})();

(function(){
  'use strict';
  if (typeof document === 'undefined') return;
  function addButton(){
    if (document.getElementById('v157ArchiveBtn')) return true;
    var btns = document.querySelectorAll('.side-menu-btn'), anchor = null, i;
    for (i = 0; i < btns.length; i++) { if ((btns[i].textContent || '').indexOf('Sauvegardes automatiques') >= 0) { anchor = btns[i]; break; } }
    if (!anchor) return false;
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'v157ArchiveBtn'; b.className = 'side-menu-btn';
    b.innerHTML = '<span class="side-menu-icon" aria-hidden="true">🗂️</span><span>Archiver et commencer un nouveau relevé</span>';
    b.onclick = function(){
      var go = function(){ try { closeEntrySideMenu(); } catch (e) {} setTimeout(window.v157ArchiveCycle, 80); };
      if (typeof window.v177Guard === 'function') window.v177Guard(go); else go();
    };
    anchor.parentNode.insertBefore(b, anchor.nextSibling);
    return true;
  }
  var n = 0, t = setInterval(function(){ if (addButton() || ++n > 90) clearInterval(t); }, 1000);
})();
