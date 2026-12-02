import assert from 'node:assert/strict';
import {test} from 'node:test';
import sharp from 'sharp';
import {inspectAd} from '../dist/lib/adInspection.js';
import {compileAdBackground,compileAdPrompt} from '../dist/lib/adCreative.js';

test('background mode removes the visible copy contract and prioritizes text-free composition',()=>{
 const ad={styleId:'pinned',hookPl:'Tylko zatwierdzony hook',subheadPl:'',benefitsPl:[],ctaPl:'Zapisz się',badgePl:'',colors:['#112233','#ffffff','#ff9944'],needsImage:false,imageNote:'Obiekt',includePeople:false,emphasisPl:'hook',artDirectionEn:'A pinned paper note attached with a pushpin on a quiet corkboard. No people.',layoutEn:'Main note on the left.'};
 const prompt=compileAdBackground(compileAdPrompt(ad));
 assert(!prompt.includes('BEGIN_VISIBLE_TEXT'));assert(!prompt.includes('Tylko zatwierdzony hook'));assert.match(prompt,/ABSOLUTE TEXT-FREE OUTPUT/);assert.match(prompt,/NO PEOPLE/);assert.match(prompt,/pinned paper note/);
 assert.throws(()=>compileAdBackground('random prompt'));
});
test('inspection uses the actual rendered image and approved layer text, limits safe replacements',async()=>{
 const png=await sharp({create:{width:64,height:64,channels:3,background:'#ffffff'}}).png().toBuffer();
 const result=await inspectAd(async request=>{
  assert.equal(request.images[0].mediaType,'image/jpeg');assert(request.images[0].data.length>0);
  assert.equal(JSON.parse(request.input).layers[0].text,'Sprawdz oferte');
  return {issues:[{layerId:'headline',kind:'spelling',message:'Brakuje znaków.',replacement:'Sprawdź ofertę'},{layerId:'headline',kind:'scene',message:'Zła sceneria.',replacement:'Nieautoryzowana oferta'}],hooks:['Sprawdź ofertę','Poznaj ofertę','Dowiedz się więcej'],sceneMatches:false,sceneNote:'Sprawdź tło.'};
 },{image:'data:image/png;base64,'+png.toString('base64'),brief:'Nasza oferta',layers:[{id:'headline',text:'Sprawdz oferte'}]},new AbortController().signal);
 assert.equal(result.issues[0].replacement,'Sprawdź ofertę');assert.equal(result.issues[1].replacement,'');assert.equal(result.hooks.length,3);
});
test('invalid inputs never invoke the inspection provider',async()=>{
 let called=false;
 await assert.rejects(inspectAd(async()=>{called=true;},{image:'https://example.test/secret',layers:[]},new AbortController().signal));
 assert.equal(called,false);
});

test('inspection uses the actual canvas and scene without obsolete format or typography instructions',async()=>{
 const png=await sharp({create:{width:160,height:160,channels:3,background:'#ffffff'}}).png().toBuffer();
 const prompt='Create ONE finished advertising image.\n\nArt direction: A mountain trail with natural stone and no people.\n\nLayout: horizontal 3:2, CTA in the footer.\n\nTypography direction: an enormous serif headline.\n\n'+('Long original rendering instructions. '.repeat(250))+'\n\nBEGIN_VISIBLE_TEXT\n["Stary napis"]\nEND_VISIBLE_TEXT';
 await inspectAd(async request=>{
  const input=JSON.parse(request.input);
  assert.deepEqual(input.canvas,{width:160,height:160});
  assert.equal(input.brief.scene,'A mountain trail with natural stone and no people.');
  assert(!request.input.includes('horizontal 3:2'));assert(!request.input.includes('enormous serif'));assert(!request.input.includes('Stary napis'));
  assert.equal(input.layers[0].text,'Mój nowy napis');assert.match(request.instructions,/Użytkownik mógł zmienić format/);
  return {issues:[],hooks:[],sceneMatches:true,sceneNote:''};
 },{image:'data:image/png;base64,'+png.toString('base64'),brief:prompt,layers:[{id:'headline',text:'Mój nowy napis'}]},new AbortController().signal);
});
