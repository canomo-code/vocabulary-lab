// Standalone in-memory tests. Never open a real note.
const assert = require('node:assert/strict'),
  ts = require('typescript'),
  fs = require('node:fs')
assert.equal(process.cwd(), require('../../scripts/paths.cjs').root)
class TFolder {
  constructor(path) {
    Object.assign(this, { path, children: [] })
  }
}
class TFile {
  constructor(path, text) {
    Object.assign(this, { path, text, name: path.split('/').pop() })
  }
}
class MarkdownView {}
const mock = { TFolder, TFile, MarkdownView }
function load(name) {
  const source = fs.readFileSync(__dirname + '/../../src/' + name + '.ts', 'utf8')
  const js = ts.transpile(source, {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  })
  const mod = {}
  Function('exports', 'require', js)(mod, (id) => (id === 'obsidian' ? mock : load(id.slice(2))))
  return mod
}
const { searchRows, filterHits } = load('book-search')
{
  const words=['ab','bbab','aab','ab','b','abc','a','aa','aabb','abb','aaa'].map((key,index)=>
    ({index,row:{key,kind:'word',target:''}}))
  const rows=words.map(({index})=>['zh','en','example'].map(kind=>
    ({index,row:{key:kind==='zh'?'中文'+index:'abc'+index,kind,target:kind+index}})))
  let prev
  for(const [q,scope,ready=true] of [['a','all',false],['ab','all'],['abc','all'],['a','all'],
    ['a','word'],['ab','word'],['中','all'],['中文','zh'],['中文1','zh'],['abc','example'],
    ['abc1','example'],['abc11','example'],['abc111','example'],['b','all'],['bb','all']]){
    const result=filterHits(words,rows,q,scope,ready,prev)
    const rank=h=>h.row.key===q?0:h.row.key.startsWith(q)?1:2
    const expected=words.filter(h=>['word','all'].includes(scope)&&h.row.key.includes(q))
      .sort((a,b)=>rank(a)-rank(b)).concat(rows.flat().filter(h=>ready&&
        (scope==='all'||h.row.kind===scope)&&h.row.key.includes(q)))
    assert.deepEqual(result.matches,expected)
    prev=result.candidates
  }
}
for (const version of [1,2,3]) {
  const rows = searchRows({version,
    senses: ['b','empty','a'].map(id => ({id, zh:id, en:'', extra:{x:'one',y:'two'}})),
    contexts: ['a','b','a'].map((senseId,i) => ({senseId,id:'c'+i,sentence:'line',meaning:'test'}))})
  assert.deepEqual(rows.map(r=>r.target),[
    'zh-b','extra-b-0','extra-b-1','example-c1','meaning-c1',
    'zh-empty','extra-empty-0','extra-empty-1',
    'zh-a','extra-a-0','extra-a-1','example-c0','meaning-c0','example-c2','meaning-c2'])
  assert.equal(rows.at(-1).detail,'义项 3 · 例句 2')
}
{
  const senses = ['noun','verb',' ',undefined].map((pos,i)=>({id:String(i),pos,zh:'test',en:'gloss'}))
  const rows = () => searchRows({senses,contexts:[]}).map(row=>({row,index:0}))
  const search = (q,scope,prev) => filterHits([], [rows()], q, scope, true, prev)
  assert.equal(search('gloss','en').matches.length,4)
  console.log('F8 control en=4')
  assert.deepEqual(rows().map(h=>h.row.target),['zh-0','en-0','pos-0','zh-1','en-1','pos-1','zh-2','en-2','zh-3','en-3'])
  for (const scope of ['all','pos']) {
    const full=search('verb',scope)
    assert.deepEqual(full.matches.map(h=>h.row.target),['pos-1'])
    assert.deepEqual(search('verb',scope,search('v',scope).candidates).matches,full.matches)
    assert.equal(search('undefined',scope).matches.length,0)
  }
  assert.equal(search('noun','pos').matches.length,1)
  senses[0].pos='adj'
  assert.equal(search('noun','all').matches.length,0)
  assert.equal(search('adj','pos').matches[0].row.target,'pos-0')
}
const { Store } = load('store')
const { locate } = load('core')
const md = 'One willow.\\\r\n  **Next** [tree](url) and willow.  '
const dom = 'One willow.\nNext tree and willow.'
for (const row of [0, -1]) {
  const hit = locate(md, row, dom.lastIndexOf('willow'), 'willow', dom)
  assert.equal(hit.row, 1)
  assert.equal(hit.col, md.split('\n')[1].indexOf('willow'))
}
assert.equal(locate(md, -1, dom.indexOf('tree'), 'tree', dom), undefined)
assert.equal(locate(md + '\n\n' + md, -1, 4, 'willow', dom), undefined)
assert.equal(locate('Tree.\nOther.', 0, 6, 'willow', 'Tree.\nwillow'), undefined)
assert.equal(
  locate('**[[Words/VOC-one#^ctx-a|One]]** tree.', 0, 4, 'tree', 'One tree.').word,
  'tree',
)
assert.equal(locate('A willow. ^src-abc  ', 0, 2, 'willow', 'A willow. ^src-abc  ').col, 2)
assert.equal(locate('A willow.', 0, 2, 'willow').col, 2)
for (const label of ['*River News*', '**River News**', 'River *News*', '_River News_']) {
  const link = '[' + label + '](https://example.org/paper)'
  const source = 'willow near ' + link + ' and willow. ^existing-id'
  const visible = 'willow near River News and willow.'
  for (const row of [0, -1]) {
    for (const col of [0, visible.lastIndexOf('willow')]) {
      const hit = locate(source, row, col, 'willow', visible)
      assert.equal(hit.col, col ? source.lastIndexOf('willow') : 0)
      assert.equal(hit.sentence, visible)
    }
    assert.equal(locate(source, row, visible.indexOf('News'), 'News', visible), undefined)
  }
  assert.equal(locate(source, 0, source.indexOf('News'), 'News'), undefined)
  assert.equal(locate(source, 0, 0, 'willow', visible.replace('News', 'Bird')), undefined)
  assert.equal(locate(link + ' willow.', 0, 11, 'willow', 'River News willow.').col, link.length + 1)
}
assert.equal(locate('    [[note|River]] willow.', 0, 19, 'willow'), undefined)
console.log(
  'PASS: multiline reading, indentation, hard breaks, links, stale and ambiguous fallback',
)
const { parse, entryHeader } = load('entry-format')
const example = fs
  .readFileSync('docs/词条存储规范.md', 'utf8')
  .replaceAll('\r\n', '\n')
  .split('```markdown\n')[1]
  .split('```')[0]
