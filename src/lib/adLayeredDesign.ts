import type { AdPromptResult } from '@/pages/AdPromptGenerator';

export type AdLayer = {
  id: string; label: string; text: string; x: number; y: number; width: number; height: number;
  size: number; color: string; fill: string; font: string; align: 'left' | 'center'; bold: boolean;
  surface?: 'none' | 'solid' | 'marker'; verticalAlign?: 'top' | 'middle'; emphasis?: string; accent?: string;
};
export const AD_TREATMENTS = [{ id: 'photo', label: 'Scena i duży nagłówek' }, { id: 'poster', label: 'Mocny plakat' }, { id: 'paper', label: 'Szkic i karteczka' }, { id: 'editorial', label: 'Lekki układ redakcyjny' }] as const;
export type AdTreatment = typeof AD_TREATMENTS[number]['id'];
export type AdDesign = { version: 1; background: string; sourceId?: string; width: number; height: number; layers: AdLayer[]; hooks: string[]; treatment?: AdTreatment; scrim?: number };
export type AdCheck = { layerId: string; message: string; kind?: 'contrast' };
export const AD_FONTS = ['system-ui', 'Anton', 'Georgia', 'Comic Sans MS', 'Impact'] as const;
let fontReady: Promise<unknown> | undefined;
export function loadAdFonts() {
  return fontReady ??= (async () => {
    const face = new FontFace('Anton', 'url(/fonts/Anton-Regular.ttf)');
    document.fonts.add(await face.load());
  })().catch(() => undefined);
}
const hex = (value: string) => /^#[a-f\d]{6}$/i.test(value);
export function adContrast(a: string, b: string) {
  const luminance = (color: string) => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
}
export const adReadableColor = (background: string) => adContrast('#ffffff', background) >= adContrast('#111111', background) ? '#ffffff' : '#111111';

export function createAdDesign(ad: AdPromptResult, background: string, width: number, height: number): AdDesign {
  const treatment: AdTreatment = ['sketch', 'doodle', 'pinned'].includes(ad.styleId || '') ? 'paper' : ['minimal', 'editorial', 'demo'].includes(ad.styleId || '') ? 'editorial' : ['impact', 'contrast', 'collage', 'worksite'].includes(ad.styleId || '') ? 'poster' : 'photo';
  const light = treatment === 'paper' || treatment === 'editorial';
  const fill = light ? '#fff9e9' : '#101827';
  const accent = ad.colors?.find((color, i) => i >= 2 && hex(color)) || '#e56335';
  const layer = (id: string, label: string, text: string, y: number, height: number, size: number): AdLayer => ({ id, label, text, x: 7, y, width: 55, height, size, color: light ? '#18211e' : '#ffffff', fill, font: 'system-ui', align: 'left', bold: id === 'headline' || id === 'cta', surface: 'none', verticalAlign: 'top' });
  const headline = layer('headline', 'Nagłówek', ad.hookPl, treatment === 'poster' ? 8 : 10, treatment === 'poster' ? 30 : 27, treatment === 'poster' ? 104 : 84);
  headline.font = treatment === 'paper' ? 'Comic Sans MS' : ad.styleId === 'premium' || treatment === 'editorial' ? 'Georgia' : 'Anton';
  headline.bold = treatment === 'paper';
  headline.emphasis = ad.emphasisPl || ''; headline.accent = accent;
  return { version: 1, background, width, height, treatment, scrim: light ? 72 : 84, hooks: [ad.hookPl, '', ''], layers: [
    headline,
    layer('subhead', 'Podtytuł', ad.subheadPl || '', 41, 10, 35),
    layer('benefits', 'Korzyści', (ad.benefitsPl || []).map(text => '✓ ' + text).join('\n'), 54, 17, 34),
    { ...layer('badge', 'Etykieta', ad.badgePl || '', 73, 5, 28), width: 55 },
    { ...layer('cta', 'Przycisk CTA', ad.ctaPl || 'Poznaj szczegóły', 81, 9, 36), width: 55, fill: accent, color: adReadableColor(accent), align: 'center', surface: 'solid', verticalAlign: 'middle' },
  ] };
}

export function restyleAdDesign(design: AdDesign, ad: AdPromptResult, treatment: AdTreatment): AdDesign {
  const styleId = { photo: 'cinematic', paper: 'sketch', poster: 'impact', editorial: 'editorial' }[treatment];
  const preset = createAdDesign({ ...ad, styleId }, design.background, design.width, design.height);
  return { ...design, treatment, scrim: preset.scrim, layers: design.layers.map(layer => {
    const next = preset.layers.find(item => item.id === layer.id);
    return next ? { ...next, text: layer.text } : layer;
  }) };
}

