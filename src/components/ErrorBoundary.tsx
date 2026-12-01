import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'حدث خطأ غير متوقع' };
  }

  componentDidCatch(error: Error) {
    console.error('App error:', error);
  }

  render() {
    if (this.state.hasError) {
      // A lazy chunk that was never opened online is the one failure a reader can
      // actually fix: the Quran/hadith payloads are cached on first use, not at
      // install time (that decision keeps the install small). Say that plainly
      // instead of showing a raw "Failed to fetch dynamically imported module".
      const chunkNotFound = /dynamically imported module|ChunkLoadError|importing a module script failed/i.test(
        this.state.message,
      );
      const needsFirstOpen = chunkNotFound || (typeof navigator !== 'undefined' && navigator.onLine === false);

      return (
        <div className="min-h-screen bg-surface-light dark:bg-surface-dark flex items-center justify-center p-6" dir="rtl">
          <div className="max-w-sm w-full text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-error-100 dark:bg-error-900/30 flex items-center justify-center">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-error-500">
                <path d="M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              </svg>
            </div>
            <h1 className="text-xl font-bold text-primary-800 dark:text-primary-100 mb-2">
              {needsFirstOpen ? 'هذا المحتوى غير محفوظ على جهازك بعد' : 'حدث خطأ'}
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              {needsFirstOpen
                ? 'اتصل بالإنترنت وافتح المصحف أو الأحاديث مرة واحدة؛ بعدها تعمل بدون اتصال. أعد المحاولة عند عودة الاتصال.'
                : this.state.message}
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="px-6 py-2.5 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-smooth"
            >
              إعادة المحاولة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
