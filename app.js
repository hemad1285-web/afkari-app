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
/* ---------- JPEG content validation ----------
   The structural walk above proves the container, so a file cut short without an
   end marker stops there. It cannot see damaged pixel data, and a truncation with
   FF D9 appended walks clean. This decodes the Huffman-coded stream and counts the
   blocks against the frame, so a scan that runs out early or leaves entropy data
   over is refused before anything is written.
   Embedded verbatim from jpeg-decode-validate.js 1.0.0
   (sha256 d52ac409075dbf4444fc07d34b23a5985df949d3c48a5dda8565ee25156642e0).
   The module body is byte-identical to the source; only the UMD wrapper was
   replaced by the IIFE below, so the app keeps no dependency and no network load. */
/* Policy for anything the validators cannot judge: progressive, arithmetic,
   lossless, over the size cap, or a file a validator will not pass a verdict on.
   It covers every image format, not just JPEG, so one line switches all of them.
   'refuse' is deliberate: an import whose content cannot be checked is not
   accepted, and the user can still add the picture through the app itself. */
const IMAGE_UNSUPPORTED_POLICY='refuse'; /* 'refuse' | 'pass' */
const jpegContentValidate=(function(){
  'use strict';

  var MAX_TOTAL_BLOCKS = 80e6;  // bounded work: refuse to decode past this
  var MAX_SCANS = 600;

  function fail(reason, code, detail) {
    return { ok: false, reason: reason, code: code, detail: detail || {} };
  }

  function toBytes(input) {
    if (input == null) return null;
    if (typeof Uint8Array !== 'undefined' && input instanceof Uint8Array) return input;
    if (typeof ArrayBuffer !== 'undefined') {
      if (input instanceof ArrayBuffer) return new Uint8Array(input);
      if (ArrayBuffer.isView(input)) {
        return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Huffman table: canonical code assignment + 16-bit fast lookup table */
  /* ------------------------------------------------------------------ */
  function HuffTable(bits, vals) {
    this.bits = bits;
    this.vals = vals;
    this.mincode = new Int32Array(17);
    this.maxcode = new Int32Array(17);
    this.valptr = new Int32Array(17);
    var fast = new Uint16Array(65536);   // entry = (codeLen << 8) | value, 0 = not a code
    var code = 0, k = 0, ok = true;
    for (var l = 1; l <= 16; l++) {
      var cnt = bits[l - 1] | 0;
      this.valptr[l] = k;
      this.mincode[l] = code;
      for (var i = 0; i < cnt; i++) {
        var v = vals[k];
        if (v === undefined) { ok = false; break; }
        var shift = 16 - l;
        var base = (code * (1 << shift)) & 0xFFFF;
        var rep = 1 << shift;
        var entry = (l << 8) | v;
        for (var j = 0; j < rep; j++) fast[(base + j) & 0xFFFF] = entry;
        code++; k++;
      }
      this.maxcode[l] = cnt > 0 ? code - 1 : -1;
      if (code > (1 << l)) ok = false;      // over-subscribed table
      code *= 2;
    }
    this.valid = ok && k === vals.length && k > 0;
    this.fast = fast;
  }

  /* ------------------------------------------------------------------ */
  /* Bit reader over entropy-coded data: unstuffs FF 00, stops at markers */
  /* ------------------------------------------------------------------ */
  function BitReader(data, start) {
    this.d = data;
    this.n = data.length;
    this.pos = start;
    this.base = start;        // byte index where this interval's bitstream starts
    this.buf = 0;
    this.cnt = 0;
    this.hitMarker = false;
    this.markerAt = -1;
    this.eof = false;
    this.eobrun = 0;
  }

  BitReader.prototype.readByte = function () {
    var d = this.d, p = this.pos, n = this.n;
    if (p >= n) { this.eof = true; return -1; }
    var b = d[p];
    if (b !== 0xFF) { this.pos = p + 1; return b; }
    var q = p + 1;
    while (q < n && d[q] === 0xFF) q++;          // fill bytes before a marker
    if (q >= n) { this.eof = true; return -1; }
    if (d[q] === 0x00) { this.pos = q + 1; return 0xFF; }  // stuffed FF
    this.hitMarker = true;
    this.markerAt = p;
    return -1;
  };

  BitReader.prototype.fill = function () {
    if (this.cnt >= 24) return true;
    var b = this.readByte();
    if (b < 0) return false;
    this.buf = ((this.buf << 8) | b) & 0xFFFFFF;
    this.cnt += 8;
    return true;
  };

  BitReader.prototype.getBit = function () {
    if (this.cnt === 0 && !this.fill()) return -1;
    this.cnt--;
    return (this.buf >>> this.cnt) & 1;
  };

  BitReader.prototype.getBits = function (nb) {
    if (nb === 0) return 0;
    while (this.cnt < nb) if (!this.fill()) return -1;
    var v = (this.buf >>> (this.cnt - nb)) & ((1 << nb) - 1);
    this.cnt -= nb;
    return v;
  };

  BitReader.prototype.decode = function (t) {
    if (this.cnt >= 16) {
      var idx = (this.buf >>> (this.cnt - 16)) & 0xFFFF;
      var e = t.fast[idx];
      if (e === 0) return -2;                    // no code at this prefix
      this.cnt -= (e >>> 8);
      return e & 0xFF;
    }
    var code = 0;
    for (var l = 1; l <= 16; l++) {
      var b = this.getBit();
      if (b < 0) return -1;                      // ran out of data
      code = (code << 1) | b;
      if (code <= t.maxcode[l]) return t.vals[t.valptr[l] + code - t.mincode[l]];
    }
    return -2;                                   // not a valid code
  };

  BitReader.prototype.consumedBits = function () {
    return (this.pos - this.base) * 8 - this.cnt;
  };

  /* Find the next real marker at or after p (skipping stuffed FF 00 and fill FF). */
  function findMarker(d, p, n) {
    var i = p;
    while (i < n - 1) {
      if (d[i] === 0xFF) {
        var c = d[i + 1];
        if (c === 0x00) { i += 2; continue; }
        if (c === 0xFF) { i += 1; continue; }
        return i;
      }
      i++;
    }
    return -1;
  }

  /* ------------------------------------------------------------------ */
  /* Per-component progressive bookkeeping (which coefficients are set)  */
  /* ------------------------------------------------------------------ */
  function BlockMask(blocks) {
    this.m = new Uint32Array(blocks * 2);
  }
  BlockMask.prototype.nz = function (i, k) {
    return (this.m[i + (k >= 32 ? 1 : 0)] >>> (k & 31)) & 1;
  };
  BlockMask.prototype.set = function (i, k) {
    this.m[i + (k >= 32 ? 1 : 0)] |= (1 << (k & 31));
  };

  /* ------------------------------------------------------------------ */
  /* Main                                                               */
  /* ------------------------------------------------------------------ */
  function validateJpeg(input) {
    try { return run(input); }
    catch (e) {
      return fail('damaged', 'internal-error', { message: String((e && e.message) || e) });
    }
  }

  function run(input) {
    var d = toBytes(input);
    if (!d) return fail('bad-argument', 'not-bytes');
    var n = d.length;
    if (n < 4) return fail('not-jpeg', 'too-short', { bytes: n });
    if (d[0] !== 0xFF || d[1] !== 0xD8) return fail('not-jpeg', 'no-soi', { first: [d[0], d[1]] });

    var pos = 2;
    var frame = null;
    var dri = 0;
    var dcT = [null, null, null, null];
    var acT = [null, null, null, null];
    var scanCount = 0;
    var totalBlocks = 0;
    var sawEOI = false;
    var guard = 0;
    var maskAlloc = 0;

    while (pos < n) {
      if (++guard > 8192) return fail('damaged', 'too-many-segments', { pos: pos });
      if (d[pos] !== 0xFF) return fail('damaged', 'expected-marker', { pos: pos, byte: d[pos] });
      var m = d[pos + 1];
      while (m === 0xFF) {                       // fill bytes
        pos++;
        if (pos + 1 >= n) return fail('damaged', 'truncated-marker', { pos: pos });
        m = d[pos + 1];
      }
      pos += 2;

      if (m === 0xD9) { sawEOI = true; break; }
      if (m === 0x01) continue;                                        // TEM
      if (m >= 0xD0 && m <= 0xD7) return fail('damaged', 'stray-restart', { marker: m });
      if (m === 0xD8) return fail('damaged', 'duplicate-soi', { pos: pos - 2 });

      if (pos + 1 >= n) return fail('damaged', 'truncated-segment', { marker: m, pos: pos });
      var len = (d[pos] << 8) | d[pos + 1];
      if (len < 2) return fail('damaged', 'bad-segment-length', { marker: m, pos: pos });
      var seg = pos + 2;
      var segEnd = pos + len;
      if (segEnd > n) return fail('damaged', 'truncated-segment', { marker: m, pos: pos, need: segEnd, have: n });

      /* --- frame headers --- */
      if (m === 0xC0 || m === 0xC1 || m === 0xC2) {
        if (frame) return fail('damaged', 'multiple-frames', { marker: m });
        var f = parseSOF(d, seg, segEnd, m);
        if (f.error) return f.error;
        frame = f.frame;
        if (frame.totalBlocks > MAX_TOTAL_BLOCKS) {
          return fail('unsupported', 'too-large', {
            width: frame.w, height: frame.h, blocks: frame.totalBlocks
          });
        }
      } else if (m === 0xC3 || (m >= 0xC5 && m <= 0xC7) || (m >= 0xC9 && m <= 0xCB) || (m >= 0xCD && m <= 0xCF)) {
        return fail('unsupported', 'unsupported-frame', {
          marker: '0x' + m.toString(16), sof: sofName(m)
        });
      } else if (m === 0xCC) {
        return fail('unsupported', 'arithmetic-conditioning', { marker: '0xFFCC' });
      } else if (m === 0xC4) {
        var r = parseDHT(d, seg, segEnd, dcT, acT);
        if (r) return r;
      } else if (m === 0xDB) {
        var q = parseDQT(d, seg, segEnd);
        if (q) return q;
      } else if (m === 0xDD) {
        if (segEnd - seg !== 2) return fail('damaged', 'bad-dri', { len: segEnd - seg });
        dri = (d[seg] << 8) | d[seg + 1];
      } else if (m === 0xDA) {
        if (!frame) return fail('damaged', 'sos-before-sof', { pos: pos - 2 });
        if (++scanCount > MAX_SCANS) return fail('unsupported', 'too-many-scans', { scans: scanCount });
        var s = parseSOS(d, seg, segEnd, frame);
        if (s.error) return s.error;
        var res = decodeScan(d, n, segEnd, frame, s.scan, dri, dcT, acT, scanCount, totalBlocks, maskAlloc);
        if (res.error) return res.error;
        totalBlocks += res.blocks;
        maskAlloc = res.maskAlloc;
        if (totalBlocks > MAX_TOTAL_BLOCKS) {
          return fail('unsupported', 'too-large', { blocksDecoded: totalBlocks });
        }
        pos = res.nextPos;
        continue;
      } else if (m >= 0xE0 && m <= 0xEF) {
        /* APPn: ignore */
      } else if (m === 0xFE) {
        /* COM: ignore */
      } else if (m === 0xDC) {
        /* DNL: ignore */
      } else {
        return fail('damaged', 'unknown-marker', { marker: '0x' + m.toString(16), pos: pos - 2 });
      }
      pos = segEnd;
    }

    if (!frame) return fail('damaged', 'no-frame', {});
    if (scanCount === 0) return fail('damaged', 'no-scan', {});
    if (!sawEOI) return fail('damaged', 'no-eoi', { bytes: n, pos: pos });

    return {
      ok: true,
      detail: {
        sof: sofName(frame.marker),
        progressive: frame.marker === 0xC2,
        width: frame.w,
        height: frame.h,
        components: frame.comps.length,
        sampling: frame.comps.map(function (c) { return c.h + 'x' + c.v; }).join(','),
        restartInterval: dri,
        scans: scanCount,
        blocksDecoded: totalBlocks
      }
    };
  }

  function sofName(m) {
    switch (m) {
      case 0xC0: return 'SOF0 baseline';
      case 0xC1: return 'SOF1 extended sequential';
      case 0xC2: return 'SOF2 progressive';
      case 0xC3: return 'SOF3 lossless';
      case 0xC5: return 'SOF5 differential sequential';
      case 0xC6: return 'SOF6 differential progressive';
      case 0xC7: return 'SOF7 differential lossless';
      case 0xC9: return 'SOF9 arithmetic sequential';
      case 0xCA: return 'SOF10 arithmetic progressive';
      case 0xCB: return 'SOF11 arithmetic lossless';
      case 0xCD: return 'SOF13 differential arithmetic sequential';
      case 0xCE: return 'SOF14 differential arithmetic progressive';
      case 0xCF: return 'SOF15 differential arithmetic lossless';
      default: return '0x' + m.toString(16);
    }
  }

  function parseSOF(d, seg, segEnd, marker) {
    if (segEnd - seg < 6) return { error: fail('damaged', 'short-sof', {}) };
    var prec = d[seg];
    var h = (d[seg + 1] << 8) | d[seg + 2];
    var w = (d[seg + 3] << 8) | d[seg + 4];
    var nc = d[seg + 5];
    if (prec !== 8 && prec !== 12) return { error: fail('unsupported', 'precision', { precision: prec }) };
    if (w === 0 || h === 0) return { error: fail('damaged', 'zero-dimension', { width: w, height: h }) };
    if (nc !== 1 && nc !== 3 && nc !== 4) return { error: fail('damaged', 'component-count', { components: nc }) };
    if (segEnd - seg < 6 + nc * 3) return { error: fail('damaged', 'short-sof', { components: nc }) };

    var comps = [];
    var hmax = 1, vmax = 1, i;
    for (i = 0; i < nc; i++) {
      var o = seg + 6 + i * 3;
      var c = {
        id: d[o],
        h: d[o + 1] >> 4,
        v: d[o + 1] & 15,
        tq: d[o + 2]
      };
      if (c.h < 1 || c.h > 4 || c.v < 1 || c.v > 4) {
        return { error: fail('damaged', 'bad-sampling', { component: c.id, h: c.h, v: c.v }) };
      }
      comps.push(c);
      if (c.h > hmax) hmax = c.h;
      if (c.v > vmax) vmax = c.v;
    }

    var mcusX = Math.ceil(w / (8 * hmax));
    var mcusY = Math.ceil(h / (8 * vmax));
    var total = 0;
    for (i = 0; i < comps.length; i++) {
      var cp = comps[i];
      cp.blocksW = Math.ceil((w * cp.h) / (8 * hmax));
      cp.blocksH = Math.ceil((h * cp.v) / (8 * vmax));
      cp.paddedW = mcusX * cp.h;
      cp.paddedH = mcusY * cp.v;
      cp.blocks = cp.paddedW * cp.paddedH;
      cp.mask = null;
      total += cp.blocks;
    }

    return {
      frame: {
        marker: marker, prec: prec, w: w, h: h, comps: comps,
        hmax: hmax, vmax: vmax, mcusX: mcusX, mcusY: mcusY, totalBlocks: total
      }
    };
  }

  function parseDQT(d, seg, segEnd) {
    var p = seg;
    while (p < segEnd) {
      var pq = d[p] >> 4, tq = d[p] & 15;
      if (pq > 1 || tq > 3) return fail('damaged', 'bad-dqt', { pq: pq, tq: tq });
      p += 1 + 64 * (pq + 1);
    }
    if (p !== segEnd) return fail('damaged', 'bad-dqt-length', { over: p - segEnd });
    return null;
  }

  function parseDHT(d, seg, segEnd, dcT, acT) {
    var p = seg;
    while (p < segEnd) {
      var tc = d[p] >> 4, th = d[p] & 15;
      if (tc > 1 || th > 3) return fail('damaged', 'bad-dht', { tc: tc, th: th });
      if (p + 17 > segEnd) return fail('damaged', 'bad-dht-length', {});
      var bits = [], total = 0, i;
      for (i = 0; i < 16; i++) { bits.push(d[p + 1 + i]); total += d[p + 1 + i]; }
      if (total > 256) return fail('damaged', 'bad-dht-count', { count: total });
      if (p + 17 + total > segEnd) return fail('damaged', 'bad-dht-length', {});
      var vals = [];
      for (i = 0; i < total; i++) vals.push(d[p + 17 + i]);
      var t = new HuffTable(bits, vals);
      if (!t.valid) return fail('damaged', 'bad-huffman-table', { tc: tc, th: th, count: total });
      if (tc === 0) dcT[th] = t; else acT[th] = t;
      p += 17 + total;
    }
    return null;
  }

  function parseSOS(d, seg, segEnd, frame) {
    if (segEnd - seg < 1) return { error: fail('damaged', 'short-sos', {}) };
    var ns = d[seg];
    if (ns < 1 || ns > 4) return { error: fail('damaged', 'bad-sos-components', { ns: ns }) };
    if (segEnd - seg < 1 + ns * 2 + 3) return { error: fail('damaged', 'short-sos', { ns: ns }) };
    var comps = [];
    var i, j;
    for (i = 0; i < ns; i++) {
      var o = seg + 1 + i * 2;
      var id = d[o], tbl = d[o + 1];
      var found = null;
      for (j = 0; j < frame.comps.length; j++) if (frame.comps[j].id === id) found = frame.comps[j];
      if (!found) return { error: fail('damaged', 'unknown-scan-component', { id: id }) };
      for (j = 0; j < comps.length; j++) if (comps[j].comp === found) {
        return { error: fail('damaged', 'duplicate-scan-component', { id: id }) };
      }
      comps.push({ comp: found, td: tbl >> 4, ta: tbl & 15 });
    }
    var t = seg + 1 + ns * 2;
    var ss = d[t], se = d[t + 1], a = d[t + 2];
    var ah = a >> 4, al = a & 15;
    var progressive = frame.marker === 0xC2;

    if (progressive) {
      if (se > 63) return { error: fail('damaged', 'bad-spectral', { ss: ss, se: se }) };
      if (ss === 0 && se !== 0) return { error: fail('damaged', 'bad-dc-band', { ss: ss, se: se }) };
      if (ss !== 0 && se < ss) return { error: fail('damaged', 'bad-spectral-band', { ss: ss, se: se }) };
      if (ss !== 0 && ns !== 1) return { error: fail('damaged', 'interleaved-ac-scan', { ns: ns, ss: ss }) };
      if (ah > 13 || al > 13) return { error: fail('damaged', 'bad-approximation', { ah: ah, al: al }) };
    } else {
      if (ss !== 0 || se !== 63 || ah !== 0 || al !== 0) {
        return { error: fail('damaged', 'bad-sequential-scan', { ss: ss, se: se, ah: ah, al: al }) };
      }
    }

    return {
      scan: {
        comps: comps, ns: ns, ss: ss, se: se, ah: ah, al: al,
        progressive: progressive, start: segEnd
      }
    };
  }

  /* ------------------------------------------------------------------ */
  /* One scan: decode every block, count MCUs, check restarts and tail   */
  /* ------------------------------------------------------------------ */
  function decodeScan(d, n, start, frame, scan, dri, dcT, acT, scanIndex, blocksSoFar, maskAlloc) {
    var ns = scan.ns;
    var i, j;

    /* Successive-approximation (refinement) scans are not judged: this decoder
     * cannot reconcile its coefficient bookkeeping with the encoder's bit
     * stream for Ah > 0, so it refuses rather than risk a false verdict. */
    if (scan.progressive && scan.ah > 0) {
      return {
        error: fail('unsupported', 'progressive-successive-approximation', {
          scan: scanIndex, ss: scan.ss, se: scan.se, ah: scan.ah, al: scan.al
        })
      };
    }

    /* geometry */
    var mcusX, mcusY, blocksPerMcu = 0;
    if (ns > 1) {
      mcusX = frame.mcusX;
      mcusY = frame.mcusY;
      for (i = 0; i < ns; i++) blocksPerMcu += scan.comps[i].comp.h * scan.comps[i].comp.v;
    } else {
      var c0 = scan.comps[0].comp;
      mcusX = c0.blocksW;
      mcusY = c0.blocksH;
      blocksPerMcu = 1;
    }
    var totalMcus = mcusX * mcusY;
    if (totalMcus <= 0) return { error: fail('damaged', 'empty-scan', { scan: scanIndex }) };

    /* tables */
    for (i = 0; i < ns; i++) {
      var sc = scan.comps[i];
      var needDc = !scan.progressive || (scan.ss === 0);
      var needAc = !scan.progressive || (scan.ss !== 0);
      if (needDc && !dcT[sc.td]) {
        return { error: fail('damaged', 'missing-huffman-table', { scan: scanIndex, kind: 'DC', slot: sc.td }) };
      }
      if (needAc && !acT[sc.ta]) {
        return { error: fail('damaged', 'missing-huffman-table', { scan: scanIndex, kind: 'AC', slot: sc.ta }) };
      }
    }

    /* progressive coefficient state (only needed for AC scans) */
    if (scan.progressive && scan.ss !== 0) {
      for (i = 0; i < ns; i++) {
        var cp = scan.comps[i].comp;
        if (!cp.mask) {
          cp.mask = new BlockMask(cp.blocks);
          maskAlloc += cp.blocks * 8;
        }
      }
    }

    var br = new BitReader(d, start);
    var mcu = 0;
    var blocksDecoded = 0;
    var rstIdx = 0;

    for (mcu = 0; mcu < totalMcus; mcu++) {
      if (dri > 0 && mcu > 0 && mcu % dri === 0) {
        var rr = doRestart(br, d, n, rstIdx);
        if (rr) {
          rr.detail.scan = scanIndex;
          rr.detail.mcu = mcu;
          rr.detail.expectedMcus = totalMcus;
          return { error: rr };
        }
        rstIdx++;
      }
      if (ns > 1) {
        for (i = 0; i < ns; i++) {
          var sc2 = scan.comps[i];
          var cmp = sc2.comp;
          var bx = (mcu % mcusX) * cmp.h;
          var by = Math.floor(mcu / mcusX) * cmp.v;
          for (var vy = 0; vy < cmp.v; vy++) {
            for (var hx = 0; hx < cmp.h; hx++) {
              var e = decodeBlock(br, scan, sc2, cmp, (by + vy) * cmp.paddedW + (bx + hx), dcT, acT);
              if (e) {
                e.detail.scan = scanIndex;
                e.detail.mcu = mcu;
                e.detail.expectedMcus = totalMcus;
                return { error: e };
              }
              blocksDecoded++;
            }
          }
        }
      } else {
        var sc3 = scan.comps[0];
        var cmp3 = sc3.comp;
        var col3 = mcu % mcusX;
        var row3 = Math.floor(mcu / mcusX);
        var e3 = decodeBlock(br, scan, sc3, cmp3, row3 * cmp3.paddedW + col3, dcT, acT);
        if (e3) {
          e3.detail.scan = scanIndex;
          e3.detail.mcu = mcu;
          e3.detail.expectedMcus = totalMcus;
          return { error: e3 };
        }
        blocksDecoded++;
      }
    }

    /* end of scan: the marker must sit immediately after the last used byte */
    var used = Math.ceil(br.consumedBits() / 8);
    var expect = br.base + used;
    var extra = 0;
    if (!(expect + 1 < n && d[expect] === 0xFF && d[expect + 1] !== 0x00)) {
      var mk = findMarker(d, expect, n);
      if (mk < 0) {
        return {
          error: fail('damaged', 'truncated-after-scan', {
            scan: scanIndex, expectedMcus: totalMcus, pos: expect, bytes: n
          })
        };
      }
      extra = mk - expect;
      if (extra > 0) {
        return {
          error: fail('damaged', 'extra-data', {
            scan: scanIndex, extraBytes: extra, expectedMcus: totalMcus, pos: expect
          })
        };
      }
      expect = mk;
    } else {
      expect = expect;  // marker already at expect
    }

    return { nextPos: expect, blocks: blocksDecoded, maskAlloc: maskAlloc };
  }

  function doRestart(br, d, n, rstIdx) {
    var used = Math.ceil(br.consumedBits() / 8);
    var p = br.base + used;
    if (p + 1 >= n) return fail('damaged', 'missing-restart', { pos: p, expected: rstIdx });
    if (d[p] !== 0xFF) return fail('damaged', 'missing-restart', { pos: p, byte: d[p], expected: rstIdx });
    var q = p;
    while (q < n && d[q] === 0xFF) q++;
    if (q >= n) return fail('damaged', 'missing-restart', { pos: p, expected: rstIdx });
    var mk = d[q];
    if (mk < 0xD0 || mk > 0xD7) {
      return fail('damaged', 'missing-restart', { pos: p, found: '0x' + mk.toString(16), expected: rstIdx });
    }
    if ((mk - 0xD0) !== (rstIdx % 8)) {
      return fail('damaged', 'restart-order', { pos: p, found: mk - 0xD0, expected: rstIdx % 8 });
    }
    br.base = q + 1;
    br.pos = q + 1;
    br.buf = 0;
    br.cnt = 0;
    br.hitMarker = false;
    br.markerAt = -1;
    br.eof = false;
    br.eobrun = 0;
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Block decoders                                                     */
  /* ------------------------------------------------------------------ */
  function decodeBlock(br, scan, sc, comp, blkIdx, dcT, acT) {
    var s, v, k, rs, r, e;

    if (!scan.progressive) {
      var dct = dcT[sc.td], act = acT[sc.ta];
      s = br.decode(dct);
      if (s < 0) return huffErr(s, 'DC', 'baseline');
      if (s > 11) return fail('damaged', 'bad-dc-category', { s: s, component: comp.id });
      if (s && br.getBits(s) < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'DC value' });
      k = 1;
      while (k < 64) {
        rs = br.decode(act);
        if (rs < 0) return huffErr(rs, 'AC', 'baseline');
        r = rs >> 4; s = rs & 15;
        if (s === 0) {
          if (r === 15) { k += 16; continue; }
          break;                                  // EOB
        }
        if (s > 10) return fail('damaged', 'bad-ac-category', { s: s, component: comp.id });
        k += r;
        if (k > 63) return fail('damaged', 'coefficient-overflow', { k: k, component: comp.id });
        if (br.getBits(s) < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'AC value' });
        k++;
      }
      return null;
    }

    /* progressive */
    if (scan.ss === 0) {
      if (scan.ah === 0) {
        var dt = dcT[sc.td];
        s = br.decode(dt);
        if (s < 0) return huffErr(s, 'DC', 'progressive');
        if (s > 11) return fail('damaged', 'bad-dc-category', { s: s, component: comp.id });
        if (s && br.getBits(s) < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'DC value' });
        return null;
      }
      if (br.getBit() < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'DC refine' });
      return null;
    }

    var at = acT[sc.ta];
    var mask = comp.mask;
    var base = blkIdx * 2;

    if (scan.ah === 0) {
      /* AC first */
      if (br.eobrun > 0) { br.eobrun--; return null; }
      k = scan.ss;
      while (k <= scan.se) {
        rs = br.decode(at);
        if (rs < 0) return huffErr(rs, 'AC', 'progressive-first');
        r = rs >> 4; s = rs & 15;
        if (s === 0) {
          if (r === 15) { k += 16; continue; }
          br.eobrun = (1 << r);
          if (r) {
            v = br.getBits(r);
            if (v < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'EOB run' });
            br.eobrun += v;
          }
          br.eobrun--;
          return null;
        }
        if (s > 10) return fail('damaged', 'bad-ac-category', { s: s, component: comp.id });
        k += r;
        if (k > scan.se) return fail('damaged', 'coefficient-overflow', { k: k, component: comp.id, se: scan.se });
        if (br.getBits(s) < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'AC value' });
        mask.set(base, k);
        k++;
      }
      return null;
    }

    /* AC refinement */
    if (br.eobrun > 0) {
      for (k = scan.ss; k <= scan.se; k++) {
        if (mask.nz(base, k)) {
          if (br.getBit() < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'refine bit' });
        }
      }
      br.eobrun--;
      return null;
    }

    k = scan.ss;
    while (k <= scan.se) {
      if (mask.nz(base, k)) {
        if (br.getBit() < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'refine bit' });
        k++;
        continue;
      }
      rs = br.decode(at);
      if (rs < 0) return huffErr(rs, 'AC', 'progressive-refine');
      r = rs >> 4; s = rs & 15;
      if (s === 0) {
        if (r === 15) {
          /* skip 16 zero coefficients */
          var need = 16;
          while (k <= scan.se) {
            if (mask.nz(base, k)) {
              if (br.getBit() < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'refine bit' });
            } else {
              if (--need === 0) { k++; break; }
            }
            k++;
          }
          continue;
        }
        /* EOB run */
        br.eobrun = (1 << r);
        if (r) {
          v = br.getBits(r);
          if (v < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'EOB run' });
          br.eobrun += v;
        }
        br.eobrun--;
        while (k <= scan.se) {
          if (mask.nz(base, k)) {
            if (br.getBit() < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'refine bit' });
          }
          k++;
        }
        return null;
      }
      if (s !== 1) return fail('damaged', 'bad-ac-category', { s: s, component: comp.id, mode: 'refine' });
      /* Walk forward: skip the r zero coefficients this symbol stands for, pass
       * over coefficients that are already non-zero (each carries a correction
       * bit), and place the new coefficient on the first zero slot reached with
       * no zeros left to skip. */
      var placed = false;
      while (k <= scan.se) {
        if (mask.nz(base, k)) {
          if (br.getBit() < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'refine bit' });
          k++;
          continue;
        }
        if (r > 0) { r--; k++; continue; }
        var sign = br.getBit();
        if (sign < 0) return fail('damaged', 'scan-short', { component: comp.id, phase: 'refine sign' });
        mask.set(base, k);
        k++;
        placed = true;
        break;
      }
      if (!placed) return fail('damaged', 'coefficient-overflow', { k: k, component: comp.id, se: scan.se });
    }
    return null;
  }

  function huffErr(code, kind, mode) {
    if (code === -1) return fail('damaged', 'scan-short', { table: kind, mode: mode });
    return fail('damaged', 'bad-huffman-code', { table: kind, mode: mode });
  }

  return {
    validate: validateJpeg,
    validateJpeg: validateJpeg,
    version: '1.0.0',
    limits: { maxTotalBlocks: MAX_TOTAL_BLOCKS, maxScans: MAX_SCANS }
  };
})();
/* Verdict to import-path state: '' sound, 'damaged' content damage, 'unverified'
   could not verify (fail closed). Every format validator comes through here, so
   one policy line governs all of them. notThisFormatState is the state a
   "this is not that format" verdict maps to in this app. */
