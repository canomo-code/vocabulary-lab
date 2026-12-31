const assert = require('node:assert/strict')
const ts = require('typescript')
const tick = () => new Promise(resolve => setImmediate(resolve))
const timers = new Set(), elements = [], messages = []
class El {
  constructor(o={}) { Object.assign(this,o,{style:{},isConnected:true}); elements.push(this) }
  createEl(_,o){return new El(o)}
  createDiv(){return new El()}
  createSpan(o){return new El(o)}
  setText(text){this.textContent=text}
  setAttribute(k,v){this[k]=v}
  empty(){}
  addClass(){}
  remove(){this.isConnected=false}
}
const api = {}
const modules = {
  './layout':{shell:()=> 'drawer'},
  './mobile-basket':{basketTarget:()=> 'header'},
  './basket-icon':{basketIcon(){}},

  obsidian:{setIcon(){},Notice:class {constructor(t){messages.push(t)}}},
  './ai':{sourceRanges:{paragraph:{},word:{}},endpoint:url=>new URL(url).origin+'/chat/completions',explanationStyle:()=>'',suggestionTimeout:()=>30000,resetSuggestions(){}},
  './store':{Store:class {},SaveFailure:class extends Error {}},
}
Function('exports','require','window','MutationObserver',ts.transpile(require('fs').readFileSync('src/flow.ts','utf8'),{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020
}))(api,k=>modules[k]||{},{
  setTimeout(fn){timers.add(fn);return fn},clearTimeout(fn){timers.delete(fn)}
},class {observe(){}})
function restart(data,service=null,save=()=>{},folder="Words") {
  const noop=()=>{}
  class Flow extends api.Flow {bindLinks(){} badges(){}}
  const app={vault:{on:noop},workspace:{on:noop,containerEl:{ownerDocument:{}}},
    loadLocalStorage:k=>k==='vocabulary-lab-drafts-v1'?structuredClone(data):k==='vocabulary-service'?structuredClone(service):null,saveLocalStorage:save}
  return new Flow({app,cfg:{folder},permitted:()=>true,enabled:true,register:noop,registerEvent:noop,registerDomEvent:noop,addCommand:noop})
}
function fixture(n,fail=()=>false){
  elements.length=messages.length=0
  const calls=[], disk={writes:0}
  const drafts=Array.from({length:n},(_,i)=>({id:String(i),stage:'draft',word:'bank',lemma:'bank',
    path:'A.md',folder:'Words',original:'bank',originCol:0,phrase:'',context:'bank',row:0,col:0,line:'bank',sentence:'bank',stamp:'',status:'草稿',pos:'noun',zh:'',en:'',meaning:'',senseId:'',extra:{}}))
  const f=Object.assign(Object.create(api.Flow.prototype),{
    drafts,cleanup:new Set(),legacy:new WeakSet(),running:new Map(),service:{},serviceRevision:0,
    l:{reset(){},current(){},ok:()=>false},ready:()=>true,usable:()=>true,badges(){},hide(){},
    app:{saveLocalStorage(_,data){if(fail(++disk.writes))throw Error('storage')
      disk.data=JSON.parse(JSON.stringify(data))}},
    createModal:()=>({modalEl:new El(),contentEl:new El(),setTitle(){},open(){},
      close(){this.modalEl.isConnected=false;this.onClose()}}),
    suggestCapture:d=>new Promise((resolve,reject)=>calls.push({id:d.id,
      reply:(zh='建议')=>resolve({zh,pos:'verb',extra:{}}),reject}))
  })
  f.list()
  const click=async cls=>{const b=elements.findLast(e=>e.cls===cls);assert(b&&!b.disabled);b.onclick();await tick()}
  return {f,calls,disk,drafts,batch:()=>click('vl-batch'),click}
}
async function test(){
  const [a,b]=fixture(2).drafts
  assert.equal(restart([a,b]).drafts.length,2)
  console.log('E2.1 normal 2')
  let persisted
  const save=(_,value)=>{persisted=structuredClone(value)}
  const mixed=restart([a,null,b],null,save)
  mixed.drafts[0].zh='manual';mixed.persist()
  assert.equal(persisted[1],null)
  assert.equal(restart(persisted).drafts[0].zh,'manual')
  assert.deepEqual(persisted[2],b)
  assert.deepEqual([restart(null).service.enabled,restart(null).service.range],[false,'paragraph'])
  console.log('E2.1 slots 3 usable 2 null retained')
  let writes=0
  const blocked=restart({bad:true},null,()=>writes++)
  assert.equal(blocked.persist(),false)
  assert.equal(writes,0)
  const invalid=[a,{...a},{...b,id:'c',row:-1},{...b,id:'d',col:0.3},{...b,id:'e',extra:{k:3}},
    {...b,id:'f',lookupKeys:[1]},{...b,id:'g',edited:'true'},{...b,id:'h',prior:{}},{...b,id:'i',path:'../x.md'}]
  const good={...b,folder:'',future:{v:7}}, other={...b,id:'j',folder:'Other'}
  const subset=restart([...invalid,good,other],null,save)
  assert.equal(subset.drafts.length,2)
  assert.deepEqual(persisted,[...invalid,{...good,folder:'Words'},other])
  subset.l.cfg.folder='Other';subset.bindDrafts()
  assert.equal(subset.drafts[0].folder,'Words')
  subset.drafts.push({...a,id:'new'})
  subset.remove(subset.drafts[0])
  assert.deepEqual(persisted,[...invalid,other,{...a,id:'new'}])
  console.log('E2.2 invalid 9 preserved, blocked writes 0')
  const config={enabled:true,url:'https://fixture.invalid',model:'fixture',range:'unknown'}
  for(const bad of ['bad',[],{...config,enabled:'false'},{...config,model:1},{...config,url:'bad'}]){
    const flow=restart([a],bad)
    assert.equal(flow.service.enabled,false)
    assert.equal(flow.service.range,'paragraph')
    assert.equal(flow.running.size,0)
  }
  const configured=restart([],config)
  configured.app.loadLocalStorage=()=> 'https://old.invalid/chat/completions'
  configured.app.secretStorage={getSecret:()=> 'fixture'}
  assert.equal(configured.ready(),false)
  assert.equal(configured.service.enabled,true)
  assert.equal(configured.service.range,'paragraph')
  console.log('E2.3 malformed 5 disabled, old approval rejected')
  const manual={...a,edited:true,zh:'manual',extra:{note:'hand'}}
  const restored=restart([manual,{...b,partial:true},{...a,id:'c',status:'分析中'}])
  for(const folder of ['Other','Words']){restored.l.cfg.folder=folder;restored.bindDrafts()}
  assert.deepEqual(restored.drafts[0],manual)
  assert(restored.drafts[1].partial)
  assert.match(restored.drafts[2].status,/中断/)
  assert.equal(restored.running.size,0)
  console.log('E2.4 manual retained, partial locked, interrupted 1')
  const initial=[good,other]
  const interrupted=restart(initial,null,()=>{throw Error('storage')})
  assert(interrupted.unsaved)
  assert.equal(initial[0].folder,'')
  assert.deepEqual(restart(initial,null,save,'New').drafts.map(d=>d.folder),['New','Other'])
  console.log('E2.5 failed binding unsaved, previous folder unchanged')
  for(const fault of [false,true]){
    const {f,calls,disk,batch}=fixture(fault?2:1,k=>fault&&k===1)
    await batch()
    if(!fault){calls[0].reply();await tick();assert.equal(disk.data[0].zh,'建议')}
    console.log('E1.1',fault?'fault':'control',calls.length,f.running.size,timers.size,disk.writes)
    assert.deepEqual([calls.length,f.running.size,timers.size,disk.writes],fault?[0,0,0,1]:[1,0,0,2])
    if(fault){await batch();assert.deepEqual(calls.map(x=>x.id),['0']);f.active.close();calls[0].reply();await tick()}
  }
  {
    const {batch,calls,disk,click,f}=fixture(1,k=>k===2)
    await batch();calls[0].reply();await tick()
    assert(f.unsaved && messages.some(x=>x.includes('本机未保存')))
    assert.equal(disk.data[0].zh,'')
    await click('vl-retry-storage');await click('vl-retry-storage')
    assert.deepEqual([disk.writes,calls.length,f.unsaved],[3,1,false])
    assert.deepEqual(restart(disk.data).drafts,f.drafts)
    assert.deepEqual([disk.data[0].pos,disk.data[0].zh],['noun','建议'])
    console.log('E1.2 requests 1 writes 3 retained 1')
  }
  {
    const {batch,calls,disk,click,f}=fixture(2,()=>true)
    await batch();f.drafts[0].zh='手填';assert.equal(f.persist(),false)
    await click('vl-retry-storage');f.active.close();await tick()
    assert.deepEqual([disk.writes,calls.length,f.running.size,timers.size,f.unsaved,f.refreshStorage],[3,0,0,0,true,undefined])
    console.log('E1.3 explicit writes 3 automatic retries 0')
  }
  {
    const {f,drafts,calls}=fixture(1)
    const old=f.run(drafts[0],true);f.stop()
    const next=f.run(drafts[0],true),controller=f.running.get('0')
    calls[0].reply('old');await old
    assert(controller && f.running.get('0')===controller)
    assert.deepEqual([drafts[0].status,drafts[0].zh,timers.size],['分析中','',1])
    calls[1].reply('new');await next
    assert.deepEqual([drafts[0].zh,calls.length,timers.size],['new',2,0])
    console.log('E1.4 stale writes 0 surviving controller 1')
  }
  {
    const {f,drafts,disk,click}=fixture(1,k=>k===2)
    let saves=0
    f.store={async save(_,resume,opts){saves++;opts.prepare({entryId:'0'});return {}}}
    await assert.rejects(f.submitDraft(drafts[0]),/storage/)
    assert(disk.data[0].partial&&f.cleanup.has(drafts[0]))
    await assert.rejects(f.submitDraft(drafts[0]),/已完成/)
    await click('vl-retry-storage')
    assert.deepEqual([disk.data,saves,f.drafts.length],[[],1,0])
    console.log('E1.5 note actions 1 cleanup retry 1 pending 0')
  }
  {
    const {f,drafts,disk,click}=fixture(1,k=>k===2)
    Object.assign(drafts[0],{partial:true,stage:'prepared',receipt:{entryId:'0',version:3,target:'Words/VOC-bank.md',block:'src-0',senseId:'a'}})
    f.persist()
    let deletes=0
    f.store={previewWithdrawal:async()=>({body:'fixture'}),withdraw:async()=>{deletes++}}
    f.confirmWithdraw({contexts:[drafts[0]],lemma:'bank'},'0')
    await tick();await click('mod-warning vl-confirm-withdraw')
    assert(f.cleanup.has(drafts[0])&&disk.data.length===1)
    const reopened=restart(disk.data)
    let resumes=0
    reopened.store.save=async(_,resume)=>{assert(resume);resumes++;throw Error('missing')}
    await assert.rejects(reopened.submitDraft(reopened.drafts[0]),/missing/)
    assert.deepEqual([deletes,resumes,reopened.drafts[0].partial],[1,1,true])
    await click('vl-retry-storage')
    assert.deepEqual(disk.data,[])
    console.log('E1.5 withdrawal 1 restart resume only 1 extra deletes 0')
  }
  for(const mode of ['retry','close','service','edit','remove']){
    const {f,drafts,calls,batch}=fixture(3)
    await batch();calls[0].reply();await tick()
    assert.equal(calls.length,2)
    if(mode==='close')f.active.close()
    if(mode==='service')f.stop()
    if(mode==='edit'){drafts[1].zh='manual';drafts[2].edited=true}
    if(mode==='remove')f.remove(drafts[2])
    if(mode==='retry')calls[1].reject(Error('fixture'))
    else calls[1].reply()
    await tick()
    if(mode==='retry'){
      calls[2].reply();await tick();await batch();calls[3].reply();await tick()
      assert.deepEqual(calls.map(x=>x.id),['0','1','2','1'])
    }else assert.equal(calls.length,2)
    if(mode==='edit')assert.equal(drafts[1].zh,'manual')
    if(mode==='service')assert.equal(drafts[1].zh,'')
    assert.equal(timers.size+f.running.size,0)
    console.log('E1.6',mode,calls.map(x=>x.id).join(','))
  }
}
module.exports={fixture,elements,modules,El,api,tick}
if(require.main===module)test().catch(e=>{console.error(e);process.exitCode=1})
