import { MIN_PASSWORD_LENGTH, passwordStrength } from '../lib/account-rules';

/**
 * Live password strength meter — colored bar + label that update as the user
 * types. Hidden until the user starts typing so it never clutters empty forms.
 */
export function PasswordStrengthMeter({ password }: { password: string }) {
  if (!password) return null;

  const strength = passwordStrength(password);
  const tooShort = password.length < MIN_PASSWORD_LENGTH;

  return (
    <div className="mt-2" aria-live="polite">
      <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${strength.barClass}`}
          style={{ width: `${Math.max(strength.percent, 8)}%` }}
        />
      </div>
      <div className="flex items-center justify-between mt-1">
        <span className={`text-xs font-semibold ${strength.textClass}`}>
          {strength.label}
        </span>
        {tooShort && (
          <span className="text-xs text-slate-400">
            {MIN_PASSWORD_LENGTH - password.length} more character
            {MIN_PASSWORD_LENGTH - password.length === 1 ? '' : 's'} needed
          </span>
        )}
      </div>
    </div>
  );
}