function contentState(validate,bytes,notThisFormatState){
  let r;
  try{r=validate(bytes);}catch(e){return 'unverified';}
  if(r&&r.ok===true)return '';
  const reason=r&&r.reason;
  if(reason==='damaged')return 'damaged';
  if(reason==='not-jpeg'||reason==='not-png'||reason==='not-gif')return notThisFormatState;
  if(reason==='unsupported')return IMAGE_UNSUPPORTED_POLICY==='pass'?'':'unverified';
  return 'unverified';
}

/* atob output (a binary string) to bytes without building a boxed list first:
   a preallocated buffer filled in 32K chunks. Uint8Array.from(str, fn) builds an
   intermediate array of boxed numbers, which costs about 20x the payload on a
   big receipt and can kill the tab in the middle of a restore. */
function binToBytes(bin){
  const n=bin.length,out=new Uint8Array(n);
  for(let i=0;i<n;i+=0x8000){
    const end=i+0x8000<n?i+0x8000:n;
    for(let j=i;j<end;j++)out[j]=bin.charCodeAt(j);
  }
  return out;
}

/* ---------- PNG content validation ----------
   The structural walk above only proves the chunk framing; it cannot see damaged
   pixel data, a wrong CRC, or bytes appended after IEND. This inflates the IDAT
   stream through its own 64K window and 128K ring and checks the CRC of every
   chunk, the adler32, the exact inflated length the geometry demands, and every
   row filter byte. For an APNG it does the same for each animation frame: acTL
   and fcTL are checked, every fdAT is inflated against its own frame geometry,
   and a bad frame is reported by its frame number. Memory stays bounded by the
   window and ring, not by the image size.
   Embedded verbatim from png-validate.js
   (sha256 222c556a9397a84e1c259735d76934ce27960c3f782585a38c68f8a52241825d).
   The module body is byte-identical to the source; only the UMD wrapper was
   replaced by the IIFE below. platformInflate, the module's parity helper, is
   not called by validate and stays inert here. */
