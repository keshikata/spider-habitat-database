import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {additionalHabitatHTML} from '../scripts/additional-habitat-html.mjs';

const html=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');

test('129-environment build preserves the UI, background default and independent update history',()=>{
  const output=additionalHabitatHTML(html,'2026-12-04');
  assert.equal(output.replace(' data-additional-habitats="2026-12-04"',''),html);
  assert.match(output,/datetime="2026-12-12"/);
  assert.throws(()=>additionalHabitatHTML(output,'2026-12-04'));
  assert.throws(()=>additionalHabitatHTML(html.replace('value="blank" selected','value="pale" selected'),'2026-12-04'));
  assert.throws(()=>additionalHabitatHTML(html+'<div class="version-bar"></div>','2026-12-04'));
});
