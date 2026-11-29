import {parseHTML} from 'linkedom';
import {afterEach, expect, it, vi} from 'vitest';
import type {SourceNetworkContext} from '../../../contracts/network';
import {validateCatalog} from '../../../core/catalog';
import {validatePages} from '../../../core/pages';
import {definition} from '../definition';
import {image} from '../image';
import {network} from '../network';
import {createPage} from '../page';
import {projectReader} from '../reader';

const encode = (s:string) => btoa(s).replace(/=+$/, '');
const mid = encode('m:12'), work = `https://m.hipmh.com/works/${mid}`;
const hid = (n:number, owner = 12) => `${encode(`m:${owner}-c:${100+n}`)}-${encode(`${owner}:${n}.00`)}`;
const reader = 'https://reader.hipmh.top/chapter/' + hid(1);
const catalogHtml = `<link rel="canonical" href="${work}"><div id="chapters-config" data-mid="${mid}" data-manga-id="12"
  data-title="A &amp; B" data-cover="https://cover.s3imgs.top/demo/cover.webp" data-total-chapters="50" data-current-chapter-hid></div>`;
const rows = Array.from({length:51}, (_, i) => ({hid:hid(i+1), chapter_number:String(i+1), title:`章节 ${i+1}`}));
const batch = (page:number, items = rows.slice((page-1)*50, page*50), total = 51) =>
  JSON.stringify({code:200, data:{page, per_page:50, total, total_pages:Math.ceil(total/50), items}});
const locate = (url:string) => definition.identify(new URL(url));
afterEach(() => vi.unstubAllGlobals());

it('recognizes the detail, jump and reader links as one work without trusting the title or a lookalike host', () => {
  const pretty = work.replace('/works/', '/zh/works/') + '-a-b?from=home';
  expect(locate(pretty)?.catalog).toEqual(locate(reader)?.catalog);
  const go = `https://m.hipmh.com/chapter/go?hid=${hid(1)}&m=12&ct=anything`;
  expect(locate(go)).toEqual(locate(reader));
  expect(locate(reader.replace('/chapter/', '/en/chapter/'))?.pageKey).toBe(locate(reader)?.pageKey);
  for (const url of [go + '&hid=' + hid(2), go.replace('m=12', 'm=13'),
    reader.split('-')[0] + '-' + encode('13:1.00'), 'https://m.hipmh.com/search']) expect(locate(url)?.kind).toBe('other');
  for (const url of [reader.replace('.top', '.top.example'), work.replace('://', '://user@'), work.replace('https:', 'http:')])
    expect(locate(url)).toBeNull();
});

it('imports the complete ascending API catalog even when the detail page lags a new release', async () => {
  const request = vi.fn().mockResolvedValueOnce(catalogHtml).mockResolvedValueOnce(batch(1)).mockResolvedValueOnce(batch(2));
  const catalog = validateCatalog(await network.catalog(work + '-a-b', {request}), [definition]);
  expect(request.mock.calls.map(([url]) => url)).toEqual([work, ...[1,2].map(p =>
    `https://hipapi1.s3file.top/v1/manga/chapters?mid=${mid}&page=${p}&per_page=50&order=asc`)]);
  expect(catalog).toMatchObject({title:'A & B', cover:{url:'https://cover.s3imgs.top/demo/cover.webp'}, complete:true,
    defaultEntryId:locate(reader)?.pageKey});
  expect(catalog.entries.map(e => [e.title,e.order])).toEqual(rows.map((r,i) => [r.title,i]));
  expect(catalog.entries[0].url).toBe(reader);
});

it.each([batch(2, []), batch(2, [rows[0]]), batch(2, [{...rows[50], hid:hid(51,13)}]), batch(2, [rows[50]], 52)])
('rejects a truncated, repeated, foreign or shifting catalog page', async last => {
  const request = vi.fn().mockResolvedValueOnce(catalogHtml).mockResolvedValueOnce(batch(1)).mockResolvedValueOnce(last);
  await expect(network.catalog(work, {request})).rejects.toThrow();
});

