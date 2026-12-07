import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { auth } from '../firebase/config';
import { logClientErrorToFirestore } from '../services/firestoreService';

function resolveCurrentUserIdentity(): {
  userId: string;
  userEmail: string;
  userRole: string;
} {
  const fbUser = auth.currentUser;
  const uid = fbUser?.uid || '';
  let email = fbUser?.email || '';
  let role = 'unknown';

  if (uid && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`heinfinity_cached_profile_${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { email?: string; role?: string };
        if (parsed.email) email = parsed.email;
        if (parsed.role) role = parsed.role;
      }
    } catch {
      // Ignore storage parse error
    }
  }
  return { userId: uid, userEmail: email, userRole: role };
}

function formatReadableErrorReason(rawMessage: string): string {
  if (!rawMessage) return 'An unexpected error occurred.';
  try {
    const parsed = JSON.parse(rawMessage);
    if (parsed.error && parsed.path) {
      return `Permission or database error on "${parsed.path}" (${parsed.operationType}): ${parsed.error}`;
    }
  } catch {
    // Plain error message
  }
  return rawMessage;
}

interface RootErrorState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; componentName?: string },
  RootErrorState
> {
  constructor(props: { children: React.ReactNode; componentName?: string }) {
    super(props);
    this.state = { hasError: false, errorMessage: '', errorStack: '' };
  }

  static getDerivedStateFromError(error: Error): RootErrorState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred.',
      errorStack: error?.stack || '',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const identity = resolveCurrentUserIdentity();
    const route =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/';
    const compName =
      this.props.componentName ||
      info?.componentStack?.split('\n').map((l) => l.trim()).filter(Boolean)[0] ||
      'RootErrorBoundary';

    console.error('Heinfinity English ErrorBoundary caught:', {
      message: error?.message,
      stack: error?.stack,
      route,
      ...identity,
      componentName: compName,
    });

    logClientErrorToFirestore({
      message: error?.message || 'Unexpected UI error',
      stack: `${error?.stack || ''}\n${info?.componentStack || ''}`.trim(),
      route,
      userId: identity.userId,
      userEmail: identity.userEmail,
      userRole: identity.userRole,
      componentName: compName,
    }).catch(() => undefined);
  }

  render() {
    if (this.state.hasError) {
      const parsedReason = formatReadableErrorReason(this.state.errorMessage);

      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-[#FFF2EC] dark:bg-[#181417]">
          <div className="hq-card max-w-lg w-full p-6 sm:p-8 text-center">
            <div className="w-12 h-12 rounded-full bg-[#C4342D]/15 text-[#C4342D] flex items-center justify-center mx-auto mb-4 border border-[#EFE5E3] dark:border-[#2E272B]">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-semibold mb-2 text-[#1F1A1C] dark:text-[#F4EDEF]">
              Something interrupted this screen
            </h1>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300 mb-2 break-words">
              {parsedReason}
            </p>
            <p className="text-xs text-[#6E6468]/80 dark:text-neutral-400 mb-6">
              Your class enrollment, practice progress, and scores are safe. Try reloading this page or returning to Home.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  window.location.reload();
                }}
                className="hq-btn-primary inline-flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Reload
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, errorMessage: '', errorStack: '' });
                  window.location.href = '/app';
                }}
                className="hq-btn-ghost inline-flex items-center gap-2 border border-[#EFE5E3] dark:border-[#2E272B]"
              >
                <Home className="w-4 h-4" />
                Go to Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

interface SectionErrorBoundaryProps {
  title?: string;
  componentName?: string;
  children: React.ReactNode;
}

interface SectionErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Widget/Section-level error boundary so an error in one card or tab never replaces the entire screen.
 */
export class SectionErrorBoundary extends React.Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  constructor(props: SectionErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): SectionErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'This section could not load.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const identity = resolveCurrentUserIdentity();
    const route =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/';
    const compName =
      this.props.componentName ||
      this.props.title ||
      info?.componentStack?.split('\n').map((l) => l.trim()).filter(Boolean)[0] ||
      'SectionErrorBoundary';

    console.error(`Heinfinity English SectionErrorBoundary (${compName}) caught:`, {
      message: error?.message,
      stack: error?.stack,
      route,
      ...identity,
      componentName: compName,
    });

    logClientErrorToFirestore({
      message: error?.message || 'Section render error',
      stack: `${error?.stack || ''}\n${info?.componentStack || ''}`.trim(),
      route,
      userId: identity.userId,
      userEmail: identity.userEmail,
      userRole: identity.userRole,
      componentName: compName,
    }).catch(() => undefined);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="hq-card p-5 border border-[#C4342D]/30 bg-[#FFF8F6] dark:bg-[#23191B] space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#C4342D]/15 text-[#C4342D] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  This section could not load{this.props.title ? ` (${this.props.title})` : ''}
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] break-words">
                  {formatReadableErrorReason(this.state.errorMessage)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="hq-btn-ghost text-xs inline-flex items-center gap-1.5 border border-[#EFE5E3] dark:border-[#2E272B]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
