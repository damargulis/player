import {Album, Artist} from './redux/actionTypes';
import AlbumPicker from './AlbumPicker';
import ArtistPicker from './ArtistPicker';
import {ANY_ISSUE, IssueEntity, issueLabel, withIssue} from './libraryIssues';
import {libraryMemo} from './redux/memo';
import React from 'react';
import {connect} from 'react-redux';
import {RootState} from './redux/store';

interface OwnProps {
  entity: IssueEntity;
  issue: string;
  goBack(): void;
  goToAlbum(albumId: string): void;
  goToArtist(artistId: string): void;
}

interface StateProps {
  items: Array<Album | Artist>;
}

/**
 * The albums or artists behind one row of Stats' "Free of errors and warnings": the ordinary
 * album or artist grid, narrowed. Computed from the live library rather than handed a list, so
 * fixing one and coming back drops it — and the grid's own "Run extensions (N)" then runs over
 * exactly what is left.
 */
function IssueListPage(props: OwnProps & StateProps): JSX.Element {
  const noun = props.entity === 'album' ? 'Albums' : 'Artists';
  const what = props.issue === ANY_ISSUE ? 'any error or warning' : issueLabel(props.issue);
  const heading = (
    <span className="issueListHeading">
      <button onClick={() => props.goBack()}>← Back</button>
      {` ${noun} with ${what} · ${props.items.length.toLocaleString()} `}
    </span>
  );
  return props.entity === 'album'
    ? <AlbumPicker albums={props.items as Album[]} goToAlbum={props.goToAlbum} heading={heading} />
    : <ArtistPicker artists={props.items as Artist[]} goToArtist={props.goToArtist} heading={heading} />;
}

export default connect(() => {
  // per instance and keyed on the library: this walks every album's tracks (see redux/memo.tsx)
  const items = libraryMemo((state: RootState, entity: IssueEntity, issue: string) =>
    withIssue(state.library, entity, issue));
  return (state: RootState, own: OwnProps): StateProps => ({items: items(state, own.entity, own.issue)});
})(IssueListPage);
