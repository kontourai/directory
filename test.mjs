import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineDirectory, areaCards, selectedScope, parseSelection, matchChanges, sharedSlots } from '@kontourai/directory';

test('a studio publishes only its public fields and allows its own facets', () => {
  const config = { brand: 'Studio', region: 'Colorado', origin: 'https://studio.example', item:'class', items:'classes',
    areas: [{slug:'north',name:'North',cities:['Loveland']}] };
  const site = defineDirectory(config);
  assert.equal(site.includes('north',' LOVELAND '),true);
  assert.throws(() => site.canonical('//elsewhere.example/'));
  assert.throws(() => defineDirectory({...config,areas:[...site.areas,...site.areas]}));
  assert.deepEqual(site.itemList([{name:'Clay',path:'/clay',notes:'private'}]).itemListElement,
    [{'@type':'ListItem',name:'Clay',position:1,url:'https://studio.example/clay'}]);
  assert.deepEqual(areaCards([{displayName:'North',communitySlug:'north',count:0}],''),[]);
  assert.deepEqual(parseSelection({level:['Beginner']},{level:'Beginner'}),{level:'Beginner'});
  assert.equal(parseSelection({level:['Beginner']},{query:'private'}),null);
});
test('scope, new matches and mutual availability', () => {
  assert.deepEqual(selectedScope([], 'north'),[]);
  assert.deepEqual(selectedScope(['south'], 'north'),[]);
  assert.deepEqual(matchChanges(['a','b','b'], x=>x,['a']).added,['b']);
  assert.deepEqual(sharedSlots(['b','b','a'],[['a','b'],['b']]),['b']);
  assert.deepEqual(sharedSlots(['a'],[['a'],[]]),[]);
  assert.deepEqual(sharedSlots(['a'],[]),[]);
});

import {coverage, leastCostCover, readiness} from '@kontourai/directory';
test('coverage respects gaps, unknown times and unsorted touching intervals', () => {
  const need = {start:9,end:17};
  assert.equal(coverage(need,[{start:12,end:17},{start:8,end:12}]),'full');
  assert.equal(coverage(need,[{start:13,end:17},{start:8,end:12}]),'partial');
  assert.equal(coverage(need,[{start:13,end:17},null]),'unknown');
  assert.equal(coverage(need,[{start:17,end:19}]),'none');
  assert.throws(()=>coverage({start:1,end:1},[]));
});
test('least cost across a week rejects gaps, duplicate days and unknown prices', () => {
  const solve = (rows) => leastCostCover(['a','b','c'],rows,r=>[...r[0]],r=>r[1]);
  assert.equal(solve([['ab',10],['bc',10],['c',null],['c',-1]]),null);
  assert.equal(solve([['abc',80],['a',10],['bc',40],['ab',45],['c',0]]).cost,45);
  assert.equal(solve([['ab',45],['c',0],['abc',45]]).items.length,1);
  assert.throws(()=>leastCostCover(Array.from({length:13},(_,i)=>String(i)),[],()=>[],()=>0));
});
test('readiness counts rows once and preserves the denominator',()=>{
  const tests = {current:r=>r>0,priced:r=>r>1};
  assert.deepEqual(readiness([0,1,2],tests),{complete:1,total:3,percent:33,missing:{current:1,priced:2}});
  assert.equal(readiness([],tests).percent,null);
});

import { evidenceCoverage, refreshWindow, reviewLink } from '@kontourai/directory';
test('evidence is about the displayed rows, with disputes taking priority', () => {
  assert.equal(evidenceCoverage([], Boolean, {verified:true}).status,'pending');
  assert.equal(evidenceCoverage([1,0], Boolean).status,'partial');
  assert.equal(evidenceCoverage([1], Boolean).status,'checked');
  assert.equal(evidenceCoverage([0], Boolean).status,'unconfirmed');
  assert.equal(evidenceCoverage([0], Boolean, {verified:true}).status,'verified');
  assert.equal(evidenceCoverage([1], Boolean, {verified:true,disputed:true}).status,'review');
});
test('opening windows advance an attempt once and respect holds', () => {
  const a={now:12,lastAttempt:10,interval:10,cooldown:3,opening:12};
  assert.deepEqual(refreshWindow(a),{due:false,next:13});
  assert.equal(refreshWindow({...a,now:13}).due,true);
  assert.equal(refreshWindow({...a,lastAttempt:12}).next,22);
  assert.equal(refreshWindow({...a,hold:true}).next,null);
  assert.equal(refreshWindow({...a,lastAttempt:null}).due,true);
  assert.throws(()=>refreshWindow({...a,interval:NaN}));
});
test('review links use exact hosts and keep secrets out', () => {
  const lead=href=>reviewLink('https://a.example/learn',href,['portal.example']);
  assert.equal(lead('/dates#s'),'https://a.example/dates');
  assert.equal(lead('https://portal.example/book'),'https://portal.example/book');
  for (const value of ['#top','https://portal.example.evil/','/a?token=1','//user@a.example','javascript:void(0)','http://portal.example/','//portal.example:8080/']) assert.equal(lead(value),null);
});

