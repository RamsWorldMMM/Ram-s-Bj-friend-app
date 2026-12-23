// Both result screens use this local, read-only risk review. No wager writes.
(function (root) {
  'use strict';
  const names = ['Pairs', 'TriLux', 'Super3'];
  const keys = ['pairs', 'trilux', 'super3'];
  const rates = [.07395498, .09676143, .00731651];
  const loss = [.057878, .059869, .110729];
  const average = n => (n<0?'average gain ':'average cost ')+money(Math.abs(n));
  const money = n => '£' + n.toLocaleString('en-GB', {maximumFractionDigits: 2});
  const pct = p => (p * 100).toFixed(2) + '%';
  const ranks = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  function classify(cards) {
    const r = cards.map(c => ranks.indexOf(String(c.r)));
    const s = cards.map(c => c.s);
    const pair = r[0] === r[1];
    const sorted = r.slice().sort((a,b) => a-b);
    const straight = new Set(r).size === 3 &&
      (sorted[2]-sorted[0] === 2 || sorted.join() === '0,11,12');
    const trips = pair && r[1] === r[2];
    const known = s.every(v => v && ['C','D','H','S','♣','♦','♥','♠'].includes(v));
    const flush = known && new Set(s).size === 1;
    return {hits:[pair,known ? straight || trips || flush : null,
      known ? trips || (straight && flush) : null],key:sorted.map(i=>ranks[i]).join('–')};
  }
  function observations(rounds) {
    const seen = [0,0,0], hits = [0,0,0];
    let previous = [], repeat = '', skipped = 0;
    for (const rd of rounds) {
      repeat = '';
      if (rd.problems?.length) { skipped++; previous=[]; continue; }
      const boxes = new Map(), current = [];
      for (const h of rd.hands) {
        const id = h.box || 1;
        if (!boxes.has(id)) boxes.set(id,[]);
        boxes.get(id).push(h);
      }
      for (const hands of boxes.values()) {
        hands.sort((a,b)=>(a.hand||1)-(b.hand||1));
        const first = hands[0], second = hands[1] || first;
        const at = (h,i) => ({r:h.cards[i],s:h.suits?.[i]});
        const t = [at(first,0),at(second,hands.length>1 ? 0 : 1),{r:first.up,s:first.up_suit}];
        if (t.some(c=>!ranks.includes(String(c.r)))) {skipped++;continue;}
        const result = classify(t);
        current.push(result.key);
        if (previous.includes(result.key)) repeat = result.key;
        result.hits.forEach((v,i)=>{if(v!==null){seen[i]++;hits[i]+=Number(v);}});
      }
      previous=current;
    }
    return {seen,hits,repeat,skipped};
  }
  function plan(o) {
    const bets = o.bets, n = bets.length;
    const lossRates=o.odds?.loss || loss;
    const sum = key => bets.reduce((a,b)=>a+(key==='super3' && !b.trilux ? 0 : Number(b[key])||0),0);
    const side=keys.map(sum), main=sum('main'), total=side.reduce((a,b)=>a+b,0);
    const pause = o.verdict && o.verdict !== 'Keep playing';
    const boxes = o.shared ? o.shared.count : pause ? 0 : (o.practice && !o.errors.length ? n : Math.min(1,n));
    return {side,main,total,boxes,pause,n,cost:side.reduce((a,b,i)=>a+b*lossRates[i],0)};
  }
  function add(parent,tag,cls,txt) {
    const e=document.createElement(tag);
    e.className=cls;
    if(txt!=null) e.textContent=txt;
    parent.append(e); return e;
  }
  function render(panel,o) {
    const a=plan(o), data=observations(o.rounds);
    const costs=o.odds?.loss || loss;
    const shared=o.shared;
    if (!o.practice && !shared) return;
    if(shared){
      // Behind the Advice (23 Dec): the reasons only. What to do (Ram's note, each
      // box's chips, the session call) is on the first tab, so nothing here repeats it.
      if(a.pause){
        add(panel,'h3','a2-heading',shared.session.verdict);
        add(panel,'p','a2-lead',shared.session.why.join(' '));
      }else{
        add(panel,'h3','a2-heading','Why each bet');
        if(shared.risk?.before)add(panel,'p','a2-lead','Side bets together may cost no more a round than your main bet: about '+money(shared.risk.cap)+'. The costliest per £1 are cut first, in £5 steps.');
      }
      if(!a.pause)shared.played.forEach(i=>{
        if(i===shared.drop)return;
        add(panel,'h4','','Box '+(i+1));
        shared.byBox[i].bets.forEach(b=>{
          if(!b.stake || b.advice==='Off' || b.advice==='Not set')return;
          row(shared.labels[b.key]+' '+money(b.stake),shared.action(b),
            (b.advice==='Reduce' && b.reasons.find(r=>/raised|what you started/i.test(r))) || b.reasons[0] || '',b.advice==='Remove'?'cut':b.advice==='Reduce'?'reduce':'neutral');
        });
      });
      // This round's details (what was out, what changed, his pattern, his limits), moved from the first tab.
      if(o.detailsHTML){add(panel,'h3','a2-heading','This round');panel.insertAdjacentHTML('beforeend',o.detailsHTML);}

    } else {
      const status=a.pause ? o.verdict : 'Lower-risk option';
      add(panel,'h3','a2-heading',status);
      add(panel,'p','a2-lead',a.pause ? o.reason || 'Pause before making another wager.' :
        a.total ? 'Skipping the side bets takes '+money(a.total)+' off the opening stake across '+a.n+(a.n===1?' box.':' boxes.') :
        'Side bets are off. No pattern supports increasing the stake.');
    }
    const d=add(panel,'details','a2-why');
    add(d,'summary','','Why this advice?');
    const model=o.model;
    if(!o.practice){
      const note=add(d,'div','a2-model');
      add(note,'strong','','Experimental estimates · for comparison');
      if(model?.p){
        add(note,'p','',names.map((name,i)=>name+' '+pct(model.p[i])).join(' · '));
        add(note,'small','','Per box · low confidence · '+model.length+' entered cards'+
          (model.missing?' · '+model.missing+' missing suits':''));
      } else add(note,'p','',model?.message||'Model unavailable. Showing risk guidance only.');
    }
    function row(title,action,why,tone) {
      const block=add(panel,'div','a2-row');
      const line=add(block,'div','a2-line');
      add(line,'strong','',title); add(line,'span','a2-tag '+(tone||''),action);
      add(block,'p','',why);
    }
    if(o.practice){
      const off='Keep off';
      row('Boxes · '+a.n,a.pause?'Pause':a.boxes<a.n?'Reduce to 1':'Keep '+a.n,
        a.pause?'No new boxes while paused.':a.boxes<a.n?'One box limits the amount at risk. Extra boxes share the dealer.':o.practice?'Keep the setup steady to compare practice forecasts.':'More boxes increase exposure without improving the odds per hand.','neutral');
      row('Main · '+money(a.main),a.pause?'Pause':a.main?'Don’t raise':'Unset',
        o.errors.length?'Chart reminder: '+o.errors[0]+'.':'Stick to the chart. A recent win doesn’t improve the next deal.','neutral');
      const why=['Matching ranks are uncommon. Recent pairs don’t make another more likely.',
        'A run of straights or flushes hasn’t reliably predicted the next hand.',
        'Trips and straight flushes are rare. This carries the highest average cost per pound.'];
      names.forEach((name,i)=>row(name+' · '+money(a.side[i]),a.side[i] ? (a.pause?'Pause':'Remove') : off,
        a.side[i]?why[i]+' Estimated '+average(a.side[i]*costs[i])+' per round.':
        i===2&&!a.side[1]?'Requires TriLux. Leave both off.':why[i],a.side[i]?'cut':'neutral'));
    }
    add(d,'h4','','Your cards');
    add(d,'p','',o.scope+' · '+o.rounds.length+(o.rounds.length===1?' recorded round. Each':' recorded rounds. Each')+' opening box counts once, including splits.');
    if(data.repeat)add(d,'p','a2-note','The ranks '+data.repeat+' appeared in both latest recorded rounds. That alone cannot identify the shuffle.');
    if(data.skipped || data.seen[1]!==data.seen[0])add(d,'p','','Incomplete or flagged records are excluded where required. Suit-based counts need all three suits.');
    const table=add(d,'table','');
    ['Bet','Observed',o.odds?'Remaining':'Six decks'].forEach((v,i)=>{if(!i)table.createTHead().insertRow();add(table.tHead.rows[0],'th','',v);});
    const tbody=table.createTBody();
    names.forEach((name,i)=>{
      const tr=tbody.insertRow();
      [name,data.seen[i]?data.hits[i]+' / '+data.seen[i]:'No data',pct((o.odds?.rates || rates)[i])].forEach(v=>add(tr,'td','',v));
    });
    add(d,'p','',o.odds?'Remaining chances use only cards already shown in this practice shoe. They assume random dealing.':'Six-deck figures are fresh-shoe chances per box. A hit can pay several bets. Recorded cards cannot reveal the shuffle.');
    add(d,'h4','','How much is at risk?');
    if(shared?.risk) {
      const r=shared.risk;
      add(d,'p','','Estimated loss on all bets per round · '+money(r.oldTotal)+' → '+money(r.newTotal)+'. Opening stakes were '+money(a.main+a.total)+'. Splits and doubles can add more.');
      shared.played.forEach(i=>shared.byBox[i].bets.forEach(b=>{
        if(b.reasons.length>1)add(d,'p','','Box '+(i+1)+' · '+b.label+' · '+b.reasons.slice(1).join(' '));
      }));
    } else add(d,'p','','Opening stakes across all boxes: '+money(a.main+a.total)+'. Side bets alone have an estimated '+average(a.cost)+' per round. Splits and doubles can add more.');
    // (Each box's stakes are on the first tab's box panels: not repeated here.)
    add(d,'h4','','What the model learned');
    add(d,'p','','Across 4,616 held-out practice hands the sequence model did not consistently beat the maths. Confidence in predicting the next cards is low.');
    if(!o.practice){
      if(model?.p){
        add(d,'p','','The practice-trained GRU used '+model.rounds+' recorded round'+(model.rounds===1?'':'s')+
          ', including the latest one. It reads up to 48 recent cards plus rank and suit counts and recent outcomes. It assumes the same number of boxes.');
        if(model.missing)add(d,'p','','Missing suits are averaged across the four suits. Suit-dependent outcomes with incomplete suits are excluded from observed counts. The model uses standard rates if none are known.');
        if(model.previous){
          add(d,'h4','','Previous forecast and this round');
          names.forEach((name,i)=>add(d,'p','',name+' · '+pct(model.previous[i])+' per box · '+
            (model.actual[i]==null?'suits incomplete':model.actual[i]+' of '+a.n+' hit')));
        }
      }
      add(d,'p','','The model sees only your entries. These scores have no verified casino accuracy. Both tabs use the same advice. These estimates cannot override your limits or change a bet.');
    } else if(o.forecast) {
      add(d,'p','','Experimental practice estimates per box, assuming the same box count: '+names.map((name,i)=>name+' '+pct(o.forecast[i])).join(' · ')+'.');
      add(d,'p','','The model uses already dealt cards. Its scores do not change the stake advice.');
    } else add(d,'p','','Practice forecast unavailable until a complete new shoe starts.');
    if(o.lastScore)add(d,'p','',o.lastScore);
    // Beta analytics, moved here from the first tab (23 Dec); still local only (betaOn).
    if(o.betaHTML)panel.insertAdjacentHTML('beforeend',o.betaHTML);
  }
  function mount(host,anchor,end,o) {
    if(!host || !anchor || !end || !o.bets.length)return;
    const panel=document.createElement('div');panel.className='a2-view';panel.hidden=true;
    render(panel,o);
    const old=host.querySelector('.a2-tabs');
    if(old){old.nextElementSibling.replaceWith(panel);old.resetView(panel);return;}
    const tabs=document.createElement('div');tabs.className='a2-tabs';tabs.setAttribute('role','tablist');
    tabs.setAttribute('aria-label','Round review');
    const original=document.createElement('div');
    const prefix=o.practice?'practiceA2':'hippoA2';
    let second=panel;
    function switchTo(i) {
      original.hidden=i===1;second.hidden=i===0;
      [...tabs.children].forEach((t,j)=>{t.tabIndex=i===j?0:-1;t.setAttribute('aria-selected',String(i===j));});
    }
    function setup(el,i){el.id=prefix+'view'+i;el.setAttribute('role','tabpanel');el.setAttribute('aria-labelledby',prefix+i);el.tabIndex=0;}
    [original,panel].forEach((el,i)=>{
      setup(el,i);
      const btn=add(tabs,'button','',i?'Behind the Advice':o.practice?'Round summary':'Quick advisor');
      btn.type='button';btn.id=prefix+i;btn.setAttribute('role','tab');btn.setAttribute('aria-controls',el.id);
      btn.onclick=()=>switchTo(i);
      btn.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?1:1-i;
        switchTo(next);tabs.children[next].focus();
      };
    });
    tabs.resetView=el=>{second=el;setup(el,1);switchTo(0);};
    while(anchor.nextSibling && anchor.nextSibling!==end)original.append(anchor.nextSibling);
    anchor.after(tabs,panel,original);switchTo(0);
  }
  root.BJFAnalysis2={mount,plan,observations,classify};
})(globalThis);
