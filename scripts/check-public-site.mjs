import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {APPLICATION_ASSETS,checkPublicPaths,verifyAssetDigest} from './public-assets.mjs';
import {validateDelivery,deliveryAssets} from '../site/delivery.js';
import {checkSharing} from './check-sharing.mjs';
import {ADDITIONAL_HABITAT_IDS,publicationProfile,publicationRule,publicStratum} from '../site/publication-policy.js';

const root=path.resolve(process.argv[2]||'output/public-site');
const sharing=checkSharing(root);
const read=name=>JSON.parse(fs.readFileSync(path.join(root,name)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const infoByFile=new Map();
const allowed=new Set([...APPLICATION_ASSETS,'data/search.json','data/search.json.gz','data/taxonomy-crosswalk.json','slides/manifest.json',...Array.from({length:20},(_,i)=>'slides/page-'+String(i+1).padStart(2,'0')+'.png')]);
function registerSpatial(directory,independent){
  const manifestPath=directory+'/manifest.json',deliveryPath=directory+'/delivery-manifest.json';
  const delivery=validateDelivery(read(deliveryPath)),manifest=read(manifestPath);
  const unpack=info=>{const b=fs.readFileSync(path.join(root,directory,info.file));verifyAssetDigest(b,info,info.file);return JSON.parse(gunzipSync(b,{maxOutputLength:info.decodedBytes}));};
  const summary=unpack(delivery.queryOnly?delivery.query.metadata:delivery.summary);
  if(delivery.query?.catalogSHA256)assert.equal(hash(JSON.stringify(read('data/search.json'))),delivery.query.catalogSHA256,'Catalog and scoped summaries');
  const profile=publicationProfile(summary,{allowLocalPreview:!independent&&process.argv.includes('--local-preview')});
  assert.equal(Boolean(profile.independentContext),independent);
  assert.ok(!profile.preview||root.startsWith(path.resolve('local')+path.sep),'Preview must not be a public output');
  if(delivery.queryOnly)assert.ok(profile.habitatContext,'Query-only distribution requires habitat context');
  if(profile.waterProxy)assert.ok(delivery.query,'The water preview requires partitioned query delivery');
  const rules=Object.values(summary.rules).flat();
  assert.ok(rules.every(r=>!r.supported||(publicationRule(r,profile).supported!==false&&(!profile.elevation||r.elevation.length===4||r.elevationRequired===true))),'A held condition must not be dropped from an evaluated habitat');
  if(independent){
    assert.ok(delivery.queryOnly&&summary.dem===false&&!profile.elevation&&!profile.waterProxy);
    assert.deepEqual(new Set(rules.map(r=>r.id)),ADDITIONAL_HABITAT_IDS);
    assert.ok(rules.every(r=>r.supported&&publicationRule(r,profile).supported));
    for(const info of manifest.tiles)assert.ok(unpack(info).cells.every(row=>row[3].every((key,i)=>i%2||publicStratum(key,profile)===key)),info.file+' exposes a held dimension');
  }
  const infos=[...deliveryAssets(delivery,unpack),...(!delivery.queryOnly&&!profile.waterProxy?[manifest.overview]:[]),...manifest.tiles];
  assert.equal(hash(fs.readFileSync(path.join(root,manifestPath))),delivery.sourceManifestSHA256);
  allowed.add(manifestPath);allowed.add(deliveryPath);
  for(const info of infos){const name=directory+'/'+info.file;allowed.add(name);infoByFile.set(name,info);}
  if(profile.habitatContext&&!profile.preview&&!independent){allowed.add('metadata.xml');infoByFile.set('metadata.xml',summary.jmpMetadata);}
  return profile;
}
const profile=registerSpatial('data/spatial',false);
if(/<html\b[^>]*\bdata-additional-habitats\b/.test(fs.readFileSync(path.join(root,'index.html'),'utf8')))registerSpatial('data/spatial-additional',true);
const files=checkPublicPaths(root,allowed);
const slides=read('slides/manifest.json');
assert.ok(['web-rights-reviewed-2026-10-08','web-elevation-ready-2026-10-13'].includes(slides.edition));assert.equal(slides.pages,20);
assert.ok(!slides.demFigures||(profile.elevation&&(profile.preview||slides.elevationApproval?.receiptSHA256===profile.approval.receiptSHA256)),'DEM figures require approval');
let bytes=0,maxFileBytes=0;const fingerprint=createHash('sha256');
for(const name of files){
  const buffer=fs.readFileSync(path.join(root,name));bytes+=buffer.length;maxFileBytes=Math.max(maxFileBytes,buffer.length);
  assert.ok(buffer.length<=25*1024*1024,name+' exceeds hosting limit');
  const digest=hash(buffer),info=infoByFile.get(name)||slides.files?.[name.replace(/^slides\//,'')];
  if(info||/^slides\/page-\d{2}\.png$/.test(name))verifyAssetDigest(buffer,info,name);
  fingerprint.update(name+'\0'+digest+'\n');
  if(/\.(?:gz|json|html|js|css|svg|txt|xml)$/.test(name)){
    const decoded=name.endsWith('.gz')?gunzipSync(buffer,{maxOutputLength:info?.decodedBytes||3000000}):buffer;
    if(info?.decodedBytes)assert.equal(decoded.length,info.decodedBytes,name+' decoded size');
    const text=decoded.toString('utf8');
    assert.ok(!/[A-Z]:[\\/]{1,2}Users[\\/]|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|日[髙高]\s*涼太/.test(text),name+' contains a private path, key or excluded name');
  }
}
assert.ok(files.length<=20000);
console.log(JSON.stringify({files:files.length,bytes,maxFileBytes,artifactSHA256:fingerprint.digest('hex'),allowlist:'passed',digests:'passed',privateText:'passed',sharing}));
