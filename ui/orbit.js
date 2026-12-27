// The cover and app list consume the same signed catalog and native actions as Updates.
const Home = (() => {
  const covers = {
    boxcar: ['#94e3bb','File transfer','Send files over your own Wi-Fi link.'],
    cueform: ['#ffcb82','Music player','Stream music with synced lyrics.'],
    ledger: ['#ffae79','Daily planner','Plan your alarms, routine and budget.'],
    underpass: ['#85e4c4','Personal VPN','Connect to your own VPN server.'],
    vortexmc: ['#ffab79','Minecraft launcher','Launch Minecraft with your favorite mods.'],
    sleeve: ['#ffb8d5','Photo album','Browse your memories one day at a time.'],
    yardshift: ['#ffbf68','Truck dispatch','Match drivers, trucks and routes.'],
    sweep: ['#ffb8af','Disk cleaner','Find large files and reclaim space.'],
    grabbit: ['#e4acff','Video downloader','Download videos and entire playlists.'],
    vidsize: ['#88e2d6','Video compressor','Shrink videos and keep the originals.'],
    backseat: ['#a9ceff','Remote desktop','Control your laptop from your phone.'],
    lastgig: ['#ffa78b','Data monitor','See which apps use your data.']
  };
  const button = (command,id,cls,label,...kids) => h('button', {
    class:cls,'data-do':command,'data-id':id,'aria-label':label
  },...kids);
  const number = i => String(i+1).padStart(2,'0');
  function collection(s){
    const byId = new Map(s.snap.apps.map(a=>[a.id,a]));
    return [...new Set([...Object.keys(covers),...byId.keys()])].map(id=>byId.get(id)).filter(Boolean);
  }
  function appsPage(s){
    const list=collection(s).filter(a=>!s.libraryFilter || (s.libraryFilter===1?isInstalled(a):a.status!=='none'));
    return [h('h2',null,'Apps'),h('div',{class:'segments'},['All','Installed',s.snap.device==='phone'?'Android':'This PC'].map((label,i)=>
      h('button',{'data-do':'filter','data-k':i,'aria-pressed':String((s.libraryFilter||0)===i)},label))),
      ...(list.length?list.map(a=>h('section',{class:'listing'},
        button('app',a.id,'lookup',a.name,icon(a,44),h('span',null,h('b',null,a.name),h('small',null,art(a.id)?.what))),
        act(s,a),tracked(s,a),fail(a))):[h('p',null,'No apps in this selection yet.')])];
  }
  function move(s,n){
    const apps=collection(s),i=Math.max(0,apps.findIndex(a=>a.id===s.coverId));
    if(!apps.length)return;
    s.coverId=apps[(i+n+apps.length)%apps.length].id;
    s.sync();
  }
  function bind(s){
    let gate=0,start;
    s.hud.addEventListener('pointerdown',e=>{
      start=e.target.closest('.artwork')?[e.clientX,e.clientY]:null;
    });
    s.hud.addEventListener('pointercancel',()=>start=null);
    s.hud.addEventListener('pointerup',e=>{
      if(!start)return;
      const dx=start[0]-e.clientX,dy=start[1]-e.clientY;start=null;
      if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)){
        gate=performance.now()+350;move(s,Math.sign(dx));
      }
    });
    s.hud.addEventListener('click',e=>{
      if(e.detail&&performance.now()<gate&&e.target.closest('.artwork'))e.stopPropagation();
    },true);
    s.hud.addEventListener('wheel',e=>{
      if(!e.ctrlKey&&Math.abs(e.deltaY)>5&&s.hud.scrollHeight<=s.hud.clientHeight+1&&performance.now()>gate){
        gate=performance.now()+420;move(s,Math.sign(e.deltaY));
      }
    },{passive:true});
    document.addEventListener('keydown',e=>{
      if(s.el.dataset.view==='home'&&s.snap&&s.sheet.hidden&&!s.self&&['ArrowRight','ArrowLeft'].includes(e.key))move(s,e.key==='ArrowRight'?1:-1);
    });
  }
  function sync(s){
    if(s.el.dataset.view!=='home')return;
    if(!s.libraryBound){bind(s);s.libraryBound=true;}
    const apps=collection(s);
    if(!apps.length)return;
    const i=Math.max(0,apps.findIndex(a=>a.id===s.coverId)),a=apps[i];
    s.coverId=a.id;
    const [color,role,line]=Object.hasOwn(covers,a.id)?covers[a.id]:[cleanColor(a.color),'App',a.name];
    s.el.style.setProperty('--a',color);
    const devices=art(a.id)?.shots||[],pc=devices.includes('pc'),phone=devices.includes('phone');
    const picture=d=>h('img',{src:'img/shot-'+a.id+'-'+d+'.webp',alt:'',draggable:'false'});
    const poster=button('app',a.id,'artwork '+(pc?(phone?'':'solo'):'portrait'),'View '+a.name,
      h('span',{class:'printsheet'},h('span',{class:'issue'},number(i)),h('span',{class:'press'},'PABLO / LIBRARY'),h('span',{class:'barcode'})),
      h('span',{class:'print'},pc&&h('span',{class:'photo wide'},picture('pc'),h('b',null,a.name.toUpperCase()+' / '+number(i))),
      phone&&h('span',{class:'photo narrow'},picture('phone'))),
      h('span',{class:'seal'},icon(a,54)));
    const copy=h('div',{class:'copy'},h('div',{class:'type'},role),
      h('div',{class:'spread'},h('h1',null,button('app',a.id,'detailLink',a.name,a.name)),act(s,a)),
      h('p',null,line),tracked(s,a),fail(a));
    const pager=h('div',{class:'pager'},button('slide','-1','turn','Previous cover','←'),
      h('div',{class:'marks'},apps.map((b,j)=>button('jump',b.id,i===j?'sel':'',b.name))),
      button('slide','1','turn','Next cover','→'));
    s.hud.replaceChildren(h('div',{class:'edition'},poster,copy,pager));
  }
  return {sync,move,appsPage,turn(){},kick(){},answer(){},asking:()=>null,settled:()=>Promise.resolve()};
})();
