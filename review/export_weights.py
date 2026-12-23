"""Run from repo root with a path to the reviewed GRU state dict."""
import json,sys,torch,pathlib
state=torch.load(sys.argv[1],map_location='cpu',weights_only=True)
data={k:v.tolist() for k,v in state.items()}
pathlib.Path('public/practice-weights.js').write_text('window.BJFPracticeWeights='+json.dumps(data,separators=(',',':'))+';\n')
