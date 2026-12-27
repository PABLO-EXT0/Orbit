import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read = f => readFileSync(new URL('../ui/'+f,import.meta.url),'utf8');

function element(tag){
  return {tag,attrs:{},style:{setProperty(){}},children:[],
    setAttribute(k,v){this.attrs[k]=v},append(...nodes){this.children.push(...nodes)},
    replaceChildren(...nodes){this.children=nodes},addEventListener(){}};
}
function nodes(node){
  return node?.children ? [node,...node.children.flatMap(nodes)] : [];
}
for(const device of ['phone','pc'])test('Library covers, catalog, and native action mapping on '+device,()=>{
  const document={createElement:element,createElementNS:(_,tag)=>element(tag),addEventListener(){}};
  const ctx=vm.createContext({document,matchMedia:()=>({}),structuredClone});
  vm.runInContext(['model.js','demo.js','core.js','orbit.js'].map(read).join('\n;')+
    ';globalThis.lib={Home,demoSnapshot,action,appPage,ART}',ctx);
  const {Home,demoSnapshot,action,appPage,ART}=ctx.lib;
  const snap=demoSnapshot('updates',device);
  const state={el:{dataset:{view:'home'},style:{setProperty(){}}},snap,hud:element('div'),sync(){Home.sync(this)},
    history:{},progress:{},closing:new Set(),pick:0};
  state.sync();
  const first=state.coverId;
  const seen=new Set();
  for(let i=0;i<snap.apps.length;i++){
    const a=snap.apps.find(x=>x.id===state.coverId);
    seen.add(a.id);
    const buttons=nodes(state.hud).map(b=>b.attrs);
    assert.ok(buttons.some(b=>b['data-do']==='app'&&b['data-id']===a.id));
    const [cmd]=action(a,device);
    if(cmd)assert.ok(buttons.some(b=>b['data-do']===cmd&&b['data-id']===a.id));
    if(a.status==='none')assert.ok(!buttons.some(b=>b['data-do']==='install'));
    const gallery=appPage(state,a).flatMap(nodes).filter(x=>x.attrs.src?.startsWith('img/shot-'));
    assert.equal(gallery.length,ART[a.id].shots.length);
    Home.move(state,1);
  }
  assert.equal(first,state.coverId);
  assert.equal(seen.size,snap.apps.length);
  assert.equal(Home.appsPage(state).length,2+snap.apps.length);
  state.libraryFilter=2;
  assert.equal(Home.appsPage(state).length,2+snap.apps.filter(a=>a.status!=='none').length);
});
