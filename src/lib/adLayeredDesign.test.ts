import { describe, expect, it } from 'vitest';
import { adContrast, createAdDesign, parseAdDesign, repairAdDesign, restyleAdDesign } from './adLayeredDesign';

const ad={title:'Test',hookPl:'Sprawdź ofertę',ctaPl:'Zapisz się',prompt:'original',needsImage:false,imageNote:'',styleId:'sketch'};
const background='data:image/png;base64,AAAA';
describe('editable advertisement projects',()=>{
 it('round-trips an independent background, exact copy and CTA styling',()=>{
  const design=createAdDesign(ad,background,1080,1350);
  design.layers[0].text='Nowy nagłówek';design.layers[0].x=16;
  expect(parseAdDesign(JSON.stringify(design))).toEqual(design);
  expect(design.layers.find(layer=>layer.id==='cta')?.text).toBe('Zapisz się');
 });
 it('repairs spelling, positions and contrast while preserving the original image',()=>{
  const design=createAdDesign(ad,background,1024,1024);
  design.layers[0]={...design.layers[0],x:99,color:'#fff9e9',fill:'#fff9e9',surface:'solid'};
  const fixed=repairAdDesign(design,[{layerId:'headline',replacement:'Sprawdź szczegóły'}]);
  expect(fixed.background).toBe(background);expect(fixed.layers[0].text).toBe('Sprawdź szczegóły');
  expect(fixed.layers[0].x+fixed.layers[0].width).toBeLessThanOrEqual(95);
  expect(adContrast(fixed.layers[0].color,fixed.layers[0].fill)).toBeGreaterThanOrEqual(4.5);
  expect(design.layers[0].x).toBe(99);
 });
 it('preserves a manually chosen composition and palette when fixing only spelling',()=>{
  const design=createAdDesign(ad,background,1024,1024);
  design.layers[0]={...design.layers[0],x:12,y:9,width:50,height:22,color:'#343434'};
  const fixed=repairAdDesign(design,[{layerId:'headline',replacement:'Nowy zapis'}]);
  expect(fixed).toEqual({...design,layers:design.layers.map(layer=>layer.id==='headline'?{...layer,text:'Nowy zapis'}:layer)});
 });
 it('rejects executable images, duplicate IDs and invalid project dimensions',()=>{
  const design=createAdDesign(ad,background,1024,1024);
  for(const changed of [{...design,background:'data:image/svg+xml;base64,AAAA'},{...design,width:90000},{...design,scrim:101},{...design,treatment:'evil'},{...design,layers:[design.layers[0],design.layers[0]]},{...design,layers:design.layers.map(layer=>({...layer,font:'evil";background:url(x)'}))},{...design,layers:design.layers.map(layer=>({...layer,surface:'evil'}))}])expect(()=>parseAdDesign(JSON.stringify(changed))).toThrow();
 });
 it('uses distinct compositions without stacks of panels and restyles without losing edited copy',()=>{
  const paper=createAdDesign(ad,background,1024,1024);
  expect(paper.treatment).toBe('paper');expect(paper.layers[0].font).toBe('Comic Sans MS');
  expect(paper.layers.filter(layer=>layer.id!=='cta').every(layer=>layer.surface==='none')).toBe(true);
  paper.layers[0].text='Mój własny hook';paper.layers[4].text='Moje CTA';
  const poster=restyleAdDesign(paper,ad,'poster');
  expect(poster.layers[0].font).toBe('Anton');expect(poster.layers[0].size).toBeGreaterThan(paper.layers[0].size);
  expect(poster.layers.map(layer=>layer.text)).toEqual(paper.layers.map(layer=>layer.text));
  expect(poster.background).toBe(background);expect(parseAdDesign(JSON.stringify(poster))).toEqual(poster);
 });
 it('repairs measured image contrast without adding a rectangle or moving the scene',()=>{
  const design=createAdDesign({...ad,styleId:'mountains'},background,1024,1024);
  design.layers[0].color='#343434';
  const fixed=repairAdDesign(design,[],[{layerId:'headline',kind:'contrast',message:'Słaby kontrast'}]);
  expect(fixed.scrim).toBe(95);expect(fixed.layers[0].color).toBe('#ffffff');
  expect(fixed.layers[0].surface).toBe('none');expect(fixed.layers[0].x).toBe(design.layers[0].x);expect(fixed.background).toBe(background);
 });
 it('continues reading previous projects with opaque layers exactly as saved',()=>{
  const design=createAdDesign(ad,background,1024,1024);
  delete design.treatment;delete design.scrim;
  design.layers.forEach(layer=>{delete layer.surface;delete layer.verticalAlign;delete layer.emphasis;delete layer.accent;});
  expect(parseAdDesign(JSON.stringify(design))).toEqual(design);
 });
});
