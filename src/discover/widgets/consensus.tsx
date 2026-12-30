import {cachedItems, subscribeCache} from '../cache';
import {consensusItem, findConsensus, OutletItems} from '../consensus';
import ItemCard from '../ItemCard';
import {loadLayout} from '../layout';
import React from 'react';
import {WidgetComponentProps, WidgetDefinition} from '../types';

export const CONSENSUS_TYPE = 'critics-consensus';

/** What every review widget on the page currently holds, grouped by outlet. */
export function outletItems(props: Pick<WidgetComponentProps, 'definitions'>): OutletItems[] {
  const byOutlet: Record<string, OutletItems> = {};
  loadLayout(props.definitions).widgets.forEach((instance) => {
    const definition = props.definitions.find((candidate) => candidate.type === instance.type);
    if (!definition || !definition.reviews) {
      return;
    }
    const outlet = definition.source ? definition.source.label : definition.title;
    const entry = byOutlet[outlet] = byOutlet[outlet] || {items: [], outlet};
    entry.items = entry.items.concat(cachedItems(instance.id).items);
  });
  return Object.values(byOutlet);
}

/**
 * Critics' consensus: albums two or more of the review widgets agree on. Drawn from their caches
 * rather than fetched, so it costs nothing and redraws whenever any of them refreshes.
 */
class Consensus extends React.Component<WidgetComponentProps> {
  private unsubscribe?: () => void;

  public componentDidMount(): void {
    this.unsubscribe = subscribeCache(() => this.forceUpdate());
  }

  public componentWillUnmount(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
    }
  }

  public render(): JSX.Element {
    // already filled in from the defaults by the frame
    const settings = this.props.settings;
    const outlets = outletItems(this.props);
    const groups = findConsensus(outlets, Number(settings.days), Number(settings.minOutlets));
    if (!groups.length) {
      return (
        <div className="discover-empty">
          {`Nothing ${Number(settings.minOutlets)} or more of the ${outlets.length} review sources on this page ` +
            `agree on in the last ${Number(settings.days)} days yet. It fills in as they publish.`}
        </div>
      );
    }
    return (
      <>
        {groups.map((group) => {
          const item = consensusItem(group);
          return (
            <ItemCard key={item.id} item={item} library={this.props.library} goToArtist={this.props.goToArtist} />
          );
        })}
      </>
    );
  }
}

export const consensus: WidgetDefinition = {
  Component: Consensus,
  defaultSize: 'tall',
  description: 'Albums several of the review sources on this page agree on: the closest thing to "best reviewed right now".',
  settings: [
    {default: 30, key: 'days', label: 'Within the last (days)', max: 120, min: 1, type: 'number'},
    {default: 2, key: 'minOutlets', label: 'At least this many outlets', max: 6, min: 2, type: 'number'},
  ],
  title: 'Critics\' consensus',
  type: CONSENSUS_TYPE,
};
