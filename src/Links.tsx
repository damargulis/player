import Marquee from './Marquee';
import React from 'react';

interface Linkable {
  id: string;
  name: string;
}

interface OwnProps<T> {
  items: T[];
  name: string;
  goToItem(itemId: string): void;
  /** Anything to show beside one item's name, before the comma — e.g. that artist's 🎟️. */
  after?(item: T): React.ReactNode;
}

type LinksProps<T> = OwnProps<T>;

export default class Links<T extends Linkable> extends React.Component<LinksProps<T>> {
  render(): JSX.Element | string {
    if (!this.props.items.length) {
      return this.props.name;
    }
    return (
      <Marquee>
        {
          this.props.items.map((item, index) => {
            return (
              <span key={item.id}>
                <span className="link" onClick={() => this.props.goToItem(item.id)}>
                  {item.name}
                </span>
                {this.props.after && this.props.after(item)}
                {index !== this.props.items.length - 1 ? ', ' : ''}
              </span>
            );
          })
        }
      </Marquee>
    );
  }
}
