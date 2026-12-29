// Tests de la logique hors ligne de FlashPLAI. Lancer : node tests/offline.test.js
const assert=require('assert');
const F=require('../offline-core.js');
let n=0;
function t(name,fn){try{fn();n++;console.log('ok   '+name)}catch(e){console.error('ECHEC '+name+'\n  '+e.message);process.exitCode=1}}

t('clé élève : casse, espaces et code normalisés',()=>{
  assert.strictEqual(F.studentKey(' fwb-ab12 ','  Sophie   Dupont '),'FWB-AB12|sophie dupont');
  assert.strictEqual(F.studentKey('FWB-AB12','SOPHIE DUPONT'),F.studentKey('fwb-ab12','sophie dupont'));
});

t('clé de file : une entrée par carte et par élève',()=>{
  assert.notStrictEqual(F.outboxKey('FWB-AB12','Léa','c1'),F.outboxKey('FWB-AB12','Léa','c2'));
  assert.strictEqual(F.outboxKey('FWB-AB12','Léa','c1'),F.outboxKey('fwb-ab12','léa','c1'));
});

t('la réponse la plus récente gagne',()=>{
  const a={card_id:'c1',box:3,last_seen:'2026-11-24T10:00:00Z'};
  const b={card_id:'c1',box:1,last_seen:'2026-11-24T11:00:00Z'};
  assert.strictEqual(F.newest(a,b),b);assert.strictEqual(F.newest(b,a),b);
  assert.strictEqual(F.newest(null,a),a);
});

t('égalité d\'horodatage : la nouvelle réponse l\'emporte',()=>{
  const a={card_id:'c1',box:3,last_seen:'2026-11-24T10:00:00Z'};
  const b={card_id:'c1',box:2,last_seen:'2026-11-24T10:00:00Z'};
  assert.strictEqual(F.newest(a,b),b);
});

t('boîtes courantes : serveur + file en attente',()=>{
  const server=[{card_id:'c1',box:2,last_seen:'2026-11-24T10:00:00Z'},{card_id:'c2',box:3,last_seen:'2026-11-24T10:00:00Z'}];
  const pending=[{card_id:'c1',box:3,last_seen:'2026-11-24T12:00:00Z'},{card_id:'c3',box:1,last_seen:'2026-11-24T12:00:00Z'},
                 {card_id:'c2',box:1,last_seen:'2026-11-24T09:00:00Z'}];
  const r=F.currentBoxes(server,pending);
  assert.strictEqual(r.c1.box,3);          // l'attente est plus récente
  assert.strictEqual(r.c2.box,3);          // l'attente est plus ancienne : le serveur reste
  assert.strictEqual(r.c3.box,1);          // carte connue seulement de l'appareil
});

t('boîtes courantes : entrées vides',()=>{
  assert.deepStrictEqual(F.currentBoxes(undefined,undefined),{});
  assert.deepStrictEqual(F.currentBoxes([],[]),{});
});

t('adopter le serveur seulement s\'il est plus récent',()=>{
  const cards=[{id:'c1',box:1,lastSeen:'2026-11-24T10:00:00Z'},{id:'c2',box:2,lastSeen:null},{id:'c3',box:3,lastSeen:'2026-11-24T10:00:00Z'}];
  const server=[{card_id:'c1',box:3,last_seen:'2026-11-24T11:00:00Z'},   // plus récent
                {card_id:'c2',box:1,last_seen:'2026-11-23T11:00:00Z'},   // appareil sans date : le serveur sert
                {card_id:'c3',box:1,last_seen:'2026-11-24T09:00:00Z'},   // plus ancien : on garde l'appareil
                {card_id:'zz',box:1,last_seen:'2026-11-24T09:00:00Z'}];  // carte supprimée : ignorée
  const r=F.serverNewer(cards,server);
  assert.deepStrictEqual(r.map(x=>x.id).sort(),['c1','c2']);
  assert.strictEqual(r.find(x=>x.id==='c1').box,3);
});

t('découpage en lots',()=>{
  assert.deepStrictEqual(F.chunk([1,2,3,4,5],2),[[1,2],[3,4],[5]]);
  assert.deepStrictEqual(F.chunk([],200),[]);
});

t('erreur réseau reconnue, refus du serveur non',()=>{
  assert.ok(F.isNetworkError(new TypeError('Failed to fetch')));
  assert.ok(F.isNetworkError({message:'NetworkError when attempting to fetch resource.'}));
  assert.ok(F.isNetworkError({message:'Délai dépassé (30s)'}));
  assert.ok(!F.isNetworkError({message:'permission denied for function flash_student_sync',code:'42501'}));
  assert.ok(!F.isNetworkError(null));
});

t('adresses d\'images : http(s) seulement, sans doublon',()=>{
  const cards=[{qImgUrl:'https://static.arasaac.org/a.png',aImgUrl:'data:image/png;base64,AAA'},
               {q_img:'https://static.arasaac.org/a.png',a_img:'http://x/b.jpg'},{q_img:null}];
  assert.deepStrictEqual(F.imageUrlsOf(cards).sort(),['http://x/b.jpg','https://static.arasaac.org/a.png']);
});

t('taille lisible',()=>{
  assert.strictEqual(F.fmtSize(512),'512 o');
  assert.strictEqual(F.fmtSize(2048),'2 Ko');
  assert.strictEqual(F.fmtSize(2.5*1048576),'2,5 Mo');
});

t('formules détectées, prix en euros non',()=>{
  assert.ok(F.hasFormula([{question:'Aire',answer:'$c^2$'}]));
  assert.ok(!F.hasFormula([{question:'Prix',answer:'5 € et 6 €'}]));
  assert.ok(!F.hasFormula([{question:'a',answer:'b'}]));
});

