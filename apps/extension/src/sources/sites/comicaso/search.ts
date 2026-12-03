import type {SourceNetworkContext} from '../../contracts/network';
import type {SourceSearchPage, SourceSearchRequest} from '../../contracts/search';
import {hasClass, inertHtml, tags, textContent} from '../../shared/html';
import {catalogKey, catalogUrl, origin, route} from './definition';
import {invalid, label, one, regions, request, stableCdnImage} from './html';

export async function search(input: SourceSearchRequest, ctx: SourceNetworkContext): Promise<SourceSearchPage> {
  const query = input.query.trim();
  if (input.siteId !== 'comicaso' || !query || [...query].length > 256 ||
      input.cursor !== undefined && !/^[1-9]\d{0,7}$/.test(input.cursor)) throw invalid();
  const offset = input.cursor ?? '0';
  const params = new URLSearchParams({q: query, view: 'browse', offset});
  const raw = await request(`${origin}/api/catalog-more?${params}`, ctx, 'application/json');
  let data;
  try {data = JSON.parse(raw);} catch {throw invalid();}
  if (typeof data?.html !== 'string' || typeof data.hasMore !== 'boolean') throw invalid();
  const cards = regions(inertHtml(data.html), 'a', a => !!hasClass(a, 'card'));
  // 「加载更多」回显实际偏移量；结构变化不能伪装为无结果或重复下一页。
  if (cards.length > 24 || !cards.length && (data.hasMore || data.html.trim()) ||
      data.nextOffset !== Number(offset) + cards.length) throw invalid();
  const items = cards.map(({attrs, body}) => {
    const loc = route(new URL(attrs.href, origin));
    if (!loc || loc.chapter) throw invalid();
    return {catalogId: catalogKey(loc.slug), catalogUrl: catalogUrl(loc.slug),
      title: label(textContent(one(regions(body, 'h3', () => true)).body)), cover: stableCdnImage(tags(body, 'img')[0]?.src)};
  });
  return {items, ...(data.hasMore ? {nextCursor: String(data.nextOffset)} : {})};
}