const pngContentValidate=(function(){
  'use strict';

  var SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

  // Sane caps. Anything past these is declined as unsupported rather than
  // decoded, so a crafted file cannot make us allocate or spin without limit.
  var MAX_DIM = 65535;
  var MAX_PIXELS = 134217728;   // 128 Mpx
  var MAX_RAW = 536870912;      // 512 MiB of decompressed scanlines
  var MAX_CHUNKS = 1000000;
  var MAX_APNG_FRAMES = 20000;   // animation frames verified, same cap as GIF

  var IN_WINDOW = 65536;        // compressed bytes held at a time
  var OUT_CAP = 131072;         // output ring
  var HISTORY = 32768;          // longest back reference any deflate match can reach

  var CRC_TABLE = (function () {
    var t = new Int32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c;
    }
    return t;
  })();

  function crc32(bytes, start, end) {
    var c = -1;
    for (var i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }

  // Incremental adler32 over a byte range, deferred modulo as zlib does it.
  function Adler() { this.a = 1; this.b = 0; }
  Adler.prototype.update = function (bytes, start, end) {
    var a = this.a, b = this.b, i = start;
    while (i < end) {
      var n = end - i < 5552 ? end - i : 5552;
      for (var k = 0; k < n; k++) { a += bytes[i + k]; b += a; }
      a %= 65521; b %= 65521;
      i += n;
    }
    this.a = a; this.b = b;
  };
  Adler.prototype.digest = function () { return (((this.b << 16) | this.a) >>> 0); };

  function adler32(bytes, len) {
    var ad = new Adler();
    ad.update(bytes, 0, len);
    return ad.digest();
  }

  /* ---------------------------- bounded inflate ---------------------------- */

  function InflateError(msg) { this.message = msg; }
  InflateError.prototype = Object.create(Error.prototype);

  var LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var CLCIDX = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function reverseBits(v, n) {
    var r = 0;
    for (var i = 0; i < n; i++) { r = (r << 1) | (v & 1); v >>>= 1; }
    return r;
  }

  // Canonical Huffman table with a 9-bit direct lookup and a slow fallback.
  function Huff(lengths, count) {
    var MAXB = 15;
    var counts = new Uint16Array(MAXB + 1);
    var i, len;
    for (i = 0; i < count; i++) counts[lengths[i]]++;
    counts[0] = 0;
    var left = 1;
    for (len = 1; len <= MAXB; len++) {
      left = (left << 1) - counts[len];
      if (left < 0) throw new InflateError('huffman code set is oversubscribed');
    }
    var offs = new Uint16Array(MAXB + 1);
    for (len = 1; len <= MAXB; len++) offs[len] = offs[len - 1] + counts[len - 1];
    var total = 0;
    for (len = 1; len <= MAXB; len++) total += counts[len];
    var symbols = new Uint16Array(total);
    var cursor = new Uint16Array(MAXB + 1);
    for (len = 1; len <= MAXB; len++) cursor[len] = offs[len];
    for (i = 0; i < count; i++) if (lengths[i]) symbols[cursor[lengths[i]]++] = i;

    var FAST = 9;
    var fast = new Int32Array(1 << FAST);
    var code = 0, at = 0;
    for (len = 1; len <= FAST; len++) {
      for (var k = 0; k < counts[len]; k++) {
        var sym = symbols[at + k];
        var base = reverseBits(code + k, len);
        var entry = (sym << 4) | len;
        for (var fill = 0; fill < (1 << (FAST - len)); fill++) fast[base | (fill << len)] = entry;
      }
      at += counts[len];
      code = (code + counts[len]) << 1;
    }
    this.counts = counts;
    this.symbols = symbols;
    this.fast = fast;
  }

  var FIXED_LIT = null, FIXED_DIST = null;
  function fixedTables() {
    if (FIXED_LIT) return;
    var l = new Uint8Array(288), i;
    for (i = 0; i < 144; i++) l[i] = 8;
    for (i = 144; i < 256; i++) l[i] = 9;
    for (i = 256; i < 280; i++) l[i] = 7;
    for (i = 280; i < 288; i++) l[i] = 8;
    FIXED_LIT = new Huff(l, 288);
    var d = new Uint8Array(30);
    for (i = 0; i < 30; i++) d[i] = 5;
    FIXED_DIST = new Huff(d, 30);
  }

  /* ----------------- windowed input over the caller's buffer --------------- */

  // The compressed stream is the concatenation of the IDAT ranges. They are
  // addressed in place and pulled through a fixed window, so no copy of the
  // image data is ever made.
  function Source(bytes, parts, winSize) {
    this.bytes = bytes;
    this.parts = parts;
    this.total = 0;
    for (var i = 0; i < parts.length; i++) this.total += parts[i].len;
    this.pi = 0;
    this.poff = 0;
    this.win = new Uint8Array(winSize);
    this.winLen = 0;
    this.winPos = 0;
    this.pulled = 0;
  }

  Source.prototype.refill = function () {
    var want = this.win.length, got = 0;
    while (got < want) {
      while (this.pi < this.parts.length && this.poff >= this.parts[this.pi].len) { this.pi++; this.poff = 0; }
      if (this.pi >= this.parts.length) break;
      var p = this.parts[this.pi];
      var n = p.len - this.poff;
      if (n > want - got) n = want - got;
      this.win.set(this.bytes.subarray(p.off + this.poff, p.off + this.poff + n), got);
      this.poff += n;
      got += n;
    }
    this.winLen = got;
    this.winPos = 0;
    this.pulled += got;
    return got > 0;
  };

  Source.prototype.next = function () {
    if (this.winPos >= this.winLen && !this.refill()) return -1;
    return this.win[this.winPos++];
  };

  // Byte at an absolute offset in the concatenated stream (used for the trailer).
  Source.prototype.byteAt = function (i) {
    for (var k = 0; k < this.parts.length; k++) {
      if (i < this.parts[k].len) return this.bytes[this.parts[k].off + i];
      i -= this.parts[k].len;
    }
    return -1;
  };

  /* --------- inflate a zlib stream, streaming the output to a sink --------- */

  // sink(buf, off, n, absOffset) is called for each contiguous run of output in
  // order; nothing accumulates inside this function. Returns the number of input
  // bytes the deflate stream consumed and the number of bytes produced.
  function inflateZlibStream(bytes, parts, expected, sink) {
    var src = new Source(bytes, parts, IN_WINDOW);
    var cmf = src.next(), flg = src.next();
    if (cmf < 0 || flg < 0) throw new InflateError('zlib stream too short');
    if ((cmf & 0x0f) !== 8) throw new InflateError('zlib header does not describe a deflate stream');
    if (((cmf << 8) | flg) % 31 !== 0) throw new InflateError('zlib header check bits are wrong');
    if (cmf >>> 4 > 7) throw new InflateError('zlib window size is invalid');
    if (flg & 0x20) throw new InflateError('zlib preset dictionary is not allowed in PNG');

    var OUT = new Uint8Array(OUT_CAP);
    var opos = 0;      // bytes held in OUT
    var obase = 0;     // absolute offset of OUT[0]
    var win = src.win;
    var wpos = src.winPos, wlen = src.winLen;   // header bytes came off this window
    var bitbuf = 0, bitcnt = 0;
    var pb0 = 0, pb1 = 0, pbLen = 0;   // whole bytes pushed back by a block boundary
    var guard = 0;
    var guardMax = src.total * 8 + 64;

    function refillWin() {
      if (!src.refill()) { wlen = 0; wpos = 0; return false; }
      wlen = src.winLen;
      wpos = 0;
      return wlen > 0;
    }
    function takeByte() {
      if (pbLen > 0) { var v = pb0; pb0 = pb1; pbLen--; return v; }
      if (wpos >= wlen && !refillWin()) return -1;
      return win[wpos++];
    }
    function need(n) {
      while (bitcnt < n) {
        if (pbLen > 0) { bitbuf |= pb0 << bitcnt; pb0 = pb1; pbLen--; bitcnt += 8; continue; }
        if (wpos >= wlen && !refillWin()) return false;
        bitbuf |= win[wpos++] << bitcnt;
        bitcnt += 8;
      }
      return true;
    }
    function bit() {
      if (bitcnt === 0) {
        if (wpos >= wlen && !refillWin()) throw new InflateError('deflate stream ended early');
        bitbuf = win[wpos++];
        bitcnt = 8;
      }
      var v = bitbuf & 1;
      bitbuf >>>= 1;
      bitcnt--;
      return v;
    }
    function getbits(n) {
      if (n === 0) return 0;
      if (!need(n)) throw new InflateError('deflate stream ended early');
      var v = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n;
      bitcnt -= n;
      return v;
    }
    function decode(h) {
      while (bitcnt < 9) {
        if (pbLen > 0) { bitbuf |= pb0 << bitcnt; pb0 = pb1; pbLen--; bitcnt += 8; continue; }
        if (wpos >= wlen && !refillWin()) break;
        bitbuf |= win[wpos++] << bitcnt;
        bitcnt += 8;
      }
      if (bitcnt >= 9) {
        var e = h.fast[bitbuf & 511];
        if (e !== 0) {
          var l = e & 15;
          bitbuf >>>= l;
          bitcnt -= l;
          return e >> 4;
        }
      }
      var code = 0, first = 0, index = 0;
      for (var len = 1; len <= 15; len++) {
        code |= bit();
        var cnt = h.counts[len];
        if (code < first + cnt) {
          var sym = h.symbols[index + (code - first)];
          return sym === undefined ? -1 : sym;
        }
        index += cnt;
        first = (first + cnt) << 1;
        code <<= 1;
      }
      return -1;
    }
    // Deliver everything that can no longer be reached by a back reference.
    function flushOut(force) {
      var n = force ? opos : (opos > HISTORY ? opos - HISTORY : 0);
      if (n <= 0) return;
      if (obase + opos > expected) throw new InflateError('deflated data longer than the geometry allows');
      sink(OUT, 0, n, obase);
      OUT.copyWithin(0, n, opos);
      obase += n;
      opos -= n;
    }
    // Byte-align the bit buffer for a stored block, pushing whole bytes back.
    function alignToByte() {
      var r = bitcnt & 7, whole = bitcnt >> 3;
      var first = 0, second = 0;
      if (whole > 0) first = (bitbuf >>> r) & 0xff;
      if (whole > 1) second = (bitbuf >>> (r + 8)) & 0xff;
      pbLen = 0;
      if (whole > 1) { pb0 = first; pb1 = second; pbLen = 2; }
      else if (whole > 0) { pb0 = first; pb1 = 0; pbLen = 1; }
      bitbuf = 0;
      bitcnt = 0;
    }

    var last = 0;
    while (!last) {
      if (guard++ > guardMax) throw new InflateError('deflate block loop did not terminate');
      last = bit();
      var type = getbits(2);
      if (type === 0) {
        alignToByte();
        var b0 = takeByte(), b1 = takeByte(), b2 = takeByte(), b3 = takeByte();
        if (b0 < 0 || b1 < 0 || b2 < 0 || b3 < 0) throw new InflateError('stored block header truncated');
        var slen = b0 | (b1 << 8);
        var nlen = b2 | (b3 << 8);
        if ((slen ^ 0xffff) !== nlen) throw new InflateError('stored block length check failed');
        var left = slen;
        while (left > 0) {
          if (wpos >= wlen && !refillWin()) throw new InflateError('stored block truncated');
          var take = wlen - wpos;
          if (take > left) take = left;
          if (opos + take > OUT_CAP) {
            flushOut(false);
            if (opos + take > OUT_CAP) take = OUT_CAP - opos;
          }
          OUT.set(win.subarray(wpos, wpos + take), opos);
          opos += take;
          wpos += take;
          left -= take;
        }
      } else if (type === 1 || type === 2) {
        var litH, distH;
        if (type === 1) {
          fixedTables();
          litH = FIXED_LIT; distH = FIXED_DIST;
        } else {
          var hlit = getbits(5) + 257;
          var hdist = getbits(5) + 1;
          var hclen = getbits(4) + 4;
          if (hlit > 286 || hdist > 30) throw new InflateError('bad code count in the dynamic block header');
          var cl = new Uint8Array(19);
          for (var i = 0; i < hclen; i++) cl[CLCIDX[i]] = getbits(3);
          var clH = new Huff(cl, 19);
          var lens = new Uint8Array(hlit + hdist);
          var n = 0;
          while (n < hlit + hdist) {
            var sym = decode(clH);
            if (sym < 0) throw new InflateError('bad code-length symbol');
            if (sym < 16) { lens[n++] = sym; }
            else if (sym === 16) {
              if (n === 0) throw new InflateError('code-length repeat with no previous length');
              var prev = lens[n - 1];
              var rep = 3 + getbits(2);
              if (n + rep > hlit + hdist) throw new InflateError('code-length repeat overruns the table');
              while (rep--) lens[n++] = prev;
            } else if (sym === 17) {
              var r17 = 3 + getbits(3);
              if (n + r17 > hlit + hdist) throw new InflateError('code-length zero repeat overruns the table');
              while (r17--) lens[n++] = 0;
            } else {
              var r18 = 11 + getbits(7);
              if (n + r18 > hlit + hdist) throw new InflateError('code-length zero repeat overruns the table');
              while (r18--) lens[n++] = 0;
            }
          }
          litH = new Huff(lens.subarray(0, hlit), hlit);
          distH = new Huff(lens.subarray(hlit), hdist);
        }
        for (;;) {
          if (guard++ > guardMax) throw new InflateError('deflate symbol loop did not terminate');
          var s = decode(litH);
          if (s < 0) throw new InflateError('bad literal/length code');
          if (s < 256) {
            if (opos >= OUT_CAP - 300) flushOut(false);
            OUT[opos++] = s;
          } else if (s === 256) break;
          else {
            var li = s - 257;
            if (li >= 29) throw new InflateError('bad length code');
            var length = LBASE[li] + getbits(LEXT[li]);
            var ds = decode(distH);
            if (ds < 0 || ds >= 30) throw new InflateError('bad distance code');
            var dist = DBASE[ds] + getbits(DEXT[ds]);
            if (dist > opos) throw new InflateError('distance reaches before the start of the output');
            if (opos + length > OUT_CAP) flushOut(false);
            if (dist >= length) {
              OUT.copyWithin(opos, opos - dist, opos - dist + length);
              opos += length;
            } else {
              for (var q = 0; q < length; q++) { OUT[opos] = OUT[opos - dist]; opos++; }
            }
          }
        }
      } else {
        throw new InflateError('reserved deflate block type');
      }
    }
    flushOut(true);
    var consumed = src.pulled - (wlen - wpos) - pbLen - (bitcnt >> 3);
    return { consumed: consumed, total: obase, trailerAt: src.total - 4, src: src };
  }

  /* ------------------------------ PNG structure ---------------------------- */

  var CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  var DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  var KNOWN_CRITICAL = { IHDR: 1, PLTE: 1, IDAT: 1, IEND: 1 };

  var ADAM7 = [
    { x0: 0, y0: 0, dx: 8, dy: 8 },
    { x0: 4, y0: 0, dx: 8, dy: 8 },
    { x0: 0, y0: 4, dx: 4, dy: 8 },
    { x0: 2, y0: 0, dx: 4, dy: 4 },
    { x0: 0, y0: 2, dx: 2, dy: 4 },
    { x0: 1, y0: 0, dx: 2, dy: 2 },
    { x0: 0, y0: 1, dx: 1, dy: 2 }
  ];

  // Passes in the order their scanlines appear, with the stride of each. No
  // per-row table is built: row offsets are walked as the bytes stream past.
  function rowPlan(w, h, bitDepth, colorType, interlace) {
    var bitsPerPixel = CHANNELS[colorType] * bitDepth;
    var passes = [];
    var p, pw, ph;
    if (interlace === 0) {
      passes.push({ stride: Math.ceil((w * bitsPerPixel) / 8), count: h });
    } else {
      for (p = 0; p < 7; p++) {
        var a = ADAM7[p];
        pw = Math.ceil((w - a.x0) / a.dx);
        ph = Math.ceil((h - a.y0) / a.dy);
        if (pw <= 0 || ph <= 0) continue;
        passes.push({ stride: Math.ceil((pw * bitsPerPixel) / 8), count: ph });
      }
    }
    var total = 0, scanlines = 0;
    for (p = 0; p < passes.length; p++) {
      total += (passes[p].stride + 1) * passes[p].count;
      scanlines += passes[p].count;
    }
    return { passes: passes, total: total, scanlines: scanlines };
  }

  function geometry(w, h, bitDepth, colorType, interlace) {
    return rowPlan(w, h, bitDepth, colorType, interlace);
  }

  function typeString(bytes, off) {
    return String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
  }

  function fail(reason, detail) { return { ok: false, reason: reason, detail: detail }; }

  function asBytes(input) {
    if (input && typeof input === 'object') {
      if (Object.prototype.toString.call(input) === '[object Uint8Array]') return input;
      if (typeof ArrayBuffer !== 'undefined' && input instanceof ArrayBuffer) return new Uint8Array(input);
      if (input.buffer && typeof input.byteLength === 'number' && typeof input.byteOffset === 'number') {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      }
    }
    return null;
  }

  function validate(input) {
    var detail = {};
    try {
      var bytes = asBytes(input);
      if (!bytes) return fail('unsupported', 'input is not a byte array');
      if (bytes.length === 0) return fail('not-png', 'empty input');
      if (bytes.length < 8) {
        for (var i = 0; i < bytes.length; i++) if (bytes[i] !== SIGNATURE[i]) return fail('not-png', 'signature byte ' + i + ' does not match');
        return fail('damaged', 'file ends inside the 8-byte signature');
      }
      for (var j = 0; j < 8; j++) {
        if (bytes[j] !== SIGNATURE[j]) return fail('not-png', 'signature byte ' + j + ' is ' + bytes[j] + ', expected ' + SIGNATURE[j]);
      }

      var off = 8;
      var chunks = 0;
      var ihdr = null;
      var idatParts = [];      // {off, len} into the caller's buffer: never copied
      var idatBytes = 0;
      var idatClosed = false;
      var sawIEND = false;
      var sawPLTE = false;
      var iendOffset = -1;
      var names = [];
      var acTL = null;         // animation control: declared frame count
      var frames = [];         // one entry per fcTL, data parts point into the caller's buffer
      var curFrame = null;     // the frame whose fdAT chunks are currently arriving
      function rd4(o) { return ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0; }

      while (off < bytes.length) {
        if (chunks++ > MAX_CHUNKS) return fail('damaged', 'too many chunks');
        if (off + 8 > bytes.length) return fail('damaged', 'file ends inside a chunk header at offset ' + off);
        var len = ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
        if (len > 0x7fffffff) return fail('damaged', 'chunk length out of range at offset ' + off);
        var typeOff = off + 4;
        if (typeOff + 4 + len + 4 > bytes.length) {
          return fail('damaged', 'chunk ' + typeString(bytes, typeOff) + ' at offset ' + off + ' declares ' + len +
            ' bytes but only ' + (bytes.length - typeOff - 4) + ' remain');
        }
        for (var t = 0; t < 4; t++) {
          var ch = bytes[typeOff + t];
          if (!((ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122))) return fail('damaged', 'illegal chunk type byte at offset ' + off);
        }
        var type = typeString(bytes, typeOff);
        var dataOff = typeOff + 4;
        var crcOff = dataOff + len;
        var stored = ((bytes[crcOff] << 24) | (bytes[crcOff + 1] << 16) | (bytes[crcOff + 2] << 8) | bytes[crcOff + 3]) >>> 0;
        var actual = crc32(bytes, typeOff, crcOff);
        if (stored !== actual) {
          return fail('damaged', 'CRC32 mismatch on chunk ' + type + ' at offset ' + off +
            ' (stored ' + stored.toString(16) + ', computed ' + actual.toString(16) + ')');
        }
        names.push(type);

        if (chunks === 1 && type !== 'IHDR') return fail('damaged', 'first chunk is ' + type + ', not IHDR');
        if (type !== 'IDAT' && idatParts.length) idatClosed = true;

        if (type === 'IHDR') {
          if (ihdr) return fail('damaged', 'more than one IHDR');
          if (len !== 13) return fail('damaged', 'IHDR length is ' + len + ', expected 13');
          var w = ((bytes[dataOff] << 24) | (bytes[dataOff + 1] << 16) | (bytes[dataOff + 2] << 8) | bytes[dataOff + 3]) >>> 0;
          var h = ((bytes[dataOff + 4] << 24) | (bytes[dataOff + 5] << 16) | (bytes[dataOff + 6] << 8) | bytes[dataOff + 7]) >>> 0;
          var bd = bytes[dataOff + 8];
          var ct = bytes[dataOff + 9];
          var comp = bytes[dataOff + 10];
          var filt = bytes[dataOff + 11];
          var il = bytes[dataOff + 12];
          if (w === 0 || h === 0) return fail('damaged', 'IHDR declares a zero dimension (' + w + 'x' + h + ')');
          if (w > MAX_DIM || h > MAX_DIM) return fail('unsupported', 'dimensions ' + w + 'x' + h + ' exceed the ' + MAX_DIM + 'px cap');
          if (w * h > MAX_PIXELS) return fail('unsupported', 'image has ' + (w * h) + ' pixels, over the ' + MAX_PIXELS + ' cap');
          if (!DEPTHS[ct]) return fail('damaged', 'IHDR colour type ' + ct + ' is not defined');
          if (DEPTHS[ct].indexOf(bd) < 0) return fail('damaged', 'bit depth ' + bd + ' is not legal for colour type ' + ct);
          if (comp !== 0) return fail('damaged', 'compression method is ' + comp + ', must be 0');
          if (filt !== 0) return fail('damaged', 'filter method is ' + filt + ', must be 0');
          if (il !== 0 && il !== 1) return fail('damaged', 'interlace method is ' + il + ', must be 0 or 1');
          ihdr = { width: w, height: h, bitDepth: bd, colorType: ct, interlace: il };
          detail.width = w; detail.height = h; detail.bitDepth = bd; detail.colorType = ct; detail.interlace = il;
        } else if (type === 'PLTE') {
          if (sawPLTE) return fail('damaged', 'more than one PLTE');
          if (idatParts.length) return fail('damaged', 'PLTE appears after IDAT');
          if (len === 0 || len % 3 !== 0) return fail('damaged', 'PLTE length ' + len + ' is not a positive multiple of 3');
          if (len / 3 > 256) return fail('damaged', 'PLTE has ' + (len / 3) + ' entries, over the 256 limit');
          sawPLTE = true;
          detail.paletteEntries = len / 3;
        } else if (type === 'acTL') {
          if (acTL) return fail('damaged', 'more than one acTL chunk');
          if (idatParts.length) return fail('damaged', 'acTL appears after IDAT');
          if (len !== 8) return fail('damaged', 'acTL length is ' + len + ', expected 8');
          var declaredFrames = rd4(dataOff);
          if (declaredFrames === 0) return fail('damaged', 'acTL declares 0 animation frames');
          if (declaredFrames > MAX_APNG_FRAMES) return fail('unsupported', 'animation declares ' + declaredFrames + ' frames, over the ' + MAX_APNG_FRAMES + ' cap');
          acTL = { numFrames: declaredFrames, numPlays: rd4(dataOff + 4) };
        } else if (type === 'fcTL') {
          if (!acTL) return fail('damaged', 'fcTL appears with no acTL chunk');
          if (len !== 26) return fail('damaged', 'fcTL length is ' + len + ', expected 26');
          var idx = frames.length;
          if (idx >= MAX_APNG_FRAMES) return fail('unsupported', 'more than ' + MAX_APNG_FRAMES + ' animation frames');
          var fw = rd4(dataOff + 4), fh = rd4(dataOff + 8);
          var fx = rd4(dataOff + 12), fy = rd4(dataOff + 16);
          var fdispose = bytes[dataOff + 24], fblend = bytes[dataOff + 25];
          if (fw === 0 || fh === 0) return fail('damaged', 'animation frame ' + idx + ' declares a zero dimension (' + fw + 'x' + fh + ')');
          if (fw > MAX_DIM || fh > MAX_DIM) return fail('unsupported', 'animation frame ' + idx + ' dimensions ' + fw + 'x' + fh + ' exceed the ' + MAX_DIM + 'px cap');
          if (fx + fw > ihdr.width || fy + fh > ihdr.height) {
            return fail('damaged', 'animation frame ' + idx + ' rectangle ' + fw + 'x' + fh + '+' + fx + '+' + fy +
              ' is outside the ' + ihdr.width + 'x' + ihdr.height + ' canvas');
          }
          if (fdispose > 2) return fail('damaged', 'animation frame ' + idx + ' dispose_op is ' + fdispose + ', must be 0..2');
          if (fblend > 1) return fail('damaged', 'animation frame ' + idx + ' blend_op is ' + fblend + ', must be 0..1');
          // An fcTL that arrives before the first IDAT makes the IDAT frame 0 of the animation.
          var ownsIdat = idx === 0 && idatParts.length === 0;
          curFrame = {
            index: idx, width: fw, height: fh, x: fx, y: fy, dispose: fdispose, blend: fblend,
            inIdat: ownsIdat, parts: ownsIdat ? idatParts : []
          };
          frames.push(curFrame);
        } else if (type === 'fdAT') {
          if (!acTL) return fail('damaged', 'fdAT appears with no acTL chunk');
          if (!idatParts.length) return fail('damaged', 'fdAT appears before IDAT');
          if (!curFrame || curFrame.inIdat) return fail('damaged', 'fdAT chunk belongs to no animation frame: no fcTL precedes it');
          if (len < 5) return fail('damaged', 'fdAT length is ' + len + ', needs at least 5 (sequence number plus data)');
          curFrame.parts.push({ off: dataOff + 4, len: len - 4 });
        } else if (type === 'IDAT') {
          if (idatClosed) return fail('damaged', 'IDAT chunks are not consecutive');
          idatParts.push({ off: dataOff, len: len });
          idatBytes += len;
        } else if (type === 'IEND') {
          if (len !== 0) return fail('damaged', 'IEND length is ' + len + ', must be 0');
          sawIEND = true;
          iendOffset = off;
          off = crcOff + 4;
          break;
        } else if (!KNOWN_CRITICAL[type] && (bytes[typeOff] & 0x20) === 0) {
          return fail('unsupported', 'unknown critical chunk ' + type + ' cannot be content-checked');
        }
        off = crcOff + 4;
      }

      detail.chunks = names.length;
      detail.chunkTypes = names.slice(0, 12);
      if (!ihdr) return fail('damaged', 'no IHDR chunk');
      if (!idatParts.length) return fail('damaged', 'no IDAT chunk');
      if (!sawIEND) return fail('damaged', 'no IEND chunk');
      if (iendOffset + 12 !== bytes.length) return fail('damaged', (bytes.length - iendOffset - 12) + ' bytes follow IEND');
      if (ihdr.colorType === 3 && !sawPLTE) return fail('damaged', 'palette image with no PLTE chunk');

      var geo = rowPlan(ihdr.width, ihdr.height, ihdr.bitDepth, ihdr.colorType, ihdr.interlace);
      if (geo.total > MAX_RAW) return fail('unsupported', 'decompressed size ' + geo.total + ' exceeds the ' + MAX_RAW + ' byte cap');
      detail.expectedRawBytes = geo.total;
      detail.scanlines = geo.scanlines;
      detail.idatBytes = idatBytes;

      // One streaming pass over one zlib stream. Nothing image-sized is allocated: the
      // inflater reads the caller's buffer through a fixed window and hands output to a
      // sink that keeps a running byte count, a running adler32 and each row's filter byte
      // at its computed offset. Animation frames are verified one after another this way.
      function verifyStream(parts, g, label) {
        var prefix = label === 'IDAT' ? '' : label + ': ';
        var passes = g.passes;
        var pIdx = 0, rIdx = 0, nextStart = 0, rowNo = 0;
        var badRow = -1, badValue = -1;
        var filterCounts = [0, 0, 0, 0, 0];
        var ad = new Adler();
        var totalOut = 0;
        var declared = 0;
        for (var pi = 0; pi < parts.length; pi++) declared += parts[pi].len;

        function nextRowStart() {
          while (pIdx < passes.length && rIdx >= passes[pIdx].count) { pIdx++; rIdx = 0; }
          if (pIdx >= passes.length) return -1;
          var s = nextStart;
          nextStart += passes[pIdx].stride + 1;
          rIdx++;
          return s;
        }
        var pending = nextRowStart();
        function sink(buf, bufOff, n, absBase) {
          totalOut += n;
          ad.update(buf, bufOff, bufOff + n);
          var stop = absBase + n;
          while (pending >= 0 && pending < stop) {
            var v = buf[bufOff + (pending - absBase)];
            if (v > 4) { if (badRow < 0) { badRow = rowNo; badValue = v; } }
            else filterCounts[v]++;
            rowNo++;
            pending = nextRowStart();
          }
        }

        var infl;
        try {
          infl = inflateZlibStream(bytes, parts, g.total, sink);
        } catch (e) {
          if (e instanceof InflateError) return { ok: false, reason: 'damaged', message: label + ' does not inflate: ' + e.message };
          if (e instanceof RangeError) return { ok: false, reason: 'unsupported', message: 'could not allocate the inflate buffers: ' + e.message };
          throw e;
        }
        var remaining = declared - infl.consumed;
        if (remaining !== 4) {
          return { ok: false, reason: 'damaged', message: label + ' does not inflate: zlib stream has ' +
            (remaining < 4 ? 'a truncated' : 'bytes left over after its') + ' adler32 trailer' };
        }
        var src = infl.src;
        var t0 = src.byteAt(declared - 4), t1 = src.byteAt(declared - 3), t2 = src.byteAt(declared - 2), t3 = src.byteAt(declared - 1);
        var want = ((t0 << 24) | (t1 << 16) | (t2 << 8) | t3) >>> 0;
        if (ad.digest() !== want) {
          return { ok: false, reason: 'damaged', message: label + ' does not inflate: adler32 of the inflated data does not match the trailer' };
        }
        if (totalOut !== g.total) {
          return { ok: false, reason: 'damaged', message: prefix + 'inflated ' + totalOut + ' bytes, the geometry demands exactly ' + g.total };
        }
        if (badRow >= 0) {
          return { ok: false, reason: 'damaged', message: prefix + 'scanline ' + badRow + ' has filter type ' + badValue + ', must be 0..4' };
        }
        return { ok: true, totalOut: totalOut, filterCounts: filterCounts };
      }

      // ---- the default image: the IDAT stream ----
      var idatFrame = null;
      for (var fj = 0; fj < frames.length; fj++) if (frames[fj].inIdat) { idatFrame = frames[fj]; break; }
      var idatGeo = geo;
      if (idatFrame) {
        // frame 0 of the animation is the IDAT, so its fcTL geometry is what that stream must satisfy
        idatGeo = rowPlan(idatFrame.width, idatFrame.height, ihdr.bitDepth, ihdr.colorType, ihdr.interlace);
        if (idatGeo.total > MAX_RAW) return fail('unsupported', 'decompressed size ' + idatGeo.total + ' exceeds the ' + MAX_RAW + ' byte cap');
        detail.expectedRawBytes = idatGeo.total;
        detail.scanlines = idatGeo.scanlines;
      }
      var idatRes = verifyStream(idatParts, idatGeo, 'IDAT');
      if (!idatRes.ok) return fail(idatRes.reason, idatRes.message);
      detail.inflatedBytes = idatRes.totalOut;
      detail.filterHistogram = idatRes.filterCounts;

      // ---- every animation frame carried in fdAT chunks ----
      if (acTL) {
        if (frames.length !== acTL.numFrames) {
          return fail('damaged', 'acTL declares ' + acTL.numFrames + ' animation frames but the file carries ' +
            frames.length + ' fcTL chunks');
        }
        var framesVerified = 0, framesRaw = 0;
        for (var fk = 0; fk < frames.length; fk++) {
          var fr = frames[fk];
          if (fr.inIdat) { framesVerified++; framesRaw += idatGeo.total; continue; }
          if (!fr.parts.length) return fail('damaged', 'animation frame ' + fr.index + ' has an fcTL but no fdAT data');
          var fgeo = rowPlan(fr.width, fr.height, ihdr.bitDepth, ihdr.colorType, ihdr.interlace);
          if (fgeo.total > MAX_RAW) {
            return fail('unsupported', 'animation frame ' + fr.index + ' needs ' + fgeo.total + ' bytes, over the ' + MAX_RAW + ' cap');
          }
          var fres = verifyStream(fr.parts, fgeo, 'animation frame ' + fr.index);
          if (!fres.ok) return fail(fres.reason, fres.message);
          framesVerified++;
          framesRaw += fgeo.total;
        }
        detail.animation = {
          framesDeclared: acTL.numFrames,
          framesVerified: framesVerified,
          framesInFdat: frames.length - (idatFrame ? 1 : 0),
          rawBytesVerified: framesRaw
        };
      }
      return { ok: true, detail: detail };

    } catch (e) {
      return fail('damaged', 'validator stopped on unexpected input: ' + (e && e.message ? e.message : String(e)));
    }
  }

  /* ------------- optional cross-check with the platform inflater ------------- */

  function platformInflate(zlibBytes) {
    var bytes = asBytes(zlibBytes);
    if (!bytes) return Promise.reject(new Error('input is not a byte array'));
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      try {
        var zlib = require('zlib');
        var out = zlib.inflateSync(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        return Promise.resolve(new Uint8Array(out.buffer, out.byteOffset, out.byteLength));
      } catch (e) {
        return Promise.reject(e);
      }
    }
    if (typeof DecompressionStream === 'function') {
      var ds = new DecompressionStream('deflate');
      var writer = ds.writable.getWriter();
      writer.write(bytes).catch(function () {});
      writer.close().catch(function () {});
      var reader = ds.readable.getReader();
      var parts = [];
      var total = 0;
      return (function pump() {
        return reader.read().then(function (res) {
          if (res.done) {
            var all = new Uint8Array(total), at = 0;
            for (var i = 0; i < parts.length; i++) { all.set(parts[i], at); at += parts[i].length; }
            return all;
          }
          parts.push(res.value); total += res.value.length;
          return pump();
        });
      })();
    }
    return Promise.reject(new Error('no platform inflater available'));
  }

  // Collecting inflate with this file's own implementation, for parity checks.
  // validate() itself never builds the whole image; this helper does, on purpose.
  function ownInflate(zlibBytes, hint) {
    var bytes = asBytes(zlibBytes);
    if (!bytes) return { ok: false, error: 'input is not a byte array' };
    var parts = [{ off: 0, len: bytes.length }];
    var expected = hint || 0;
    var probe = 0;
    for (;;) {
      var blocks = [];
      var total = 0;
      try {
        inflateZlibStream(bytes, parts, expected, function (buf, off, n) {
          blocks.push(buf.slice(off, off + n));
          total += n;
        });
        var out = new Uint8Array(total), at = 0;
        for (var i = 0; i < blocks.length; i++) { out.set(blocks[i], at); at += blocks[i].length; }
        return { ok: true, data: out, length: total };
      } catch (e) {
        if (e instanceof InflateError && /longer than the geometry/.test(e.message) && probe < 30) {
          expected = expected ? expected * 2 : (1 << 20);
          probe++;
          continue;
        }
        return { ok: false, error: e.message };
      }
    }
  }

  return {
    validate: validate,
    ownInflate: ownInflate,
    platformInflate: platformInflate,
    crc32: crc32,
    adler32: adler32,
    geometry: geometry,
    LIMITS: { MAX_DIM: MAX_DIM, MAX_PIXELS: MAX_PIXELS, MAX_RAW: MAX_RAW, MAX_APNG_FRAMES: MAX_APNG_FRAMES, IN_WINDOW: IN_WINDOW, OUT_CAP: OUT_CAP }
  };
})();

