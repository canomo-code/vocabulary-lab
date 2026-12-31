const assert = require('node:assert/strict'), fs = require('fs'), ts = require('typescript')
let fetches=0, requests=0
const trap=()=>{fetches++;throw Error('fetch')}
function load(name) {
  const out={}
  Function('exports','require','fetch',ts.transpile(fs.readFileSync('src/'+name+'.ts','utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}))(out,k=>
    k==='obsidian'?{Notice:class {},requestUrl(){requests++;throw Error('request')}}:
    ['./core','./entry-format'].includes(k)?load(k.slice(2)):{},trap)
  return out
}
const {Flow}=load('flow'), format=load('entry-format')
const body=require('../fixtures/entries.json').bank
const bank=format.parse(body,'Words/VOC-bank.md')
const reads=[], old={id:'old',path:'Read/B.md',folder:'Words'}, drafts=[old]
const f=Object.assign(Object.create(Flow.prototype),{
  l:{enabled:true,cfg:{folder:'Words'},selectable:()=>true,permitted:()=>true},
  drafts,service:{enabled:true},persist(){this.writes++},writes:0,
  store:{async lookup(k){reads.push(k);return k==='bank'?bank:k==='go'?{...bank,lemma:'go'}:null}},
  quick(d){assert.equal(d.lemma,'go');this.normal=true},
  edit(d,rest,auto){assert.equal(auto,false);this.edited=d},
  localResults(entries,choose){this.entries=entries;this.choose=choose}
})
const start=(word,mode='local')=>f.start('Read/A.md',{word,line:'A '+word+'.',row:0,col:2,sentence:'A '+word+'.',stamp:''},mode)
;(async()=>{
  await start('went','lookup');assert(f.normal);console.log('control went -> go')
  await start('bank');assert.deepEqual(reads,['bank']);assert.equal(f.entries[0].senses.length,2)
  assert.equal(f.writes,0);assert.deepEqual(drafts,[old])
  await start('went');assert.equal(f.entries[0].lemma,'go')
  f.entries=null;await start('unknown');assert.equal(f.entries,null)
  f.l.cfg.folder='';await start('bank');assert.deepEqual(reads,['bank','went','go','unknown'])
  f.l.cfg.folder='Words';await start('bank')
  const id=bank.senses[1].id
  f.choose(bank,id)
  assert.equal(f.edited.senseId,id);assert.equal(f.edited.original,'bank');assert.equal(f.edited.originCol,2)
  assert.equal(f.writes,1);assert.equal(drafts[0],old)
  const after=format.changeEntry(body,bank,{...f.edited,meaning:'test'},'src-new')
  const entry=format.parse(after,bank.path)
  assert.equal(entry.contexts.find(c=>c.id===f.edited.id).senseId,id)
  await start('bank');f.choose(bank,bank.senses[0].id)
  assert.equal(f.writes,1);assert.equal(drafts[1].senseId,id)
  assert.deepEqual([requests,fetches],[0,0]);console.log('F7.1/2 PASS',reads,id)
})()
