import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourcePermissions, sourceRegistry } from './dist/index.js';

const base = { source: 'market', binding: 'feed-v2', reference: 'review-1', reviewedAt: 100, until: 200 };
const allow = use => ({ ...base, use, decision: 'allow' });
const ask = (use, extra = {}) => ({ source: base.source, binding: base.binding, now: 100, use, ...extra });
const hold = (action, item) => ({ source: base.source, reference: 'case-33', action, item });

test('enabled collection never implies publication, redistribution or retention', () => {
  const jobs = sourceRegistry([{ id: base.source, enabled: true, uses: ['events'], interval: 10, cooldown: 0, maxAge: 60 }]);
  const rules = sourcePermissions([allow('collect')], []);
  assert.equal(jobs.permits(base.source, 'events') && rules.check(ask('collect')).allowed, true);
  for (const use of ['publish','redistribute','retain']) assert.equal(rules.check(ask(use)).state,'missing');
  for (const [extra, state] of [[{now:99},'future'],[{now:200},'expired'],[{binding:'moved'},'changed'],[{source:'elsewhere'},'missing']])
    assert.deepEqual(rules.check(ask('collect',extra)),{allowed:false,state,preserve:false});
});

test('pausing a market feed leaves public events alone while a takedown covers bulk reuse', () => {
  const grants = ['collect','publish','redistribute','retain'].map(allow);
  const open = [hold('pause'),hold('suppress','concert'),hold('preserve','concert')];
  const rules = sourcePermissions(grants,open);
  open[1].item = 'other';
  grants[1].until = 101;
  assert.equal(rules.check(ask('collect',{binding:'v3'})).state,'held');
  for (const use of ['publish','redistribute']) {
    assert.deepEqual(rules.check(ask(use)),{allowed:false,state:'held',preserve:true});
    assert.equal(rules.check(ask(use,{item:'concert'})).allowed,false);
    assert.deepEqual(rules.check(ask(use,{item:'other',now:110})),{allowed:true,state:'allowed',preserve:false});
  }
  assert.equal(rules.check(ask('retain',{item:'concert'})).allowed,true);
  assert.equal(sourcePermissions([], [hold('preserve')]).check(ask('retain')).allowed,false);
});

test('registry cases require independent resolution and cannot silently reinstate an expired grant', () => {
  const grant = { ...allow('publish'), source:'registry' };
  const item = ask('publish',{source:'registry',item:'listing'});
  const one = {source:'registry',action:'suppress',reference:'case-1'};
  const two = {...one,reference:'case-2',item:item.item};
  for (const cases of [[one,two],[one],[two]]) assert.equal(sourcePermissions([grant],cases).check(item).state,'held');
  const clear = sourcePermissions([grant],[]);
  assert.equal(clear.check(item).allowed,true);
  assert.equal(clear.check({...item,now:200}).state,'expired');
  const denied = sourcePermissions([{ ...base, decision:'deny', use:'publish', until:undefined }],[]);
  assert.equal(denied.check(ask('publish',{now:999})).state,'denied');
});

test('malformed, ambiguous and unknown policy inputs fail closed without echoing case data', () => {
  const d = allow('publish');
  for (const bad of [{until:100},{until:undefined},{reference:''},{decision:'yes'},{use:'export'},{details:'private'}])
    assert.throws(()=>sourcePermissions([{...d,...bad}],[]),/^RangeError: Invalid source decision$/);
  assert.throws(()=>sourcePermissions([d,d],[]),/Duplicate/);
  for (const bad of [hold('pause','one'),hold('remove'),hold('suppress',''),{...hold('pause'),reference:''}])
    assert.throws(()=>sourcePermissions([], [bad]),/Invalid source hold/);
  for (const bad of [{now:NaN},{binding:''},{use:'export'},{item:null}])
    assert.throws(()=>sourcePermissions([d],[]).check(ask('publish', bad)),/Invalid source request/);
});
