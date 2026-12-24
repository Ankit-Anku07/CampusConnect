import { io } from "socket.io-client";

let socket = null;
let tokenGetter = async () => null;

/** Registered once from App so every (re)connect can fetch a fresh Clerk token. */
export function setSocketTokenGetter(getToken) {
  tokenGetter = getToken;
}

function backendUrl() {
  return (import.meta.env.VITE_API_URL || "http://localhost:5000/api").replace(/\/api\/?$/, "");
}

/**
 * Returns the shared socket, creating it on first use.
 *
 * BUG FIX: the socket used to be created only after an async getToken() in
 * Layout, while child components (NotificationBell, ChatPage) attached their
 * listeners on mount — before the socket existed — so getSocket() returned
 * null and real-time updates silently never worked until a remount.
 * Creating the socket synchronously lets listeners attach immediately;
 * socket.io buffers emits until the connection is up.
 *
 * BUG FIX: the token was captured once at connect time. Clerk session tokens
 * expire after ~60s, so every automatic reconnect re-sent an expired token.
 * `auth` is now a callback that fetches a fresh token per attempt.
 */
export function getSocket() {
  if (!socket) {
    socket = io(backendUrl(), {
      auth: async (cb) => {
        let token = null;
        try {
          token = await tokenGetter();
        } catch {
          // fall through with no token; server will reject
        }
        cb({ token: token ? `Bearer ${token}` : undefined });
      },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });

    socket.on("connect_error", (err) => {
      console.warn("Socket connect error:", err.message);
    });

    trackRooms(socket);
  }
  return socket;
}

/**
 * BUG FIX: rooms live on the server and are dropped when the connection drops.
 * After any reconnect (wifi blip, laptop sleep) the open chat/project stopped
 * receiving live events. Remember joined rooms and re-join them on reconnect.
 */
function trackRooms(s) {
  const rooms = { join_conversation: new Set(), join_project: new Set() };
  const leaveToJoin = { leave_conversation: "join_conversation", leave_project: "join_project" };
  const rawEmit = s.emit.bind(s);

  s.emit = (event, ...args) => {
    if (rooms[event]) rooms[event].add(args[0]);
    if (leaveToJoin[event]) rooms[leaveToJoin[event]].delete(args[0]);
    return rawEmit(event, ...args);
  };

  s.io.on("reconnect", () => {
    for (const [event, ids] of Object.entries(rooms)) {
      ids.forEach((id) => rawEmit(event, id));
    }
  });
}

export function connectSocket() {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