test('a single venue can belong to overlapping regions without changing staff scope', async () => {
  const { selectedValues, venueMatcher } = await import('@kontourai/directory');
  const regions = [{slug:'north',name:'North',cities:['Union','Old Town']},
    {slug:'east',name:'East',cities:['Union','Bay']}];
  assert.deepEqual(selectedValues(['Union','West','Bay'],[' west ','UNION','West']),['Union','West']);
  for (const bad of [[],null,{},'West',[1],[''],['Union','typo']]) assert.equal(selectedValues(['Union','West'],bad),null);
  const match=venueMatcher(regions,{areas:['north','east'],cities:['South']});
  assert.deepEqual(['union','OLD  TOWN','Bay','South','West',null].filter(match),['union','OLD  TOWN','Bay','South']);
  assert.equal(venueMatcher(regions,{areas:['missing']})('Union'),false);
  assert.equal(venueMatcher(regions,{cities:[]})('Union'),false);
  assert.equal(venueMatcher(regions,{})(null),true);
  assert.deepEqual(selectedScope(['north'],'east'),[]);
});

import { planOverview, explainFit } from '@kontourai/directory';
test('plan summaries separate unknown prices, deduplicate and count only selected slots',()=>{
  const a={id:'a',slot:'M',cost:1200}, b={id:'b',slot:'M',cost:null};
  const result=planOverview(['M','T','T'],[a,a,b],{
    id:x=>x.id, covers:(x,key)=>x.slot===key, conflicts:(x,y)=>x.slot===y.slot,cost:x=>x.cost
  });
  assert.deepEqual(result,{count:2,conflicts:new Set(['a','b']),subtotal:1200,unpriced:1,gaps:['T']});
});
test('fit explanations separate unknown and mismatched criteria',()=>{
  assert.deepEqual(explainFit({slot:true,level:null,city:false,type:undefined}),
    {matched:['slot'],missing:['level'],mismatched:['city'],fits:false});
  assert.equal(explainFit({}).fits,false);
  assert.equal(explainFit({slot:true}).fits,true);
});

import { announcedRefresh, canObserveFields, corroborate, discoveryLinks } from '@kontourai/directory';

test('field holds protect identity and overlapping or unknown work', () => {
  const ok = r => canObserveFields(['dates'], r, ['venue']);
  assert.ok(ok([['summary'],['price']]));
  for (const r of [[[]],[['']], [['summary'],['venue']], [['dates']]]) assert.equal(ok(r),false);
});
test('a dated announcement postpones or advances one check, respecting holds and cooldown', () => {
  const a = { now: 100, lastAttempt: 10, interval: 30, revisit: 110 };
  assert.deepEqual(announcedRefresh(a), { next:110,due:false,announced:true });
  assert.equal(announcedRefresh({...a,now:110}).due,true);
  assert.equal(announcedRefresh({...a,now:110,hold:true}).next,null);
  assert.equal(announcedRefresh({...a,lastAttempt:111}).next,141);
  assert.equal(announcedRefresh({...a,lastAttempt:90,cooldown:30}).next,120);
  assert.equal(announcedRefresh({...a,interval:500,revisit:90}).due,true);
  assert.throws(()=>announcedRefresh({...a,revisit:NaN}));
});
test('discovery ranks distinct public links and honors the visited set', () => {
  const links=['/old','/dates#one','/guide','https://evil.example/calendar','/dates','/a?key=s','https://book.example/list'];
  assert.deepEqual(discoveryLinks('https://p.example/',links.map((href,i)=>({href,rank:i+1})),
    {limit:2,externalHosts:['book.example'],visited:['https://p.example/old']}),
    ['https://book.example/list','https://p.example/dates']);
});
test('corroboration requires independent captures, agreement, scope and recency', () => {
  const a={subject:'s',authority:'a',value:'same',capture:'1',observed:95};
  const b={...a,authority:'b',capture:'2'};
  const check=rows=>corroborate('s',rows,{authorities:['a','b'],now:100,maxAge:10});
  assert.equal(check([a,b]),'same');
  for(const change of [{value:'different'},{subject:'other'},{capture:'1'},{observed:89},{observed:101},{authority:'a'}])
    assert.equal(check([a,{...b,...change}]),null);
  assert.equal(check([a,b,{...a,value:'other'}]),null);
});
test('excludes transaction paths and repeated calendar aliases before applying the limit',()=>{
  const hrefs=['/camps/','/schedule#today','/calendar','/calendar/','/class/cart','/checkout/','/gift_cards',
    '/gift%20certificates','/schedules/gift-card/1','/payment','/cartography'];
  assert.deepEqual(discoveryLinks('https://p.example/camps',hrefs.map(href=>({href,rank:1})),
    {limit:3,visited:['https://p.example/schedule/']}),['https://p.example/calendar','https://p.example/cartography']);
});

