const assert=require('node:assert/strict')
const ts=require('typescript')
const source=require('fs').readFileSync('src/main.ts','utf8')+'\nexport { Panel }'
const tick=()=>new Promise(r=>setImmediate(r))
const copy=structuredClone
function setup(){
  const api={},calls=[],events=[],messages=[]
  let disk,fields,quick
  const el={createDiv:()=>el,empty(){},addClass(){},removeClass(){}}
  class Setting {
    setClass(){return this}
    setName(){return this}
    setDesc(){return this}
    addText(){}
    addButton(){}
  }
  const modules={
    obsidian:{Plugin:class {},PluginSettingTab:class {},Setting,Notice:class {constructor(t){messages.push(t)}}},
    './field-editor':{fieldEditor:(_,o)=>{fields=o.change;return ()=>{}}},
    './settings-page':{pageLink:(_,page)=>page.render(el)},
    './quick-fields':{quickSettings:(_,c,save)=>{quick=keys=>{c.quickFields=keys;save()}}},
  }
  Function('exports','require',ts.transpile(source,{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}))(api,k=>modules[k]||{})
  const cfg={sources:['Read'],folder:'Words',fields:[],quickFields:['zh'],recursive:false,button:'float'}
  const local={drafts:['fixture'],service:'fixture.invalid',secret:'not-config'}
  const lab=Object.assign(Object.create(api.default.prototype),{
    cfg,app:{loadLocalStorage:k=>local[k],saveLocalStorage:(k,v)=>{local[k]=v},
      secretStorage:{getSecret:()=>local.secret}},reset(){},appearance:{schedule(){}},book:{refresh(){}},
    flow:{service:{url:local.service},drafts:local.drafts,stop(){events.push('stop')},closeActive(){events.push('close')},bindDrafts(){events.push('bind')},hide(){},badges(){}},
    saveData(data){
      events.push('save')
      return new Promise((resolve,reject)=>calls.push({
        snapshot:copy(data),finish(ok=true){
          this.execution=copy(data)
          if(!ok)return reject(Error('fixture'))
          disk=copy(this.snapshot);resolve()
        }
      }))
    }
  })
  const panel=new api.Panel(lab)
  panel.fields(el)
  const dispose=panel.getSettingDefinitions().flatMap(g=>g.items).find(x=>x.name==='查词字段').render({settingEl:el})
  return {fields,quick:keys=>quick(keys),dispose,calls,cfg,events,messages,panel,local,restart:()=>copy(disk)}
}
async function test(){
  for(const mode of ['AB','BA','failA','failB']){
    const x=setup()
    x.fields(['Note']);await tick()
    assert.equal(x.calls.length,1)
    const early=copy(x.cfg)
    x.quick(['en']);x.dispose();await tick()
    const [a,b]=x.calls
    assert.deepEqual(a.snapshot,early)
    assert.deepEqual(b.snapshot,x.cfg)
    if(mode==='BA'){b.finish();a.finish()}
    else {a.finish(mode!=='failA');b.finish(mode!=='failB')}
    await tick()
    assert.deepEqual(a.execution,early)
    assert.deepEqual(b.execution,x.cfg)
    const latest=JSON.stringify(x.restart())===JSON.stringify(x.cfg)
    console.log('E4.1/2',mode,'latest',latest,'notices',x.messages.length)
    assert.equal(latest,mode==='AB'||mode==='failA')
    if(mode==='failB'){
      assert.match(x.messages[0],/查词字段保存失败/)
      const y=x.panel.getSettingDefinitions().flatMap(g=>g.items).find(t=>t.name==='查词字段')
      y.render({settingEl:{empty(){},addClass(){},removeClass(){}}})
      x.quick(['en']);await tick();x.calls[2].finish();await tick()
      assert.deepEqual(x.restart(),x.cfg)
    }
    if(mode==='failA')assert.match(x.messages[0],/字段保存失败/)
  }
  // The collection queue only copies fields. A later in-place source addition
  // can change the live argument even though the call-time snapshot is stable.
  {
    const x=setup()
    x.fields(['Note']);await tick()
    x.cfg.sources.push('Another')
    const pending=x.panel.saveConfig(true)
    x.calls[0].finish();x.calls[1].finish()
    await pending
    assert.deepEqual(x.calls[0].snapshot.sources,['Read'])
    assert.deepEqual(x.calls[0].execution.sources,['Read','Another'])
    assert.deepEqual(x.restart(),x.cfg)
    console.log('E4.1 simulated live source reference changed, call snapshot stable')
  }
  {
    const x=setup()
    x.fields(['One']);x.fields(['Two']);await tick()
    assert.equal(x.calls.length,1)
    x.calls[0].finish(false);await tick()
    assert.equal(x.calls.length,2)
    x.calls[1].finish();await tick()
    assert.deepEqual(x.restart(),x.cfg)
    assert.equal(x.messages.length,1)
    console.log('E4.2 rejected field save did not block next')
  }
  const x=setup(),local=copy(x.local)
  x.cfg.sources=['New'];x.cfg.folder='NewWords'
  const pending=x.panel.setControlValue('recursive',true)
  assert.deepEqual(x.events.slice(0,3),['stop','close','bind'])
  x.calls[0].finish();await pending
  x.quick(['meaning']);x.calls[1].finish();await tick()
  assert.deepEqual(x.restart(),x.cfg)
  assert.deepEqual(x.local,local)
  for(const value of Object.values(local))assert(!JSON.stringify(x.restart()).includes(String(value)))
  console.log('E4.3 scope stopped before save, local excluded')
}
test().catch(e=>{console.error(e);process.exitCode=1})
