import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error?.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('Heinfinity English ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let parsedReason = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed.error && parsed.path) {
          parsedReason = `Permission or database error on "${parsed.path}" (${parsed.operationType}): ${parsed.error}`;
        }
      } catch {
        // Plain error message
      }

      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-[#FFF2EC] dark:bg-[#181417]">
          <div className="hq-card max-w-lg w-full p-6 sm:p-8 text-center">
            <div className="w-12 h-12 rounded-full bg-[#C4342D]/15 text-[#C4342D] flex items-center justify-center mx-auto mb-4 border border-[#EFE5E3] dark:border-[#2E272B]">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-semibold mb-2">Something interrupted this screen</h1>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300 mb-6 break-words">
              {parsedReason}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.href = '/';
              }}
              className="hq-btn-primary"
            >
              <RotateCcw className="w-4 h-4" />
              Return to Heinfinity English
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
