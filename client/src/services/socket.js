import { io } from 'socket.io-client';

let sharedSocket = null;

/**
 * Returns a singleton Socket.IO client connected to the current origin
 * (or Vite-proxied backend in development).
 */
export function getSocket() {
  if (!sharedSocket) {
    const serverUrl = import.meta.env.VITE_SERVER_URL || undefined;
    sharedSocket = io(serverUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    });
  }
  return sharedSocket;
}
