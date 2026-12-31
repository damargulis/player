import {withinDays} from './feed';
import {DiscoverItem} from './types';
import {nameKey} from '../utils';

/**
 * Critics' consensus: albums more than one publication is talking about, built from what the
 * review widgets already fetched — no requests of its own. One outlet is one vote however many
 * of its widgets name the album (Pitchfork's Best New Music and Latest reviews are one outlet).
 */

/** One outlet's items, as the widgets on the page hold them. */
export interface OutletItems {
  outlet: string;
  items: DiscoverItem[];
}

export interface Mention {
  outlet: string;
  item: DiscoverItem;
}

export interface Consensus {
  artist: string;
  title: string;
  mentions: Mention[];
}

/** "&" and "and" are the same word: the Guardian writes "King Gizzard and the Lizard Wizard". */
function nameMatchKey(name: string): string {
  return nameKey(name.replace(/&/g, ' and '));
}

/** "(Deluxe Edition)" and the like do not make a different album. */
function titleKey(title: string): string {
  return nameMatchKey(title.replace(/\s*[([][^()[\]]*[)\]]\s*$/, ''));
}

/**
 * Albums named by at least `minOutlets` outlets within the last `days` days, most outlets first,
 * then most recently mentioned.
 *
 * Items with an album match on artist and title. An item that names only an artist — a Guardian
 * review whose headline is prose — joins that artist's album when the window holds exactly one,
 * and is otherwise left out rather than guessed at.
 */
export function findConsensus(outlets: OutletItems[], days: number, minOutlets: number,
                              now: number = Date.now()): Consensus[] {
  const groups: Record<string, Consensus> = {};
  const byArtist: Record<string, string[]> = {};
  const artistOnly: Array<{artist: string; mention: Mention}> = [];
  outlets.forEach(({outlet, items}) => items.forEach((item) => {
    if (!withinDays(item.date, days, now)) {
      return;
    }
    const mention = {item, outlet};
    if (item.album) {
      const artist = nameMatchKey(item.album.artist);
      const key = `${artist}|${titleKey(item.album.title)}`;
      if (!groups[key]) {
        groups[key] = {artist: item.album.artist, mentions: [], title: item.album.title};
        (byArtist[artist] = byArtist[artist] || []).push(key);
      }
      groups[key].mentions.push(mention);
    } else if (item.artist) {
      artistOnly.push({artist: nameMatchKey(item.artist), mention});
    }
  }));
  artistOnly.forEach(({artist, mention}) => {
    const keys = byArtist[artist] || [];
    if (keys.length === 1) {
      groups[keys[0]].mentions.push(mention);
    }
  });
  const outletsOf = (group: Consensus) => new Set(group.mentions.map((mention) => mention.outlet)).size;
  const latest = (group: Consensus) => Math.max(...group.mentions.map((mention) => timeOf(mention.item.date)));
  return Object.values(groups)
    .filter((group) => outletsOf(group) >= minOutlets)
    .sort((a, b) => outletsOf(b) - outletsOf(a) || latest(b) - latest(a));
}

/** What each outlet said, once per outlet: "Pitchfork (Best New Music, 8.2) · Stereogum (Album of the Week)". */
export function verdicts(group: Consensus): string {
  const seen: Record<string, string[]> = {};
  group.mentions.forEach(({outlet, item}) => {
    const notes = seen[outlet] = seen[outlet] || [];
    [item.badge, item.score].forEach((note) => {
      if (note && notes.indexOf(note) < 0) {
        notes.push(note);
      }
    });
  });
  return Object.keys(seen).map((outlet) => (seen[outlet].length ? `${outlet} (${seen[outlet].join(', ')})` : outlet))
    .join(' · ');
}

function timeOf(date?: string): number {
  const at = date ? new Date(date).getTime() : 0;
  return isNaN(at) ? 0 : at;
}

/** One link per outlet, to its own review: the first of its mentions that has a url. */
export function reviewLinks(group: Consensus): Array<{label: string; url: string}> {
  const links: Array<{label: string; url: string}> = [];
  group.mentions.forEach(({outlet, item}) => {
    if (item.url && !links.some((link) => link.label === outlet)) {
      links.push({label: outlet, url: item.url});
    }
  });
  return links;
}

/** The card: the album, which outlets and what they said, the newest review to read, a cover from any. */
export function consensusItem(group: Consensus): DiscoverItem {
  // by time, not by text: feeds write "Mon, 01 Dec 2026" and APIs "2026-12-04", which sort wrongly as strings
  const newest = group.mentions.slice().sort((a, b) => timeOf(b.item.date) - timeOf(a.item.date))[0];
  const withImage = group.mentions.find((mention) => mention.item.image);
  const withBuy = group.mentions.find((mention) => mention.item.buyUrl);
  const outlets = new Set(group.mentions.map((mention) => mention.outlet)).size;
  return {
    album: {artist: group.artist, title: group.title},
    artist: group.artist,
    badge: `${outlets} outlets`,
    blurb: verdicts(group),
    buyUrl: withBuy ? withBuy.item.buyUrl : undefined,
    date: newest.item.date,
    id: `consensus:${nameMatchKey(group.artist)}|${titleKey(group.title)}`,
    image: withImage ? withImage.item.image : undefined,
    links: reviewLinks(group),
    title: group.title,
    url: newest.item.url,
  };
}