test('retries only the requested failures within the normal window and respects a release', () => {
  const attempt = (failures, delays = [2, 24]) => ({now:15,lastAttempt:10,interval:70,cooldown:4,retry:{failures,delays}});
  assert.deepEqual(refreshWindow(attempt(1)), {due:true,next:14});
  assert.deepEqual(refreshWindow(attempt(2)), {due:false,next:34});
  for (const n of [0, 3, 4]) assert.equal(refreshWindow(attempt(n)).next,80);
  assert.equal(refreshWindow(attempt(1,[100])).next,80);
  assert.equal(refreshWindow({...attempt(1),hold:true}).next,null);
  assert.equal(refreshWindow({...attempt(2),opening:18}).next,18);
  assert.equal(announcedRefresh({...attempt(1),revisit:99}).next,99);
  assert.equal(announcedRefresh({...attempt(1),revisit:9}).next,14);
  for (const n of [-1,0.5,NaN]) assert.throws(()=>refreshWindow(attempt(n)));
  for (const n of [-1,0,Infinity,NaN]) assert.throws(()=>refreshWindow(attempt(1,[n])));
});

import { compareOccurrences } from '@kontourai/directory';
test('reconciles simultaneous options without relying on the order of the schedule', () => {
  const a = {key:'room 1',start:'2028-02-29',end:'2028-03-02',from:'10',to:'12'};
  const b = {...a,key:'room 2',from:null,to:null};
  const compare = (rows, complete=true) => compareOccurrences([a,b],rows,{complete});
  assert.equal(compare([b,a]).exact,true);
  assert.equal(compare([a,b],false).exact,false);
  assert.equal(compareOccurrences([],[],{complete:true}).exact,false);
  assert.equal(compare([a,b,a]).duplicates,1);
  assert.equal(compareOccurrences([a,a],[a,a],{complete:true}).exact,false);
  assert.equal(compare([a]).missing,1);
  assert.equal(compare([a,b,{...a,key:'room 3'}]).added,1);
  for (const patch of [{end:'2028-03-03'},{from:'11'},{to:null}]) {
    assert.equal(compare([{...a,...patch},b]).changed,1);
    assert.equal(compare([{...a,...patch},b]).exact,false);
  }
  for (const patch of [{key:' '},{from:''},{to:undefined},{start:'2028-02-30'},
                        {start:'2027-02-29'},{end:'2028-02-15'},{start:'02/29/28'}]) {
    const result = compare([a,b,{...a,...patch}]);
    assert.equal(result.exact,false);
    assert.equal(result.invalid,1);
    assert.ok(!JSON.stringify(result).includes('room'));
  }
  assert.deepEqual(compare([a,{...b,key:'another room'}]),{
    exact:false,complete:true,matched:1,changed:0,missing:1,added:1,invalid:0,duplicates:0
  });
});

import { calendarOccurrences } from '@kontourai/directory';
test('joins a complete calendar before selecting a program or time slot', () => {
  const day = { date:'2027-01-04', program:'Winter', closed:false };
  const holiday = { ...day, date:'2027-01-01', closed:true };
  const am = {key:'Morning',from:'09:00',to:'12:00'};
  const pm = {key:'Afternoon',from:'13:00',to:'16:00'};
  const feed = {date:day.date,slots:[am,pm]};
  const join = (rows, days=[day,holiday]) => calendarOccurrences(days,rows);
  assert.deepEqual(join([feed]), [am,pm].map(slot=>({...slot,program:'Winter',start:day.date,end:day.date})));
  assert.deepEqual(join([{...feed,slots:[]}]),[]);
  for (const rows of [[],[feed,feed],[feed,{...feed,date:holiday.date}],[{...feed,slots:[am,am]}]])
    assert.equal(join(rows),undefined);
  for (const other of [day,{...day,program:'Other'},{...day,date:'2027-02-30'},{...day,date:'2027-04-30'}])
    assert.equal(join([feed],[day,other]),undefined);
  for (const change of [{key:' '},{to:'09:00'},{from:'13:00'},{to:'24:00'},{to:'9:60'}])
    assert.equal(join([{...feed,slots:[{...am,...change}]}]),undefined);
});

import { occurrenceAdditions } from '@kontourai/directory';
test('additions preserve published order and citations, only for complete supersets', () => {
  const existing = {key:'day',start:'2027-06-14',end:'2027-06-18',from:'09:00',to:'16:00'};
  const extra = {...existing,key:'morning',to:'12:00',quote:'Morning'};
  const later = {...extra,start:'2027-06-21',end:'2027-06-25'};
  const read = (rows, complete=true) => occurrenceAdditions([existing],rows,{complete});
  assert.deepEqual(read([later,existing,extra]),[later,extra]);
  assert.deepEqual(read([existing]),[]);
  assert.equal(read([existing,extra],false),undefined);
  assert.equal(occurrenceAdditions([], [existing], {complete:true}),undefined);
  for (const rows of [[extra], [existing,extra,extra], [existing,{...extra,start:'2027-02-29'}],
    [extra,{...existing,to:'15:00'}], [extra,{...existing,end:'2027-06-17'}]]) {
    assert.equal(read(rows),undefined);
  }
});

