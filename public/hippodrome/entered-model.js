// Hippodrome observer. Only user-entered rounds are available here.
// This is an observed-card window, never a reconstruction of the casino shoe.
(function(root){
  'use strict';
  const ranks=['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const suits='CDHS';
  let pending;
  function encode(rd,figures){
    if(rd.problems?.length || !rd.hands.length)return null;
    const d=figures.dealerOf(rd.hands);
    if(!d.cards.length)return null;
    const card=(h,i)=>{
      const r=String(h.cards[i]),s=h.suits?.[i]||'';
      if(!ranks.includes(r) || (s&&!suits.includes(s)))throw Error('Invalid card');
      return {r,s,base:ranks.indexOf(r)*4};
    };
    const dealer=d.cards.map((_,i)=>card(d,i)),groups=new Map();
    for(const h of rd.hands){
      const box=+h.box||1;
      if(!groups.has(box))groups.set(box,[]);
      groups.get(box).push(h);
    }
    const cards=[dealer[0]],openings=[];
    for(const box of [...groups.keys()].sort((a,b)=>a-b)){
      const hands=groups.get(box).sort((a,b)=>(a.hand||1)-(b.hand||1));
      if(hands.some(h=>h.cards.length<2))return null;
      const player=hands.map(h=>h.cards.map((_,i)=>card(h,i)));
      openings.push([player[0][0],player.length>1?player[1][0]:player[0][1],dealer[0]]);
      cards.push(...player.flat());
    }
    cards.push(...dealer.slice(1));
    return {cards,openings,id:rd.id};
  }
  function estimate(rounds,n,figures){
    if(!root.BJFPracticeWeights || !root.BJFPracticeA2)return {message:'Model unavailable. Reconnect and reload to update the offline files.'};
    const rows=[];
    let length=0;
    // Drop older context at a gap or outside the training depth. Never silently
    // reuse a forecast from a previous or invalid round.
    for(let i=rounds.length-1;i>=0;i--){
      const rd=encode(rounds[i],figures);
      if(!rd || length+rd.cards.length>217)break;
      rows.unshift(rd);length+=rd.cards.length;
    }
    if(!rows.length || rows.at(-1).openings.length!==n)return {message:'Check the last round for missing or conflicting cards.'};
    const all=rows.flatMap(r=>r.cards);
    const missing=all.filter(c=>!c.s).length;
    const counts=Array(52).fill(0),recent=counts.slice();
    for(const c of all){
      // A missing suit contributes 1/4 to each suit, never a fabricated card.
      for(let i=0;i<4;i++)counts[c.base+i]+=c.s?Number(suits[i]===c.s):.25;
    }
    for(const c of rows.at(-1).cards){
      for(let i=0;i<4;i++)recent[c.base+i]+=c.s?Number(suits[i]===c.s):.25;
    }
    const history=rows.map(r=>r.openings.map(t=>root.BJFAnalysis2.classify(t).hits));
    const avg=k=>[0,1,2].map(j=>{
      const fractions=history.slice(-k).map(h=>h.map(a=>a[j]).filter(v=>v!=null))
        .filter(h=>h.length).map(h=>h.reduce((a,v)=>a+Number(v),0)/h.length);
      return fractions.length?fractions.reduce((a,v)=>a+v,0)/fractions.length:[.073955,.096761,.007317][j];
    });
    const features=[n/3,length/312,...counts.map(v=>v/6),...recent,...avg(3),...avg(10)];
    // Missing suit tokens use the mean embedding of the rank's four suits.
    const w=root.BJFPracticeWeights,emb=w['emb.weight'].slice();
    const tokens=all.slice(-48).map(c=>{
      if(c.s)return c.base+suits.indexOf(c.s);
      const id=53+c.base/4;
      if(!emb[id])emb[id]=emb[c.base].map((_,i)=>emb.slice(c.base,c.base+4).reduce((a,row)=>a+row[i],0)/4);
      return id;
    });
    const p=root.BJFPracticeA2.predict(Array(48-tokens.length).fill(52).concat(tokens),features,{...w,'emb.weight':emb});
    if(p.some(v=>!Number.isFinite(v)))throw Error('Model output invalid');
    const actual=[0,1,2].map(j=>history.at(-1).some(h=>h[j]==null)?null:history.at(-1).filter(h=>h[j]).length);
    return {p,missing,length,rounds:rows.length,actual};
  }
  function review(rounds,n,figures,scope,currentId){
    try {
      const i=rounds.findIndex(r=>r.id===currentId);
      if(i<0){pending=null;return {message:'This round was not saved. No new estimate.'};}
      const input=rounds.slice(0,i+1),result=estimate(input,n,figures);
      if(!result.p){pending=null;return result;}
      if(pending && pending.scope===scope && pending.n===n && pending.id===input.at(-2)?.id &&
        pending.snapshot===JSON.stringify(input.slice(0,-1))){
        result.previous=pending.p;
      }
      pending={scope,n,id:currentId,p:result.p,snapshot:JSON.stringify(input)};
      return result;
    } catch(e){pending=null;return {message:'Card data could not be scored. Review the entered round.'};}
  }
  root.BJFEnteredModel={estimate,review};
})(globalThis);
