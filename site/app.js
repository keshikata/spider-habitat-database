import {GENUS_NAMES} from './genus-names.js';
import {PUBLIC_SOURCES,PUBLIC_LICENSES,HELD_LAYERS,heldLayers} from './publication-policy.js';
import {elevationThresholds,elevationRuleDescription,DEFAULT_ELEVATION_THRESHOLDS} from './elevation.js';
import {MODEL,REGION_NAMES,prefecturesFor,summarize as summarizeBase,meshPosition,pixelArea,matchCell,escapeHTML as esc,csv,includedClasses,excludedClasses} from './model.js';
import {readCompressed,createHabitatMap} from './map.js';
import {loadSpatial} from './spatial.js';
import {SPATIAL_MODEL,effectiveSpecies,summarizeSpatial,selectedRules} from './spatial-model.js';
import {habitatSelection,evaluableRules} from './habitat-selection.js';
import {recordScope,geographicNote} from './record-geography.js';
import {comparisonCapacity,restoreComparison} from './comparison.js';
const $=id=>document.getElementById(id);
let results;
function showSelected(){
  const active=results.querySelector('.selected');
  if(!active || !results.clientHeight || document.querySelector('#search').value)return;
  const item=active.getBoundingClientRect();
  const frame=results.getBoundingClientRect();
  if(item.bottom>frame.bottom || item.top<frame.top){
    results.scrollTop+=item.top-frame.top-(frame.height-item.height)/2;
  }
}

let catalog,selected,view='explore',shown=50,comparison=[],map,mapPromise,toastTimer,spatial,geoController;
const views=['explore','compare','guide','intro','methods','updates','export'];
const analysisViews=['explore','compare','export'];
function locationView(){
  const requested=new URLSearchParams(location.search).get('view');
  const anchorView=$(location.hash.slice(1))?.closest('.view')?.id;
  const next=(requested==='methods'&&anchorView==='intro')?'intro':
    views.includes(requested)?requested:anchorView||'explore';
  return {next,fragment:anchorView===next?location.hash:''};
}
let selectExportArea=false,mapViewport=false;
const searchIndex=new Map(), speciesById=new Map();
const state={region:'all',pref:'',scope:'recorded',unit:'km2',model:'cover',distance:250,habitats:{},excludedClasses:[]};
let habitatFilter=null,allHabitats=[],compareGenus='',habitatPickerKey;
let comparisonLimit=1,slidesStarted=false;
let selectionRequest=0,viewRequest=0,conditionRequest=0,compactLayout,pendingHabitatFilter=null;
const loadingTasks=new Set();
async function withSpecies(ids,action,current=()=>true,{announce=true}={}){
  const required=()=>[...new Set([selected.id,...(['compare','export'].includes(view)?comparison:[]),...ids])];
  if(!spatial.needsSpecies(required(),state)){if(current())action();return;}
  const task={};
  if(announce){loadingTasks.add(task);$('workspace').setAttribute('aria-busy','true');toast('データを読み込んでいます…');}
  try{while(current()&&spatial.needsSpecies(required(),state))await spatial.ensureSpecies(required(),state);if(current()){if(announce&&$('toast').textContent==='データを読み込んでいます…')$('toast').hidden=true;action();}}
  catch(error){if(announce&&current())toast('データを読み込めませんでした。もう一度選んでください。');console.error(error);}
  finally{if(announce){loadingTasks.delete(task);if(!loadingTasks.size)$('workspace').removeAttribute('aria-busy');}}
}
const number=new Intl.NumberFormat('ja-JP',{maximumFractionDigits:1});
const int=new Intl.NumberFormat('ja-JP');
const effective=(s,settings=state)=>spatial?effectiveSpecies(spatial.data,s,settings):({...s,classes:includedClasses(s.classes,settings),availableClassCount:s.classes.length,pending:s.pending.map(v=>v==='標高・気候'?'標高':v).filter(v=>!/気候|気温/.test(v))});
const summarize=(c,s,settings=state)=>spatial?summarizeSpatial(c,spatial.data,s,settings):summarizeBase(c,s,settings);
const conditionLabel=()=>!spatial||state.model==='cover'?'土地被覆のみ':`距離 ${state.distance}m`+(state.elevationStepM===100?` / 標高基準 ${state.lowlandMax}m・${state.mountainMin}m`:'');
const fmt=area=>area==null?'判定保留':number.format(area*(state.unit==='ha'?100:1));
const resultValue=a=>a.status==='no_environment'?'環境未選択':a.status==='no_landcover'?'土地被覆未選択':a.status==='no_scope'?'対象県なし':a.status==='no_geography'?'島の範囲未対応':fmt(a.area);
const displayResult=a=>a.status==='no_environment'&&habitatFilter?.length?'選んだ環境の登録なし':resultValue(a);
const unit=()=>state.unit==='ha'?'ha':'km²';
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500);}
function byId(id){return speciesById.get(id);}
const scopeOption=()=>state.scope==='recorded'?'記録のある地域に限定':'分布記録で絞らない';
const targetRegion=()=>state.pref?catalog.prefectures[+state.pref-1]:REGION_NAMES[state.region];
function scopeLabel(label){
  return targetRegion()+' / '+label+' / '+conditionLabel()+(state.excludedClasses.length?' / '+landcoverNote():'');
}
function saveURL({push=false,fragment=location.hash}={}){
  renderConditionSummary();
  const params=new URLSearchParams({species:selected.id,region:state.region,scope:state.scope,unit:state.unit,view,model:state.model,distance:String(state.distance)});
  if(spatial?.profile.independentContext)params.set('dataset','additional');
  if(state.pref)params.set('pref',state.pref);
  if(comparison.length)params.set('compare',comparison.join(','));
  if(habitatFilter!==null)params.set('habitat',habitatFilter.join('.'));
  if(state.excludedClasses.length)params.set('excludeCover',state.excludedClasses.join('.'));
  if(state.elevationStepM===100){params.set('lowlandMax',String(state.lowlandMax));params.set('mountainMin',String(state.mountainMin));}
  history[push?'pushState':'replaceState']({selectExportArea},'','?'+params+fragment);
  if(document.documentElement.hasAttribute('data-additional-habitats'))updateDatasetLink(params);
}
function updateDatasetLink(params){
  const target=new URLSearchParams(params);
  for(const key of ['dataset','habitat','model','lowlandMax','mountainMin'])target.delete(key);
  if(!spatial.profile.independentContext)target.set('dataset','additional');
  $('additional-habitat-link').href='?'+target+'#choose-habitat';


}
const allHabitatsLabel=()=>spatial?.profile.independentContext?'高山帯・里山・建物など':'すべての生息環境';
function selectedHabitatNames(){return allHabitats.filter(rule=>habitatFilter?.includes(rule.id)).map(rule=>rule.label);}
function renderConditionSummary(){
  const region=targetRegion();
  const habitats=habitatFilter===null?allHabitatsLabel()
    :habitatFilter.length===1?selectedHabitatNames()[0]
    :habitatFilter.length?habitatFilter.length+'件の生息環境':'生息環境を未選択';
  $('condition-summary').textContent=[region,scopeOption(),habitats].filter(Boolean).join(' ／ ');
  $('advanced-condition-summary').textContent=conditionLabel()+' / '+unit();
}

function setConditionFeedback(message,retry=null){
  for(const prefix of ['condition','habitat-condition']){
    const status=$(prefix+'-status'),button=$(prefix+'-retry');
    const returnFocus=!retry&&document.activeElement===button;
    status.textContent=message;
    button.hidden=!retry;
    button.onclick=retry;
    if(returnFocus)status.focus({preventScroll:true});
  }
}

async function updateConditions(ids,apply,{current=()=>true,retry}={}){
  const request=++conditionRequest;
  setConditionFeedback('条件を反映しています…');
  let applied=false;
  try{await withSpecies(ids,()=>{apply();applied=true;},current,{announce:false});}
  catch(error){console.error(error);}
  if(request!==conditionRequest)return;
  if(!current()){
    setConditionFeedback('');
    return;
  }
  setConditionFeedback(applied?'集計に条件を反映しました。':'条件を反映できませんでした。',applied?null:retry);
}

function arrangeExplore(){
  const details=$('area-details');
  const focused=document.activeElement;
  const search=$('search-entry');
  const parent=compactLayout.matches?$('workspace'):document.querySelector('.sidebar');
  if(search.parentElement!==parent)parent.prepend(search);
  if(compactLayout.matches){
    $('after-map-metrics').append($('secondary-metrics'));
    $('after-map-metrics').after(details);
  }else{
    $('area-metrics').append($('secondary-metrics'));
    $('map-wrap').before(details);
  }
  if((search.contains(focused)||details.contains(focused))&&document.activeElement!==focused)focused.focus({preventScroll:true});
}

function animateDisclosures(){
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const active=new WeakMap();
  const selectors='.condition-disclosure,.advanced-conditions,.section-toc,.search-results,.record-geography,.comparison-details,.comparison-species,.genus-disclosure,.site-map';
  document.addEventListener('click',event=>{
    const summary=event.target.closest('summary'),disclosure=summary?.parentElement;
    if(event.defaultPrevented||!disclosure?.matches(selectors)||!disclosure.animate)return;
    const running=active.get(disclosure);
    if(motion.matches){
      if(running){
        running.animation.cancel();
        active.delete(disclosure);
        disclosure.open=running.opening;
        disclosure.classList.remove('is-animating','is-closing');
      }
      return;
    }
    event.preventDefault();
    const start=disclosure.getBoundingClientRect().height;
    const opening=running?!running.opening:!disclosure.open;
    running?.animation.cancel();
    if(opening)disclosure.open=true;
    const style=getComputedStyle(disclosure);
    const extras=['borderTopWidth','borderBottomWidth','paddingTop','paddingBottom'].reduce((size,name)=>size+parseFloat(style[name]),0);
    const end=opening?disclosure.getBoundingClientRect().height:summary.getBoundingClientRect().height+extras;
    disclosure.classList.add('is-animating');
    disclosure.classList.toggle('is-closing',!opening);
    const animation=disclosure.animate([{height:start+'px'},{height:end+'px'}],{duration:200,easing:'ease-in-out'});
    active.set(disclosure,{animation,opening});
    animation.onfinish=()=>{
      disclosure.open=opening;
      disclosure.classList.remove('is-animating','is-closing');
      active.delete(disclosure);
    };
  },{capture:true});
}

