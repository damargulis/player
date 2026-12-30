import {bandcampDaily} from './widgets/bandcampDaily';
import {consensus} from './widgets/consensus';
import {djPicks} from './widgets/djPicks';
import {evilSpeakers} from './widgets/evilSpeakers';
import {guardianReviews} from './widgets/guardian';
import {needleDrop} from './widgets/needleDrop';
import {npr} from './widgets/npr';
import {onTheBill} from './widgets/onTheBill';
import {pitchforkBestNew, pitchforkLatest} from './widgets/pitchfork';
import {quietus} from './widgets/quietus';
import {similarArtists} from './widgets/similarArtists';
import {stereogum} from './widgets/stereogum';
import {WidgetDefinition} from './types';

/**
 * Every widget the Discover tab can show, in the order a first visit lays them out. Add a widget
 * by writing `widgets/<name>.tsx` exporting a `WidgetDefinition` and listing it here — and note
 * that `tsc -p tsconfig.json` only checks a widget once something imports it, which is this file.
 */
export const WIDGETS: WidgetDefinition[] = [
  djPicks,
  consensus,
  pitchforkBestNew,
  stereogum,
  evilSpeakers,
  bandcampDaily,
  similarArtists,
  onTheBill,
  pitchforkLatest,
  quietus,
  npr,
  needleDrop,
  guardianReviews,
];

export function widgetByType(type: string): WidgetDefinition | undefined {
  return WIDGETS.find((widget) => widget.type === type);
}
