import {SourceProtocolError, type SourceNetworkContext} from '../../contracts/network';
import {sourceCover} from '../../shared/cover';
import {createHtmlRegions, inertHtml, tags} from '../../shared/html';
import {origin} from './definition';

export const regions = createHtmlRegions('Comicaso');
export const invalid = () => new SourceProtocolError('Comicaso 数据不完整或与当前作品不符。');
export const verificationRequired = () => Object.assign(Error('请先在 Comicaso 打开章节并完成安全验证，再重试。'),
  {kind: 'verification-required'});
export function one<T>(values: T[]): T {
  if (values.length !== 1) throw invalid();
  return values[0];
}
export function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 1024) throw invalid();
  return value.trim();
}
export function stableCdnImage(value: unknown) {
  const art = sourceCover(value, origin);
  if (!art) return;
  const url = new URL(art.url);
  // 只持久化源站已知 CDN 上无签名的图片；正文另有同源离线地址。
  if (['https://old.comicaso.co', 'https://new.comicaso.co', 'https://new.comicaso.one'].includes(url.origin) &&
      !url.search && !url.hash && /\.(?:jpe?g|png|webp|avif|gif)$/i.test(url.pathname)) return art;
}
export async function request(url: string, ctx: SourceNetworkContext, accept: 'text/html' | 'application/json') {
  ctx.signal?.throwIfAborted();
  const raw = await ctx.request(url, {accept, redirect: 'error'});
  ctx.signal?.throwIfAborted();
  return raw;
}
export async function readMarkup(url: string, ctx: SourceNetworkContext) {
  const html = inertHtml(await request(url, ctx, 'text/html'));
  // 源站的安全验证也返回 HTTP 200，不能将其作为空目录或空章节缓存。
  if (/<title\b[^>]*>\s*Verifikasi keamanan\b/i.test(html)) throw verificationRequired();
  const canonical = one(tags(html, 'link').filter(a => a.rel === 'canonical'));
  if (canonical.href !== url) throw invalid();
  return html;
}
