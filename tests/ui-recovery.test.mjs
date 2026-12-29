import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Exercise the shipped handlers and loader, without booting the page or fetching GIS data.
const source=fs.readFileSync(new URL('../site/app.js',import.meta.url),'utf8')
  .replace(/^import .*;\r?\n/gm,'').replace(/\binit\(\);\s*$/,'');
function fixture(fetch=async()=>({ok:true,json:async()=>({pages:20})})){
  const nodes=new Map(),errors=[];
  const element=()=>({hidden:false,children:[],
    classList:{toggle(name,value){this[name]=value;},contains(name){return !!this[name];}},
    scrollTo(left,top){this.scrollLeft=left;this.scrollTop=top;},attributes:{},_text:'',
    set id(value){this._id=value;nodes.set(value,this);},get id(){return this._id;},
    set textContent(value){this._text=value;this.children=[];},get textContent(){return this._text;},
    setAttribute(key,value){this.attributes[key]=value;},removeAttribute(key){delete this.attributes[key];},
    prepend(child){this.children.unshift(child);},replaceChildren(...children){this.children=children;},
    focus(){document.activeElement=this;},querySelector(){return nodes.get('viewer');},
  });
  const document={activeElement:null,getElementById:id=>nodes.get(id)||null,createElement:element,createTextNode:text=>({textContent:text})};
  for(const id of ['workspace','toast','presentation','viewer','presentation-rights-intro','presentation-slide','slide-frame','slide-zoom','slide-page','slide-rights-note','slide-prev','slide-next']){const node=element();node.id=id;}
  const context={document,fetch,console:{error:(...args)=>errors.push(args)},setTimeout:()=>1,clearTimeout:()=>{}};
  vm.runInNewContext(source+`
    globalThis.app={
      setup(spatialLoader){spatial=spatialLoader;selected={id:'1'};comparison=['1','192'];view='compare';state.pref='13';
        updateCompareButton=()=>events.push('count');
        renderCompare=()=>{if(spatial.needsSpecies(comparison,state))throw new Error('Missing summary');events.push('table');};
        saveURL=()=>events.push('url');},
      remove:toggleComparison,slides:initSlides,
      snapshot:()=>({ids:[...comparison],events:[...events]})
    };const events=[];
  `,context);
  return {app:context.app,nodes,document,errors};
}
const ids=f=>Array.from(f.app.snapshot().ids),events=f=>Array.from(f.app.snapshot().events);

