import type {SourceDocumentProjection, SourceNetworkContext} from '../../contracts/network';
import type {SourceSnapshot} from '../../contracts/source';
import {invalid, label} from './api';
import {chapterUrl, route} from './definition';
import {pageFile} from './image';

// 此函数单独注入阅读页。正文容器先放占位图，但 data-src 已包含未滚动到的原图。
export const projectReader:SourceDocumentProjection = async ({pageUrl, documentToken}) => {
  if (location.href !== pageUrl || Reflect.get(document, Symbol.for('nc-source-page-document')) !== documentToken) return null;
  const body = document.getElementById('chapcontent');
  if (!body?.dataset.totalImages) return null;
  const total = Number(body.dataset.totalImages);
  const images = body.querySelectorAll<HTMLImageElement>(':scope > .chapter-img-container > img.chapter-image');
  if (!Number.isSafeInteger(total) || total < 1 || total > 1500 || images.length > total) throw Error('INVALID_SOURCE_PAGES');
  if (images.length < total) return null;
  return JSON.stringify({work:body.dataset.mangaId, hid:body.dataset.frontendHid, title:body.dataset.chapterTitle, total,
    pages:Array.from(images, img => ({index:img.dataset.index, url:img.dataset.src}))});
};

export async function pages(url:string, ctx:SourceNetworkContext):Promise<SourceSnapshot> {
  const loc = route(new URL(url));
  if (!loc?.hid) throw invalid();
  ctx.signal?.throwIfAborted();
  if (!ctx.readDocument) throw Error('请在浏览器插件中打开嬉皮漫畫阅读页。');
  const raw = await ctx.readDocument(projectReader);
  ctx.signal?.throwIfAborted();
  let data;
  try {data = JSON.parse(raw);} catch {throw invalid();}
  if (data?.hid !== loc.hid || data.work !== loc.work || !Array.isArray(data.pages) || data.pages.length !== data.total ||
      data.total < 1 || data.total > 1500) throw invalid();
  const items:SourceSnapshot['items'] = [], seen = new Set<string>();
  for (const p of data.pages) {
    const file = pageFile(p?.url), order = items.length;
    if (!file || seen.has(file) || p.index !== String(order)) throw invalid();
    seen.add(file);
    items.push({id:'page-'+(order+1), contentKey:file, order, width:0, height:0, resource:{kind:'http',url:p.url}});
  }
  return {adapter:'hipmh', url:chapterUrl(loc.hid), title:label(data.title), direction:'ltr', discoveryComplete:true,
    knownTotal:items.length, items, note:''};
}
