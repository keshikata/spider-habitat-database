import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {gunzipSync,gzipSync} from 'node:zlib';
import {isDeepStrictEqual} from 'node:util';
import {validateDelivery,deliveryAssets} from '../site/delivery.js';
import {elevationApproval,HABITAT_CONTEXT_PUBLICATION_POLICY,publicationProfile} from '../site/publication-policy.js';
import {verifyAssetDigest} from './public-assets.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const readJSON=file=>JSON.parse(fs.readFileSync(file));

export function stageHabitatContext({source,output,receipt,metadata}){
  const approvalRecord=readJSON(receipt),approval=elevationApproval(approvalRecord);
  if(!approvalRecord.receiptPath||hash(fs.readFileSync(approvalRecord.receiptPath))!==approval.receiptSHA256)throw new Error('Approval PDF digest mismatch');
  const metadataBytes=fs.readFileSync(metadata);
  const metadataText=metadataBytes.toString('utf8');
  if(!metadataText.includes('http://zgate.gsi.go.jp/ch/jmp/')||!metadataText.includes(approval.attribution)||!metadataText.includes('GHS-BUILT-S'))throw new Error('JMP metadata does not describe the release');
  const d=validateDelivery(readJSON(path.join(source,'delivery-manifest.json')));
  const sourceManifest=fs.readFileSync(path.join(source,'manifest.json'));
  const m=JSON.parse(sourceManifest);
  if(!d.queryOnly||hash(sourceManifest)!==d.sourceManifestSHA256||m.tiles.length!==2260)throw new Error('Expected a nationwide query-only build');
  const proof=readJSON(path.join(source,'water-proxy-reconciliation.json'));
  if(proof.checkedTiles!==m.tiles.length||proof.incrementalProjection!=='exact'||proof.trialPrefectures?.length)throw new Error('Nationwide parity has not been checked');
  const read=info=>{
    if(path.basename(info.file)!==info.file)throw new Error('Asset path escapes source');
    const bytes=fs.readFileSync(path.join(source,info.file));
    verifyAssetDigest(bytes,info,info.file);
    return JSON.parse(gunzipSync(bytes,{maxOutputLength:info.decodedBytes}));
  };
  const originalMeta=read(d.query.metadata),summary=readJSON(path.join(source,'summary.json'));
  const local=publicationProfile(summary,{allowLocalPreview:true});
  if(!local.preview||!local.habitatContext||!isDeepStrictEqual(local.approval,approval)||!isDeepStrictEqual({...originalMeta,summary:summary.summary},summary))throw new Error('Approval or summary differs from the verified trial');
  const patch={localOnly:false,publicationPolicy:HABITAT_CONTEXT_PUBLICATION_POLICY,
    jmpMetadata:{file:'metadata.xml',sha256:hash(metadataBytes),bytes:metadataBytes.length}};
  publicationProfile({...originalMeta,...patch});
  const all=deliveryAssets(d,read).filter(i=>i.file!==d.query.metadata.file);
  fs.mkdirSync(output,{recursive:false});
  const link=name=>{
    if(path.basename(name)!==name)throw new Error('Asset path escapes source');
    const input=path.join(source,name),target=path.join(output,name);
    try{fs.linkSync(input,target);}catch(error){
      if(!['EXDEV','EPERM','EACCES','ENOTSUP'].includes(error.code))throw error;
      fs.copyFileSync(input,target,fs.constants.COPYFILE_EXCL);
    }
  };
  for(const name of new Set(['manifest.json','geography.json.gz','geography-manifest.json',
    m.overview.file,...m.tiles.map(i=>i.file),...all.map(i=>i.file)]))link(name);
  fs.writeFileSync(path.join(output,'summary.json'),JSON.stringify({...summary,...patch}));
  fs.writeFileSync(path.join(output,'metadata.xml'),metadataBytes);
  const raw=Buffer.from(JSON.stringify({...originalMeta,...patch})),packed=gzipSync(raw,{level:6}),sha256=hash(packed);
  const file='query-metadata-'+sha256.slice(0,12)+'.json.gz';
  fs.writeFileSync(path.join(output,file),packed);
  d.query.metadata={file,sha256,bytes:packed.length,decodedBytes:raw.length};
  fs.writeFileSync(path.join(output,'delivery-manifest.json'),JSON.stringify(validateDelivery(d)));
  return {output,tiles:m.tiles.length,reusedAssets:all.length,sourceManifestSHA256:d.sourceManifestSHA256};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [receipt,source,output,metadata]=process.argv.slice(2);
  if(!receipt||!source||!output||!metadata)throw new Error('Usage: node scripts/stage-habitat-context.mjs APPROVAL_JSON TRIAL_DATA NEW_DATA JMP_XML');
  console.log(JSON.stringify(stageHabitatContext({receipt,source,output,metadata})));
}
