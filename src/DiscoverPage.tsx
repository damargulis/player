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
  dragging?: string;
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
          <span className="discover-sub">new music from around the web — drag a widget by its title to move it</span>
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
                onDragStart={() => this.setState({dragging: instance.id})}
                onDrop={(draggedId) => this.drop(draggedId, instance.id)}
              />
            );
          })}
          {!layout.widgets.length && (
            <div className="discover-empty">No widgets. Add one from the menu above.</div>
          )}
          <div
            className="discover-drop-end"
            onDragOver={(evt) => {
              evt.preventDefault();
              evt.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(evt) => {
              evt.preventDefault();
              this.drop(evt.dataTransfer.getData('text/plain'), undefined);
            }}
          />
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

  private drop(draggedId: string, targetId: string | undefined): void {
    // the drag carries its own id; the state is the fallback for a drag that lost it
    const dragged = draggedId || this.state.dragging;
    if (dragged) {
      this.update(dropWidget(this.state.layout, dragged, targetId));
    }
    this.setState({dragging: undefined});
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
