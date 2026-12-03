import type {SourceNetwork} from '../../contracts/network';
import type {SourceCatalogSnapshot} from '../../contracts/source';
import {hasClass, tags, textContent} from '../../shared/html';
import {catalogKey, catalogUrl, chapterKey, chapterUrl, route} from './definition';
import {invalid, label, one, readMarkup, regions, stableCdnImage} from './html';
import {pages} from './reader';
import {search} from './search';

export const network = {
  pages, search,
  async catalog(url, ctx): Promise<SourceCatalogSnapshot> {
    const loc = route(new URL(url));
    if (!loc || loc.chapter) throw invalid();
    const target = catalogUrl(loc.slug), id = catalogKey(loc.slug);
    const html = await readMarkup(target, ctx);
    const title = label(textContent(one(regions(html, 'h1', a => a.id === 'manga-title')).body));
    const heading = one(regions(html, 'h2', a => a.id === 'chapters-heading'));
    const total = textContent(one(regions(heading.body, 'small', () => true)).body);
    const list = one(regions(html, 'div', a => !!hasClass(a, 'detail-chapter-list')));
    const rows = regions(list.body, 'a', () => true);
    if (!/^\d{1,5}$/.test(total) || Number(total) !== rows.length || rows.length > 10000) throw invalid();

    // 源站目录从新到旧；番外和补录章节的数字 ID 不代表阅读顺序。
    const seen = new Set<string>();
    const entries = rows.reverse().map(({attrs, body}, order) => {
      const chapter = route(new URL(attrs.href, target));
      if (!hasClass(attrs, 'detail-chapter-row') || !chapter?.chapter || chapter.slug !== loc.slug ||
          attrs['data-chapter-id'] !== chapter.chapter || seen.has(chapter.chapter)) throw invalid();
      seen.add(chapter.chapter);
      return {id: chapterKey(loc.slug, chapter.chapter), remoteId: chapter.chapter, catalogId: id,
        url: chapterUrl(loc.slug, chapter.chapter), title: label(textContent(one(regions(body, 'strong', () => true)).body)),
        order, groupIds: [], rawTypes: [], related: false, sequenceId: id, contentLanguage: 'id'};
    });
    const art = tags(html, 'img').find(a => hasClass(a, 'detail-cover'));
    return {id, sourceId: 'comicaso', url: target, title, cover: stableCdnImage(art?.src), observedAt: Date.now(),
      complete: true, groups: [], entries, defaultEntryId: entries[0]?.id, note: ''};
  },
} satisfies SourceNetwork;
