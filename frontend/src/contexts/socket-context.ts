import { createContext } from 'react';
import { socket } from '../lib/socket';

export interface SocketContextType {
  connected: boolean;
  socket: typeof socket;
}

export const SocketContext = createContext<SocketContextType | null>(null);