import { reviewedDestination } from '@kontourai/directory';
test('reviewed moves only monitor a named subject on a specific, unexpired redirect', () => {
  const rule = { subject:'north/studio', from:'https://old.example/classes',
    landing:'https://www.new.example/', page:'https://new.example/studio/', expires:500 };
  const match = (changes={},rules=[rule]) => reviewedDestination(rules,{...rule,now:499,...changes});
  assert.equal(match(),rule.page);
  for (const change of [{subject:'south/studio'}, {from:'https://old.example/'},
    {landing:'https://www.new.example/second'}, {now:500}, {now:NaN}]) assert.equal(match(change),null);
  assert.equal(match({},[rule,rule]),null);
  assert.equal(match({},[]),null);
  for (const page of ['http://new.example/', 'https://new.example.evil.test/', 'https://cdn.new.example/',
      'https://new.example/payments', 'https://new.example/%63art/', 'https://new.example/?data',
      'https://new.example/#news', 'https://name@new.example/', 'https://new.example:8888/', 'not a URL'])
    assert.equal(match({},[{...rule,page}]),null);
  const direct = {...rule,page:rule.landing};
  assert.equal(match({},[direct]),rule.landing);
});

import { matchReviewedFacts } from '@kontourai/directory';
test('only an intact, unchanged document can confirm the complete saved fact set', () => {
  const rule = {subject:'studio/print',page:'https://arts.example/print',expires:800,
    digest:'a'.repeat(64),rows:[['beginner',7,10],['advanced',10,14]]};
  const matches = (change={}, rules=[rule]) =>
    matchReviewedFacts(rules,{...rule,now:700,complete:true,...change});
  assert.equal(matches({rows:[...rule.rows].reverse()}),true);
  for (const change of [{subject:'studio/clay'},{page:'https://arts.example/other'},
      {now:800},{now:NaN},{complete:false},{digest:'b'.repeat(64)},{rows:[]},{rows:[rule.rows[0]]},
      {rows:[rule.rows[0],rule.rows[0]]},{rows:[rule.rows[0],['advanced','10',14]]}])
    assert.equal(matches(change),false);
  for (const change of [{page:'http://arts.example/'},{page:'https://arts.example/cart'},
      {digest:'short'},{rows:[[]]},{rows:[[' ']]},{rows:[[null]]},{rows:[[NaN]]},{rows:[[],[]]},
      {rows:[['x'],['x']]}]) assert.equal(matches(change,[{...rule,...change}]),false);
  assert.equal(matches({},[rule,rule]),false);
  assert.equal(matches({},[{...rule,expires:1},rule]),true);
});

import { recoveryPreference } from '@kontourai/directory';
test('recovery prefers a method only after repeated complete reads of the current source', () => {
  const opts = {source:'https://a.example/camps', methods:['feed','html','browser'], now:1000, maxAge:500};
  const read = (method, at, outcome='complete', source=opts.source) => ({source,method,at,outcome});
  const prefer = (reads, o={}) => recoveryPreference(reads,{...opts,...o});
  const two = [read('browser',600), read('browser',700)];
  assert.deepEqual(prefer(two), {status:'preferred', preferred:'browser', order:['browser','feed','html'],
    streaks:{feed:0,html:0,browser:2}, reset:false, ignored:0});
  assert.equal(prefer([read('browser',700)]).status,'insufficient');
  assert.equal(prefer([read('browser',700)],{minSuccesses:1}).preferred,'browser');
  // Partial or failed work, including a tie at the same moment, restarts the streak.
  for (const outcome of ['partial','failed']) {
    assert.equal(prefer([...two, read('browser',800,outcome)]).preferred,null);
    assert.equal(prefer([read('browser',700,outcome), ...two]).preferred,null);
  }
  // Evidence older than maxAge does not count; the boundary is inclusive.
  assert.equal(prefer([read('browser',499), read('browser',700)]).preferred,null);
  assert.equal(prefer([read('browser',500), read('browser',700)]).preferred,'browser');
  // A changed source discards earlier evidence, even after returning to the old source.
  const moved = [...two, read('html',800,'failed','https://b.example/')];
  assert.deepEqual(prefer(moved), {...prefer([]), status:'reset', reset:true});
  assert.equal(prefer([...moved, read('browser',900)]).preferred,null);
  assert.equal(prefer([...moved, read('feed',850), read('feed',900)]).preferred,'feed');
  // Longest streak wins; ties keep the caller's order.
  assert.equal(prefer([...two, read('html',650), read('html',750), read('html',760)]).preferred,'html');
  assert.equal(prefer([...two, read('html',650), read('html',750)]).preferred,'html');
  // Unknown methods, malformed and future reads never count.
  const bad = [read('ftp',700), read('ftp',710), read('browser',NaN), read('browser',1001),
    read('browser',700,'unknown'), read('browser',700,'complete',' '), null];
  assert.deepEqual(prefer(bad).ignored,5);
  assert.equal(prefer([read('browser',600), ...bad]).preferred,null);
  for (const o of [{source:''},{methods:[]},{methods:['a','a']},{methods:[' ']},{now:NaN},{maxAge:0},{minSuccesses:0}])
    assert.throws(()=>prefer([],o));
});

