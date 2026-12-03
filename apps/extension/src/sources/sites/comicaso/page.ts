import type {CreateSourcePage} from '../../contracts/page';
import {renderedImages} from '../../shared/dom-images';
import {imageSession} from '../../shared/session';
import {route} from './definition';

export const createPage: CreateSourcePage = context => {
  const {document, location, signal} = context, loc = route(new URL(location.url));
  function workInfo() {
    if (!loc) return;
    const info = document.querySelector<HTMLElement>(loc.chapter ? '#reader-history-data' : '[data-manga-bookmark]')?.dataset;
    if (info?.mangaSlug === loc.slug && info.chapterId === loc.chapter) return info;
  }
  const session = imageSession(context, {
    containers: '#reader-images', attributes: ['data-offline-src'],
    snapshot: () => ({adapter: 'comicaso', url: location.url, title: document.title, direction: 'ltr',
      items: [], discoveryComplete: false, note: ''}),
    targets: () => !loc?.chapter || !workInfo() ? [] : renderedImages(document, location.url,
      '#reader-images img[data-offline-src]:not(.reader-thank-you-page)', signal).filter(({element}) =>
      'complete' in element && element.complete && element.naturalWidth > 1 && element.naturalHeight > 1),
  });
  return {...session, direction: 'ltr',
    async discoverPages() {session.snapshot(); return {status: 'unsupported', code: 'NETWORK_SOURCE_REQUIRED'};},
    describeWork() {
      session.snapshot();
      const title = workInfo()?.mangaTitle?.trim();
      if (!title || title.length > 1024 || !location.catalog) return {status: 'not-ready', code: 'SOURCE_WORK_UNAVAILABLE'};
      return {status: 'ready', value: {title, catalogId: location.catalog.key, catalogUrl: location.catalog.url}};
    },
  };
};