/* ---------- GIF content validation ----------
   The structural walk above only proves the block framing; it cannot see a broken
   LZW stream or a missing trailer. This decodes every frame's LZW codes and
   checks the pixel count against the frame geometry, the clear code, and that
   0x3B is the last byte of the file. A frame that produces exactly its declared
   pixel count is accepted even when the end-of-information code never arrives,
   which is what Pillow and ImageMagick emit.
   Embedded verbatim from gif-validate.js
   (sha256 ccf608bd656e7760d055adf96e85d8191ed501297d0efa104f866a11d0fef636).
   The module body is byte-identical to the source; only the UMD wrapper was
   replaced by the IIFE below. */
const gifContentValidate=(function(){
  'use strict';

  var MAX_PIXELS = 134217728;   // total across all frames
  var MAX_FRAMES = 20000;
  var MAX_SUBBLOCK_BYTES = 268435456;
  var MAX_TABLE = 4096;

  function fail(reason, detail) { return { ok: false, reason: reason, detail: detail }; }

  function asBytes(input) {
    if (input && typeof input === 'object') {
      if (Object.prototype.toString.call(input) === '[object Uint8Array]') return input;
      if (typeof ArrayBuffer !== 'undefined' && input instanceof ArrayBuffer) return new Uint8Array(input);
      if (input.buffer && typeof input.byteLength === 'number' && typeof input.byteOffset === 'number') {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      }
    }
    return null;
  }

  function LzwError(msg) { this.message = msg; }
  LzwError.prototype = Object.create(Error.prototype);

  // Opt-in debug hook: keeps the decoded pixel indices of the last validate() call
  // so a test can compare them against an independent decoder. Off by default, so
  // the hot path allocates nothing beyond the code stream.
  var debugOn = false;
  var debugFrames = null;
  function setDebug(on) { debugOn = !!on; debugFrames = debugOn ? [] : null; }

  // Decode one frame's LZW data. Returns {pixels, trailingBytes, codesRead}.
  function lzwDecode(data, minCodeSize, expectedPixels, pixelsOut) {
    var clear = 1 << minCodeSize;
    var eoi = clear + 1;
    var prefix = new Int32Array(MAX_TABLE);
    var suffix = new Uint8Array(MAX_TABLE);
    var firstChar = new Uint8Array(MAX_TABLE);
    var strLen = new Int32Array(MAX_TABLE);
    var i;
    for (i = 0; i < clear && i < MAX_TABLE; i++) { suffix[i] = i; firstChar[i] = i; strLen[i] = 1; }

    var codeSize = minCodeSize + 1;
    var next = eoi + 1;
    var prev = -1;
    var produced = 0;
    var codesRead = 0;
    var sawClear = false;
    var sawEOI = false;
    var totalBits = data.length * 8;
    var bitPos = 0;
    var started = false;

    function readCode() {
      var v = 0;
      var b = bitPos >> 3;
      var shift = bitPos & 7;
      var need = codeSize;
      var got = 0;
      while (got < need) {
        var byte = data[b + (got + shift >> 3)];
        if (byte === undefined) throw new LzwError('code runs past the end of the data');
        v |= (byte >> ((got + shift) & 7)) << got;
        got += 8 - ((got + shift) & 7);
      }
      bitPos += need;
      return v & ((1 << need) - 1);
    }

    while (bitPos + codeSize <= totalBits) {
      var code = readCode();
      codesRead++;
      if (code === clear) {
        codeSize = minCodeSize + 1;
        next = eoi + 1;
        prev = -1;
        started = false;
        sawClear = true;
        continue;
      }
      if (code === eoi) { sawEOI = true; break; }
      if (!sawClear) throw new LzwError('data stream does not begin with a clear code');
      if (!started) {
        if (code >= clear) throw new LzwError('first code after clear is not a colour index');
        if (pixelsOut) pixelsOut[produced] = code;
        produced += 1;
        if (produced > expectedPixels) throw new LzwError('frame data exceeds its declared pixel count');
        prev = code;
        started = true;
        continue;
      }
      var addLen, addFirst;
      var emitCode = -1;
      if (code < next) {
        addLen = strLen[code];
        addFirst = firstChar[code];
        emitCode = code;
      } else if (code === next) {
        addLen = strLen[prev] + 1;
        addFirst = firstChar[prev];
        emitCode = prev;
      } else {
        throw new LzwError('code ' + code + ' is outside the table (next free entry is ' + next + ')');
      }
      produced += addLen;
      if (produced > expectedPixels) throw new LzwError('frame data exceeds its declared pixel count (' + expectedPixels + ')');
      if (pixelsOut) {
        var at = produced - addLen;
        if (code === next) pixelsOut[produced - 1] = firstChar[prev];
        var k = emitCode;
        while (k >= clear) { pixelsOut[at + strLen[k] - 1] = suffix[k]; k = prefix[k]; }
        pixelsOut[at] = k;
      }
      if (next < MAX_TABLE) {
        prefix[next] = prev;
        suffix[next] = addFirst;
        firstChar[next] = firstChar[prev];
        strLen[next] = strLen[prev] + 1;
        next++;
        if (next === (1 << codeSize) && codeSize < 12) codeSize++;
      }
      prev = code;
    }

    if (!isFinite(produced)) throw new LzwError('pixel count became undefined while decoding');
    // A frame that produced exactly its declared pixel count is complete, whether or not the
    // end-of-information code arrived: browsers, Pillow and ImageMagick all stop at the pixel
    // count and render such a file correctly, so refusing it would refuse a displayable image.
    // A frame that is short on pixels is still refused, and says why.
    if (produced !== expectedPixels) {
      if (!sawEOI) {
        throw new LzwError('frame data ran out after ' + produced + ' of ' + expectedPixels +
          ' pixels with no end-of-information code');
      }
      throw new LzwError('decoded ' + produced + ' pixels, frame geometry demands exactly ' + expectedPixels);
    }
    var usedBytes = Math.ceil(bitPos / 8);
    return { pixels: produced, trailingBytes: data.length - usedBytes, codesRead: codesRead };
  }

  function validate(input) {
    var detail = { frames: 0 };
    if (debugOn) debugFrames = [];
    try {
      var bytes = asBytes(input);
      if (!bytes) return fail('unsupported', 'input is not a byte array');
      if (bytes.length === 0) return fail('not-gif', 'empty input');
      if (bytes.length < 6) {
        var head = '';
        for (var h = 0; h < bytes.length; h++) head += String.fromCharCode(bytes[h]);
        if (!'GIF'.startsWith(head)) return fail('not-gif', 'starts with ' + JSON.stringify(head) + ', not "GIF"');
        return fail('damaged', 'file ends inside the 6-byte header');
      }
      var sig = String.fromCharCode(bytes[0], bytes[1], bytes[2]);
      var ver = String.fromCharCode(bytes[3], bytes[4], bytes[5]);
      if (sig !== 'GIF') return fail('not-gif', 'signature is ' + JSON.stringify(sig + ver) + ', not GIF');
      if (ver !== '87a' && ver !== '89a') return fail('damaged', 'GIF version tag is ' + JSON.stringify(ver) + ', must be 87a or 89a');
      detail.version = ver;

      var off = 6;
      if (off + 7 > bytes.length) return fail('damaged', 'file ends inside the logical screen descriptor');
      var screenW = bytes[off] | (bytes[off + 1] << 8);
      var screenH = bytes[off + 2] | (bytes[off + 3] << 8);
      var packed = bytes[off + 4];
      var bgIndex = bytes[off + 5];
      off += 7;
      if (screenW === 0 || screenH === 0) return fail('damaged', 'logical screen is ' + screenW + 'x' + screenH);
      detail.width = screenW;
      detail.height = screenH;

      var gctSize = 0;
      if (packed & 0x80) {
        gctSize = 1 << ((packed & 0x07) + 1);
        detail.globalColorTable = gctSize;
        if (off + gctSize * 3 > bytes.length) return fail('damaged', 'file ends inside the global colour table');
        if (bgIndex >= gctSize) detail.note = 'background index ' + bgIndex + ' is outside the global colour table';
        off += gctSize * 3;
      }

      var totalPixels = 0;
      var interlacedFrames = 0;
      var lctFrames = 0;
      var transparentFrames = 0;
      var gceSeen = 0;
      var frames = [];
      var sawTrailer = false;

      while (off < bytes.length) {
        var marker = bytes[off];
        if (marker === 0x3b) {
          sawTrailer = true;
          off++;
          break;
        }
        if (marker === 0x21) {
          if (off + 1 >= bytes.length) return fail('damaged', 'file ends inside an extension block header');
          var label = bytes[off + 1];
          off += 2;
          if (label === 0xf9) {
            gceSeen++;
            if (off >= bytes.length) return fail('damaged', 'file ends inside a graphic control extension');
            var blockSize = bytes[off];
            if (blockSize !== 4) return fail('damaged', 'graphic control extension block size is ' + blockSize + ', must be 4');
            if (off + 1 + blockSize > bytes.length) return fail('damaged', 'graphic control extension is truncated');
            if (bytes[off + 1] & 0x01) transparentFrames++;
            off += 1 + blockSize;
            if (off >= bytes.length || bytes[off] !== 0) return fail('damaged', 'graphic control extension is not terminated by a 0 byte');
            off += 1;
          } else {
            // Plain text, comment, application: walk the sub-block chain.
            for (;;) {
              if (off >= bytes.length) return fail('damaged', 'extension sub-block chain runs past the end of the file');
              var sz = bytes[off++];
              if (sz === 0) break;
              if (off + sz > bytes.length) return fail('damaged', 'extension sub-block of ' + sz + ' bytes is truncated');
              off += sz;
            }
          }
          continue;
        }
        if (marker === 0x2c) {
          if (frames.length >= MAX_FRAMES) return fail('unsupported', 'more than ' + MAX_FRAMES + ' frames');
          if (off + 10 > bytes.length) return fail('damaged', 'file ends inside an image descriptor');
          var left = bytes[off + 1] | (bytes[off + 2] << 8);
          var top = bytes[off + 3] | (bytes[off + 4] << 8);
          var fw = bytes[off + 5] | (bytes[off + 6] << 8);
          var fh = bytes[off + 7] | (bytes[off + 8] << 8);
          var fpacked = bytes[off + 9];
          off += 10;
          if (fw === 0 || fh === 0) return fail('damaged', 'frame ' + frames.length + ' declares ' + fw + 'x' + fh);
          var interlace = (fpacked & 0x40) ? 1 : 0;
          if (interlace) interlacedFrames++;
          if (fpacked & 0x80) {
            lctFrames++;
            var lctSize = 1 << ((fpacked & 0x07) + 1);
            if (off + lctSize * 3 > bytes.length) return fail('damaged', 'file ends inside frame ' + frames.length + ' local colour table');
            off += lctSize * 3;
          }
          if (off >= bytes.length) return fail('damaged', 'file ends before frame ' + frames.length + ' LZW minimum code size');
          var minCode = bytes[off++];
          if (minCode < 1 || minCode > 8) return fail('damaged', 'frame ' + frames.length + ' LZW minimum code size is ' + minCode + ', outside the 1..8 the format can describe');
          var chunks = [];
          var dataLen = 0;
          for (;;) {
            if (off >= bytes.length) return fail('damaged', 'frame ' + frames.length + ' data sub-blocks run past the end of the file');
            var len = bytes[off++];
            if (len === 0) break;
            if (off + len > bytes.length) {
              return fail('damaged', 'frame ' + frames.length + ' data sub-block of ' + len + ' bytes is truncated');
            }
            chunks.push({ off: off, len: len });
            dataLen += len;
            off += len;
            if (dataLen > MAX_SUBBLOCK_BYTES) return fail('unsupported', 'frame ' + frames.length + ' carries over ' + MAX_SUBBLOCK_BYTES + ' bytes of data');
          }
          var data = new Uint8Array(dataLen);
          var at = 0;
          for (var c = 0; c < chunks.length; c++) {
            data.set(bytes.subarray(chunks[c].off, chunks[c].off + chunks[c].len), at);
            at += chunks[c].len;
          }
          var pixels = fw * fh;
          totalPixels += pixels;
          if (totalPixels > MAX_PIXELS) return fail('unsupported', 'frames total over ' + MAX_PIXELS + ' pixels');
          var res;
          var pix = debugOn ? new Uint8Array(pixels) : null;
          try {
            res = lzwDecode(data, minCode, pixels, pix);
          } catch (e) {
            if (e instanceof LzwError) return fail('damaged', 'frame ' + frames.length + ' (' + fw + 'x' + fh + ', ' + dataLen + ' data bytes): ' + e.message);
            throw e;
          }
          if (debugOn) debugFrames.push({ index: frames.length, width: fw, height: fh, pixels: pix, minCode: minCode });
          frames.push({
            index: frames.length, width: fw, height: fh, left: left, top: top,
            interlaced: !!interlace, localColorTable: !!(fpacked & 0x80),
            minCodeSize: minCode, dataBytes: dataLen, pixels: res.pixels,
            trailingBytes: res.trailingBytes
          });
          continue;
        }
        return fail('damaged', 'unexpected block marker 0x' + marker.toString(16) + ' at offset ' + off);
      }

      if (!sawTrailer) return fail('damaged', 'no 0x3B trailer');
      if (off !== bytes.length) return fail('damaged', (bytes.length - off) + ' bytes follow the 0x3B trailer');
      if (frames.length === 0) return fail('damaged', 'no image frames');

      detail.frames = frames.length;
      detail.pixels = totalPixels;
      detail.interlacedFrames = interlacedFrames;
      detail.localColorTableFrames = lctFrames;
      detail.transparentFrames = transparentFrames;
      detail.graphicControlExtensions = gceSeen;
      detail.trailingBytesAfterEOI = frames.reduce(function (a, f) { return a + f.trailingBytes; }, 0);
      detail.bytes = bytes.length;
      return { ok: true, detail: detail };
    } catch (e) {
      return fail('damaged', 'validator stopped on unexpected input: ' + (e && e.message ? e.message : String(e)));
    }
  }

  function debugFramePixels(index) {
    if (!debugFrames || !debugFrames[index]) return null;
    return debugFrames[index];
  }

  return { validate: validate, setDebug: setDebug, debugFramePixels: debugFramePixels, LIMITS: { MAX_PIXELS: MAX_PIXELS, MAX_FRAMES: MAX_FRAMES } };
})();

