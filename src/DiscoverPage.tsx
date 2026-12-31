import {LibraryState} from './redux/actionTypes';
import {forget} from './discover/cache';
import './DiscoverPage.css';
import {
  addWidget,
  dropWidget,
  Layout,
  loadLayout,
  removeWidget,
  resizeWidget,
  saveLayout,
  updateSettings,
} from './discover/layout';
import React from 'react';
import {connect} from 'react-redux';
import {widgetByType, WIDGETS} from './discover/registry';
import {RootState} from './redux/store';
import WidgetFrame from './discover/WidgetFrame';

interface StateProps {
  library: Pick<LibraryState, 'albums' | 'artists'>;
}

interface OwnProps {
  goToArtist(artistId: string): void;
}

interface DiscoverPageState {
  layout: Layout;
  /** The widget being moved, and the one it would land on, while the mouse is down. */
  carrying?: string;
  target?: string;
  refreshToken: number;
}

/**
 * A gallery of widgets, each showing new music from one place (`src/discover/`). Widgets are
 * dragged by their header to reorder, sized from a few presets, configured from their ⚙, and the
 * arrangement is saved as it changes.
 */
class DiscoverPage extends React.Component<StateProps & OwnProps, DiscoverPageState> {
  constructor(props: StateProps & OwnProps) {
    super(props);
    this.state = {layout: loadLayout(WIDGETS), refreshToken: 0};
  }

  public render(): JSX.Element {
    const {layout} = this.state;
    return (
      <div className="main discover-page">
        <div className="discover-header">
          <span className="discover-heading">Discover</span>
          <span className="discover-sub">
            new music from around the web — drag a title bar onto another widget to move it
          </span>
          <select value="" onChange={(evt) => this.add(evt.target.value)} title="Add a widget">
            <option value="">+ Add widget</option>
            {WIDGETS.map((widget) => (
              <option key={widget.type} value={widget.type} title={widget.description}>{widget.title}</option>
            ))}
          </select>
          <button onClick={() => this.setState({refreshToken: this.state.refreshToken + 1})}>Refresh all</button>
        </div>
        <div className="discover-grid">
          {layout.widgets.map((instance) => {
            const definition = widgetByType(instance.type);
            return definition && (
              <WidgetFrame
                key={instance.id}
                definition={definition}
                instance={instance}
                library={this.props.library}
                definitions={WIDGETS}
                refreshToken={this.state.refreshToken}
                goToArtist={this.props.goToArtist}
                onResize={(size) => this.update(resizeWidget(layout, instance.id, size))}
                onSettings={(settings) => this.update(updateSettings(layout, instance.id, settings))}
                onRemove={() => {
                  forget(instance.id);
                  this.update(removeWidget(layout, instance.id));
                }}
                carried={this.state.carrying === instance.id}
                dropTarget={!!this.state.carrying && this.state.target === instance.id}
                onGrab={(evt) => this.grab(evt, instance.id)}
              />
            );
          })}
          {!layout.widgets.length && (
            <div className="discover-empty">No widgets. Add one from the menu above.</div>
          )}

        </div>
      </div>
    );
  }

  private add(type: string): void {
    const definition = widgetByType(type);
    if (definition) {
      this.update(addWidget(this.state.layout, definition));
    }
  }

  /**
   * Moving a widget: press on its header, move over another, let go. Plain mouse events rather
   * than HTML5 drag and drop, which in this Electron window highlighted the targets and then
   * dropped nothing on release — twice, through two fixes that only the browser's own drag could
   * have tested. Mouse events behave the same everywhere and can be driven in a test.
   */
  private grab(evt: React.MouseEvent, id: string): void {
    // the header's own buttons and menus keep working
    if (evt.button !== 0 || (evt.target as HTMLElement).closest('button, select, input, .link')) {
      return;
    }
    evt.preventDefault();
    const startX = evt.clientX;
    const startY = evt.clientY;
    let moved = false;
    const onMove = (move: MouseEvent) => {
      if (!moved && Math.abs(move.clientX - startX) + Math.abs(move.clientY - startY) < 6) {
        return;
      }
      moved = true;
      const under = document.elementFromPoint(move.clientX, move.clientY);
      const widget = under && under.closest('[data-instance-id]');
      const target = widget ? widget.getAttribute('data-instance-id') || undefined : undefined;
      if (this.state.carrying !== id || this.state.target !== target) {
        this.setState({carrying: id, target});
      }
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.classList.remove('discover-moving');
      const target = this.state.target;
      this.setState({carrying: undefined, target: undefined});
      if (moved && target && target !== id) {
        this.update(dropWidget(this.state.layout, id, target));
      }
    };
    document.body.classList.add('discover-moving');
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  private update(layout: Layout): void {
    this.setState({layout});
    saveLayout(layout);
  }
}

function mapStateToProps(state: RootState): StateProps {
  // the library object itself: stable between library changes, so playback does not re-render this
  return {library: state.library};
}

export default connect(mapStateToProps)(DiscoverPage);
