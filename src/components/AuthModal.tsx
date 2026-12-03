import React, { useEffect, useState } from 'react';
import { LogIn, UserPlus, X } from 'lucide-react';
import { gorsFetch, setLocalAuthToken } from '../lib/apiClient';

export interface AuthUserDTO {
  uid: string;
  email: string;
  displayName: string;
  provider?: string;
}

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUserDTO) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Email address is required.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'signup' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/signin';
      const payload =
        mode === 'signup'
          ? { email: trimmedEmail, password, displayName: displayName.trim() }
          : { email: trimmedEmail, password };

      const res = await gorsFetch<{ user: AuthUserDTO; token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setLocalAuthToken(res.token);
      onAuthenticated(res.user);
      setPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#14181F] p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="auth-modal-title"
              className="font-display text-xl font-semibold text-[#F1F3F5]"
            >
              {mode === 'signin' ? 'Sign in to GORS' : 'Create personal account'}
            </h2>
            <p className="mt-1 text-xs text-[#939BA6]">
              Saved locally in your personal SQLite database for playlists, history, and settings.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#939BA6] hover:bg-white/[0.06] hover:text-[#F1F3F5]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0B0D10] p-1 border border-white/[0.07]">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
            }}
            className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
              mode === 'signin'
                ? 'bg-[#1B2029] text-[#F1F3F5]'
                : 'text-[#939BA6] hover:text-[#F1F3F5]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
              mode === 'signup'
                ? 'bg-[#1B2029] text-[#F1F3F5]'
                : 'text-[#939BA6] hover:text-[#F1F3F5]'
            }`}
          >
            Sign Up
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {mode === 'signup' && (
            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-[#F1F3F5]">Display Name</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                autoComplete="name"
                className="w-full rounded-lg border border-white/10 bg-[#0B0D10] px-3 py-2 text-sm text-[#F1F3F5] placeholder:text-[#939BA6]/60 focus:border-white/25 focus:outline-none"
              />
            </label>
          )}

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-[#F1F3F5]">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@university.edu"
              autoComplete="email"
              required
              className="w-full rounded-lg border border-white/10 bg-[#0B0D10] px-3 py-2 text-sm text-[#F1F3F5] placeholder:text-[#939BA6]/60 focus:border-white/25 focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-[#F1F3F5]">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              className="w-full rounded-lg border border-white/10 bg-[#0B0D10] px-3 py-2 text-sm text-[#F1F3F5] placeholder:text-[#939BA6]/60 focus:border-white/25 focus:outline-none"
            />
          </label>

          {mode === 'signup' && (
            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-[#F1F3F5]">Confirm Password</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
                autoComplete="new-password"
                required
                className="w-full rounded-lg border border-white/10 bg-[#0B0D10] px-3 py-2 text-sm text-[#F1F3F5] placeholder:text-[#939BA6]/60 focus:border-white/25 focus:outline-none"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold text-[#0B0D10] transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--gors-accent)' }}
          >
            {mode === 'signin' ? (
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {submitting
                ? mode === 'signin'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'signin'
                ? 'Sign In'
                : 'Create Account'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
