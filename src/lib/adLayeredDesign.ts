import type { AdPromptResult } from '@/pages/AdPromptGenerator';

export type AdLayer = {
  id: string; label: string; text: string; x: number; y: number; width: number; height: number;
  size: number; color: string; fill: string; font: string; align: 'left' | 'center'; bold: boolean;
};
export type AdDesign = { version: 1; background: string; sourceId?: string; width: number; height: number; layers: AdLayer[]; hooks: string[] };
export type AdCheck = { layerId: string; message: string };
export const AD_FONTS = ['system-ui', 'Georgia', 'Comic Sans MS', 'Impact'] as const;
const hex = (value: string) => /^#[a-f\d]{6}$/i.test(value);
export function adContrast(a: string, b: string) {
  const luminance = (color: string) => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
}
export const adReadableColor = (background: string) => adContrast('#ffffff', background) >= adContrast('#111111', background) ? '#ffffff' : '#111111';

export function createAdDesign(ad: AdPromptResult, background: string, width: number, height: number): AdDesign {
  const handmade = ['sketch', 'doodle', 'minimal', 'pinned', 'editorial'].includes(ad.styleId || '');
  const fill = handmade ? '#fff9e9' : '#101827';
  const accent = ad.colors?.find((color, i) => i >= 2 && hex(color)) || '#e56335';
  const font = ['sketch', 'doodle', 'pinned'].includes(ad.styleId || '') ? 'Comic Sans MS' : 'system-ui';
  const layer = (id: string, label: string, text: string, y: number, height: number, size: number): AdLayer => ({ id, label, text, x: 7, y, width: 59, height, size, color: adReadableColor(fill), fill, font, align: 'left', bold: id === 'headline' || id === 'cta' });
  return { version: 1, background, width, height, hooks: [ad.hookPl, '', ''], layers: [
    layer('headline', 'Nagłówek', ad.hookPl, 7, 24, 66),
    layer('subhead', 'Podtytuł', ad.subheadPl || '', 34, 11, 34),
    layer('benefits', 'Korzyści', (ad.benefitsPl || []).map(text => '✓ ' + text).join('\n'), 48, 20, 34),
    layer('badge', 'Etykieta', ad.badgePl || '', 70, 7, 32),
    { ...layer('cta', 'Przycisk CTA', ad.ctaPl || 'Poznaj szczegóły', 79, 10, 36), fill: accent, color: adReadableColor(accent), align: 'center' },
  ] };
}

export function parseAdDesign(source: string): AdDesign {
  if (source.length > 24_000_000) throw new Error('Projekt jest za duży.');
  const design = JSON.parse(source) as AdDesign;
  if (design?.version !== 1 || typeof design.background !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(design.background)) throw new Error('Niepoprawny plik projektu reklamy.');
  if (design.sourceId !== undefined && (typeof design.sourceId !== 'string' || design.sourceId.length > 12000)) throw new Error('Niepoprawne źródło projektu.');
  if (![design.width, design.height].every(n => Number.isInteger(n) && n >= 64 && n <= 4096) || design.width * design.height > 12_000_000) throw new Error('Niepoprawne wymiary projektu.');
  if (!Array.isArray(design.layers) || design.layers.length > 10 || !design.layers.length || !Array.isArray(design.hooks) || design.hooks.length !== 3 || !design.hooks.every(text => typeof text === 'string' && text.length <= 160)) throw new Error('Niepoprawne warstwy projektu.');
  const ids = new Set<string>();
  for (const layer of design.layers) {
    if (!layer || !/^[a-z0-9_-]{1,50}$/i.test(layer.id) || ids.has(layer.id) || typeof layer.text !== 'string' || layer.text.length > 1200 || typeof layer.label !== 'string' || layer.label.length > 60) throw new Error('Niepoprawny tekst warstwy.');
    ids.add(layer.id);
    if (![layer.x, layer.y, layer.width, layer.height].every(n => Number.isFinite(n) && n >= 0 && n <= 100) || layer.width < 5 || layer.height < 3 || !Number.isFinite(layer.size) || layer.size < 12 || layer.size > 160 || !hex(layer.color) || !hex(layer.fill) || !AD_FONTS.includes(layer.font as typeof AD_FONTS[number]) || !['left', 'center'].includes(layer.align) || typeof layer.bold !== 'boolean') throw new Error('Niepoprawny wygląd warstwy.');
  }
  if (!ids.has('headline') || !ids.has('cta')) throw new Error('Projekt musi zawierać nagłówek i CTA.');
  return design;
}

