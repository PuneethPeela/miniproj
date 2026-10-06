import { createContext } from 'react';
import type { User } from '../types';

export interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (
    name: string,
    email: string,
    password: string,
    role: string,
    rollNumber: string
  ) => Promise<void>;
  googleLogin: (
    code: string,
    redirectUri: string
  ) => Promise<{ profileComplete: boolean; isNewUser: boolean }>;
  completeProfile: (rollNumber: string) => Promise<void>;
  logout: () => void;
  loadProfile: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | null>(null);
