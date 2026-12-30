import {isBusy, subscribeBusy} from './activity';
import {subscribeUnseen, unseenCount} from './concerts/alerts';
import * as releaseAlerts from './releases/alerts';
import './PlaylistTypePicker.css';
import React from 'react';

interface PlaylistTypePickerProps {
  setType(playlistType: string): void;
}

// TODO: Change name to like PagePicker or something, playlist type is too confusing with other playlist stuff
interface PlaylistTypePickerState {
  unseen: number;
  newReleases: number;
  /** Whether each is checking for new things right now. */
  concertsBusy: boolean;
  releasesBusy: boolean;
}

/** "Concerts (3) ⟳": the count if there is one, and the mark while a check is out. */
function label(name: string, count: number, busy: boolean): string {
  return `${name}${count ? ` (${count})` : ''}${busy ? ' ⟳' : ''}`;
}

export default class PlaylistTypePicker
  extends React.Component<PlaylistTypePickerProps, PlaylistTypePickerState> {
  private unsubscribe: Array<() => void> = [];

  constructor(props: PlaylistTypePickerProps) {
    super(props);
    this.state = {
      concertsBusy: isBusy('concerts'),
      newReleases: releaseAlerts.unseenCount(),
      releasesBusy: isBusy('releases'),
      unseen: unseenCount(),
    };
  }

  public componentDidMount(): void {
    this.unsubscribe = [
      subscribeUnseen(() => this.setState({unseen: unseenCount()})),
      releaseAlerts.subscribeUnseen(() => this.setState({newReleases: releaseAlerts.unseenCount()})),
      subscribeBusy(() => this.setState({concertsBusy: isBusy('concerts'), releasesBusy: isBusy('releases')})),
    ];
  }

  public componentWillUnmount(): void {
    this.unsubscribe.forEach((unsubscribe) => unsubscribe());
  }

  public render(): JSX.Element {
    return (
      <div id="playlist-picker">
        <select size={10} className="playlist-type-container">
          <option onClick={() => this.props.setType('album')} className="playlist-type-option" >Albums</option>
          <option onClick={() => this.props.setType('artist')} className="playlist-type-option" >Artists</option>
          <option onClick={() => this.props.setType('track')} className="playlist-type-option" >Tracks</option>
          <option onClick={() => this.props.setType('playlist')} className="playlist-type-option" >Playlists</option>
          <option onClick={() => this.props.setType('new')} className="playlist-type-option">New Tracks</option>
          <option onClick={() => this.props.setType('stats')} className="playlist-type-option">Stats</option>
          <option onClick={() => this.props.setType('dj')} className="playlist-type-option">DJ</option>
          <option onClick={() => this.props.setType('discover')} className="playlist-type-option">Discover</option>
          <option
            onClick={() => this.props.setType('concerts')}
            className="playlist-type-option"
            title={this.state.concertsBusy ? 'Checking for new shows…' : undefined}
          >
            {label('Concerts', this.state.unseen, this.state.concertsBusy)}
          </option>
          <option
            onClick={() => this.props.setType('releases')}
            className="playlist-type-option"
            title={this.state.releasesBusy ? 'Checking MusicBrainz for new records…' : undefined}
          >
            {label('New Releases', this.state.newReleases, this.state.releasesBusy)}
          </option>
        </select>
      </div>
    );
  }
}
