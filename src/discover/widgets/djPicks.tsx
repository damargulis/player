import {apiKeyHelp, getApiKey, modelLabel} from '../../dj/api';
import '../djPicks.css';
import ItemCard from '../ItemCard';
import {availableModels, selectedModel} from '../../dj/models';
import {conversationFor, PICKS_TYPE, PicksConversation, PicksEntry, PicksState} from '../dj/picks';
import React from 'react';
import {DiscoverItem, WidgetComponentProps, WidgetDefinition} from '../types';

/**
 * DJ Picks: ask the DJ which albums to buy. One click for a default set of suggestions, a box for
 * anything more specific, follow-ups in the same conversation. The logic is in `../dj/picks.tsx`,
 * which the tests drive; this is only the view.
 */

interface State {
  chat: PicksState;
  draft: string;
}

class DJPicks extends React.Component<WidgetComponentProps, State> {
  private conversation: PicksConversation;
  private unsubscribe?: () => void;
  private log = React.createRef<HTMLDivElement>();

  constructor(props: WidgetComponentProps) {
    super(props);
    // read when asking, so the DJ sees the widgets as they are then
    this.conversation = conversationFor(props.instanceId, {
      definitions: () => this.props.definitions,
      model: () => String(this.props.settings.model || '') || undefined,
    });
    this.state = {chat: this.conversation.getState(), draft: ''};
  }

  public componentDidMount(): void {
    this.unsubscribe = this.conversation.subscribe(() => this.setState({chat: this.conversation.getState()}));
    this.scrollToEnd();
  }

  public componentDidUpdate(prev: WidgetComponentProps, prevState: State): void {
    if (prevState.chat !== this.state.chat) {
      this.scrollToEnd();
    }
  }

  public componentWillUnmount(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
    }
  }

  public render(): JSX.Element {
    const {chat, draft} = this.state;
    return (
      <div className="djpicks">
        <div className="djpicks-bar">
          <button className="button-primary" disabled={chat.busy} onClick={() => this.suggest()}>
            Suggest albums
          </button>
          {chat.entries.length > 0 && (
            <button disabled={chat.busy} onClick={() => this.conversation.reset()} title="Forget this conversation">
              New conversation
            </button>
          )}
        </div>
        <div className="djpicks-log" ref={this.log}>
          {!chat.entries.length && (
            <div className="discover-empty">
              The DJ suggests albums to buy from your library, your listening, its notes about you and
              what the other widgets are showing. Click Suggest albums, or ask for something specific.
            </div>
          )}
          {chat.entries.map((entry) => this.renderEntry(entry))}
          {chat.busy && <div className="djpicks-note">{chat.note || 'Thinking…'}</div>}
        </div>
        <form
          className="djpicks-ask"
          onSubmit={(evt) => {
            evt.preventDefault();
            this.send();
          }}
        >
          <input
            type="text"
            value={draft}
            disabled={chat.busy}
            placeholder={chat.entries.length ? 'Follow up: "more like the second one, but heavier"'
              : 'Ask: "what\'s good in jazz this month?"'}
            onChange={(evt) => this.setState({draft: evt.target.value})}
          />
          <button type="submit" disabled={chat.busy || !draft.trim()}>Ask</button>
        </form>
      </div>
    );
  }

  private renderEntry(entry: PicksEntry): JSX.Element {
    if (entry.role === 'user') {
      return <div key={entry.id} className="djpicks-user">{entry.text}</div>;
    }
    if (entry.role === 'error') {
      return (
        <div key={entry.id} className="djpicks-error">
          {entry.text}
          {entry.detail && <div className="djpicks-detail">{entry.detail}</div>}
        </div>
      );
    }
    if (entry.role === 'status') {
      return <div key={entry.id} className="djpicks-status">{entry.text}</div>;
    }
    const items: DiscoverItem[] = (entry.albums || []).map((album, i) => ({
      album: {artist: album.artist, title: album.title},
      artist: album.artist,
      badge: album.year ? String(album.year) : undefined,
      blurb: album.reason,
      id: `${entry.id}-${i}`,
      title: album.title,
    }));
    return (
      <div key={entry.id}>
        {entry.text.trim() && <div className="djpicks-reply">{entry.text.trim()}</div>}
        {items.map((item) => (
          <ItemCard key={item.id} item={item} library={this.props.library} goToArtist={this.props.goToArtist} />
        ))}
      </div>
    );
  }

  private suggest(): void {
    this.conversation.askDefault(Number(this.props.settings.count) || 5);
  }

  private send(): void {
    const draft = this.state.draft.trim();
    if (!draft || this.state.chat.busy) {
      return;
    }
    this.setState({draft: ''});
    this.conversation.ask(draft);
  }

  private scrollToEnd(): void {
    const log = this.log.current;
    if (log) {
      log.scrollTop = log.scrollHeight;
    }
  }
}

export const djPicks: WidgetDefinition = {
  Component: DJPicks,
  defaultSize: 'large',
  description: 'Ask the DJ which albums to buy: one click for suggestions, or ask for something specific.',
  isConfigured: () => Boolean(getApiKey()),
  settings: [
    {default: 5, key: 'count', label: 'How many to suggest', max: 10, min: 1, type: 'number'},
    {
      default: '',
      key: 'model',
      label: 'Model (for new conversations)',
      // the same list the DJ page offers, fetched from the Models API and cached
      optionsFrom: () => [{label: `Same as the DJ (${modelLabel(selectedModel())})`, value: ''}]
        .concat(availableModels().map((model) => ({
          // before the first fetch the default is listed under its bare id
          label: model.displayName && model.displayName !== model.id ? model.displayName : modelLabel(model.id),
          value: model.id,
        }))),
      type: 'select',
    },
  ],
  setupHelp: `DJ Picks uses the Anthropic API, like the DJ. ${apiKeyHelp()}`,
  title: 'DJ Picks',
  type: PICKS_TYPE,
};
