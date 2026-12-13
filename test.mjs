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
