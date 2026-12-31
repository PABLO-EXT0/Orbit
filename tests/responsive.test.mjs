import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join,extname} from 'node:path';

const ui = new URL('../ui/', import.meta.url);
const read = file => readFileSync(new URL(file,ui));
const sizes = [[360,560],[390,844],[600,800],[699,900],[700,560],[768,1024],
  [900,650],[1024,768],[1100,700],[1101,700],[1366,768],[1920,1080],[2560,1080],[699,650]];

test('Library owns the layout on both sides of the desktop breakpoint',()=>{
  const base=read('orbit.css').toString();
  assert.doesNotMatch(base,/\.orbit\.pc\.fill[^{}]*\.(hud|panel)\s*\{[^}]*\bwidth:\s*\d+px/);
  const css=read('library.css').toString();
  const [,breakpoint]=read('main.js').toString().match(/matchMedia\('(\(min-width: [0-9]+px\))'\)/);
  assert.ok(css.includes('@media'+breakpoint));
  for (const [width] of sizes) {
    const headerSpace = width>=700 ? width-2*Math.min(.05*width,Math.max(14,.1*width-56)) : .9*width;
    const tools=3*42+(width>=700?16:4);
    if(width>=700) assert.ok((headerSpace*.51-16)/2>=tools);
    else assert.ok(headerSpace>=tools+12+130);
  }
});

// Run the actual interface against its browser-only demo. No native installer is involved.
async function exercise(sizes){
  const iframe=document.querySelector('iframe');
  const doc=iframe.contentDocument;
  const get=q=>doc.querySelector(q);
  const rect=q=>get(q).getBoundingClientRect();
  const wait=()=>new Promise(resolve=>setTimeout(resolve,80));
  const style=doc.createElement('style');
  style.textContent='*{animation:none!important;transition:none!important}';
  doc.head.append(style);
  await doc.fonts.ready;
  for(const [w,h] of sizes){
    iframe.width=w;iframe.height=h;
    await wait();
    const check=(ok,message)=>{if(!ok) throw Error(w+'x'+h+' '+message)};
    check(get('#app').classList.contains(w>=700?'pc':'phone'),'layout');
    check(Math.abs(rect('.hud').width-w)<2,'cover width');
    const nav=rect('nav');
    check(nav.left>=-1&&nav.right<=w+1&&nav.bottom<=h+1,'navigation');
    if(w>=700)check(rect('.brand').right<=nav.left&&nav.right<=rect('.tools').left,'header collision');
    else check(nav.top>=rect('.hud').bottom-1,'bottom bar collision');
    const ids=Array.from(doc.querySelectorAll('.marks button'),b=>b.dataset.id);
    check(ids.length>=11,'catalog');
    for(const id of ids){
      get('.marks [data-id="'+id+'"]').click();
      const art=rect('.artwork'),title=rect('.detailLink'),action=rect('.copy .act');
      check(art.width>w*.3&&art.height>=190,id+' poster');
      check(title.right<=action.left+1||title.bottom<=action.top+1,id+' action overlap');
      check(get('.hud').scrollWidth<=get('.hud').clientWidth+1,id+' overflow');
      check(rect('.pager').bottom<=rect('.hud').bottom+1,id+' pager clipped');
    }
    get('.artwork').click();
    check(rect('.panel').width>=w-1,'detail width');
    check(rect('.shot').width>=Math.min(w*.8,680),'screenshot');
    get('.back').click();
    for(const tab of ['apps','updates','settings','home']){
      get('[data-tab="'+tab+'"]').click();
      if(tab!=='home')check(get('.panel').scrollWidth<=get('.panel').clientWidth+1,tab+' overflow');
    }
  }
}

// The page replaces its whole body, iframe included, with PASS or with what went wrong.
async function result(profile){
  const until=Date.now()+60000;
  let port;
  while(!port){
    assert.ok(Date.now()<until,'Chromium did not start');
    await delay(100);
    port=await readFile(join(profile,'DevToolsActivePort'),'utf8').then(t=>t.split('\n')[0],()=>null);
  }
  let page;
  while(!page){
    assert.ok(Date.now()<until,'Chromium opened no page');
    await delay(100);
    page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page'&&t.url.startsWith('http'));
  }
  const socket=new WebSocket(page.webSocketDebuggerUrl);
  await once(socket,'open');
  try{
    for(let id=1;Date.now()<until;id++){
      socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{returnByValue:true,
        expression:"document.body&&!document.querySelector('iframe')?document.body.textContent:null"}}));
      const [message]=await once(socket,'message');
      const value=JSON.parse(message.data).result?.result?.value;
      if(value)return value;
      await delay(250);
    }
    return 'timed out';
  }finally{socket.close()}
}

const chrome=process.env.CHROME_BIN || ['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
test('resize Library in Chromium and check all covers and tabs',{skip:!chrome&&'Set CHROME_BIN to run the layout test'},async()=>{
  const profile=await mkdtemp(join(tmpdir(),'library-layout-'));
  const server=createServer((req,res)=>{
    if(req.url==='/'){
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><meta charset="utf-8"><body><iframe src="/index.html"></iframe><script>'+
        'onload=()=>('+exercise.toString()+')('+JSON.stringify(sizes)+').then(()=>document.body.textContent="PASS").catch(e=>document.body.textContent=e.message)</script>');
      return;
    }
    const file=req.url.slice(1);
    const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};
    if(!/^(?:(?:img|fonts)\/)?[\w.-]+$/.test(file)||!types[extname(file)]||!existsSync(new URL(file,ui))){res.writeHead(404);res.end();return}
    res.setHeader('Content-Type',types[extname(file)]);res.end(read(file));
  });
  let browser;
  try{
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    // Not --dump-dom: under its virtual time Chromium may draw no frame after a resize, and without a frame
    // the page never hears that it crossed the breakpoint. So run it in real time and ask for the result.
    browser=spawn(chrome,['--headless','--disable-gpu','--no-first-run','--user-data-dir='+profile,
      '--remote-debugging-port=0','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore'});
    assert.equal(await result(profile),'PASS');
  }finally{
    if(browser&&browser.exitCode===null&&browser.signalCode===null){const gone=once(browser,'exit');browser.kill();await gone}
    server.closeAllConnections();server.close();await rm(profile,{recursive:true,force:true,maxRetries:5});
  }
});
