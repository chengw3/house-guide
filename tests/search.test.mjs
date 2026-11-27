// Search tests. Run with either:
//   node tests/search.test.mjs
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m tests/search.test.mjs   (macOS, no Node needed)
import { buildModel } from '../site/shared/model.js';
import { buildIndex, search, normalize, suggest, matchRanges } from '../site/app/search.js';

const log = globalThis.print || console.log;
let readText = globalThis.read;
if (!readText) {
  const fs = await import('node:fs');
  readText = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
}
// Uses a frozen copy of the sample content, so editing the real guide never breaks these tests.
const raw = JSON.parse(readText(globalThis.read ? 'tests/fixtures/sample-content.json' : './fixtures/sample-content.json'));

// Extra fixtures so cross-type behaviour is tested even before real content exists.
raw.items.push({ id: 'trash-bag', name: 'Trash Bags', zh: '垃圾袋', keywords: ['bin bag'], places: [{ spotId: 'sink-drawer-lower', photoId: 'main', highlight: null }] });
const index = buildIndex(buildModel(raw));

let failed = 0, passed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; log(`FAIL  ${name}${detail ? '  -> ' + detail : ''}`); }
}
const top = (q) => search(index, q).results.map((r) => `${r.entry.type}:${r.entry.id}`);
const first = (q) => top(q)[0];

check('exact name', first('colander') === 'item:colander', top('colander'));
check('case + spaces', first('  COLANDER ') === 'item:colander');
check('typo colendar', top('colendar').includes('item:colander'), top('colendar'));
check('half typed colen', first('colen') === 'item:colander', top('colen'));
check('plural bowls', first('mixing bowls') === 'item:mixing-bowl', top('mixing bowls'));
check('keyword whisk', first('whisk') === 'item:egg-beater', top('whisk'));
check('stopwords', first('where is the colander') === 'item:colander', top('where is the colander'));
check('trash crosses types', top('trash').includes('item:trash-bag') && top('trash').includes('guide:take-out-the-trash'), top('trash'));
check('garbage via synonym/keyword', top('garbage').includes('guide:take-out-the-trash'), top('garbage'));
check('how tv -> guide', first('how tv') === 'guide:use-the-tv', top('how tv'));
check('television synonym', top('television').includes('guide:use-the-tv'), top('television'));
check('chinese traditional', first('濾盆') === 'item:colander', top('濾盆'));
check('chinese simplified keyword', top('滤盆').includes('item:colander'), top('滤盆'));
check('chinese partial', top('瓦斯').includes('item:gas-canister'), top('瓦斯'));
check('chinese spot', top('抽屜').includes('spot:sink-drawer-upper'), top('抽屜'));
check('dictation punctuation', first('Strainer.') === 'item:strainer', top('Strainer.'));
check('accents', top('cafe').includes('todo:coffee') && top('café').includes('todo:coffee'), top('cafe'));
check('short query prefix-only', !top('as').includes('item:gas-canister'), top('as'));
check('one letter = word starts only', first('c') === 'item:colander' && !search(index, 'c', { limit: 50 }).all.some((r) => r.entry.id === 'strainer'), top('c'));
check('drawer name finds its items', search(index, 'sink drawer', { limit: 20 }).all.some((r) => r.entry.id === 'colander'));
check('nonsense empty', top('zzzqqq').length === 0);
check('suggest', suggest(index, 'colandr').some((e) => e.id === 'colander'));
check('coffee covers guide + todo', top('coffee').includes('guide:make-coffee') && top('coffee').includes('todo:coffee'), top('coffee'));
check('gas stove', first('gas stove') === 'item:portable-gas-stove', top('gas stove'));
check('normalize fullwidth', normalize('ＴＶ') === 'tv');
const r = matchRanges('Mixing Bowl', ['bowl']);
check('match ranges', r.length === 1 && r[0][0] === 7 && r[0][1] === 11, JSON.stringify(r));

log(`${passed} passed, ${failed} failed`);
if (failed) {
  if (globalThis.process) process.exit(1);
  else throw new Error(`${failed} search test(s) failed`);
}