t('bandeau : quatre états',()=>{
  assert.strictEqual(F.badgeText({online:false,pending:0}),'Hors ligne · rien à envoyer');
  assert.strictEqual(F.badgeText({online:false,pending:12}),'Hors ligne · 12 réponses à envoyer');
  assert.strictEqual(F.badgeText({online:true,pending:1}),'1 réponse à envoyer');
  assert.ok(/^Synchronisé à \d\d h \d\d$/.test(F.badgeText({online:true,pending:0,syncedAt:Date.now()})));
  assert.ok(/non valide/.test(F.badgeText({online:true,pending:3,problem:'expired'})));
  assert.ok(/Prénom non accepté : 2 réponses/.test(F.badgeText({online:true,pending:2,problem:'codes_only'})));
});

t('modification : casse, espaces, ponctuation finale = rien de visible',()=>{
  assert.strictEqual(F.changeKind('Capitale de la Belgique ?','Bruxelles','capitale  de la Belgique','Bruxelles.'),'same');
});
t('modification : faute de frappe = correction',()=>{
  assert.strictEqual(F.changeKind('Capitale ?','Bruxelle','Capitale ?','Bruxelles'),'fix');
});
t('modification : un chiffre change = sens changé',()=>{
  assert.strictEqual(F.changeKind('Année de la bataille ?','1914','Année de la bataille ?','1941'),'meaning');
});
t('modification : mot remplacé = sens changé',()=>{
  assert.strictEqual(F.changeKind('Animal ?','chat','Animal ?','chien'),'meaning');
});
t('modification : petite retouche dans une longue phrase = correction',()=>{
  const l='Le verbe s\'accorde avec son sujet, qui peut se trouver loin du verbe dans la phrase';
  assert.strictEqual(F.changeKind('Règle ?',l,'Règle ?',l.replace('loin','éloigné')),'fix');
});
t('modification : réponse entièrement réécrite = sens changé',()=>{
  assert.strictEqual(F.changeKind('Q','Le soleil se lève à l\'est','Q','Paris est une ville'),'meaning');
});

t('3e face : lecture de la base, vide = carte à 2 faces',()=>{
  const vide={xText:'',xImg:null,xImgUrl:null};
  assert.deepStrictEqual(F.readFace3(null),vide);
  assert.deepStrictEqual(F.readFace3(undefined),vide);
  assert.deepStrictEqual(F.readFace3({text:'  ',img:''}),{...vide,xText:'  '});
  assert.deepStrictEqual(F.readFace3({text:'chantier',img:'https://x.be/a.png'}),{xText:'chantier',xImg:null,xImgUrl:'https://x.be/a.png'});
  assert.deepStrictEqual(F.readFace3({img:'data:image/png;base64,AA'}),{xText:'',xImg:'data:image/png;base64,AA',xImgUrl:null});
});

t('3e face : écriture, rien à garder = null',()=>{
  assert.strictEqual(F.writeFace3({xText:'  '}),null);
  assert.strictEqual(F.writeFace3({}),null);
  assert.deepStrictEqual(F.writeFace3({xText:' mur '}),{text:'mur',img:null});
  assert.deepStrictEqual(F.writeFace3({xText:'',xImgUrl:'https://x.be/a.png'}),{text:'',img:'https://x.be/a.png'});
});

t('3e face : une cellule importée est une image si c\'est une adresse, sinon un texte',()=>{
  assert.deepStrictEqual(F.cellFace3(' https://x.be/a.png '),{xText:'',xImgUrl:'https://x.be/a.png'});
  assert.deepStrictEqual(F.cellFace3('mur de briques'),{xText:'mur de briques',xImgUrl:null});
  assert.deepStrictEqual(F.cellFace3('javascript:alert(1)'),{xText:'javascript:alert(1)',xImgUrl:null});
  assert.strictEqual(F.cellFace3('  '),null);
});

t('3e face : une image intégrée au fichier (data:image) devient l\'image, le reste reste du texte',()=>{
  const d='data:image/jpeg;base64,/9j/4AAQ+w==';
  assert.deepStrictEqual(F.cellFace3(d),{xText:'',xImgUrl:d});
  assert.deepStrictEqual(F.readFace3(F.writeFace3(F.cellFace3(d))),{xText:'',xImg:d,xImgUrl:null});
  for(const mauvais of ['data:text/html;base64,PGI+','data:image/svg+xml;base64,PHN2Zz4=','data:image/png;base64,AA" onerror="x'])
    assert.deepStrictEqual(F.cellFace3(mauvais),{xText:mauvais,xImgUrl:null});
  assert.strictEqual(F.changeKind('q','a','q','a','',''),'same');
});

t('3e face : images et formules prises en compte pour le hors ligne',()=>{
  assert.deepStrictEqual(F.imageUrlsOf([{q_img:null,face3:{img:'https://x.be/a.png'}},{face3:null},{xImgUrl:'https://x.be/b.png'}]),['https://x.be/a.png','https://x.be/b.png']);
  assert.strictEqual(F.hasFormula([{question:'a',answer:'b',face3:{text:'$x^2$'}}]),true);
  assert.strictEqual(F.hasFormula([{question:'a',answer:'b',face3:null}]),false);
});

t('modification : ajouter ou retirer une 3e face ne touche pas la progression, la changer oui',()=>{
  assert.strictEqual(F.changeKind('q','a','q','a','','mur porteur'),'same');
  assert.strictEqual(F.changeKind('q','a','q','a','mur porteur',''),'same');
  assert.strictEqual(F.changeKind('q','a','q','a','mur porteur','cloison'),'meaning');
  assert.strictEqual(F.changeKind('q','a','q','a'),'same');
});

console.log('\n'+n+' tests passés'+(process.exitCode?' — AVEC ÉCHECS':''));
