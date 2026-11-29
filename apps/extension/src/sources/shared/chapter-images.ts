import {msg} from '../../i18n/runtime';
import type {SourceImageAdapter} from '../contracts/image';

/** 每个适配器独享最近章节的临时图址；清单只保存可重新发现的定位符。 */
export function renewableChapterImages() {
  const chapters = new Map<string, Map<string,string>>();
  return {
    bindPages(snapshot) {
      const assets = new Map<string,string>();
      const items = snapshot.items.map(item => {
        if (item.resource.kind !== 'http') throw Error(msg('来源图片清单不可用。'));
        const contentKey = item.contentKey ?? item.id, locator = snapshot.url + '#' + encodeURIComponent(contentKey);
        assets.set(locator, item.resource.url);
        return {...item, contentKey, resource:{kind:'http' as const, url:locator}};
      });
      chapters.delete(snapshot.url);
      if (chapters.size >= 6) chapters.delete(chapters.keys().next().value!);
      chapters.set(snapshot.url, assets);
      return {...snapshot, items};
    },
    resolvePage(locator) {
      const url = chapters.get(locator.slice(0, locator.lastIndexOf('#')))?.get(locator);
      if (!url) throw Error(msg('图片来源已变化，请重新发现。'));
      return {url, headers:{}};
    },
  } satisfies SourceImageAdapter;
}
