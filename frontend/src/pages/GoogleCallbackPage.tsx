import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { UtensilsCrossed, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';

/**
 * Landing route for the Google OAuth 2.0 authorization-code flow.
 * Google redirects here with ?code=...&state=... (or ?error=... if the
 * user cancelled). We verify the CSRF state, then hand the code to the
 * backend, which exchanges it for tokens using the client secret.
 */
export function GoogleCallbackPage() {
  const [searchParams] = useSearchParams();
  const { googleLogin } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const handle = async () => {
      const oauthError = searchParams.get('error');
      const code = searchParams.get('code');
      const state = searchParams.get('state');
      const expectedState = sessionStorage.getItem('google_oauth_state');
      sessionStorage.removeItem('google_oauth_state');

      if (oauthError) {
        setError('Google sign-in was cancelled or failed. Please try again.');
        return;
      }
      if (!code) {
        setError('Google did not return an authorization code. Please try again.');
        return;
      }
      if (!state || !expectedState || state !== expectedState) {
        setError('Sign-in session could not be verified. Please start again from the login page.');
        return;
      }

      try {
        const redirectUri = `${window.location.origin}/auth/google/callback`;
        const result = await googleLogin(code, redirectUri);
        if (result.isNewUser || !result.profileComplete) {
          toast.success('Welcome! One last step — confirm your roll number.');
          navigate('/complete-profile', { replace: true });
        } else {
          toast.success('Welcome back!');
          navigate('/', { replace: true });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed');
      }
    };

    void handle();
  }, [searchParams, googleLogin, navigate]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex flex-col">
      <header className="py-4 px-6">
        <div className="max-w-md mx-auto flex items-center gap-2">
          <div className="h-9 w-9 bg-indigo-600 rounded-lg flex items-center justify-center">
            <UtensilsCrossed className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-white font-bold text-lg leading-none">SmartCanteen</h1>
            <p className="text-slate-400 text-[10px] tracking-widest uppercase">Campus Dining System</p>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-start justify-center px-4 pt-16 pb-12">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6 text-center">
          {error ? (
            <>
              <div className="mx-auto h-12 w-12 bg-red-50 rounded-full flex items-center justify-center mb-4">
                <AlertCircle className="h-6 w-6 text-red-500" />
              </div>
              <h2 className="text-lg font-bold text-slate-900 mb-2">Sign-in failed</h2>
              <p className="text-sm text-slate-500 mb-5">{error}</p>
              <Link
                to="/login"
                className="inline-flex w-full items-center justify-center py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Back to sign in
              </Link>
            </>
          ) : (
            <>
              <span className="mx-auto mb-4 block h-6 w-6 border-2 border-indigo-300 border-t-indigo-600 rounded-full animate-spin" />
              <h2 className="text-lg font-bold text-slate-900 mb-1">Completing Google sign-in…</h2>
              <p className="text-sm text-slate-500">Verifying your @matrusri.edu.in account.</p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
