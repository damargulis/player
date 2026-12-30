import {LibraryState} from '../redux/actionTypes';
import {cachedItems, loadItems, WidgetCache} from './cache';
import {shell} from 'electron';
import ItemCard, {ago} from './ItemCard';
import React from 'react';
import {settingsFor, SIZES, WidgetDefinition, WidgetInstance, WidgetSettings, WidgetSize} from './types';

interface Props {
  definition: WidgetDefinition;
  instance: WidgetInstance;
  library: Pick<LibraryState, 'albums' | 'artists'>;
  definitions: WidgetDefinition[];
  /** Bumped by the page's Refresh all. */
  refreshToken: number;
  goToArtist(artistId: string): void;
  onResize(size: WidgetSize): void;
  onSettings(settings: WidgetSettings): void;
  onRemove(): void;
  onDragStart(): void;
  /** `draggedId` is the instance that was dragged, read from the drag itself. */
  onDrop(draggedId: string): void;
}

interface State {
  data: WidgetCache;
  loading: boolean;
  showSettings: boolean;
  dragOver: boolean;
}

/**
 * The chrome around every widget: title and source, refresh, size, settings, remove, and the
 * header as a drag handle for reordering. A list widget's items come from `cache.tsx`; a widget
 * with its own `Component` (the DJ) renders that instead.
 */
export default class WidgetFrame extends React.Component<Props, State> {
  private mounted = false;

  constructor(props: Props) {
    super(props);
    this.state = {data: cachedItems(props.instance.id), dragOver: false, loading: false, showSettings: false};
  }

  public componentDidMount(): void {
    this.mounted = true;
    this.load(false);
  }

  public componentDidUpdate(prev: Props): void {
    if (prev.refreshToken !== this.props.refreshToken) {
      this.load(true);
    } else if (JSON.stringify(prev.instance.settings) !== JSON.stringify(this.props.instance.settings)) {
      this.load(false);
    }
  }

  public componentWillUnmount(): void {
    this.mounted = false;
  }

  public render(): JSX.Element {
    const {definition, instance} = this.props;
    const size = SIZES[instance.size];
    return (
      <div
        className={`discover-widget ${this.state.dragOver ? 'drag-over' : ''}`}
        style={{gridColumn: `span ${size.cols}`, gridRow: `span ${size.rows}`}}
        onDragOver={(evt) => {
          evt.preventDefault();
          // must match the drag's effectAllowed ('move'); left as the default, Chromium treats the
          // hover as a copy, the two disagree, and it cancels the drop on release — the target
          // highlighted and letting go did nothing
          evt.dataTransfer.dropEffect = 'move';
          if (!this.state.dragOver) {
            this.setState({dragOver: true});
          }
        }}
        onDragLeave={() => this.setState({dragOver: false})}
        onDrop={(evt) => {
          evt.preventDefault();
          this.setState({dragOver: false});
          this.props.onDrop(evt.dataTransfer.getData('text/plain'));
        }}
      >
        <div
          className="discover-widget-header"
          draggable={true}
          onDragStart={(evt) => {
            evt.dataTransfer.effectAllowed = 'move';
            evt.dataTransfer.setData('text/plain', instance.id);
            this.props.onDragStart();
          }}
          title="Drag to reorder"
        >
          <span className="discover-widget-title">{definition.title}</span>
          {definition.source && (
            <span className="discover-widget-source link" onClick={() => this.openSource()}>
              {definition.source.label}
            </span>
          )}
          <span className="discover-widget-controls">
            {definition.fetch && (
              <button title={this.refreshedLabel()} onClick={() => this.load(true)} disabled={this.state.loading}>
                {this.state.loading ? '…' : '↻'}
              </button>
            )}
            <select
              value={instance.size}
              onChange={(evt) => this.props.onResize(evt.target.value as WidgetSize)}
              title="Size"
            >
              {(Object.keys(SIZES) as WidgetSize[]).map((key) => (
                <option key={key} value={key}>{SIZES[key].label}</option>
              ))}
            </select>
            {definition.settings && definition.settings.length > 0 && (
              <button title="Settings" onClick={() => this.toggleSettings()}>⚙</button>
            )}
            <button title="Remove" onClick={() => this.props.onRemove()}>×</button>
          </span>
        </div>
        {this.state.showSettings && this.renderSettings()}
        <div className="discover-widget-body">{this.renderBody()}</div>
      </div>
    );
  }

  private renderSettings(): JSX.Element {
    const {definition, instance} = this.props;
    const settings = settingsFor(definition, instance);
    return (
      <div className="discover-widget-settings">
        {(definition.settings || []).map((setting) => (
          <label key={setting.key}>
            {setting.label}
            {setting.type === 'select' ? (
              <select
                value={String(settings[setting.key])}
                onChange={(evt) => this.props.onSettings({[setting.key]: evt.target.value})}
              >
                {(setting.optionsFrom ? setting.optionsFrom() : setting.options || []).map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            ) : (
              <input
                type="number"
                min={setting.min}
                max={setting.max}
                value={Number(settings[setting.key])}
                onChange={(evt) => {
                  const value = Number(evt.target.value);
                  if (!isNaN(value)) {
                    this.props.onSettings({[setting.key]: value});
                  }
                }}
              />
            )}
          </label>
        ))}
      </div>
    );
  }

  private renderBody(): JSX.Element {
    const {definition, instance} = this.props;
    if (definition.isConfigured && !definition.isConfigured()) {
      return <div className="discover-empty">{definition.setupHelp || 'This widget needs setting up.'}</div>;
    }
    if (definition.Component) {
      const Custom = definition.Component;
      return (
        <Custom
          instanceId={instance.id}
          settings={settingsFor(definition, instance)}
          library={this.props.library}
          definitions={this.props.definitions}
          goToArtist={this.props.goToArtist}
        />
      );
    }
    const {data, loading} = this.state;
    if (!data.items.length) {
      return (
        <div className="discover-empty">
          {loading ? definition.loadingMessage || 'Loading…' : data.error ? data.error : definition.emptyMessage || 'Nothing here right now.'}
        </div>
      );
    }
    const compact = instance.size === 'small' || instance.size === 'wide';
    return (
      <>
        {data.error && <div className="discover-error">{`Showing the last good copy: ${data.error}`}</div>}
        {data.items.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            library={this.props.library}
            compact={compact}
            goToArtist={this.props.goToArtist}
          />
        ))}
      </>
    );
  }

  private openSource(): void {
    if (this.props.definition.source) {
      shell.openExternal(this.props.definition.source.url);
    }
  }

  private toggleSettings(): void {
    this.setState({showSettings: !this.state.showSettings});
  }

  private refreshedLabel(): string {
    const at = this.state.data.fetchedAt;
    return at ? `Refresh (updated ${ago(new Date(at).toISOString())})` : 'Refresh';
  }

  private load(force: boolean): void {
    const {definition, instance} = this.props;
    if (!definition.fetch || (definition.isConfigured && !definition.isConfigured())) {
      return;
    }
    this.setState({loading: true});
    loadItems(instance.id, definition, settingsFor(definition, instance), force).then((data) => {
      if (this.mounted) {
        this.setState({data, loading: false});
      }
    });
  }
}
