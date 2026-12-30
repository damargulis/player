import {FeedEntry, fetchFeed, pageSummary, plainText} from '../feed';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';

/**
 * NPR Music has two album-focused feeds. `1105` (the one first found) is "Music Interviews",
 * which is talk, not picks; `1108` "New Music" stopped in 2025. What is current:
 *
 * - **New Music Friday**, an episode of the All Songs Considered podcast each Friday, whose
 *   show notes list the week's albums one per line ("- Artist, 'Album'"). Each becomes an item.
 * - **Music Reviews** (`1104`): one review per story, usually of one album, sometimes several.
 */
const PODCAST = 'https://feeds.npr.org/510019/podcast.xml';
const REVIEWS = 'https://feeds.npr.org/1104/rss.xml';

export interface NmfAlbum {
  artist: string;
  title: string;
  lightning: boolean;
}

/** "Slayyyter, 'wor$t man in america'" (with an occasional " EP" or "(vinyl reissue)" after). */
export function parseNmfLine(line: string): {artist: string; title: string} | undefined {
  const text = line.replace(/^\s*[-•]\s*/, '').trim();
  const match = text.match(/^(.+?),\s*['‘](.+)['’]\s*(?:EP|\(.*\))?\s*$/) || text.match(/^(.+?),\s*['‘]([^'‘’]+)$/);
  return match ? {artist: match[1].trim(), title: match[2].trim()} : undefined;
}

/** "'Threshold' Original Motion Picture Soundtrack": the quoted title on a line of its own. */
function quotedTitle(line: string): string | undefined {
  const match = line.match(/^['‘](.+)['’]/);
  return match ? match[1].trim() : undefined;
}

/**
 * The albums an episode's show notes list: the Starting 5, then the lightning round. Three
 * layouts are in use: "(02:22) Album No. 1" then "- Artist, 'Album'"; "(01:55) Artist" then
 * "'Album'", with the lightning round as "• Artist, 'Album'"; and "(07:49) Artist, 'Album'" on one
 * line. The lightning round starts at its own heading line ("(36:56) The Lightning Round"); the
 * intro mentions it too, so a line merely containing the words is not the heading.
 */
export function parseNewMusicFriday(descriptionHtml: string): NmfAlbum[] {
  const albums: NmfAlbum[] = [];
  let lightning = false;
  let heading: string | undefined;
  for (const raw of descriptionHtml.split(/<br\s*\/?>/i)) {
    const line = plainText(raw);
    if (!line) {
      continue;
    }
    const timestamped = line.match(/^\(\d+:\d+\)\s*(.+)$/);
    const label = timestamped ? timestamped[1] : line;
    if (/^The Lightning Round:?$/i.test(label)) {
      lightning = true;
      heading = undefined;
    } else if (/^(Sample the albums|Credits:)/i.test(line)) {
      break;
    } else if (/^[-•]\s/.test(line)) {
      const album = parseNmfLine(line);
      if (album) {
        albums.push({...album, lightning});
      }
      heading = undefined;
    } else if (timestamped) {
      const inline = parseNmfLine(label.replace(/^Intro(duction)?\s*(&|and)\s*/i, ''));
      if (inline) {
        albums.push({...inline, lightning});
        heading = undefined;
      } else {
        heading = /^(Album No\.|Introduction|Intro\b)/i.test(label) ? undefined : label;
      }
    } else {
      const title = heading ? quotedTitle(line) : undefined;
      if (heading && title) {
        albums.push({artist: heading, lightning, title});
      }
      heading = undefined;
    }
  }
  return albums;
}

export function newMusicFridayItems(entries: FeedEntry[], count: number): DiscoverItem[] {
  const items: DiscoverItem[] = [];
  entries.filter((entry) => /^New Music Friday/i.test(entry.title)).forEach((entry) => {
    parseNewMusicFriday(entry.descriptionHtml).forEach((album) => {
      items.push({
        album: {artist: album.artist, title: album.title},
        artist: album.artist,
        badge: album.lightning ? 'Lightning round' : 'Starting 5',
        blurb: entry.title,
        date: entry.date,
        id: `${entry.link}#${album.artist}|${album.title}`,
        title: album.title,
        url: entry.link,
      });
    });
  });
  return items.slice(0, count);
}

