import type {SourceDefinition} from '../../contracts/definition';
import icon from './icon.svg?inline';
import installation from './installation.json';

export const origin = 'https://m.hipmh.com', readerOrigin = 'https://reader.hipmh.top';
export const mangaMid = (work:string) => btoa('m:' + work).replace(/=+$/, '');
export const catalogUrl = (work:string) => `${origin}/works/${mangaMid(work)}`;
export const catalogKey = (work:string) => 'hipmh:' + work;
export const chapterUrl = (hid:string) => `${readerOrigin}/chapter/${hid}`;
export const chapterKey = (work:string, chapter:string) => `${catalogKey(work)}:${chapter}`;

function decode(value:string) {
  try {
    const text = atob(value);
    return btoa(text).replace(/=+$/, '') === value ? text : '';
  } catch {return '';}
}
// 作品短地址不需要标题别名；作品改名或切换界面语言后仍是同一本书。
export function workId(slug:unknown) {
  const mid = typeof slug === 'string' && /^([A-Za-z0-9]{4,40})(?:-[\w.%-]{1,512})?$/.exec(slug)?.[1];
  return mid ? /^m:([1-9]\d{0,14})$/.exec(decode(mid))?.[1] : undefined;
}
export function chapterId(hid:unknown) {
  const parts = typeof hid === 'string' && /^([A-Za-z0-9]{4,80})-([A-Za-z0-9]{2,80})$/.exec(hid);
  if (!parts) return;
  // HID 前段标识作品和章节，后段是同一作品的排序号；不能只信跳转参数 m。
  const id = /^m:([1-9]\d{0,14})-c:([1-9]\d{0,14})$/.exec(decode(parts[1]));
  const slot = /^(\d+):(\d{1,9}(?:\.\d{1,6})?)$/.exec(decode(parts[2]));
  if (id && slot && id[1] === slot[1]) return {work:id[1], chapter:id[2], hid, number:Number(slot[2])};
}
const isSite = (u:URL) => !u.username && !u.password && (u.origin === origin || u.origin === readerOrigin);
export function route(u:URL): {work:string; chapter?:string; hid?:string} | undefined {
  if (!isSite(u)) return;
  const path = u.pathname.replace(/^\/(?:zh|en|ja|ko)(?=\/)/, '').replace(/\/$/, '');
  if (u.origin === origin && path.startsWith('/works/')) {
    const work = workId(path.slice('/works/'.length));
    if (work) return {work};
  } else if (path === '/chapter/go' && u.origin === origin) {
    const ids = u.searchParams.getAll('hid'), owners = u.searchParams.getAll('m'), loc = chapterId(ids[0]);
    if (loc && ids.length === 1 && owners.length === 1 && owners[0] === loc.work) return loc;
  } else if (path.startsWith('/chapter/')) return chapterId(path.slice('/chapter/'.length));
}
export const definition: SourceDefinition = {
  id:'hipmh', name:'嬉皮漫畫', installation,
  sites:[{id:'hipmh', name:'嬉皮漫畫', url:origin+'/', icon, adaptedOn:'2026-11-28', pricing:'free',
    isRaw:false, contentTags:['manhua','manhwa','webtoon'], primaryLanguages:['zh-Hans','zh-Hant'], search:true}],
  capabilities:{importable:true, catalog:true, pages:true, inline:true, completePageList:true},
  embeddedEntry:'floating', catalogSync:{intervalMinutes:720},
  identify(url) {
    if (!isSite(url)) return null;
    const loc = route(url);
    if (!loc) return {sourceId:this.id, kind:'other', url:url.href, pageKey:this.id+':'+url.href};
    const catalog = {key:catalogKey(loc.work), url:catalogUrl(loc.work)};
    return {sourceId:this.id, kind:loc.hid ? 'reader' : 'catalog', catalog, url:loc.hid ? chapterUrl(loc.hid) : catalog.url,
      pageKey:loc.chapter ? chapterKey(loc.work, loc.chapter) : catalog.key};
  },
};
