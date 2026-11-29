import type {CreateSourcePage} from '../../contracts/page';
import {renderedImages} from '../../shared/dom-images';
import {imageSession} from '../../shared/session';
import {mangaMid, route} from './definition';
import {pageFile} from './image';

export const createPage:CreateSourcePage = context => {
  const {document, location} = context;
  const loc = route(new URL(location.url));
  const session = imageSession(context, {
    containers:'#chapcontent', attributes:['data-phase','data-src'],
    snapshot:() => ({url:location.url, adapter:'hipmh', title:document.title, direction:'ltr', items:[], discoveryComplete:false, note:''}),
    targets:() => !loc?.hid ? [] : renderedImages(document, location.url,
      '#chapcontent > .chapter-img-container > img.chapter-image[data-phase="real"]').filter(({element, url}) =>
      'complete' in element && element.complete && element.naturalWidth > 1 && element.dataset.src === url && !!pageFile(url)),
  });
  return {...session, direction:'ltr',
    async discoverPages() {session.snapshot(); return {status:'unsupported',code:'NETWORK_SOURCE_REQUIRED'};},
    describeWork() {
      session.snapshot();
      const cfg = document.getElementById('chapters-config')?.dataset, title = cfg?.title?.trim();
      if (!loc || !location.catalog || !title || title.length > 1024 || cfg?.mid !== mangaMid(loc.work) ||
          cfg.mangaId !== loc.work || (cfg.currentChapterHid || undefined) !== loc.hid)
        return {status:'not-ready',code:'SOURCE_WORK_UNAVAILABLE'};
      return {status:'ready',value:{title, catalogId:location.catalog.key, catalogUrl:location.catalog.url}};
    },
  };
};
