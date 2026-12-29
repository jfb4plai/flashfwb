// FlashPLAI — règles de la pause jeu (logique pure, sans écran ni réseau).
// Chargée par index.html (variable globale FlashGames) et testée par tests/games.test.js (Node).
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.FlashGames=factory();
})(typeof self!=='undefined'?self:this,function(){

  // Règles décidées avec l'enseignant. Les vies s'accumulent sans limite.
  const RULES={studyMs:25*60000,gameMs:3*60000,livesPerStudy:5,startLives:3,skipCost:.5};
  const FORMULA=/\$\S(?:[^$\n]*?\S)?\$/;
  const STOP=new Set(['de','du','des','d','la','le','les','l','un','une','et','ou','en','au','aux','a','non','par','pour','sur','sous']);

  // ===== Temps d'étude et vies (tous paquets confondus, gardés sur l'appareil, sans aucun nom) =====
  function newState(startLives){return{ms:0,lives:startLives,ready:false}}
  function cleanState(s,startLives){
    if(!s||typeof s!=='object')return newState(startLives);
    const n=(v,d)=>Number.isFinite(v)&&v>=0?v:d;
    return{ms:Math.min(n(s.ms,0),RULES.studyMs),lives:Math.floor(n(s.lives,startLives)*2)/2,ready:!!s.ready};
  }
  // Ajoute du temps d'étude. À 25 minutes : 5 vies de plus et une partie disponible ; le compteur attend ensuite la partie.
  function addStudy(s,ms){
    if(s.ready||!(ms>0))return s;
    const t=s.ms+ms;
    if(t<RULES.studyMs)return{...s,ms:t};
    return{ms:RULES.studyMs,lives:s.lives+RULES.livesPerStudy,ready:true};
  }
  function startGame(s){return{...s,ms:0,ready:false}}
  function loseLife(s,cost=1){return{...s,lives:Math.max(0,s.lives-cost)}}
  function livesText(n){const w=Math.floor(n),h=n>w;return(w||!h?w:'')+(h?'½':'')+' vie'+(n>=2?'s':'')}
  function minutesLeft(s){return s.ready?0:Math.max(1,Math.ceil((RULES.studyMs-s.ms)/60000))}

  // ===== Textes =====
  // Accents et majuscules ignorés ; espaces, traits d'union et apostrophes rendus équivalents.
  function norm(t){
    return String(t||'').toLowerCase().replace(/œ/g,'oe').replace(/æ/g,'ae').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
      .replace(/[\s\-\u2010-\u2015'\u2019]+/g,' ').replace(/[.!?…]+$/,'').trim();
  }
  function sameAnswer(a,b){const x=norm(a);return !!x&&x===norm(b)}
  // Bonne réponse, mais avec au moins un trait d'union oublié
  const dashes=t=>(String(t||'').match(/[\-\u2010-\u2015]/g)||[]).length;
  function hyphenMissed(given,answer){return sameAnswer(given,answer)&&dashes(given)<dashes(answer)}
  const stem=w=>norm(w).replace(/[sx]$/,'');
  // Cache dans l'indice les mots de la réponse (« Mur extérieur… » pour « Mur de façade »)
  function mask(clue,answer){
    const keys=new Set((String(answer||'').match(/[\p{L}\p{N}]+/gu)||[]).filter(w=>!STOP.has(norm(w))&&w.length>1).map(stem));
    if(!keys.size||FORMULA.test(clue||''))return clue||'';
    return String(clue||'').replace(/[\p{L}\p{N}]+/gu,w=>keys.has(stem(w))?'____':w);
  }
  function firstLetter(t){const m=String(t||'').match(/[\p{L}\p{N}]/u);return m?m[0].toLocaleUpperCase('fr'):''}

  function shuffle(a,rnd){const r=rnd||Math.random;a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}

  // ===== Cartes -> donnée et réponses =====
  // target : face du mot cible ('a' réponse, 'q' question). La 3e face est une 2e réponse.
  function toItem(c,target){
    const q={text:(c.question||'').trim(),img:c.qImg||c.qImgUrl||null};
    const a={text:(c.answer||'').trim(),img:c.aImg||c.aImgUrl||null};
    const x={text:(c.xText||'').trim(),img:c.xImg||c.xImgUrl||null};
    const given=target==='q'?a:q,word=target==='q'?q:a;
    return{id:c.id,given,answers:[word,x].filter(f=>f.text||f.img)};
  }
  // ===== Face présentée en premier (réglage du paquet) =====
  // first : 'q' question, 'a' réponse, 'x' 3e face seule, 'qx' la donnée et la 3e face ensemble.
  // Une carte sans 3e face reste présentée comme avant avec 'x' et 'qx'. Renvoie les côtés visibles d'abord, puis à découvrir.
  function faces(c,target,first){
    const x=!!((c.xText||'').trim()||c.xImg||c.xImgUrl),word=target==='q'?'q':'a',other=word==='q'?'a':'q';
    if(first==='a')return{front:['a'],back:x?['q','x']:['q']};
    if(x&&first==='x')return{front:['x'],back:[word,other]};
    if(x&&first==='qx')return{front:[other,'x'],back:[word]};
    return{front:['q'],back:x?['a','x']:['a']};
  }
  // Mêmes cartes pour les jeux et les mots à écrire : la donnée devient la 3e face, ou la donnée et la 3e face.
  // Le mot cible reste toujours à trouver : 'q' et 'a' ne changent donc rien ici. Les cartes d'origine ne sont pas modifiées.
  function orient(cards,target,first){
    if(first!=='x'&&first!=='qx')return cards;
    const g=target==='q'?{t:'answer',i:'aImg',u:'aImgUrl'}:{t:'question',i:'qImg',u:'qImgUrl'};
    return cards.map(c=>{
      if(!((c.xText||'').trim()||c.xImg||c.xImgUrl))return c;
      if(first==='x')return{...c,[g.t]:c.xText||'',[g.i]:c.xImg||null,[g.u]:c.xImgUrl||null,xText:c[g.t]||'',xImg:c[g.i]||null,xImgUrl:c[g.u]||null};
      const xi=c.xImg||c.xImgUrl;
      return{...c,[g.t]:[c[g.t],c.xText].map(t=>(t||'').trim()).filter(Boolean).join(' · '),[g.i]:xi?c.xImg||null:c[g.i]||null,[g.u]:xi?c.xImgUrl||null:c[g.u]||null,xText:'',xImg:null,xImgUrl:null};
    });
  }
  // Une réponse que l'on peut écrire ou recomposer : un mot ou un terme court, sans formule
  function writable(t){return !!t&&!FORMULA.test(t)&&t.length<=40&&t.split(/\s+/).length<=5&&/\p{L}{2}/u.test(t)}
  // Questions des jeux où l'on produit le mot : une par réponse, avec les indices dans l'ordre
  function questions(cards,target){
    const out=[];
    for(const c of cards){
      const it=toItem(c,target);
      it.answers.forEach((f,i)=>{
        if(!writable(f.text))return;
        const other=it.answers[1-i];
        const clues=[{text:mask(it.given.text,f.text),img:it.given.img}];
        if(other&&other.img)clues.push({text:'',img:other.img});
        else if(other&&!writable(other.text))clues.push({text:mask(other.text,f.text),img:null});
        clues.push({text:'Première lettre : '+firstLetter(f.text),img:null});
        out.push({id:it.id,answer:f.text,clues});
      });
    }
    return out;
  }
  // Morceaux à remettre en ordre : les lettres d'un mot, ou les mots d'un terme
  function pieces(answer,rnd){
    const words=answer.split(/[\s\-\u2010-\u2015]+/).filter(Boolean);
    const byWord=words.length>1;
    const right=byWord?words.map(w=>w.toLocaleUpperCase('fr')):[...answer.toLocaleUpperCase('fr')].filter(ch=>/[\p{L}\p{N}]/u.test(ch));
    let mixed=shuffle(right,rnd);
    // jamais déjà dans le bon ordre, si un autre ordre existe
    if(new Set(right).size>1)for(let k=0;k<20&&mixed.join('|')===right.join('|');k++)mixed=shuffle(right,rnd);
    if(new Set(right).size>1&&mixed.join('|')===right.join('|'))mixed=[...right.slice(1),right[0]];
    return{byWord,right,mixed};
  }
  function lettersOk(q){const p=pieces(q.answer);return p.byWord?p.right.length<=6:p.right.length>=3&&p.right.length<=16}

  // Manche du jeu des paires : au plus 4 réponses à relier, sans donnée ni réponse en double
  function pairRound(cards,target,rnd){
    const left=[],right=[],seen=new Set();
    for(const c of shuffle(cards,rnd)){
      const it=toItem(c,target);
      if(!(it.given.text||it.given.img)||!it.answers.length||right.length+it.answers.length>4)continue;
      const key=f=>f.text?norm(f.text)+'|'+(f.img||''):'|'+f.img;
      const keys=[key(it.given),...it.answers.map(key)];
      if(new Set(keys).size<keys.length||keys.some(k=>seen.has(k)))continue;
      keys.forEach(k=>seen.add(k));
      const all=it.answers.map(f=>f.text).join(' ');
      left.push({id:it.id,text:mask(it.given.text,all),img:it.given.img,n:it.answers.length});
      it.answers.forEach((f,i)=>right.push({id:it.id,k:it.id+':'+i,text:f.text,img:f.img}));
      if(right.length===4)break;
    }
    return{left,right:shuffle(right,rnd)};
  }

  // ===== Fin de paquet : écrire les mots classés « Maîtrisé » =====
  // done = {id de carte: date (ms) de la note au moment où le mot a été bien écrit}. Une carte étudiée depuis est à réécrire.
  const seenMs=c=>Date.parse(c.lastSeen)||0;
  function verified(c,done){return !!done&&done[c.id]===seenMs(c)}
  // Vide tant qu'une carte n'est pas « Maîtrisé ». Les réponses sans mot à écrire (image, formule, phrase) ne sont pas demandées.
  function toCheck(cards,target,done){
    if(!cards.length||cards.some(c=>c.box!==3))return[];
    const out=[];
    for(const c of cards){
      if(verified(c,done))continue;
      const it=toItem(c,target),answers=it.answers.map(f=>f.text).filter(writable);
      const clue={text:mask(it.given.text,answers.join(' ')),img:it.given.img};
      if(answers.length&&(clue.text||clue.img))out.push({id:it.id,clue,answers});
    }
    return out;
  }
  // Rang de la réponse reconnue (deux réponses : dans l'ordre que l'on veut), ou -1
  function matchAnswer(answers,typed){return answers.findIndex(a=>sameAnswer(typed,a))}

  // Jeux possibles avec ces cartes, puis tirage au sort
  function available(cards,target){
    const q=questions(cards,target),g=[];
    if(q.length)g.push('mot');
    if(pairRound(cards,target).left.length>=2)g.push('paires');
    if(q.some(lettersOk))g.push('lettres');
    return g;
  }
  function draw(cards,target,rnd){const g=available(cards,target);return g.length?g[Math.floor((rnd||Math.random)()*g.length)]:null}

  function clock(ms){const s=Math.max(0,Math.ceil(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}

  return{RULES,newState,cleanState,addStudy,startGame,loseLife,livesText,minutesLeft,norm,sameAnswer,hyphenMissed,mask,firstLetter,shuffle,toItem,writable,questions,pieces,lettersOk,pairRound,available,draw,clock,seenMs,toCheck,matchAnswer,faces,orient};
});
