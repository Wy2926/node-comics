import type {SourceDocumentProjection, SourceNetworkContext} from '../../contracts/network';
import type {SourceSnapshot} from '../../contracts/source';
import {chapterUrl, origin, route} from './definition';
import {invalid, label, stableCdnImage, verificationRequired} from './html';

// 此函数独立注入章节页。只投影阅读器数据，复用已通过验证的文档，无需再请求一次章节。
export const projectReader: SourceDocumentProjection = async ({pageUrl, documentToken}) => {
  if (location.href !== pageUrl || Reflect.get(document, Symbol.for('nc-source-page-document')) !== documentToken) return null;
  if (/^Verifikasi keamanan\b/i.test(document.title)) return 'verification-required';
  const meta = document.getElementById('reader-history-data')?.dataset, root = document.getElementById('reader-images');
  if (!root || !meta || document.readyState === 'loading') return null;
  const images = root.querySelectorAll<HTMLImageElement>('img:not(.reader-thank-you-page)');
  if (images.length > 1500) throw Error('INVALID_SOURCE_PAGES');
  return JSON.stringify({canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    slug: meta.mangaSlug, chapter: meta.chapterId, title: meta.chapterLabel,
    end: root.querySelector<HTMLImageElement>('img.reader-thank-you-page')?.alt,
    pages: Array.from(images, img => ({offline: img.dataset.offlineSrc, src: img.currentSrc || img.getAttribute('src')}))});
};

export async function pages(url: string, ctx: SourceNetworkContext): Promise<SourceSnapshot> {
  const loc = route(new URL(url));
  if (!loc?.chapter) throw invalid();
  ctx.signal?.throwIfAborted();
  if (!ctx.readDocument) throw Error('请在浏览器插件中打开 Comicaso 章节。');
  const raw = await ctx.readDocument(projectReader);
  ctx.signal?.throwIfAborted();
  if (raw === 'verification-required') throw verificationRequired();
  let data;
  try {data = JSON.parse(raw);} catch {throw invalid();}
  const target = chapterUrl(loc.slug, loc.chapter);
  if (data?.canonical !== target || data.slug !== loc.slug || data.chapter !== loc.chapter || !Array.isArray(data.pages) ||
      !data.pages.length || data.pages.length > 1500) throw invalid();
  // 致谢图不属于正文；若标有末页页码，也用来检测末尾缺页。
  const end = typeof data.end === 'string' && /(?:halaman|page)\s+(\d+)$/i.exec(data.end);
  if (end && Number(end[1]) !== data.pages.length + 1) throw invalid();
  const items: SourceSnapshot['items'] = [];
  for (const page of data.pages) {
    const order = items.length;
    // 离线链接同时标明章节和页序；只接受源站列出的页，CDN 地址不稳定时使用该链接取图。
    if (typeof page?.offline !== 'string' || !URL.canParse(page.offline, target)) throw invalid();
    const offline = new URL(page.offline, target);
    offline.searchParams.sort();
    if (offline.href !== `${origin}/api/offline-image?chapter=${loc.chapter}&position=${order + 1}`) throw invalid();
    const asset = stableCdnImage(page.src)?.url ?? offline.href;
    items.push({id: 'page-' + (order + 1), order, width: 0, height: 0, resource: {kind: 'http', url: asset}});
  }
  return {adapter: 'comicaso', url: target, title: label(data.title), direction: 'ltr',
    items, discoveryComplete: true, knownTotal: items.length, note: ''};
}
