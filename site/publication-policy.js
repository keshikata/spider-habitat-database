import {ELEVATION_STRATA} from './elevation.js';

// The scientific rule definitions are retained for search; held layers never
// contribute to the public map, area totals, or downloaded results.
export const PUBLICATION_POLICY='public-without-dem-coast-river-2026-10-09';
export const ELEVATION_PUBLICATION_POLICY='public-with-elevation-without-coast-river-2026-10-13';
export const ELEVATION_PREVIEW_POLICY='local-elevation-ready-2026-10-13';
export const WATER_PREVIEW_POLICY='local-elevation-water-proxy-v1';
export const HABITAT_CONTEXT_PUBLICATION_POLICY='public-elevation-and-habitat-context-2026-12-02';
export const HABITAT_CONTEXT_METHOD='habitat-context-v1';
export const HABITAT_CONTEXT_MODEL='spatial-exploration-1.4.0-habitat-context-v1';
export const HABITAT_CONTEXTS={'alpine':1,'subalpine':2,'satoyama':4,'island':8,'marsh-near':32,'building':64,'building-near':128,'urban-building-near':256,'urban-disturbed':512};
export const HABITAT_CONTEXT_COUNT=1024;
export const ADDITIONAL_HABITAT_POLICY='public-independent-habitat-context-v1';
export const ADDITIONAL_HABITAT_MODEL='spatial-exploration-1.4.0-independent-context-v1';
export const ADDITIONAL_HABITAT_IDS=new Set('H004 H048 H050 H058 H091 H092 H093 H094 H095 H110 H112 H156 H162 H163 H164 H165 H168 H170 H172 H173 H178'.split(' '));
const ADDITIONAL_HABITAT_MASK=1|2|4|64|128|256|512;
export const WATER_PROXY_METHOD='n03-2025-and-jaxa-2024-water-v1';
export const ELEVATION_METHOD={id:'adjustable-altitude-proxy-2026-10-13',stepM:100,upperOpenM:3000,missingBucket:31,defaultThresholds:{lowlandMax:200,mountainMin:800},bands:[...Array.from({length:30},(_,i)=>i===0?'100m未満':`${i*100}m以上${(i+1)*100}m未満`),'3000m以上','標高欠損'],limitation:'平地・低山地・山地の記述を、利用者が選んだ標高帯で近似します。地形の分類や地域ごとの植生帯を判定した結果ではありません。'};
export const ELEVATION_OUTPUTS=['web_map','spatial_json','csv','geojson','presentation_figures'];
export const PUBLIC_SOURCES='JAXA HRLULC 2024JPN_v25.04 を加工（補助情報：農林水産省 筆ポリゴン2022年度、© OpenStreetMap contributors）; 国土数値情報 行政区域2025（国土交通省、CC BY 4.0）を加工; 環境省生物多様性センター 現存植生図2024（CC BY 4.0）を加工; Japan Spider Catalog (2026), ver. 2.0.7, https://japan-spider-catalog.pages.dev/ (accessed 2026-10-08) の分類・分布記録を本サイトで加工; 小野展嗣・緒方清人 (2018) 日本産クモ類生態図鑑 自然史と多様性、東海大学出版部; 分類対応：World Spider Catalog (2026), Natural History Museum Bern';
export const PUBLIC_LICENSES='JAXA https://earth.jaxa.jp/ja/data/policy/ ; 行政区域・植生 CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ ; JSC 出典・加工表示 https://japan-spider-catalog.pages.dev/ ; WSC分類対応 CC BY-NC-SA 4.0 https://creativecommons.org/licenses/by-nc-sa/4.0/';
export const HELD_LAYERS='標高・海岸線距離・河川距離のデータは配布対象外';
export function elevationApproval(approval){
  if(!approval||approval.status!=='approved'||approval.authority!=='国土地理院'||approval.article!==30||typeof approval.number!=='string'||!approval.number.trim()||approval.number.length>100||/[<>\r\n]/.test(approval.number)||!/^\d{4}-\d{2}-\d{2}$/.test(approval.issuedOn||'')||approval.site!=='https://spider-habitat-atlas.pages.dev/'||!/^[a-f0-9]{64}$/.test(approval.receiptSHA256||'')||!Array.isArray(approval.outputs)||!ELEVATION_OUTPUTS.every(v=>approval.outputs.includes(v))||typeof approval.attribution!=='string'||!approval.attribution.includes(approval.number)||approval.attribution.length>1000)throw new Error('標高の公開承認と対象範囲を確認してください');
  return {status:'approved',authority:approval.authority,article:30,number:approval.number,issuedOn:approval.issuedOn,site:approval.site,receiptSHA256:approval.receiptSHA256,outputs:ELEVATION_OUTPUTS.slice(),attribution:approval.attribution};
}
export function publicationProfile(data,{allowLocalPreview=false}={}){
  if(data.dem===false&&data.localOnly===false&&data.publicationPolicy===PUBLICATION_POLICY)return {elevation:false,preview:false,policy:PUBLICATION_POLICY};
  if(data.dem===false&&data.localOnly===false&&data.publicationPolicy===ADDITIONAL_HABITAT_POLICY&&data.schema===5&&data.model===ADDITIONAL_HABITAT_MODEL&&data.buildingContext&&!data.waterProxyMethod&&!data.elevationApproval)return {elevation:false,preview:false,policy:ADDITIONAL_HABITAT_POLICY,habitatContext:true,independentContext:true};
  const publicContext=data.dem===true&&data.localOnly===false&&data.publicationPolicy===HABITAT_CONTEXT_PUBLICATION_POLICY&&data.habitatContextMethod===HABITAT_CONTEXT_METHOD&&data.waterProxyMethod===WATER_PROXY_METHOD;
  const localWater=allowLocalPreview&&data.dem===true&&data.localOnly===true&&data.publicationPolicy===WATER_PREVIEW_POLICY&&data.waterProxyMethod===WATER_PROXY_METHOD;
  const waterProxy=localWater||publicContext;
  const preview=localWater||allowLocalPreview&&data.dem===true&&data.localOnly===true&&data.publicationPolicy===ELEVATION_PREVIEW_POLICY;
  if(!preview&&!publicContext&&!(data.dem===true&&data.localOnly===false&&data.publicationPolicy===ELEVATION_PUBLICATION_POLICY))throw new Error('配信用データの公開条件が不正です');
  if(data.schema!==6||data.strata!==1572864*32||data.elevationStepM!==100||JSON.stringify(data.elevationMethod)!==JSON.stringify(ELEVATION_METHOD)||JSON.stringify(data.elevationBands)!==JSON.stringify(ELEVATION_METHOD.bands)||data.elevationFilter!=='required')throw new Error('標高の判定方法が一致しません');
  const approval=preview&&!waterProxy?null:elevationApproval(data.elevationApproval);
  const habitatContext=waterProxy&&data.habitatContextMethod===HABITAT_CONTEXT_METHOD;
  if(data.habitatContextMethod&&!habitatContext)throw new Error('追加の生息環境の配信条件が不正です');
  if(publicContext&&(!data.buildingContext||data.habitatContextTrialPrefectures?.length||data.waterProxyTrialPrefectures?.length||!validJmpMetadata(data.jmpMetadata)))throw new Error('全国版の出典とメタデータを確認してください');
  return {elevation:true,preview,policy:data.publicationPolicy,approval,...(waterProxy?{waterProxy:true}:{}),...(habitatContext?{habitatContext:true}:{})};
}
export function validJmpMetadata(info){
  return Boolean(info?.file==='metadata.xml'&&/^[a-f0-9]{64}$/.test(info.sha256)&&Number.isSafeInteger(info.bytes)&&info.bytes>0&&info.bytes<=65536);
}
export function heldLayers(profile){if(profile?.independentContext)return '追加環境の計算には標高・海岸線距離・河川距離を使用していません';if(profile?.waterProxy)return '国土数値情報の海岸線・河川の距離データは配布対象外';return profile?.elevation?'海岸線距離・河川距離のデータは配布対象外':HELD_LAYERS;}
export function requiresElevation(rule){
  return Array.isArray(rule.elevation)&&![0,1,2,3].every(band=>rule.elevation.includes(band));
}
export function publicationRule(rule,profile={elevation:false}){
  if(profile.independentContext&&(!ADDITIONAL_HABITAT_IDS.has(rule.id)||!rule.contextFlag||(rule.contextFlag&ADDITIONAL_HABITAT_MASK)!==rule.contextFlag||rule.coast||rule.river||rule.waterProxy||rule.elevationRequired||requiresElevation(rule)))return {...rule,supported:false};
  const elevation=requiresElevation(rule)&&!profile.elevation;
  const proxy=profile.waterProxy&&rule.supported&&rule.waterProxy;
  const distances=[...(rule.coast&&proxy!=='n03-coast'?['海岸線への距離']:[]),...(rule.river&&proxy!=='jaxawater-river'?['河川への距離']:[])];
  const held=[...(elevation?['標高条件']:[]),...distances,...(rule.contextFlag&&!profile.habitatContext?['複数データによる推定']:[])];
  if(!held.length){
    if(profile.elevation&&requiresElevation(rule))return {...rule,elevationRequired:true,proxy:true,publicationHold:[],limitations:[...new Set([...(rule.limitations||[]).filter(v=>!v.startsWith('標高条件は未実装')),ELEVATION_METHOD.limitation])]};
    return {...rule,publicationHold:[]};
  }
  const reasons=[...(rule.contextFlag&&!profile.habitatContext?['追加した推定条件はローカルで確認中']:[]),...(elevation?['標高条件を判定できないため計算を保留（標高データの利用条件も確認待ち）']:[]),...(distances.length?[distances.join('・')+'は配布条件の確認待ち']:[])];
  return {...rule,supported:false,classes:[],baseClasses:[],publicationHold:held,
    pending:[...new Set([...reasons,...(rule.pending||[])])],limitations:[...new Set([...reasons,...(rule.limitations||[]).filter(v=>!elevation||!v.startsWith('標高条件は未実装'))])]};
}
// Marginalize withheld dimensions. Their original values cannot be recovered
// from the public counts; the remaining dimensions retain their exact counts.
export function publicStratum(key,profile={elevation:false}){
  const native=key%ELEVATION_STRATA;
  if(profile.independentContext){
    const context=Math.floor(key/ELEVATION_STRATA)&ADDITIONAL_HABITAT_MASK;
    return context*ELEVATION_STRATA+(native&(960|12));
  }
  const context=profile.habitatContext?key-native:0;
  return context+(native & ~((profile.waterProxy?0:3072|196608)|(profile.elevation?0:48)));
}
export function projectEntries(entries,profile){
  const sums=new Map();for(const [key,value] of entries){const k=publicStratum(Number(key),profile);sums.set(k,(sums.get(k)||0)+value);}
  return [...sums].sort((a,b)=>a[0]-b[0]);
}
export function projectFlat(flat,profile){
  const pairs=[];for(let i=0;i<flat.length;i+=2)pairs.push([flat[i],flat[i+1]]);
  return projectEntries(pairs,profile).flat();
}
