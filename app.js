(function(){
'use strict';
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const clone=o=>o?JSON.parse(JSON.stringify(o)):null;
const STORES=['ideas','cats','audit','media','blobs'];
let S={ideas:[],cats:[],audit:[],media:[]},META={},db;
let V={v:'home',id:null,from:'ideas',f:{q:'',cat:'',status:'',fav:false,archived:'no',from:'',to:'',opp:false}};
let CAP={id:null,title:'',text:'',cat:''};
const by=id=>S.ideas.find(x=>x.id===id);
/* ---------- IndexedDB ---------- */
function open(){return new Promise((res,rej)=>{
  const r=indexedDB.open('afkari',1);
  r.onupgradeneeded=()=>{const d=r.result;STORES.forEach(s=>d.createObjectStore(s,{keyPath:'id'}));d.createObjectStore('meta',{keyPath:'k'});};
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
const tx=(st,m)=>db.transaction(st,m);
const done=t=>new Promise((res,rej)=>{t.oncomplete=()=>res();t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error);});
const getAll=st=>new Promise((res,rej)=>{const r=tx(st,'readonly').objectStore(st).getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
const getOne=(st,id)=>new Promise((res,rej)=>{const r=tx(st,'readonly').objectStore(st).get(id);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
async function put(st,o){const t=tx(st,'readwrite');t.objectStore(st).put(o);await done(t);}
async function del(st,id){const t=tx(st,'readwrite');t.objectStore(st).delete(id);await done(t);}
async function putMeta(k,v){META[k]=v;await put('meta',{k,v});}
async function loadAll(){
  for(const s of ['ideas','cats','audit','media'])S[s]=await getAll(s);
  META={};(await getAll('meta')).forEach(x=>META[x.k]=x.v);
}
/* ---------- audit ---------- */
const ACT={create:'إضافة',update:'تعديل',delete:'حذف',archive:'أرشفة',restore:'استعادة من الأرشيف',status:'تغيير الحالة',convert:'تحويل إلى إجراء',import:'استيراد نسخة',wipe:'مسح الكل',attach:'إضافة مرفق',detach:'حذف مرفق',revert:'استرجاع نسخة قديمة',category:'تصنيف'};
async function log(action,i,note,before){
  const e={id:uid(),ts:Date.now(),action,ref:i?i.id:'',t:i?AC.title(i):'',note:note||''};
  if(before)e.before=before;
  S.audit.push(e);await put('audit',e);
}
const lastUpd={};
async function logUpd(i){const n=Date.now();if(lastUpd[i.id]&&n-lastUpd[i.id]<600000)return;lastUpd[i.id]=n;await log('update',i);}
/* ---------- revisions (thinking-space history) ---------- */
function maybeRev(i,force){
  i.revs=i.revs||[];const l=i.revs[i.revs.length-1];
  const same=l&&l.title===i.title&&l.text===i.text&&l.think===i.think;
  if(same)return false;
  if(force||!l||Date.now()-l.ts>120000){i.revs.push({ts:Date.now(),title:i.title,text:i.text,think:i.think});if(i.revs.length>60)i.revs.shift();return true;}
  return false;
}
async function saveIdea(i,opts){
  opts=opts||{};i.updated=Date.now();
  maybeRev(i,opts.rev);
  const k=S.ideas.findIndex(x=>x.id===i.id);if(k<0)S.ideas.push(i);else S.ideas[k]=i;
  await put('ideas',i);
}
function newIdea(o){
  const t=Date.now();
  const i=Object.assign({id:uid(),title:'',text:'',think:'',cat:'',status:'new',fav:false,archived:false,opp:false,created:t,updated:t,dev:{},links:[],acts:[],revs:[]},o||{});
  return i;
}
/* ---------- helpers ---------- */
const DF=new Intl.DateTimeFormat('ar-EG-u-nu-latn',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
const fdt=ts=>DF.format(new Date(ts));
const pend=new Map();
function sched(key,fn,ms){clearTimeout((pend.get(key)||{}).t);pend.set(key,{fn,t:setTimeout(async()=>{pend.delete(key);await fn();},ms==null?400:ms)});}
async function flush(){const all=[...pend.values()];pend.clear();for(const p of all){clearTimeout(p.t);await p.fn();}}
function toast(m){const t=$('#toast');t.textContent=m;t.style.opacity=1;clearTimeout(toast.t);toast.t=setTimeout(()=>t.style.opacity=0,2400);}
function setSaved(ok,msg){const e=$('#saved');if(e){e.textContent=msg||(ok?'✓ تم الحفظ تلقائيًا':'جاري الحفظ…');e.className='saved'+(ok?' ok':'');}}
/* ---------- sheets ---------- */
let sheetResolve=null;
function sheet(html){$('#sheetroot').innerHTML='<div class="sheet-bg" data-act="sheet-bg"><div class="sheet" role="dialog">'+html+'</div></div>';hydrate();}
function closeSheet(){$('#sheetroot').innerHTML='';}
function confirmSheet(title,msg,ok,danger){
  return new Promise(res=>{
    sheet('<h3>'+esc(title)+'</h3><p class="sub">'+esc(msg)+'</p><div class="row"><button class="btn" data-act="c-no">إلغاء</button><button class="btn '+(danger?'danger':'pri')+'" data-act="c-yes">'+esc(ok)+'</button></div>');
    sheetResolve=v=>{sheetResolve=null;closeSheet();res(v);};
  });
}
function askText(title,label,ok,type,val,ph){
  return new Promise(res=>{
    sheet('<h3>'+esc(title)+'</h3><label>'+esc(label)+'</label><input id="ask-i" '+(type==='password'?'type="password" autocomplete="off"':'type="text"')+' value="'+esc(val||'')+'" placeholder="'+esc(ph||'')+'"><div class="row"><button class="btn" data-act="a-no">إلغاء</button><button class="btn pri" data-act="a-yes">'+esc(ok)+'</button></div>');
    sheetResolve=v=>{const val=$('#ask-i')?$('#ask-i').value.trim():'';sheetResolve=null;closeSheet();res(v&&val?val:null);};
    setTimeout(()=>{const e=$('#ask-i');if(e)e.focus();},50);
  });
}
/* ---------- media (blobs kept in their own store) ---------- */
const URLS=new Map();
async function urlOf(id){
  if(URLS.has(id))return URLS.get(id);
  const r=await getOne('blobs',id);if(!r)return null;
  const u=URL.createObjectURL(r.blob);URLS.set(id,u);return u;
}
async function hydrate(){
  for(const el of [...document.querySelectorAll('[data-blob]')]){
    const u=await urlOf(el.dataset.blob);
    if(u){if(el.tagName==='A')el.href=u;else el.src=u;}
  }
}
async function addMedia(ideaId,kind,blob,name,extra){
  const m=Object.assign({id:uid(),ideaId,kind,name,mime:blob.type||'',size:blob.size,ts:Date.now(),note:''},extra||{});
  const t=tx(['blobs','media'],'readwrite');
  t.objectStore('blobs').put({id:m.id,blob});t.objectStore('media').put(m);
  await done(t);S.media.push(m);return m;
}
async function removeMedia(id){
  const t=tx(['blobs','media'],'readwrite');t.objectStore('blobs').delete(id);t.objectStore('media').delete(id);await done(t);
  S.media=S.media.filter(m=>m.id!==id);
  if(URLS.has(id)){URL.revokeObjectURL(URLS.get(id));URLS.delete(id);}
}
function imgToBlob(file){
  return new Promise((res,rej)=>{
    const u=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      const m=1600,k=Math.min(1,m/Math.max(img.width,img.height)),c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(u);
      c.toBlob(b=>b?res(b):rej(new Error('blob')),'image/jpeg',0.82);
    };
    img.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('img'));};img.src=u;
  });
}
const MAXF=40*1024*1024;
async function attachFiles(ideaId,files){
  let n=0;
  for(const f of files){
    if(f.size>MAXF){toast('الملف '+f.name+' أكبر من 40 ميجا');continue;}
    if(!f.size){toast('الملف '+(f.name||'بدون اسم')+' فاضي، مفيش حاجة اتخزنت');continue;}
    try{
      if(/^image\//.test(f.type)){
        let b;try{b=await imgToBlob(f);}catch(e){b=null;}
        if(b)await addMedia(ideaId,'image',b,f.name||'صورة');else await addMedia(ideaId,'file',f,f.name||'ملف');
      }else await addMedia(ideaId,'file',f,f.name||'ملف');
      n++;
    }catch(e){toast('تعذر حفظ '+(f.name||'الملف'));}
  }
  if(n){const i=by(ideaId);if(i){await saveIdea(i);await log('attach',i,n+' مرفق');}}
  return n;
}
const sizeTxt=b=>b>1048576?(b/1048576).toFixed(1)+' ميجا':Math.max(1,Math.round(b/1024))+' كيلو';
/* ---------- voice ---------- */
const canRec=()=>typeof MediaRecorder!=='undefined'&&!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia);
let REC=null;
function pickMime(){
  for(const m of ['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus']){try{if(MediaRecorder.isTypeSupported(m))return m;}catch(e){}}
  return '';
}
async function openVoice(getId){
  if(!canRec())return toast('المتصفح ده مش بيدعم التسجيل الصوتي');
  sheet('<h3>تسجيل صوتي</h3><div class="rec"><div class="timer" id="rtimer">00:00</div><div class="sub" id="rstate">اضغط بدء وابدأ الكلام</div></div><div class="row"><button class="btn" data-act="rec-cancel">إلغاء</button><button class="btn pri" id="rbtn" data-act="rec-toggle">بدء التسجيل</button></div><p class="hint">التسجيل بيتحفظ على الجهاز فقط. التطبيق مش بيحوّل الصوت لنص: اكتب النص بإيدك تحت التسجيل، أو استخدم ميكروفون الكيبورد.</p>');
  REC={getId,state:'idle'};
}
async function recToggle(){
  if(!REC)return;
  if(REC.state==='idle'){
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const mime=pickMime(),mr=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);
      REC.stream=stream;REC.mr=mr;REC.chunks=[];REC.t0=Date.now();REC.state='rec';
      mr.ondataavailable=e=>{if(e.data&&e.data.size)REC.chunks.push(e.data);};
      mr.start(1000);
      REC.iv=setInterval(()=>{const s=Math.floor((Date.now()-REC.t0)/1000),e=$('#rtimer');if(e)e.textContent=AC.pad(Math.floor(s/60))+':'+AC.pad(s%60);},300);
      $('#rstate').innerHTML='<span class="recdot"></span>جاري التسجيل';$('#rbtn').textContent='إيقاف وحفظ';
    }catch(e){toast('مفيش إذن للميكروفون');}
  }else if(REC.state==='rec'){
    REC.state='saving';clearInterval(REC.iv);
    const mr=REC.mr,dur=Math.round((Date.now()-REC.t0)/1000);
    await new Promise(r=>{mr.onstop=r;mr.stop();});
    REC.stream.getTracks().forEach(t=>t.stop());
    const blob=new Blob(REC.chunks,{type:mr.mimeType||'audio/mp4'});
    const getId=REC.getId;REC=null;closeSheet();
    if(!blob.size)return toast('التسجيل فاضي');
    const id=await getId();
    await addMedia(id,'audio',blob,'تسجيل '+fdt(Date.now()),{dur});
    const i=by(id);await saveIdea(i);await log('attach',i,'تسجيل صوتي '+dur+' ثانية');
    toast('تم حفظ التسجيل');render();
  }
}
function recCancel(){
  if(REC){clearInterval(REC.iv);try{if(REC.mr&&REC.mr.state!=='inactive')REC.mr.stop();}catch(e){}if(REC.stream)REC.stream.getTracks().forEach(t=>t.stop());REC=null;}
  closeSheet();
}
/* ---------- views ---------- */
const TABS=[['home','الرئيسية','⌂'],['inbox','الصندوق','✎'],['ideas','الأفكار','☰'],['more','المزيد','⋯']];
const tabOf=v=>({home:'home',inbox:'inbox',ideas:'ideas',idea:'ideas',more:'more',cats:'more',audit:'more'}[v]||'home');
function chips(i){
  const c=[];
  if(i.cat)c.push('<span class="chip cat">'+esc(AC.catName(S.cats,i.cat))+'</span>');
  c.push('<span class="chip st-'+i.status+'">'+AC.STATUS[i.status]+'</span>');
  if(AC.isOpp(i)&&i.cat!=='c-opp')c.push('<span class="chip">فرصة</span>');
  const n=S.media.filter(m=>m.ideaId===i.id).length;if(n)c.push('<span class="chip">📎 '+n+'</span>');
  c.push('<span class="chip">'+esc(fdt(i.created))+'</span>');
  if(i.archived)c.push('<span class="chip">مؤرشفة</span>');
  return '<div class="meta">'+c.join('')+'</div>';
}
function card(i){
  return '<div class="icard" data-act="open" data-id="'+i.id+'" role="button"><div class="ct"><div style="min-width:0"><div class="t">'+esc(AC.title(i))+'</div>'+(i.text&&i.title?'<p>'+esc(i.text)+'</p>':(i.text&&i.text.indexOf('\n')>0?'<p>'+esc(i.text.slice(i.text.indexOf('\n')+1))+'</p>':''))+'</div><button class="star'+(i.fav?' on':'')+'" data-act="fav" data-id="'+i.id+'" aria-label="مفضلة">'+(i.fav?'★':'☆')+'</button></div>'+chips(i)+'</div>';
}
function render(){
  $('#tabs').innerHTML=TABS.map(t=>'<a href="#" data-act="tab" data-v="'+t[0]+'" class="'+(tabOf(V.v)===t[0]?'on':'')+'"><span>'+t[2]+'</span>'+t[1]+'</a>').join('');
  const fn={home:vHome,inbox:vInbox,ideas:vIdeas,idea:vIdea,more:vMore,cats:vCats,audit:vAudit}[V.v]||vHome;
  $('#app').innerHTML=fn();hydrate();
}
function vHome(){
  const d=AC.dashboard(S.ideas);
  const st=(n,l,a,hero)=>'<button class="stat'+(hero?' hero':'')+'" data-act="dash" data-k="'+a+'"><span class="sub">'+l+'</span><b>'+n+'</b></button>';
  return '<div class="top"><div><h1>AFKARI</h1><div class="sub">أفكاري · مخك التاني</div></div></div>'+
    '<button class="add-btn" data-act="quick">＋ سجّل فكرة الآن</button>'+
    '<h2>نظرة عامة</h2><div class="grid2">'+st(d.total,'إجمالي الأفكار','all',1)+st(d.fresh,'أفكار جديدة','new')+st(d.study,'قيد الدراسة','study')+st(d.opp,'فرص تجارية','opp')+st(d.project,'تحولت إلى مشاريع','project')+st(d.later,'مؤجلة','later')+'</div>'+
    (d.archived?'<p class="hint">'+d.archived+' فكرة في الأرشيف (غير محسوبة في الإجمالي).</p>':'')+
    '<h2>آخر الأفكار المضافة</h2>'+(d.recent.length?d.recent.map(card).join(''):'<div class="empty"><b>لسه مفيش أفكار</b>اضغط "سجّل فكرة الآن" وابدأ اكتب أول فكرة.</div>');
}
function vInbox(){
  const fresh=S.ideas.filter(i=>i.status==='new'&&!i.archived).sort((a,b)=>b.created-a.created).slice(0,30);
  const cur=CAP.id?by(CAP.id):null,mm=cur?S.media.filter(m=>m.ideaId===cur.id):[];
  return '<div class="top"><h1>الصندوق</h1></div>'+
    '<div class="capbox"><input type="text" id="cap-title" placeholder="عنوان (اختياري)" value="'+esc(CAP.title)+'" autocomplete="off">'+
    '<textarea id="cap-text" placeholder="اكتب فكرتك هنا… بتتحفظ لوحدها" style="margin-top:8px">'+esc(CAP.text)+'</textarea>'+
    '<select id="cap-cat" style="margin-top:8px"><option value="">تصنيف (اختياري)</option>'+AC.allCats(S.cats).map(c=>'<option value="'+c.id+'"'+(CAP.cat===c.id?' selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select>'+
    (mm.length?'<div class="meta" style="margin-top:8px">'+mm.map(m=>'<span class="chip">'+(m.kind==='image'?'🖼':m.kind==='audio'?'🎙':'📎')+' '+esc(m.name.slice(0,22))+'</span>').join('')+'</div>':'')+
    '<div class="saved" id="saved">'+(CAP.id?'✓ تم الحفظ تلقائيًا':'')+'</div>'+
    '<div class="capbar">'+(canRec()?'<button class="btn small" data-act="cap-voice">🎙 صوت</button>':'<button class="btn small" disabled title="غير مدعوم">🎙 غير مدعوم</button>')+
    '<label class="btn small" style="display:flex;align-items:center;justify-content:center;margin:0">🖼 صورة<input type="file" id="cap-img" accept="image/*" multiple hidden></label>'+
    '<label class="btn small" style="display:flex;align-items:center;justify-content:center;margin:0">📎 ملف<input type="file" id="cap-file" multiple hidden></label></div>'+
    '<div class="row"><button class="btn pri" data-act="cap-new">حفظ وفكرة جديدة</button></div></div>'+
    '<h2>في الصندوق ('+fresh.length+')</h2>'+(fresh.length?fresh.map(card).join(''):'<div class="empty"><b>الصندوق فاضي</b>أي فكرة تكتبها فوق بتظهر هنا.</div>');
}
const FL=()=>V.f;
function listHtml(){
  const L=AC.filter(S.ideas,S.cats,S.media,V.f);
  return '<div class="sub" style="margin:10px 0">'+L.length+' فكرة</div>'+(L.length?L.map(card).join(''):'<div class="empty"><b>مفيش نتائج</b>غيّر البحث أو الفلتر.</div>');
}
function vIdeas(){
  const f=V.f;
  return '<div class="top"><h1>'+(f.archived==='only'?'الأرشيف':'الأفكار')+'</h1></div>'+
    '<input type="text" id="q" placeholder="ابحث في كل الأفكار…" value="'+esc(f.q)+'" autocomplete="off">'+
    '<div class="grid2" style="margin-top:8px"><select id="f-cat"><option value="">كل التصنيفات</option>'+AC.allCats(S.cats).map(c=>'<option value="'+c.id+'"'+(f.cat===c.id?' selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select>'+
    '<select id="f-status"><option value="">كل الحالات</option>'+Object.keys(AC.STATUS).map(k=>'<option value="'+k+'"'+(f.status===k?' selected':'')+'>'+AC.STATUS[k]+'</option>').join('')+'</select></div>'+
    '<div class="grid2" style="margin-top:8px"><div><label style="margin-top:0">من تاريخ</label><input type="date" id="f-from" value="'+esc(f.from)+'"></div><div><label style="margin-top:0">إلى تاريخ</label><input type="date" id="f-to" value="'+esc(f.to)+'"></div></div>'+
    '<div class="seg wrapseg" style="margin-top:10px"><button data-act="tg-fav" class="'+(f.fav?'on':'')+'">★ المفضلة</button><button data-act="tg-opp" class="'+(f.opp?'on':'')+'">فرص تجارية</button><button data-act="tg-arch" class="'+(f.archived==='only'?'on':'')+'">المؤرشفة</button><button data-act="f-reset">مسح الفلاتر</button></div>'+
    '<div id="list">'+listHtml()+'</div>';
}
function vIdea(){
  const i=by(V.id);if(!i){V.v='ideas';return vIdeas();}
  const mm=S.media.filter(m=>m.ideaId===i.id),imgs=mm.filter(m=>m.kind==='image'),files=mm.filter(m=>m.kind==='file'),auds=mm.filter(m=>m.kind==='audio');
  const sel=(id,opts,cur,blank)=>'<select id="'+id+'">'+(blank?'<option value="">'+blank+'</option>':'')+opts.map(o=>'<option value="'+o[0]+'"'+(cur===o[0]?' selected':'')+'>'+esc(o[1])+'</option>').join('')+'</select>';
  return '<div class="top"><button class="back" data-act="back" aria-label="رجوع">→</button><div class="sub" style="flex:1">'+esc(fdt(i.created))+(i.archived?' · مؤرشفة':'')+'</div><button class="star'+(i.fav?' on':'')+'" data-act="fav" data-id="'+i.id+'">'+(i.fav?'★':'☆')+'</button><button class="back" data-act="idea-menu" aria-label="المزيد">⋯</button></div>'+
    '<input type="text" id="f-title" data-f="title" placeholder="العنوان (اختياري)" value="'+esc(i.title)+'" autocomplete="off">'+
    '<textarea data-f="text" id="f-text" placeholder="نص الفكرة" style="margin-top:8px;min-height:130px;font-size:17px">'+esc(i.text)+'</textarea>'+
    '<div class="saved" id="saved"></div>'+
    '<div class="grid2"><div><label style="margin-top:0">التصنيف</label>'+sel('i-cat',AC.allCats(S.cats).map(c=>[c.id,c.name]),i.cat,'بدون تصنيف')+'</div><div><label style="margin-top:0">حالة الفكرة</label>'+sel('i-status',Object.keys(AC.STATUS).map(k=>[k,AC.STATUS[k]]),i.status)+'</div></div>'+
    (i.acts&&i.acts.length?'<div class="meta" style="margin-top:10px">'+i.acts.map(a=>'<span class="chip ok">تم تجهيزها: '+AC.ACTIONS[a.k]+' · '+esc(fdt(a.ts))+'</span>').join('')+'</div>':'')+
    '<div class="sec"><h2>حوّلها لخطوة عملية</h2></div><div class="actgrid"><button class="hot" data-act="to" data-k="rotini">✓ مهمة في ROTINI</button><button data-act="to" data-k="project">◼ مشروع جديد</button><button data-act="to" data-k="study">◎ فرصة قيد الدراسة</button><button data-act="to" data-k="later">⏳ ملاحظة مؤجلة</button></div>'+
    '<div class="sec"><h2>مساحة التفكير</h2><button class="btn small" data-act="revs">سجل التعديلات ('+(i.revs||[]).length+')</button></div>'+
    '<textarea class="think" data-f="think" id="f-think" placeholder="اكتب بحرية: طوّر الفكرة، ملاحظات، أسئلة…">'+esc(i.think)+'</textarea><div class="row" style="margin-top:8px"><button class="btn small" data-act="snap">حفظ نسخة الآن</button></div>'+
    '<div class="sec"><h2>الروابط</h2><button class="btn small" data-act="add-link">＋ رابط</button></div>'+
    (i.links.length?i.links.map((l,k)=>'<div class="linkrow"><a href="'+esc(l.url)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label||l.url)+'</a><button class="btn small danger" data-act="del-link" data-k="'+k+'">حذف</button></div>').join(''):'<div class="hint">لا توجد روابط.</div>')+
    '<div class="sec"><h2>المرفقات</h2></div><div class="capbar">'+(canRec()?'<button class="btn small" data-act="idea-voice">🎙 تسجيل صوتي</button>':'<button class="btn small" disabled>🎙 غير مدعوم هنا</button>')+
    '<label class="btn small" style="display:flex;align-items:center;justify-content:center;margin:0">🖼 صورة<input type="file" id="i-img" accept="image/*" multiple hidden></label><label class="btn small" style="display:flex;align-items:center;justify-content:center;margin:0">📎 ملف<input type="file" id="i-file" multiple hidden></label></div>'+
    (imgs.length?'<div class="gal" style="margin-top:10px">'+imgs.map(m=>'<button data-act="view-img" data-id="'+m.id+'"><img data-blob="'+m.id+'" alt="'+esc(m.name)+'"></button>').join('')+'</div>':'')+
    '<div class="mlist" style="margin-top:10px">'+auds.map(m=>'<div class="mitem"><div class="sub">🎙 '+esc(m.name)+(m.dur?' · '+m.dur+' ث':'')+'</div><audio controls preload="none" data-blob="'+m.id+'"></audio><textarea data-note="'+m.id+'" placeholder="اكتب نص التسجيل هنا (اختياري، مش بيتحول تلقائيًا)" style="min-height:64px">'+esc(m.note)+'</textarea><div class="row"><button class="btn small danger" data-act="del-media" data-id="'+m.id+'">حذف التسجيل</button></div></div>').join('')+
    files.map(m=>'<div class="mitem"><div class="t">📎 '+esc(m.name)+'</div><div class="sub">'+sizeTxt(m.size)+'</div><div class="row"><a class="btn small" style="display:flex;align-items:center;justify-content:center;text-decoration:none;color:var(--ink)" data-blob="'+m.id+'" download="'+esc(m.name)+'">فتح / تنزيل</a><button class="btn small danger" data-act="del-media" data-id="'+m.id+'">حذف</button></div></div>').join('')+'</div>'+
    '<details class="dev"><summary>تطوير الفكرة</summary>'+AC.DEV.map(d=>'<label>'+d[1]+'</label><'+(d[0]==='cost'?'input type="text"':'textarea')+' data-dev="'+d[0]+'" '+(d[0]==='cost'?'value="'+esc(i.dev[d[0]]||'')+'">':'>'+esc(i.dev[d[0]]||'')+'</textarea>')).join('')+'<div style="height:12px"></div></details>'+
    '<div class="row"><button class="btn" data-act="arch" data-id="'+i.id+'">'+(i.archived?'استعادة من الأرشيف':'أرشفة')+'</button><button class="btn danger" data-act="del-idea" data-id="'+i.id+'">حذف</button></div>';
}
function vMore(){
  const lb=META.lastBackup;
  return '<div class="top"><h1>المزيد</h1></div>'+
    '<div class="menu"><button data-act="go" data-v="cats">التصنيفات<span class="sub">'+(8+S.cats.length)+'</span></button><button data-act="go-arch">الأرشيف<span class="sub">'+S.ideas.filter(i=>i.archived).length+'</span></button><button data-act="go" data-v="audit">سجل العمليات<span class="sub">'+S.audit.length+'</span></button></div>'+
    '<h2>النسخ الاحتياطي والاستعادة</h2>'+
    (lb?'<p class="sub">آخر نسخة: '+esc(fdt(lb))+'</p>':'<div class="banner">لسه ما أخدتش نسخة احتياطية. بياناتك على الجهاز ده بس.</div>')+
    '<div class="menu"><button data-act="export">تصدير نسخة مشفرة</button><button data-act="share">مشاركة نسخة (ملفات / آيكلاود)</button><button data-act="import">استيراد نسخة</button>'+(META.preChange?'<button data-act="undo-import">التراجع عن آخر استبدال ('+esc(fdt(META.preChange.at))+')</button>':'')+'</div>'+
    '<h2>عن التطبيق</h2><div class="card"><div class="kv"><span>التخزين</span><b>على جهازك فقط (IndexedDB)</b></div><div class="kv"><span>التسجيل الصوتي</span><b>'+(canRec()?'مدعوم في هذا المتصفح':'غير مدعوم')+'</b></div><div class="kv"><span>تفريغ الصوت لنص</span><b>غير متاح</b></div><div class="kv"><span>الربط مع تطبيقات ORTI</span><b>تصدير نص فقط</b></div><div class="kv"><span>إرسال بيانات لأي خدمة</span><b>لا</b></div></div>'+
    '<h2>منطقة الخطر</h2><div class="menu"><button data-act="wipe" style="color:var(--red)">مسح كل البيانات</button></div>';
}
function vCats(){
  const n=id=>S.ideas.filter(i=>i.cat===id).length;
  return '<div class="top"><button class="back" data-act="go" data-v="more">→</button><h1 style="flex:1">التصنيفات</h1></div>'+
    '<button class="add-btn" data-act="cat-add">＋ تصنيف جديد</button><div class="list" style="margin-top:14px">'+
    AC.CATS.map(c=>'<div class="trow"><div class="tb"><span class="t">'+esc(c.name)+'</span><span class="sub">'+n(c.id)+' فكرة · أساسي</span></div></div>').join('')+
    S.cats.map(c=>'<div class="trow"><div class="tb"><span class="t">'+esc(c.name)+'</span><span class="sub">'+n(c.id)+' فكرة</span></div><button class="btn small" data-act="cat-ren" data-id="'+c.id+'">تعديل</button><button class="btn small danger" data-act="cat-del" data-id="'+c.id+'">حذف</button></div>').join('')+'</div>';
}
function vAudit(){
  const L=S.audit.slice().sort((a,b)=>b.ts-a.ts).slice(0,300);
  return '<div class="top"><button class="back" data-act="go" data-v="more">→</button><h1 style="flex:1">سجل العمليات</h1></div>'+
    (L.length?L.map(e=>'<div class="dump"><div class="t">'+(ACT[e.action]||e.action)+(e.t?' · '+esc(e.t):'')+'</div><div class="sub">'+esc(fdt(e.ts))+(e.note?' · '+esc(e.note):'')+'</div></div>').join(''):'<div class="empty"><b>السجل فاضي</b></div>');
}
/* ---------- actions ---------- */
async function go(v,id){await flush();V.v=v;if(id!==undefined)V.id=id;render();window.scrollTo(0,0);}
async function ensureCap(){
  if(CAP.id&&by(CAP.id))return by(CAP.id);
  const i=newIdea({title:CAP.title.trim(),text:CAP.text,cat:CAP.cat});
  await saveIdea(i,{rev:true});CAP.id=i.id;await log('create',i);return i;
}
async function saveCap(){
  if(!CAP.id&&!CAP.text.trim()&&!CAP.title.trim())return;
  const i=await ensureCap();
  i.title=CAP.title.trim();i.text=CAP.text;i.cat=CAP.cat;
  await saveIdea(i);await logUpd(i);setSaved(true);
}
async function capNew(){
  await flush();
  if(!CAP.id&&!CAP.text.trim()&&!CAP.title.trim())return toast('اكتب فكرتك الأول');
  const i=by(CAP.id);
  if(i){
    const hasMedia=S.media.some(m=>m.ideaId===i.id);
    if(!i.title.trim()&&!i.text.trim()&&!hasMedia){await del('ideas',i.id);S.ideas=S.ideas.filter(x=>x.id!==i.id);toast('مفيش حاجة تتحفظ');}
    else{await saveIdea(i,{rev:true});toast('تم حفظ الفكرة ✓');}
  }
  CAP={id:null,title:'',text:'',cat:''};render();const t=$('#cap-text');if(t)t.focus();
}
async function quick(){await go('inbox');const t=$('#cap-text');if(t)t.focus();}
async function toggleFav(id){const i=by(id);i.fav=!i.fav;await saveIdea(i);await logUpd(i);render();}
async function setArchive(id){
  const i=by(id);i.archived=!i.archived;await saveIdea(i);await log(i.archived?'archive':'restore',i);
  toast(i.archived?'تمت الأرشفة':'تمت الاستعادة');if(i.archived){V.v=V.from==='idea'?'ideas':V.from;}render();
}
async function delIdea(id){
  const i=by(id);
  const n=S.media.filter(m=>m.ideaId===id).length;
  if(!await confirmSheet('حذف الفكرة','هتتحذف الفكرة'+(n?' و'+n+' مرفق':'')+' نهائيًا. ممكن تأرشفها بدل الحذف.','حذف نهائي',true))return;
  for(const m of S.media.filter(m=>m.ideaId===id))await removeMedia(m.id);
  const snap=clone(i);delete snap.revs;
  await log('delete',i,'',snap);
  S.ideas=S.ideas.filter(x=>x.id!==id);await del('ideas',id);
  if(CAP.id===id)CAP={id:null,title:'',text:'',cat:''};
  toast('تم الحذف');V.v=V.from==='idea'?'ideas':V.from;render();
}
async function fieldInput(t){
  const i=by(V.id);if(!i)return;
  if(t.dataset.f)i[t.dataset.f]=t.value;
  else if(t.dataset.dev){i.dev=i.dev||{};i.dev[t.dataset.dev]=t.value;}
  setSaved(false);
  sched('idea:'+i.id,async()=>{await saveIdea(i);await logUpd(i);setSaved(true);});
}
async function noteInput(t){
  const m=S.media.find(x=>x.id===t.dataset.note);if(!m)return;
  m.note=t.value;setSaved(false);
  sched('note:'+m.id,async()=>{await put('media',m);setSaved(true,'✓ تم حفظ النص');});
}
async function addLink(){
  const i=by(V.id);
  sheet('<h3>إضافة رابط</h3><label>الرابط</label><input id="l-url" type="text" inputmode="url" dir="ltr" placeholder="https://"><label>وصف (اختياري)</label><input id="l-label" type="text"><div class="row"><button class="btn" data-act="a-no">إلغاء</button><button class="btn pri" data-act="l-yes">حفظ</button></div>');
  sheetResolve=null;
}
async function saveLink(){
  let u=($('#l-url').value||'').trim(),lb=($('#l-label').value||'').trim();
  if(!u)return;
  if(!/^[a-z][a-z0-9+.-]*:/i.test(u))u='https://'+u;
  if(!/^https?:\/\/[^\s/.]+\.[^\s]+/i.test(u)){const s=$('#l-url');s.style.borderColor='var(--red)';return toast('رابط غير صالح');}
  const i=by(V.id);i.links.push({url:u,label:lb});await saveIdea(i);await logUpd(i);closeSheet();render();
}
async function convert(k){
  const i=by(V.id);await flush();
  const txt=AC.actionText(k,i,S.cats);
  const note={rotini:'هتنسخ النص وتلصقه كمهمة في ROTINI.',project:'هتنسخ النص وتلصقه كمشروع جديد.',study:'هتتعلّم الفكرة كفرصة قيد الدراسة.',later:'هتتعلّم الفكرة كمؤجلة.'}[k];
  sheet('<h3>'+AC.ACTIONS[k]+'</h3><div class="previewtx" id="pv">'+esc(txt)+'</div><p class="hint">'+note+' ده تصدير نص جاهز، مفيش ربط مباشر مع أي تطبيق تاني.</p><div class="row"><button class="btn" data-act="a-no">إغلاق</button><button class="btn pri" data-act="conv-copy" data-k="'+k+'">نسخ وتسجيل</button></div><div class="row" style="margin-top:8px"><button class="btn" data-act="conv-share" data-k="'+k+'">مشاركة</button><button class="btn" data-act="conv-dl" data-k="'+k+'">تنزيل ملف</button></div>');
  sheetResolve=null;
}
async function markConv(k){
  const i=by(V.id);i.acts=i.acts||[];i.acts.push({k,ts:Date.now()});
  const was=i.status;
  if(k==='project')i.status='project';else if(k==='study'){i.status='study';i.opp=true;}else if(k==='later')i.status='later';
  await saveIdea(i);await log('convert',i,AC.ACTIONS[k]+(was!==i.status?' · الحالة: '+AC.STATUS[i.status]:''));
}
async function copyText(t){
  try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(t);return true;}}catch(e){}
  const ta=document.createElement('textarea');ta.value=t;ta.style.cssText='position:fixed;opacity:0';document.body.appendChild(ta);ta.select();
  let ok=false;try{ok=document.execCommand('copy');}catch(e){}ta.remove();return ok;
}
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);}
async function revSheet(){
  const i=by(V.id);const R=(i.revs||[]).slice().reverse();
  sheet('<h3>سجل التعديلات</h3>'+(R.length?R.map((r,k)=>'<div class="dump"><div class="sub">'+esc(fdt(r.ts))+'</div><p>'+esc((r.title?r.title+' · ':'')+(r.text||'').slice(0,80))+'</p>'+(r.think?'<p class="sub">التفكير: '+esc(r.think.slice(0,100))+'</p>':'')+'<div class="row"><button class="btn small" data-act="rev-restore" data-ts="'+r.ts+'">استرجاع هذه النسخة</button></div></div>').join(''):'<div class="empty">لا توجد نسخ بعد.</div>')+'<div class="row"><button class="btn" data-act="a-no">إغلاق</button></div>');
  sheetResolve=null;
}
async function revRestore(ts){
  const i=by(V.id),r=(i.revs||[]).find(x=>x.ts===+ts);if(!r)return;
  maybeRev(i,true);i.title=r.title;i.text=r.text;i.think=r.think;
  await saveIdea(i,{rev:true});await log('revert',i,fdt(r.ts));closeSheet();render();toast('تم الاسترجاع');
}
/* ---------- categories ---------- */
async function catAdd(){
  const n=await askText('تصنيف جديد','اسم التصنيف','إضافة');if(!n)return;
  if(AC.allCats(S.cats).some(c=>AC.norm(c.name)===AC.norm(n)))return toast('التصنيف موجود');
  const c={id:'u-'+uid(),name:n};S.cats.push(c);await put('cats',c);toast('تمت الإضافة');render();
}
async function catRen(id){
  const c=S.cats.find(x=>x.id===id);const n=await askText('تعديل التصنيف','الاسم','حفظ','text',c.name);if(!n)return;
  if(AC.allCats(S.cats).some(x=>x.id!==id&&AC.norm(x.name)===AC.norm(n)))return toast('الاسم مستخدم');
  c.name=n;await put('cats',c);render();
}
async function catDel(id){
  const c=S.cats.find(x=>x.id===id),n=S.ideas.filter(i=>i.cat===id).length;
  if(!await confirmSheet('حذف التصنيف',n?n+' فكرة هتبقى بدون تصنيف (الأفكار نفسها مش هتتحذف).':'مفيش أفكار في التصنيف ده.','حذف',true))return;
  for(const i of S.ideas.filter(i=>i.cat===id)){i.cat='';await saveIdea(i);}
  S.cats=S.cats.filter(x=>x.id!==id);await del('cats',id);render();
}
/* ---------- backup (AES-256-GCM, key from password via PBKDF2) ---------- */
/* ---------- backup format v2 (same design as ORTI HUB core.js) ----------
   - the KDF cost, salt and IV travel in a header that is authenticated as AAD,
     so the cost can be raised later without orphaning older files;
   - the payload carries its own SHA-256, so integrity is checked apart from GCM;
   - the file names its format and its schema version;
   - format 1 files ({app,enc,salt,iv,ct} with 150000 iterations and no AAD) and the
     old plaintext exports still open. */
const BACKUP_FORMAT='afkari-backup';
const BACKUP_FORMAT_VERSION=2;
const BACKUP_SCHEMA_VERSION=1;
const KDF_ITERATIONS=600000;
const KDF_MIN_ITERATIONS=100000;
const KDF_MAX_ITERATIONS=5000000;
const LEGACY_KDF_ITERATIONS=150000;
const PASSWORD_MIN=8;

function canonical(v){
  if(v===null||typeof v!=='object'){const s=JSON.stringify(v);return s===undefined?'null':s;}
  if(Array.isArray(v))return '['+v.map(x=>x===undefined?'null':canonical(x)).join(',')+']';
  const k=Object.keys(v).filter(x=>v[x]!==undefined).sort();
  return '{'+k.map(x=>JSON.stringify(x)+':'+canonical(v[x])).join(',')+'}';
}
async function sha256Hex(text){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,'0')).join('');}
function countsOf(d){const o={};Object.keys(d).forEach(k=>{if(Array.isArray(d[k]))o[k]=d[k].length;});return o;}
function pwError(pw,pw2){
  if(typeof pw!=='string'||!pw)return 'اكتب كلمة سر للنسخة المشفرة.';
  if(pw!==pw.trim())return 'شيل المسافة من أول وآخر كلمة السر.';
  if(pw.length<PASSWORD_MIN)return 'كلمة السر لازم تكون 8 أحرف على الأقل.';
  if(pw!==pw2)return 'كلمة السر وتأكيدها مش متطابقين.';
  return null;
}
async function buildEncrypted(snap,pw){
  const counts=countsOf(snap.data);
  const body={app:snap.app,version:snap.version,exportedAt:snap.exportedAt,schema_version:BACKUP_SCHEMA_VERSION,counts:counts,data:snap.data};
  body.payload_sha256=await sha256Hex(canonical({app:body.app,version:body.version,exportedAt:body.exportedAt,schema_version:body.schema_version,counts:body.counts,data:body.data}));
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const header={format:BACKUP_FORMAT,format_version:BACKUP_FORMAT_VERSION,
    kdf:{name:'PBKDF2-HMAC-SHA256',iterations:KDF_ITERATIONS,salt:b64(salt)},
    cipher:{name:'AES-GCM-256',iv:b64(iv)}};
  const k=await key(pw,salt,KDF_ITERATIONS);
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv,additionalData:new TextEncoder().encode(canonical(header))},k,new TextEncoder().encode(canonical(body)));
  return {format:BACKUP_FORMAT,format_version:BACKUP_FORMAT_VERSION,created_at:new Date(snap.exportedAt).toISOString(),schema_version:BACKUP_SCHEMA_VERSION,table_counts:counts,header:header,ciphertext:b64(new Uint8Array(ct))};
}
async function readEncrypted(file,pw){
  if(!file||file.format!==BACKUP_FORMAT)throw new Error('الملف مش نسخة احتياطية من التطبيق');
  if(Number(file.format_version)!==BACKUP_FORMAT_VERSION)throw new Error('إصدار صيغة النسخة غير مدعوم: '+file.format_version);
  const h=file.header||{};
  if(!h.kdf||!h.cipher)throw new Error('ترويسة الملف ناقصة');
  const iter=Number(h.kdf.iterations);
  if(!iter||iter<KDF_MIN_ITERATIONS||iter>KDF_MAX_ITERATIONS)throw new Error('معاملات اشتقاق المفتاح غير مقبولة');
  if(!h.kdf.salt||!h.cipher.iv)throw new Error('ترويسة الملف ناقصة');
  if(!file.ciphertext)throw new Error('الملف ما فيهوش بيانات مشفرة');
  let salt,iv,ct;
  try{salt=unb64(h.kdf.salt);iv=unb64(h.cipher.iv);ct=unb64(file.ciphertext);}catch(e){throw new Error('الملف تالف (ترميز غير صالح)');}
  if(salt.length!==16)throw new Error('طول الملح غير صحيح');
  if(iv.length!==12)throw new Error('طول IV غير صحيح');
  const header={format:file.format,format_version:file.format_version,
    kdf:{name:h.kdf.name,iterations:iter,salt:h.kdf.salt},
    cipher:{name:h.cipher.name,iv:h.cipher.iv}};
  const k=await key(pw,salt,iter);
  let buf;
  try{buf=await crypto.subtle.decrypt({name:'AES-GCM',iv:iv,additionalData:new TextEncoder().encode(canonical(header))},k,ct);}
  catch(e){throw new Error('كلمة السر غلط أو الملف تالف');}
  let body;
  try{body=JSON.parse(new TextDecoder().decode(buf));}catch(e){throw new Error('محتوى النسخة غير صالح');}
  const expected=body.payload_sha256;
  const actual=await sha256Hex(canonical({app:body.app,version:body.version,exportedAt:body.exportedAt,schema_version:body.schema_version,counts:body.counts,data:body.data}));
  if(!expected||expected!==actual)throw new Error('فحص سلامة المحتوى فشل: الملف تالف أو ناقص');
  if(!body.data||typeof body.data!=='object')throw new Error('النسخة لا تحتوي بيانات');
  if(Number(body.schema_version)!==BACKUP_SCHEMA_VERSION)throw new Error('إصدار مخطط البيانات غير متوافق: '+body.schema_version);
  return body;
}
async function openBackup(o,pw){
  if(o&&o.format===BACKUP_FORMAT)return readEncrypted(o,pw);
  try{return await decrypt(o,pw);}catch(e){throw new Error('كلمة السر غلط أو الملف تالف');}
}
const b64=u=>{let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s);};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function key(pw,salt,iterations){const m=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt:salt,iterations:iterations,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
/* format 1 reader: fixed 150000 iterations, no AAD. Kept so old files still open. */
async function decrypt(o,pw){const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(o.iv)},await key(pw,unb64(o.salt),LEGACY_KDF_ITERATIONS),unb64(o.ct));return JSON.parse(new TextDecoder().decode(pt));}
async function askExportPassword(msg){
  const ans=await new Promise(res=>{
    sheet('<h3>حماية النسخة بكلمة سر</h3>'+(msg?'<p class="err">'+esc(msg)+'</p>':'')+
      '<p class="sub">النسخة بتتشفر بكلمة السر (AES-256). 8 أحرف على الأقل، ونفس الكلمة في الخانتين. لو نسيتها مفيش طريقة لاسترجاع النسخة.</p>'+
      '<label>كلمة السر</label><input id="ask-i" type="password" autocomplete="new-password">'+
      '<label>تأكيد كلمة السر</label><input id="ask-i2" type="password" autocomplete="new-password">'+
      '<label style="display:flex;align-items:center;gap:8px;margin-top:12px"><input id="ask-plain" type="checkbox" style="width:auto;margin:0"> نسخة بدون تشفير (تتفتح من غير كلمة سر)</label>'+
      '<div class="row"><button class="btn" data-act="a-no">إلغاء</button><button class="btn pri" data-act="a-yes">تصدير</button></div>');
    sheetResolve=v=>{const a=$('#ask-i')?$('#ask-i').value:'';const b=$('#ask-i2')?$('#ask-i2').value:'';const p=$('#ask-plain')?!!$('#ask-plain').checked:false;sheetResolve=null;closeSheet();res(v?{pw:a,pw2:b,plain:p}:null);};
  });
  if(!ans)return null;
  if(ans.plain){
    if(ans.pw||ans.pw2)return {err:'لو عايز نسخة بدون تشفير سيب خانات كلمة السر فاضية.'};
    const ok=await confirmSheet('نسخة بدون تشفير','الملف ده مش هيتشفر: أي حد يفتحه هيقدر يقرا كل أفكارك ومرفقاتك من غير كلمة سر.','تصدير بدون تشفير',true);
    return ok?{pw:''}:null;
  }
  const bad=pwError(ans.pw,ans.pw2);
  return bad?{err:bad}:{pw:ans.pw};
}
async function snapshotRaw(){
  const blobs=await getAll('blobs');
  return {ideas:clone(S.ideas),cats:clone(S.cats),audit:clone(S.audit),media:clone(S.media),blobs};
}
async function snapshot(){
  const raw=await snapshotRaw(),bm=new Map(raw.blobs.map(b=>[b.id,b.blob]));
  const media=[],missing=[];
  for(const m of raw.media){const bl=bm.get(m.id);if(!bl){missing.push({id:m.id,name:m.name||'',kind:m.kind||''});continue;}media.push(Object.assign({},m,{data:b64(new Uint8Array(await bl.arrayBuffer()))}));}
  const data={ideas:raw.ideas,cats:raw.cats,audit:raw.audit,media};
  if(missing.length)data.media_missing={count:missing.length,items:missing};
  return {app:'AFKARI',version:1,exportedAt:Date.now(),data:data};
}
async function doExport(share){
  await flush();
  const snap=await snapshot(),mm=snap.data.media_missing,missing=(mm&&Array.isArray(mm.items))?mm.items:[];
  let pw=await askExportPassword('');
  while(pw&&pw.err)pw=await askExportPassword(pw.err);
  if(!pw)return;
  if(missing.length){
    const names=missing.slice(0,5).map(m=>(m.name||m.kind||'مرفق')).join('، ')+(missing.length>5?' وغيرها':'');
    const go=await confirmSheet('النسخة ناقصة '+missing.length+' مرفق','ملفات '+missing.length+' مرفق من '+(snap.data.media.length+missing.length)+' مش موجودة على الجهاز ('+names+')، فالنسخة هتتصدّر من غيرهم، والملف نفسه هيسجّل إنه اتصدّر ناقص. باقي البيانات هتتصدّر كاملة.','تصدير بالباقي',true);
    if(!go)return;
  }
  const out=pw.pw?await buildEncrypted(snap,pw.pw):snap;
  const name='afkari-backup-'+AC.dk(Date.now())+(pw.pw?'-enc':'')+'.json';
  const blob=new Blob([JSON.stringify(out)],{type:'application/json'});
  const file=new File([blob],name,{type:'application/json'});
  if(share&&navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file]});}catch(e){return;}}
  else download(blob,name);
  await putMeta('lastBackup',Date.now());toast(missing.length?'تم تجهيز النسخة — ناقصة '+missing.length+' مرفق':'تم تجهيز النسخة');render();
}
async function replaceRaw(raw){
  const t=tx(STORES,'readwrite');
  try{
    STORES.forEach(s=>t.objectStore(s).clear());
    raw.ideas.forEach(o=>t.objectStore('ideas').put(o));raw.cats.forEach(o=>t.objectStore('cats').put(o));raw.audit.forEach(o=>t.objectStore('audit').put(o));
    raw.media.forEach(o=>t.objectStore('media').put(o));raw.blobs.forEach(o=>t.objectStore('blobs').put(o));
  }catch(e){try{t.abort();}catch(_){}await loadAll();return false;}
  try{await done(t);}catch(e){await loadAll();return false;}
  URLS.forEach(u=>URL.revokeObjectURL(u));URLS.clear();
  await loadAll();
  return true;
}
async function replaceAll(raw,why){
  const pre=await snapshotRaw();await putMeta('preChange',{why,at:Date.now(),snap:pre});
  const ok=await replaceRaw(raw);CAP={id:null,title:'',text:'',cat:''};
  if(!ok)await putMeta('preChange',null);
  return ok;
}
/* Completeness: magic bytes and a successful atob() accept a file cut short mid-payload,
   so the payload must also walk to the end of its own format. */