function syncNavigationIndicator(){
  const navigation=document.querySelector('.navigation');
  const navIndicator=navigation.querySelector('.nav-indicator');
  const current=navigation.querySelector('[aria-current="page"]').getBoundingClientRect();
  const frame=navigation.getBoundingClientRect();
  navIndicator.style.width=current.width+'px';
  navIndicator.style.transform='translate('+
    (current.left-frame.left+navigation.scrollLeft)+'px,'+
    (current.bottom-frame.top)+'px) translateY(-100%)';
  navigation.classList.add('has-indicator');
}
function setupPageControls(){
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const spins=new WeakMap();
  document.addEventListener('click',event=>{
    const icon=event.target.closest('.reset-button:not(:disabled)')?.querySelector('svg');
    if(!icon||reducedMotion.matches||!icon.animate)return;
    spins.get(icon)?.cancel();
    spins.set(icon,icon.animate([{transform:'rotate(0deg)'},{transform:'rotate(-360deg)'}],
      {duration:320,easing:'ease-out'}));
  },{capture:true});

  const top=$('back-to-top');
  const update=()=>{top.hidden=window.scrollY<=0;};
  top.onclick=()=>{
    document.querySelector('.brand').focus({preventScroll:true});
    window.scrollTo({top:0,behavior:reducedMotion.matches?'instant':'smooth'});
  };
  window.addEventListener('scroll',update,{passive:true});
  update();
}

function observeNavigation(){
  const navigation=document.querySelector('.navigation');
  if('ResizeObserver' in window){
    const observer=new ResizeObserver(syncNavigationIndicator);
    observer.observe(navigation);
    navigation.querySelectorAll('.nav-button').forEach(button=>observer.observe(button));
  }else window.addEventListener('resize',syncNavigationIndicator);
}