function adLines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  return text.split('\n').flatMap(paragraph => {
    const lines: string[] = []; let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line); return lines;
  });
}

export function renderAdDesign(canvas: HTMLCanvasElement, design: AdDesign, image: HTMLImageElement): AdCheck[] {
  canvas.width = design.width; canvas.height = design.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Przeglądarka nie obsługuje edytora grafiki.');
  ctx.drawImage(image, 0, 0, design.width, design.height);
  const issues: AdCheck[] = [];
  for (const layer of design.layers.filter(layer => layer.text.trim())) {
    const x = layer.x * design.width / 100, y = layer.y * design.height / 100;
    const width = layer.width * design.width / 100, height = layer.height * design.height / 100;
    const padding = Math.min(16 * design.width / 1024, width / 8, height / 5);
    let size = layer.size * design.width / 1024;
    const minSize = 12 * design.width / 1024;
    const setFont = () => { ctx.font = `${layer.bold ? 700 : 400} ${size}px ${layer.font === 'system-ui' ? 'system-ui' : JSON.stringify(layer.font)}`; };
    setFont(); let lines = adLines(ctx, layer.text, width - padding * 2);
    while (size > minSize && (lines.length * size * 1.18 > height - padding * 2 || lines.some(line => ctx.measureText(line).width > width - padding * 2))) {
      size = Math.max(minSize, size - 1); setFont(); lines = adLines(ctx, layer.text, width - padding * 2);
    }
    const mobileSize = size * 320 / design.width;
    if (mobileSize < 10) issues.push({ layerId: layer.id, message: `${layer.label} może być zbyt mały na telefonie.` });
    if (lines.length * size * 1.18 > height - padding * 2 || lines.some(line => ctx.measureText(line).width > width - padding * 2)) issues.push({ layerId: layer.id, message: `${layer.label} nie mieści się w ramce. Skróć tekst lub powiększ ramkę.` });
    if (layer.x < 5 || layer.y < 5 || layer.x + layer.width > 95 || layer.y + layer.height > 95) issues.push({ layerId: layer.id, message: `${layer.label} znajduje się zbyt blisko krawędzi.` });
    if (adContrast(layer.color, layer.fill) < 4.5) issues.push({ layerId: layer.id, message: `${layer.label} ma zbyt mały kontrast.` });
    ctx.fillStyle = layer.fill; ctx.beginPath(); ctx.roundRect(x, y, width, height, Math.min(12 * design.width / 1024, height / 4)); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(x + padding, y + padding, width - padding * 2, height - padding * 2); ctx.clip();
    ctx.fillStyle = layer.color; ctx.textAlign = layer.align; ctx.textBaseline = 'top';
    lines.forEach((line, i) => ctx.fillText(line, layer.align === 'center' ? x + width / 2 : x + padding, y + padding + i * size * 1.18));
    ctx.restore();
  }
  const visible = design.layers.filter(layer => layer.text.trim());
  visible.forEach((a, i) => visible.slice(i + 1).forEach(b => {
    if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) issues.push({ layerId: a.id, message: `${a.label} nachodzi na warstwę „${b.label}”.` });
  }));
  return issues;
}

export function repairAdDesign(design: AdDesign, spelling: { layerId: string; replacement: string }[] = []): AdDesign {
  return { ...design, layers: design.layers.map(layer => {
    const replacement = spelling.find(issue => issue.layerId === layer.id && issue.replacement)?.replacement;
    const width = Math.min(layer.width, 90), height = Math.min(layer.height, 90);
    return { ...layer, text: replacement || layer.text,
      color: adContrast(layer.color, layer.fill) < 4.5 ? adReadableColor(layer.fill) : layer.color,
      width, height, x: Math.max(5, Math.min(95 - width, layer.x)), y: Math.max(5, Math.min(95 - height, layer.y)) };
  }) };
}

export async function adDraft(key: string, design?: AdDesign): Promise<AdDesign | null> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('kreator-ad-designs', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('drafts', design ? 'readwrite' : 'readonly');
      const request = design ? transaction.objectStore('drafts').put(JSON.stringify(design), key) : transaction.objectStore('drafts').get(key);
      let stored: AdDesign | null = null;
      request.onsuccess = () => { try { stored = !design && request.result ? parseAdDesign(request.result) : null; } catch (error) { reject(error); } };
      transaction.oncomplete = () => resolve(stored); transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
