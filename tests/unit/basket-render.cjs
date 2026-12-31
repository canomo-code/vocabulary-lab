const assert=require('node:assert/strict')
const {fixture,elements,modules,El,api,tick}=require('./basket-recovery.cjs')
const states=()=>elements.filter(e=>e.cls==='vl-basket-state')
async function scale(n,fault=false){
  const {f,batch,drafts}=fixture(n)
  const order=[], changes=states().map(()=>[])
  let peak=0,active=0,usable=0,writes=0,total=0,ms=0
  states().forEach((e,i)=>{e.setText=t=>changes[i].push(t)})
  f.usable=()=>{usable++;return true}
  f.badges=()=>f.drafts.filter(d=>f.usable(d))
  f.app.saveLocalStorage=(_,data)=>{
    const start=performance.now()
    writes++;total+=data.length
    JSON.stringify(data)
    ms+=performance.now()-start
  }
  f.suggestCapture=async d=>{
    order.push(d.id);peak=Math.max(peak,++active)
    await Promise.resolve();active--
    if(fault&&d.id==='2'&&order.length===3)throw Error('fixture')
    return {zh:'ok',extra:{}}
  }
  await batch()
  const updates=changes.flat().length
  console.log('E3.1/2',{n,updates,usable,writes,total,ms:ms.toFixed(2),peak,requests:order.length})
  assert.deepEqual(order,drafts.map(d=>d.id))
  assert.deepEqual([writes,total,peak,updates],[2*n,2*n*n,1,2*n])
  assert(usable<=6*n+10)
  if(fault){
    assert.match(changes[2][1],/失败/)
    await batch()
    assert.deepEqual(order.slice(n),['2'])
    assert.equal(changes.flat().length,2*n+2)
    console.log('E3.3 retry only 2')
  }else for(const pair of changes)assert.deepEqual(pair,['分析中','待确认'])
}
async function test(){
  for(const n of [1,100,10,50,300])await scale(n)
  await scale(10,true)
  const manual=fixture(2)
  await manual.batch()
  manual.drafts[0].zh='hand'
  manual.drafts[0].edited=true
  manual.calls[0].reply()
  await tick()
  assert.equal(manual.drafts[0].zh,'hand')
  assert.match(elements.find(e=>e.cls==='vl-basket-row')['aria-label'],/hand/)
  manual.f.active.close()
  manual.calls[1].reply();await tick()
  const {f,drafts}=fixture(99)
  const previous=f.active,oldRow=states()[0]
  f.list()
  const current=states()[99]
  previous.close()
  drafts[0].status='current';f.persist(drafts[0])
  assert.equal(current.textContent,'current')
  assert.equal(oldRow.textContent,'草稿')
  assert.equal(oldRow.hidden,true)
  assert.equal(current.hidden,false)
  const actions={prepend(el){el.parentElement=this}}
  const badge=new El({dataset:{},parentElement:actions,querySelector:()=>null})
  let label,assistant
  badge.createSpan=o=>{label=o.text}
  const view={containerEl:{querySelector:()=>actions}}
  f.l.ok=()=>true;f.l.current=()=>view
  f.app.workspace={}
  f.createBasketAction=()=>badge
  f.badges=api.Flow.prototype.badges
  f.refreshAssistant=()=>{assistant=f.drafts.filter(d=>f.usable(d)).length}
  const check=n=>{
    assert.equal(assistant,n)
    assert.equal(label,n>99?'99+':String(n))
    assert.equal(badge.title,'词篓与草稿 · '+n)
    assert.equal(badge['aria-label'],badge.title)
  }
  f.badges();check(99)
  for(const n of [100,101]){
    const before=states().length
    f.drafts.push({...drafts[0],id:String(n)})
    f.persist();check(n)
    assert.equal(states().length-before,n)
  }
  f.remove(f.drafts.at(-1));check(100)
  f.usable=d=>d.id==='0'
  f.active.close();f.badges();check(1)
  f.list();const last=states().at(-1)
  drafts[0].status='new';f.persist(drafts[0])
  assert.equal(last.textContent,'new')
  assert.equal(current.textContent,'current')
  f.active.close()
  assert.equal(f.refreshBasket,undefined)
  console.log('E3.4 badges, assistant, ARIA, membership, scope and callback ownership')
  for(const k of [1,2]){
    const x=fixture(2,i=>i===k)
    await x.batch()
    if(k===2){x.calls[0].reply();await tick()}
    assert(x.f.unsaved)
    assert.equal(x.calls.length,k-1)
    x.f.active.close()
    assert.equal(x.f.refreshBasket,undefined)
  }
  console.log('E3.5 storage pause, close cleanup')
}
test().catch(e=>{console.error(e);process.exitCode=1})