test('comparison removal waits for the current filter data before committing count, rows and URL',async()=>{
  const f=fixture();let loaded=false,release;
  f.app.setup({needsSpecies:()=>!loaded,ensureSpecies:()=>new Promise(resolve=>release=()=>{loaded=true;resolve();})});
  const operation=f.app.remove('192');
  assert.deepEqual(ids(f),['1','192']);assert.deepEqual(events(f),[]);
  release();await operation;
  assert.deepEqual(ids(f),['1']);assert.deepEqual(events(f),['count','table','url']);assert.equal(f.errors.length,0);
});
test('failed comparison removal preserves the complete selection and succeeds on retry',async()=>{
  const f=fixture();let loaded=false,fail=true;
  f.app.setup({needsSpecies:()=>!loaded,ensureSpecies:async()=>{if(fail)throw new Error('offline');loaded=true;}});
  await f.app.remove('192');assert.deepEqual(ids(f),['1','192']);assert.deepEqual(events(f),[]);assert.equal(f.errors.length,1);
  fail=false;await f.app.remove('192');assert.deepEqual(ids(f),['1']);assert.deepEqual(events(f),['count','table','url']);
});
test('cached comparison removal still updates immediately',async()=>{
  const f=fixture();f.app.setup({needsSpecies:()=>false,ensureSpecies:()=>{throw new Error('Unexpected fetch');}});
  await f.app.remove('192');assert.deepEqual(ids(f),['1']);assert.deepEqual(events(f),['count','table','url']);
});
test('slide HTTP failure exposes a retry and does not suppress the next attempt',async()=>{
  let calls=0;const f=fixture(async()=>++calls===1?{ok:false}:{ok:true,json:async()=>({pages:20})});
  await f.app.slides();assert.equal(calls,1);assert.equal(f.nodes.get('presentation').hidden,false);assert.equal(f.nodes.get('viewer').hidden,true);
  const retry=f.nodes.get('retry-presentation');assert.equal(typeof retry.onclick,'function');assert.equal(f.nodes.get('presentation-status').attributes.role,'status');
  f.document.activeElement=retry;await retry.onclick();
  assert.equal(calls,2);assert.equal(f.nodes.get('viewer').hidden,false);assert.equal(f.nodes.get('slide-page').textContent,'1 / 20');assert.equal(f.nodes.get('presentation-status').hidden,true);assert.equal(f.document.activeElement,f.nodes.get('slide-next'));
  f.nodes.get('slide-next').onclick();assert.equal(f.nodes.get('slide-page').textContent,'2 / 20');
  await f.app.slides();assert.equal(calls,2);
});
test('invalid or rejected slide responses can be retried by reopening the view',async()=>{
  let calls=0;const f=fixture(async()=>{calls++;if(calls===1)throw new Error('offline');return {ok:true,json:async()=>({pages:calls===2?0:20})};});
  await f.app.slides();await f.app.slides();assert.equal(f.nodes.get('viewer').hidden,true);
  await f.app.slides();assert.equal(calls,3);assert.equal(f.nodes.get('viewer').hidden,false);assert.equal(f.errors.length,2);
});
test('concurrent requests for slides share one in-flight load',async()=>{
  let calls=0,release;const f=fixture(()=>{calls++;return new Promise(resolve=>release=()=>resolve({ok:true,json:async()=>({pages:20})}));});
  const first=f.app.slides();await f.app.slides();assert.equal(calls,1);release();await first;assert.equal(f.nodes.get('viewer').hidden,false);
});

test('exact search prioritizes Japanese and scientific names while keeping other matches in order',()=>{
  const items=[['オオジョロウグモ','Trichonephila pilipes'],['ジョロウグモ','Trichonephila clavata'],['コガネグモ','Argiope amoena']];
  const prioritize=vm.runInNewContext(source+';exactFirst');
  for(const term of ['ジョロウグモ','trichonephila clavata']){
    assert.deepEqual(Array.from(prioritize(items,term,item=>item)),[items[1],items[0],items[2]]);
  }
  assert.equal(prioritize(items,'',item=>item),items);
});

test('range label uses the displayed geographic bounds in both save views',()=>{
  const renderRange=vm.runInNewContext(source+';renderRange',{document:{createElement:()=>({})}});
  function rangeLabel(bounds){
    const target={replaceChildren(...nodes){
      assert.equal(nodes.filter(n=>n.className==='quantity').length,2);
      this.textContent=nodes.map(n=>n.textContent??n).join('');
    }};
    renderRange(target,bounds);
    return target.textContent;
  }
  assert.match(rangeLabel({west:139.231,east:139.39,south:35.99,north:36.05}),/139\.23～139\.39° .*35\.99～36\.05°/);
  assert.match(rangeLabel(null),/地図で/);
});

test('enlarged slides return to the full frame when changing pages',async()=>{
  const f=fixture();
  await f.app.slides();
  const frame=f.nodes.get('slide-frame'),zoom=f.nodes.get('slide-zoom');
  zoom.onclick();
  assert.equal(frame.classList.contains('enlarged'),true);
  assert.equal(frame.tabIndex,0);
  frame.scrollTo(120,80);
  f.nodes.get('slide-next').onclick();
  assert.equal(frame.classList.contains('enlarged'),false);
  assert.deepEqual([frame.scrollLeft,frame.scrollTop],[0,0]);
  assert.equal(zoom.textContent,'スライドを拡大');
});