function setView(next,{push=false,focus=false,range=false,fragment=''}={}){
  if(!views.includes(next))return;
  const request=++viewRequest;
  const required=next==='explore'?[selected.id]:['compare','export'].includes(next)?[selected.id,...comparison]:[];
  if(spatial.needsSpecies(required,state)){
    return withSpecies(required,()=>setView(next,{push,focus,range,fragment}),()=>request===viewRequest);
  }
  const enteringRange=next==='explore'&&range;
  const changed=next!==view||enteringRange!==selectExportArea;
  view=next;
  selectExportArea=enteringRange;
  $('map-export-tools').hidden=!selectExportArea;
  if(selectExportArea)refreshRange();
  if(selectExportArea&&!geoController)setGeoJSONStatus('');
  syncGeoJSONControls();
  for(const id of views)$(id).hidden=id!==view;
  for(const button of document.querySelectorAll('.nav-button')){
    const active=button.dataset.view===view;
    button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  syncNavigationIndicator();
  const showConditions=analysisViews.includes(view);
  $('search-entry').hidden=view!=='explore';
  $('condition-panel').hidden=!showConditions;
  document.querySelector('.scope-bar').hidden=!showConditions;
  $('analysis-controls').hidden=!spatial||!showConditions;
  $('elevation-controls').hidden=!spatial?.profile.elevation||!showConditions;
  if(required.length)renderSelected();
  if(view==='explore'){
    map?.resize();
    renderMap(!mapViewport);
  }else map?.suspend();
  if(view==='compare')renderCompare();
  if(view==='export')renderExportScope();
  if(view==='intro')initSlides();
  if(view==='methods')renderRuleAudit();
  renderLandcoverNotice();
  saveURL({push:push&&(changed||fragment!==location.hash),fragment});
  if(selectExportArea){
    $('map-wrap').focus({preventScroll:true});
    $('map-wrap').scrollIntoView({block:'start'});
  }else if(fragment){
    const target=$(fragment.slice(1));
    if(focus)target?.focus({preventScroll:true});
    target?.scrollIntoView();
  }else if(focus){
    const heading=view==='explore'?$('search-title'):$(view).querySelector('h1');
    heading.tabIndex=-1;
    window.scrollTo({top:0,behavior:'instant'});
    heading.focus({preventScroll:true});
  }
}
function renderPrefs(){
  const ids=state.region==='all'?catalog.prefectures.map((_,i)=>i+1):catalog.regions[state.region];
  if(state.pref&&!ids.includes(+state.pref))state.pref='';
  $('pref').innerHTML='<option value="">全都道府県</option>'+ids.map(id=>`<option value="${id}">${esc(catalog.prefectures[id-1])}</option>`).join('');$('pref').value=state.pref;
}
function exactFirst(items,term,label){
  if(!term)return items;
  const exact=[],rest=[];
  for(const item of items){
    const match=label(item).some(name=>name?.normalize('NFKC').toLowerCase()===term);
    (match?exact:rest).push(item);
  }
  return exact.concat(rest);
}
function matchingSpecies(term,genus){
  return exactFirst(catalog.species.filter(s=>searchableSpecies(s)&&(!genus||s.genus===genus)&&searchIndex.get(s.id).includes(term)),term,s=>[s.name,s.scientific]);
}
let searchMatches=[];
function renderSearch(append=false){
  const term=$('search').value.normalize('NFKC').trim().toLocaleLowerCase();
  if(!append)searchMatches=matchingSpecies(term);
  const found=searchMatches;
  const count=int.format(found.length);
  $('search-count').textContent=found.length>shown?`${int.format(shown)} / ${count}種を表示` :count+'種';
  const scroll=$('species-list').scrollTop,left=$('species-list').scrollLeft,focused=$('species-list').contains(document.activeElement)?document.activeElement.dataset.species:null;
  const html=found.slice(append?results.childElementCount:0,shown).map(s=>`<button class="species-item${s.id===selected.id?' selected':''}" data-species="${s.id}" aria-pressed="${s.id===selected.id}"><strong>${esc(s.name)}</strong><em>${esc(s.scientific)}</em><small>${esc(s.familyJa)}${!effectiveSpeciesForSearch(s).classes.length?' · '+(s.environmentCount?'環境の判定は保留':'環境情報なし'):''}</small><span class="row-action">${s.id===selected.id?"表示中":"地図で見る"}</span></button>`).join('')||'<p class="empty">該当する種がありません。</p>';
  if(append)results.insertAdjacentHTML('beforeend',html);
  else results.innerHTML=html;
  const outside=found.length>0&&!found.some(s=>s.id===selected.id);
  $('map-retained').hidden=!outside&&!(term&&found.length);
  $('map-retained').textContent=(outside?'地図には「'+selected.name+'」を表示中です。':'')+'種を選ぶと地図が切り替わります。';
  $('search-retained').textContent=found.length?'':'地図には「'+selected.name+'」を表示しています。';
  $('search-empty-actions').hidden=found.length>0;$('clear-habitat-search').hidden=habitatFilter===null;$('clear-search').hidden=!term;
  $('species-list').dataset.more=String(found.length>shown);$('species-list').scrollTop=scroll;$('species-list').scrollLeft=left;
  if(!append&&focused)$('species-list').querySelector(`[data-species="${focused}"]`)?.focus({preventScroll:true});
}
function effectiveSpeciesForSearch(s){return spatial?effectiveSpecies(spatial.data,s,{...state,habitats:{},excludedClasses:[]}):s;}
const contextLabels={
  alpine:'植生図の高山帯自然植生域',
  subalpine:'植生図のコケモモ－トウヒクラス域',
  satoyama:'樹林・竹林と田畑が近くに混じる場所',
  island:'範囲を確認済みの離島',
  'marsh-near':'内陸の湿原植生から100m以内',
  building:'建物があると推定された場所',
  'building-near':'建物があると推定された場所と周囲100m',
  'urban-building-near':'建物が密集する場所とその周囲',
  'urban-disturbed':'人工構造物の多い場所にある造成地',
};
function ruleDescription(r,settings=state,source=spatial){
  if(r.publicationHold?.length)return '計算・配布は保留：'+r.publicationHold.join('・');
  if(isMicrohabitat(r))return '微小生息環境です。土地被覆や標高のデータでは、隙間や落葉層などの位置を判定できません。';
  if(!r.supported)return unavailableReason(r);
  const classes=settings.model==='cover'?(r.baseClasses??r.classes):r.classes;
  const parts=[classes.map(c=>catalog.classes[c]).join('・')||'土地被覆は未対応'];
  if(r.context)parts.push(contextLabels[r.context]);
  if(settings.model!=='cover'&&r.edge)parts.push(`林縁から${settings.distance}m以内`);
  if(settings.model!=='cover'&&r.rice)parts.push(`水田から${settings.distance}m以内`);
  if(settings.model!=='cover'&&r.river)parts.push(`${r.waterProxy?'川と推定した水域':'河川中心線'}から${settings.distance}m以内`);
  if(r.vegetation)parts.push('植生図の'+({1:'果樹園',2:'植林地',3:'牧草地',4:'ハイマツ群落',5:'低木群落'})[r.vegetation]);
  if(settings.model!=='cover'&&r.coast)parts.push(`${r.waterProxy?'行政区域の海側の外縁':'海岸線'}から${settings.distance}m以内`);
  if(settings.model!=='cover'&&r.water)parts.push(`水域から${settings.distance}m以内`);
  if(settings.model!=='cover'&&r.built)parts.push(`人工構造物から${settings.distance}m以内`);
  if(settings.elevationStepM===100&&r.elevationRequired)parts.push(elevationRuleDescription(r.elevation,settings));
  else if(settings.model==='elevation'&&r.elevation.length<4)parts.push(r.elevation.map(h=>source.data.elevationBands[h]).join('・'));
  if(!settings.elevationStepM&&settings.model!=='elevation'&&r.elevation.length<4)parts.push('標高条件は適用外');
  return parts.join(' かつ ');
}
function searchableSpecies(s){
  if(!s.environmentCount||!spatial)return Boolean(s.environmentCount);
  const rules=spatial.data.rules[s.id]||[];
  return habitatFilter===null?(!spatial.profile.independentContext||rules.length>0):rules.some(r=>habitatFilter.includes(r.id));
}
const microhabitatDetails=new Map([
  ['H016','地表の暗所の位置'],['H037','岩の隙間の位置'],['H076','落葉が積もる範囲'],
  ['H102','植えこみの位置と範囲'],['H108','建物の暗所の位置'],['H144','石垣と石の隙間の位置'],
]);
const habitatReviewNotes=new Map([
  ['H008','建物の分布と周囲の田畑・樹林から集落の候補を絞れます。人里の範囲を決めるには、集落と市街地を区別する条件が必要です。'],
  ['H022','川と推定した水域の近くを、山地の標高基準で絞る方法があります。水面が写りにくい細い川は抜ける場合があります。'],
  ['H031','山地にも、川と推定できる水域はあります。細い流路が抜けやすく、現在の水域データでは渓流を区別できません。'],
  ['H040','「河川の周辺」と同じく、川と推定した水域に近い陸地で近似できます。岸そのものの範囲を求めるには、より詳しい水際の情報が必要です。'],
  ['H085','海側の外縁に近く、標高の値がある陸地で近似できます。平地から山地まですべて含むため、欠損を除けば標高基準で範囲は変わりません。'],
  ['H086','広い水面は抽出できますが、小さな池や水草で覆われた水面が抜けます。湖沼の区分と水生植生の情報が必要です。'],
  ['H122','川と推定した水域の近くにある草地・裸地は候補になります。河原を周囲の草地や造成地と区別するには、川の流路や礫の分布が必要です。'],
  ['H123','河口の候補を出すには、川の流れが海につながる地点を確かめる必要があります。現在の川の推定では、海岸から500m以内の水域を抽出元から外しています。'],
  ['H128','行政区域の海側の外縁との距離から、海に面した陸地を近似できます。潮位によって変わる水際の位置は分かりません。'],
  ['H133','行政区域の海側の外縁から指定距離以内の陸地を候補にできます。'],
  ['H136','海に近い陸地は抽出できます。浜の範囲を護岸や崖と区別するには、海岸地形の情報が必要です。'],
  ['H137','行政区域の海側の外縁との距離から、海に近い陸地を近似できます。陸上側の候補を示す方法です。'],
  ['H145','海に近い裸地には岩場や造成地も含まれます。砂浜を絞るには、砂・礫・岩を区別できる資料が必要です。'],
]);
function habitatReviewNote(rule,source=spatial){
  if(!source.profile.waterProxy)return '';
  if(rule.id==='H124'&&rule.waterProxy==='jaxawater-river')return '海岸から500m以内の水域を川の抽出元から外しています。河口を特定するための条件は含みません。';
  return rule.supported?'':habitatReviewNotes.get(rule.id);
}
function isMicrohabitat(r){return !r.supported&&microhabitatDetails.has(r.id);}
function unavailableReason(r){
  return r.publicationHold?.length?r.publicationHold.join('・')+'を必要とします。':r.pending.length?'この条件で判別できない項目：'+r.pending.join('、')+'。':'';
}
function habitatAuditStatus(r){
  if(isMicrohabitat(r))return '評価できない微小生息環境';
  if(!r.supported)return 'この条件では種の検索のみ';
  return r.proxy?'近似条件で計算':'地図・面積を計算';
}
function shortRuleDescription(r,description){
  if(!r.supported)return habitatAuditStatus(r);
  const parts=description.split(' かつ '),classes=state.model==='cover'?(r.baseClasses??r.classes):r.classes;
  parts[0]=classes.length>2?`土地被覆${classes.length}区分`:parts[0];
  return (r.proxy?'近似条件：':'')+parts.join('・');
}
let habitatIndex={};
function populateHabitatHelp(event){
  const trigger=event.target.closest('[data-help-rule]');
  if(!trigger)return;
  const item=habitatIndex.entries.find(({r})=>r.id===trigger.dataset.helpRule);
  if(!item)return;
  const {r,description}=item;
  const note=habitatReviewNote(r);
  const limits=r.publicationHold?.length||(!r.supported&&note)?[]:r.limitations;
  $('rule-help-title').textContent=r.label;
  $('rule-help-description').textContent=note&&!r.supported?habitatAuditStatus(r):description;
  $('rule-help-limits').hidden=!limits.length;
  $('rule-help-limits').textContent='条件の限界：'+limits.join('。');
  $('rule-help-note').hidden=!note;
  $('rule-help-note').textContent=note||'';
}

function renderHabitatPicker(){
  if(!spatial||!$('habitat-picker').open)return;
  const term=$('habitat-search').value.trim().normalize('NFKC').toLocaleLowerCase();
  const key=JSON.stringify([term,state.model,state.distance,state.elevationStepM,state.lowlandMax,state.mountainMin]);
  const options=$('habitat-options');
  const checked=new Set(pendingHabitatFilter?pendingHabitatFilter.ids:habitatFilter);
  if(key===habitatPickerKey){
    for(const input of options.querySelectorAll('input[type="checkbox"]'))input.checked=checked.has(input.value);
    return;
  }

  // Reuse descriptions across keystrokes, invalidate when calculation inputs change.
  const signature=JSON.stringify([state.model,state.distance,state.elevationStepM,state.lowlandMax,state.mountainMin]);
  if(habitatIndex.signature!==signature){
    const entries=allHabitats.map(r=>{
      const description=ruleDescription(r);
      const text=[r.label,description,isMicrohabitat(r)?'マイクロハビタット':''].join(' ').normalize('NFKC').toLocaleLowerCase();
      return {r,description,text};
    });
    habitatIndex={signature,entries};
  }
  const rules=exactFirst(habitatIndex.entries.filter(item=>item.text.includes(term)),term,item=>[item.r.label]);
  const focusId=options.contains(document.activeElement)?document.activeElement.id:'';

  options.innerHTML=rules.map(({r,description})=>`<div class="habitat-option"><label for="habitat-${esc(r.id)}"><input id="habitat-${esc(r.id)}" type="checkbox" value="${esc(r.id)}" ${checked.has(r.id)?'checked':''} aria-labelledby="habitat-name-${esc(r.id)}"><span><strong id="habitat-name-${esc(r.id)}">${esc(r.label)}</strong><small>${esc(shortRuleDescription(r,description))}</small></span></label><button type="button" class="help-button" popovertarget="rule-help" data-help-rule="${esc(r.id)}" aria-label="${esc(r.label)}の補足"><svg aria-hidden="true"><use href="#help-icon"/></svg></button></div>`).join('')||'<p class="note">該当する環境がありません。</p>';
  options.scrollTop=0;
  if(!rules.length&&term&&document.documentElement.dataset.additionalHabitats){
    const message=options.firstElementChild;
    message.setAttribute('role','status');
    message.textContent='もう一方の一覧も検索しています…';
    suggestOtherGroup(message,term);
  }
  if(focusId)$(focusId)?.focus({preventScroll:true});
  habitatPickerKey=key;
}
function renderHabitatSelection(){
  if(!spatial)return;
  const labels=selectedHabitatNames();
  $('habitat-choice-text').textContent=habitatFilter===null?allHabitatsLabel():labels.length>1?`${labels.length}件の生息環境を選択中`:labels[0]||'環境未選択';
  $('habitat-current').textContent=selected.name+'の環境を選択';
  $('selected-habitats').textContent=(selectedRules(selected,spatial.data.rules[selected.id]||[],state).map(r=>r.label+(r.supported===false?'（この条件では種の検索のみ）':'')).join(' ／ ')||'未選択');
}
// Only the reference table reads the other group's rules. Keep the active model and URL intact.
function habitatList(source){
  for(const rules of Object.values(source.data.rules))for(const r of rules)r.label=r.label.replace(/[~〜]/g,'～');
  return [...new Map(Object.values(source.data.rules).flat().map(r=>[r.id,r])).values()]
    .filter(r=>r.id).sort((a,b)=>a.label.localeCompare(b.label,'ja'));
}
let referenceRequest,reference,showReference=false;
function loadReference(){
  return referenceRequest??=loadSpatial(catalog,{additionalHabitats:!spatial.profile.independentContext})
    .then(source=>reference={source,rules:habitatList(source)})
    .catch(error=>{referenceRequest=null;throw error;});
}
function referenceSettings(source){
  return source.profile.elevation
    ? {model:'elevation',distance:state.distance,elevationStepM:100,...elevationThresholds({})}
    : {model:'distance',distance:state.distance};
}
async function suggestOtherGroup(message,term){
  try{
    const {rules,source}=await loadReference();
    if(!message.isConnected)return;
    const settings=referenceSettings(source);
    const match=rules.some(r=>[r.label,ruleDescription(r,settings,source),isMicrohabitat(r)?'マイクロハビタット':'']
      .join(' ').normalize('NFKC').toLowerCase().includes(term));
    message.textContent=match?'「'+$('additional-habitat-link').textContent+'」に候補があります。上の一覧名から切り替えられます。':'該当する環境がありません。';
  }catch{
    message.textContent='この一覧には該当する環境がありません。もう一方の一覧を読み込めませんでした。';
  }
}
async function selectAuditGroup(other){
  showReference=other;
  for(const b of $('audit-context').querySelectorAll('button'))b.setAttribute('aria-pressed',String((b.id==='audit-switch')===other));
  if(other&&!reference){
    $('rule-audit-rows').replaceChildren();
    $('rule-audit-count').textContent='一覧を読み込んでいます…';
    try{await loadReference();}
    catch{
      if(showReference)$('rule-audit-count').textContent='一覧を読み込めませんでした。一覧名を押すと再試行できます。';
      return;
    }
  }
  renderRuleAudit();
}
function renderRuleAudit(){
  if(!spatial||view!=='methods'||(showReference&&!reference))return;
  $('rule-audit').hidden=false;
  $('toc-rule-audit').hidden=false;
  const {rules,source}=showReference?reference:{rules:allHabitats,source:spatial};
  const settings=showReference?referenceSettings(source):state;
  const description=r=>ruleDescription(r,settings,source);
  const q=$('rule-audit-search').value.trim().normalize('NFKC').toLowerCase();
  const matched=rules.filter(r=>[r.id,r.label,description(r),habitatAuditStatus(r),...(isMicrohabitat(r)?['マイクロハビタット','種の検索のみ']:[]),...r.pending,...r.limitations,habitatReviewNote(r,source)].join(' ').normalize('NFKC').toLowerCase().includes(q));
  const supported=rules.filter(r=>r.supported).length;
  const counts=['地図・面積を計算 '+supported+'環境'];
  if(showReference&&source.profile.elevation)counts.push('標高は初期値で表示');
  const searchOnly=rules.length-supported;
  if(searchOnly)counts.push('種の検索のみ '+searchOnly+'環境');
  if(q)counts.push('該当 '+matched.length+'件');
  $('rule-audit-count').textContent=counts.join(' ／ ');
  $('rule-audit-rows').innerHTML=matched.map(r=>{
    const note=habitatReviewNote(r,source);
    const reason=isMicrohabitat(r)?microhabitatDetails.get(r.id):r.supported?[...r.limitations.map(line=>line.replace(/。$/,'')),note].filter(Boolean).join('。'):note||unavailableReason(r);
    const status=esc(habitatAuditStatus(r));
    return `<tr role="row"><th scope="row" role="rowheader">${esc(r.label)}<small>${esc(r.id)}</small></th><td class="audit-status" role="cell">${status}</td><td class="audit-condition" role="cell"${r.supported?'':' data-empty'}>${r.supported?esc(description(r)):'—'}</td><td class="audit-reason" role="cell">${esc((reason||'—').replaceAll('土地被覆への対応','生息環境に対応する土地被覆の種類'))}</td></tr>`;
  }).join('')||'<tr role="row"><td role="cell" colspan="4">該当する環境がありません。</td></tr>';
}
function applyHabitatFilter(ids){
  const term=$('search').value.normalize('NFKC').trim().toLocaleLowerCase();
  const matches=s=>s.environmentCount>0&&(ids===null||(spatial.data.rules[s.id]||[]).some(r=>ids.includes(r.id)));
  const next=matches(selected)?selected:catalog.species.find(s=>matches(s)&&searchIndex.get(s.id).includes(term))||catalog.species.find(matches)||selected,request=++selectionRequest,operation={ids};pendingHabitatFilter=operation;
  return updateConditions([next.id],()=>{
    if(next.id!==selected.id)explainSelection(selected,next);
    else if(ids===null)$('species-change').hidden=true;
    habitatFilter=ids;state.habitats=habitatSelection(spatial.data.rules,ids);selected=next;
    shown=50;$('species-list').scrollTop=0;
    renderSearch();renderSelected();renderGenus();renderCompare();renderExportScope();renderMap(true);saveURL();
  },{current:()=>request===selectionRequest,retry:()=>applyHabitatFilter(ids)}).finally(()=>{
    if(pendingHabitatFilter===operation){pendingHabitatFilter=null;if(habitatFilter!==ids)renderHabitatPicker();}
  });
}
function renderRecordAreas(prefs,s){
  const recorded=prefs.filter(p=>s.records[p]);
  const mainland=prefs.filter(p=>s.recordAreas?.[p]?.mainland);
  const islands=[...new Set(prefs.flatMap(p=>s.recordAreas?.[p]?.islands||[]))];
  const unspecified=prefs.filter(p=>s.recordAreas?.[p]?.unspecified);
  const summary=$('record-area-summary');
  const counts=[`本土 ${mainland.length}都道府県`,`離島 ${islands.length}島`];
  if(unspecified.length)counts.push(`本土・離島の区分が不明 ${unspecified.length}都道府県`);
  summary.firstElementChild.textContent='JSCの分布記録：'+counts.join(' ／ ');

  const prefectureNames=ids=>ids.map(p=>catalog.prefectures[p-1]);
  const detail=$('record-area-detail');
  detail.replaceChildren();
  for(const [label,names] of [
    ['記録のある都道府県',prefectureNames(recorded)],
    ['離島',islands],
    ['本土・離島の区分が不明な記録がある都道府県',prefectureNames(unspecified)],
  ]){
    if(!names.length)continue;
    const row=document.createElement('div');
    const term=document.createElement('dt');
    term.textContent=label;
    const description=document.createElement('dd');
    names.forEach((name,index)=>{
      const item=document.createElement('span');
      item.textContent=name+(index===names.length-1?'':'、');
      description.append(item);
    });
    row.append(term,description);
    detail.append(row);
  }
  const scope=recordScope(spatial?.data.geography,s,prefecturesFor(catalog,state.region,state.pref,state.scope,s),state.scope);
  const note=$('record-area-scope');
  note.hidden=!scope.unresolved.length;
  note.textContent=scope.unresolved.length?'集計範囲に含められなかった記録：'+scope.unresolved.join('、'):'';
  const disclosure=summary.closest('details');
  disclosure.hidden=!detail.childElementCount&&note.hidden;
  const recordLabel=$('record-area-label');
  recordLabel.textContent='選択範囲にJSCの分布記録はありません。';
  recordLabel.hidden=!disclosure.hidden;
  if(!note.hidden)disclosure.open=true;
}
function renderSelected(){
  const s=effective(selected),a=summarize(catalog,s,state),allprefs=prefecturesFor(catalog,state.region,state.pref,'environment',s);
  $('selected-name').textContent=s.name;$('selected-scientific').innerHTML=`<em>${esc(s.scientific)}</em>${s.author?` <span class="taxon-author">${esc(s.author)}</span>`:''}`;$('selected-family').innerHTML=`${esc(s.familyJa)} / <span class="taxon-family">${esc(s.family)}</span>`;
  $('taxonomy-note').innerHTML=s.scientific!==s.catalogScientific?`本サイトでは <em>${esc(s.scientific)}</em> として扱います。JSCの表記：<em>${esc(s.catalogScientific)}</em>。`:'';
  $('taxonomy-note').hidden=s.scientific===s.catalogScientific;
  $('no-record').hidden=state.scope!=='recorded'||allprefs.some(id=>s.records[id]);
  $('tokyo-view').hidden=catalog.prefectures[Number(state.pref)-1]!=='東京都';
  $('elevation-result').hidden=true;
  $('area').innerHTML=a.area==null?displayResult(a):`${displayResult(a)}<span>${unit()}</span>`;
  const areaRules=selectedRules(s,spatial?.data.rules[s.id]||[],state).filter(r=>r.supported);
  const hasBuilding=areaRules.some(r=>r.context==='building');
  $('area-kind').hidden=!hasBuilding;
  $('area-kind').textContent=hasBuilding?(areaRules.every(r=>r.context==='building')?'建物があると推定した画素の面積':'建物の候補を含む画素の面積'):'';
  $('recorded-count').innerHTML=`${allprefs.filter(id=>s.records[id]).length}<span>都道府県</span>`;
  renderRecordAreas(allprefs,s);
  renderHabitatSelection();
  renderHabitatPicker();
  renderRuleAudit();
  const environmentCount=s.selectedEnvironmentCount??s.environmentCount;
  $('rule-count').innerHTML=environmentCount
    ? `${s.mappedEnvironmentCount}<span>/ ${environmentCount} 環境</span>`

    : '0<span>環境</span>';
  const available=effective(selected,{...state,excludedClasses:[]}).classes;
  $('rule-tags').innerHTML=available.map(c=>`<button type="button" class="landcover-toggle" data-cover="${c}" aria-pressed="${s.classes.includes(c)}"><span class="cover-mark" aria-hidden="true">${s.classes.includes(c)?'✓':'−'}</span>${esc(catalog.classes[c])}</button>`).join('')||`<span class="tag gray">${s.publicationHoldCount?'選択中の環境は計算を保留しています':'対応する土地被覆を判定できません'}</span>`;
  $('reset-landcover').disabled=!state.excludedClasses.length;renderLandcoverNotice();
  $('pending-note').textContent=s.pending.length?`地図と面積に反映していない項目：${s.pending.map(x=>x==='土地被覆への対応'?'生息環境に対応する土地被覆の種類':x).join('、')}。`:'';
  $('coverage-note').textContent=`${scopeLabel(scopeOption())}。集計対象 ${int.format(a.meshes)}メッシュ、土地被覆の未分類 ${fmt(a.missing)} ${unit()}。県境をまたぐ区画は所属県ごとに集計しています。`;
  if(a.excludedHabitats?.length)$('coverage-note').textContent+=' 計算対象外の環境：'+a.excludedHabitats.join('、')+'。';
  if(a.geography?.unresolved.length)$('coverage-note').textContent+=' 範囲未対応で除外：'+a.geography.unresolved.join('、')+'。';
  if(spatial){if(state.model==='elevation')$('coverage-note').textContent+=` 標高欠損 ${fmt(a.elevationMissing)} ${unit()}。`;}$('distance').disabled=state.model==='cover';updateCompareButton();
}
function updateCompareButton(){const included=comparison.includes(selected.id);$('add-compare').textContent=included?'比較から外す':'比較に追加';$('add-compare').setAttribute('aria-pressed',String(included));$('compare-count').textContent=comparison.length;$('compare-count').hidden=!comparison.length;$('view-comparison').hidden=!included;}
function landcoverNote(){return state.excludedClasses.length?'土地被覆から除外：'+state.excludedClasses.map(c=>catalog.classes[c]).join('・'):'';}
function renderLandcoverNotice(){
  $('landcover-adjustment').hidden=!state.excludedClasses.length||view==='explore'||!analysisViews.includes(view);
  $('landcover-adjustment-text').textContent=landcoverNote();
}
function applyLandcoverFilter(excluded,focusClass){
  state.excludedClasses=excludedClasses(excluded);geoController?.abort();map?.closePopup();withSpecies([],()=>{renderSelected();renderCompare();renderExportScope();renderMap();saveURL();if(focusClass)$('rule-tags').querySelector(`[data-cover="${focusClass}"]`)?.focus({preventScroll:true});});
}
function renderElevationControls(){
  if(!spatial?.profile.elevation)return;
  for(const [id,selected] of [['lowland-max',state.lowlandMax],['mountain-min',state.mountainMin]]){
    $(id).innerHTML=Array.from({length:id==='lowland-max'?29:30},(_,i)=>{const metres=(i+1)*100,disabled=id==='lowland-max'?metres>=state.mountainMin:metres<=state.lowlandMax;return `<option value="${metres}"${disabled?' disabled':''}>${metres}m</option>`;}).join('');$(id).value=String(selected);
  }
  $('reset-elevation').disabled=state.lowlandMax===DEFAULT_ELEVATION_THRESHOLDS.lowlandMax&&state.mountainMin===DEFAULT_ELEVATION_THRESHOLDS.mountainMin;
  $('elevation-range-note').textContent=`平地側：${state.lowlandMax}m未満 ／ 低山地側：${state.lowlandMax}m以上${state.mountainMin}m未満 ／ 山地側：${state.mountainMin}m以上`;
}
function applyElevationThresholds(value){
  const previous=view==='explore'?summarize(catalog,effective(selected),state).area:null;
  $('elevation-result').hidden=true;
  Object.assign(state,elevationThresholds(value));geoController?.abort();map?.closePopup();renderElevationControls();
  updateConditions([],()=>{renderSearch();renderSelected();renderCompare();renderExportScope();renderMap();saveURL();
    if(view!=='explore'||previous==null)return;
    const current=summarize(catalog,effective(selected),state).area;
    if(current==null)return;
    const result=$('elevation-result');
    const displayed=area=>Number(fmt(area).replaceAll(',',''));
    const delta=Math.round((displayed(current)-displayed(previous))*10)/10;
    result.textContent=selected.name+'の候補面積　'+fmt(previous)+' → '+fmt(current)+' '+unit()+'（表示値の差 '+(delta>0?'+':'')+number.format(delta)+' '+unit()+'）';
    result.hidden=false;
  },{retry:()=>applyElevationThresholds(value)});
}
function initAdditionalHabitats(releaseDate){
  if(!releaseDate)return;
  const active=Boolean(spatial.profile.independentContext);
  $('elevation-update').hidden=false;
  const date=$('elevation-update-date');
  date.dateTime=releaseDate;
  const [year,month,day]=releaseDate.split('-').map(Number);
  date.textContent=year+'年'+month+'月'+day+'日';
  const groups=['森林・草地など','高山帯・里山・建物など'];
  const audit=$('audit-context');
  $('audit-current').textContent=groups[Number(active)];
  $('audit-switch').textContent=groups[Number(!active)];
  $('audit-switch').onclick=()=>selectAuditGroup(true);
  $('audit-current').onclick=()=>selectAuditGroup(false);
  if(active)audit.prepend($('audit-switch'));
  audit.hidden=false;
  const group=$('additional-habitat-switch');
  const current=group.querySelector('.dataset-name'),other=$('additional-habitat-link');
  current.textContent=groups[Number(active)];
  other.textContent=groups[Number(!active)];
  if(active)group.prepend(other);
  group.hidden=false;
  $('group-guide').hidden=false;
  if(active)document.querySelector('#habitat-picker > .note').textContent='この一覧では標高を使いません。環境ごとの条件は「？」で確認できます。';
  $('additional-habitat-update').hidden=false;
  $('habitat-context-method').hidden=false;
  $('toc-habitat-context').hidden=false;
  $('unisolated-marsh-copy').hidden=true;
  $('building-proxy-source').hidden=false;
  if(!active)return;
  state.modelVersion=spatial.data.model;
  $('water-proxy-method').hidden=true;
  for(const key of ['guide','method'])document.querySelector('[data-elevation-copy="'+key+'"]').parentElement.hidden=true;
  for(const [key,text] of Object.entries({
    'guide-example':'たとえば「平地～里山の水辺」では、里山の条件を満たし、水域から選んだ距離以内にある場所を候補にします。',
    comparison:'土地被覆、水域からの距離、植生図、建物分布を組み合わせる。',
    exports:'欧州委員会JRCの建物分布に基づく情報はCC BY 4.0です。建物がある場所の候補面積を記録します。',
    'source-title':'標高',
    source:'標高データは「森林・草地など」の標高条件と発表資料に使用しています。',
    'source-procedure':'に従って利用します。',
  }))for(const node of document.querySelectorAll('[data-elevation-copy="'+key+'"]'))node.textContent=text;
  $('footer-approval-label').textContent='発表資料の標高データ';
  $('footer-attribution').textContent='測量法に基づく国土地理院長承認（使用）R 8JHs 623';
  $('footer-approval').hidden=false;
}
function initElevation(params){
  if(!spatial?.profile.elevation)return;
  state.elevationStepM=100;state.modelVersion=spatial.data.model;Object.assign(state,elevationThresholds({lowlandMax:params.get('lowlandMax'),mountainMin:params.get('mountainMin')}));
  renderElevationControls();$('elevation-preview-notice').hidden=!spatial.profile.preview;if(spatial.profile.preview&&spatial.profile.waterProxy)$('elevation-preview-notice').textContent='海岸・川沿いの推定条件を確認する試作版です。';$('elevation-update').hidden=false;
  const copy={method:'平地・低山地・山地などの記述は、選択した標高の範囲で近似します。平地側の上限と山地側の下限を100m刻みで変更でき、境界の間を低山地側として扱います。初期値は200m・800mです。地形分類や地域ごとの植生帯を確定する基準ではありません。標高データが欠けている画素は、高さの条件が必要な環境の候補から除外します。',guide:'「標高の基準」で平地側の上限と山地側の下限を100m刻みで変更できます。初期値は200m・800mです。選んだ基準は地図・面積・比較・保存に共通で適用します。標高データが欠けている場所は、高さの条件が必要な環境の候補には含めません。','guide-controls':'距離や標高は「詳細条件」で変更できます。','guide-distance-title':'距離・標高の条件','guide-example':'たとえば「低山地の水辺の草原」は、草地、水域からの距離、低山地の標高を組み合わせます。','advanced-distance':'距離と標高の基準は、その条件を使う生息環境に適用します。',comparison:'土地被覆、距離、植生図などを組み合わせ、標高が必要な環境には選んだ標高の基準を使う。',exports:'保存結果には選んだ標高の基準を記録します。',source:!spatial.profile.approval?'標高機能は承認待ちのローカル確認用です。':spatial.data.elevationApproval.attribution+'。国土地理院の数値標高モデル10mを加工し、100m刻みの標高帯別集計として使用しています。','source-title':'標高','map-source':' 標高：'+(!spatial.profile.approval?'国土地理院（確認用）':spatial.data.elevationApproval.attribution),'source-procedure':!spatial.profile.approval?'の承認後に一般公開します。':'に従って利用します。',calculation:' 標高は100m刻みの帯ごとに集計します。選んだ基準で高さの範囲を判定し、土地被覆・距離・植生と併せて条件を満たす画素を選びます。',missing:' 高さの条件が必要な環境では、標高データが欠けている画素を候補面積に含めません。欠損面積は別に表示します。'};
  if(spatial.profile.waterProxy){
    const prefectures=spatial.data.waterProxyTrialPrefectures||[];
    if(prefectures.length)$('elevation-preview-notice').textContent='海岸・川沿いの部分試算：'+prefectures.map(p=>catalog.prefectures[p-1]).join('、')+'の一部。';
    Object.assign(copy,{comparison:'海岸と川沿いの一部は行政区域と土地被覆から推定',exports:'海岸・川沿いの推定条件を集計結果に記載します。標高は100m刻みで集計しています。'});
    $('water-proxy-method').textContent='海岸は行政区域データの海側の外縁からの距離を使います。川は土地被覆の水域のうち、幅に対して細長く続く部分を推定します。草地や裸地など、各環境に対応した土地被覆と組み合わせて候補を集計します。';
    $('water-proxy-source-title').hidden=false;
    $('water-proxy-source').hidden=false;
    $('water-proxy-source').textContent='海岸は国土数値情報・行政区域2025年版を、川はJAXAの土地被覆2024JPN_v25.04の水域を加工。海岸線2006年（C23）と河川2006～2009年（W05）は使用していません。';
  }
  if(spatial.profile.habitatContext){
    $('habitat-context-update').hidden=false;
    if(spatial.data.jmpMetadata){
      const link=$('jmp-metadata-link');
      link.href='./metadata.xml';
      link.hidden=false;
    }
    const trial=spatial.data.habitatContextTrialPrefectures||[];
    if(spatial.profile.preview)$('elevation-preview-notice').textContent=trial.length?'追加した環境条件の部分試算です。':'追加した環境条件を確認する全国試作版です。';
    $('habitat-context-method').hidden=false;
    $('toc-habitat-context').hidden=false;
    $('building-proxy-source').hidden=!spatial.data.buildingContext;
    copy.comparison=spatial.data.buildingContext?'里山や建物など、一部の環境は複数のデータから推定':'里山など、一部の環境は複数のデータから推定';
    copy.exports='候補地の面積と推定に使った条件を保存できます。'+(spatial.data.buildingContext?'建物内の床面積は含まれません。':'');
  }
  for(const node of document.querySelectorAll('[data-elevation-copy]'))node.textContent=copy[node.dataset.elevationCopy]||node.textContent;
  if(spatial.profile.approval&&!spatial.profile.preview){
    $('footer-attribution').textContent=spatial.profile.approval.attribution;
    $('footer-approval').hidden=false;
  }
  $('lowland-max').onchange=()=>applyElevationThresholds({...state,lowlandMax:Number($('lowland-max').value)});
  $('mountain-min').onchange=()=>applyElevationThresholds({...state,mountainMin:Number($('mountain-min').value)});
  $('reset-elevation').onclick=()=>{applyElevationThresholds(DEFAULT_ELEVATION_THRESHOLDS);$('lowland-max').focus({preventScroll:true});};
}
function changeSpecies(id){const s=byId(id);if(!s||!searchableSpecies(s))return;const request=++selectionRequest;pendingHabitatFilter=null;withSpecies([id],()=>{selected=s;$('species-change').hidden=true;renderSearch();renderSelected();renderMap(true);renderGenus();saveURL();},()=>request===selectionRequest);}
function toggleComparison(id){
  if(comparison.includes(id))return withSpecies([],()=>{comparison=comparison.filter(x=>x!==id);updateCompareButton();renderCompare();saveURL();});
  if(comparison.length>=comparisonLimit){toast(`比較できるのは${comparisonLimit}種までです。先に種を外してください。`);return;}
  return withSpecies([id],()=>{if(!comparison.includes(id)&&comparison.length<comparisonLimit)comparison.push(id);updateCompareButton();renderCompare();saveURL();});
}
function renderCompare(){
  if(view!=='compare')return;
  const series=comparison.map(byId).filter(Boolean).map(s=>effective(s)).map(s=>({s,a:summarize(catalog,s,state)})).sort((a,b)=>(b.a.area??-1)-(a.a.area??-1));
  const max=Math.max(0,...series.map(x=>x.a.area||0));
  const chips=$('comparison-chips');
  const activeChip=document.activeElement.closest('#comparison-chips [data-remove]');
  const chipIndex=activeChip?[...chips.querySelectorAll('[data-remove]')].indexOf(activeChip):-1;
  chips.innerHTML=series.map(({s})=>`<span class="chip">${esc(s.name)}<button type="button" class="help-close" data-remove="${s.id}" aria-label="${esc(s.name)}を比較から外す"><svg aria-hidden="true"><use href="#close-icon"/></svg></button></span>`).join('');
  $('comparison-scope').hidden=!series.length;
  $('comparison-scope').querySelector('button').hidden=state.scope!=='recorded';
  $('comparison-scope').querySelector('span').textContent=scopeLabel(scopeOption())+'。'+(state.scope==='recorded'?'分布記録により、種ごとに対象範囲が異なる場合があります。':'同じ範囲で比べます。既知の分布外にも候補地が示されることがあります。');
  $('comparison-chart').innerHTML=series.map(({s,a},i)=>`<div class="bar-row"><div class="bar-name"><strong>${esc(s.name)}</strong><small>${esc(s.scientific)}</small></div><div class="bar-track" role="img" aria-label="${esc(s.name)} ${displayResult(a)}${a.area==null?'':' '+unit()}">${a.area>0?`<div class="bar-fill" style="width:${a.area/max*100}%;background:${['#147d85','#246d9c','#356088','#586da1','#667c9b','#4b898c','#286173','#536b72'][i%8]}"></div>`:''}</div><div class="bar-value">${displayResult(a)}${a.area==null?'':` <small>${unit()}</small>`}</div></div>`).join('');
  const environment=(s,a)=>{
    const labels=spatial?selectedRules(s,spatial.data.rules[s.id]||[],state).map(r=>r.label||r.id).join(' / '):'';
    const selected=labels?`<p class="note">選択した生息環境：${esc(labels)}</p>`:'';
    const areas=s.classes.map(c=>{
      const area=a.area==null?displayResult(a):fmt(a.areas[c])+' '+unit();
      return `<div class="environment-row"><span>${esc(catalog.classes[c])}</span><span>${area}</span></div>`;
    }).join('');
    return selected+(areas||displayResult(a));
  };
  const mobile=compactLayout.matches;
  const desktopBody=$('comparison-table'),mobileItems=$('comparison-mobile-items');
  const detailGroups='#comparison-table details, #comparison-mobile-items details';
  const openIds=new Set([...document.querySelectorAll(detailGroups)].filter(detail=>detail.open).map(detail=>detail.dataset.speciesId));
  const focusedDetails=document.activeElement.closest('summary')?.parentElement;
  const focusedSpecies=focusedDetails?.matches(detailGroups)?focusedDetails.dataset.speciesId:null;
  $('comparison-desktop').hidden=mobile||!series.length;
  $('comparison-mobile').hidden=!mobile||!series.length;
  desktopBody.innerHTML=mobile?'':series.map(({s,a})=>`
    <tr>
      <th scope="row">${esc(s.name)}<br><em>${esc(s.scientific)}</em></th>
      <td>${displayResult(a)} ${a.area==null?'':unit()}</td>
      <td>${a.prefs.length}</td>
      <td><details class="comparison-details" data-species-id="${esc(s.id)}"${openIds.has(String(s.id))?' open':''}><summary>土地被覆 ${s.classes.length}区分</summary>${environment(s,a)}</details></td>
      <td>${esc(s.pending.join('、')||'なし')}</td>
    </tr>`).join('');
  mobileItems.innerHTML=mobile?series.map(({s,a})=>`
    <details class="comparison-species" data-species-id="${esc(s.id)}"${openIds.has(String(s.id))?' open':''}>
      <summary><strong>${esc(s.name)}</strong><span>${displayResult(a)}${a.area==null?'':' '+unit()}</span></summary>
      <div class="comparison-species-detail">
        <p class="note">対象県数 ${a.prefs.length}県</p>
        ${environment(s,a)}
        <p class="note">未評価の条件：${esc(s.pending.join('、')||'なし')}</p>
      </div>
    </details>`).join(''):'';
  if(focusedSpecies)(mobile?mobileItems:desktopBody).querySelector(`[data-species-id="${focusedSpecies}"] summary`)?.focus({preventScroll:true});
  if(activeChip){
    const buttons=[...chips.querySelectorAll('[data-remove]')];
    const next=buttons.find(button=>button.dataset.remove===activeChip.dataset.remove)??buttons[Math.min(chipIndex,buttons.length-1)]??$('compare-choice');
    next.focus();
  }
  $('export-csv').disabled=!series.length;
  $('export-csv').hidden=!series.length;
  $('next-species').hidden=series.length!==1;
  renderPicker();
  const shortcut=$('use-map-species');
  if(series.length&&document.activeElement===shortcut)$('compare-choice').focus({preventScroll:true});
  $('comparison-empty').hidden=series.length>0;
  $('comparison-chart').hidden=!series.length;
  shortcut.hidden=series.length>0||!searchableSpecies(selected);
  shortcut.textContent=selected.name+'を比較に追加';
}
function downloadFile(name,rows){const url=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8;'}));const link=document.createElement('a');link.href=url;link.download=name+'.csv';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('CSVの保存を開始しました');}
const csvHeader=['選択した生息環境','環境ID','和名','学名','JSC学名','環境','候補面積','面積単位','対象地域','分布条件','対象県数','評価状態','未評価条件','分類取得日','JSC版','土地被覆版','モデル','面積の定義','出典・利用条件','地域区分の注記','計算条件の限界','使用した土地被覆','除外した土地被覆','平地側の上限_m','山地側の下限_m'];
function exportRow(s,a,environment,area,region){return [spatial?selectedRules(s,spatial.data.rules[s.id]||[],state).map(r=>r.label||r.id).join(' / '):'すべて',spatial?selectedRules(s,spatial.data.rules[s.id]||[],state).map(r=>r.id).join(' / '):'',s.name,s.scientific,s.catalogScientific,environment,area==null?resultValue(a):(area*(state.unit==='ha'?100:1)).toFixed(3),unit(),region,state.scope==='recorded'?(spatial?.data.geography?'記録のある本土・島に限定':'記録県に限定'):'環境のみ',a.prefs.length,a.status,s.pending.join(' / '),catalog.date,catalog.jsc.version,catalog.landcover,spatial?spatial.data.model:MODEL,'収録範囲の該当画素。'+conditionLabel()+'。土地被覆の欠損等を除く。',(spatial?.data.source||PUBLIC_SOURCES)+' / '+(spatial?.data.license||PUBLIC_LICENSES)+' / '+heldLayers(spatial?.profile),a.geography?geographicNote(spatial?.data.geography,a.geography):'県全域',spatial?selectedRules(s,spatial.data.rules[s.id]||[],state).map(r=>r.label+'：'+(r.supported===false?'未評価・'+r.pending.join('、'):r.limitations.join('、'))).join(' / '):'',s.classes.map(c=>catalog.classes[c]).join(' / '),state.excludedClasses.map(c=>catalog.classes[c]).join(' / '),state.elevationStepM===100?state.lowlandMax:'',state.elevationStepM===100?state.mountainMin:''];}
function appendSpeciesRows(rows,species,summary,region,{includeLandcover=true}={}){
  rows.push(exportRow(species,summary,'合計',summary.area,region));
  if(!includeLandcover)return;
  for(const cover of species.classes){
    const area=summary.area==null?null:summary.areas[cover];
    rows.push(exportRow(species,summary,catalog.classes[cover],area,region));
  }
}
function downloadSpeciesCsv(ids,fileName,options){
  const rows=[csvHeader],region=targetRegion();
  for(const id of ids){
    const species=effective(byId(id));
    appendSpeciesRows(rows,species,summarize(catalog,species,state),region,options);
  }
  downloadFile(fileName+'-'+catalog.date,rows);
}
function downloadCompare(){
  downloadSpeciesCsv(comparison,'spider-habitat-comparison',{includeLandcover:false});
}
function downloadEnvironment(ids){
  downloadSpeciesCsv(ids,'spider-habitat-environments');
}
async function downloadPrefectures(){
  const button=$('export-prefectures'),label=button.textContent,signature=JSON.stringify([selected.id,state]);
  button.disabled=true;
  button.textContent='準備中…';
  try{
    await spatial.ensureSpecies([selected.id],{...state,queryFull:true});
    if(signature!==JSON.stringify([selected.id,state])){
      toast('条件が変わりました。もう一度保存してください。');
      return;
    }
    const rows=[csvHeader],ids=prefecturesFor(catalog,state.region,state.pref,'environment',selected);
    const species=effective(selected);
    for(const pref of ids){
      const summary=summarize(catalog,selected,{...state,pref:String(pref)});
      appendSpeciesRows(rows,species,summary,catalog.prefectures[pref-1]);
    }
    downloadFile('spider-habitat-prefectures-'+catalog.date,rows);
  }catch(error){
    toast('データを読み込めませんでした。もう一度保存してください。');
    console.error(error);
  }finally{
    button.disabled=false;
    button.textContent=label;
  }
}
function renderExportScope(){
  if(view!=='export')return;
  const habitats=habitatFilter===null?allHabitatsLabel():selectedHabitatNames().join('、')||'未選択';
  const scope=selected.name+' / '+scopeLabel(scopeOption())+' / '+unit();
  $('export-scope-summary').innerHTML=scope.split(' / ').map(part=>'<span class="quantity">'+esc(part)+'</span>').join(' / ');
  $('export-habitat-summary').textContent='生息環境：'+habitats;
  renderRange($('export-bounds'),map?.bounds());
  $('export-name').textContent=selected.name;
  $('export-comparison').disabled=!comparison.length;
  $('compare-total-link').hidden=!comparison.length;
  $('export-comparison-hint').hidden=Boolean(comparison.length);
  syncGeoJSONControls();
}
function renderRange(target,b){
  if(!b){target.textContent='地図で保存する範囲を表示してください。';return;}
  const axis=(name,start,end)=>{
    const span=document.createElement('span');
    span.className='quantity';
    span.textContent=name+' '+start.toFixed(2)+'～'+end.toFixed(2)+'°';
    return span;
  };
  target.replaceChildren('保存する範囲：',axis('東経',b.west,b.east),' / ',axis('北緯',b.south,b.north));
}
let checkingRange=false;
function refreshRange(){
  if(!selectExportArea||!map)return;
  if(checkingRange)geoController?.abort();
  renderRange($('range-bounds'),map.bounds());
  if(!geoController)setGeoJSONStatus('');
}
const pendingSpecies=new Set();
let pickerMatches=[];
function updatePicker(){
  const count=pendingSpecies.size,remaining=comparisonLimit-comparison.length-count;
  const extra=pickerMatches.filter(s=>!pendingSpecies.has(s.id)).length;
  $('compare-choice-text').textContent=count?count+'種を選択中':'種を選択';
  $('compare-add-button').disabled=!count;
  $('compare-add-button').textContent=count?count+'種を追加':'種を追加';
  $('compare-select-all').disabled=!extra||extra>remaining;
  $('compare-clear').disabled=!count;
  $('compare-progress').textContent=remaining?'あと'+remaining+'種まで選べます'+
    (extra>remaining?'。一括選択するには検索結果を絞ってください。':''):'比較できる種の上限に達しました。';
  for(const input of $('compare-options').querySelectorAll('input')){
    input.checked=pendingSpecies.has(input.value);
    input.disabled=!input.checked&&!remaining;
  }
}
function renderPicker(){
  const options=$('compare-options');
  const existing=new Set(comparison);
  for(const id of pendingSpecies){
    const s=byId(id);
    if(existing.has(id)||!searchableSpecies(s))pendingSpecies.delete(id);
  }
  if(pendingSpecies.size+comparison.length>comparisonLimit)pendingSpecies.clear();
  if($('compare-picker').open){
    const term=$('compare-search').value.normalize('NFKC').toLowerCase().trim();
    pickerMatches=matchingSpecies(term,compareGenus).filter(s=>!existing.has(s.id));
    options.innerHTML=pickerMatches.map(s=>`<label><input type="checkbox" value="${esc(s.id)}"><span>${esc(s.name)} <em>${esc(s.scientific)}</em></span></label>`).join('')||'<p class="note">追加できる種がありません。</p>';
    options.scrollTop=0;
  }else{
    pickerMatches=[];
    options.replaceChildren();
  }
  updatePicker();
}
async function addCheckedSpecies(){
  const ids=[...pendingSpecies];
  if(!ids.length)return;
  $('compare-choice').focus({preventScroll:true});
  $('compare-picker').open=false;
  await withSpecies(ids,()=>{
    const next=[...new Set([...comparison,...ids])];
    if(next.length>comparisonLimit||ids.some(id=>!pendingSpecies.has(id)))return;
    comparison=next;
    pendingSpecies.clear();
    $('compare-search').value='';
    updateCompareButton();
    renderCompare();
    saveURL();
    if(view==='compare')$('compare-choice').focus({preventScroll:true});
  });
}
function renderGenus(){
  if(!compareGenus&&!$('compare-genus').open){$('compare-genus-choice-text').textContent='すべての属';$('compare-add-genus').disabled=true;return;}
  const genera=[...new Set(catalog.species.filter(searchableSpecies).map(s=>s.genus))].sort();
  if(!genera.includes(compareGenus))compareGenus='';
  $('compare-add-genus').disabled=!compareGenus;
  const genusLabel=genus=>{
    const name=Object.hasOwn(GENUS_NAMES,genus)?GENUS_NAMES[genus]:'';
    return (name?'<span>'+esc(name)+'</span> ':'')+'<em>'+esc(genus)+'</em>';
  };
  if($('compare-genus').open)$('compare-genus-options').innerHTML='<button type="button" data-genus="">すべての属</button>'+genera.map(g=>`<button type="button" data-genus="${esc(g)}">${genusLabel(g)}</button>`).join('');
  $('compare-genus-choice-text').innerHTML=compareGenus?genusLabel(compareGenus):'すべての属';
}
function chooseGenus(genus){compareGenus=genus;renderGenus();renderPicker();$('compare-genus').open=false;}
async function ensureMap(){if(map)return map;if(!mapPromise)mapPromise=(async()=>{if(!window.L)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='./vendor/leaflet/leaflet.js';script.onload=resolve;script.onerror=()=>{script.remove();reject(new Error('地図ライブラリを取得できません'));};document.head.append(script);});map=createHabitatMap(catalog,fmt,unit,refreshRange);map.setBasemap($('basemap').value);return map;})().catch(e=>{mapPromise=null;throw e;});return mapPromise;}
async function renderMap(fit=false){
  if(view!=='explore'){if(fit)mapViewport=false;return;}
  try{
    const m=await ensureMap();
    if(view!=='explore'){m.suspend();return;}
    m.resize();
    refreshRange();
    if(fit||!mapViewport)mapViewport=true;
    syncGeoJSONControls();
    await m.render({species:effective(selected),prefs:prefecturesFor(catalog,state.region,state.pref,state.scope,selected),fit,spatial,settings:{...state}});
  }catch(error){
    if(view!=='explore')return;
    const status=$('map-status'),retry=document.createElement('button');
    retry.type='button';
    retry.className='small-button';
    retry.textContent='地図を再読み込み';
    retry.onclick=async()=>{
      const wrap=$('map-wrap'),restoreFocus=document.activeElement===retry;
      if(restoreFocus)wrap.focus({preventScroll:true});
      status.textContent='地図を読み込んでいます…';
      await renderMap(fit);
      if(restoreFocus&&document.activeElement===wrap)status.querySelector('button')?.focus({preventScroll:true});
    };
    status.replaceChildren(document.createTextNode('地図を読み込めませんでした。'),retry);
    console.error(error);
  }
}
function syncGeoJSONControls(){
  const busy=Boolean(geoController);
  for(const id of ['export-geojson','save-map-geojson','check-range'])$(id).disabled=!spatial||!mapViewport||busy;
  $('finish-map-export').disabled=busy;
  for(const id of ['cancel-geojson','cancel-map-geojson'])$(id).hidden=!busy;
}
function setGeoJSONStatus(message){
  $('geojson-status').textContent=message;
  $('map-geojson-status').textContent=message;
}
async function downloadGeoJSON(countOnly=false){
  if(!spatial||geoController||!mapViewport)return;
  const settings=structuredClone(state),species={...selected},prefs=prefecturesFor(catalog,state.region,state.pref,state.scope,selected),bounds=map.bounds();
  if(!prefs.length){setGeoJSONStatus('対象県がありません。');return;}
  checkingRange=countOnly;
  geoController=new AbortController();syncGeoJSONControls();setGeoJSONStatus('候補区画を準備しています…');
  try{
    const result=await spatial.exportGeoJSON({prefs,bounds,species,settings,catalog,signal:geoController.signal,onProgress:(n,total)=>{setGeoJSONStatus(`候補区画を処理中 ${n} / ${total}`);}});
    if(geoController.signal.aborted)return;
    const content=JSON.stringify(result);
    if(content.length>64000000)throw new Error('出力が大きいため、地図を拡大してください。');
    if(countOnly){setGeoJSONStatus('保存対象は'+int.format(result.features.length)+'区画です。');return;}
    const url=URL.createObjectURL(new Blob([content],{type:'application/geo+json'}));
    const a=document.createElement('a');a.href=url;a.download='spider-candidates-'+species.id+'-'+catalog.date+'.geojson';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    setGeoJSONStatus(`${int.format(result.features.length)}区画を保存しました。`);}
  catch(error){setGeoJSONStatus(error.name==='AbortError'?'出力を中止しました。':error.message);}
  finally{checkingRange=false;geoController=null;syncGeoJSONControls();}
}
function explainSelection(previous,next){
  const notice=$('species-change');
  notice.hidden=!previous||previous.id===next.id;
  if(!notice.hidden){
    notice.querySelector('span').textContent=previous.name+'は選択した環境の対象外です。'+next.name+'に表示を切り替えました。';
  }
}
function goToCondition(id){
  $('condition-controls').open=true;
  if(id!=='habitat-choice')$('advanced-conditions').open=true;
  const target=$(id);
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'center'});
}
function initViewControls(){
  $('find-habitat').onclick=()=>goToCondition('habitat-choice');
  for(const button of document.querySelectorAll('[data-scope-jump]'))button.onclick=()=>{
    $('scope').value='environment';
    $('scope').dispatchEvent(new Event('change',{bubbles:true}));
    const target=view==='compare'?$('comparison-scope'):$('area-metrics');
    target.tabIndex=-1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
  };
  $('map-help').querySelector('.map-links').addEventListener('click',()=>{
    $('map-help').hidePopover();
    if($('map-wrap').classList.contains('map-expanded'))map.closeExpansion();
  },true);
  $('go-elevation').onclick=()=>goToCondition('mountain-min');
  document.querySelector('[data-result-jump]').onclick=()=>{
    const list=$('species-results');
    list.open=true;
    list.querySelector('summary').focus();
    list.scrollIntoView({block:'start'});
  };
  results=$('species-list');
  $('habitat-options').addEventListener('click',populateHabitatHelp);
  $('species-results').addEventListener('toggle',showSelected);
  $('by-genus').addEventListener('toggle',()=>{
    $('by-genus').querySelector('summary').textContent=$('by-genus').open||$('compare-add-genus').disabled?'属からまとめて選ぶ':'属からまとめて選ぶ（'+$('compare-genus-choice-text').textContent+'で絞り込み中）';
  });

  for(const picker of document.querySelectorAll('.species-picker')){
    picker.addEventListener('toggle',()=>{
      if(!picker.open)return;
      requestAnimationFrame(()=>{
        const panel=picker.querySelector('.picker-panel');
        if(!panel||!picker.open)return;
        const end=panel.getBoundingClientRect().bottom;
        const bottom=window.visualViewport?.height??innerHeight;
        if(end>bottom-12)window.scrollBy(0,Math.min(end-bottom+12,picker.getBoundingClientRect().top-8));
      });
    });
  }
}

