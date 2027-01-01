const assert=require('node:assert/strict'),ts=require('typescript'),fs=require('fs')
class TFile {
  constructor(path,text){this.path=path;this.text=text;this.stat={mtime:1,size:text.length}}
}
class TFolder {path='Words';children=[]}
const mods={}
function load(name){
  if(mods[name])return mods[name]
  const out=mods[name]={}
  Function('exports','require','window',ts.transpile(fs.readFileSync('src/'+name+'.ts','utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}))(out,k=>k==='obsidian'?{TFile,TFolder,Modal:class{}}:load(k.slice(2)),{setTimeout})
  return out
}
const {parse,changeEntry}=load('entry-format'),{linkCounts,plan}=load('store')
const file='Words/VOC-bank.md'
function setup(){
  const dir=new TFolder(),files=new Map([['Words',dir]]),counts=new Map()
  let body='',source=''
  for(let i=0;i<16;i++){
    const id='id'+i,path=i<10?'Read/A.md':['Private/B.md','Read/Missing.md','Read/Dup.md','Read/Wrong.md','Read/Error.md','Read/Last.md'][i-10]
    const j={id,path,word:'bank',lemma:'bank',sentence:'private fixture sentence',meaning:'test',stamp:'',pos:'noun',en:'bank',zh:'test',senseId:i?'id0':''}
    body=changeEntry(body,body?parse(body,file):null,j,'block'+i)
    const link=linkCounts('',file,id,'bank').link
    if(i<10)source+=link+' ^block'+i+'\n\n'
    else if(i!==11)files.set(path,new TFile(path,link+(i===12?link:'')+' ^block'+(i===13?99:i)))
  }
  files.set('Read/A.md',new TFile('Read/A.md',source))
  dir.children=[new TFile(file,body),new TFile('Words/VOC-bad.md','bad header')]
  dir.children.forEach(x=>files.set(x.path,x))
  const l={enabled:true,cfg:{folder:'Words',sources:['Read'],recursive:false},permitted:p=>p.startsWith('Read/'),
    app:{vault:{getAbstractFileByPath:p=>files.get(p),async read(f){
      counts.set(f.path,(counts.get(f.path)||0)+1)
      if(f.path==='Read/Error.md')throw Error('unreadable')
      if(f.path==='Read/A.md')await l.pause?.()
      return f.text
    }},metadataCache:{getFileCache(){}}}}
  return {l,counts,files,source}
}
;(async()=>{
  const {l,source,counts}=setup()
  assert.equal(plan(source,{id:'id0',word:'bank',update:true},file).block,'block0')
  console.log('F9 control block0')
  assert.match(fs.readFileSync('src/main.ts','utf8').match(/id: 'audit-library'/)?.[0]||'',/audit-library/)
  const {auditLibrary}=load('audit')
  const result=await auditLibrary(l,new AbortController().signal)
  const total=s=>result.filter(r=>r.status===s).length
  assert.equal(total('正常'),11)
  for(const s of ['未检查','缺失','重复','归属不一致','暂不可读','格式异常'])assert.equal(total(s),1)
  assert.equal(counts.get('Private/B.md')||0,0)
  assert([...counts.values()].every(n=>n===1))
  assert(!JSON.stringify(result).includes('private fixture'))
  for(const action of ['cancel','folder','modify','replace','permission']){
    const x=setup(),ctrl=new AbortController()
    let release,entered
    const waiting=new Promise(r=>entered=r)
    x.l.pause=()=>new Promise(r=>{release=r;entered()})
    const task=auditLibrary(x.l,ctrl.signal)
    await waiting
    if(action==='cancel')ctrl.abort()
    if(action==='folder')x.l.cfg.folder='Other'
    if(action==='modify')x.files.get(file).stat.mtime++
    if(action==='replace')x.files.set('Read/A.md',new TFile('Read/A.md','new'))
    if(action==='permission')x.l.permitted=()=>false
    release()
    assert.equal(await task,undefined)
    assert.equal(x.counts.has('Read/Last.md'),false)
    console.log(action,'entered -> changed -> released -> stale, next 0')
  }
  console.log('F9.1/2 PASS',result.length)
})()
