import { io } from 'socket.io-client';
const defaultSocketUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001';
const rawSocketUrl = import.meta.env.VITE_SOCKET_URL || import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE || defaultSocketUrl;
const API_URL = String(rawSocketUrl).replace(/\/api\/?$/, '').replace(/\/$/, '');

export function createFriendsSocket(token) {
  return io(API_URL + '/friends', { auth: { token } });
}

export function createSocket(token) {
  const socket = io(API_URL, {
    auth: { token },
  });
  return socket;
}
