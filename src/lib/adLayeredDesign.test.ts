import { describe, expect, it } from 'vitest';
import { adContrast, createAdDesign, parseAdDesign, repairAdDesign } from './adLayeredDesign';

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
  design.layers[0]={...design.layers[0],x:99,color:'#fff9e9',fill:'#fff9e9'};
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
  for(const changed of [{...design,background:'data:image/svg+xml;base64,AAAA'},{...design,width:90000},{...design,layers:[design.layers[0],design.layers[0]]},{...design,layers:design.layers.map(layer=>({...layer,font:'evil";background:url(x)'}))}])expect(()=>parseAdDesign(JSON.stringify(changed))).toThrow();
 });
});
