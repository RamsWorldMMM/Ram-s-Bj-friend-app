import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.window=globalThis;
await import('../public/hippodrome/analysis2.js');
await import('../public/practice-weights.js');
await import('../public/practice-analysis2.js');
const a=globalThis.BJFAnalysis2,p=globalThis.BJFPracticeA2;
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' != '+y);
const fresh=p.exact(Array(52).fill(6));
fresh.rates.forEach((v,i)=>close(v,[.07395498,.09676143,.00731651][i]));
fresh.loss.forEach((v,i)=>close(v,[.057878,.059869,.110729][i]));
const hand={box:1,cards:['9','6'],suits:['C','H'],up:'9',up_suit:'S'};
const split={hands:[hand,{...hand,hand:2,cards:['9','Q']}]};
assert.deepEqual(a.observations([split]).hits,[1,1,1]);
assert.deepEqual(a.observations([{hands:[{...hand,up_suit:''}]}]).seen,[1,0,0]);
assert.equal(a.observations([split,split]).repeat,'9–9–9');
assert.equal(a.observations([split,{problems:['bad'],hands:[]}]).skipped,1);
const bets=[{main:700,pairs:100,trilux:100,super3:100},{main:500,pairs:50,trilux:0,super3:100}];
assert.equal(a.plan({bets}).total,350);
assert.equal(a.plan({bets,verdict:'Take a break'}).boxes,0);
assert.equal(a.plan({bets,practice:true,errors:[]}).boxes,2);
assert.equal(a.plan({bets,practice:true,errors:['test']}).boxes,1);
const record={dealer:['9♠','K♥'],shoeNumber:1,shoeRound:1,mode:'practice',cardsRemaining:308,
 boxes:[{wager:{main:100},hands:[{cards:['9♦','9♣']}],decisions:[]}]};
Object.defineProperty(record,'shoeOrder',{get(){throw Error('future card access');}});
assert.ok(p.analyse([record]).forecast.every(v=>v>0&&v<1));
assert.equal(p.analyse([{...record,mode:'live'}]),null);
for(const change of [{resumedAfterReload:1},{shoeRound:4},{cardsRemaining:307},{cardsRemaining:94}]){
 assert.equal(p.analyse([{...record,...change}]).forecast,undefined);
}
await import('../public/hippodrome/entered-model.js');
const live=globalThis.BJFEnteredModel;
const figures={dealerOf:h=>({cards:h[0].dealer,suits:h[0].dealer_suits})};
const r1={id:1,hands:[{...hand,dealer:['9','K'],dealer_suits:['S','H']}]};
const r2={id:2,hands:[{...hand,dealer:['9','K'],dealer_suits:['S','H'],suits:[]}]};
const f1=live.review([r1],1,figures,'A',1);
assert.equal(f1.length,4);
const f2=live.review([r1,r2],1,figures,'A',2);
assert.deepEqual(f2.previous,f1.p);
assert.equal(f2.missing,2);
assert.equal(f2.actual[1],null);
assert.ok(f2.p.every(Number.isFinite));
assert.equal(live.review([r2],1,figures,'B',2).previous,undefined);
assert.equal(live.review([r1],1,figures,'B',9).p,undefined);
assert.equal(live.estimate([{...r1,problems:['invalid']}],1,figures).p,undefined);
if(process.argv[2]){
 const log=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 const result=p.analyse(log);
 const decode=a=>({cards:a.map(c=>c.slice(0,-1)),suits:a.map(c=>'CDHS'['♣♦♥♠'.indexOf(c.slice(-1))])});
 const rounds=log.map(rd=>({id:rd.round,hands:rd.boxes.flatMap(b=>b.hands.map((h,i)=>({
   ...decode(h.cards),box:b.number,hand:i+1,dealer:decode(rd.dealer).cards,dealer_suits:decode(rd.dealer).suits
 })))}));
 const entered=live.estimate(rounds,2,figures);
 entered.p.forEach((v,i)=>close(v,result.forecast[i]));
 console.log('Hippodrome card-entry replay matched practice model');
 result.forecast.forEach((v,i)=>close(v,[.07171688,.09247671,.0070776][i]));
 result.odds.rates.forEach((v,i)=>close(v,[.07382594,.09907002,.0073624][i]));
 result.odds.loss.forEach((v,i)=>close(v,[.05885057,.05145819,.09958256][i]));
 console.log('Latest 18-round replay matched PyTorch and enumerated odds');
}
console.log('Analysis 2 checks passed');
