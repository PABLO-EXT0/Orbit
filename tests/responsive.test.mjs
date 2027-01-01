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

// Run the actual interface against its browser-only demo, with 3D switched off: the flat islands have to fit
// every window, and the words and lists are the same ones that lie over the world.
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
    const inside=r=>r.left>=-1&&r.right<=w+1&&r.top>=-1&&r.bottom<=h+1;
    check(get('#app').classList.contains(w>=700?'pc':'phone'),'layout');
    get('.tabs [data-tab="islands"]').click();
    check(inside(rect('.tabs'))&&inside(rect('.chk')),'header');
    const cards=Array.from(doc.querySelectorAll('.lab'));
    check(cards.length>=12,'catalog');
    const mid=rect('.mid');
    for(const card of cards){
      const r=card.getBoundingClientRect(),id=card.dataset.app;
      check(inside(r)&&r.height>=44,id+' card off the window');
      check(r.top>=mid.bottom-1,id+' card under the headline');
      if(w<700)check(r.bottom<=rect('.tabs').top+1,id+' card under the tabs');
    }
    for(const card of cards){
      const id=card.dataset.app;
      get('.lab[data-app="'+id+'"] .go').click();
      const say=rect('.say');
      check(inside(say),id+' words off the window');
      check(say.top>=rect('.top .brand').bottom-1,id+' words under the header');
      check(get('.say').scrollWidth<=get('.say').clientWidth+1,id+' overflow');
      const row=rect('.say .row');
      for(const other of ['.names','.ar']){
        const o=rect(other);
        check(!o.width||o.left>=row.right-1||o.top>=row.bottom-1||o.bottom<=row.top+1,id+' buttons under '+other);
      }
      get('.tabs [data-tab="islands"]').click();
    }
    for(const tab of ['updates','settings']){
      get('.tabs [data-tab="'+tab+'"]').click();
      check(inside(rect('.panel')),tab+' panel');
      if(w<700)check(rect('.panel').bottom<=rect('.tabs').top+1,tab+' under the tabs');
      check(get('.panel').scrollWidth<=get('.panel').clientWidth+1,tab+' overflow');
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
test('resize Skydock in Chromium and check every island and tab',{skip:!chrome&&'Set CHROME_BIN to run the layout test'},async()=>{
  const profile=await mkdtemp(join(tmpdir(),'orbit-layout-'));
  const server=createServer((req,res)=>{
    if(req.url==='/'){
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><meta charset="utf-8"><body><iframe src="/index.html"></iframe><script>'+
        'onload=()=>('+exercise.toString()+')('+JSON.stringify(sizes)+').then(()=>document.body.textContent="PASS").catch(e=>document.body.textContent=e.message)</script>');
      return;
    }
    const file=req.url.slice(1);
    const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};
    if(!/^(?:(?:img|fonts|scene|vendor)\/)?[\w.-]+$/.test(file)||!types[extname(file)]||!existsSync(new URL(file,ui))){res.writeHead(404);res.end();return}
    res.setHeader('Content-Type',types[extname(file)]);res.end(read(file));
  });
  let browser;
  try{
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    // Not --dump-dom: under its virtual time Chromium may draw no frame after a resize, and without a frame
    // the page never hears that it crossed the breakpoint. So run it in real time and ask for the result.
    browser=spawn(chrome,['--headless','--disable-gpu','--disable-3d-apis','--no-first-run','--user-data-dir='+profile,
      '--remote-debugging-port=0','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore'});
    assert.equal(await result(profile),'PASS');
  }finally{
    if(browser&&browser.exitCode===null&&browser.signalCode===null){const gone=once(browser,'exit');browser.kill();await gone}
    server.closeAllConnections();server.close();await rm(profile,{recursive:true,force:true,maxRetries:5});
  }
});
