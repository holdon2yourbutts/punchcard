import { Component, type ReactNode } from 'react';

/**
 * Keeps one broken section from blanking the whole page: shows what went wrong in its place, with a way to retry.
 * `onReset` can clear whatever bad state caused it (e.g. a saved chat).
 */
export default class ErrorBoundary extends Component<
  { name: string; children: ReactNode; onReset?: () => void; resetLabel?: string },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`${this.props.name} crashed:`, error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <section className="card">
        <h2>{this.props.name}</h2>
        <p className="warn">Something went wrong showing this section.</p>
        <p className="muted small"><code>{error.message}</code></p>
        <button
          type="button"
          onClick={() => {
            this.props.onReset?.();
            this.setState({ error: null });
          }}
        >
          {this.props.resetLabel ?? 'Try again'}
        </button>
      </section>
    );
  }
}
