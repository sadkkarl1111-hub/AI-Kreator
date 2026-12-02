import { useEffect, useRef, useState } from 'react';
import { zipSync } from 'fflate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/useAuth';
import { useAiModels } from '@/hooks/useAiModels';
import { useCredits } from '@/hooks/useCredits';
import { getStoredAuthSession } from '@/lib/authSession';
import { canvasPng, decodeLocalImage, saveLocalBlob } from '@/lib/localDesignExport';
import { loadImageFromUrlAsDataUrl } from '@/lib/toolImage';
import { saveGraphicToGallery } from '@/lib/graphicsLimit';
import { vpsFetch } from '@/lib/vpsApi';
import { AD_FONTS, AD_TREATMENTS, adDraft, createAdDesign, loadAdFonts, parseAdDesign, renderAdDesign, repairAdDesign, restyleAdDesign, type AdCheck, type AdDesign, type AdLayer } from '@/lib/adLayeredDesign';
import type { AdPromptResult } from '@/pages/AdPromptGenerator';

type Inspection = {
  issues: { layerId: string; kind: string; message: string; replacement: string }[];
  hooks: string[]; sceneMatches: boolean; sceneNote: string;
};
type Props = { ad: AdPromptResult; background?: string; dimensions: string; onClose: () => void };

export function AdLayeredEditor(props: Props) {
  const { user } = useAuth();
  return <Dialog open onOpenChange={open => { if (!open) props.onClose(); }}>
    <DialogContent className="max-h-[94dvh] min-w-0 overflow-y-auto p-4 sm:p-6" style={{ width: 'min(1152px, 96vw)', maxWidth: '96vw', transitionProperty: 'opacity, transform' }}>
      <DialogTitle>Edytuj reklamę i porównaj hooki</DialogTitle>
      <DialogDescription>Zmień tekst i przeciągnij warstwy na podglądzie. Projekt zapisuje się na tym komputerze. Plik projektu pozwala kontynuować na innym urządzeniu.</DialogDescription>
      <AdEditorWorkspace key={user?.id} {...props} owner={user?.id || ''}/>
    </DialogContent>
  </Dialog>;
}

