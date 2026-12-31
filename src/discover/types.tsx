import {LibraryState} from '../redux/actionTypes';
import React from 'react';

/**
 * The Discover tab: a gallery of widgets, each showing new music from one source.
 *
 * A widget is a `WidgetDefinition` in `registry.tsx`. Most only implement `fetch`, returning
 * `DiscoverItem`s that the shared card renders (cover, blurb, link, buy button, library badge);
 * one with an interface of its own (the DJ) supplies `Component` instead. Instances — which
 * widgets are on the page, in what order, at what size, with what settings — are the layout
 * (`layout.tsx`); their fetched items are the cache (`cache.tsx`).
 */

/** Grid footprint: columns × rows of the gallery's grid. */
export type WidgetSize = 'small' | 'wide' | 'tall' | 'large';

export const SIZES: Record<WidgetSize, {cols: number; rows: number; label: string}> = {
  large: {cols: 2, label: 'Large', rows: 2},
  small: {cols: 1, label: 'Small', rows: 1},
  tall: {cols: 1, label: 'Tall', rows: 2},
  wide: {cols: 2, label: 'Wide', rows: 1},
};

/** One album (or occasionally a track, video or artist) a widget recommends. */
export interface DiscoverItem {
  /** Stable within its widget across refreshes, e.g. the review url. */
  id: string;
  /** What the card leads with: usually the album title. */
  title: string;
  artist?: string;
  /** A sentence or two from the source. Plain text. */
  blurb?: string;
  /** Where to read more: the review, the article, the video. */
  url?: string;
  /**
   * Several places to read, each its own button in place of **Read** — Critics' consensus links
   * every outlet's review, where a single Read could only have picked one of them.
   */
  links?: Array<{label: string; url: string}>;
  image?: string;
  /** ISO date or date-time the source published it. */
  date?: string;
  /** "8.4", "★★★★", as the source gives it. */
  score?: string;
  /** A short label, e.g. "Best New Music". */
  badge?: string;
  /**
   * The album's own shop page, when the source names it (Bandcamp Daily's article embeds the
   * featured record). Used as the buy link instead of a MusicBrainz lookup.
   */
  buyUrl?: string;
  /**
   * The album to find a buy link for and to check against the library. Absent for things that
   * are not one album (a feature, a list, a video essay); the card then shows no buy button.
   */
  album?: {artist: string; title: string};
}

export interface WidgetSetting {
  key: string;
  label: string;
  type: 'number' | 'select';
  default: number | string;
  min?: number;
  max?: number;
  options?: Array<{label: string; value: string}>;
  /** Choices worked out when the settings open, for lists that change (the models on offer). */
  optionsFrom?(): Array<{label: string; value: string}>;
}

export type WidgetSettings = Record<string, number | string>;

export interface WidgetDefinition {
  /** Stable: saved in layouts. */
  type: string;
  title: string;
  /** One line, shown when adding a widget. */
  description: string;
  defaultSize: WidgetSize;
  settings?: WidgetSetting[];
  /** How long fetched items are good for before opening the tab fetches again. Default 6h. */
  maxAgeMs?: number;
  /** Credit and a link to the source, shown in the widget's header. */
  source?: {label: string; url: string};
  /**
   * The widget's items are a publication's picks or reviews, so they count toward Critics'
   * consensus — counted per `source.label`, so Pitchfork's two widgets are one outlet. Not set
   * for suggestions (Similar artists, DJ Picks) or for On the bill.
   */
  reviews?: boolean;
  /** A widget with its own interface instead of a list of items. */
  Component?: React.ComponentType<WidgetComponentProps>;
  /** What an empty list says, when the generic "Nothing here right now." would mislead. */
  emptyMessage?: string;
  /** What shows while the first fetch runs, for a widget that takes minutes rather than seconds. */
  loadingMessage?: string;
  setupHelp?: string;
  /** Items for these settings. Throw with a readable message on failure. */
  fetch?(settings: WidgetSettings): Promise<DiscoverItem[]>;
  /** When set, the widget is not usable until this is true; `setupHelp` says what to do. */
  isConfigured?(): boolean;
}

/** What a widget with its own interface is given. */
export interface WidgetComponentProps {
  instanceId: string;
  settings: WidgetSettings;
  library: Pick<LibraryState, 'albums' | 'artists'>;
  /** Every widget definition, for one that reads the others (DJ Picks); passed so it need not import the registry. */
  definitions: WidgetDefinition[];
  goToArtist(artistId: string): void;
}

/** One widget on the page. */
export interface WidgetInstance {
  id: string;
  type: string;
  size: WidgetSize;
  settings: WidgetSettings;
}

/** Every instance's settings filled in from the definition's defaults. */
export function settingsFor(definition: WidgetDefinition, instance: WidgetInstance): WidgetSettings {
  const settings: WidgetSettings = {};
  (definition.settings || []).forEach((setting) => {
    settings[setting.key] = instance.settings[setting.key] !== undefined
      ? instance.settings[setting.key]
      : setting.default;
  });
  return settings;
}
