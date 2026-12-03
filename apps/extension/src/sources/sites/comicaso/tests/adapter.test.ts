import {parseHTML} from 'linkedom';
import {afterEach, expect, it, vi} from 'vitest';
import type {SourceDocumentProjection} from '../../../contracts/network';
import {validateCatalog} from '../../../core/catalog';
import {validatePages} from '../../../core/pages';
import {definition} from '../definition';
import {network} from '../network';
import {createPage} from '../page';
import {projectReader} from '../reader';
import {catalogHtml, catalogUrl, chapterRow, coverUrl, offlineUrl, origin, pageTag, readerHtml, readerUrl, searchCard} from './fixtures';

const identify = (url: string) => definition.identify(new URL(url));
const response = (body: string) => ({request: vi.fn().mockResolvedValue(body)});
const projection = {pageUrl: readerUrl, documentToken: 'fixture', cancelEvent: ''};
function readerContext(html: string) {
  const {document} = parseHTML(html);
  Object.defineProperty(document, Symbol.for('nc-source-page-document'), {value: projection.documentToken});
  vi.stubGlobal('document', document); vi.stubGlobal('location', new URL(readerUrl));
  return {request: vi.fn(), readDocument: vi.fn(async (project: SourceDocumentProjection) => (await project(projection))!)};
}
afterEach(() => vi.unstubAllGlobals());

it('binds readers to their work and strips tracking without claiming playlists or image hosts', () => {
  expect(identify(readerUrl + '?from=home#top')).toMatchObject({kind: 'reader', url: readerUrl, catalog: identify(catalogUrl)?.catalog});
  expect(identify(readerUrl)?.pageKey).not.toBe(identify(readerUrl.replace('example-story', 'other'))?.pageKey);
  for (const path of ['/', '/browse', '/reader/105', '/read/example-story', '/manga/example-story/105', '/read/example-story/0'])
    expect(identify(origin + path)?.kind).toBe('other');
  for (const host of ['http://comicaso.co', 'https://new.comicaso.co', 'https://comicaso.co.evil.test', 'https://user@comicaso.co'])
    expect(identify(readerUrl.replace(origin, host))).toBeNull();
});

it('imports the advertised chapter list in reading order, keeping chapter titles and cover separate', async () => {
  const ctx = response(catalogHtml);
  const catalog = validateCatalog(await network.catalog(catalogUrl + '?source=site', ctx), [definition]);
  expect(ctx.request).toHaveBeenCalledExactlyOnceWith(catalogUrl, {accept: 'text/html', redirect: 'error'});
  expect(catalog).toMatchObject({complete: true, title: 'A & B', cover: {url: coverUrl}, defaultEntryId: identify(readerUrl)?.pageKey});
  expect(catalog.entries.map(e => [e.title, e.remoteId, e.order, e.contentLanguage])).toEqual([
    ['Chapter 1', '105', 0, 'id'], ['Special', '88', 1, 'id']]);
  expect(catalog.entries[0].url).toBe(readerUrl);
});

it.each([
  catalogHtml.replace('<small>2', '<small>3'),
  catalogHtml.replace(chapterRow(88, 'Special'), chapterRow(105, 'Special')),
  catalogHtml.replace('/read/example-story/88', '/read/other/88'),
  catalogHtml.replace('data-chapter-id="88"', 'data-chapter-id="89"'),
  catalogHtml.replace(catalogUrl, catalogUrl + '-other'),
])('rejects a partial, repeated or foreign catalog', async html => {
  await expect(network.catalog(catalogUrl, response(html))).rejects.toThrow();
});

it('uses the verified page session and the ordered offline originals, excluding decorations and CDN tokens', async () => {
  const ctx = readerContext(readerHtml);
  const snapshot = validatePages(await network.pages(readerUrl, ctx), identify(readerUrl)!);
  expect(snapshot).toMatchObject({title: 'Chapter 1', discoveryComplete: true, knownTotal: 2, direction: 'ltr'});
  expect(snapshot.items.map(i => [i.order, i.resource])).toEqual([
    [0, {kind: 'http', url: offlineUrl(1)}], [1, {kind: 'http', url: offlineUrl(2)}]]);
  expect(JSON.stringify(snapshot)).not.toMatch(/token=|thanks\.webp/);
  expect(ctx.request).not.toHaveBeenCalled();
  expect(await projectReader({...projection, documentToken: 'stale'})).toBeNull();
});

