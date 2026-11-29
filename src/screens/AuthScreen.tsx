import { useState } from 'react';
import { BookOpen, LockKeyhole, Mail, RefreshCcw, Sun, Moon, Monitor, Sparkles, Eye, EyeOff } from 'lucide-react';
import { supabase } from '@/utils/sync/supabaseClient';
import { useTheme } from '@/hooks/useApp';

const THEME_MODES = [
  { mode: 'light' as const, label: 'الوضع الفاتح', icon: Sun },
  { mode: 'dark' as const, label: 'الوضع الداكن', icon: Moon },
  { mode: 'system' as const, label: 'حسب النظام', icon: Monitor },
];

interface AuthScreenProps {
  onAuthenticated: () => void;
  /** The on-device passage: use the app without an account, and without the network. */
  onContinueOffline: () => void;
  /**
   * Set when the screen is opened from inside the app (Settings → الحساب) instead of at
   * the launch gate: the passage out is then "back to the app", not "keep using it as a
   * guest" — the reader is already using it.
   */
  onClose?: () => void;
  /** Which half of the form to show first; the guest journey arrives wanting an account. */
  initialMode?: 'sign-in' | 'sign-up';
}

export function AuthScreen({ onAuthenticated, onContinueOffline, onClose, initialMode = 'sign-in' }: AuthScreenProps) {
  const { themeMode, changeTheme } = useTheme();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const resendConfirmation = async () => {
    if (!supabase || !email.trim()) {
      setError('أدخل البريد الإلكتروني أولاً ليتم إرسال رابط التأكيد مرة أخرى.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
      });

      if (resendError) throw resendError;
      setMessage('تم إرسال رابط التأكيد مرة أخرى. راجع بريدك الإلكتروني، وتأكد من مجلد الرسائل غير المرغوبة.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إرسال رابط التأكيد.');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) {
      setError('إعداد الاتصال السحابي غير مكتمل.');
      return;
    }

    if (mode === 'sign-up' && password.length < 8) {
      setError('كلمة المرور يجب أن تكون ٨ أحرف على الأقل.');
      return;
    }

    setBusy(true);
    setMessage('');
    setError('');
    try {
      if (mode === 'sign-up') {
        const { data, error: authError } = await supabase.auth.signUp({ email: email.trim(), password });
        if (authError) throw authError;
        if (data.user) localStorage.setItem(`zad-pending-signup:${data.user.id}`, 'true');
        if (data.session) {
          onAuthenticated();
        } else {
          setMessage('تم إنشاء الحساب. افحص بريدك الإلكتروني لتأكيده، ثم سجّل الدخول. إذا لم يظهر الرابط، أعد الإرسال من الزر أدناه.');
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
        onAuthenticated();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إتمام تسجيل الدخول.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="relative min-h-screen min-h-dvh bg-surface-light dark:bg-surface-dark px-4 py-10 flex items-center justify-center transition-colors duration-500 overflow-hidden" dir="rtl">
      {/* Background Decorative Ambient Radial Glows */}
      <div className="pointer-events-none absolute top-1/4 right-1/2 h-96 w-96 -translate-y-1/2 translate-x-1/2 rounded-full bg-primary-600/15 blur-3xl" />
      <div className="pointer-events-none absolute bottom-10 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-gold-400/10 blur-3xl" />

      {/* Main Glassmorphism Auth Container */}
      <section className="relative w-full max-w-sm sm:max-w-md lg:max-w-lg rounded-3xl border border-primary-200/60 bg-white/90 p-6 shadow-2xl backdrop-blur-xl dark:border-primary-800/80 dark:bg-primary-950/85 transition-all duration-300">
        {/* Theme mode only — one palette for everyone. */}
        <div className="mb-6 border-b border-primary-100 pb-4 dark:border-primary-900">
          <div
            role="group"
            aria-label="وضع الشاشة"
            className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-1"
          >
            {THEME_MODES.map(({ mode, label, icon: Icon }) => {
              const active = themeMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => void changeTheme(mode)}
                  title={label}
                  aria-label={label}
                  aria-pressed={active}
                  className={`flex min-h-11 min-w-11 items-center justify-center rounded-lg p-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                    active
                      ? 'bg-[var(--primary)] text-[var(--text-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary-dark)]'
                  }`}
                >
                  <Icon size={18} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>

        {/* Brand Logo & Header */}
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-linear-to-tr from-primary-700 to-primary-600 text-gold-300 shadow-lg shadow-primary-900/30">
          <BookOpen size={28} />
        </div>
        <h1 className="text-center text-2xl font-bold text-primary-900 dark:text-primary-50">قُرّة</h1>
        <p className="mt-1.5 text-center text-xs sm:text-sm text-primary-700/80 dark:text-primary-300 leading-relaxed">
          سجّل الدخول لمزامنة بياناتك وسورك وحفظك بأمان بين جميع أجهزتك.
        </p>

        {/* Auth Form */}
        <form onSubmit={submit} className="mt-6 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-primary-900 dark:text-primary-100">البريد الإلكتروني</span>
            <span className="flex items-center gap-2 rounded-xl border border-primary-200 bg-primary-50/50 px-3 transition-all focus-within:border-primary-500 focus-within:ring-2 focus-within:ring-primary-500/30 dark:border-primary-700/80 dark:bg-primary-900/40">
              <Mail size={17} className="text-primary-600 dark:text-gold-400 shrink-0" />
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full bg-transparent py-2.5 text-sm text-primary-900 outline-hidden placeholder:text-gray-400 dark:text-primary-50"
                placeholder="example@domain.com"
                dir="ltr"
              />
            </span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-primary-900 dark:text-primary-100">كلمة المرور</span>
            <span className="flex items-center gap-2 rounded-xl border border-primary-200 bg-primary-50/50 px-3 transition-all focus-within:border-primary-500 focus-within:ring-2 focus-within:ring-primary-500/30 dark:border-primary-700/80 dark:bg-primary-900/40">
              <LockKeyhole size={17} className="text-primary-600 dark:text-gold-400 shrink-0" />
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
                minLength={8}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full min-w-0 bg-transparent py-2.5 text-sm text-primary-900 outline-hidden placeholder:text-gray-400 dark:text-primary-50"
                placeholder="••••••••"
                dir="ltr"
              />
              <button
                type="button"
                data-compact-target
                onClick={() => setShowPassword((shown) => !shown)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                title={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-primary-600 transition hover:bg-primary-100 dark:text-gold-300 dark:hover:bg-primary-800"
              >
                {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </span>
            {mode === 'sign-up' && <span className="mt-1 block text-xs text-primary-600/70 dark:text-primary-300/70">٨ أحرف على الأقل</span>}
          </label>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-linear-to-r from-primary-700 to-primary-600 py-3 font-bold text-white shadow-lg shadow-primary-950/20 transition-all hover:from-primary-600 hover:to-primary-500 active:scale-[0.99] disabled:opacity-60 text-sm"
          >
            {busy ? (
              <span className="inline-flex items-center justify-center gap-2">
                <Sparkles size={16} className="animate-spin" /> جارٍ الاتصال...
              </span>
            ) : mode === 'sign-up' ? (
              'إنشاء حساب جديد'
            ) : (
              'تسجيل الدخول'
            )}
          </button>
        </form>

        {mode === 'sign-up' && email.trim() && (
          <button
            type="button"
            onClick={resendConfirmation}
            disabled={busy}
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-primary-200 bg-primary-50 px-4 py-2.5 text-xs font-semibold text-primary-800 transition hover:bg-primary-100 disabled:opacity-60 dark:border-primary-700 dark:bg-primary-900 dark:text-primary-200"
          >
            <RefreshCcw size={14} /> إعادة إرسال رابط التأكيد
          </button>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50/90 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
            {error}
          </p>
        )}

        {message && (
          <p role="status" className="mt-4 rounded-xl border border-primary-200 bg-primary-50/90 p-3 text-xs text-primary-800 dark:border-primary-800 dark:bg-primary-900/80 dark:text-primary-200">
            {message}
          </p>
        )}

        <div className="mt-5 flex items-center justify-center">
          <button
            type="button"
            onClick={() => {
              setMode((current) => (current === 'sign-in' ? 'sign-up' : 'sign-in'));
              setError('');
              setMessage('');
              if (mode === 'sign-in') setPassword('');
            }}
            className="group inline-flex items-center gap-1.5 rounded-full bg-primary-50/90 px-4 py-2 text-xs font-semibold text-primary-700 transition-all duration-200 hover:bg-primary-100 hover:scale-[1.02] active:scale-95 dark:bg-primary-900/50 dark:text-gold-300 dark:hover:bg-primary-800/60 border border-primary-200/70 dark:border-primary-700/60 shadow-2xs cursor-pointer"
          >
            <span className="font-semibold text-primary-800 dark:text-gold-200">{mode === 'sign-up' ? 'لديك حساب بالفعل؟' : 'مستخدم جديد؟'}</span>
            <span className="font-bold text-primary-900 dark:text-white transition-colors group-hover:text-primary-600 dark:group-hover:text-gold-200">
              {mode === 'sign-up' ? 'سجّل الدخول' : 'إنشاء حساب جديد'}
            </span>
          </button>
        </div>

        {/* The account is an extra, not the door: the app is offline-first, and
            signing in is the one thing here that needs the network. Anyone without
            it — or simply without wanting an account — walks straight in, and the
            choice is remembered so this gate does not return on every launch.
            Opened from Settings the reader is already inside the app, so the same
            button is the way back out instead of the way in. */}
        <div className="mt-6 border-t border-primary-100 pt-4 dark:border-primary-900">
          <button
            type="button"
            onClick={onClose ?? onContinueOffline}
            className="w-full rounded-xl border border-primary-200 bg-primary-50/60 py-2.5 text-xs font-semibold text-primary-800 transition hover:bg-primary-100 dark:border-primary-700 dark:bg-primary-900/50 dark:text-primary-200 dark:hover:bg-primary-900"
          >
            {onClose ? 'العودة إلى التطبيق' : 'المتابعة بدون حساب'}
          </button>
          <p className="mt-2 text-center text-[0.6875rem] leading-relaxed text-primary-700/70 dark:text-primary-300/70">
            خططك وقراءاتك تُحفظ على جهازك، وتُزامَن تلقائياً بعد تسجيل الدخول. إن تابعت بدون حساب بقيت على هذا الجهاز، مع إحصاء فتح التطبيق بمعرّف جهاز مجهول.
          </p>
        </div>
      </section>
    </main>
  );
}