const examplePath = 'Words/VOC-willow.md'
const sample = parse(example, examplePath)
assert.equal(sample.contexts[0].path, 'Reading/Walk.md')
assert.equal(sample.contexts[0].stamp, '00:42')
assert.equal(sample.senses[0].extra.常用搭配, 'weeping willow')
const split = example.indexOf('<!-- voc-sense')
const large =
  example.slice(0, split) +
  Array.from({ length: 1000 }, (_, i) => example.slice(split).replaceAll('a123', 'w' + i)).join(
    '\n',
  )
const startLarge = performance.now()
const data = parse(large, examplePath)
assert.equal(data.senses.length, 1000)
assert.equal(data.contexts.length, 1000)
assert.equal(data.contexts[999].senseId, 'w999')
assert.deepEqual(entryHeader(large), entryHeader(example))
console.log(
  'PASS: documented v3 sample, 1000 senses + contexts in ms:',
  (performance.now() - startLarge).toFixed(1),
)
const { Book } = load('book')
const book = Object.create(Book.prototype)
const cfg = { sources: ['Read', 'Read2'], folder: 'Words' }
book.l = {
  cfg,
  dir: (p) => ['Read', 'Read2', 'Words', 'Books'].includes(p),
  app: {
    vault: { getFileByPath: (path) => (path === 'Read2/00_Vocabulary.md' ? { path } : null) },
  },
}
assert.equal(book.destination().path, 'Read2/00_Vocabulary.md')
cfg.bookFolder = 'Books'
assert.equal(book.destination().path, 'Books/00_Vocabulary.md')
cfg.bookFolder = 'Missing'
assert.equal(book.destination(), undefined)
delete cfg.bookFolder
assert.equal(book.destination().path, 'Read2/00_Vocabulary.md')
console.log('PASS: automatic, explicit, missing and reset book folders')
const dir = new TFolder('Reading/Vocabulary'),
  source = new TFile(
    'Reading/Trial.md',
    'At the bank, the bank opened.\r\n\r\nThe river bank. ^old\r\n',
  )
const files = new Map([
  [source.path, source],
  [dir.path, dir],
])
let fail = true,
  permit = true
