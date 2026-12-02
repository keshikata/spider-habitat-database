import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {validateDelivery,deliveryAssets} from '../site/delivery.js';
import {checkQueryDelivery} from './check-query-delivery.mjs';
import {publicStratum,publicationRule,publicationProfile} from '../site/publication-policy.js';
import {verifyAssetDigest,APPLICATION_ASSETS} from './public-assets.mjs';
const out=path.resolve(process.argv[2]||'output/public-site'),spatial=path.resolve(process.argv[3]||'local/public-spatial'),slides=path.resolve(process.argv[4]||'local/public-presentation');
if(fs.existsSync(out)&&fs.readdirSync(out).length)throw new Error('Output must be a new empty directory');
const read=n=>JSON.parse(fs.readFileSync(path.join(spatial,n))),d=validateDelivery(read('delivery-manifest.json')),m=read('manifest.json');
function verified(info){
  if(path.basename(info.file)!==info.file)throw new Error('Invalid asset path');
  const b=fs.readFileSync(path.join(spatial,info.file));
  if(b.length!==info.bytes||createHash('sha256').update(b).digest('hex')!==info.sha256)throw new Error('Asset digest mismatch');
  if(!Number.isSafeInteger(info.decodedBytes)||info.decodedBytes<1||info.decodedBytes>128000000)throw new Error('Invalid decoded size');
  const decoded=gunzipSync(b,{maxOutputLength:info.decodedBytes});
  if(decoded.length!==info.decodedBytes)throw new Error('Decoded size mismatch');
  return JSON.parse(decoded);
}
const summary=verified(d.queryOnly?d.query.metadata:d.summary);
if(d.query?.catalogSHA256&&createHash('sha256').update(JSON.stringify(JSON.parse(fs.readFileSync('site/data/search.json')))).digest('hex')!==d.query.catalogSHA256)throw new Error('Catalog and scoped summaries differ');
const profile=publicationProfile(summary,{allowLocalPreview:process.argv.includes('--local-preview')});
if(profile.preview&&!out.startsWith(path.resolve('local')+path.sep))throw new Error('Pending elevation previews must stay under local/');
if(createHash('sha256').update(fs.readFileSync(path.join(spatial,'manifest.json'))).digest('hex')!==d.sourceManifestSHA256)throw new Error('Manifest digest mismatch');
const validAreas=areas=>Object.keys(areas).every(k=>publicStratum(+k,profile)===+k&&(!profile.elevation||(+k&48)===0));
if(!Object.values(summary.summary).every(r=>validAreas(r.areas))||Object.values(summary.rules).flat().some(r=>r.supported&&(publicationRule(r,profile).supported===false||(profile.elevation&&r.elevation.length<4&&!r.elevationRequired))))throw new Error('Held data or unevaluable habitat found');
if(d.queryOnly&&!profile.habitatContext)throw new Error('Query-only data requires the habitat context preview');
const g=verified(d.queryOnly?d.query.geography:d.geography);if(!Object.values(g.regions).every(r=>validAreas(r.areas)))throw new Error('Held regional data found');
const infos=[...deliveryAssets(d,verified),...(profile.waterProxy?[]:[m.overview]),...m.tiles];
for(const info of infos){const value=verified(info);if(Array.isArray(value.cells)&&value.step&&value.cells.some(r=>r[3].some((k,i)=>i%2===0&&(publicStratum(k,profile)!==k||(profile.elevation&&(k&48)!==0)))))throw new Error('Held map data found');}
if(profile.waterProxy&&!d.query)throw new Error("The water preview requires partitioned query delivery");
if(d.query)checkQueryDelivery(spatial);
const slideManifest=JSON.parse(fs.readFileSync(path.join(slides,'manifest.json')));
if(!['web-rights-reviewed-2026-10-08','web-elevation-ready-2026-10-13'].includes(slideManifest.edition)||slideManifest.pages!==20)throw new Error('Unreviewed slide edition');
if(slideManifest.demFigures&&(!profile.elevation||(!profile.preview&&slideManifest.elevationApproval?.receiptSHA256!==profile.approval.receiptSHA256)))throw new Error('Unapproved DEM figure edition');
for(let n=1;n<=20;n++){
  const name=`page-${String(n).padStart(2,'0')}.png`,info=slideManifest.files?.[name],bytes=fs.readFileSync(path.join(slides,name));
  if(!info||info.bytes!==bytes.length||info.sha256!==createHash('sha256').update(bytes).digest('hex'))throw new Error('Slide differs from reviewed edition');
}
fs.mkdirSync(out,{recursive:true});
function copy(src,relative){const dest=path.join(out,relative);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(src,dest);}
// Copy only named application/vendor assets, never an entire source directory.
for(const name of APPLICATION_ASSETS)copy(path.join('site',name),name);
for(const name of ['search.json','search.json.gz','taxonomy-crosswalk.json'])copy(path.join('site/data',name),'data/'+name);
for(const name of ['manifest.json','delivery-manifest.json',...infos.map(i=>i.file)])copy(path.join(spatial,name),'data/spatial/'+name);
if(profile.habitatContext&&!profile.preview){
  const file=path.join(spatial,summary.jmpMetadata.file);
  verifyAssetDigest(fs.readFileSync(file),summary.jmpMetadata,'metadata.xml');
  copy(file,'metadata.xml');
}
copy(path.join(slides,'manifest.json'),'slides/manifest.json');
for(let n=1;n<=20;n++){const name=`page-${String(n).padStart(2,'0')}.png`;copy(path.join(slides,name),'slides/'+name);}
let count=0,total=0,max=0;function check(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,item.name);if(item.isDirectory())check(f);else{const bytes=fs.statSync(f).size;if(bytes>25*1024*1024)throw new Error('Asset exceeds free hosting limit');count++;total+=bytes;max=Math.max(max,bytes);}}}check(out);
if(count>20000)throw new Error('Too many assets');console.log(JSON.stringify({directory:out,files:count,bytes:total,maxFileBytes:max,heldAxes:'absent'}));