async function init(){
  initViewControls();
  try{
    catalog=typeof DecompressionStream==='function'?await readCompressed('./data/search.json.gz',{bytes:300000,decodedBytes:3000000}):await (await fetch('./data/search.json')).json();
    if(catalog.schema!==1||catalog.model!==MODEL||catalog.species.length>2500)throw new Error('分類データとモデルの版が一致しません');
    for(const s of catalog.species){if(!/^\d{1,5}$/.test(s.id)||!Array.isArray(s.classes)||s.classes.some(c=>!Number.isInteger(c)||c<1||c>15))throw new Error('分類データが不正です');speciesById.set(s.id,s);searchIndex.set(s.id,[s.name,s.scientific,s.catalogScientific,s.family,s.familyJa,s.genus,...s.aliases].join(' ').normalize('NFKC').toLocaleLowerCase());}
    const capacity=comparisonCapacity(catalog.species);comparisonLimit=capacity.count;
    for(const node of document.querySelectorAll('[data-comparison-limit]'))node.textContent=String(comparisonLimit);
    $('comparison-limit').title=`収録データで最大の属 ${capacity.genus}（${capacity.count}種）を基準にしています`;
    const params=new URLSearchParams(location.search);state.excludedClasses=excludedClasses(params.get('excludeCover')||'');
    const releaseDate=document.documentElement.dataset.additionalHabitats;
    spatial=await loadSpatial(catalog,{additionalHabitats:Boolean(releaseDate)&&params.get('dataset')==='additional'});
    state.model=spatial?.profile.elevation?'elevation':spatial?'distance':'cover';state.distance=[100,250,500].includes(Number(params.get('distance')))?Number(params.get('distance')):250;$('distance').value=state.distance;state.region=Object.keys(REGION_NAMES).includes(params.get('region'))?params.get('region'):'all';state.pref=/^(?:[1-9]|[1-3][0-9]|4[0-7])$/.test(params.get('pref')||'')?params.get('pref'):'';state.scope=params.get('scope')==='environment'?'environment':'recorded';initElevation(params);initAdditionalHabitats(releaseDate);
    const eligible=spatial.profile.independentContext?catalog.species.filter(searchableSpecies):catalog.species;
    selected=eligible.find(s=>s.id===params.get('species')&&s.environmentCount>0)||eligible.find(s=>s.name==='ワスレナグモ'&&s.environmentCount>0)||eligible.find(s=>effectiveSpeciesForSearch(s).classes.length);
    comparison=restoreComparison(params.get('compare'),eligible,comparisonLimit);
    if(spatial){
      allHabitats=habitatList(spatial);
      const legacy=(params.get('habitats')||'').split(',').find(item=>item.split(':')[0]===selected.id)?.split(':')[1];
      const raw=params.has('habitat')?params.get('habitat'):legacy;
      habitatFilter=raw===undefined?null:raw.split('.').filter(id=>allHabitats.some(r=>r.id===id));
      state.habitats=habitatSelection(spatial.data.rules,habitatFilter);
      if(!searchableSpecies(selected))selected=catalog.species.find(searchableSpecies)||selected;
    }
    explainSelection(byId(params.get('species')),selected);
    $('go-elevation').hidden=!spatial?.profile.elevation;
    state.unit=params.get('unit')==='ha'?'ha':'km2';$('unit').value=state.unit;
    const chooseAfterSwitch=location.hash==='#choose-habitat';
    const {next:initialView,fragment}=locationView();
    if(analysisViews.includes(initialView))await spatial.ensureSpecies([selected.id,...(['compare','export'].includes(initialView)?comparison:[])],state);
    $('region').value=state.region;$('scope').value=state.scope;renderPrefs();$('boot').hidden=true;$('workspace').hidden=false;
    renderPicker();
    const picker=$('compare-picker'),add=$('compare-add-button');
    picker.addEventListener('toggle',()=>{
      if(picker.open)picker.querySelector('.picker-panel').append(add);
      else picker.after(add);
      renderPicker();
    });
    const chart=$('comparison-chart');
    function updateChartFocus(){
      if(chart.scrollHeight>chart.clientHeight)chart.tabIndex=0;
      else chart.removeAttribute('tabindex');
    }
    new ResizeObserver(updateChartFocus).observe(chart);
    new MutationObserver(updateChartFocus).observe(chart,{childList:true});
    $('compare-genus').addEventListener('toggle',renderGenus);
    $('use-map-species').onclick=()=>toggleComparison(selected.id);
    compactLayout=matchMedia('(max-width:800px)');
    arrangeExplore();
    compactLayout.addEventListener('change',()=>{
      arrangeExplore();
      if(view==='compare'&&!spatial.needsSpecies(comparison,state))renderCompare();
    });
    history.scrollRestoration='manual';
    renderSearch();requestAnimationFrame(showSelected);updateCompareButton();setView(initialView,{range:history.state?.selectExportArea===true,fragment});
    observeNavigation();
    setupPageControls();
    animateDisclosures();
    window.addEventListener('popstate',event=>{
      const {next,fragment}=locationView();
      const range=event.state?.selectExportArea===true;
      if(next===view&&range===selectExportArea&&fragment){$(fragment.slice(1))?.scrollIntoView();return;}
      setView(next,{focus:true,range,fragment});
    });
    document.addEventListener('click',event=>{
      const link=event.target.closest('a[data-view]');
      if(!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
      setView(link.dataset.view,{push:true,focus:true,fragment:new URL(link.href).hash});
    });
    document.addEventListener('click',event=>{const el=event.target.closest('button');if(!el)return;if(el.dataset.view)setView(el.dataset.view,{push:true,focus:true});if(el.dataset.species)changeSpecies(el.dataset.species);if(el.dataset.remove)toggleComparison(el.dataset.remove);});
    const resetSearch=()=>{shown=50;$('species-list').scrollTop=0;$('species-list').scrollLeft=0;renderSearch();};
    if(matchMedia('(max-width:800px)').matches)$('species-results').open=false;
    $('search').addEventListener('input',()=>{$('species-results').open=true;resetSearch();});
    $('clear-habitat-search').onclick=()=>{applyHabitatFilter(null);$('search').focus();};
    $('clear-search').onclick=()=>{$('search').value='';resetSearch();$('search').focus();};
    $('species-list').addEventListener('click',event=>{if(event.target.closest('[data-species]')&&matchMedia('(max-width:800px)').matches){$('species-results').open=false;$('selected-name').focus();}});
    $('rule-tags').onclick=e=>{const button=e.target.closest('[data-cover]');if(!button)return;const c=Number(button.dataset.cover),next=new Set(state.excludedClasses);next.has(c)?next.delete(c):next.add(c);applyLandcoverFilter([...next],c);};
    $('reset-landcover').onclick=()=>{
      const firstCover=$('rule-tags').querySelector('[data-cover]');
      applyLandcoverFilter([],firstCover?.dataset.cover);
      if(!firstCover)$('landcover-heading').focus({preventScroll:true});
    };
    $('reset-common-landcover').onclick=()=>{
      applyLandcoverFilter([]);
      $('condition-controls').querySelector('summary').focus({preventScroll:true});
    };
    $('species-list').addEventListener('scroll',()=>{const el=$('species-list'),horizontal=el.scrollWidth>el.clientWidth+10,near=horizontal?el.scrollLeft+el.clientWidth>el.scrollWidth-200:el.scrollTop+el.clientHeight>el.scrollHeight-200;if(near&&el.dataset.more==='true'){shown+=50;renderSearch(true);}},{passive:true});
    const habitatDialog=$('habitat-picker');
    const habitatChoice=$('habitat-choice');
    habitatChoice.onclick=()=>{
      habitatDialog.showModal();
      renderHabitatPicker();
      habitatChoice.setAttribute('aria-expanded','true');
    };
    if(chooseAfterSwitch&&analysisViews.includes(initialView)){
      $('condition-controls').open=true;
      habitatChoice.click();
    }
    $('habitat-close').onclick=()=>habitatDialog.close();
    habitatDialog.addEventListener('close',()=>{
      habitatChoice.setAttribute('aria-expanded','false');
      habitatChoice.focus();
      if(view==='explore'&&(pendingHabitatFilter?.ids||habitatFilter)){
        $('species-results').open=true;
        if(compactLayout.matches){
          $('condition-controls').open=false;
          $('species-results').querySelector('summary').focus();
        }
      }
    });
    $('habitat-search').oninput=renderHabitatPicker;
    $('rule-audit-search').oninput=renderRuleAudit;
    $('habitat-options').onchange=event=>{const input=event.target;if(input.type!=='checkbox')return;const next=new Set((pendingHabitatFilter?pendingHabitatFilter.ids:habitatFilter)||[]);input.checked?next.add(input.value):next.delete(input.value);applyHabitatFilter([...next]);};
    $('habitat-all').onclick=()=>applyHabitatFilter(null);
    $('habitat-current').onclick=()=>applyHabitatFilter((spatial.data.rules[selected.id]||[]).map(r=>r.id));
    for(const id of ['region','pref','scope','unit','distance'])$(id).addEventListener('change',()=>{
      state[id]=id==='distance'?Number($(id).value):$(id).value;
      if(id==='region'){state.pref='';renderPrefs();}
      map?.closePopup();
      const refresh=()=>updateConditions([],()=>{
        renderGenus();renderSearch();renderSelected();renderCompare();renderExportScope();
        if(id!=='unit')renderMap(['region','pref','scope'].includes(id));
        saveURL();
      },{retry:refresh});
      refresh();
    });
    $('add-compare').onclick=async()=>{const id=selected.id,exists=comparison.includes(id);await toggleComparison(id);if(!exists&&comparison.includes(id))toast('面積比較に追加しました');};
    $('compare-add-button').onclick=addCheckedSpecies;
    $('compare-options').onchange=event=>{
      const input=event.target;
      if(input.checked)pendingSpecies.add(input.value);
      else pendingSpecies.delete(input.value);
      updatePicker();
    };
    $('compare-select-all').onclick=()=>{
      for(const s of pickerMatches)pendingSpecies.add(s.id);
      updatePicker();
    };
    $('compare-clear').onclick=()=>{pendingSpecies.clear();updatePicker();};
    $('compare-genus-options').onclick=e=>{
      const button=e.target.closest('[data-genus]');
      if(!button)return;
      chooseGenus(button.dataset.genus);
      $('compare-genus-choice').focus();
    };
    $('compare-current-genus').onclick=()=>{
      chooseGenus(selected.genus);
      $('compare-picker').open=true;
      $('compare-search').focus();
    };
    $('compare-add-genus').onclick=()=>{const genus=compareGenus;if(!genus){toast('比較する属を選んでください。');return;}const ids=catalog.species.filter(s=>s.genus===genus&&searchableSpecies(s)&&!comparison.includes(s.id)).map(s=>s.id);if(comparison.length+ids.length>comparisonLimit){toast(`${comparisonLimit}種を超えるため、比較中の種を外してから追加してください。`);$('compare-picker').open=true;return;}withSpecies(ids,()=>{for(const id of ids)if(!comparison.includes(id)&&comparison.length<comparisonLimit)comparison.push(id);updateCompareButton();renderCompare();saveURL();});};
    for(const id of ['compare-picker','compare-genus']){
      const picker=$(id);
      picker.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&!document.querySelector('.help-panel:popover-open')){
          picker.open=false;
          picker.querySelector('summary').focus();
        }
      });
      document.addEventListener('click',e=>{
        const opensPicker=id==='compare-picker'&&e.target.closest('#compare-current-genus');
        if(!opensPicker&&!picker.contains(e.target)&&!e.target.closest('.help-panel'))picker.open=false;
      });
    }
    $('export-csv').onclick=()=>withSpecies(comparison,downloadCompare);$('basemap').onchange=()=>{
      map?.setBasemap($('basemap').value);
    };
    $('choose-export-area').onclick=()=>setView('explore',{push:true,range:true});
    $('finish-map-export').onclick=()=>{
      selectExportArea=false;
      $('map-export-tools').hidden=true;
      $('map-wrap').focus({preventScroll:true});
      saveURL();
    };
    for(const id of ['export-geojson','save-map-geojson'])$(id).onclick=()=>downloadGeoJSON();
    $('check-range').onclick=()=>downloadGeoJSON(true);
    for(const id of ['cancel-geojson','cancel-map-geojson'])$(id).onclick=()=>geoController?.abort();

    $('compare-search').oninput=renderPicker;$('export-selected').onclick=()=>withSpecies([selected.id],()=>downloadEnvironment([selected.id]));$('export-comparison').onclick=()=>withSpecies(comparison,()=>downloadEnvironment(comparison));$('export-prefectures').onclick=downloadPrefectures;
  }catch(error){$('boot').hidden=false;$('boot').innerHTML='<p>初期データを読み込めませんでした。接続を確認して再読み込みしてください。</p><button id="retry-init" class="primary-button">再読み込み</button>';$('retry-init').onclick=()=>location.reload();console.error(error);}
}