it('keeps a stable displayed original and uses the offline link for an unknown CDN', async () => {
  const html = readerHtml.replace('1.webp?token=fixture', '1.webp')
    .replace('https://new.comicaso.one/fixture/2.webp?token=fixture', 'https://example.net/2.webp');
  const {items} = await network.pages(readerUrl, readerContext(html));
  expect(items.map(i => i.resource)).toEqual([
    {kind: 'http', url: 'https://new.comicaso.one/fixture/1.webp'}, {kind: 'http', url: offlineUrl(2)}]);
});

it.each([
  readerHtml.replace('data-chapter-id="105"', 'data-chapter-id="90"'),
  readerHtml.replace('data-manga-slug="example-story"', 'data-manga-slug="foreign"'),
  readerHtml.replace('position=2', 'position=1'),
  readerHtml.replace(pageTag(2), ''),
  readerHtml.replace('chapter=105&amp;', 'chapter=5&amp;'),
  readerHtml.replace('/api/offline-image?', 'https://elsewhere.test/api/offline-image?'),
  readerHtml.replace('position=1', 'position=1&amp;token=fixture'),
  readerHtml.replace(pageTag(1), '<img src="/placeholder.gif">'),
])('rejects inconsistent reader ownership, gaps and unsafe image addresses', async html => {
  await expect(network.pages(readerUrl, readerContext(html))).rejects.toThrow();
});

it('reports the source verification page and honors cancellation', async () => {
  const ctx = readerContext('<html><head><title>Verifikasi keamanan · Comicaso</title></head><body></body></html>');
  await expect(network.pages(readerUrl, ctx)).rejects.toMatchObject({kind: 'verification-required'});
  await expect(network.pages(readerUrl, {...ctx, signal: AbortSignal.abort()})).rejects.toMatchObject({name: 'AbortError'});
  expect(ctx.readDocument).toHaveBeenCalledOnce(); expect(ctx.request).not.toHaveBeenCalled();
});

it('searches one batch at a time, checks the source offset and accepts a genuine empty result', async () => {
  const batch = (html: string, nextOffset: number, hasMore: boolean) => JSON.stringify({html, nextOffset, hasMore});
  const input = {siteId: 'comicaso', query: 'A & B'};
  const request = vi.fn().mockResolvedValueOnce(batch(Array.from({length: 24}, (_, i) => searchCard('story-' + i)).join(''), 24, true))
    .mockResolvedValueOnce(batch(searchCard('example-story'), 25, false)).mockResolvedValueOnce(batch('', 0, false));
  const first = await network.search(input, {request});
  expect(first.items).toHaveLength(24); expect(first.nextCursor).toBe('24');
  const last = await network.search({...input, cursor: first.nextCursor}, {request});
  const url = new URL(request.mock.calls[1][0]);
  expect([url.origin + url.pathname, url.searchParams.get('q'), url.searchParams.get('offset')])
    .toEqual([origin + '/api/catalog-more', input.query, '24']);
  expect(last).toEqual({items: [{catalogId: identify(catalogUrl)?.pageKey, catalogUrl, title: 'A & B', cover: {url: coverUrl}}]});
  expect(await network.search(input, {request})).toEqual({items: []});
  await expect(network.search(input, response(batch('', 0, true)))).rejects.toThrow();
  await expect(network.search(input, response(batch(searchCard('story'), 2, false)))).rejects.toThrow();
  await expect(network.search({...input, cursor: 'https://other.test'}, {request})).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(3);
});

it('only offers loaded chapter images for inline translation, and uses the work title for search', () => {
  const {document} = parseHTML(readerHtml);
  const loaded = document.querySelector('#reader-images img')!, end = document.querySelector('.reader-thank-you-page')!;
  for (const img of [loaded, end]) Object.assign(img, {complete: true, naturalWidth: 720, naturalHeight: 3000});
  const session = createPage({document, location: identify(readerUrl)!, signal: new AbortController().signal});
  expect(session.inlineTargets().map(t => t.element)).toEqual([loaded]);
  expect(session.describeWork?.()).toMatchObject({status: 'ready', value: {title: 'A & B', catalogUrl}});
  document.getElementById('reader-history-data')!.dataset.chapterId = '99';
  expect(session.inlineTargets()).toEqual([]);
  session.dispose();
});