function slug(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

const NAME_PARTICLES = ['and', 'de', 'del', 'la', 'of', 'the', 'van', 'von', 'y'];

/** The run of words in `text` whose slug is `target`, possessive dropped ("Jim Pugh's" → "Jim Pugh"). */
function phraseWithSlug(text: string, target: string): string | undefined {
  const words = text.split(/\s+/);
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= Math.min(words.length, start + 6); end++) {
      const phrase = words.slice(start, end).join(' ').replace(/^[^\wÀ-￿]+|[,.:;!?]+$/g, '');
      if (slug(phrase) === target) {
        // a name, not a stretch of prose: "From Olivia Rodrigo to" has the slug of a url's head too
        const name = phrase.replace(/['’]s?$/, '');
        return name.split(' ').every((word) => !/^[a-z]/.test(word) || NAME_PARTICLES.indexOf(word) >= 0)
          ? name : undefined;
      }
    }
  }
  return undefined;
}

/**
 * The album a review is about, when it is about exactly one. Headlines are prose ("Men on a
 * mission: U2 is back, again"), so the title comes from the one emphasised or quoted title in
 * the description or headline, and the artist from the story's url slug, which NPR builds as
 * "<artist>-<album>-review" or "<artist>-album-review" — matched back to words in the text so it
 * keeps its spelling. Anything less clear-cut (several albums, no artist in the slug) is none.
 */
export function reviewAlbum(entry: Pick<FeedEntry, 'title' | 'descriptionHtml' | 'link'>):
  {artist: string; title: string} | undefined {
  const html = decodeOnce(entry.descriptionHtml);
  const candidates: string[] = [];
  const add = (candidate: string) => {
    const clean = candidate.replace(/[\s,.;:]+$/, '').trim();
    if (clean && candidates.every((other) => slug(other) !== slug(clean))) {
      candidates.push(clean);
    }
  };
  (html.match(/<em>(.*?)<\/em>/gi) || []).forEach((em) => add(plainText(em)));
  (entry.title.match(/(?:^|\s)['‘]([^'‘’]+)['’](?=[\s,.:;!?]|$)/g) || [])
    .forEach((quoted) => add(quoted.trim().slice(1, -1)));
  if (candidates.length !== 1) {
    return undefined;
  }
  const title = candidates[0];
  const path = (entry.link.split('/').filter(Boolean).pop() || '');
  const at = path.indexOf(slug(title));
  const before = at > 0 ? path.slice(0, at) : (path.match(/^(.+?)-(?:new-)?(?:album|review)\b/) || [])[1];
  const artistSlug = (before || '').replace(/-+$/, '').replace(/-(?:new-)?album$/, '');
  if (!artistSlug) {
    return undefined;
  }
  const artist = phraseWithSlug(`${entry.title} ${plainText(html)}`, artistSlug);
  return artist ? {artist, title} : undefined;
}

/** The description arrives escaped once more than `parseFeed` undoes: `&lt;em&gt;`. */
function decodeOnce(html: string): string {
  if (!/&lt;/.test(html)) {
    return html;
  }
  const textarea = document.createElement('textarea');
  textarea.innerHTML = html;
  return textarea.value;
}

export function reviewItems(entries: FeedEntry[], count: number): DiscoverItem[] {
  return entries.slice(0, count).map((entry) => {
    const album = reviewAlbum(entry);
    return {
      album,
      artist: album ? album.artist : undefined,
      blurb: plainText(decodeOnce(entry.descriptionHtml)) || undefined,
      date: entry.date,
      id: entry.link,
      // the only image in these items is a tracking pixel; the article's og:image is fetched instead
      image: entry.image && !/tracking/.test(entry.image) ? entry.image : undefined,
      title: album ? album.title : entry.title,
      url: entry.link,
    };
  });
}

export const npr: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'NPR Music: the albums from New Music Friday, or NPR\'s album reviews.',
  maxAgeMs: 12 * 60 * 60 * 1000,
  settings: [
    {
      default: 'nmf',
      key: 'mode',
      label: 'Show',
      options: [{label: 'New Music Friday', value: 'nmf'}, {label: 'Music reviews', value: 'reviews'}],
      type: 'select',
    },
    {default: 10, key: 'count', label: 'How many', max: 40, min: 1, type: 'number'},
  ],
  source: {label: 'NPR Music', url: 'https://www.npr.org/music/'},
  title: 'NPR Music',
  reviews: true,
  type: 'npr-music',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    const count = Number(settings.count);
    if (settings.mode === 'reviews') {
      const items = reviewItems(await fetchFeed(REVIEWS), count);
      return Promise.all(items.map(async (item) => {
        if (item.image || !item.url) {
          return item;
        }
        const page = await pageSummary(item.url).catch(() => ({description: undefined, image: undefined}));
        // stories without art of their own give NPR's generic share card
        return {...item, image: page.image && !/facebook-default/.test(page.image) ? page.image : undefined};
      }));
    }
    return newMusicFridayItems(await fetchFeed(PODCAST), count);
  },
};
