import {SourceProtocolError, type SourceNetworkContext} from '../../contracts/network';
import {sourceCover} from '../../shared/cover';

export const invalid = () => new SourceProtocolError('嬉皮漫畫数据不完整或归属不符。');
export function label(value:unknown, max = 1024) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw invalid();
  return value.trim();
}
export function cover(value:unknown) {
  const result = sourceCover(value, 'https://cover.s3imgs.top/');
  if (!result) return;
  const u = new URL(result.url);
  if (u.origin === 'https://cover.s3imgs.top' && !u.search && !u.hash && /\.(?:avif|webp|jpe?g|png)$/i.test(u.pathname)) return result;
}
export async function request(url:string, ctx:SourceNetworkContext) {
  ctx.signal?.throwIfAborted();
  const raw = await ctx.request(url, {redirect:'error'});
  ctx.signal?.throwIfAborted();
  return raw;
}
export async function api(path:string, ctx:SourceNetworkContext) {
  const raw = await request('https://hipapi1.s3file.top/v1/' + path, ctx);
  let response;
  try {response = JSON.parse(raw);} catch {throw invalid();}
  if (response?.code !== 200 || !response.data) throw invalid();
  return response.data;
}
// 目录和搜索都回显页码、总数和总页数，末页以外的短页不能当作正常结束。
export function validBatch(data:{page:number; total:number; total_pages:number}, page:number, size:number, rows:unknown): rows is Record<string, unknown>[] {
  return data.page === page && Number.isSafeInteger(data.total) && data.total >= 0 &&
    data.total_pages === Math.max(1, Math.ceil(data.total / size)) && page <= data.total_pages && Array.isArray(rows) &&
    rows.length === Math.min(size, data.total - (page-1)*size) && rows.every(row => row && typeof row === 'object');
}
