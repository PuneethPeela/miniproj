import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UtensilsCrossed, Lock, User, ChefHat, Eye, EyeOff, Shield } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';
import { isCollegeEmail } from '../lib/account-rules';

type Tab = 'student' | 'staff' | 'manager';

export function LoginPage() {
  const [tab, setTab] = useState<Tab>('student');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleGoogleSignIn = () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) {
      toast.error(
        'Google Sign-In is not configured. Set VITE_GOOGLE_CLIENT_ID and rebuild the frontend.'
      );
      return;
    }

    // Random state value guards against CSRF / code injection on the callback
    const state = crypto.randomUUID();
    sessionStorage.setItem('google_oauth_state', state);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${window.location.origin}/auth/google/callback`,
      response_type: 'code',
      scope: 'openid email profile',
      hd: 'matrusri.edu.in',
      state,
      prompt: 'select_account',
    });

    window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const credentials = tab === 'manager' ? { field: email, extra: pin } : { field: email, extra: password };
    if (!credentials.field || !credentials.extra) {
      toast.error('Please fill in all fields');
      return;
    }
    if (tab === 'student' && !isCollegeEmail(email)) {
      toast.error('Only @matrusri.edu.in college emails can sign in');
      return;
    }
    setLoading(true);
    try {
      await login(email, tab === 'manager' ? pin : password);
      toast.success('Welcome back!');
      navigate(tab === 'student' ? '/' : '/kitchen');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid credentials');
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = async (email: string, role: string) => {
    setLoading(true);
    try {
      await login(email, 'password');
      toast.success(`Signed in as ${role}`);
      navigate(role === 'STUDENT' ? '/' : '/kitchen');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex flex-col">
      {/* Header */}
      <header className="py-4 px-6">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 bg-indigo-600 rounded-lg flex items-center justify-center">
              <UtensilsCrossed className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-white font-bold text-lg leading-none">SmartCanteen</h1>
              <p className="text-slate-400 text-[10px] tracking-widest uppercase">Campus Dining System</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 bg-green-400 rounded-full animate-pulse" />
            <span className="text-green-400 text-xs font-medium">Server Live</span>
          </div>
        </div>
      </header>

      {/* Main Card */}
      <main className="flex-1 flex items-start justify-center px-4 pt-8 pb-12">
        <div className="w-full max-w-md">
          {/* Google Sign-In card — Student tab only (Google accounts provision STUDENT roles) */}
          {tab === 'student' && (
          <div className="bg-white rounded-2xl shadow-xl p-6 mb-4">
            <h2 className="text-xl font-bold text-slate-900 mb-1">Welcome back</h2>
            <p className="text-sm text-slate-500 mb-5">Sign in to access your canteen account</p>

            <div className="relative my-5 first:mt-0">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-3 text-slate-400">or sign in with Google</span>
              </div>
            </div>

            {/* Google Sign-In (OAuth 2.0 redirect flow) */}
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="w-full flex items-center justify-center gap-3 py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              Continue with Google
            </button>
            <p className="text-xs text-slate-400 text-center mt-2">
              Use your @matrusri.edu.in Google account
            </p>

            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-3 text-slate-400">or sign in with email</span>
              </div>
            </div>

            <Link
              to="/register"
              className="w-full flex items-center justify-center gap-2 py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Create a new account
            </Link>
          </div>
          )}

          {/* Email/Password Login Card */}
          <div className="bg-white rounded-2xl shadow-xl">
            {/* Tab Bar */}
            <div className="flex border-b border-slate-200 rounded-t-2xl">
              <button
                onClick={() => { setTab('student'); setEmail('cse24733206@matrusri.edu.in'); setPassword(''); setPin(''); }}
                className={`flex-1 flex items-center justify-center gap-2 py-3.5 text-sm font-semibold transition-colors ${
                  tab === 'student'
                    ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/50'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <User className="h-4 w-4" />
                Student
              </button>
              <button
                onClick={() => { setTab('staff'); setEmail('staff@matrusri.edu.in'); setPassword(''); setPin(''); }}
                className={`flex-1 flex items-center justify-center gap-2 py-3.5 text-sm font-semibold transition-colors ${
                  tab === 'staff'
                    ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/50'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <ChefHat className="h-4 w-4" />
                Staff
              </button>
              <button
                onClick={() => { setTab('manager'); setEmail('kitchen@college.edu'); setPassword(''); setPin(''); }}
                className={`flex-1 flex items-center justify-center gap-2 py-3.5 text-sm font-semibold transition-colors ${
                  tab === 'manager'
                    ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/50'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Shield className="h-4 w-4" />
                Manager
              </button>
            </div>

            {/* Quick Login Profiles */}
            <div className="px-6 pt-5 pb-3">
              <p className="text-xs font-semibold text-slate-400 tracking-wider uppercase mb-3">
                {tab === 'student' ? 'Quick Access — Demo Profiles' : tab === 'manager' ? 'Quick Access — Manager Accounts' : 'Quick Access — Staff Accounts'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {tab === 'student' && (
                  <>
                    <QuickProfile
                      name="Puneeth Peela"
                      dept="CSE — 206"
                      role="STUDENT"
                      onClick={() => quickLogin('cse24733206@matrusri.edu.in', 'STUDENT')}
                      disabled={loading}
                    />
                    <QuickProfile
                      name="Vinay Krishna"
                      dept="CSE — 234"
                      role="STUDENT"
                      onClick={() => quickLogin('cse24733234@matrusri.edu.in', 'STUDENT')}
                      disabled={loading}
                    />
                  </>
                )}
                {tab === 'staff' && (
                  <>
                    <QuickProfile
                      name="Kitchen Staff"
                      dept="Canteen Operations"
                      role="STAFF"
                      onClick={() => quickLogin('staff@matrusri.edu.in', 'KITCHEN_STAFF')}
                      disabled={loading}
                    />
                    <QuickProfile
                      name="Chef Account"
                      dept="Kitchen Station #1"
                      role="STAFF"
                      onClick={() => quickLogin('staff@matrusri.edu.in', 'KITCHEN_STAFF')}
                      disabled={loading}
                    />
                  </>
                )}
                {tab === 'manager' && (
                  <>
                    <QuickProfile
                      name="Canteen Manager"
                      dept="Administration"
                      role="MANAGER"
                      onClick={() => quickLogin('manager@matrusri.edu.in', 'MANAGER')}
                      disabled={loading}
                    />
                    <QuickProfile
                      name="Dr. Professor"
                      dept="Faculty"
                      role="PROFESSOR"
                      onClick={() => quickLogin('prof@matrusri.edu.in', 'PROFESSOR')}
                      disabled={loading}
                    />
                  </>
                )}
              </div>
            </div>

            {/* Login Form */}
            <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  {tab === 'student' ? 'Email Address' : tab === 'manager' ? 'Manager Email' : 'Staff Email or Official ID'}
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-slate-50"
                    placeholder="you@matrusri.edu.in"
                  />
                </div>
              </div>

              {tab === 'manager' ? (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Security PIN
                  </label>
                  <div className="relative">
                    <Shield className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type={showPin ? 'text' : 'password'}
                      required
                      value={pin}
                      onChange={(e) => setPin(e.target.value)}
                      className="w-full pl-10 pr-10 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-slate-50"
                      placeholder="Enter your security PIN"
                      maxLength={6}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin(!showPin)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-10 pr-10 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-slate-50"
                      placeholder="Enter your password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between">
                <Link to="/forgot-password" className="text-xs text-indigo-600 hover:underline font-medium">
                  Forgot password?
                </Link>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 transition-all disabled:opacity-50 shadow-lg shadow-indigo-600/25"
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Signing in...
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    {tab === 'student' ? 'Enter Student Workspace' : tab === 'manager' ? 'Access Manager Dashboard' : 'Authorize & Enter Kitchen'}
                    →
                  </span>
                )}
              </button>

              <p className="text-center text-xs text-slate-400">
                Demo accounts sign in with the password <strong className="font-semibold text-slate-500">password</strong>
              </p>
            </form>

            {/* Footer */}
            <div className="px-6 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
              <span className="flex items-center gap-1">
                <Lock className="h-3 w-3" /> Secure Campus Network
              </span>
              <Link to="/register" className="text-indigo-600 font-medium hover:underline">
                Create Account →
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function QuickProfile({
  name,
  dept,
  role,
  onClick,
  disabled,
}: {
  name: string;
  dept: string;
  role: string;
  onClick: () => void;
  disabled: boolean;
}) {
  const roleColors: Record<string, string> = {
    STUDENT: 'bg-indigo-100 text-indigo-700',
    STAFF: 'bg-amber-100 text-amber-700',
    MANAGER: 'bg-purple-100 text-purple-700',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="text-left p-3 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50 transition-all disabled:opacity-50 group"
    >
      <div className="flex items-center gap-2 mb-1.5">
        <div className="h-8 w-8 bg-slate-100 group-hover:bg-indigo-100 rounded-lg flex items-center justify-center text-sm font-bold text-slate-500 group-hover:text-indigo-600 transition-colors">
          {name.charAt(0)}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-slate-900 truncate">{name}</p>
          <span className={`inline-block px-1.5 py-0.5 text-[10px] font-bold rounded ${roleColors[role] || 'bg-slate-100 text-slate-600'}`}>
            {role}
          </span>
        </div>
      </div>
      <p className="text-xs text-slate-500 truncate">{dept}</p>
    </button>
  );
}
