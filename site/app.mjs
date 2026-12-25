import {extra,rules} from './locales.mjs';
import {validateRelease,isManifestName} from './core/index.mjs';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const en=Object.fromEntries($$('[data-t]').map(el=>[el.dataset.t,el.textContent]));
Object.assign(en,extra.en);
const svg=id=>{const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),u=document.createElementNS(ns,'use');u.setAttribute('href','#'+id);s.setAttribute('aria-hidden','true');s.append(u);return s};
function node(tag,txt,cls){const el=document.createElement(tag);if(txt!=null)el.textContent=txt;if(cls)el.className=cls;return el}
function part(tag,children,cls){const el=node(tag,null,cls);el.append(...children);return el}
let lang='en';try{const saved=localStorage.getItem('releasedoctor-lang');if(['zh','ja'].includes(saved))lang=saved}catch{}
const fromLink=new URL(location.href).searchParams.get('lang');if(['en','zh','ja'].includes(fromLink))lang=fromLink;
let selection=[],report=null,ticket=0,jobs=false,step='',msg=null,offlineState='offlineWait',fixture=false;
const t=k=>(lang==='en'?en[k]:extra[lang][k])??en[k]??k;
const fmtSize=bytes=>bytes<1024?bytes+' B':bytes<1048576?(bytes/1024).toFixed(1)+' KiB':(bytes/1048576).toFixed(1)+' MiB';
function translate(){document.documentElement.lang=({en:'en',zh:'zh-CN',ja:'ja'})[lang];document.title=t('docTitle');$('meta[name=description]').content=t('meta');
 for(const el of $$('[data-t]'))el.textContent=t(el.dataset.t);
 for(const el of $$('[data-aria]'))el.setAttribute('aria-label',t(el.dataset.aria));$('#locale').setAttribute('aria-label',t('locale'));
 for(const el of $$('[data-lang]'))el.setAttribute('aria-pressed',String(el.dataset.lang===lang));
 $('#offline').textContent=t(offlineState);renderFiles();render();
}
function renderFiles(){const host=$('#file-status');host.replaceChildren();if(!selection.length)return;
 const d=node('details'),s=node('summary',(fixture?t('sample')+' · ':'')+t('filesSelected')+' ('+selection.length+')');d.append(s);
 const list=node('ul');for(const f of selection.slice(0,80))list.append(node('li',f.name+' · '+fmtSize(f.size)));if(selection.length>80)list.append(node('li','…'));d.append(list);host.append(d);
}
function announce(s){$('#live').textContent=s}
function setError(key,tail=''){msg={key,tail};jobs=false;step='';render();announce(t(key)+' '+tail)}
function render(){const host=$('#output');host.replaceChildren();$('#run').disabled=jobs;
 if(!report){const icon=svg(jobs?'lab':msg?'alert':'file'),box=part('div',[part('span',[icon],'empty-icon'),node('h4',jobs?t('checking'):msg?t('failed'):t('emptyTitle')),node('p',jobs?step:msg?t(msg.key)+' '+msg.tail:t('emptyText'))],'empty');host.append(box);return}
 const {ok,summary,issues,files}=report;
 const bar=part('div',[svg(ok?'tick':'alert'),part('div',[node('p',t('snapshot')+' / '+report.version),node('h4',t(ok?'passed':'failed'))])],'statusbox'+(ok?'':' bad'));host.append(bar);
 const metrics=node('div',null,'metrics');for(const [key,num] of [['errors',summary.errors],['warnings',summary.warnings],['checked',summary.checkedFiles]]) metrics.append(part('div',[node('b',String(num)),node('span',t(key))]));host.append(metrics);
 if(ok)host.append(node('p',t('successHint'),'hint'));
 const list=node('div',null,'issues');for(const issue of issues.slice(0,120)){const d=node('details',null,'issue '+(issue.severity==='warning'?'warn':'')),title=(lang!=='en'&&rules[issue.code]?.[lang==='zh'?0:1])||issue.message;
 const heading=node('summary',title);if(issue.file)heading.append(node('span',issue.file,'where'));d.append(heading,node('p',t('resultCode')+': '+issue.code));
 if(['SHA512_MISMATCH','SIZE_MISMATCH','LEGACY_MISMATCH'].includes(issue.code))d.append(node('p',t('fixDigest')));
 if(['TARGET_MISSING','EXPECTED_MISSING'].includes(issue.code))d.append(node('p',t('fixMissing')));
 if(lang!=='en')d.append(node('p',t('original')+': '+issue.message));list.append(d)}if(issues.length>120)list.append(node('p','… '+t('export'),'hint'));host.append(list);
 const inventory=node('details',null,'observed');inventory.append(node('summary',t('manifest')+' ('+files.length+')'));const ul=node('ul');for(const f of files.slice(0,80))ul.append(node('li',f.name+' · '+fmtSize(f.size)));if(files.length>80)ul.append(node('li','…'));inventory.append(ul);host.append(inventory);
 const btn=part('button',[svg('down'),node('span',t('export'))],'btn light export');btn.type='button';btn.id='export';btn.addEventListener('click',download);host.append(btn,node('p',t('exportsPrivacy'),'hint'));
}
function invalidate(){ticket++;jobs=false;report=null;step='';msg=null;render();announce('')}
function choose(files){invalidate();fixture=false;selection=[...files];renderFiles();if(selection.length>1000)setError('tooMany')}
function download(){if(!report)return;const a=node('a');const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));a.href=url;
 a.download='release-doctor-'+(report.version.replace(/[^a-zA-Z0-9.+-]/g,'_').slice(0,80)||'report')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
