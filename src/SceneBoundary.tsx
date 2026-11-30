import * as React from 'react';

interface SceneBoundaryProps {
  /** What failed, for the message: "This page", "The header". */
  label: string;
  /** Offered as a way out when there is somewhere to go back to. */
  onBack?(): void;
}

interface SceneBoundaryState {
  error?: Error;
}

/**
 * Contains a crash to the part of the window it happened in.
 *
 * There was no error boundary anywhere, so one throwing component took the whole window with it.
 * When an artist was saved without its id, every page listing its tracks threw on render and left
 * a blank screen, with no way to see what was wrong or to go anywhere else. Each page in
 * MaxWindow's scene stack now has one of these, so a broken page shows what went wrong and offers
 * Back while the sidebar, the header and playback keep working.
 */
export default class SceneBoundary extends React.Component<SceneBoundaryProps, SceneBoundaryState> {

  public state: SceneBoundaryState = {};
  public static getDerivedStateFromError(error: Error): SceneBoundaryState {
    return {error};
  }

  public componentDidCatch(error: Error, info: {componentStack: string}): void {
    // tslint:disable-next-line no-console
    console.error(`${this.props.label} crashed:`, error, info.componentStack);
  }

  public render(): React.ReactNode {
    const {error} = this.state;
    if (!error) {
      return this.props.children;
    }
    return (
      <div className="scene-error">
        <div className="scene-error-title">{`${this.props.label} hit an error and could not be shown.`}</div>
        <div className="scene-error-message">{error.message}</div>
        <div className="scene-error-actions">
          {this.props.onBack && <button onClick={this.props.onBack}>Back</button>}
          <button onClick={() => this.setState({error: undefined})}>Try again</button>
        </div>
      </div>
    );
  }
}
