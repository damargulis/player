/**
 * RSS and Atom, parsed in the renderer with `DOMParser`.
 *
 * The windows run with `webSecurity: false`, so a feed on any host can be fetched directly. The
 * fields here are the ones the widgets turned out to need; a widget picks what it wants and
 * filters (most publication feeds mix reviews with news, features and film).
 */

export interface FeedEntry {
  title: string;
  link: string;
  /** The summary as plain text. */
  description: string;
  /** The summary as the feed gave it, for widgets that read structure out of it (e.g. `<em>`). */
  descriptionHtml: string;
  /** The full body as HTML, when the feed carries it (`content:encoded`, Atom `content`). */
  content: string;
  date?: string;
  categories: string[];
  author?: string;
  image?: string;
}

/** Text with tags and entities removed, whitespace collapsed. */
export function plainText(html: string): string {
  if (!html) {
    return '';
  }
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

/** The first `<img src>` in some HTML, for feeds that put the cover in the body. */
export function firstImage(html: string): string | undefined {
  const match = (html || '').match(/<img[^>]+src=["']([^"']+)["']/i);
  return match ? match[1] : undefined;
}

function childText(element: Element, ...names: string[]): string {
  for (const name of names) {
    const found = Array.from(element.children).find((child) => child.tagName === name || child.localName === name);
    if (found) {
      return (found.textContent || '').trim();
    }
  }
  return '';
}

function mediaImage(element: Element): string | undefined {
  const all = Array.from(element.getElementsByTagName('*'));
  const media = all.find((child) => (child.localName === 'thumbnail' || child.localName === 'content') &&
    child.getAttribute('url') && (child.localName === 'thumbnail' || /image/.test(child.getAttribute('medium') ||
      child.getAttribute('type') || 'image')));
  if (media) {
    return media.getAttribute('url') || undefined;
  }
  const enclosure = all.find((child) => child.localName === 'enclosure' &&
    /^image\//.test(child.getAttribute('type') || ''));
  return enclosure ? enclosure.getAttribute('url') || undefined : undefined;
}

/** Entries from an RSS 2.0 or Atom document. */
export function parseFeed(xml: string): FeedEntry[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('The feed could not be read.');
  }
  const items = Array.from(doc.getElementsByTagName('item'));
  if (items.length) {
    return items.map((item) => {
      const content = childText(item, 'content:encoded', 'encoded');
      const description = childText(item, 'description');
      return {
        author: childText(item, 'dc:creator', 'creator', 'author') || undefined,
        categories: Array.from(item.getElementsByTagName('category')).map((c) => (c.textContent || '').trim()),
        content,
        date: childText(item, 'pubDate', 'dc:date', 'date') || undefined,
        description: plainText(description),
        descriptionHtml: description,
        image: mediaImage(item) || firstImage(content) || firstImage(description),
        link: childText(item, 'link'),
        title: plainText(childText(item, 'title')),
      };
    });
  }
  return Array.from(doc.getElementsByTagName('entry')).map((entry) => {
    const linkElement = Array.from(entry.getElementsByTagName('link'))
      .find((link) => !link.getAttribute('rel') || link.getAttribute('rel') === 'alternate');
    const content = childText(entry, 'content');
    return {
      author: childText(entry, 'author') || undefined,
      categories: Array.from(entry.getElementsByTagName('category'))
        .map((c) => c.getAttribute('term') || c.getAttribute('label') || ''),
      content,
      date: childText(entry, 'published', 'updated') || undefined,
      description: plainText(childText(entry, 'summary', 'media:description', 'description') || content),
      descriptionHtml: childText(entry, 'summary', 'media:description', 'description') || content,
      image: mediaImage(entry) || firstImage(content),
      link: linkElement ? linkElement.getAttribute('href') || '' : '',
      title: plainText(childText(entry, 'title')),
    };
  });
}

/** Fetches a url's text, failing with a readable message. */
export async function fetchText(url: string, init?: RequestInit): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw new Error('Could not reach the source. Are you offline?');
  }
  if (!res.ok) {
    throw new Error(`The source answered ${res.status}.`);
  }
  return res.text();
}

export async function fetchFeed(url: string): Promise<FeedEntry[]> {
  return parseFeed(await fetchText(url));
}

/** Whether an entry falls within the last `days` days. Entries with no date are kept. */
export function withinDays(date: string | undefined, days: number, now: number = Date.now()): boolean {
  if (!date) {
    return true;
  }
  const at = new Date(date).getTime();
  return isNaN(at) || now - at <= days * 24 * 60 * 60 * 1000;
}

/** A page's own summary and image (`og:description`/`og:image`), for feeds whose items have none. */
export async function pageSummary(url: string): Promise<{description?: string; image?: string}> {
  const html = await fetchText(url);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const meta = (name: string) => {
    const element = doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
    return element ? element.getAttribute('content') || undefined : undefined;
  };
  return {
    description: meta('og:description') || meta('description'),
    image: meta('og:image'),
  };
}