const hex=ab=>Array.from(new Uint8Array(ab),v=>v.toString(16).padStart(2,'0')).join('');
const b64=ab=>btoa(String.fromCharCode(...new Uint8Array(ab)));
const secure=()=>Boolean(globalThis.crypto?.subtle?.digest);
async function run(){const mine=++ticket;report=null;msg=null;jobs=true;step='';render();if(!selection.length)return setError('chooseFirst');if(selection.length>1000)return setError('tooMany');if(!secure())return setError('subtle');
 const selected=selection.slice(),version=$('#version').value.trim(),expected=$('#expected').value.split(/\r?\n/).filter(s=>s.trim().length>0);
 const oversize=selected.find(f=>f.size>256*1024*1024);if(oversize)return setError('tooLarge',oversize.name);
 const yamlHuge=selected.find(f=>isManifestName(f.name)&&f.size>1024*1024);if(yamlHuge)return setError('manifestLimit',yamlHuge.name);
 const files=[],manifests=[];try{for(const [i,f] of selected.entries()){if(mine!==ticket)return;step=t('reading')+' '+(i+1)+' / '+selected.length+' · '+f.name;render();const bytes=await f.arrayBuffer();if(mine!==ticket)return;
 const sha256=hex(await crypto.subtle.digest('SHA-256',bytes));if(mine!==ticket)return;
 const sha512=b64(await crypto.subtle.digest('SHA-512',bytes));if(mine!==ticket)return;
 files.push({name:f.name,size:f.size,sha256,sha512});if(isManifestName(f.name))manifests.push({name:f.name,content:new TextDecoder('utf-8',{fatal:true}).decode(bytes)})}
 const result=await validateRelease({version,expected,files,manifests});if(mine!==ticket)return;report=result;jobs=false;step='';render();announce(t(report.ok?'livePass':'liveFail'));
 }catch{if(mine===ticket)setError('couldNot')}}
async function demo(type){invalidate();const id=ticket;if(!secure())return setError('subtle');
 const name='Orbit-1.2.0-mac.zip',feed='latest-mac.yml',data='ReleaseDoctor fixture: release A\n',alt='ReleaseDoctor fixture: release B\n';
 try{const bytes=new TextEncoder().encode(data),hash=b64(await crypto.subtle.digest('SHA-512',bytes));if(id!==ticket)return;
 const yaml='version: 1.2.0\nfiles:\n  - url: '+name+'\n    sha512: '+hash+'\n    size: '+bytes.length+'\npath: '+name+'\nsha512: '+hash+'\n';
 selection=[new File([type==='pass'?data:alt],name),new File([yaml],feed)];fixture=true;$('#files').value='';$('#version').value='1.2.0';$('#expected').value=[name,feed,...(type==='fail'?['Orbit-1.2.0.dmg']:[])].join('\n');renderFiles();await run();
 }catch{if(id===ticket)setError('couldNot')}}
for(const btn of $$('[data-lang]'))btn.addEventListener('click',()=>{lang=btn.dataset.lang;try{localStorage.setItem('releasedoctor-lang',lang)}catch{}translate()});
for(const btn of $$('[data-demo]'))btn.addEventListener('click',()=>{demo(btn.dataset.demo)});
$('#hero-demo').addEventListener('click',()=>{location.hash='check';const follow=matchMedia('(max-width:680px)').matches;demo('fail').then(()=>{if(follow && report)$('#report-title').scrollIntoView({block:'start'})})});
$('#form').addEventListener('submit',e=>{e.preventDefault();run().then(()=>{if(matchMedia('(max-width:680px)').matches && (report||msg))$('#report-title').scrollIntoView({block:'start'})})});
$('#files').addEventListener('change',e=>choose(e.target.files));
for(const id of ['version','expected'])$('#'+id).addEventListener('input',invalidate);
$('#reset').addEventListener('click',()=>{selection=[];fixture=false;HTMLFormElement.prototype.reset.call($('#form'));invalidate();renderFiles()});
const drop=$('#drop');for(const evt of ['dragover','dragenter'])drop.addEventListener(evt,e=>{e.preventDefault();drop.classList.add('over')});for(const evt of ['dragleave','drop'])drop.addEventListener(evt,e=>{e.preventDefault();drop.classList.remove('over');if(evt==='drop'){choose(e.dataTransfer.files);$('#files').value=''}});
window.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()});window.addEventListener('drop',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()});
function openGuide(){if(location.hash==='#usage')$('#usage').open=true}openGuide();window.addEventListener('hashchange',openGuide);
translate();
function off(key){offlineState=key;$('#offline').textContent=t(key)}
if('serviceWorker' in navigator && isSecureContext){
 navigator.serviceWorker.register('./sw.js').then(async reg=>{
  const ready=await Promise.race([navigator.serviceWorker.ready,new Promise(r=>setTimeout(()=>r(null),12000))]);
  if(ready)off('offlineReady');else {off('offlineNo');return navigator.serviceWorker.ready.then(()=>off('offlineReady'))}
 }).catch(()=>off('offlineNo'))
}else off('offlineNo');
