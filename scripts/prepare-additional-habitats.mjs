import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {
  ADDITIONAL_HABITAT_IDS,ADDITIONAL_HABITAT_MODEL,ADDITIONAL_HABITAT_POLICY,HABITAT_CONTEXT_METHOD,
  PUBLIC_LICENSES,PUBLIC_SOURCES,publicationProfile,publicationRule,publicStratum,
} from '../site/publication-policy.js';
import {verifyAssetDigest} from './public-assets.mjs';

const [sourceArg,outputArg]=process.argv.slice(2);
if(!sourceArg||!outputArg)throw new Error('Usage: node scripts/prepare-additional-habitats.mjs NATIONAL_CONTEXT NEW_SPATIAL_DIRECTORY');
const source=path.resolve(sourceArg),output=path.resolve(outputArg);
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
const write=(name,value)=>fs.writeFileSync(path.join(output,name),JSON.stringify(value));
const json=name=>JSON.parse(fs.readFileSync(path.join(source,name)));
const manifestBytes=fs.readFileSync(path.join(source,'manifest.json'));
const manifest=JSON.parse(manifestBytes),proof=json('water-proxy-reconciliation.json');
assert.equal(manifest.tiles.length,2260,'Expected nationwide tiles');
assert.equal(proof.checkedTiles,manifest.tiles.length);
assert.deepEqual(proof.trialPrefectures,[]);
assert.equal(proof.incrementalProjection,'exact');
const original=json('summary.json');
assert.equal(original.habitatContextMethod,HABITAT_CONTEXT_METHOD);
assert.equal(original.model,manifest.model);
assert.ok(original.buildingContext,'The building data must have provenance');
const data={
  schema:5,model:ADDITIONAL_HABITAT_MODEL,date:original.date,localOnly:false,publicationPolicy:ADDITIONAL_HABITAT_POLICY,
  dem:false,distances:original.distances,strata:original.strata,buildingContext:original.buildingContext,
  habitatContextMethod:HABITAT_CONTEXT_METHOD,habitatContextTrialPrefectures:[],
  bounds:original.bounds,cells:original.cells,
  source:PUBLIC_SOURCES+'; 欧州委員会共同研究センター（JRC）GHS-BUILT-S R2023A（2018年・10m）を加工。地域の集計区分は既存の都道府県・本土・離島の区分を使用。',
  license:PUBLIC_LICENSES+' ; JRC GHS-BUILT-S CC BY 4.0 https://creativecommons.org/licenses/by/4.0/',
  excludedLayers:['elevation','coast_distance','river_distance'],
};
const profile=publicationProfile(data);
const included=new Set();
data.rules=Object.fromEntries(Object.entries(original.rules).map(([species,rules])=>[species,rules.filter(rule=>{
  if(!ADDITIONAL_HABITAT_IDS.has(rule.id))return false;
  assert.ok(rule.supported&&!rule.pending.length&&!rule.publicationHold?.length&&publicationRule(rule,profile).supported,rule.id);
  included.add(rule.id);
  return true;
})]));
assert.deepEqual(included,ADDITIONAL_HABITAT_IDS);
fs.mkdirSync(output);

function marginalize(entries) {
  const grouped=new Map();
  for(const [key,value] of entries){
    const kept=publicStratum(Number(key),profile);
    grouped.set(kept,(grouped.get(kept)||0)+value);
  }
  return [...grouped].sort(([a],[b])=>a-b);
}
function pairs(flat) {
  const result=[];
  for(let i=0;i<flat.length;i+=2)result.push([flat[i],flat[i+1]]);
  return result;
}
function stripRows(rows) {
  for(const row of rows)row[3]=marginalize(pairs(row[3])).flat();
  return rows;
}
function stripAreas(rows) {
  for(const row of Object.values(rows))row.areas=Object.fromEntries(marginalize(Object.entries(row.areas)));
  return rows;
}
function readAsset(info) {
  assert.equal(path.basename(info.file),info.file);
  const packed=fs.readFileSync(path.join(source,info.file));
  verifyAssetDigest(packed,info,info.file);
  const raw=gunzipSync(packed,{maxOutputLength:info.decodedBytes});
  assert.equal(raw.length,info.decodedBytes);
  return JSON.parse(raw);
}
function pack(prefix,value,fixedName) {
  const raw=Buffer.from(JSON.stringify(value)),packed=gzipSync(raw,{level:4}),sha256=sha(packed);
  const file=fixedName||prefix+'-'+sha256.slice(0,12)+'.json.gz';
  fs.writeFileSync(path.join(output,file),packed);
  return {file,sha256,bytes:packed.length,decodedBytes:raw.length};
}
data.summary=stripAreas(original.summary);
write('summary.json',data);
original.summary=null;
let tileRows=0;
for(const [index,tile] of manifest.tiles.entries()){
  const value=readAsset(tile);
  assert.equal(value.cells.length,tile.cells);
  tileRows+=tile.cells;
  const projected=pack(tile.id,{...value,schema:5,cells:stripRows(value.cells)});
  manifest.tiles[index]={...tile,...projected};
  if((index+1)%250===0)console.log(JSON.stringify({tiles:index+1}));
}
const coarse=readAsset(manifest.overview);
manifest.overview={...manifest.overview,...pack('overview',{...coarse,schema:5,cells:stripRows(coarse.cells)})};
manifest.model=data.model;
manifest.schema=5;
write('manifest.json',manifest);
const sourceManifestSHA256=sha(fs.readFileSync(path.join(output,'manifest.json')));
const geography=readAsset({...json('geography-manifest.json'),file:'geography.json.gz'});
assert.equal(geography.sourceManifestSHA256,sha(manifestBytes));
geography.sourceManifestSHA256=sourceManifestSHA256;
stripRows(geography.overview);
stripAreas(geography.regions);
const {file,...geographyInfo}=pack('geography',geography,'geography.json.gz');
write('geography-manifest.json',{...geographyInfo,schema:1,sourceManifestSHA256});
console.log(JSON.stringify({additionalRules:included.size,tiles:manifest.tiles.length,tileRows,sourceManifestSHA256}));
