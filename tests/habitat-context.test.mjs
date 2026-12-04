import test from 'node:test';
import assert from 'node:assert/strict';
import {ELEVATION_STRATA,ELEVATION_STRIDE} from '../site/elevation.js';
import {ADDITIONAL_HABITAT_MODEL,ADDITIONAL_HABITAT_POLICY,HABITAT_CONTEXTS,HABITAT_CONTEXT_METHOD,HABITAT_CONTEXT_PUBLICATION_POLICY,WATER_PROXY_METHOD,ELEVATION_OUTPUTS,ELEVATION_METHOD,publicationProfile,publicationRule,publicStratum} from '../site/publication-policy.js';
import {queryCompiler,queryMask} from '../site/query-model.js';
import {acceptedKeys,evaluateStrata,geoFeature} from '../site/spatial-model.js';

const base={supported:true,classes:[2],baseClasses:[2],elevation:[0,1,2,3],pending:[],limitations:[]};
const building={...base,id:'H099',context:'building',contextFlag:HABITAT_CONTEXTS.building,elevation:[0],elevationRequired:true};
const grass={...base,id:'H005',classes:[5],baseClasses:[5]};
const species={id:1};
const mixed=HABITAT_CONTEXTS.building|HABITAT_CONTEXTS['urban-disturbed'];

test('building candidates require the contextual data and the actual elevation band across query, native and export paths',()=>{
  const raw=(c,h,context)=>c*64+h*ELEVATION_STRIDE+context*ELEVATION_STRATA;
  const buildingLow=raw(2,1,mixed),buildingHigh=raw(2,2,mixed),missingHeight=raw(2,31,mixed),road=raw(2,1,0),grassLow=raw(5,1,mixed);
  assert.ok(buildingLow>2**32);
  const entries=[buildingLow,buildingHigh,missingHeight,road,grassLow];
  const compiler=queryCompiler([building,grass]);
  entries.forEach(k=>compiler.key(k,true));
  for(const model of ['elevation','cover']){
    const settings={model,elevationStepM:100,distance:250,lowlandMax:200,mountainMin:800,habitats:{1:['H099']}};
    const native=acceptedKeys(species,[building,grass],settings);
    const packed=queryMask(compiler,[building,grass],species,settings);
    assert.deepEqual(entries.map(native.matches),[1,0,0,0,0]);
    assert.deepEqual(entries.map(k=>packed.matches(compiler.key(k,true))),[1,0,0,0,0]);
    const flat=[buildingLow,2,buildingHigh,3,road,5,grassLow,7];
    assert.equal(evaluateStrata(flat,native).matching,2);
    assert.equal(geoFeature([10000,16000,1,flat],native,species,settings,{prefectures:['北海道']}).properties.matching_pixel_fraction,2/17);
    assert.equal(acceptedKeys(species,[building,grass],{...settings,lowlandMax:300}).matches(buildingHigh),1);
    assert.equal(acceptedKeys(species,[building,grass],{...settings,excludedClasses:[2]}).matches(buildingLow),0);
    assert.equal(acceptedKeys(species,[grass],{...settings,habitats:{}}).matches(grassLow),1,'irrelevant contextual data must not change legacy evaluation');
  }
});

test('contextual bits are kept only for a profile that permits them',()=>{
  const native=ELEVATION_STRIDE+128;
  const contextual=ELEVATION_STRATA*mixed+native;
  assert.equal(publicStratum(contextual,{elevation:true}),native);
  assert.equal(publicStratum(contextual,{elevation:true,habitatContext:true}),contextual);
  assert.equal(publicationRule(building,{elevation:true}).supported,false);
  assert.equal(publicationRule(building,{elevation:true,habitatContext:true}).supported,true);
});


test('public habitat context requires the nationwide schema, approved elevation and a bound JMP metadata file',()=>{
  const approval={status:'approved',authority:'国土地理院',article:30,number:'TEST-1',issuedOn:'2026-12-02',site:'https://spider-habitat-atlas.pages.dev/',receiptSHA256:'a'.repeat(64),outputs:ELEVATION_OUTPUTS,attribution:'使用承認 TEST-1'};
  const summary={schema:6,strata:1572864*32,dem:true,localOnly:false,publicationPolicy:HABITAT_CONTEXT_PUBLICATION_POLICY,habitatContextMethod:HABITAT_CONTEXT_METHOD,waterProxyMethod:WATER_PROXY_METHOD,elevationStepM:100,elevationMethod:ELEVATION_METHOD,elevationBands:ELEVATION_METHOD.bands,elevationFilter:'required',elevationApproval:approval,buildingContext:'JRC GHS-BUILT-S',jmpMetadata:{file:'metadata.xml',bytes:200,sha256:'b'.repeat(64)}};
  const profile=publicationProfile(summary);
  assert.equal(profile.habitatContext,true);
  assert.equal(profile.preview,false);
  assert.throws(()=>publicationProfile({...summary,elevationApproval:undefined}));
  assert.throws(()=>publicationProfile({...summary,jmpMetadata:{...summary.jmpMetadata,file:'../metadata.xml'}}));
  assert.throws(()=>publicationProfile({...summary,habitatContextTrialPrefectures:[13]}));
});

test('the independent habitat profile never emits elevation or withheld distance and context bits',()=>{
  const profile=publicationProfile({
    schema:5,model:ADDITIONAL_HABITAT_MODEL,publicationPolicy:ADDITIONAL_HABITAT_POLICY,
    localOnly:false,dem:false,buildingContext:'JRC GHS-BUILT-S',
  });
  const indoor={...building,id:'H112',elevation:[0,1,2,3],elevationRequired:false};
  const raw=ELEVATION_STRATA*(mixed|HABITAT_CONTEXTS.island|HABITAT_CONTEXTS['marsh-near'])+31*ELEVATION_STRIDE+128+196608+3072;
  const projected=ELEVATION_STRATA*mixed+128;
  assert.equal(publicStratum(raw,profile),projected);
  assert.equal(publicStratum(projected,profile),projected);
  assert.equal(publicationRule(indoor,profile).supported,true);
  assert.equal(publicationRule(building,profile).supported,false);
  assert.equal(publicationRule({...indoor,coast:true},profile).supported,false);
  assert.equal(publicationRule({...indoor,id:'H125'},profile).supported,false);
  const settings={model:'distance',distance:250};
  assert.equal(acceptedKeys(species,[indoor],settings).matches(projected),1);
  assert.equal(acceptedKeys(species,[indoor],settings).matches(128),0);
});