function imgComplete(b){
  const n=b.length,at=i=>b.charCodeAt(i),part=(a,z)=>b.slice(a,z);
  if(at(0)===0xFF&&at(1)===0xD8&&at(2)===0xFF){
    let p=2,sof=false,sos=false;
    while(p+1<n){
      if(at(p)!==0xFF)return false;
      let m=at(p+1);
      while(m===0xFF&&p+2<n){p++;m=at(p+1);}
      if(m===0xD9)return sof&&sos;
      if(m===0x01||(m>=0xD0&&m<=0xD7)){p+=2;continue;}
      if(p+4>n)return false;
      const len=(at(p+2)<<8)|at(p+3);
      if(len<2||p+2+len>n)return false;
      if(m>=0xC0&&m<=0xCF&&m!==0xC4&&m!==0xC8&&m!==0xCC)sof=true;
      p+=2+len;
      if(m!==0xDA)continue;
      sos=true;
      while(p+1<n&&!(at(p)===0xFF&&at(p+1)!==0x00&&at(p+1)!==0xFF&&!(at(p+1)>=0xD0&&at(p+1)<=0xD7)))p++;
      if(p+1>=n)return false;
    }
    return false;
  }
  if(at(0)===0x89&&part(1,4)==='PNG'){
    let p=8;
    while(p+8<=n){
      const len=((at(p)<<24)|(at(p+1)<<16)|(at(p+2)<<8)|at(p+3))>>>0;
      if(len>0x7FFFFFFF||p+12+len>n)return false;
      if(part(p+4,p+8)==='IEND')return len===0&&p+12===n;
      p+=12+len;
    }
    return false;
  }
  if(part(0,3)==='GIF'){
    if(n<13)return false;
    let p=13;
    if(at(10)&0x80)p+=3*(1<<((at(10)&7)+1));
    const blocks=()=>{while(p<n){const s=at(p++);if(s===0)return true;if(p+s>n)return false;p+=s;}return false;};
    while(p<n){
      const c=at(p++);
      if(c===0x3B)return p===n;
      if(c===0x21){if(p>=n)return false;p++;if(!blocks())return false;continue;}
      if(c===0x2C){
        if(p+9>n)return false;
        const f=at(p+8);p+=9;
        if(f&0x80)p+=3*(1<<((f&7)+1));
        if(p>=n)return false;p++;
        if(!blocks())return false;continue;
      }
      return false;
    }
    return false;
  }
  if(part(0,4)==='RIFF'&&part(8,12)==='WEBP'){
    if(n<12)return false;
    return (((at(4)|(at(5)<<8)|(at(6)<<16)|(at(7)<<24))>>>0)+8)===n;
  }
  if(n>=12&&part(4,8)==='ftyp'){
    let p=0,mdat=false;
    while(p+8<=n){
      let sz=((at(p)<<24)|(at(p+1)<<16)|(at(p+2)<<8)|at(p+3))>>>0;
      if(sz===1){if(p+16>n)return false;sz=((at(p+8)<<24)|(at(p+9)<<16)|(at(p+10)<<8)|at(p+11))>>>0;}
      else if(sz===0)sz=n-p;
      if(sz<8||p+sz>n)return false;
      if(part(p+4,p+8)==='mdat')mdat=true;
      p+=sz;
    }
    return mdat&&p===n;
  }
  return false;
}
function mediaPayloadState(m){
  if(!m||typeof m.data!=='string'||!m.data)return 'missing';
  let bin;try{bin=atob(m.data);}catch(e){return 'damaged';}
  const n=bin.length,at=(i)=>bin.charCodeAt(i),part=(a,z)=>bin.slice(a,z);
  const kind=m.kind;
  if(kind==='image'){
    if(n<64)return 'damaged';
    if(at(0)===0xFF&&at(1)===0xD8&&at(2)===0xFF)return imgComplete(bin)?'':'damaged';
    if(at(0)===0x89&&at(1)===0x50&&at(2)===0x4E&&at(3)===0x47)return imgComplete(bin)?'':'damaged';
    if(at(0)===0x47&&at(1)===0x49&&at(2)===0x46)return imgComplete(bin)?'':'damaged';
    if(at(0)===0x52&&at(1)===0x49&&at(2)===0x46&&at(3)===0x46&&n>=12&&part(8,12)==='WEBP')return imgComplete(bin)?'':'damaged';
    if(n>=12&&part(4,8)==='ftyp'&&['heic','heix','hevc','mif1','msf1','avif','avis'].indexOf(part(8,12))>=0)return imgComplete(bin)?'':'damaged';
    return 'damaged';
  }
  if(kind==='audio'){
    if(n<128)return 'damaged';
    if(part(0,3)==='ID3')return '';
    if(at(0)===0xFF&&(at(1)===0xFB||at(1)===0xF3||at(1)===0xF2||at(1)===0xFA||at(1)===0xF1||at(1)===0xF9))return '';
    if(n>=12&&part(4,8)==='ftyp')return '';
    if(part(0,4)==='OggS')return '';
    if(n>=12&&part(0,4)==='RIFF'&&part(8,12)==='WAVE')return '';
    return 'damaged';
  }
  return n<1?'missing':'';
}
async function doImport(file){
  let o;
  try{o=JSON.parse(await file.text());}catch(e){return toast('الملف غير صالح');}
  if(o&&(o.format===BACKUP_FORMAT||o.enc)){
    const pw=await askText('النسخة مشفرة','كلمة السر','فك التشفير','password');
    if(!pw)return;
    try{o=await openBackup(o,pw);}catch(e){return toast(e&&e.message?e.message:'كلمة السر غلط أو الملف تالف');}
  }
  const bad=AC.validate(o);
  if(bad)return toast('مرفوض: '+bad);
  const d=o.data,wmo=d.media_missing,wasMissing=(wmo&&Array.isArray(wmo.items))?wmo.items:[];
  const wm=wasMissing.slice(0,5).map(m=>(m&&(m.name||m.kind))||'مرفق').join('، ')+(wasMissing.length>5?' وغيرها':'');
  if(!await confirmSheet('استبدال البيانات','النسخة فيها '+d.ideas.length+' فكرة و'+d.media.length+' مرفق. هيتم استبدال كل بياناتك الحالية (وبيتحفظ نسخة قبل الاستبدال داخل التطبيق، تقدر تتراجع من "المزيد").'+(wasMissing.length?' ⚠ النسخة دي اتصدّرت ناقصة '+wasMissing.length+' مرفق ('+wm+') وقت التصدير: مش هتلاقيهم هنا.':''),'استبدال',true))return;
  const raw={ideas:d.ideas,cats:d.cats,audit:d.audit,media:[],blobs:[]},badm=[],missm=[];
  for(const m of d.media){const st=mediaPayloadState(m);if(st){(st==='missing'?missm:badm).push(m);continue;}let bytes;try{bytes=unb64(m.data);}catch(e){badm.push(m);continue;}const mm=Object.assign({},m);delete mm.data;raw.media.push(mm);raw.blobs.push({id:m.id,blob:new Blob([bytes],{type:m.mime||'application/octet-stream'})});}
  const mlabel=m=>(m&&(m.name||m.kind)||'مرفق')+' ['+((m&&m.id)||'')+']',mlist=a=>a.slice(0,5).map(mlabel).join('، ')+(a.length>5?' وغيرها':'');
  if(missm.length)return toast('الاستيراد اتوقف (AFKARI): '+missm.length+' مرفق في النسخة من غير بيانات. السجل: '+mlist(missm)+'. مفيش أي حاجة اتغيرت.');
  if(badm.length)return toast('الاستيراد اتوقف (AFKARI): '+badm.length+' مرفق في النسخة تالف. السجل: '+mlist(badm)+'. مفيش أي حاجة اتغيرت.');
  if(!await replaceAll(raw,'import'))return toast('الاستيراد ماحصلش ومفيش أي حاجة اتغيرت — البيانات القديمة زي ما هي');
  await log('import',null,d.ideas.length+' فكرة');
  toast('تم الاستيراد'+(wasMissing.length?' — النسخة كانت ناقصة '+wasMissing.length+' مرفق':''));V.v='home';render();
}
/* ---------- events ---------- */
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-act]');if(!el)return;
  const a=el.dataset.act;
  if(a==='sheet-bg'){if(e.target===el){if(REC)recCancel();else if(sheetResolve)sheetResolve(false);else closeSheet();}return;}
  if(a==='tab'){e.preventDefault();return go(el.dataset.v);}
  if(a==='c-yes'||a==='a-yes'){return sheetResolve&&sheetResolve(true);}
  if(a==='c-no'||a==='a-no'){if(sheetResolve)return sheetResolve(false);return closeSheet();}
  if(a==='quick')return quick();
  if(a==='dash'){const k=el.dataset.k;await flush();V.f={q:'',cat:'',status:'',fav:false,archived:'no',from:'',to:'',opp:false};
    if(k==='opp')V.f.opp=true;else if(k!=='all')V.f.status=k;V.v='ideas';render();return;}
  if(a==='open'){await flush();V.from=V.v;V.id=el.dataset.id;V.v='idea';render();window.scrollTo(0,0);return;}
  if(a==='back'){await go(V.from==='idea'?'ideas':V.from);return;}
  if(a==='go')return go(el.dataset.v);
  if(a==='go-arch'){V.f={q:'',cat:'',status:'',fav:false,archived:'only',from:'',to:'',opp:false};return go('ideas');}
  if(a==='fav'){e.stopPropagation();return toggleFav(el.dataset.id);}
  if(a==='tg-fav'){V.f.fav=!V.f.fav;return render();}
  if(a==='tg-opp'){V.f.opp=!V.f.opp;return render();}
  if(a==='tg-arch'){V.f.archived=V.f.archived==='only'?'no':'only';return render();}
  if(a==='f-reset'){V.f={q:'',cat:'',status:'',fav:false,archived:'no',from:'',to:'',opp:false};return render();}
  if(a==='cap-new')return capNew();
  if(a==='cap-voice')return openVoice(async()=>(await ensureCap()).id);
  if(a==='idea-voice')return openVoice(async()=>V.id);
  if(a==='rec-toggle')return recToggle();
  if(a==='rec-cancel')return recCancel();
  if(a==='idea-menu'){const i=by(V.id);sheet('<h3>'+esc(AC.title(i))+'</h3><div class="menu"><button data-act="arch" data-id="'+i.id+'">'+(i.archived?'استعادة من الأرشيف':'أرشفة')+'</button><button data-act="idea-log">سجل هذه الفكرة</button><button data-act="del-idea" data-id="'+i.id+'" style="color:var(--red)">حذف</button></div><div class="row"><button class="btn" data-act="a-no">إغلاق</button></div>');sheetResolve=null;return;}
  if(a==='idea-log'){const i=by(V.id),L=S.audit.filter(x=>x.ref===i.id).sort((x,y)=>y.ts-x.ts);sheet('<h3>سجل الفكرة</h3>'+(L.length?L.map(x=>'<div class="dump"><div class="t">'+(ACT[x.action]||x.action)+'</div><div class="sub">'+esc(fdt(x.ts))+(x.note?' · '+esc(x.note):'')+'</div></div>').join(''):'<div class="empty">لا يوجد سجل.</div>')+'<div class="row"><button class="btn" data-act="a-no">إغلاق</button></div>');sheetResolve=null;return;}
  if(a==='arch'){closeSheet();return setArchive(el.dataset.id);}
  if(a==='del-idea'){closeSheet();return delIdea(el.dataset.id);}
  if(a==='snap'){await flush();const i=by(V.id);if(maybeRev(i,true)){await put('ideas',i);toast('تم حفظ نسخة');render();}else toast('مفيش تغيير عن آخر نسخة');return;}
  if(a==='revs')return revSheet();
  if(a==='rev-restore')return revRestore(el.dataset.ts);
  if(a==='add-link')return addLink();
  if(a==='l-yes')return saveLink();
  if(a==='del-link'){const i=by(V.id);i.links.splice(+el.dataset.k,1);await saveIdea(i);render();return;}
  if(a==='view-img'){const m=S.media.find(x=>x.id===el.dataset.id);sheet('<img class="bigimg" data-blob="'+m.id+'" alt=""><div class="sub">'+esc(m.name)+' · '+sizeTxt(m.size)+'</div><div class="row"><button class="btn" data-act="a-no">إغلاق</button><button class="btn danger" data-act="del-media" data-id="'+m.id+'">حذف الصورة</button></div>');sheetResolve=null;return;}
  if(a==='del-media'){
    const m=S.media.find(x=>x.id===el.dataset.id);closeSheet();
    if(!await confirmSheet('حذف المرفق',m.name,'حذف',true))return;
    const i=by(m.ideaId);await removeMedia(m.id);if(i){await saveIdea(i);await log('detach',i,m.name);}render();toast('تم الحذف');return;}
  if(a==='to')return convert(el.dataset.k);
  if(a==='conv-copy'){const k=el.dataset.k,ok=await copyText($('#pv').textContent);await markConv(k);closeSheet();render();toast(ok?'تم النسخ وتسجيل التحويل ✓':'تم تسجيل التحويل (النسخ مش متاح)');return;}
  if(a==='conv-share'){const k=el.dataset.k,t=$('#pv').textContent;if(navigator.share){try{await navigator.share({text:t});}catch(x){return;}await markConv(k);closeSheet();render();toast('تم تسجيل التحويل');}else{await copyText(t);await markConv(k);closeSheet();render();toast('المشاركة مش متاحة، اتنسخ النص');}return;}
  if(a==='conv-dl'){const k=el.dataset.k;download(new Blob([$('#pv').textContent],{type:'text/plain;charset=utf-8'}),'afkari-'+k+'-'+AC.dk(Date.now())+'.txt');await markConv(k);closeSheet();render();toast('تم التنزيل وتسجيل التحويل');return;}
  if(a==='cat-add')return catAdd();if(a==='cat-ren')return catRen(el.dataset.id);if(a==='cat-del')return catDel(el.dataset.id);
  if(a==='export')return doExport(false);
  if(a==='share')return doExport(true);
  if(a==='import'){$('#impfile').click();return;}
  if(a==='undo-import'){
    if(!await confirmSheet('التراجع','هيرجع كل شيء لحالته قبل آخر '+(META.preChange.why==='wipe'?'مسح':'استبدال')+'.','تراجع',true))return;
    if(!await replaceRaw(META.preChange.snap))return toast('التراجع ماحصلش ومفيش أي حاجة اتغيرت — النسخة المحفوظة لسه موجودة');
    await putMeta('preChange',null);toast('تم التراجع');V.v='home';render();return;}
  if(a==='wipe'){
    if(await confirmSheet('مسح كل البيانات','هيتمسح كل شيء من الجهاز (الأفكار والمرفقات). هتتحفظ نسخة قبل المسح داخل التطبيق ويمكنك التراجع من "المزيد". خد نسخة احتياطية الأول لو مش متأكد.','مسح كل شيء',true)){
      if(!await replaceAll({ideas:[],cats:[],audit:[],media:[],blobs:[]},'wipe'))return toast('المسح ماحصلش ومفيش أي حاجة اتغيرت');
      toast('تم المسح');V.v='home';render();
    }
  }
});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.id==='cap-text'||t.id==='cap-title'){
    if(t.id==='cap-text')CAP.text=t.value;else CAP.title=t.value;
    setSaved(false);sched('cap',saveCap,350);
  }else if(t.id==='q'){V.f.q=t.value;$('#list').innerHTML=listHtml();hydrate();}
  else if(t.dataset&&(t.dataset.f||t.dataset.dev))fieldInput(t);
  else if(t.dataset&&t.dataset.note)noteInput(t);
});
document.addEventListener('change',async e=>{
  const t=e.target;
  if(t.id==='cap-cat'){CAP.cat=t.value;sched('cap',saveCap,50);}
  else if(t.id==='f-cat'){V.f.cat=t.value;$('#list').innerHTML=listHtml();}
  else if(t.id==='f-status'){V.f.status=t.value;$('#list').innerHTML=listHtml();}
  else if(t.id==='f-from'){V.f.from=t.value;$('#list').innerHTML=listHtml();}
  else if(t.id==='f-to'){V.f.to=t.value;$('#list').innerHTML=listHtml();}
  else if(t.id==='i-cat'||t.id==='i-status'){
    await flush();const i=by(V.id);
    if(t.id==='i-cat'){i.cat=t.value;await saveIdea(i);await log('category',i,AC.catName(S.cats,i.cat)||'بدون تصنيف');}
    else{i.status=t.value;await saveIdea(i);await log('status',i,AC.STATUS[i.status]);}
    render();toast('تم الحفظ');
  }
  else if(t.id==='impfile'){const f=t.files[0];t.value='';if(f)doImport(f);}
  else if(t.id==='cap-img'||t.id==='cap-file'){
    const fs=[...t.files];t.value='';if(!fs.length)return;
    await flush();const i=await ensureCap();i.title=CAP.title.trim();i.text=CAP.text;await saveIdea(i);
    const n=await attachFiles(i.id,fs);if(n)toast('تم حفظ '+n+' مرفق ✓');render();
  }
  else if(t.id==='i-img'||t.id==='i-file'){
    const fs=[...t.files];t.value='';if(!fs.length)return;
    await flush();const n=await attachFiles(V.id,fs);if(n)toast('تم حفظ '+n+' مرفق ✓');render();
  }
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
window.addEventListener('pagehide',()=>{flush();});
/* ---------- boot ---------- */
window.AFKARI={get S(){return S;},get META(){return META;},get V(){return V;},flush};
(async function(){
  db=await open();
  await loadAll();
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
  render();
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  window.__ready=true;
})();
})();
