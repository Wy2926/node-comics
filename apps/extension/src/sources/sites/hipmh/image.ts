import {renewableChapterImages} from '../../shared/chapter-images';

export const image = renewableChapterImages();

// 两条线路和小图线路共用版本化文件名；前面的分发路径、域名和查询参数不作为内容标识。
export function pageFile(raw:unknown) {
  if (typeof raw !== 'string' || raw.length > 8192 || !URL.canParse(raw)) return;
  const u = new URL(raw);
  if (!/^https:\/\/hip-(?:tx|cf)-s?1\.s3imgs\.top$/.test(u.origin) || u.username || u.password || u.hash) return;
  return /^\/i\/[\w-]+\/([\w.-]{1,256}\.(?:webp|jpe?g|png|avif))$/i.exec(u.pathname)?.[1];
}
