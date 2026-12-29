// Tests des règles de la pause jeu. Lancer : node tests/games.test.js
const assert=require('assert');
const G=require('../games-core.js');
let n=0;
function t(name,fn){try{fn();n++;console.log('ok   '+name)}catch(e){console.error('ECHEC '+name+'\n  '+e.message);process.exitCode=1}}
const M=60000,card=(id,q,a,x)=>({id,question:q,answer:a,...x});
const mur=card('1','Mur extérieur constituant une façade du bâtiment.','Mur de façade');
const assise=card('2',"Rangée horizontale d'éléments de maçonnerie.",'Assise');
const pignon=card('3',"Mur d'extrémité d'un bâtiment.",'Pignon');

t('les minutes d\'étude s\'additionnent ; à 25 minutes, 5 vies et une partie',()=>{
  let s=G.newState(3);
  s=G.addStudy(s,10*M);assert.deepStrictEqual([s.lives,s.ready,G.minutesLeft(s)],[3,false,15]);
  s=G.addStudy(s,15*M);assert.deepStrictEqual([s.lives,s.ready],[8,true]);
  s=G.addStudy(s,60*M);assert.strictEqual(s.lives,8,'pas de nouvelles vies tant que la partie n\'est pas jouée');
  s=G.startGame(s);assert.deepStrictEqual([s.ms,s.ready,s.lives],[0,false,8]);
});
t('vies accumulées sans limite',()=>{
  let s=G.newState(3);for(let i=0;i<10;i++)s=G.startGame(G.addStudy(s,25*M));
  assert.strictEqual(s.lives,53);
});
t('après 0 vie, étudier permet de rejouer',()=>{
  let s={ms:0,lives:1,ready:false};s=G.loseLife(s);s=G.loseLife(s);assert.strictEqual(s.lives,0);
  assert.strictEqual(G.addStudy(s,25*M).lives,5);
});
t('passer retire une demi-vie, gardée à la réouverture',()=>{
  let s={ms:0,lives:3,ready:false};s=G.loseLife(s,G.RULES.skipCost);assert.strictEqual(s.lives,2.5);
  assert.strictEqual(G.cleanState(s,3).lives,2.5);assert.strictEqual(G.addStudy(s,25*M).lives,7.5);
  assert.strictEqual(G.loseLife({...s,lives:.5},G.RULES.skipCost).lives,0);
  assert.strictEqual(G.livesText(3),'3 vies');assert.strictEqual(G.livesText(2.5),'2½ vies');assert.strictEqual(G.livesText(1.5),'1½ vie');assert.strictEqual(G.livesText(.5),'½ vie');assert.strictEqual(G.livesText(0),'0 vie');
});
t('trait d\'union oublié : accepté, mais signalé',()=>{
  assert.ok(G.sameAnswer('porte a faux','Porte-à-faux'));
  assert.ok(G.hyphenMissed('porte a faux','Porte-à-faux'));assert.ok(G.hyphenMissed('porte-à faux','Porte-à-faux'));
  assert.ok(!G.hyphenMissed('PORTE-A-FAUX','Porte-à-faux'),'accent et majuscule ne comptent pas');
  assert.ok(!G.hyphenMissed('porte\u2011à\u2011faux','Porte-à-faux'),'autre signe de trait d\'union');
  assert.ok(!G.hyphenMissed('mur-porteur','Mur porteur'));assert.ok(!G.hyphenMissed('poutre','Porte-à-faux'));
});
t('fin de paquet : mots à écrire seulement si tout est « Maîtrisé »',()=>{
  const D='2026-12-29T10:00:00.000Z',c=(id,q,a,o)=>({id,question:q,answer:a,box:3,lastSeen:D,...o});
  const l=[c('1','Pièce au-dessus d\'une baie','Linteau'),c('2','Donnée','Truelle',{xText:'Outil de maçon'}),c('3','Aire','$x^2$')];
  assert.deepStrictEqual(G.toCheck(l,'a').map(x=>[x.id,x.answers]),[['1',['Linteau']],['2',['Truelle','Outil de maçon']]]);
  assert.deepStrictEqual(G.toCheck([...l,c('4','q','Mur',{box:2})],'a'),[]);assert.deepStrictEqual(G.toCheck([],'a'),[]);
  // déjà écrit, y compris si le serveur écrit la date autrement ; étudié depuis : à réécrire
  const done={1:G.seenMs(l[0])};
  assert.deepStrictEqual(G.toCheck([{...l[0],lastSeen:'2026-12-29T10:00:00+00:00'},l[1]],'a',done).map(x=>x.id),['2']);
  assert.strictEqual(G.toCheck([{...l[0],lastSeen:'2026-12-30T10:00:00Z'}],'a',done).length,1);
  assert.strictEqual(G.matchAnswer(['Truelle','Outil de maçon'],'outil de macon'),1);assert.strictEqual(G.matchAnswer(['Truelle'],'truele'),-1);
  assert.strictEqual(G.toCheck([c('5','Linteau','Barre')],'q')[0].answers[0],'Linteau');
});
t('face présentée en premier : ordre des faces',()=>{
  const c={question:'Déf',answer:'Bloc creux',xImgUrl:'i.png'},d={question:'Déf',answer:'Mur'};
  const f=(k,t,o)=>{const r=G.faces(k,t,o);return r.front.join('+')+'>'+r.back.join('+')};
  assert.deepStrictEqual(['q',undefined,'x','qx','a'].map(o=>f(c,'a',o)),['q>a+x','q>a+x','x>a+q','q+x>a','a>q+x']);
  assert.deepStrictEqual(['q','x','qx','a'].map(o=>f(d,'a',o)),['q>a','q>a','q>a','a>q'],'sans 3e face : comme avant');
  assert.deepStrictEqual([f(c,'q','x'),f(c,'q','qx')],['x>q+a','a+x>q']);
});
t('face présentée en premier : jeux et mots à écrire',()=>{
  const c={id:'1',question:'Bloc comportant des alvéoles qui diminuent son poids tout en conservant sa résistance.',answer:'Bloc creux',xImgUrl:'i.png',box:3,lastSeen:'2026-12-29T10:00:00Z'},copy={...c};
  assert.strictEqual(G.orient([c],'a','q')[0],c);assert.strictEqual(G.orient([c],'a','a')[0],c);
  const x=G.orient([c],'a','x');assert.deepStrictEqual(G.questions(x,'a').map(q=>[q.answer,q.clues[0].text,q.clues[0].img]),[['Bloc creux','','i.png']]);
  assert.ok(/^____ comportant/.test(G.questions(x,'a')[0].clues[1].text),'la définition masquée est le 2e indice');
  assert.deepStrictEqual(G.toCheck(x,'a').map(k=>[k.answers,k.clue.img]),[[['Bloc creux'],'i.png']]);
  const b=G.toCheck(G.orient([c],'a','qx'),'a')[0];assert.ok(b.clue.img==='i.png'&&/alvéoles/.test(b.clue.text)&&b.answers.length===1);
  assert.deepStrictEqual(c,copy,'carte d\'origine intacte');
  assert.strictEqual(G.orient([{id:'2',question:'q',answer:'a'}],'a','x')[0].question,'q');
});
t('état abîmé ou absent : on repart des vies de départ',()=>{
  assert.deepStrictEqual(G.cleanState(null,3),{ms:0,lives:3,ready:false});
  assert.deepStrictEqual(G.cleanState({ms:'x',lives:-2,ready:1},4),{ms:0,lives:4,ready:true});
  assert.strictEqual(G.cleanState({ms:5,lives:0},3).lives,0);
});
t('accents et majuscules ignorés, autre mot refusé',()=>{
  assert(G.sameAnswer('EBRASEMENT','Ébrasement'));assert(G.sameAnswer(' mortier colle ','Mortier-colle'));
  assert(G.sameAnswer("membrane d’etancheite","Membrane d'étanchéité"));
  assert(!G.sameAnswer('assises','Assise'));assert(!G.sameAnswer('',''));
});
t('les mots de la réponse sont masqués dans l\'indice',()=>{
  assert.strictEqual(G.mask(mur.question,mur.answer),'____ extérieur constituant une ____ du bâtiment.');
  assert.strictEqual(G.mask('Espace ventilé situé entre le sol','Vide ventilé'),'Espace ____ situé entre le sol');
  assert.strictEqual(G.mask('Disposition des murs','Assise'),'Disposition des murs');
});
t('indices : la donnée, puis l\'image, puis la première lettre',()=>{
  const q=G.questions([{...assise,xImgUrl:'i.png'}],'a');
  assert.strictEqual(q.length,1);assert.deepStrictEqual(q[0].clues.map(c=>c.img||c.text),[assise.question,'i.png','Première lettre : A']);
});
t('1 donnée et 2 réponses à écrire = 2 mots',()=>{
  assert.deepStrictEqual(G.questions([{...assise,xText:'Rang'}],'a').map(q=>q.answer),['Assise','Rang']);
});
t('mot cible côté question',()=>{
  const q=G.questions([card('9','Assise','Rangée horizontale')],'q');
  assert.strictEqual(q[0].answer,'Assise');assert.strictEqual(q[0].clues[0].text,'Rangée horizontale');
});
t('formules et longues phrases écartées des jeux où l\'on écrit',()=>{
  assert.strictEqual(G.questions([card('1','Aire','$a^2$'),card('2','Quoi ?','Une très longue phrase qui ne se recopie pas sur un GSM')],'a').length,0);
});
t('morceaux : lettres pour un mot, mots pour un terme, jamais déjà en ordre',()=>{
  for(let i=0;i<200;i++){
    const a=G.pieces('Baie');assert.strictEqual(a.byWord,false);assert.notStrictEqual(a.mixed.join(''),'BAIE');assert.strictEqual([...a.mixed].sort().join(''),'ABEI');
    const b=G.pieces('Bloc creux');assert.deepStrictEqual(b.mixed,['CREUX','BLOC']);
  }
  assert.strictEqual(G.pieces('Mortier-colle').byWord,true);
});
t('paires : 4 réponses au plus, réponses toutes présentes, pas de doublon',()=>{
  const cs=[...Array(10)].map((_,i)=>card('c'+i,'def '+i,'mot '+i,i%2?{xText:'autre '+i}:{}));cs.push(card('dup','def 0','mot 0'));
  for(let i=0;i<200;i++){
    const r=G.pairRound(cs,'a');assert(r.right.length<=4&&r.left.length>=2);
    assert.strictEqual(r.left.reduce((s,l)=>s+l.n,0),r.right.length);
    assert.strictEqual(new Set(r.right.map(x=>x.text)).size,r.right.length);
    assert(r.right.every(x=>r.left.some(l=>l.id===x.id)));
  }
});
t('tirage au sort parmi les jeux possibles seulement',()=>{
  assert.deepStrictEqual(G.available([mur,assise,pignon],'a'),['mot','paires','lettres']);
  assert.deepStrictEqual(G.available([assise],'a'),['mot','lettres']);
  assert.strictEqual(G.draw([],'a'),null);
  const seen=new Set();for(let i=0;i<200;i++)seen.add(G.draw([mur,assise,pignon],'a'));assert.strictEqual(seen.size,3);
});
t('chrono affiché en minutes et secondes',()=>{
  assert.strictEqual(G.clock(180000),'3:00');assert.strictEqual(G.clock(59001),'1:00');assert.strictEqual(G.clock(-5),'0:00');
});
console.log('\n'+n+' tests passés'+(process.exitCode?' — AVEC ÉCHECS':''));