import { releasePrediction } from '@kontourai/directory';
test('release predictions need independent, agreeing seasons and never become facts', () => {
  const rows = [{season:2025,date:'2025-02-03',capture:'c1'},{season:2026,date:'2026-02-10',capture:'c2'}];
  const predict = (r=rows, o={}) => releasePrediction(r,{season:2027,today:'2026-12-16',...o});
  assert.deepEqual(predict(), {status:'predicted',start:'2027-01-27',end:'2027-02-17',phase:'before',
    seasons:[2026,2025],ignored:0});
  assert.equal(predict(rows,{today:'2027-01-27'}).phase,'within');
  assert.equal(predict(rows,{today:'2027-02-17'}).phase,'within');
  assert.equal(predict(rows,{today:'2027-02-18'}).phase,'after');
  assert.equal(predict(rows,{margin:0}).start,'2027-02-03');
  // One season, a shared capture, or a stale season is insufficient.
  assert.equal(predict(rows.slice(1)).status,'insufficient');
  assert.deepEqual(predict([rows[0],{...rows[1],capture:'c1'}]),{status:'insufficient',seasons:[],ignored:2});
  assert.equal(predict(rows,{season:2028,lookback:2}).status,'insufficient');
  assert.equal(predict(rows,{minSeasons:3}).status,'insufficient');
  // Repeated sightings of the same date corroborate; different dates conflict.
  assert.equal(predict([...rows,{...rows[0],capture:'c3'}]).status,'predicted');
  assert.equal(predict([...rows,{...rows[0],date:'2025-03-01',capture:'c3'}]).status,'conflicting');
  assert.equal(predict([rows[0],{...rows[1],date:'2026-04-01'}]).status,'conflicting');
  assert.equal(predict(rows,{tolerance:6}).status,'conflicting');
  assert.equal(predict(rows,{tolerance:7}).status,'predicted');
  // A release in the preceding December is valid; leap days project to February 28.
  const winter = [{season:2024,date:'2024-02-29',capture:'a'},{season:2026,date:'2025-12-31',capture:'b'}];
  assert.equal(predict(winter,{tolerance:60,margin:0}).start,'2026-12-31');
  assert.equal(predict(winter,{tolerance:60,margin:0}).end,'2027-02-28');
  // An observation for the target season supersedes any prediction.
  assert.deepEqual(predict([...rows,{season:2027,date:'2026-12-01',capture:'c4'}]),
    {status:'observed',seasons:[2027],ignored:0});
  // Invalid, future and out-of-season rows are ignored.
  for (const bad of [{date:'2025-02-30'},{date:'2023-12-31'},{date:'2026-12-17',season:2026},{capture:' '},{season:2025.5}])
    assert.equal(predict([...rows,{...rows[0],capture:'x',...bad}]).ignored,1);
  for (const o of [{season:2027.5},{today:'2026-13-01'},{minSeasons:1},{lookback:1,minSeasons:2,season:NaN},{tolerance:-1},{margin:0.5}])
    assert.throws(()=>predict(rows,o));
});

import { fieldRechecks } from '@kontourai/directory';
test('field rechecks select expired evidence and hold fields under review', () => {
  const now = 1000;
  const fields = [{field:'ages',checked:900,maxAge:200},{field:'price',checked:300,maxAge:600},
    {field:'dates',checked:null,maxAge:100},{field:'hours',checked:100,maxAge:500},{field:'name',checked:2000,maxAge:9}];
  assert.deepEqual(fieldRechecks(fields,{now}),
    {recheck:['dates','name','hours','price'],deferred:[],held:[],fresh:['ages'],unknown:['dates','name'],next:1100});
  assert.equal(fieldRechecks(fields,{now:899+200}).fresh.length,1);
  assert.deepEqual(fieldRechecks([fields[0]],{now:1100}).recheck,['ages']);
  assert.deepEqual(fieldRechecks(fields,{now,limit:2}).deferred,['hours','price']);
  assert.deepEqual(fieldRechecks(fields,{now,reviews:[['price']]}).held,['price']);
  assert.deepEqual(fieldRechecks(fields,{now,reviews:[[]]}).recheck,[]);
  assert.deepEqual(fieldRechecks(fields,{now,reviews:[['name']],identity:['name']}).held,['price','dates','hours','name']);
  assert.deepEqual(fieldRechecks([fields[0]],{now}),{recheck:[],deferred:[],held:[],fresh:['ages'],unknown:[],next:1100});
  for (const bad of [[fields[0],fields[0]],[{...fields[0],field:' '}],[{...fields[0],maxAge:0}],[{...fields[0],maxAge:NaN}]])
    assert.throws(()=>fieldRechecks(bad,{now}));
  for (const o of [{now:NaN},{now,limit:-1},{now,limit:1.5}]) assert.throws(()=>fieldRechecks(fields,o));
});

