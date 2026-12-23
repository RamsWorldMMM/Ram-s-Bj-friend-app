import assert from 'node:assert/strict';
await import('../public/hippodrome/figures.js');
const F=globalThis.BJFCardFigures;
function check(stakes,drop){
  const copy=JSON.stringify(stakes);
  const plans=stakes.map(x=>F.advise(null,[],x,{noSim:true,cards:false}));
  const risk=F.combine(plans,stakes.map((_,i)=>i),drop);
  assert.equal(JSON.stringify(stakes),copy);
  const next=plans.map((p,i)=>Object.fromEntries(p.bets.map(b=>[b.key,
    i===drop || b.advice==='Remove'?0:b.advice==='Reduce'?b.to:b.stake])));
  let cost=0;
  next.forEach((x,i)=>{
    assert.ok(!x.super3 || x.trilux);
    for(const k of ['pairs','trilux','super3']){
      assert.ok(x[k]>=0 && x[k]<=stakes[i][k] && x[k]%5===0);
      cost+=x[k]*Math.round(100*F.SIDE_COST_PER_100[k]);
    }
    cost-=68*x.main;
  });
  assert.ok(cost<=0);
  assert.ok(risk.changes.every(c=>c.box-1!==drop));
  return risk;
}
const a={main:1000,pairs:50,trilux:50,super3:50};
const r=check([a]);
assert.deepEqual([r.before,r.cap,r.after,r.oldTotal,r.newTotal],[11.43,6.8,6.44,18.23,13.24]);
assert.deepEqual(r.changes.map(c=>[c.key,c.to]),[['super3',5]]);
assert.equal(check([a,a],1).after,r.after);
assert.equal(check([{...a,main:0}]).after,0);
assert.equal(check([{...a,super3:0}]).changes.length,0);
assert.equal(check([{...a,trilux:0}]).before,2.9);
assert.equal(check([{...a,main:50}]).after,0.29);
for(let j=1;j<=140;j++)check(Array.from({length:1+j%7},(_,i)=>({
  main:50*((i+j)%31),pairs:5*((i+j)%21),trilux:5*((7*i+j)%35),super3:5*((i+3*j)%30)
})));
console.log('Combined limits passed');

// Keep the same last-ten valid rounds as the decision engine. Preserve
// original numbering, split-hand location and inferred actions.
const lookups=Array.from({length:12},(_,i)=>({
  at:String(i).padStart(2,'0'),round:'r'+i,box:2,hand:2,cards:['A','A'],up:'2',
  steps:[0,1,11].includes(i)?[{answer:'P',did:'S',implied:true,situation:'Pair of Aces v 2'}]:[]
}));
lookups[1].cards=Array(7).fill('A');
lookups[1].suits=Array(7).fill('D');
const audited=F.advise({lookups},[],a,{noSim:true,cards:false});
assert.equal(audited.rounds,11);
assert.equal(audited.recent_mistakes,1);
assert.deepEqual(audited.recent_errors,[{id:'r11',no:12,box:2,hand:2,st:lookups[11].steps[0]}]);
console.log('Recent decision history passed');
