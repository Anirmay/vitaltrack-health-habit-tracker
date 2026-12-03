import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Sparkles, Mail, Lock, User, ArrowRight, Smartphone } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, buildApiUrl, bumpAuthEpoch, isNativeCapacitor } from '../utils/api';
import type { UserProfile } from '../types';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';

type AuthMode = 'login' | 'register' | 'forgot';

export function AuthPage() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);

  const { setUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    apiRequest<{ google: boolean; smtp: boolean }>('/api/auth/providers')
      .then((res) => setGoogleEnabled(res.google))
      .catch(() => {});

    const err = searchParams.get('error');
    if (err) {
      showToast(`Sign-in error: ${err.replace(/_/g, ' ')}`, 'error');
    }
  }, [searchParams, showToast]);

  const detectedTz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      : 'UTC';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setForgotMessage(null);
    try {
      if (mode === 'login') {
        const res = await apiRequest<{ user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        bumpAuthEpoch();
        setUser(res.user);
        showToast(`Welcome back, ${res.user.fullName.split(' ')[0]}!`, 'success');
        navigate('/');
      } else if (mode === 'register') {
        const res = await apiRequest<{ user: UserProfile }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            fullName,
            email,
            password,
            timezone: detectedTz,
          }),
        });
        bumpAuthEpoch();
        setUser(res.user);
        showToast('Account created! Let’s build your daily streaks.', 'success');
        navigate('/');
      } else {
        const res = await apiRequest<{ message: string; smtpConfigured: boolean }>(
          '/api/auth/forgot-password',
          {
            method: 'POST',
            body: JSON.stringify({ email }),
          },
        );
        setForgotMessage(
          res.smtpConfigured
            ? res.message
            : `${res.message} (Note: SMTP email is not configured on this server; contact your administrator or configure SMTP env vars to send reset emails.)`,
        );
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = () => {
    window.location.href = buildApiUrl(
      `/api/auth/google/start?tz=${encodeURIComponent(detectedTz)}`,
    );
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10 bg-slate-50 dark:bg-[#070a10] relative overflow-hidden">
      <div className="pointer-events-none absolute -top-40 -left-40 h-96 w-96 rounded-full bg-violet-600/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-indigo-600/15 blur-3xl" />

      <div className="w-full max-w-md space-y-6 relative z-10">
        <div className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-white shadow-xl shadow-violet-600/30">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            VitalTrack
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Personal Meal, Protein & Exercise Habit OS
          </p>
        </div>

        <Card className="p-6 sm:p-7 space-y-5">
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-[#131926] p-1">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`rounded-lg py-2 text-xs font-semibold transition-all ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#0d111a] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`rounded-lg py-2 text-xs font-semibold transition-all ${
                  mode === 'register'
                    ? 'bg-white dark:bg-[#0d111a] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {mode === 'forgot' && (
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Reset your password
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your registered email address to receive a password reset link.
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div className="relative">
                <Input
                  label="Full Name"
                  placeholder="Alex Rivera"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  minLength={2}
                />
                <User className="h-4 w-4 text-slate-400 absolute right-3.5 top-9 pointer-events-none" />
              </div>
            )}

            <div className="relative">
              <Input
                label="Email / Gmail Address"
                type="email"
                placeholder="you@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Mail className="h-4 w-4 text-slate-400 absolute right-3.5 top-9 pointer-events-none" />
            </div>

            {mode !== 'forgot' && (
              <div className="relative">
                <Input
                  label="Password"
                  type="password"
                  placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={mode === 'register' ? 8 : 1}
                />
                <Lock className="h-4 w-4 text-slate-400 absolute right-3.5 top-9 pointer-events-none" />
              </div>
            )}

            {mode === 'login' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setForgotMessage(null);
                  }}
                  className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            )}

            {forgotMessage && (
              <div className="rounded-xl bg-violet-500/10 border border-violet-500/30 p-3 text-xs text-violet-700 dark:text-violet-300">
                {forgotMessage}
              </div>
            )}

            <Button type="submit" className="w-full" size="lg" loading={submitting}>
              <span>
                {mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Private Account'
                    : 'Send Reset Link'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => setMode('login')}
              className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Back to Log In
            </button>
          )}

          {googleEnabled && mode !== 'forgot' && (
            <>
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="mx-3 text-[11px] uppercase tracking-wider text-slate-400">
                  Or continue with
                </span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleGoogleSignIn}
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.2-.9 2.3-2 3l3.2 2.5c1.9-1.7 3-4.3 3-7.3 0-.7-.1-1.4-.2-2.1H12z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 .9-3.4.9-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6C4.8 19.8 8.1 22 12 22z"
                  />
                  <path
                    fill="#4A90E2"
                    d="M6.4 13.9c-.2-.6-.3-1.2-.3-1.9s.1-1.3.3-1.9V7.5H3.1C2.4 8.9 2 10.4 2 12s.4 3.1 1.1 4.5l3.3-2.6z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M12 6c1.5 0 2.8.5 3.8 1.5l2.8-2.8C17 3.1 14.7 2 12 2 8.1 2 4.8 4.2 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6z"
                  />
                </svg>
                <span>Continue with Google</span>
              </Button>
            </>
          )}
        </Card>

        {!isNativeCapacitor() && (
          <div className="text-center">
            <a
              href={buildApiUrl('/api/downloads/android-apk')}
              className="inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-violet-500 dark:hover:text-violet-400 transition-colors"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Download Signed Android App (.apk)</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