export function parseAdDesign(source: string): AdDesign {
  if (source.length > 24_000_000) throw new Error('Projekt jest za duży.');
  const design = JSON.parse(source) as AdDesign;
  if (design?.version !== 1 || typeof design.background !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(design.background)) throw new Error('Niepoprawny plik projektu reklamy.');
  if (design.sourceId !== undefined && (typeof design.sourceId !== 'string' || design.sourceId.length > 12000)) throw new Error('Niepoprawne źródło projektu.');
  if (design.treatment !== undefined && !AD_TREATMENTS.some(item => item.id === design.treatment) || design.scrim !== undefined && (!Number.isFinite(design.scrim) || design.scrim < 0 || design.scrim > 100)) throw new Error('Niepoprawny styl kompozycji.');
  if (![design.width, design.height].every(n => Number.isInteger(n) && n >= 64 && n <= 4096) || design.width * design.height > 12_000_000) throw new Error('Niepoprawne wymiary projektu.');
  if (!Array.isArray(design.layers) || design.layers.length > 10 || !design.layers.length || !Array.isArray(design.hooks) || design.hooks.length !== 3 || !design.hooks.every(text => typeof text === 'string' && text.length <= 160)) throw new Error('Niepoprawne warstwy projektu.');
  const ids = new Set<string>();
  for (const layer of design.layers) {
    if (!layer || !/^[a-z0-9_-]{1,50}$/i.test(layer.id) || ids.has(layer.id) || typeof layer.text !== 'string' || layer.text.length > 1200 || typeof layer.label !== 'string' || layer.label.length > 60) throw new Error('Niepoprawny tekst warstwy.');
    ids.add(layer.id);
    if (layer.surface !== undefined && !['none', 'solid', 'marker'].includes(layer.surface) || layer.verticalAlign !== undefined && !['top', 'middle'].includes(layer.verticalAlign) || layer.emphasis !== undefined && (typeof layer.emphasis !== 'string' || layer.emphasis.length > 160) || layer.accent !== undefined && !hex(layer.accent)) throw new Error('Niepoprawne wyróżnienie warstwy.');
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

// Reuse the exact background pixels for preview, exports and hook variants.
// Browsers may dither a freshly painted gradient differently on each draw.
const backgroundCache = new WeakMap<HTMLImageElement, { key: string; canvas: HTMLCanvasElement; pixels: Uint8ClampedArray }>();
function adBackground(design: AdDesign, image: HTMLImageElement) {
  const key = `${design.width}:${design.height}:${design.treatment || ''}:${design.scrim ?? 80}`;
  const cached = backgroundCache.get(image);
  if (cached?.key === key) return cached;
  const canvas = document.createElement('canvas'); canvas.width = design.width; canvas.height = design.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, design.width, design.height);
  if (design.treatment) {
    const light = design.treatment === 'paper' || design.treatment === 'editorial';
    const rgb = light ? '255,249,233' : '8,17,26';
    const strength = (design.scrim ?? 80) / 100;
    const scrim = ctx.createLinearGradient(0, 0, design.width * .88, 0);
    scrim.addColorStop(0, `rgba(${rgb},${strength})`);
    scrim.addColorStop(.52, `rgba(${rgb},${strength * .95})`);
    scrim.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = scrim; ctx.fillRect(0, 0, design.width, design.height);
  }
  const result = { key, canvas, pixels: ctx.getImageData(0, 0, design.width, design.height).data };
  backgroundCache.set(image, result); return result;
}

export function renderAdDesign(canvas: HTMLCanvasElement, design: AdDesign, image: HTMLImageElement): AdCheck[] {
  canvas.width = design.width; canvas.height = design.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Przeglądarka nie obsługuje edytora grafiki.');
  const background = adBackground(design, image);
  ctx.drawImage(background.canvas, 0, 0);
  const backgroundPixels = background.pixels;
  const backgroundAt = (x: number, y: number) => {
    const index = (Math.min(design.height - 1, Math.max(0, Math.round(y))) * design.width + Math.min(design.width - 1, Math.max(0, Math.round(x)))) * 4;
    return '#' + [0, 1, 2].map(channel => backgroundPixels[index + channel].toString(16).padStart(2, '0')).join('');
  };
  const issues: AdCheck[] = [];
  for (const layer of design.layers.filter(layer => layer.text.trim())) {
    const x = layer.x * design.width / 100, y = layer.y * design.height / 100;
    const width = layer.width * design.width / 100, height = layer.height * design.height / 100;
    const solid = layer.surface !== 'none';
    const padding = solid ? Math.min(16 * design.width / 1024, width / 8, height / 5) : 0;
    let size = layer.size * design.width / 1024;
    const minSize = 12 * design.width / 1024;
    const font = layer.font === 'system-ui' ? 'system-ui' : layer.font === 'Anton' ? '"Anton", Impact, sans-serif' : JSON.stringify(layer.font);
    const setFont = () => { ctx.font = `${layer.bold ? 700 : 400} ${size}px ${font}`; };
    setFont(); let lines = adLines(ctx, layer.text, width - padding * 2);
    while (size > minSize && (lines.length * size * 1.18 > height - padding * 2 || lines.some(line => ctx.measureText(line).width > width - padding * 2))) {
      size = Math.max(minSize, size - 1); setFont(); lines = adLines(ctx, layer.text, width - padding * 2);
    }
    const mobileSize = size * 320 / design.width;
    if (mobileSize < 10) issues.push({ layerId: layer.id, message: `${layer.label} może być zbyt mały na telefonie.` });
    if (lines.length * size * 1.18 > height - padding * 2 || lines.some(line => ctx.measureText(line).width > width - padding * 2)) issues.push({ layerId: layer.id, message: `${layer.label} nie mieści się w ramce. Skróć tekst lub powiększ ramkę.` });
    if (layer.x < 5 || layer.y < 5 || layer.x + layer.width > 95 || layer.y + layer.height > 95) issues.push({ layerId: layer.id, message: `${layer.label} znajduje się zbyt blisko krawędzi.` });
    const textY = layer.verticalAlign === 'middle' ? y + Math.max(padding, (height - lines.length * size * 1.18) / 2) : y + padding;
    const samples = lines.flatMap((line, i) => {
      const lineWidth = Math.min(width, ctx.measureText(line).width);
      const lineX = layer.align === 'center' ? x + (width - lineWidth) / 2 : x + padding;
      return [.1, .5, .9].map(part => backgroundAt(lineX + lineWidth * part, textY + i * size * 1.18 + size / 2));
    });
    if (solid ? adContrast(layer.color, layer.fill) < 4.5 : samples.filter(color => adContrast(layer.color, color) < 4.5).length > samples.length / 4) issues.push({ layerId: layer.id, kind: 'contrast', message: `${layer.label} ma zbyt mały kontrast${solid ? '' : ' względem obrazu. Zwiększ osłonę tła albo dodaj podkład warstwy'}.` });
    if (solid) {
      ctx.fillStyle = layer.fill; ctx.beginPath(); ctx.roundRect(x, y, width, height, layer.surface === 'marker' ? 0 : Math.min(12 * design.width / 1024, height / 4)); ctx.fill();
    }
    ctx.save(); ctx.beginPath(); ctx.rect(x + padding, y + padding, width - padding * 2, height - padding * 2); ctx.clip();
    ctx.fillStyle = layer.color; ctx.textAlign = layer.align; ctx.textBaseline = 'top';
    const emphasisStart = layer.emphasis ? layer.text.replace(/\s+/g, ' ').toLocaleLowerCase('pl').indexOf(layer.emphasis.toLocaleLowerCase('pl')) : -1;
    let offset = 0;
    lines.forEach((line, i) => {
      const lineX = layer.align === 'center' ? x + (width - ctx.measureText(line).width) / 2 : x + padding;
      const lineY = textY + i * size * 1.18;
      ctx.textAlign = 'left'; ctx.fillStyle = layer.color; ctx.fillText(line, lineX, lineY);
      if (emphasisStart >= 0 && layer.accent) {
        const from = Math.max(0, emphasisStart - offset), to = Math.min(line.length, emphasisStart + layer.emphasis!.length - offset);
        if (to > from) {
          const accentX = lineX + ctx.measureText(line.slice(0, from)).width;
          const phrase = line.slice(from, to), phraseWidth = ctx.measureText(phrase).width;
          const base = solid ? layer.fill : backgroundAt(accentX + phraseWidth / 2, lineY + size / 2);
          const accent = adContrast(layer.accent, base) >= 4.5 ? layer.accent : adContrast('#ffe098', base) >= 4.5 ? '#ffe098' : '#126253';
          ctx.fillStyle = accent; ctx.fillText(phrase, accentX, lineY);
          ctx.fillRect(accentX, lineY + size * 1.06, phraseWidth, Math.max(2, size * .045));
        }
      }
      offset += line.length + 1;
    });
    ctx.restore();
  }
  const visible = design.layers.filter(layer => layer.text.trim());
  visible.forEach((a, i) => visible.slice(i + 1).forEach(b => {
    if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) issues.push({ layerId: a.id, message: `${a.label} nachodzi na warstwę „${b.label}”.` });
  }));
  return issues;
}

export function repairAdDesign(design: AdDesign, spelling: { layerId: string; replacement: string }[] = [], checks: AdCheck[] = []): AdDesign {
  const transparentContrast = design.treatment && design.layers.some(layer => layer.surface === 'none' && checks.some(check => check.layerId === layer.id && check.kind === 'contrast'));
  return { ...design, ...(transparentContrast ? { scrim: Math.max(design.scrim ?? 80, 95) } : {}), layers: design.layers.map(layer => {
    const replacement = spelling.find(issue => issue.layerId === layer.id && issue.replacement)?.replacement;
    const width = Math.min(layer.width, 90), height = Math.min(layer.height, 90);
    const measuredContrast = transparentContrast && checks.some(check => check.layerId === layer.id && check.kind === 'contrast');
    const correctedColor = layer.surface === 'none'
      ? measuredContrast ? ['paper', 'editorial'].includes(design.treatment!) ? '#18211e' : '#ffffff' : layer.color
      : adContrast(layer.color, layer.fill) < 4.5 ? adReadableColor(layer.fill) : layer.color;
    return { ...layer, text: replacement || layer.text,
      color: correctedColor,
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
