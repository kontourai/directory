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
