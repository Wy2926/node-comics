import type {SourceNetworkContext} from '../../contracts/network';
import {SourceSearchError, type SourceSearchRequest, type SourceSearchPage} from '../../contracts/search';
import {catalogKey, catalogUrl, workId} from './definition';
import {api, cover, label, validBatch} from './api';

export async function search(input:SourceSearchRequest, ctx:SourceNetworkContext):Promise<SourceSearchPage> {
  const page = input.cursor === undefined ? 1 : Number(/^page:([1-9]\d{0,2})$/.exec(input.cursor)?.[1]);
  if (input.siteId !== 'hipmh' || !input.query.trim() || !Number.isInteger(page) || page > 100)
    throw new SourceSearchError('SOURCE_SEARCH_INVALID');
  const params = new URLSearchParams({q:input.query, page:String(page), page_size:'20'});
  const data = await api('search?' + params, ctx), rows:unknown = data.data;
  if (data.page_size !== 20 || !validBatch(data,page,20,rows)) throw new SourceSearchError('SOURCE_SEARCH_INVALID');
  const items = rows.map(row => {
    const work = workId(row.id);
    if (!work) throw new SourceSearchError('SOURCE_SEARCH_INVALID');
    return {catalogId:catalogKey(work), catalogUrl:catalogUrl(work), title:label(row.title),
      authors:Array.isArray(row.authors) ? row.authors.map(a => label(a?.name, 180)) : undefined,
      cover:cover(row.vertical_image_url || row.cover_image_url)};
  });
  return {items, ...(page < Math.min(100, data.total_pages) ? {nextCursor:'page:' + (page+1)} : {})};
}
