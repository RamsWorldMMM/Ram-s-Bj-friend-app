// Local practice only. Receives completed rounds, never the game's shoe or shoeOrder.
(function(root){
  'use strict';
  const ranks=['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  function parse(s){
    const r=s.slice(0,-1), i=ranks.indexOf(r), j='♣♦♥♠'.indexOf(s.slice(-1));
    if(i<0 || j<0)throw Error('Unrecognised practice card');
    return {r,s:'CDHS'[j],code:i*4+j};
  }
  const sigmoid=x=>1/(1+Math.exp(-x));
  function predict(seq,x,w){
    const linear=(name,v)=>w[name+'.weight'].map((row,i)=>row.reduce((n,t,k)=>n+t*v[k],w[name+'.bias'][i]));
    const gate=(name,v)=>w['gru.weight_'+name+'_l0'].map((row,i)=>
      row.reduce((n,t,k)=>n+t*v[k],w['gru.bias_'+name+'_l0'][i]));
    let h=Array(20).fill(0);
    for(const code of seq){
      const a=gate('ih',w['emb.weight'][code]),b=gate('hh',h);
      h=h.map((old,i)=>{
        const r=sigmoid(a[i]+b[i]),z=sigmoid(a[20+i]+b[20+i]);
        return (1-z)*Math.tanh(a[40+i]+r*b[40+i])+z*old;
      });
    }
    return linear('out.3',linear('out.0',h.concat(x)).map(t=>Math.max(0,t))).map(sigmoid);
  }
  function exact(count){
    const n=count.reduce((a,v)=>a+v,0), ranks=Array(13).fill(0), suits=Array(4).fill(0);
    count.forEach((v,i)=>{ranks[i>>2]+=v;suits[i%4]+=v;});
    const c2=x=>x*(x-1)/2,c3=x=>x*(x-1)*(x-2)/6;
    let perfect=0,colour=0,mixed=0,trips=0,suited=0,flush=0,straight=0,sf=0,mini=0;
    count.forEach((v,i)=>{
      perfect+=c2(v);suited+=c3(v);
      for(let j=i+1;j<4*((i>>2)+1);j++){
        if([1,2].includes(i%4)===[1,2].includes(j%4))colour+=v*count[j];
        else mixed+=v*count[j];
      }
    });
    for(const v of ranks)trips+=c3(v);
    for(const v of suits)flush+=c3(v);
    for(let i=0;i<12;i++){
      const k=(i+2)%13;
      straight+=ranks[i]*ranks[i+1]*ranks[k];
      for(let j=0;j<4;j++){
        const v=count[i*4+j]*count[(i+1)*4+j]*count[k*4+j];
        sf+=v;if(i===11)mini+=v;
      }
    }
    const p=c2(n),t=c3(n);
    return {rates:[(perfect+colour+mixed)/p,(flush+straight-sf+trips-suited)/t,(trips+sf)/t],
      loss:[1-(31*perfect+11*colour+6*mixed)/p,
        1-(101*mini+36*(sf-mini)+31*trips+11*(straight-sf)+6*(flush-suited-sf))/t,
        1-(271*suited+181*sf+91*(trips-suited))/t]};
  }
  function analyse(log){
    const last=log.at(-1);
    if(!last || last.mode!=='practice')return null;
    const rounds=[], h=[],z=[],cnt=Array(52).fill(0);
    let valid=true,prev=0,remaining=312,tail=[];
    for(const rd of log){
      if(rd.shoeNumber!==last.shoeNumber)continue;
      const dealer=rd.dealer.map(parse),hands=[],hits=[0,0,0];
      if(rd.mode!=='practice'||rd.resumedAfterReload||rd.shoeRound!==prev+1)valid=false;
      prev=rd.shoeRound;
      tail=[dealer[0].code];
      for(const box of rd.boxes){
        const all=box.hands.map(h=>h.cards.map(parse));
        const first=[all[0][0],all.length===1?all[0][1]:all[1][0]];
        root.BJFAnalysis2.classify([...first,dealer[0]]).hits.forEach((v,i)=>hits[i]+=+v);
        for(const c of all.flat())tail.push(c.code);
        hands.push({box:box.number,cards:first.map(c=>c.r),suits:first.map(c=>c.s),up:dealer[0].r,up_suit:dealer[0].s});
      }
      tail.push(...dealer.slice(1).map(c=>c.code));remaining-=tail.length;
      if(remaining!==rd.cardsRemaining)valid=false;
      for(const id of tail)if(++cnt[id]>6)valid=false;
      z.push(...tail);h.push(hits.map(v=>v/rd.boxes.length));rounds.push({hands});
    }
    const bets=last.boxes.map(b=>({...b.wager,number:b.number,super3:b.wager.super}));
    const errors=last.boxes.flatMap(b=>b.decisions.filter(d=>d.correct===false).map(d=>d.hand+' — '+d.recommended));
    const o={practice:true,bets,rounds,errors,scope:'Practice · shoe '+last.shoeNumber};
    if(remaining<=94 || last.cardsRemaining<=94) {
      o.verdict='Shuffle before continuing';o.reason='Cut card reached. The next shoe starts with fresh odds.';
    } else if(valid){
      const recent=Array(52).fill(0);tail.forEach(i=>recent[i]++);
      const avg=k=>[0,1,2].map(j=>h.slice(-k).reduce((a,v)=>a+v[j],0)/Math.min(h.length,k));
      const x=[bets.length/3,z.length/312,...cnt.map(n=>n/6),...recent,...avg(3),...avg(10)];
      o.odds=exact(cnt.map(n=>6-n));
      if(root.BJFPracticeWeights)o.forecast=predict(Array(48).fill(52).concat(z).slice(-48),x,root.BJFPracticeWeights);
    }
    o.actual=h.at(-1);
    return o;
  }
  let pending=null;
  function update(log,session){
    const host=document.getElementById('roundResultPanel');
    if(!host)return;
    const old=host.querySelector('.a2-tabs');
    if(old){old.resetView(old.nextElementSibling);old.hidden=true;}
    if(root.BJF_MODE!=='practice'){pending=null;return;}
    const last=log.at(-1),o=analyse(log);
    if(!o)return;
    if(pending && pending.session===session && pending.round+1===last.round && pending.shoe===last.shoeNumber &&
       pending.n===o.bets.length && o.forecast){
      o.lastScore='Previous forecast vs actual hits across '+pending.n+' boxes: '+
        ['Pairs','TriLux','Super3'].map((s,i)=>s+' '+(pending.p[i]*100).toFixed(2)+'% per box, '+Math.round(o.actual[i]*pending.n)+(Math.round(o.actual[i]*pending.n)===1?' hit':' hits')).join(' · ')+'.';
    }
    if(!pending || pending.session!==session || pending.round!==last.round)
      pending=o.forecast?{session,round:last.round,shoe:last.shoeNumber,n:o.bets.length,p:o.forecast}:null;
    root.BJFAnalysis2.mount(host,host.querySelector('.movement'),document.getElementById('nextRoundDock'),o);
    if(old)old.hidden=false;
  }
  root.BJFPracticeA2={update,analyse,predict,exact};
})(globalThis);
