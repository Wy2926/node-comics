import type {SourceDefinition} from '../../contracts/definition';
import icon from './icon.svg?inline';
import installation from './installation.json';

export const origin = 'https://comicaso.co';
export const catalogUrl = (slug: string) => `${origin}/manga/${slug}`;
export const catalogKey = (slug: string) => `comicaso:${slug}`;
export const chapterUrl = (slug: string, chapter: string) => `${origin}/read/${slug}/${chapter}`;
export const chapterKey = (slug: string, chapter: string) => `${catalogKey(slug)}:chapter:${chapter}`;

const isSite = (url: URL) => url.origin === origin && !url.username && !url.password;
export function route(url: URL): {slug: string; chapter?: string} | undefined {
  if (!isSite(url)) return;
  const work = /^\/manga\/([a-z0-9][a-z0-9_-]{0,511})\/?$/.exec(url.pathname);
  if (work) return {slug: work[1]};
  const reader = /^\/read\/([a-z0-9][a-z0-9_-]{0,511})\/([1-9]\d{0,14})\/?$/.exec(url.pathname);
  if (reader) return {slug: reader[1], chapter: reader[2]};
}

export const definition: SourceDefinition = {
  id: 'comicaso', name: 'Comicaso', installation,
  sites: [{id: 'comicaso', name: 'Comicaso', url: origin + '/', icon, adaptedOn: '2026-12-03',
    pricing: 'free', isRaw: false, primaryLanguages: ['id'], contentTags: ['manga', 'manhwa', 'manhua'], search: true}],
  capabilities: {importable: true, catalog: true, pages: true, inline: true, completePageList: true},
  embeddedEntry: 'floating', catalogSync: {intervalMinutes: 720},
  identify(url) {
    if (!isSite(url)) return null;
    const loc = route(url);
    if (!loc) return {sourceId: this.id, kind: 'other', pageKey: this.id + ':' + url.href, url: url.href};
    const catalog = {key: catalogKey(loc.slug), url: catalogUrl(loc.slug)};
    return {sourceId: this.id, kind: loc.chapter ? 'reader' : 'catalog', catalog,
      pageKey: loc.chapter ? chapterKey(loc.slug, loc.chapter) : catalog.key,
      url: loc.chapter ? chapterUrl(loc.slug, loc.chapter) : catalog.url};
  },
};
