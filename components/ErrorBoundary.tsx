import React, { Component, ErrorInfo, ReactNode } from 'react';
import { isDevelopmentEnvironment } from '../utils/environment';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
  errorInfo?: ErrorInfo;
}

class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    // Update state so the next render will show the fallback UI
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.setState({
      error,
      errorInfo,
    });
    if (typeof window !== 'undefined') {
      import('../utils/monitoring')
        .then(({ trackError }) => {
          trackError(error, { componentStack: errorInfo.componentStack });
        })
        .catch(() => {});
    }
  }

  public render() {
    if (this.state.hasError) {
      // Custom fallback UI
      if (this.props.fallback) {
        return this.props.fallback;
      }

      // Default fallback UI
      return (
        <div className="flex min-h-screen items-center justify-center bg-gray-50">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
              <svg
                className="h-6 w-6 text-red-600"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z"
                />
              </svg>
            </div>
            <h2 className="mb-2 text-center text-lg font-semibold text-gray-900">
              Something went wrong
            </h2>
            <p className="mb-4 text-center text-gray-600">
              We're sorry, but something unexpected happened. Please try refreshing the page.
            </p>
            {this.state.error && (
              <p
                className="mb-4 break-words px-2 text-center text-sm text-red-600"
                data-testid="error-message"
              >
                {this.state.error.message}
              </p>
            )}
            <div className="flex space-x-3">
              <button
                onClick={() => window.location.reload()}
                className="flex-1 rounded-md bg-reride-orange px-4 py-2 text-white transition-colors hover:bg-orange-600"
              >
                Refresh Page
              </button>
              <button
                onClick={() =>
                  this.setState({ hasError: false, error: undefined, errorInfo: undefined })
                }
                className="flex-1 rounded-md bg-gray-600 px-4 py-2 text-white transition-colors hover:bg-gray-700"
              >
                Try Again
              </button>
            </div>
            {(isDevelopmentEnvironment() ||
              (typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.())) &&
              this.state.error && (
                <details className="mt-4 rounded bg-gray-100 p-3 text-xs">
                  <summary className="cursor-pointer font-semibold">Error Details</summary>
                  <pre className="mt-2 whitespace-pre-wrap text-red-600">
                    {this.state.error.toString()}
                    {this.state.errorInfo?.componentStack}
                  </pre>
                  <div className="mt-2 rounded bg-red-50 p-2">
                    <strong>Stack Trace:</strong>
                    <pre className="mt-1 text-xs text-red-800">{this.state.error.stack}</pre>
                  </div>
                </details>
              )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
