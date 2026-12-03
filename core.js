/* AFKARI core: pure idea-management logic (no DOM). */
(function(root){
const AC={};
AC.CATS=[{id:'c-biz',name:'أعمال ومشروعات'},{id:'c-opp',name:'فرص تجارية'},{id:'c-mkt',name:'تسويق وإبداع'},{id:'c-self',name:'تطوير شخصي'},
  {id:'c-sol',name:'حلول ومشكلات'},{id:'c-learn',name:'تعلم ومعرفة'},{id:'c-future',name:'أفكار مستقبلية'},{id:'c-life',name:'أمور شخصية'}];
AC.STATUS={new:'جديدة',study:'قيد الدراسة',dev:'قيد التطوير',project:'تحولت إلى مشروع',later:'مؤجلة',done:'منفذة',dropped:'مرفوضة'};
AC.ACTIONS={rotini:'مهمة في ROTINI',project:'مشروع جديد',study:'فرصة قيد الدراسة',later:'ملاحظة مؤجلة'};
AC.DEV=[['problem','المشكلة التي تحلها'],['goal','الهدف'],['value','القيمة المتوقعة'],['audience','الفئة المستهدفة'],['reqs','المتطلبات'],['cost','التكلفة التقديرية (اختياري)'],['risks','المخاطر'],['next','الخطوة التالية']];
AC.pad=n=>String(n).padStart(2,'0');
AC.dk=ts=>{const d=new Date(ts);return d.getFullYear()+'-'+AC.pad(d.getMonth()+1)+'-'+AC.pad(d.getDate());};
/* Arabic-aware normalisation for search */
AC.norm=function(s){
  return String(s==null?'':s).toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g,'')
    .replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
    .replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g,' ').trim();
};
AC.catName=(cats,id)=>{const c=AC.CATS.concat(cats||[]).find(x=>x.id===id);return c?c.name:'';};
AC.allCats=cats=>AC.CATS.concat(cats||[]);
AC.ideaText=function(i,cats,media){
  const p=[i.title,i.text,i.think,AC.catName(cats,i.cat),AC.STATUS[i.status]];
  AC.DEV.forEach(d=>p.push(i.dev&&i.dev[d[0]]));
  (i.links||[]).forEach(l=>{p.push(l.url);p.push(l.label);});
  (media||[]).forEach(m=>{if(m.ideaId===i.id){p.push(m.name);p.push(m.note);}});
  return AC.norm(p.filter(Boolean).join(' \n '));
};
/* filter: {q,cat,status,fav,archived:'no'|'only'|'all',from,to} */
AC.filter=function(ideas,cats,media,f){
  f=f||{};const q=AC.norm(f.q||''),terms=q?q.split(' '):[];
  return ideas.filter(i=>{
    if(f.archived==='only'){if(!i.archived)return false;}else if(f.archived!=='all'&&i.archived)return false;
    if(f.cat&&i.cat!==f.cat)return false;
    if(f.status&&i.status!==f.status)return false;
    if(f.fav&&!i.fav)return false;
    if(f.opp&&!AC.isOpp(i))return false;
    const d=AC.dk(i.created);
    if(f.from&&d<f.from)return false;
    if(f.to&&d>f.to)return false;
    if(terms.length){const t=AC.ideaText(i,cats,media);if(!terms.every(w=>t.includes(w)))return false;}
    return true;
  }).sort((a,b)=>b.created-a.created);
};
AC.isOpp=i=>i.cat==='c-opp'||!!i.opp;
AC.dashboard=function(ideas){
  const L=ideas.filter(i=>!i.archived);
  return {total:L.length,fresh:L.filter(i=>i.status==='new').length,study:L.filter(i=>i.status==='study').length,
    opp:L.filter(AC.isOpp).length,project:L.filter(i=>i.status==='project').length,later:L.filter(i=>i.status==='later').length,
    archived:ideas.length-L.length,recent:L.slice().sort((a,b)=>b.created-a.created).slice(0,5)};
};
/* idea -> action: ready-to-paste text (no live link with other apps) */
AC.actionText=function(kind,i,cats){
  const dv=i.dev||{},lines=[];
  const title=i.title||String(i.text||'').split('\n')[0].slice(0,80)||'فكرة بدون عنوان';
  const head={rotini:'مهمة جديدة (من أفكاري)',project:'مشروع جديد (من أفكاري)',study:'فرصة قيد الدراسة (من أفكاري)',later:'ملاحظة مؤجلة (من أفكاري)'}[kind];
  lines.push(head,'العنوان: '+title);
  if(i.text)lines.push('الوصف: '+i.text);
  const cn=AC.catName(cats,i.cat);if(cn)lines.push('التصنيف: '+cn);
  AC.DEV.forEach(d=>{if(dv[d[0]])lines.push(d[1]+': '+dv[d[0]]);});
  if(i.links&&i.links.length)lines.push('روابط: '+i.links.map(l=>l.url).join(' , '));
  lines.push('تاريخ تسجيل الفكرة: '+AC.dk(i.created));
  return lines.join('\n');
};
AC.title=i=>i.title||String(i.text||'').split('\n')[0].slice(0,70)||'فكرة بدون عنوان';
AC.LISTS=['ideas','cats','audit'];
AC.validate=function(d){
  if(!d||d.app!=='AFKARI'||!d.data)return 'ملف غير صالح';
  const x=d.data;
  for(const k of ['ideas','cats','audit','media'])if(!Array.isArray(x[k]))return 'ملف ناقص: '+k;
  for(const k of ['ideas','cats','audit','media'])if(x[k].some(o=>!o||typeof o.id!=='string'))return 'سجل بدون معرف: '+k;
  const cid=new Set(AC.allCats(x.cats).map(c=>c.id)),iid=new Set(x.ideas.map(i=>i.id));
  if(x.cats.some(c=>!c.name))return 'تصنيف غير صالح';
  if(x.ideas.some(i=>!AC.STATUS[i.status]||(i.cat&&!cid.has(i.cat))||typeof i.created!=='number'))return 'فكرة غير صالحة';
  if(x.media.some(m=>!iid.has(m.ideaId)||!m.data||!['image','file','audio'].includes(m.kind)))return 'مرفق غير صالح';
  return null;
};
root.AC=AC;
})(typeof window!=='undefined'?window:globalThis);
if(typeof module!=='undefined')module.exports=AC;