it('stops before requesting the next catalog page after cancellation', async () => {
  const controller = new AbortController();
  const request = vi.fn().mockResolvedValueOnce(catalogHtml).mockImplementationOnce(async () => {
    controller.abort(); return batch(1);
  });
  await expect(network.catalog(work, {request, signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
  expect(request).toHaveBeenCalledTimes(2);
});

it('encodes the search query, reads the requested page, and accepts an empty result', async () => {
  const hit = {id:mid+'-a-b', title:'A & B', authors:[{name:'作者'}], vertical_image_url:'/demo/cover.webp'};
  const response = (page:number, total:number, data:object[]) => JSON.stringify({code:200, data:{
    page, page_size:20, total, total_pages:Math.max(1,Math.ceil(total/20)), data}});
  const request = vi.fn().mockResolvedValueOnce(response(1, 21, Array.from({length:20}, (_,i) => ({...hit, id:encode('m:'+(100+i))}))))
    .mockResolvedValueOnce(response(2, 21, [hit])).mockResolvedValueOnce(response(1, 0, []));
  const input = {siteId:'hipmh', query:'中文 & +#'};
  const first = await network.search(input, {request});
  expect(first.nextCursor).toBeTruthy();
  const last = await network.search({...input, cursor:first.nextCursor}, {request});
  const target = new URL(request.mock.calls[1][0]);
  expect([target.origin+target.pathname, ...target.searchParams.values()]).toEqual([
    'https://hipapi1.s3file.top/v1/search', input.query, '2', '20']);
  expect(last).toEqual({items:[{catalogId:locate(work)?.pageKey, catalogUrl:work, title:hit.title,
    authors:['作者'], cover:{url:'https://cover.s3imgs.top/demo/cover.webp'}}]});
  expect(await network.search(input, {request})).toEqual({items:[]});
  await expect(network.search({...input,cursor:'https://other.test/'}, {request})).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(3);
});

const asset = (i:number) => `https://hip-tx-1.s3imgs.top/i/fixture-session/page_${i}.v1.webp?token=fixture`;
function readerDocument() {
  const {document} = parseHTML(`<html><body><img src="https://cover.s3imgs.top/ad.webp">
    <div id="chapters-config" data-mid="${mid}" data-manga-id="12" data-current-chapter-hid="${hid(1)}" data-title="A &amp; B"></div>
    <div id="chapcontent" data-manga-id="12" data-frontend-hid="${hid(1)}" data-total-images="2" data-chapter-title="第一话">
      ${[0,1].map(i => `<div class="chapter-img-container"><img class="chapter-image" data-index="${i}"
        data-phase="${i?'placeholder':'real'}" src="${i?'data:image/gif;base64,AA':asset(i)}" data-src="${asset(i)}"></div>`).join('')}
    </div></body></html>`);
  Object.defineProperty(document, Symbol.for('nc-source-page-document'), {value:'fixture'});
  vi.stubGlobal('document',document); vi.stubGlobal('location',new URL(reader));
  return document;
}
const projection = {pageUrl:reader, documentToken:'fixture', cancelEvent:''};
const context:SourceNetworkContext = {request:vi.fn(), readDocument:async project => (await project(projection))!};

it('uses all indexed originals, including lazy pages, and keeps expiring addresses out of the shelf manifest', async () => {
  const doc = readerDocument(), location = locate(reader)!;
  const snapshot = image.bindPages(await network.pages(reader, context));
  expect(validatePages(snapshot, location)).toMatchObject({title:'第一话', knownTotal:2, discoveryComplete:true});
  expect(snapshot.items.map(item => image.resolvePage((item.resource as {url:string}).url).url)).toEqual([asset(0),asset(1)]);
  expect(JSON.stringify(snapshot)).not.toMatch(/fixture-session|token=|data:image|ad\.webp/);
  const session = createPage({document:doc,location,signal:new AbortController().signal});
  const loaded = doc.querySelector('img[data-phase="real"]')!;
  Object.assign(loaded, {complete:true,naturalWidth:800,naturalHeight:1200});
  expect(session.inlineTargets().map(i => i.element)).toEqual([loaded]);
  expect(session.describeWork?.()).toMatchObject({status:'ready',value:{title:'A & B',catalogUrl:work}});
  session.dispose();
});

it('waits for missing pages and rejects a changed reader, skipped index or foreign image', async () => {
  const doc = readerDocument(), body = doc.getElementById('chapcontent')!;
  expect(await projectReader({...projection,documentToken:'stale'})).toBeNull();
  body.dataset.totalImages = '3';
  expect(await projectReader(projection)).toBeNull();
  body.dataset.totalImages = '2'; body.dataset.frontendHid = hid(2);
  await expect(network.pages(reader,context)).rejects.toThrow();
  body.dataset.frontendHid = hid(1);
  const img = body.querySelector('img')!;
  img.dataset.index = '1'; await expect(network.pages(reader,context)).rejects.toThrow();
  img.dataset.index = '0'; img.dataset.src = asset(0).replace('.top/', '.top.example/');
  await expect(network.pages(reader,context)).rejects.toThrow();
});
