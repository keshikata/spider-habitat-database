import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptedKeys} from '../site/spatial-model.js';
import {queryCompiler,queryMask} from '../site/query-model.js';
import {ELEVATION_METHOD,WATER_PREVIEW_POLICY,WATER_PROXY_METHOD,publicationProfile,publicationRule} from '../site/publication-policy.js';

const defaults={coast:false,river:false,water:false,built:false,edge:false,rice:false,vegetation:0,elevation:[0,1,2,3],pending:[],limitations:[],supported:true,classes:[5],baseClasses:[5]};
const shore={...defaults,id:'H132',coast:true,waterProxy:'n03-coast'};
const river={...defaults,id:'H125',river:true,waterProxy:'jaxawater-river'};
const habitat=[shore,river],species={id:1,classes:[5]};

test('near, mid and far water codes agree between native and packed map/area predicates',()=>{
  const compiler=queryCompiler(habitat);
  const grass=5*64;
  const expected={100:[[0,0],[0,0],[0,0],[1,1]],250:[[0,0],[0,0],[1,1],[1,1]],500:[[0,0],[1,1],[1,1],[1,1]]};
  for(const distance of [100,250,500]){
    for(const id of [shore.id,river.id]){
      const settings={model:'elevation',distance,elevationStepM:100,habitats:{1:[id]}};
      const native=acceptedKeys(species,habitat,settings),packed=queryMask(compiler,habitat,species,settings);
      for(let code=0;code<4;code++)for(let band of [0,3,9,31]){
        const key=grass+band*1572864+code*(id===shore.id?1024:65536);
        const value=expected[distance][code][id===shore.id?0:1];
        assert.equal(native.matches(key),value);
        assert.equal(packed.matches(compiler.key(key,true)),value);
      }
    }
  }
  const settings={model:'elevation',distance:250,elevationStepM:100};
  const native=acceptedKeys(species,habitat,settings);
  assert.equal(native.matches(grass+3*1024+3*65536),1,'a pixel matching both rules is counted once');
});

test('derived water rules require a loopback preview and never unlock original reference rules',()=>{
  const approval={status:'approved',authority:'国土地理院',article:30,number:'TEST-1',issuedOn:'2026-12-02',site:'https://spider-habitat-atlas.pages.dev/',receiptSHA256:'a'.repeat(64),outputs:['web_map','spatial_json','csv','geojson','presentation_figures'],attribution:'測量法 TEST-1'};
  const data={dem:true,localOnly:true,schema:6,strata:1572864*32,elevationStepM:100,elevationMethod:ELEVATION_METHOD,elevationBands:ELEVATION_METHOD.bands,elevationFilter:'required',elevationApproval:approval,publicationPolicy:WATER_PREVIEW_POLICY,waterProxyMethod:WATER_PROXY_METHOD};
  assert.throws(()=>publicationProfile(data));
  const profile=publicationProfile(data,{allowLocalPreview:true});
  assert.equal(publicationRule(shore,profile).supported,true);
  assert.equal(publicationRule({...shore,waterProxy:undefined},profile).supported,false);
  assert.equal(publicationRule(shore,{elevation:true}).supported,false);
});
