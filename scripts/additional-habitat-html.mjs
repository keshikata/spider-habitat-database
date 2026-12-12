import assert from 'node:assert/strict';

export function additionalHabitatHTML(html,date){
  const tag=html.match(/<html\b[^>]*>/i)?.[0];
  assert.ok(tag&&!tag.includes('data-additional-habitats'),'Expected a single-dataset source page');
  assert.match(date,/^\d{4}-\d{2}-\d{2}$/);
  const menu=html.match(/<select id="basemap">([\s\S]*?)<\/select>/)?.[1];
  assert.ok(menu,'Missing background selector');
  const selected=[...menu.matchAll(/<option\b[^>]*\bselected\b[^>]*>/g)];
  assert.equal(selected.length,1);
  assert.match(selected[0][0],/value="blank"/,'Background must be disabled initially');
  assert.doesNotMatch(html,/version-bar|review\.(js|css)|127\.0\.0\.1/);
  return html.replace(tag,tag.slice(0,-1)+' data-additional-habitats="'+date+'">');
}
