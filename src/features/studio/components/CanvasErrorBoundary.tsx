import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Called once when the canvas throws; the studio page shows the single error overlay (reload / go back). */
  onError: (error: Error) => void;
}

/** Catches render/load failures of the 3D canvas and hands them to the studio page. Renders nothing once failed. */
export class CanvasErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
