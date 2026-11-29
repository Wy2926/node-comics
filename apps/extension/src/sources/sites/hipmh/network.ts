import type {SourceNetwork} from '../../contracts/network';
import type {SourceCatalogSnapshot, SourceEntry} from '../../contracts/source';
import {inertHtml, tags} from '../../shared/html';
import {api, cover, invalid, label, request, validBatch} from './api';
import {catalogKey, catalogUrl, chapterId, chapterKey, chapterUrl, mangaMid, route} from './definition';
import {pages} from './reader';
import {search} from './search';

export const network = {
  pages, search,
  async catalog(url, ctx):Promise<SourceCatalogSnapshot> {
    const loc = route(new URL(url));
    if (!loc || loc.chapter) throw invalid();
    const mid = mangaMid(loc.work), id = catalogKey(loc.work), target = catalogUrl(loc.work);
    const html = inertHtml(await request(target, ctx));
    const configs = tags(html,'div').filter(a => a.id === 'chapters-config');
    const config = configs[0];
    if (configs.length !== 1 || config['data-mid'] !== mid || config['data-manga-id'] !== loc.work || config['data-current-chapter-hid'] ||
        !/^\d{1,5}$/.test(config['data-total-chapters'])) throw invalid();
    const title = label(config['data-title']), advertised = Number(config['data-total-chapters']);
    const entries:SourceEntry[] = [], seen = new Set<string>();
    let total:number | undefined, previous = -1;
    for (let page = 1; ; page++) {
      const data = await api(`manga/chapters?mid=${mid}&page=${page}&per_page=50&order=asc`, ctx), rows:unknown = data.items;
      // 详情页可能仍显示更新前的章数；以完整接口为准，拒绝少于已公布章数或中途变动的目录。
      if (data.per_page !== 50 || !validBatch(data,page,50,rows) || !data.total || data.total > 10000 ||
          data.total < advertised || total !== undefined && total !== data.total) throw invalid();
      total = data.total;
      for (const row of rows) {
        const ch = chapterId(row.hid);
        if (!ch || ch.work !== loc.work || seen.has(ch.chapter) || ch.number < previous ||
            !/^\d+(?:\.\d+)?$/.test(String(row.chapter_number)) || ch.number !== Number(row.chapter_number)) throw invalid();
        seen.add(ch.chapter); previous = ch.number;
        entries.push({id:chapterKey(loc.work,ch.chapter), catalogId:id, remoteId:ch.chapter, url:chapterUrl(ch.hid),
          title:label(row.title || `第${ch.number}话`), order:entries.length, groupIds:[], rawTypes:[], related:false, sequenceId:id});
      }
      if (entries.length === total) break;
    }
    return {sourceId:'hipmh', id, url:target, title, cover:cover(config['data-cover']), observedAt:Date.now(),
      complete:true, note:'', groups:[], entries, defaultEntryId:entries[0].id};
  },
} satisfies SourceNetwork;
