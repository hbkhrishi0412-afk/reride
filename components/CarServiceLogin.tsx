import React, { useEffect, useState } from 'react';
import { requestUsersTablePasswordReset } from '../services/passwordResetFromApi';
import { loginServiceProviderWithUsersTable } from '../services/serviceProviderLoginSupport';
import { setRememberMePreference } from '../utils/rememberMe';
import {
  saveRememberedCredentials,
  resolveRememberedCredentials,
} from '../utils/rememberedCredentials';
import { View as ViewEnum } from '../types';
import PasswordInput from './PasswordInput';

const SERVICE_PROVIDER_ROLE = 'service_provider';

interface CarServiceLoginProps {
  onNavigate: (view: ViewEnum) => void;
  onLoginSuccess: (provider: any) => void;
}

const CarServiceLogin: React.FC<CarServiceLoginProps> = ({ onNavigate, onLoginSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [workshops, setWorkshops] = useState('');
  const [skills, setSkills] = useState('');
  const [availability, setAvailability] = useState('weekdays');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState(false);
  const isDev = process.env.NODE_ENV === 'development';

  useEffect(() => {
    let cancelled = false;
    void resolveRememberedCredentials(SERVICE_PROVIDER_ROLE).then(remembered => {
      if (cancelled || !remembered) return;
      setEmail(remembered.email);
      setPassword(remembered.password);
      setRememberMe(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      const requestedMode = sessionStorage.getItem('reride_car_service_auth_mode');
      if (requestedMode === 'signup' || requestedMode === 'login') {
        setMode(requestedMode);
      }
      sessionStorage.removeItem('reride_car_service_auth_mode');
    } catch {
      /* ignore */
    }
  }, []);

  const persistRememberedCredentials = () => {
    saveRememberedCredentials(SERVICE_PROVIDER_ROLE, email, password, rememberMe);
  };

  const handleMockLogin = () => {
    // Quick dev-only path to view the dashboard without hitting auth
    const mockProvider = {
      name: name || 'Mock Provider',
      email: email || 'mock-provider@example.com',
      phone: phone || '0000000000',
      city: city || 'Mock City',
      workshops: workshops
        ? workshops
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
        : [],
      skills: skills
        ? skills
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
        : [],
      availability,
    };
    onLoginSuccess(mockProvider);
    onNavigate(ViewEnum.CAR_SERVICE_DASHBOARD);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetMessage(null);
    setLoading(true);
    try {
      const sp = await loginServiceProviderWithUsersTable(email, password);
      if (!sp.ok) {
        throw new Error(sp.message);
      }
      persistRememberedCredentials();
      setRememberMePreference(rememberMe);
      onLoginSuccess(sp.provider);
      onNavigate(ViewEnum.CAR_SERVICE_DASHBOARD);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetMessage(null);
    setLoading(true);
    try {
      if (!name || !phone || !city) {
        setError('Name, phone, and city are required');
        setLoading(false);
        return;
      }

      if (!email || !password) {
        setError('Email and password are required');
        setLoading(false);
        return;
      }

      const workshopList = workshops
        ? workshops
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
        : [];
      const skillList = skills
        ? skills
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
        : [];

      // Prefer server-side registration: Supabase client signUp often fails with
      // "Database error saving new user" when auth DB triggers conflict with public.users.
      const { publicApiFetch } = await import('../utils/apiFetch');
      const registerResp = await publicApiFetch('/api/service-providers/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          phone,
          city,
          workshops: workshopList,
          skills: skillList,
          availability,
        }),
      });

      if (registerResp.status === 404) {
        throw new Error(
          'Registration endpoint is not available yet. Please refresh after deployment or contact support.'
        );
      }

      if (!registerResp.ok) {
        const data = await registerResp.json().catch(() => ({}));
        throw new Error(data.error || 'Registration failed');
      }

      const sp = await loginServiceProviderWithUsersTable(email, password);
      if (!sp.ok) {
        throw new Error(
          sp.message ||
            'Account was created but sign-in failed. Try logging in with the same email and password.'
        );
      }
      persistRememberedCredentials();
      setRememberMePreference(true);
      onLoginSuccess(sp.provider);
      onNavigate(ViewEnum.CAR_SERVICE_DASHBOARD);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Signup failed';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-gray-100 bg-white p-6 shadow-lg">
        <div className="mb-2 flex items-center justify-between">
          <h1 className="text-2xl font-bold text-gray-900">
            {mode === 'login' ? 'Car Service Login' : 'Create Provider Account'}
          </h1>
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'signup' : 'login');
              setError(null);
              setResetMessage(null);
            }}
            className="text-sm text-blue-600 hover:underline"
          >
            {mode === 'login' ? 'Create account' : 'Have an account? Login'}
          </button>
        </div>
        <p className="mb-4 text-sm text-gray-600">For service providers only.</p>
        {isDev && (
          <p className="mb-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
            Test login (run{' '}
            <code className="rounded bg-white px-1">npm run seed:test-provider</code> once with
            service role in <code className="rounded bg-white px-1">.env</code>):{' '}
            <span className="font-medium">provider@test.com</span> /{' '}
            <span className="font-medium">password123</span>
          </p>
        )}
        <form className="space-y-3" onSubmit={mode === 'login' ? handleLogin : handleSignup}>
          {mode === 'signup' && (
            <>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">Phone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  required
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={e => setCity(e.target.value)}
                  required
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-semibold text-gray-700">
                    Workshops (comma separated)
                  </label>
                  <input
                    type="text"
                    value={workshops}
                    onChange={e => setWorkshops(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-semibold text-gray-700">
                    Skills (comma separated)
                  </label>
                  <input
                    type="text"
                    value={skills}
                    onChange={e => setSkills(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  Availability
                </label>
                <input
                  type="text"
                  value={availability}
                  onChange={e => setAvailability(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="weekdays / weekends / custom"
                />
              </div>
            </>
          )}
          <div>
            <label className="mb-1 block text-sm font-semibold text-gray-700">Email</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              className="w-full rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-semibold text-gray-700">Password</label>
            <PasswordInput
              id="car-service-password"
              name="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              showLabel={false}
              className="w-full rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          {mode === 'login' && (
            <div className="flex items-center justify-between">
              <label className="flex cursor-pointer select-none items-center gap-2">
                <input
                  id="car-service-remember-me"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={e => setRememberMe(e.target.checked)}
                  className="shrink-0"
                />
                <span className="text-sm leading-none text-gray-700">Remember me</span>
              </label>
              <button
                type="button"
                onClick={async () => {
                  setError(null);
                  setResetMessage(null);
                  if (!email) {
                    setError('Enter your email to reset password.');
                    return;
                  }
                  try {
                    const result = await requestUsersTablePasswordReset(email);
                    if (!result.success) {
                      throw new Error(result.reason || 'Failed to send reset email');
                    }
                    setResetMessage(
                      'If an account exists, we sent a link to your email. Check your inbox to set a new password.'
                    );
                  } catch (err) {
                    const message =
                      err instanceof Error ? err.message : 'Failed to send reset email';
                    setError(message);
                  }
                }}
                className="text-sm text-blue-600 hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}
          {mode === 'signup' && (
            <span className="block text-sm text-gray-500">For service providers only.</span>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          {resetMessage && <p className="text-sm text-green-600">{resetMessage}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-blue-600 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {loading
              ? mode === 'login'
                ? 'Signing in...'
                : 'Creating account...'
              : mode === 'login'
                ? 'Login'
                : 'Create account'}
          </button>
          {isDev && (
            <button
              type="button"
              onClick={handleMockLogin}
              className="w-full rounded-lg border border-gray-300 py-2.5 font-semibold text-gray-700 hover:bg-gray-50"
            >
              Use mock login (dev)
            </button>
          )}
        </form>
        <button
          onClick={() => onNavigate(ViewEnum.CAR_SERVICES)}
          className="mt-4 w-full text-center text-sm text-blue-600 hover:underline"
        >
          Back to Car Services
        </button>
      </div>
    </div>
  );
};

export default CarServiceLogin;