function AdEditorWorkspace({ ad, background, dimensions, owner }: Props & { owner: string }) {
  const [design, setDesign] = useState<AdDesign | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [selected, setSelected] = useState('headline');
  const [checks, setChecks] = useState<AdCheck[]>([]);
  const [inspection, setInspection] = useState<{ snapshot: string; result: Inspection } | null>(null);
  const [checking, setChecking] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobile, setMobile] = useState(false);
  const editModels = useAiModels({ purpose: 'editing' });
  const credits = useCredits();
  const [repairing, setRepairing] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const auditJob = useRef<AbortController | null>(null);
  const automaticCheck = useRef(false);
  const latest = useRef<AdDesign | null>(null);
  const history = useRef<AdDesign[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const dragging = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);
  const mounted = useRef(true);
  const draftKey = `${owner}:${ad.styleId || 'ad'}:${ad.prompt}`;
  const active = () => mounted.current && getStoredAuthSession()?.user?.id === owner;
  const snapshot = design ? JSON.stringify({ ...design, hooks: [] }) : '';
  const currentInspection = inspection?.snapshot === snapshot ? inspection.result : null;
  const backgroundIssues = currentInspection?.issues.filter(issue => !issue.layerId || issue.kind === 'unexpected_text' || issue.kind === 'scene') || [];

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; auditJob.current?.abort(); };
  }, []);
  useEffect(() => () => {
    const saved = latest.current;
    if (saved) void adDraft(draftKey, saved).catch(() => undefined);
  }, [draftKey]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let next: AdDesign | null;
        const stored = await adDraft(draftKey).catch(() => null);
        if (stored && (!background || stored.sourceId === background)) next = stored;
        else if (background) {
          const source = await loadImageFromUrlAsDataUrl(background);
          const [width, height] = dimensions.split('x').map(Number);
          next = { ...createAdDesign(ad, source.dataUrl, width, height), sourceId: background };
        } else next = null;
        if (!next) { if (!cancelled) setNotice('Wczytaj zapisany plik projektu lub wygeneruj tło z edytowalnymi napisami.'); return; }
        await loadAdFonts();
        const loaded = await decodeLocalImage(next.background);
        if (!cancelled) { latest.current = next; setDesign(next); setImage(loaded); }
      } catch { if (!cancelled) setError('Nie udało się otworzyć projektu lub tła. Spróbuj ponownie albo wczytaj plik projektu.'); }
    })();
    return () => { cancelled = true; };
  }, [ad, background, dimensions, draftKey]);

  useEffect(() => {
    latest.current = design;
    if (!design || !image || !canvas.current) return;
    try { setChecks(renderAdDesign(canvas.current, design, image)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd podglądu.'); }
    const timer = window.setTimeout(() => {
      void adDraft(draftKey, design).catch(() => { if (mounted.current) setNotice('Automatyczny zapis jest niedostępny. Pobierz plik projektu, aby zachować edycję.'); });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [design, image, draftKey]);

  const inspect = async () => {
    if (!design || !canvas.current || auditJob.current || !active()) return;
    const controller = new AbortController(); auditJob.current = controller;
    const source = JSON.stringify({ ...design, hooks: [] });
    setChecking(true); setError('');
    try {
      const thumbnail = document.createElement('canvas');
      const ratio = Math.min(1, 1200 / Math.max(design.width, design.height));
      thumbnail.width = Math.round(design.width * ratio); thumbnail.height = Math.round(design.height * ratio);
      thumbnail.getContext('2d')!.drawImage(canvas.current, 0, 0, thumbnail.width, thumbnail.height);
      const result = await vpsFetch<Inspection>('/ad-generator/inspect', {
        method: 'POST', signal: controller.signal,
        body: JSON.stringify({ image: thumbnail.toDataURL('image/jpeg', .88), brief: ad.prompt, layers: design.layers.map(({ id, text }) => ({ id, text })) }),
      }, { retryAuthOnly: true });
      if (active() && !controller.signal.aborted) setInspection({ snapshot: source, result });
    } catch (reason) { if (active() && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Kontrola AI jest niedostępna.'); }
    finally { if (auditJob.current === controller) { auditJob.current = null; if (mounted.current) setChecking(false); } }
  };

  useEffect(() => {
    if (!design || !image || automaticCheck.current) return;
    automaticCheck.current = true;
    void inspect();
    // The automatic check runs once for this opened project. Further checks are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, image]);

  const commit = (next: AdDesign) => {
    if (design) history.current = [...history.current.slice(-19), design];
    setUndoCount(history.current.length);
    latest.current = next; setDesign(next); setNotice('');
  };
  const patch = (id: string, values: Partial<AdLayer>) => {
    if (design) commit({ ...design, layers: design.layers.map(layer => layer.id === id ? { ...layer, ...values } : layer) });
  };
  const download = async (mode: 'png' | 'project' | 'hooks' | 'gallery') => {
    if (!design || !image || working || !active()) return;
    setWorking(true); setError('');
    try {
      const output = document.createElement('canvas');
      renderAdDesign(output, design, image);
      if (mode === 'project') saveLocalBlob(new Blob([JSON.stringify(design)], { type: 'application/json' }), 'reklama-projekt.json');
      if (mode === 'png') saveLocalBlob(await canvasPng(output), 'reklama.png');
      if (mode === 'gallery') {
        const saved = await saveGraphicToGallery({ userId: owner, dataUrl: output.toDataURL('image/png'), prompt: ad.prompt, style: ad.styleId || 'ad', type: 'edited', dimensions: `${design.width}x${design.height}` });
        if (active()) setNotice(saved.trimmedCount ? `Zapisano reklamę w galerii. Usunięto ${saved.trimmedCount} najstarszych plików zgodnie z limitem galerii.` : 'Gotowa reklama została zapisana w galerii.');
      }
      if (mode === 'hooks') {
        if (design.hooks.some(hook => !hook.trim())) throw new Error('Wpisz wszystkie trzy hooki przed pobraniem testu.');
        const files: Record<string, Uint8Array> = {};
        for (const [index, hook] of design.hooks.entries()) {
          renderAdDesign(output, { ...design, layers: design.layers.map(layer => layer.id === 'headline' ? { ...layer, text: hook } : layer) }, image);
          files[`reklama-hook-${index + 1}.png`] = new Uint8Array(await (await canvasPng(output)).arrayBuffer());
        }
        saveLocalBlob(new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), 'reklamy-test-hookow.zip');
      }
    } catch (reason) { if (active()) setError(reason instanceof Error ? reason.message : 'Nie udało się zapisać reklamy.'); }
    finally { if (mounted.current) setWorking(false); }
  };
  const importProject = async (file?: File) => {
    if (!file) return;
    setError('');
    try {
      if (file.size > 24_000_000) throw new Error('Projekt może mieć maksymalnie 24 MB.');
      const next = parseAdDesign(await file.text());
      await loadAdFonts();
      const loaded = await decodeLocalImage(next.background);
      if (active()) { commit(next); setImage(loaded); setInspection(null); setSelected('headline'); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Nie udało się wczytać projektu.'); }
  };
  const selectedLayer = design?.layers.find(layer => layer.id === selected);
  const repairBackground = async () => {
    const model = editModels.selectedModelOption;
    if (!design || !model || repairing || !active() || (!credits.isAdmin && (credits.balance ?? 0) < model.cost)) return;
    const source = design;
    const controller = new AbortController(); auditJob.current?.abort(); auditJob.current = controller;
    setRepairing(true); setError('');
    try {
      const instruction = 'Repair only the reported defects in this advertisement background, preserving the existing composition, subject position, environment, palette, materials and drawing technique. Do not redesign the scene. The result must contain no words, letters, digits, handwriting, captions, logos, watermarks or CTA buttons. Text is added later by the application. Issues to repair: ' + backgroundIssues.map(issue => issue.message).join(' ') + ' ' + (currentInspection?.sceneNote || '') + '\nOriginal scene: ' + (ad.prompt.split('Art direction: ')[1]?.split('\n\n')[0] || 'Preserve the supplied scene.');
      const data = await vpsFetch<{ imageUrl: string }>('/ai/edit-image', { method: 'POST', signal: controller.signal, body: JSON.stringify({ model: model.id, expectedCreditCost: model.cost, badgeEdit: { action: 'describe' }, prompt: instruction.slice(0, 1000), imageBase64: design.background.split(',')[1], imageMimeType: design.background.slice(5, design.background.indexOf(';')) }) }, { retryAuthOnly: true });
      const result = await loadImageFromUrlAsDataUrl(data.imageUrl);
      const loaded = await decodeLocalImage(result.dataUrl);
      if (active() && !controller.signal.aborted && latest.current === source) { commit({ ...source, background: result.dataUrl }); setImage(loaded); setInspection(null); setNotice('Poprawiono tło. Sprawdź efekt i ponów kontrolę jakości.'); }
    } catch (reason) { if (active() && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Nie udało się poprawić tła.'); }
    finally { if (auditJob.current === controller) auditJob.current = null; if (mounted.current) setRepairing(false); void credits.refetch(); }
  };
  return <div className="space-y-4">
    <input ref={importInput} type="file" accept="application/json,.json" className="hidden" aria-label="Wczytaj projekt reklamy" onChange={event => { void importProject(event.target.files?.[0]); event.target.value = ''; }}/>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => importInput.current?.click()}>Wczytaj projekt</Button>
      <Button variant="outline" size="sm" disabled={!design || working} onClick={() => void download('project')}>Pobierz projekt</Button>
      <Button variant="outline" size="sm" disabled={!undoCount || repairing} onClick={() => {
        const previous = history.current.pop(); setUndoCount(history.current.length);
        if (previous) void decodeLocalImage(previous.background).then(loaded => { if (active()) { latest.current = previous; setDesign(previous); setImage(loaded); } }).catch(() => setError('Nie udało się cofnąć zmiany.'));
      }}>Cofnij</Button>
    </div>
    {design && <fieldset disabled={repairing} className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,1fr)]">
      <div className="min-w-0 space-y-3">
        <div className="space-y-2">
          <p className="text-sm font-medium">Kompozycja reklamy</p>
          <div className="flex flex-wrap gap-2">{AD_TREATMENTS.map(item => <Button key={item.id} size="sm" variant={design.treatment === item.id ? 'default' : 'outline'} aria-pressed={design.treatment === item.id} onClick={() => commit(restyleAdDesign(design, ad, item.id))}>{item.label}</Button>)}</div>
          <p className="text-xs text-muted-foreground">Zmiana układu zachowuje tło i Twoje teksty. Możesz ją cofnąć.</p>
          {design.treatment && <label className="block space-y-1 text-xs">Osłona tła pod napisami: {design.scrim ?? 80}%<input aria-label="Osłona tła pod napisami" className="block w-full accent-primary" type="range" min="0" max="100" value={design.scrim ?? 80} onChange={event => commit({ ...design, scrim: Number(event.target.value) })}/></label>}
        </div>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant={mobile ? 'outline' : 'default'} onClick={() => setMobile(false)}>Cała grafika</Button><Button size="sm" variant={mobile ? 'default' : 'outline'} onClick={() => setMobile(true)}>Podgląd telefonu 320 px</Button></div>
        <div className="relative mx-auto max-w-full touch-none" style={{ width: mobile ? 320 : '100%' }}>
          <canvas ref={canvas} aria-label="Podgląd edytowalnej reklamy" className="block h-auto w-full rounded-lg border"
            onPointerDown={event => {
              const rect = event.currentTarget.getBoundingClientRect();
              const x = (event.clientX - rect.left) / rect.width * 100, y = (event.clientY - rect.top) / rect.height * 100;
              const layer = [...design.layers].reverse().find(item => item.text && x >= item.x && x <= item.x + item.width && y >= item.y && y <= item.y + item.height);
              if (!layer) return;
              setSelected(layer.id); dragging.current = { id: layer.id, offsetX: x - layer.x, offsetY: y - layer.y };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              if (!dragging.current) return;
              const rect = event.currentTarget.getBoundingClientRect(), target = dragging.current;
              const layer = design.layers.find(item => item.id === target.id)!;
              patch(target.id, { x: Math.max(0, Math.min(100 - layer.width, (event.clientX - rect.left) / rect.width * 100 - target.offsetX)), y: Math.max(0, Math.min(100 - layer.height, (event.clientY - rect.top) / rect.height * 100 - target.offsetY)) });
            }} onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}/>
          {selectedLayer?.text && <div aria-hidden className="pointer-events-none absolute rounded border-2 border-dashed border-fuchsia-500" style={{ left: `${selectedLayer.x}%`, top: `${selectedLayer.y}%`, width: `${selectedLayer.width}%`, height: `${selectedLayer.height}%` }}/>}
        </div>
        <div className="flex flex-wrap gap-2"><Button disabled={working} onClick={() => void download('png')}>Pobierz PNG</Button><Button variant="outline" disabled={working} onClick={() => void download('gallery')}>Zapisz w galerii</Button></div>
        <p className="text-xs text-muted-foreground">Edycja warstw i eksport są bez kredytów. Plik projektu zachowuje tło i wszystkie ustawienia.</p>
      </div>
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Warstwy reklamy">{design.layers.map(layer => <Button key={layer.id} size="sm" variant={selected === layer.id ? 'default' : 'outline'} aria-pressed={selected === layer.id} onClick={() => setSelected(layer.id)}>{layer.label}</Button>)}</div>
        {selectedLayer && <fieldset className="min-w-0 space-y-3 rounded-xl border p-3">
          <legend className="px-1 text-sm font-semibold">{selectedLayer.label}</legend>
          <label className="block space-y-1 text-sm">Treść warstwy<Textarea aria-label="Treść warstwy" value={selectedLayer.text} maxLength={1200} onChange={event => patch(selected, { text: event.target.value })}/></label>
          <div className="grid grid-cols-2 gap-3">
            {([['x', 'Poziomo (%)', 0, 100], ['y', 'Pionowo (%)', 0, 100], ['width', 'Szerokość (%)', 5, 95], ['height', 'Wysokość (%)', 3, 90], ['size', 'Rozmiar napisu', 12, 160]] as const).map(([key, label, min, max]) => <label key={key} className="space-y-1 text-xs">{label}<Input type="number" min={min} max={max} value={Math.round(selectedLayer[key])} onChange={event => patch(selected, { [key]: Math.max(min, Math.min(max, Number(event.target.value) || min)) })}/></label>)}
            <label className="space-y-1 text-xs">Krój pisma<select className="h-10 w-full rounded-md border bg-background px-2" value={selectedLayer.font} onChange={event => patch(selected, { font: event.target.value })}>{AD_FONTS.map(font => <option key={font}>{font}</option>)}</select></label>
            <label className="space-y-1 text-xs">Kolor napisu<Input type="color" value={selectedLayer.color} onChange={event => patch(selected, { color: event.target.value })}/></label>
            <label className="space-y-1 text-xs">Tło warstwy<Input type="color" value={selectedLayer.fill} onChange={event => patch(selected, { fill: event.target.value })}/></label>
            <label className="col-span-2 space-y-1 text-xs">Podkład napisu<select aria-label="Podkład napisu" className="h-10 w-full rounded-md border bg-background px-2" value={selectedLayer.surface || 'solid'} onChange={event => patch(selected, { surface: event.target.value as AdLayer['surface'] })}><option value="none">Bez prostokąta, tekst na obrazie</option><option value="solid">Wypełnione pole</option><option value="marker">Prosty pasek koloru</option></select></label>
            {selected === 'headline' && <><label className="col-span-2 space-y-1 text-xs">Wyróżniony fragment<Input value={selectedLayer.emphasis || ''} maxLength={160} onChange={event => patch(selected, { emphasis: event.target.value })}/></label><label className="space-y-1 text-xs">Kolor wyróżnienia<Input type="color" value={selectedLayer.accent || '#ffe098'} onChange={event => patch(selected, { accent: event.target.value })}/></label></>}
          </div>
          <div className="flex flex-wrap gap-3 text-xs"><label><input type="checkbox" checked={selectedLayer.bold} onChange={event => patch(selected, { bold: event.target.checked })}/> Pogrubienie</label><label><input type="checkbox" checked={selectedLayer.align === 'center'} onChange={event => patch(selected, { align: event.target.checked ? 'center' : 'left' })}/> Wyśrodkuj</label><label><input type="checkbox" checked={selectedLayer.verticalAlign === 'middle'} onChange={event => patch(selected, { verticalAlign: event.target.checked ? 'middle' : 'top' })}/> Wyśrodkuj w pionie</label></div>
          <p className="text-xs text-muted-foreground">Długie napisy dopasowują się do ramki. Powiększ ramkę, aby uzyskać większy tekst.</p>
        </fieldset>}
        <section className="space-y-3 rounded-xl border p-3" aria-label="Kontrola jakości reklamy">
          <h3 className="text-sm font-semibold">Kontrola jakości</h3>
          {checks.map((check, i) => <p key={i} className="text-xs text-amber-700 dark:text-amber-300">{check.message}</p>)}
          {currentInspection?.issues.map((issue, i) => <p key={i} className="text-xs">{issue.message}{issue.replacement && ` Propozycja zapisu „${issue.replacement}”.`}</p>)}
          {currentInspection && <p className="text-xs">{currentInspection.sceneMatches ? 'Scena pasuje do opisu.' : 'Scena wymaga sprawdzenia.'} {currentInspection.sceneNote}</p>}
          {inspection && !currentInspection && <p className="text-xs text-muted-foreground">Projekt został zmieniony. Uruchom kontrolę AI ponownie.</p>}
          <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={checking || working} onClick={() => void inspect()}>{checking ? 'Sprawdzam obraz i tekst…' : 'Sprawdź ponownie AI'}</Button><Button size="sm" disabled={checking || (!checks.length && !currentInspection?.issues.some(issue => issue.layerId))} onClick={() => commit(repairAdDesign(design, currentInspection?.issues.filter(issue => issue.kind === 'spelling') || [], checks))}>Popraw wskazane błędy</Button></div>
          <p className="text-xs text-muted-foreground">Poprawka koryguje marginesy, słaby kontrast i wskazane literówki, zachowując układ. Sprawdź propozycje pisowni przed zastosowaniem. Przy zbyt długim tekście powiększ ramkę lub skróć treść.</p>
          {(backgroundIssues.length > 0 || currentInspection?.sceneMatches === false) && <div className="space-y-2 border-t pt-3">
            <label className="block text-xs">Model poprawki tła<select className="mt-1 h-10 w-full rounded-md border bg-background px-2" value={editModels.selectedModel} onChange={event => editModels.setSelectedModel(event.target.value)}>{editModels.aiModels.map(model => <option key={model.id} value={model.id}>{model.label} · {model.cost} kredytów</option>)}</select></label>
            <Button size="sm" variant="outline" disabled={repairing || checking || editModels.loading || credits.loading || !editModels.selectedModelOption || (!credits.isAdmin && (credits.balance ?? 0) < (editModels.selectedModelOption?.cost ?? 0))} onClick={() => void repairBackground()}>{repairing ? 'Poprawiam tło…' : credits.isAdmin ? 'Popraw tło AI · administrator' : `Popraw tło AI · ${editModels.selectedModelOption?.cost ?? '—'} kredytów`}</Button>
            <p className="text-xs text-muted-foreground">AI poprawia sam obraz tła. Napisy i ich położenie są zapisane w osobnych warstwach.</p>
          </div>}
        </section>
        <section className="space-y-3 rounded-xl border p-3" aria-label="Test hooków">
          <h3 className="text-sm font-semibold">Test trzech hooków</h3>
          <p className="text-xs text-muted-foreground">Każdy wariant ma to samo tło, korzyści i CTA. Wpisz trzy nagłówki albo skorzystaj z propozycji kontroli AI.</p>
          {design.hooks.map((hook, index) => <label key={index} className="block space-y-1 text-xs">Hook {index + 1}<Input value={hook} maxLength={160} onChange={event => commit({ ...design, hooks: design.hooks.map((text, i) => i === index ? event.target.value : text) })}/></label>)}
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={!currentInspection?.hooks.length} onClick={() => { if (currentInspection) commit({ ...design, hooks: [currentInspection.hooks[0] || design.hooks[0], currentInspection.hooks[1] || '', currentInspection.hooks[2] || ''] }); }}>Użyj propozycji AI</Button><Button size="sm" disabled={working || design.hooks.some(hook => !hook.trim())} onClick={() => void download('hooks')}>Pobierz 3 warianty ZIP</Button></div>
        </section>
      </div>
    </fieldset>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