import { proposalRetirement } from '@kontourai/directory';
test('only demonstrably obsolete, untouched proposals become eligible for retirement', () => {
  const proposal = {created:100,reviewing:false,fields:[{field:'price',proposed:250,current:250},
    {field:'ages',proposed:'5-9',current:'6-10',decided:150}]};
  const opts = {now:1000,minAge:500,observed:900,complete:true};
  const retire = (p={},o={}) => proposalRetirement({...proposal,...p},{...opts,...o});
  assert.deepEqual(retire(),{eligible:true,blockers:[],applied:['price'],superseded:['ages'],unknown:[],open:[]});
  assert.deepEqual(retire({reviewing:true}).blockers,['reviewing']);
  assert.equal(retire({reviewing:undefined}).eligible,false);
  assert.deepEqual(retire({},{minAge:901}).blockers,['recent']);
  assert.equal(retire({},{minAge:900}).eligible,true);
  // Partial, stale or missing readings make applied fields unknown.
  for (const o of [{complete:false},{observed:100},{observed:1001},{observed:null}])
    assert.deepEqual(retire({},o).unknown,['price']);
  const field = (f) => retire({fields:[{field:'price',proposed:250,...f}]});
  assert.deepEqual(field({current:300}).open,['price']);
  assert.deepEqual(field({}).unknown,['price']);
  assert.deepEqual(field({current:'250'}).open,['price']);
  assert.equal(field({current:null,proposed:null}).eligible,true);
  assert.deepEqual(field({current:300,decided:100}).open,['price']);
  assert.equal(field({current:300,decided:101}).eligible,true);
  for (const p of [{fields:[]},{created:1001},{created:NaN},{fields:[...proposal.fields,proposal.fields[0]]},
      {fields:[{field:'price',proposed:NaN}]},{fields:[{field:' ',proposed:1}]},{fields:[{field:'x',proposed:{}}]},
      {fields:[{field:'x',proposed:1,current:[1]}]},{fields:[{field:'x',proposed:1,decided:1001}]}])
    assert.deepEqual(retire(p),{eligible:false,blockers:['invalid'],applied:[],superseded:[],unknown:[],open:[]});
  for (const o of [{now:NaN},{minAge:-1},{minAge:NaN}]) assert.throws(()=>retire({},o));
});

test('evidence helpers fail closed on duplicates, simultaneous moves, sparse data and calendar bounds', () => {
  const opts = {source:'s', methods:['feed','html'], now:1000, maxAge:500};
  const read = (method, at, outcome='complete', source='s') => ({source,method,at,outcome});
  const prefer = (reads, o={}) => recoveryPreference(reads,{...opts,...o});
  // One success recorded twice is still one success.
  const once = read('html',700);
  assert.equal(prefer([once,once]).status,'insufficient');
  assert.equal(prefer([once,{...once}]).streaks.html,1);
  assert.equal(prefer([read('html',600),once,once]).preferred,'html');
  // At one instant the worst outcome per method wins, in any order.
  for (const outcome of ['partial','failed']) {
    const tie = [read('html',600), once, read('html',700,outcome)];
    assert.equal(prefer(tie).streaks.html,0);
    assert.equal(prefer([...tie].reverse()).streaks.html,0);
  }
  // Another source at the same instant discards that whole instant, in any order.
  const moved = [read('html',600), once, read('feed',700,'complete','t'), read('html',800)];
  for (const reads of [moved, [...moved].reverse(), [moved[2],moved[0],moved[3],moved[1]]])
    assert.deepEqual(prefer(reads), {status:'reset', preferred:null, order:['feed','html'],
      streaks:{feed:0,html:1}, reset:true, ignored:0});
  assert.throws(()=>prefer([],{methods:['feed',,]}),RangeError);

  // Sparse or missing proposal data is invalid, never a crash.
  const ro = {now:1000,minAge:0,observed:900,complete:true};
  const invalid = {eligible:false,blockers:['invalid'],applied:[],superseded:[],unknown:[],open:[]};
  const sparse = [{field:'a',proposed:1,current:1}]; sparse.length = 2;
  for (const p of [{created:1,reviewing:false,fields:Array(1)},{created:1,reviewing:false,fields:sparse},
      {created:1,reviewing:false,fields:{length:1,0:{field:'a',proposed:1}}},{created:'1',reviewing:false,fields:[{field:'a',proposed:1}]},
      {reviewing:false},null,undefined])
    assert.deepEqual(proposalRetirement(p,ro),invalid);
  assert.throws(()=>fieldRechecks(Array(1),{now:1}),RangeError);

  // Windows stay valid four-digit ISO dates; clamping never changes the phase.
  const late = [{season:9997,date:'9997-12-30',capture:'a'},{season:9998,date:'9998-12-30',capture:'b'}];
  assert.deepEqual(releasePrediction(late,{season:9999,today:'9998-12-31'}),
    {status:'predicted',start:'9999-12-23',end:'9999-12-31',phase:'before',seasons:[9998,9997],ignored:0});
  const wide = releasePrediction(late,{season:9999,today:'9998-12-31',margin:Number.MAX_SAFE_INTEGER});
  assert.deepEqual([wide.start,wide.end,wide.phase],['0000-01-01','9999-12-31','within']);
  const early = [{season:1001,date:'1000-01-02',capture:'a'},{season:1002,date:'1001-01-02',capture:'b'}];
  const first = releasePrediction(early,{season:1003,today:'1001-02-01',margin:800000});
  assert.equal(first.start,'0000-01-01');
  assert.match(first.end,/^\d{4}-\d\d-\d\d$/);
});

