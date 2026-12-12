import {additionalHabitatHTML} from './additional-habitat-html.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {validateDelivery,deliveryAssets} from '../site/delivery.js';
import {publicationProfile} from '../site/publication-policy.js';
import {verifyAssetDigest} from './public-assets.mjs';

const [base,added,output,releaseDate]=process.argv.slice(2);
if(!base||!added||!output||!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate??'')||Number.isNaN(Date.parse(releaseDate))||new Date(releaseDate).toISOString().slice(0,10)!==releaseDate)throw new Error('Usage: node scripts/build-additional-habitat-candidate.mjs UI_CANDIDATE ADDITIONAL_DATA NEW_SITE YYYY-MM-DD');
const read=(root,name)=>JSON.parse(fs.readFileSync(path.join(root,name)));
const delivery=validateDelivery(read(added,'delivery-manifest.json')),manifest=read(added,'manifest.json');
function unpack(info) {
  assert.equal(path.basename(info.file),info.file);
  const bytes=fs.readFileSync(path.join(added,info.file));
  verifyAssetDigest(bytes,info,info.file);
  return JSON.parse(gunzipSync(bytes,{maxOutputLength:info.decodedBytes}));
}
assert.ok(publicationProfile(unpack(delivery.query.metadata)).independentContext);
const hostFiles=['app.js','map.js','style.css','index.html','publication-policy.js','delivery.js','query-model.js','query-delivery.js','elevation.js','spatial.js','spatial-model.js','_headers'];
const overrides=new Set(hostFiles);
fs.mkdirSync(output);
function attach(from,to) {
  // A candidate or rollback must not share writable inodes with its input.
  fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);
}
function copyBase(from,to) {
  for(const entry of fs.readdirSync(from,{withFileTypes:true})){
    const name=path.join(from,entry.name),target=path.join(to,entry.name);
    if(entry.isDirectory()){fs.mkdirSync(target);copyBase(name,target);}
    else if(entry.isFile()&&(from!==base||!overrides.has(entry.name)))attach(name,target);
  }
}
copyBase(base,output);
for(const name of hostFiles.filter(name=>name!=='index.html'&&name!=='_headers'))fs.copyFileSync(path.join('site',name),path.join(output,name));
// The published UI already defaults to no background. Only enable the second dataset here.
const html=additionalHabitatHTML(fs.readFileSync('site/index.html','utf8'),releaseDate);
fs.writeFileSync(path.join(output,'index.html'),html);
const headers=fs.readFileSync(path.join(base,'_headers'),'utf8');
fs.writeFileSync(path.join(output,'_headers'),headers.trimEnd()+'\n/data/spatial-additional/*.json.gz\n  Cache-Control: public, max-age=31536000, immutable\n/data/spatial-additional/manifest.json\n  Cache-Control: public, max-age=0, must-revalidate\n/data/spatial-additional/delivery-manifest.json\n  Cache-Control: public, max-age=0, must-revalidate\n');
const independent=path.join(output,'data','spatial-additional');
fs.mkdirSync(independent);
const assets=[...deliveryAssets(delivery,unpack),...manifest.tiles];
for(const name of new Set(['manifest.json','delivery-manifest.json',...assets.map(info=>info.file)])){
  assert.equal(path.basename(name),name);
  attach(path.join(added,name),path.join(independent,name));
}
console.log(JSON.stringify({output,additionalAssets:assets.length+2,changedAppFiles:hostFiles,approvedData:'reused byte for byte'}));
