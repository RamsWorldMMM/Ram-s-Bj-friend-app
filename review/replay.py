"""Run from the repo with the original practice CSV directory as first argument."""
import pathlib,csv,json,sys,subprocess,tempfile
data=pathlib.Path(sys.argv[1])
def read(name):
 with (data/name).open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
def cards(s):return [x[:-1]+dict(zip('CDHS','♣♦♥♠'))[x[-1]] for x in s.split()]
boxes=read('boxes.csv')
log=[]
for r in sorted(read('rounds.csv'),key=lambda x:int(x['round'])):
 if r['session']!='8a17899a' or int(r['round'])>18:continue
 b=[dict(number=int(x['box']),wager={'main':int(x['main_bet'])},decisions=[],hands=[{'cards':cards(h)} for h in x['hands'].split('|')]) for x in boxes if x['session']==r['session'] and x['round']==r['round']]
 log.append(dict(shoeNumber=1,shoeRound=int(r['round_in_shoe']),mode='practice',dealer=cards(r['dealer_cards']),boxes=sorted(b,key=lambda x:x['number']),cardsRemaining=int(r['cards_left_after'])))
assert len(log)==18
with tempfile.TemporaryDirectory() as t:
 p=pathlib.Path(t)/'replay.json'
 p.write_text(json.dumps(log))
 subprocess.run(['node','review/check.mjs',str(p)],check=True)