import { planSourceCheck } from '@kontourai/directory';
const history = { now: 100, allowed: true, completed: 40, attempt: { at: 80, outcome: 'failed' },
  requested: null, requestLifetime: 30, runTimeout: 20, interval: 100, cooldown: 10 };
test('an unchanged camp page followed by a failed read retains its last complete time', () => {
  const plan = planSourceCheck({ ...history, retry: { failures: 1, delays: [20] } });
  assert.equal(plan.completed, 40);
  assert.equal(plan.next, 100);
  assert.equal(plan.due, true);
  assert.equal(plan.status, 'failed');
  assert.equal(plan.canRequest, true);
  assert.equal(planSourceCheck({ ...history, attempt: { at: 80, outcome: 'partial' } }).completed, 40);
});
test('a publisher check respects holds, cooldown, timeouts, expiry and consumed requests', () => {
  const queued = { ...history, requested: 81 };
  assert.equal(planSourceCheck(queued).due, true);
  assert.equal(planSourceCheck(queued).canRequest, false);
  assert.equal(planSourceCheck({ ...queued, now: 89 }).due, false);
  for (const allowed of [false, undefined, 1]) {
    const plan = planSourceCheck({ ...queued, allowed });
    assert.deepEqual([plan.status, plan.next, plan.canRequest, plan.due], ['held', null, false, false]);
  }
  assert.equal(planSourceCheck({ ...queued, now: 111 }).status, 'failed');
  assert.equal(planSourceCheck({ ...queued, requested: 80 }).status, 'failed');
  const active = { ...history, attempt: { at: 81, outcome: 'running' } };
  assert.equal(planSourceCheck(active).canRequest, false);
  assert.equal(planSourceCheck({ ...active, now: 101 }).status, 'stalled');
  assert.equal(planSourceCheck({ ...active, now: 101 }).canRequest, true);
});
test('new sources and malformed timing', () => {
  assert.equal(planSourceCheck({ ...history, attempt: null, completed: null }).due, true);
  for (const overrides of [{requested: 101}, {completed: 81}, {runTimeout: 0}, {cooldown: NaN},
    {attempt: {at: 50, outcome: 'complete'}}, {attempt: {at: 80, outcome: 'other'}}])
    assert.throws(() => planSourceCheck({ ...history, ...overrides }), RangeError);
});

test('scheduled openings and manual checks advance the same window once', () => {
  const scheduled = { ...history, opening: 95, requestLifetime: undefined, runTimeout: undefined };
  assert.equal(planSourceCheck(scheduled).next, 95);
  assert.equal(planSourceCheck({ ...scheduled, opening: 85 }).next, 90);
  assert.equal(planSourceCheck({ ...scheduled, opening: 80 }).next, 180);
  assert.equal(planSourceCheck({ ...scheduled, opening: 110 }).due, false);
  assert.equal(planSourceCheck({ ...scheduled, allowed: false }).next, null);
  assert.equal(planSourceCheck({ ...history, opening: 95, requested: 99 }).next, 95);
  assert.equal(planSourceCheck({ ...history, opening: 75, requested: 99 }).next, 99);
  assert.throws(() => planSourceCheck({ ...scheduled, requested: 90 }), RangeError);
  assert.throws(() => planSourceCheck({ ...scheduled, attempt: { at: 90, outcome: 'running' } }), RangeError);
  assert.throws(() => planSourceCheck({ ...scheduled, opening: NaN }), RangeError);
});

import { sourceRegistry, sourceEvidence, sourceHealth, sourceBatch, sourceWorkers, sourceDecision } from '@kontourai/directory';

test('source uses are explicit, immutable and closed to paused or unknown sources', () => {
  const policy = { id:'publisher', enabled:true, uses:['check'], interval:30, cooldown:2, maxAge:60 };
  const registry = sourceRegistry([policy, {...policy, id:'paused', enabled:false}]);
  policy.uses.push('publish');
  assert.equal(registry.permits('publisher','check'),true);
  assert.equal(registry.permits('publisher','publish'),false);
  assert.equal(registry.permits('paused','check'),false);
  assert.equal(registry.permits('constructor','check'),false);
  assert.throws(() => registry.lookup('publisher').uses.push('publish'));
  assert.throws(() => sourceRegistry([policy,policy]));
  assert.throws(() => sourceRegistry([{...policy,maxAge:NaN}]));
});

test('only exact source evidence can carry a human verification', () => {
  const read = { binding:'release', observedAt:5, extent:'full' };
  const inspect = (input) => sourceEvidence('release', input, 10, 6);
  assert.deepEqual(inspect(read),{state:'current',observedAt:5,verifiedAt:null});
  assert.equal(inspect({...read,verifiedAt:6}).verifiedAt,6);
  assert.equal(inspect({...read,verifiedAt:6,extent:'limited'}).verifiedAt,null);
  assert.equal(inspect({...read,binding:'previous'}).state,'changed');
  assert.equal(inspect({...read,observedAt:4}).state,'stale');
  assert.equal(inspect({...read,verifiedAt:4}).state,'invalid');
  assert.equal(inspect({...read,observedAt:11}).state,'invalid');
  assert.equal(inspect(null).state,'missing');
});

