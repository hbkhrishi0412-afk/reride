import React, { useState } from 'react';
import { View, User } from './types';
import { login } from './services/userService';
import PasswordInput from './components/PasswordInput';
import AuthLayout from './components/AuthLayout';
import { ErrorCode } from './utils/errorUtils';

interface AdminLoginProps {
  onLogin: (user: User) => void;
  onNavigate: (view: View) => void;
}

function adminLoginErrorMessage(code?: number, reason?: string): string {
  if (code === ErrorCode.AUTH_INVALID_CREDENTIALS) {
    return 'Invalid email or password. Please check your credentials and try again.';
  }
  if (code === ErrorCode.AUTH_INSUFFICIENT_PERMISSIONS) {
    return 'This account does not have admin privileges.';
  }
  return reason || 'Failed to authenticate.';
}

const AdminLogin: React.FC<AdminLoginProps> = ({ onLogin, onNavigate }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    if (!email || !password) {
      setError('Please enter both email and password.');
      setIsLoading(false);
      return;
    }

    try {
      const result = await login({ email, password, role: 'admin' });

      if (result.success && result.user) {
        onLogin(result.user);
      } else {
        setError(
          adminLoginErrorMessage(result.code, result.reason || 'Invalid admin credentials.')
        );
      }
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? Number((err as { code?: unknown }).code)
          : undefined;
      const reason = err instanceof Error ? err.message : undefined;
      setError(adminLoginErrorMessage(Number.isFinite(code) ? code : undefined, reason));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Admin Panel Login"
      subtitle="Secure access to administrative controls"
      backgroundClass="bg-gradient-to-br from-slate-50 via-white to-red-50"
      iconGradientFrom="from-red-500"
      iconGradientTo="to-orange-600"
    >
      <form className="space-y-6" onSubmit={handleSubmit}>
        <div className="space-y-4">
          <div>
            <label
              htmlFor="email-address"
              className="mb-2 block text-sm font-semibold text-gray-700"
            >
              Email Address
            </label>
            <input
              id="email-address"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="w-full rounded-xl border border-gray-200 bg-white/50 px-4 py-3 backdrop-blur-sm transition-all duration-300 focus:border-transparent focus:outline-2 focus:outline-offset-2 focus:outline-red-500 focus:ring-2 focus:ring-red-500"
              placeholder="Enter your email address"
              value={email}
              onChange={e => setEmail(e.target.value)}
              aria-label="Email address"
            />
          </div>
          <div>
            <label htmlFor="password" className="mb-2 block text-sm font-semibold text-gray-700">
              Password
            </label>
            <PasswordInput
              id="password"
              name="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-xl border border-gray-200 bg-white/50 px-4 py-3 backdrop-blur-sm transition-all duration-300 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-red-500"
              autoComplete="current-password"
              required
              showLabel={false}
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate(View.FORGOT_PASSWORD)}
              className="text-sm font-medium text-red-600 transition-colors duration-300 hover:text-orange-600"
            >
              Forgot your password?
            </button>
          </div>
        </div>

        {error && (
          <p
            className="rounded-xl bg-red-50 p-3 text-center text-sm text-red-500"
            role="alert"
            aria-live="polite"
          >
            {error}
          </p>
        )}

        <div>
          <button
            type="submit"
            disabled={isLoading}
            className="group relative flex w-full transform justify-center rounded-xl border border-transparent bg-gradient-to-r from-red-600 to-orange-600 px-4 py-3 text-sm font-bold text-white transition-all duration-300 hover:scale-105 hover:from-red-700 hover:to-orange-700 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading ? (
              <div className="flex items-center gap-2">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                <span>Signing in...</span>
              </div>
            ) : (
              <span>Sign in as Admin</span>
            )}
          </button>
        </div>
      </form>

      <div className="text-center">
        <button
          onClick={() => onNavigate(View.USED_CARS)}
          className="mx-auto flex items-center gap-2 font-medium text-gray-600 transition-colors duration-300 hover:text-gray-800"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M10 19l-7-7m0 0l7-7m-7 7h18"
            />
          </svg>
          Or go back to Listings
        </button>
      </div>
    </AuthLayout>
  );
};

export default AdminLogin;