function mediaPayloadState(m){
  if(!m||typeof m.data!=='string'||!m.data)return 'missing';
  let bin;try{bin=atob(m.data);}catch(e){return 'damaged';}
  const n=bin.length,at=(i)=>bin.charCodeAt(i),part=(a,z)=>bin.slice(a,z);
  const kind=m.kind;
  if(kind==='image'){
    if(n<64)return 'damaged';
    if(at(0)===0xFF&&at(1)===0xD8&&at(2)===0xFF){
      if(!imgComplete(bin))return 'damaged';
      /* only payloads whose magic says JPEG reach the content walk */
      return contentState(jpegContentValidate.validate,binToBytes(bin),'damaged');
    }
    if(at(0)===0x89&&at(1)===0x50&&at(2)===0x4E&&at(3)===0x47){
      if(!imgComplete(bin))return 'damaged';
      return contentState(pngContentValidate.validate,binToBytes(bin),'damaged');
    }
    if(at(0)===0x47&&at(1)===0x49&&at(2)===0x46){
      if(!imgComplete(bin))return 'damaged';
      return contentState(gifContentValidate.validate,binToBytes(bin),'damaged');
    }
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
  const raw={ideas:d.ideas,cats:d.cats,audit:d.audit,media:[],blobs:[]},badm=[],missm=[],unvm=[];
  for(const m of d.media){const st=mediaPayloadState(m);if(st){(st==='missing'?missm:st==='unverified'?unvm:badm).push(m);continue;}let bytes;try{bytes=unb64(m.data);}catch(e){badm.push(m);continue;}const mm=Object.assign({},m);delete mm.data;raw.media.push(mm);raw.blobs.push({id:m.id,blob:new Blob([bytes],{type:m.mime||'application/octet-stream'})});}
  const mlabel=m=>(m&&(m.name||m.kind)||'مرفق')+' ['+((m&&m.id)||'')+']',mlist=a=>a.slice(0,5).map(mlabel).join('، ')+(a.length>5?' وغيرها':'');
  if(missm.length)return toast('الاستيراد اتوقف (AFKARI): '+missm.length+' مرفق في النسخة من غير بيانات. السجل: '+mlist(missm)+'. مفيش أي حاجة اتغيرت.');
  if(badm.length)return toast('الاستيراد اتوقف (AFKARI): '+badm.length+' مرفق في النسخة تالف. السجل: '+mlist(badm)+'. مفيش أي حاجة اتغيرت.');
  if(unvm.length)return toast('الاستيراد اتوقف (AFKARI): '+unvm.length+' مرفق في النسخة مش ممكن التحقق منه. السجل: '+mlist(unvm)+'. مفيش أي حاجة اتغيرت.');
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