test('health gives review holds precedence and preserves earlier success after failure', () => {
  const evidence = sourceEvidence('s',{binding:'s',observedAt:10,extent:'full'},11,20);
  const base = { evidence, review:false, held:false, failed:false, due:true };
  assert.equal(sourceHealth(base).attention,false);
  assert.deepEqual(sourceHealth({...base,failed:true}),{action:'recover',attention:true,evidence});
  assert.equal(sourceHealth({...base,held:true,failed:true}).action,'inspect');
  assert.equal(sourceHealth({...base,held:true,review:true}).action,'review');
  assert.equal(sourceHealth({...base,running:true}).action,'wait');
});

test('batch preserves priority, scope, uniqueness and integer reservations', () => {
  const costs = { a:2, b:3, c:null, d:1, e:0, f:-1 };
  const options = {id:x=>x,eligible:x=>x!=='blocked',limit:3,budget:{remaining:3,units:x=>costs[x]}};
  assert.deepEqual(sourceBatch(['blocked','a','a','b','c','f','d','e'],options),
    {selected:['a','d','e'],reserved:3,overBudget:3});
  assert.throws(() => sourceBatch([],{...options,limit:-1}));
  assert.throws(() => sourceBatch([],{...options,budget:{remaining:NaN}}));
});

test('bounded workers release a slot on error and respect waiting order', async () => {
  assert.throws(() => sourceWorkers(0));
  const workers = sourceWorkers(2);
  let active=0, peak=0;
  const order=[];
  const results = await Promise.allSettled([1,2,3,4].map(id=>workers.run(async()=>{
    order.push(id); peak=Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    if (id===1) throw Error('failed');
    return id;
  })));
  assert.equal(peak,2);
  assert.deepEqual(order,[1,2,3,4]);
  assert.equal(results[0].status,'rejected');
  assert.equal(results[3].value,4);
});

test('decisions bind an allowed outcome to the current scoped revision and authenticated actor', () => {
  const current={id:'s',revision:'r1'};
  const submitted={...current,decision:'approve',actor:'forged',note:'private'};
  const context={allowed:['approve','reject'],actor:'staff',now:4};
  assert.deepEqual(sourceDecision(current,submitted,context),{...current,decision:'approve',actor:'staff',at:4});
  for (const change of [{id:'other'},{revision:'r2'},{decision:'publish'}])
    assert.equal(sourceDecision(current,{...submitted,...change},context),null);
  assert.equal(sourceDecision(null,submitted,context),null);
  assert.equal(sourceDecision(current,submitted,{...context,actor:''}),null);
});

import { workQueue, sourceDelta, automationPolicy, outcomeRate } from '@kontourai/directory';

test('only active work alerts and each alert links to its highest priority evidence', () => {
  const rows = ['scheduled','open','started','resolved','open'].map((state,i) =>
    ({state, secret:'private', urgent:i === 2, since:i || null, signals:{failure:1,change:i}}));
  const result = workQueue(rows, r=>r);
  assert.deepEqual(result.open,[rows[2],rows[1],rows[4]]);
  assert.deepEqual(result.digest,{failure:3,change:7,overdue:0});
  assert.equal(result.targets.change, rows[2]);
  assert.equal(result.targets.overdue,undefined);
  assert.throws(()=>workQueue(rows,()=>({state:'open',since:null,signals:{failure:-1}})));
  assert.deepEqual(workQueue([],r=>r).open,[]);
});

test('missing evidence and holds cannot authorize reuse', () => {
  const before = {page:'private',count:0};
  const policy = {permitted:true, held:false, complete:true};
  const delta = sourceDelta(['page','count'],before,{page:'changed',count:null});
  assert.deepEqual(delta,{state:'uncertain',changed:['page'],unknown:['count']});
  for (const after of [null,{}, {page:'private',count:NaN}, {page:'new',count:0}]) {
    assert.equal(automationPolicy({...policy,delta:sourceDelta(['page','count'],before,after)}).reuse,false);
  }
  const same = sourceDelta(['page','count'],before,before);
  assert.deepEqual(automationPolicy({...policy,delta:same}),{observe:true,reuse:true});
  assert.equal(automationPolicy({...policy,complete:false,delta:same}).reuse,false);
  for (const override of [{held:true},{permitted:false},{held:undefined}])
    assert.deepEqual(automationPolicy({...policy,...override,delta:same}),{observe:false,reuse:false});
  assert.throws(()=>sourceDelta([],before,before));
});

test('outcome rates distinguish no opportunity from no outcome', () => {
  assert.equal(outcomeRate(1,0),null);
  assert.equal(outcomeRate(0,4),0);
  assert.equal(outcomeRate(4,3),133);
  assert.throws(()=>outcomeRate(-1,4));
});
