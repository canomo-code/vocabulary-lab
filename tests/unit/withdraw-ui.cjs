const assert = require('node:assert/strict')
const fs = require('node:fs'), ts = require('typescript')
const tick = () => new Promise(resolve => setImmediate(resolve))
const doc = { querySelector:()=>null, addEventListener(){} }
const elements=[], messages=[]
class El {
  constructor(text, cls) { Object.assign(this,{text,cls,style:{},ownerDocument:doc,isConnected:true}); elements.push(this) }
  createDiv(cls){return new El('',cls)}
  createEl(tag,opts={}){return new El(opts.text,opts.cls)}
  createSpan(opts){return new El(opts.text)}
  setText(t){this.text=t}
  setAttribute(k,v){this[k]=v}
  empty(){}
  addClass(){}
  addEventListener(){}
}
doc.body=new El()
const get=k=>elements.findLast(x=>x.cls===k||x.text===k)
class Notice {
  constructor(m){messages.push(m);this.messageEl=this.containerEl=new El()}
  hide(){}
}
const source=fs.readFileSync('src/flow.ts','utf8')
const api={}
const modules={
  obsidian:{Notice,Platform:{isMobile:true},setIcon(){}},
  './entry-editor':{buildEntryEditor(flow,modal,e,id,callback){modal.edit='dirty';modal.withdraw=()=>callback(id,true)}},
  './card-fields':{renderCardFields:()=>new El()},
  './card-position':{positionCard(){}}
}
Function('exports','require','window','createFragment',ts.transpile(source,{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020
}))(api,k=>modules[k]||{},{clearTimeout(){},setTimeout(){}},()=>new El())
const entry={path:'Words/VOC-bank.md',lemma:'bank',contexts:[{id:'aa',path:'A.md',senseId:'s'}],senses:[{id:'s'}]}
const flow=Object.assign(Object.create(api.Flow.prototype),{
  hide(){},generation:0,inScope:()=>true,drafts:[],
  l:{enabled:true,current:()=>({file:{path:'A.md'}}),appearance:{managed:()=>true,look:{},apply(){}}},
  createModal:()=>({contentEl:new El(),modalEl:new El(),open(){},close(){this.closed=true;this.onClose()},onClose(){},setTitle(){}})
})
const calls=[]
let resolvePreview, resolveWrite, rejectWrite
flow.store={
  read:async()=>entry,
  previewWithdrawal:()=>new Promise(resolve=>{resolvePreview=resolve}),
  withdraw:(...args)=>{calls.push(args);return new Promise((resolve,reject)=>{resolveWrite=resolve;rejectWrite=reject})}
}
const ok=()=>get('mod-warning vl-confirm-withdraw')
async function open(kind){
  if(kind==='editor'){
    flow.editEntry(entry,'aa')
    flow.entryEditor.withdraw()
    assert(get('vl-unsaved'))
  } else if(kind==='card'){
    await flow.card(entry.path,'aa','A.md',new El())
    get('vl-withdraw').onclick()
  } else {
    // Execute the actual success notification expression with the saved draft.
    const expr=source.match(/else (this\.showResult\(d\.lemma, .*\n)/)[1]
    Function('d','entry',expr).call(flow,{id:'aa',lemma:'bank'},entry)
    get('撤回').onclick()
  }
  assert(flow.confirmation && ok().disabled)
}
async function run(){
  const many={...entry,contexts:[...entry.contexts,{id:'bb',path:'B.md'}]}
  flow.confirmWithdraw(many,'aa',()=>{},true)
  get('vl-all').onclick()
  assert(ok().disabled)
  get('vl-one').onclick()
  resolvePreview({body:'late'})
  await tick()
  assert(!get('late')&&!ok().disabled)
  ok().onclick();get('vl-all').onclick();ok().onclick()
  assert.equal(calls.length,1)
  assert.deepEqual(calls.pop(),[many,'aa',undefined])
  resolveWrite();await tick()
  for(const kind of ['notice','card','editor']){
    await open(kind)
    const stale=ok()
    get('取消').onclick()
    resolvePreview({body:'closed'})
    await tick()
    assert(stale.disabled&&!get('closed')&&!calls.length)
    if(kind==='editor')assert.equal(flow.entryEditor.edit,'dirty')
    await open(kind)
    const proof={body:'NEWNOTE'}
    resolvePreview(proof);await tick()
    assert(!ok().disabled&&get('NEWNOTE'))
    if(kind==='editor'){
      flow.drafts=[{id:'aa',path:'A.md'}]
      flow.remove=()=>{throw Error('storage')}
    }
    ok().onclick();ok().onclick()
    assert.equal(calls.length,1)
    assert.deepEqual(calls.pop(),[entry,'aa',proof])
    resolveWrite();await tick()
    assert(!flow.confirmation)
    console.log('C2.6',kind,'cancel=0 confirm=1')
  }
  assert(messages.some(m=>typeof m==='string'&&m.includes('无需再次撤回')))
  assert.equal(messages.filter(m=>typeof m!=='string').length,6)
  await open('editor')
  const editor=flow.entryEditor
  resolvePreview({body:'checked'});await tick()
  ok().onclick()
  rejectWrite(Error('changed'));await tick()
  assert.equal(flow.entryEditor,editor)
  assert.equal(editor.edit,'dirty')
  assert.equal(messages.at(-1),'changed')
  assert.equal(messages.filter(m=>typeof m!=='string').length,6)
  assert.equal(flow.drafts.length,1)
  console.log('PASS C2.1,6 stale, close, double click, cleanup')
}
run().catch(e=>{console.error(e);process.exitCode=1})