const leaves = []
const app = {
  fileManager: {},
  workspace: { getLeavesOfType: () => leaves },
  vault: {
    adapter: { exists: async p => files.has(p) },
    getAbstractFileByPath: (p) => files.get(p),
    read: async (f) => f.text,
    create: async (p, text) => {
      assert(!files.has(p))
      const f = new TFile(p, text)
      files.set(p, f)
      dir.children.push(f)
      return f
    },
    process: async (f, fn) => {
      if (f === source && fail) throw Error('offline')
      f.text = fn(f.text)
    },
  },
}
const store = new Store(
  app,
  (p) => permit && p === source.path,
  () => dir.path,
)
{
  let folder = new TFolder('Words')
  const preview = new Store({ vault: {getAbstractFileByPath: () => folder} }, () => true, () => folder.path)
  const check = () => assert.equal(preview.path('Café', true), preview.path('Café'))
  check()
  const child = new TFile('Words/VOC-cafe\u0301.md')
  folder.children.push(child)
  preview.invalidateNames(child.path)
  check()
  const duplicate = Object.assign(new TFolder('Words/VOC-Café.md'), {name:'VOC-Café.md'})
  folder.children.push(duplicate)
  assert.throws(() => preview.path('Café'))
  preview.invalidateNames(duplicate.path)
  assert.throws(() => preview.path('Café', true))
  folder.children.shift()
  preview.invalidateNames(child.path)
  check()
  folder = new TFolder('Words')
  check()
  folder.path = 'Other'
  check()
  folder.children.push(child)
  preview.invalidateNames('Other/VOC-test.md')
  check()
}
const job = {
  id: 'abc',
  path: source.path,
  row: 0,
  col: 17,
  line: source.text.split('\r')[0],
  word: 'bank',
  sentence: 'At the bank, the bank opened.',
  stamp: '00:00',
  lemma: 'bank',
  pos: 'noun',
  en: 'financial institution',
  zh: '银行',
  meaning: '营业',
  senseId: '',
}
function bindingFixture() {
  const dir = new TFolder('Words'), src = new TFile('Read/A.md', 'A bank and willow.')
  const target = 'Words/VOC-bank.md', files = new Map([[dir.path, dir], [src.path, src]])
  const job = {id:'aa', lemma:'bank', word:'bank', row:0, col:2, path:src.path,
    line:src.text, sentence:src.text, pos:'noun', zh:'银行', meaning:'营业', stamp:'', en:'', senseId:''}
  const writes = []
  const vault = {
    getAbstractFileByPath: p => files.get(p),
    read: async f => f.text,
    create: async (p,text) => {
      writes.push(['create',p])
      const f = new TFile(p,text)
      files.set(p,f)
      dir.children.push(f)
      return f
    },
    process: async (f,fn) => {
      writes.push(['process',f.path])
      f.text = fn(f.text)
      writes.push(['assign',f.path])
    }
  }
  const views = [], state = {permit:true,folder:dir.path}
  const store = new Store({workspace:{getLeavesOfType:()=>views}, vault}, p=>state.permit && (p===src.path || p===state.other), ()=>state.folder)
  return {store,src,job,target,files,dir,vault,writes,views,state}
}
async function withdrawalRecovery() {
  for(const conflict of [false,true]){
    const {store:fixture,src,files,job,dir,vault,target}=bindingFixture()
    const b=new TFile('Read/B.md',job.line), c=new TFile('Read/C.md',job.line)
    files.set(b.path,b); files.set(c.path,c)
    src.text+='\n\n'+job.line
    const store=new Store(fixture.app,p=>[src,b,c].some(f=>f.path===p),()=>dir.path)
    let entry
    for(const [f,id,row] of [[src,'aa',0],[src,'ab',2],[b,'bb',0],[c,'cc',0]])
      entry=await store.save({...job,path:f.path,id,row,senseId:entry?'aa':''})
    const proof=await store.previewWithdrawal(entry,null)
    const before=[src.text,b.text,c.text], order=[], attempts=[]
    const file=files.get(target)
    vault.process=async (f,fn)=>{
      assert.equal(files.get(f.path),f)
      assert.equal(files.get(target),file)
      const label=f.path[5]
      attempts.push(label)
      if(f===c) throw Error('last')
      if(conflict && attempts.length===4) src.text='manual'
      const next=fn(f.text)
      if(!order.length) assert(!next.includes('#^ctx-'))
      f.text=next
      order.push(label)
    }
    await assert.rejects(store.withdraw(entry,null,proof), conflict?/撤回未完成/:/last/)
    assert.equal(attempts.join(''),'ABCBA')
    assert.equal(order.join(''),conflict?'ABB':'ABBA')
    assert.deepEqual([src.text,b.text,c.text],[conflict?'manual':before[0],before[1],before[2]])
    console.log('C2.3',attempts.join(''),order.join(''))
  }
  for (const mode of ['note','replace','silent','throw','gone','false','unknown','replacedAfterTrash']) {
    const {store,src,job,target,files,vault,writes}=bindingFixture()
    const entry=await store.save(job), original=files.get(target), before=src.text
    const proof=await store.previewWithdrawal(entry,'aa')
    const process=vault.process
    let calls=0
    writes.length=0
    vault.process=async (file,fn)=>{
      await process(file,fn)
      if (!file.text.includes('ctx-aa')) {
        if(mode==='note') original.text+='NEWNOTE'
        if(mode==='replace') files.set(target,new TFile(target,original.text))
      }
    }
    vault.adapter={exists:async path=>{
      if(mode==='unknown') throw Error('offline')
      return files.has(path)
    }}
    store.app.fileManager={trashFile:async()=>{
      calls++
      if(mode==='replacedAfterTrash') files.set(target,new TFile(target,original.text))
      if(['gone','false'].includes(mode)) files.delete(target)
      if(mode==='gone'||mode==='throw') throw Error('blocked')
      if(mode==='false') return false
    }}
    await assert.rejects(store.withdraw(entry,'aa',proof))
    const restore=['note','silent','throw'].includes(mode)
    assert.equal(calls,['note','replace'].includes(mode)?0:1)
    if(mode==='note') assert(original.text.endsWith('NEWNOTE'))
    console.log('C2',mode,calls,writes.filter(x=>x[0]==='assign').length,src.text===before)
    assert.equal(src.text===before,restore,mode)
    assert.equal(writes.filter(x=>x[0]==='assign').length,restore?2:1)
  }
}
async function bindingTests() {
  await withdrawalRecovery()
  const linked = 'A [[Words/VOC-bank#^ctx-aa|bank]] and willow. ^src-aa'
  const results = []
  for (const extra of ['', ' [[Words/VOC-bank#^ctx-aa|other]]']) {
    const {store,src,job,writes,target,files,dir,vault} = bindingFixture()
    src.text = extra + linked
    const status = await store.save(job).then(()=> 'saved', e=>e.message)
    console.log('B1.1', !!extra,status,writes)
    results.push(status === 'saved', writes.length)
    if (!extra) {
      assert.equal((await store.read(target)).entryId,'aa')
      vault.read = async f => {
        const body = f.text
        await Promise.resolve()
        dir.children[0] = new TFile(target,body)
        files.set(target,dir.children[0])
        return body
      }
      const accepted = await store.read(target).then(()=>true,()=>false)
      console.log('B1.4 replaced accepted',accepted)
      results.push(accepted)
    }
  }
  assert.deepEqual(results,[true,3,false,false,0])
  const {plan,linkCounts} = load('store')
  const {changeEntry,expectedBinding,checkBinding} = load('entry-format')
  for (const [text,n] of [[linked.replace('and','[[Words/VOC-bank#^ctx-aa|wrong]] and'),1],
    [linked.replace('|bank','|wrong'),0]]) {
    const {store,src,job,target,writes} = bindingFixture()
    const entry = await store.save(job)
    src.text = text
    writes.length = 0
    const counts = linkCounts(text,target,'aa','bank')
    assert.deepEqual([counts.existing,counts.markers],[n,n+1])
    await assert.rejects(store.save(job),/别名/)
    await assert.rejects(store.withdraw(entry,'aa', await store.previewWithdrawal(entry, 'aa')),/链接缺失或重复/)
    assert.deepEqual(writes,[])
    assert.equal(src.text,text)
  }
  const {job,target,store,files,src} = bindingFixture()
  assert.equal(await store.read(target),null)
  const entry = await store.save(job)
  assert.equal(src.text,linked)
  const expected = expectedBinding(target,null,job,'src-aa')
  checkBinding(entry,expected)
  for (const key of ['path','block','word','senseId','id'])
    assert.throws(()=>checkBinding({...entry,contexts:[{...entry.contexts[0],[key]:'bad'}]},expected))
  for (const patch of [{entryId:'bad'},{path:'bad'},{senses:[]},{contexts:entry.contexts.concat(entry.contexts)}])
    assert.throws(()=>checkBinding({...entry,...patch},expected))
  const body = files.get(target).text.replace(/\r?\n/g,'\r\n') + '\r\n手写\r\n'
  for (const senseId of ['aa','']) {
    const j = {...job,id:'bb',senseId}
    const next = changeEntry(body,entry,j,'src-aa')
    const after = parse(next,target)
    checkBinding(after,expectedBinding(target,entry,j,'src-aa'))
    assert.equal(after.contexts.find(c=>c.id==='bb').senseId,senseId||'bb')
    assert(next.includes('手写\r\n') && !/(?<!\r)\n/.test(next))
    assert.equal(after.collectedAt,entry.collectedAt)
  }
  assert.throws(()=>changeEntry(body,entry,{...job,senseId:'bb'},'src-aa'),/义项/)
  assert.throws(()=>changeEntry(body,entry,{...job,meaning:'不同'},'src-aa'),/重试/)
  const line = 'A bank and bank. ^manual'
  assert.equal(plan(line,{...job,line,col:11},target).next,'A bank and [[Words/VOC-bank#^ctx-aa|bank]]. ^manual')
  const shared = linked.replace('willow','[[Words/VOC-willow#^ctx-bb|willow]]').replace('src-aa','manual')
  assert.equal(plan(shared,job,target).block,'manual')
  assert.throws(()=>plan(shared+'\n\nX ^manual',job,target),/重复/)
  for (const line of ['`bank`','[[bank]]','# bank','> bank'])
    assert.throws(()=>plan(line,{...job,line,col:line.indexOf('bank')},target))
  await assert.rejects(store.read('Other/VOC-bank.md'),/目录/)
  files.get(target).text = 'broken'
  await assert.rejects(store.read(target))
  console.log('PASS B1.1–5 counts 1/2 0/1, identities, CRLF, manual, protected areas')
}
async function stageTests() {
  const moduleStore = load('store')
  const flow = {}
  const code = ts.transpile(fs.readFileSync('src/flow.ts','utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020})
  Function('exports','require',code)(flow, id=>id==='./store'?moduleStore:{})
  for (const stage of ['beforeWrite','targetUnknown','targetVerified','sourceUnknown']) {
    const error = new moduleStore.SaveFailure(stage,Error('test'))
    error.message = stage==='beforeWrite'?'词条已保存':'替换提示'
    assert.equal(flow.needsReview(error),stage!=='beforeWrite')
  }
  assert.equal(flow.needsReview(Error('词条已保存')),false)
  for (const fault of ['normal','replace','delete','backlink']) {
    const {vault,files,src,dir,store,job,target,writes} = bindingFixture()
    const create = vault.create
    vault.create = async (...args) => {
      const file = await create(...args)
      if (fault==='replace') {
        dir.children[0] = new TFile(target,file.text)
        files.set(target,dir.children[0])
      }
      if (fault==='delete') {files.delete(target);dir.children.length=0}
      if (fault==='backlink') file.text = file.text.replace('Read/A#','Read/B#')
      return file
    }
    const result = await store.save(job).then(()=> 'verified',e=>e.stage || e.message)
    const changes = writes.filter(([op,p])=>op==='assign' && p===src.path).length
    console.log('B2.1',fault,result,changes)
    assert.deepEqual([result,changes],fault==='normal'?['verified',1]:['targetUnknown',0])
    if (fault!=='normal') assert.equal(src.text,job.line)
  }
  async function seeded() {
    const x = bindingFixture()
    x.src.text = x.job.line = x.job.sentence = 'A bank and bank.'
    await x.store.save(x.job)
    x.writes.length = 0
    x.second = {...x.job,id:'bb',col:11,senseId:'aa',zh:'不同'}
    return x
  }
  for (const fault of ['sense','back','normal']) {
    const {vault,src,store,second,target,writes} = await seeded()
    const original = src.text, processFile = vault.process
    vault.process = async (f,fn) => {
      await processFile(f,fn)
      if (f.path!==target) return
      if (fault==='sense') f.text = f.text.replace('voc-context bb aa','voc-context bb cc')
      if (fault==='back') f.text = f.text.replaceAll('Read/A#','Read/B#')
    }
    if (fault==='normal') {
      const e = await store.save(second)
      assert.equal(e.contexts.length,2)
      assert.equal(e.senses[0].zh,'银行')
    } else {
      await assert.rejects(store.save(second),{stage:'targetUnknown'})
      assert.equal(src.text,original)
      assert(!writes.some(([,p])=>p===src.path))
    }
  }
  for (const fault of ['replace','deny','late','finalObject','finalBack']) {
    const {vault,files,dir,src,store,job,target,state,writes} = bindingFixture()
    const processFile = vault.process, read = vault.read
    const replace = () => {
      dir.children[0] = new TFile(target,files.get(target).text)
      files.set(target,dir.children[0])
    }
    vault.process = async (f,fn) => {
      if (fault==='replace') replace()
      if (fault==='deny') state.permit=false
      await processFile(f,fn)
      if (fault==='late') state.permit=false
    }
    vault.read = async f => {
      if (f.path===target && src.text.includes('ctx-aa')) {
        if (fault==='finalObject') replace()
        if (fault==='finalBack') f.text=f.text.replace('Read/A#','Read/B#')
      }
      return read(f)
    }
    const early = ['replace','deny'].includes(fault)
    await assert.rejects(store.save(job),{stage:early?'targetVerified':'sourceUnknown'})
    assert.equal(writes.filter(([op])=>op==='assign').length,early?0:1)
    assert.equal(src.text.split('#^ctx-aa|').length,early?1:2)
    assert.equal(job.id,'aa')
  }
  for (const side of ['target','source']) for (const flushed of [false,true]) {
    const {views,store,src,files,target,second} = await seeded()
    const f = side==='target'?files.get(target):src
    let buffer=f.text, tx=0, saves=0
    views.push({view:Object.assign(new MarkdownView(),{
      file:f,getMode:()=> 'source',
      editor:{getValue:()=>buffer,offsetToPos:i=>i,transaction:({changes:[c]})=>{
        tx++
        buffer=buffer.slice(0,c.from)+c.text+buffer.slice(c.to)
      }},
      save:async()=>{if(flushed) f.text=buffer; if(++saves===1) throw Error('save rejected')}
    })})
    await assert.rejects(store.save(second),{stage:side==='target'?'targetUnknown':'sourceUnknown'})
    assert.equal(tx,1)
    assert.equal(saves,1)
    if (flushed) assert.equal((await store.save(second,true)).contexts.length,2)
    else await assert.rejects(store.save(second,true),/磁盘不一致/)
    assert.equal(tx,1)
  }
  for (const reject of [false,true]) {
    const {store,job,vault} = bindingFixture()
    let release, entered
    const waiting = new Promise(resolve=>{entered=resolve})
    const gate = new Promise(resolve=>{release=resolve})
    const read=vault.read
    vault.read=async f=>{
      vault.read=read
      entered()
      await gate
      if(reject) throw Error('first')
      return read(f)
    }
    const first = store.save(job)
    await waiting
    const extra={Note:'original'}, prior={sentence:job.sentence,meaning:job.meaning}
    const second = store.save({...job,extra,prior,update:!reject,meaning:'new'})
    extra.Note='changed'
    prior.meaning='changed'
    release()
    if(reject) await assert.rejects(first,/first/)
    else await first
    const entry=await second
    if(reject) assert.equal(entry.senses[0].extra.Note,'original')
    assert.equal(entry.contexts[0].meaning,'new')
  }
  for (const meaning of ['营业','new','third']) {
    const {store,job,src,files,target,writes} = await seeded()
    const f=files.get(target), original=src.text
    f.text=f.text.replace('营业',meaning)
    const update={...job,update:true,prior:{meaning:'营业',sentence:job.sentence},meaning:'new'}
    if(meaning==='third') await assert.rejects(store.save(update),/改动/)
    else assert.equal((await store.save(update)).contexts[0].meaning,'new')
    assert.equal(src.text,original)
    assert(!writes.some(([,p])=>p===src.path))
    assert.equal(parse(f.text,target).senses[0].zh,'银行')
  }
  console.log('PASS B2.2–7 target, callback, final read, buffer/disk, queue, update')
}
async function resumeTests() {
  const x = bindingFixture()
  const {store,src,target,job,vault,writes,files} = x
  const processFile=vault.process
  vault.process=async()=>{throw Error('offline')}
  await assert.rejects(store.save(job),{stage:'targetVerified'})
  assert.equal(src.text,job.line)
  assert.equal(parse(files.get(target).text,target).contexts.length,1)
  vault.process=processFile
  writes.length=0
  await store.save(job,true)
  console.log('B3.1 retry',writes)
  assert.deepEqual(writes,[['process',src.path],['assign',src.path]])
  writes.length=0
  await store.save(job,true)
  assert.deepEqual(writes,[])
  for (const fault of ['delete','move','missing','meaning','duplicate','editor','entryId','block']) {
    const {store,files,dir,job,src,target,vault,writes,views}=bindingFixture()
    let receipt
    vault.process=async()=>{throw Error('offline')}
    await assert.rejects(store.save(job,false,{prepare:r=>{receipt=r}}),{stage:'targetVerified'})
    const file=files.get(target)
    if(fault==='move'||fault==='delete') {
      files.delete(target)
      dir.children.length=0
      if(fault==='move') {file.path='Words/other.md'; files.set(file.path,file)}
    }
    if(fault==='missing') file.text=file.text.replaceAll('aa','cc')
    if(fault==='meaning') file.text=file.text.replace('营业','changed')
    if(fault==='entryId') file.text=file.text.replace('3 aa -->','3 zz -->')
    if(fault==='duplicate') src.text=linkedText()+ ' [[Words/VOC-bank#^ctx-aa|other]]'
    function linkedText(){return 'A [[Words/VOC-bank#^ctx-aa|bank]] and willow. ^src-aa'}
    if(fault==='block') src.text+=' ^manual'
    if(fault==='editor') views.push({view:Object.assign(new MarkdownView(),{file,getMode:()=> 'source',editor:{getValue:()=>file.text+'x'}})})
    const before=[src.text,file.text]
    writes.length=0
    vault.process=async()=>{writes.push('unexpected')}
    for(let i=0;i<2;i++) await assert.rejects(store.save(job,true,{receipt}),{stage:'beforeWrite'})
    assert.deepEqual([src.text,file.text],before)
    assert.deepEqual(writes,[])
  }
  const mod=load('store'), exportsFlow={}
  const code=ts.transpile(fs.readFileSync('src/flow.ts','utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020})
  Function('exports','require','MutationObserver','window',code)(exportsFlow,id=>id==='./store'?mod:
    id==='./ai'?{sourceRanges:{},explanationStyle:()=>''}:{},class{observe(){}},{})
  class Flow extends exportsFlow.Flow {bindLinks(){} badges(){}}
  for (const fault of ['first','second','legacy','storage','normal']) {
    const {src,job,vault,target,files,writes}=bindingFixture()
    const key='vocabulary-lab-drafts-v1'
    let json=JSON.stringify([{...job,folder:'Words',stage:'draft'}])
    const noop=()=>{}
    const app={vault:Object.assign(vault,{on:noop}),workspace:{on:noop,getLeavesOfType:()=>[],containerEl:{ownerDocument:{}}},
      loadLocalStorage:k=>k===key?JSON.parse(json):null,saveLocalStorage:(k,val)=>{
        assert.equal(k,key)
        if(fault==='storage'||(fault==='second'&&!val.length)) throw Error('storage')
        json=JSON.stringify(val)
      }}
    const lab={app,enabled:true,cfg:{folder:'Words'},permitted:p=>p===src.path,register:noop,
      registerEvent:noop,registerDomEvent:noop,addCommand:noop}
    const flow=new Flow(lab), processFile=vault.process
    if(fault==='first'||fault==='legacy') vault.process=async()=>{throw Error('first')}
    if(fault==='normal') {
      await flow.submitDraft(flow.drafts[0])
      assert.equal(flow.drafts.length,0)
      assert.equal(writes.length,3)
      continue
    }
    await assert.rejects(flow.submitDraft(flow.drafts[0]),/first|storage/)
    assert.equal(flow.drafts.length,1)
    if(fault==='storage') {
      assert.deepEqual(writes,[])
      assert.equal(flow.drafts[0].meaning,job.meaning)
      continue
    }
    assert.equal(JSON.parse(json)[0].receipt.entryId,'aa')
    if(fault==='legacy') json=JSON.stringify([{...job,folder:'Words',partial:true}])
    app.saveLocalStorage=(k,val)=>{json=JSON.stringify(val)}
    vault.process=processFile
    writes.length=0
    const reopened=new Flow(lab)
    assert.notEqual(reopened.store,flow.store)
    await reopened.submitDraft(reopened.drafts[0])
    assert.equal(json,'[]')
    assert.equal(writes.length,fault==='second'?0:2)
    assert.equal(parse(files.get(target).text,target).contexts.length,1)
    assert.equal(src.text.split('#^ctx-aa|').length,2)
  }
  console.log('PASS B3.1–5 resume-only, identity conflicts, JSON restart, storage failure')
}
async function paragraphTests() {
  for (const fail of [false,true]) {
    const {store,src,job,files,vault} = bindingFixture()
    const b={...job,id:'bb',word:'willow',lemma:'willow',col:11,zh:'柳树'}
    const processFile=vault.process
    let first=true
    vault.process=async(f,fn)=>{
      if (fail && first && f===src) {first=false;throw Error('offline')}
      return processFile(f,fn)
    }
    const [aResult,bResult]=await Promise.allSettled([store.save(job),store.save(b)])
    const created=files.has('Words/VOC-willow.md')
    console.log('B4.1',fail,aResult.status,bResult.status,created)
    assert.equal(aResult.status,fail?'rejected':'fulfilled')
    assert.equal(created,!fail)
    if(fail) {
      assert.match(bResult.reason.message,/先补前一条/)
      await store.save(job,true)
      await store.save(b)
    }
    assert.equal(src.text,'A [[Words/VOC-bank#^ctx-aa|bank]] and [[Words/VOC-willow#^ctx-bb|willow]]. ^src-aa')
    for (const word of ['bank','willow']) assert.equal((await store.lookup(word)).contexts[0].block,'src-aa')
  }
  for(const mode of ['repeat','crlf','manual','separate','old','folder','permission','move','other']) {
    console.log('B4 mode',mode)
    const {store,src,job,files,vault,dir,state,writes,target}=bindingFixture()
    const b={...job,id:'bb',word:'willow',lemma:'willow',col:11,zh:'柳树'}
    if(mode==='repeat') {
      src.text=job.line=b.line='A bank and bank.'
      b.word=b.lemma='bank'
      b.senseId='aa'
    }
    if(['crlf','separate'].includes(mode)) {
      job.line='A bank and'
      b.line='willow.  '
      b.col=0
      b.row=mode==='separate'?2:1
      src.text=job.line+'\r\n'.repeat(b.row)+b.line
    }
    if(['manual','folder','permission','move'].includes(mode)) src.text=job.line=b.line=job.line+' ^manual'
    const processFile=vault.process
    vault.process=async()=>{throw Error('offline')}
    await assert.rejects(store.save(job),{stage:'targetVerified'})
    vault.process=processFile
    writes.length=0
    if(['repeat','crlf'].includes(mode)) {
      await assert.rejects(store.save(b),/先补前一条/)
      assert.deepEqual(writes,[])
      await store.save(job,true)
      const entry=await store.save(b)
      if(mode==='repeat'){
        assert.deepEqual(entry.contexts.map(c=>[c.id,c.block,c.senseId]),[['aa','src-aa','aa'],['bb','src-aa','aa']])
        assert.equal(src.text,'A [[Words/VOC-bank#^ctx-aa|bank]] and [[Words/VOC-bank#^ctx-bb|bank]]. ^src-aa')
        await store.withdraw(entry,'aa')
        assert.equal(src.text,'A bank and [[Words/VOC-bank#^ctx-bb|bank]]. ^src-aa')
      } else assert.equal(src.text,'A [[Words/VOC-bank#^ctx-aa|bank]] and\r\n[[Words/VOC-willow#^ctx-bb|willow]].   ^src-aa')
    } else if(mode==='manual'||mode==='separate') {
      const other=await store.save(b)
      assert.equal(other.contexts[0].block,mode==='manual'?'manual':'src-bb')
      const entry=await store.save(job,true)
      assert.equal(entry.contexts[0].block,mode==='manual'?'manual':'src-aa')
      if(mode==='manual') {
        vault.adapter={exists:async p=>files.has(p)}
        store.app.fileManager={trashFile:async file=>{files.delete(file.path);dir.children.splice(dir.children.indexOf(file),1)}}
        await store.withdraw(entry,'aa', await store.previewWithdrawal(entry, 'aa'))
        await store.withdraw(other,'bb', await store.previewWithdrawal(other, 'bb'))
        assert.equal(src.text,job.line)
      }
    } else if(mode==='old') {
      src.text='A bank and [[Words/VOC-willow#^ctx-bb|willow]]. ^src-bb'
      const before=src.text
      for(let i=0;i<2;i++) await assert.rejects(store.save(job,true),/src-aa.*src-bb/)
      assert.equal(src.text,before)
      assert.deepEqual(writes,[])
    } else if(mode==='other') {
      state.other='Read/B.md'
      files.set(state.other,new TFile(state.other,b.line))
      await store.save({...b,path:state.other})
      assert.equal(src.text,job.line)
      assert(files.get(state.other).text.includes('ctx-bb'))
    } else {
      const read=vault.read
      let reached=0
      vault.read=async f=>{
        const body=await read(f)
        if(f.path===target){
          reached++
          if(mode==='folder') state.folder='Elsewhere'
          if(mode==='permission') state.permit=false
          if(mode==='move') src.text='moved '+src.text
        }
        return body
      }
      await assert.rejects(store.save(b),{stage:'beforeWrite'})
      assert.equal(reached,1)
      assert.deepEqual(writes,[])
    }
  }
  console.log('PASS B4.2–5 shared senses, CRLF, manual withdrawal, independent paragraphs, conflict, stale tasks')
}
;(async () => {
  {
    const {store,src,job,files,target,dir,state,writes,vault} = bindingFixture()
    const inspect = () => store.reviewDraft({...job,folder:dir.path})
    const original = src.text
    assert.equal((await inspect()).status,'未完成收录')
    src.text='Intro.\n\n'+original
    assert.equal((await inspect()).hit.row,2)
    src.text+='\n\n'+original
    assert.equal((await inspect()).status,'位置不唯一')
    src.text='A different bank.'
    assert.equal((await inspect()).status,'原文已变化')
    assert.equal((await inspect()).hit,undefined)
    src.text=original
    const {changeEntry}=load('entry-format')
    const entry=new TFile(target,changeEntry('',null,job,'src-aa'))
    files.set(target,entry)
    dir.children.push(entry)
    assert.equal((await inspect()).status,'待补链接')
    src.text=load('store').plan(original,job,target).next
    assert.equal((await inspect()).status,'已收录')
    entry.text=entry.text.replace('Read/A#','Read/B#')
    assert.equal((await inspect()).status,'待核对')
    files.delete(src.path)
    assert.equal((await inspect()).status,'原文未找到')
    files.set(src.path,src)
    const read=vault.read
    vault.read=async f=>{state.permit=false;return read(f)}
    await assert.rejects(inspect(),/权限/)
    state.permit=false
    await assert.rejects(inspect())
    assert.equal(writes.length,0)
    console.log('I.2 missing, moved, ambiguous, changed, pending, linked, conflicting, denied; writes 0')
  }
  await paragraphTests()
  await resumeTests()
  await stageTests()
  await bindingTests()
  const start = source.text
  await assert.rejects(store.save(job), /词条已保存/)
  assert.equal(source.text, start)
  fail = false
  const f = dir.children[0]
  const first = f.text.match(/^首次收录时间: (.+)$/m)[1]
  const format = load('entry-format')
  const v3 = f.text
  const entry = format.parse(v3, f.path)
  assert.equal(entry.entryId, job.id)
  assert.equal(entry.version, 3)
  assert.equal(entry.contexts[0].collectedAt, Date.parse(first))
  assert.equal(entry.collectedAt, Date.parse(first))
  assert.equal(entry.contexts[0].stamp, '00:00')
  for (const bad of [
    v3.slice(v3.indexOf('<!-- vocabulary-lab ')),
    v3.replace(first, '2025-02-31T00:00:00.000Z'),
    v3.replace('vocabulary-lab 3', 'vocabulary-lab 4'),
    v3.replace('voc-context abc abc', 'voc-context abc xyz'),
    v3.replace('voc-context abc abc ' + first, 'voc-context abc abc'),
    v3.replace('首次收录时间:', '首次收录时间: ' + first + '\n首次收录时间:'),
    v3 + '\n<!-- /voc-context -->',
  ]) {
    f.text = bad
    await assert.rejects(store.save(job))
    assert.equal(f.text, bad)
    assert.equal(source.text, start)
  }
  for (const version of [1, 2]) {
    let legacy = v3
      .slice(v3.indexOf('<!-- vocabulary-lab '))
      .replace('3 abc -->', version + ' ' + first + ' -->')
      .replace('abc abc ' + first, 'abc abc')
    if (version === 1) legacy = legacy.replace('## 银行', '## 旧标题\n\n**中文释义** 银行')
    const old = format.parse(legacy, f.path)
    assert.equal(old.version, version)
    assert.equal(old.senses[0].zh, '银行')
    const added = format.changeEntry(legacy, old, { ...job, id: 'next', senseId: 'abc' }, 'old')
    const reread = format.parse(format.addDateProperty(added), f.path)
    format.checkBinding(reread, format.expectedBinding(f.path, old, {...job,id:'next',senseId:'abc'}, 'old'))
    assert.equal(reread.entryId, undefined)
    assert.equal(reread.contexts.length, 2)
    assert.equal(reread.collectedAt, entry.collectedAt)
    assert.equal(reread.contexts[1].collectedAt, undefined)
  }
  f.text = v3.replace(/\n/g, '\r\n')
  console.log('PASS: v3 UTC, IDs, malformed input protection and v1/v2 append')
  f.text += '\r\n手写内容\r\n'
  await Promise.all([store.save(job), store.save(job)])
  assert.equal((await store.lookup('Bank')).contexts.length, 1)
  assert.equal(
    source.text,
    'At the bank, the [[Reading/Vocabulary/VOC-bank#^ctx-abc|bank]] opened. ^src-abc\r\n\r\nThe river bank. ^old\r\n',
  )
  await store.save({ ...job, id: 'def', col: 7, senseId: 'abc' })
  await store.save({
    ...job,
    id: 'ghi',
    line: 'The river bank. ^old',
    row: 2,
    col: 10,
    zh: '河岸',
    en: 'riverside',
  })
  assert(!/(?<!\r)\n/.test(f.text))
  const saved = source.text
  const result = await store.save({ ...job, update: true, meaning: '更新', sentence: 'revised' })
  assert.equal(f.text.match(/^首次收录时间: (.+)$/m)[1], first)
  assert.equal(result.senses.length, 2)
  assert.equal(result.contexts.length, 3)
  assert.equal(result.contexts[0].meaning, '更新')
  assert.equal(result.contexts[2].block, 'old')
  assert.equal(source.text, saved)
  assert(f.text.includes('手写内容'))
  assert.equal(source.text.match(/\^src-abc/g).length, 1)
  const originalBody = f.text
  f.text = f.text
    .replace('## 银行', '## 银行\n\n**中文释义** 银行\n\n**音标** old\n\n保留我')
    .replace(/\r?\n/g, '\r\n')
  const card = await store.lookup('bank')
  const draft = structuredClone(card)
  Object.assign(draft.senses[0], {
    zh: '金融机构',
    pos: 'n.',
    en: '$1 lender',
    extra: { 音标: 'new', 用法: 'money' },
  })
  draft.contexts[1].sentence = 'another $1'
  draft.contexts[1].meaning = '第二处'
  draft.senses[1].zh = '堤岸'
  await store.editEntry(card, draft)
  assert.deepEqual(await store.lookup('bank'), draft)
  assert(f.text.includes('## 金融机构\r\n\r\n**中文释义** 金融机构'))
  assert(f.text.includes('保留我') && !/(?<!\r)\n/.test(f.text))
  assert.equal(source.text, saved)
  await assert.rejects(store.editEntry(card, draft), /变化/)
  f.text = originalBody
  console.log('PASS: entry editor, shared senses, legacy fields, extras, Markdown, stale edits')
  const snapshot = f.text
  await assert.rejects(store.save({ ...job, id: 'another' }))
  await assert.rejects(store.save({ ...job, id: 'another', line: 'changed' }))
  permit = false
  await assert.rejects(store.save(job))
  permit = true
  assert.equal(snapshot, f.text)
  await app.vault.create(dir.path + '/VOC-other.md', 'unmanaged')
  await assert.rejects(store.lookup('other'), /同名/)
  await assert.rejects(store.read('Outside/VOC-test.md'))
  let saves = 0
  const view = Object.assign(new MarkdownView(), {
    file: source,
    getMode: () => 'source',
    save: async () => {
      saves++
    },
    editor: {
      getValue: () => source.text,
      offsetToPos: (i) => i,
      transaction: ({ changes: [c] }) => {
        source.text = source.text.slice(0, c.from) + c.text + source.text.slice(c.to)
      },
    },
  })
  leaves.push({ view })
  await store.save({
    ...job,
    id: 'xyz',
    line: source.text.split('\r')[0],
    word: 'At',
    col: 0,
    lemma: 'at',
    stamp: '',
    pos: '',
    zh: '',
    meaning: '',
    en: '',
  })
  assert.equal(saves, 1)
  assert(source.text.startsWith('[[Reading/Vocabulary/VOC-at#^ctx-xyz|At]]'))
  const at = await store.lookup('at')
  const target = files.get(at.path)
  target.text += '\nNEWNOTE\n'
  assert.deepEqual(await store.lookup('at'), at)
  const linkedAt = source.text
  let deletes = 0
  app.fileManager.trashFile = async () => { deletes++ }
  const baseline = saves
  await assert.rejects(store.withdraw(at, 'xyz'), /预览/)
  assert.equal(deletes, 0)
  assert.equal(saves, baseline)
  const show = () => store.previewWithdrawal(at, 'xyz')
  const shown = await show()
  assert.equal(shown.body, target.text)
  assert(shown.body.includes('NEWNOTE'))
  const stable = target.text
  target.text += 'late'
  await assert.rejects(store.withdraw(at, 'xyz', shown), /预览/)
  target.text = stable
  const queued = await show()
  let release
  store.queue = new Promise(resolve => { release = resolve })
  const pending = store.withdraw(at, 'xyz', queued)
  target.text = stable.replace('NEWNOTE\n', 'NEWNOTE\r\n')
  release()
  await assert.rejects(pending, /预览/)
  target.text = stable
  await assert.rejects(store.withdraw(at, 'xyz', queued), /预览/)
  const swapped = await show()
  files.set(at.path, new TFile(at.path, stable))
  await assert.rejects(store.withdraw(at, 'xyz', swapped))
  files.set(at.path, target)
  const open = await show()
  leaves.push({view:Object.assign(new MarkdownView(), {file:target,getMode:()=> 'source',editor:{getValue:()=>stable}})})
  await assert.rejects(store.withdraw(at, 'xyz', open), /阅读模式/)
  leaves.pop()
  for (const bad of ['unknown', '', undefined]) await assert.rejects(store.withdraw(at, bad))
  await assert.rejects(store.withdraw(result, null, await show()), /预览/)
  await assert.rejects(store.withdraw(at, null, await show()), /预览/)
  assert.deepEqual([saves-baseline, deletes, source.text, target.text], [0,0,linkedAt,stable])
  console.log('PASS C1.1–5 NEWNOTE, click/queue, identity/editor, missing, ID/scope; writes=0 trash=0')
  const tickets = await Promise.all(Array.from({length:10}, show))
  app.fileManager.trashFile = async () => {
    throw Error('trash unavailable')
  }
  const intact = source.text
  const save = view.save
  view.save = async () => {
    view.save = save
    throw Error('editor failed')
  }
  await assert.rejects(store.withdraw(at, 'xyz', tickets.shift()), /editor failed/)
  assert.equal(source.text, intact)
  await assert.rejects(store.withdraw(at, 'xyz', tickets.shift()), /trash unavailable/)
  assert.equal(source.text, intact)
  for (const reason of ['rejected', null, { code: 1 }]) {
    app.fileManager.trashFile = () => Promise.reject(reason)
    await assert.rejects(store.withdraw(at, 'xyz', tickets.shift()), e => e instanceof Error && e.message === '删除失败')
    assert.equal(source.text, intact)
  }
  for (const value of [false, undefined, true]) {
    app.fileManager.trashFile = async () => value
    await assert.rejects(store.withdraw(at, 'xyz', tickets.shift()), /未删除/)
    assert.equal(source.text, intact)
  }
  const targetFile = files.get(at.path)
  app.fileManager.trashFile = async () => { files.delete(at.path); return false }
  await assert.rejects(store.withdraw(at, 'xyz', tickets.shift()), /状态异常/)
  assert.equal(source.text, saved)
  files.set(at.path, targetFile)
  source.text = intact
  app.fileManager.trashFile = async (file) => {
    files.delete(file.path)
    dir.children = dir.children.filter((x) => x !== file)
  }
  await store.withdraw(at, 'xyz', tickets.shift())
  assert.equal(source.text, saved)
  assert.equal(await store.lookup('at'), null)
  const original = source.text
  source.text += source.text
  await assert.rejects(store.withdraw(result, 'abc'), /重复/)
  assert.equal(f.text, snapshot)
  source.text = original
  await store.withdraw(result, 'abc')
  assert(source.text.includes('the bank opened. ^src-abc'))
  assert(source.text.includes('#^ctx-def'))
  await assert.rejects(store.withdraw(result, 'def'), /变化/)
  f.text = f.text
    .replace('<!-- voc-context ghi', '**个人笔记** 自定义字段\n\n<!-- voc-context ghi')
    .replace('<!-- /voc-sense ghi', '## 手写标题\n**备注** 不能丢\n<!-- /voc-sense ghi')
  const left = await store.lookup('bank')
  assert.equal(left.entryId, job.id)
  assert.equal(left.contexts.length, 2)
  assert.equal(left.senses.length, 2)
  f.text += '\nLATESTNOTE\n'
  const trashBefore = app.fileManager.trashFile
  app.fileManager.trashFile = async () => { deletes++ }
  await store.withdraw(left, 'ghi')
  assert(f.text.includes('LATESTNOTE'))
  assert.equal(deletes, 0)
  app.fileManager.trashFile = trashBefore
  assert.equal((await store.lookup('bank')).senses.length, 1)
  assert(f.text.includes('手写内容'))
  assert(source.text.endsWith('The river bank. ^old\r\n'))
  assert(
    f.text.includes('**个人笔记** 自定义字段') && f.text.includes('## 手写标题\n**备注** 不能丢'),
  )
  const another = new TFile('Reading/Another.md', 'A bank.')
  files.set(another.path, another)
  const bulk = new Store(
    app,
    (p) => p === source.path || p === another.path,
    () => dir.path,
  )
  await bulk.save({
    ...job,
    path: another.path,
    id: 'more',
    line: another.text,
    col: 2,
    senseId: 'abc',
  })
  const whole = await bulk.lookup('bank')
  const bulkTickets = await Promise.all(Array.from({length:4}, () => bulk.previewWithdrawal(whole, null)))
  const before = source.text,
    second = another.text
  another.text = 'changed'
  await assert.rejects(bulk.withdraw(whole, null, bulkTickets.shift()), /缺失/)
  assert.equal(source.text, before)
  another.text = second
  const trash = app.fileManager.trashFile
  app.fileManager.trashFile = async () => {
    throw Error('blocked')
  }
  await assert.rejects(bulk.withdraw(whole, null, bulkTickets.shift()), /blocked/)
  assert.equal(source.text, before)
  assert.equal(another.text, second)
  app.fileManager.trashFile = async () => { another.text = 'concurrent'; throw Error('blocked') }
  await assert.rejects(bulk.withdraw(whole, null, bulkTickets.shift()), /撤回未完成/)
  assert.equal(another.text, 'concurrent')
  assert.equal(source.text, before)
  another.text = second
  app.fileManager.trashFile = trash
  await bulk.withdraw(whole, null, bulkTickets.shift())
  assert(!source.text.includes('#^ctx-') && another.text === 'A bank.')
  const external = await bulk.save({
    ...job,
    path: another.path,
    id: 'linked',
    line: another.text,
    col: 2,
  })
  app.metadataCache = {
    resolvedLinks: { 'Note.md': { [another.path]: 1 } },
    getCache: () => ({ embeds: [{ link: 'Reading/Another#^src-linked' }] }),
    getFileCache: () => null,
  }
  await bulk.withdraw(external, null, await bulk.previewWithdrawal(external, null))
  assert.equal(another.text, 'A bank. ^src-linked')
  console.log('PASS: orphan anchor removal and external embed protection')
  assert.equal(await bulk.lookup('bank'), null)
  console.log(
    'PASS: multi-file withdrawal, preflight, rollback, editor save failure, handwritten notes',
  )
  console.log('PASS: withdrawal, rollback, duplicate, stale, shared sense, last context')
  console.log(
    'PASS: partial save/retry, queue, repeats, two senses, three contexts, CRLF, blocks, permission, conflict, notes, editor transaction',
  )
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
