export const origin = 'https://comicaso.co';
export const catalogUrl = origin + '/manga/example-story';
export const readerUrl = origin + '/read/example-story/105';
export const coverUrl = 'https://old.comicaso.co/old/thumb/example.webp';

export const chapterRow = (id: number, title: string) => `<a class="detail-chapter-row" data-chapter-id="${id}" href="/read/example-story/${id}">
  <span class="detail-chapter-copy"><strong>${title}</strong></span><time>2 hari lalu</time></a>`;
export const catalogHtml = `<link rel="canonical" href="${catalogUrl}">
  <h1 class="detail-title" id="manga-title">A &amp; B</h1><img class="detail-cover" src="${coverUrl}">
  <button data-manga-bookmark data-manga-slug="example-story" data-manga-title="A &amp; B"></button>
  <section class="detail-chapters"><h2 id="chapters-heading">Chapter <small>2</small></h2>
  <div class="chapter-list detail-chapter-list" data-chapter-list>
    ${chapterRow(88, 'Special')}${chapterRow(105, 'Chapter 1')}</div></section>
  <a class="latest" href="/read/another-story/99">Chapter 99</a>`;

export const offlineUrl = (position: number) => `${origin}/api/offline-image?chapter=105&position=${position}`;
export const pageTag = (position: number) => `<img loading="lazy" data-offline-src="/api/offline-image?chapter=105&amp;position=${position}"
  src="https://new.comicaso.one/fixture/${position}.webp?token=fixture"><span class="reader-image-loading"></span>`;
export const readerHtml = `<html><head><title>Example Chapter 1 | Comicaso</title><link rel="canonical" href="${readerUrl}"></head><body>
  <span id="reader-history-data" hidden data-manga-slug="example-story" data-chapter-id="105"
    data-manga-title="A &amp; B" data-chapter-label="Chapter 1"></span>
  <img src="${coverUrl}"><div class="reader" id="reader-images">${pageTag(1)}${pageTag(2)}
    <img class="reader-thank-you-page" src="/assets/thanks.webp" alt="Terima kasih · halaman 3"></div>
  <template>${pageTag(3)}</template></body></html>`;

export const searchCard = (slug: string) => `<div class="home-grid-item"><a class="card" href="/manga/${slug}">
  <div class="cover"><img src="${coverUrl}"><span class="card-title-overlay">A &amp; B</span></div><h3>A &amp; B</h3></a>
  <a class="latest" href="/read/${slug}/105">Chapter 1</a></div>`;