async function initSlides({restoreFocus=false}={}){
  if(slidesStarted)return;
  slidesStarted=true;
  const presentation=$('presentation'),viewer=presentation.querySelector('.presentation-viewer');
  let status=$('presentation-status');
  if(!status){status=document.createElement('p');status.id='presentation-status';status.className='note';status.setAttribute('role','status');presentation.prepend(status);}
  presentation.hidden=false;viewer.hidden=true;status.hidden=false;status.textContent='発表資料を読み込んでいます…';
  try{const response=await fetch('./slides/manifest.json');if(!response.ok)throw new Error('発表資料の一覧を取得できません');const deck=await response.json();if(deck.pages!==20)throw new Error('発表資料の形式が一致しません');const demAttribution=deck.demFigures&&typeof deck.elevationApproval?.attribution==='string'?' '+deck.elevationApproval.attribution:'';if(deck.demFigures)$('presentation-rights-intro').textContent='標高を使った図を含みます。'+demAttribution;
    const zoom=$('slide-zoom'),frame=$('slide-frame');
    function setSlideZoom(large){
      frame.classList.toggle('enlarged',large);
      if(large)frame.tabIndex=0;
      else frame.removeAttribute('tabindex');
      zoom.textContent=large?'全体を表示':'スライドを拡大';
      frame.scrollTo(0,0);
    }
    zoom.onclick=()=>setSlideZoom(!frame.classList.contains('enlarged'));
    let page=1;const show=()=>{setSlideZoom(false);$('presentation-slide').src=`./slides/page-${String(page).padStart(2,'0')}.png`;$('presentation-slide').alt=`発表資料 ${page}ページ目`;$('slide-page').textContent=`${page} / ${deck.pages}`;$('slide-rights-note').textContent=page===4?'引用図：右側の図は国立環境研究所（2020）図1。一般的なSDMが出現記録と環境情報を結ぶのに対し、本研究は図鑑の環境条件と広域記録から候補地を作る点が異なります。':([6,9,10,11,12].includes(page)?(deck.demFigures?'発表時の研究結果です。現在のWeb版とは計算方法が異なります。':'標高を使った研究結果の図は、Web配信条件の確認待ちのため掲載を保留しています。'):'');$('slide-prev').disabled=page===1;$('slide-next').disabled=page===deck.pages;};
    $('slide-prev').onclick=()=>{if(page>1){page--;show();}};$('slide-next').onclick=()=>{if(page<deck.pages){page++;show();}};show();viewer.hidden=false;status.hidden=true;if(restoreFocus)$('slide-next').focus({preventScroll:true});
  }catch(error){
    slidesStarted=false;
    const retry=document.createElement('button');retry.id='retry-presentation';retry.type='button';retry.className='secondary-button';retry.textContent='発表資料を再読み込み';retry.onclick=()=>initSlides({restoreFocus:true});
    status.replaceChildren(document.createTextNode('発表資料を読み込めませんでした。接続を確認して、もう一度お試しください。 '),retry);
    console.error('発表資料を読み込めませんでした',error);
  }
}
init();
