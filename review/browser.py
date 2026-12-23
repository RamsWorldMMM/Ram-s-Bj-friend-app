import os
from playwright.sync_api import sync_playwright
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import threading,shutil
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory='public'))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as api:
 browser=api.chromium.launch(executable_path=os.environ.get('CHROME') or shutil.which('chromium'),args=[])
 p=browser.new_page(viewport={'width':390,'height':740},service_workers='block')
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:print(m.text[:180]) if m.type=='warning' else None)
 p.set_default_timeout(4000)
 p.route('**/api/**',lambda r:r.abort())
 url='http://127.0.0.1:'+str(server.server_port)
 p.add_init_script("localStorage.setItem('bjfHippo.beta','on')")
 p.goto(url+'/hippodrome/')
 p.click('[data-tab="side"]')
 for k,v in [('main','400'),('pairs','100'),('trilux','0'),('super3','0')]:
  p.click(f'#betCard [data-bset="{k}"][data-v="{v}"]')
 p.click('[data-tab="lookup"]')
 def card(who,r,s):
  k=f'#keys [data-{who}="{r}"]'
  if not p.query_selector(k):p.click('.seg-'+who)
  p.click(k);p.click(f'#pickRow [data-pick-suit="{s}"]')
 for c in [('you','10','S'),('dealer','7','H'),('you','9','D'),('dealer','10','C')]:card(*c)
 assert '£300' in p.inner_text('#popBig')
 def same_plan():
  notes=p.locator('#roundPop .ram-note').all_text_contents()
  assert len(notes)==2 and notes[0]==notes[1],notes
  assert p.locator('#rvBoxes .cs-chip').text_content()==p.locator('#hippoA2view1 .ram-note>strong').text_content()
  quick=p.locator('.pbr-advice .cs-chip').all_text_contents()
  rows=p.locator('#hippoA2view1 .a2-line').evaluate_all("els=>els.map(el=>Array.from(el.children,x=>x.textContent).join(' '))")
  assert quick==rows,(quick,rows)
 same_plan()
 assert 'followed the chart' in p.text_content('#hippoA2view1 .ram-note')
 assert 'Reduce to £45' in p.text_content('#pmFeedback')
 assert 'Reduce to £45' in p.text_content('#hippoA2view1')
 p.click('#hippoA21');p.click('.a2-why summary')
 print(p.inner_text('#hippoA2view1'))
 assert '£100' in p.inner_text('#hippoA2view1')
 assert "Per box · low confidence · 4 entered cards" in p.inner_text("#hippoA2view1")
 assert p.is_hidden('#popReview')
 assert p.eval_on_selector('.pop-box','e=>e.scrollWidth<=e.clientWidth+1')
 p.click('#hippoA20');assert p.is_visible('#popReview')
 p.click('#popNext');assert not p.query_selector('#roundPop')
 for c in [('you','8','H'),('dealer','7','H'),('you','10','S'),('dealer','10','C')]:card(*c)
 p.click('#hippoA21');p.click('.a2-why summary')
 same_plan()
 assert '8 entered cards' in p.inner_text('#hippoA2view1')
 assert 'Previous forecast and this round' in p.inner_text('#hippoA2view1')
 p.click('#popBets');assert p.is_visible('#tab-side')
 for call in ['Take a break','Stop for today']:
  p.click('[data-tab="lookup"]')
  p.evaluate('''call=>{
   const f=window.BJFCardFigures, old=f.advise;
   f.advise=(...args)=>({...old(...args),verdict:call,why:['Test limit']});
  }''',call)
  for c in [('you','9','H'),('dealer','7','H'),('you','10','S'),('dealer','10','C')]:card(*c)
  same_plan()
  assert p.locator('#hippoA2view1 .ram-note>strong').text_content()==call
  assert not p.query_selector('.pbr-advice, #pmExposure')
  p.click('#popBets')
 # Use different stakes on two boxes, with all side bets enabled.
 p.evaluate('''() => {localStorage.clear(); localStorage.setItem('bjfHippo.bets',JSON.stringify([
  {main:400,pairs:100,trilux:50,super3:50},{main:700,pairs:10,trilux:100,super3:100}
 ]))}''')
 p.goto(url+'/hippodrome/')
 p.click('#addBox')
 p.click('[data-box="0"]')
 for c in [('you','10','S'),('you','9','H'),('dealer','7','H'),('you','9','D'),('you','10','D'),('dealer','10','C')]:card(*c)
 p.wait_for_selector('#roundPop')
 same_plan()
 assert len(p.query_selector_all('.pbr-advice .cs-chip'))==8,p.inner_text('#roundPop')
 totals=p.locator('#roundPop .a2-cost').all_text_contents()
 assert len(totals)==2 and totals[0]==totals[1],totals
 assert 'Remove' in totals[0] and '£7.48' in totals[0],totals
 print('Two boxes passed',totals[0])
 # Synthetic chart decisions exercise the two distinct S and P codes.
 p.evaluate("""() => {
   const entries=Array.from({length:7},(_,i)=>({
     id:'t'+i,round:'test'+i,at:new Date(Date.now()-60000*(8-i)).toISOString(),
     box:i===5?2:1,up:i===2?'2':'10', cards:i===2?['A','A']:['Q','Q'],
     steps:i===2?[{situation:'Pair of Aces v 2',did:'S',answer:'P'}]:
           i===5?[{situation:'Pair of 10s v 10',did:'H',answer:'S'}]:[]
   }));
   const db=JSON.parse(localStorage.getItem('bjfReal.v1'));
   const v=Object.values(db.sessions).find(v=>v.lookups.length);
   v.lookups=entries;
   localStorage.setItem('bjfReal.v1',JSON.stringify(db));
   localStorage.removeItem('bjfHippo.round');
 }""")
 p.goto(url+'/hippodrome/')
 if not p.query_selector('[data-box="1"]'):p.click('#addBox')
 p.click('[data-box="0"]')
 for c in [('you','10','S'),('you','Q','H'),('dealer','10','C'),('you','9','D'),('you','Q','D')]:card(*c)
 p.click('[data-box="1"]')
 card('you','Q','C')
 card('dealer','7','S')
 p.wait_for_selector('#roundPop')
 same_plan()
 note=p.inner_text('#hippoA2view0 .ram-note')
 print(note)
 assert '3 mistakes in 8 checked rounds' in note and 'hit twice' in note
 assert 'You stood. Split.' in note and 'Drop to 1 box' in note
 print('hippo passed',errors)
 p.goto(url+'/')
 p.wait_for_timeout(350)
 for i in range(2):
  p.evaluate('dealRound()')
  for _ in range(14):
   p.wait_for_timeout(250)
   if p.evaluate("state.phase==='complete'"):break
   p.evaluate("takeAction('S')")
  print(p.evaluate('[state.phase,window.BJF_MODE,window.BJF_ROUND_LOG?.().length]'),errors)
  p.locator('#practiceA21').evaluate('b=>b.click()')
  p.locator('.a2-why summary').evaluate('b=>b.click()')
  print(p.inner_text('#practiceA2view1')[-440:])
  assert 'Experimental practice' in p.inner_text('#practiceA2view1')
  if i==0:p.evaluate("document.getElementById('returnToBettingBtn').click()")
 assert 'Previous forecast' in p.inner_text('#practiceA2view1')
 assert not errors,errors
 print('practice passed')
 browser.close()
server.shutdown()
