import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously, onAuthStateChanged } from "firebase/auth";
import {
  getDatabase, ref, set, get, update, onValue, onChildAdded, push,
  remove, onDisconnect, serverTimestamp
} from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyAnan9zcyPnBs-uMbhcwSCtlSWvv30dnv4",
  authDomain: "gamiestrag.firebaseapp.com",
  projectId: "gamiestrag",
  storageBucket: "gamiestrag.firebasestorage.app",
  messagingSenderId: "390023803331",
  appId: "1:390023803331:web:0403ff33d182faa9a50d76",
  measurementId: "G-5GXWT0DN1R",
  databaseURL: "https://gamiestrag-default-rtdb.firebaseio.com/"
};

export class FirebaseRooms {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.app = initializeApp(firebaseConfig);
    this.auth = getAuth(this.app);
    this.db = getDatabase(this.app);
    this.user = null;
    this.roomCode = null;
    this.isHost = false;
    this.processedCommands = new Set();
    this.unsubscribers = [];
    signInAnonymously(this.auth).catch(error => callbacks.onError?.(error));
    this.authUnsubscribe = onAuthStateChanged(this.auth, user => {
      this.user = user;
      callbacks.onAuth?.(user);
    });
  }

  async createRoom(initialSnapshot) {
    if (!this.user) throw new Error("Firebase Authentication ещё не подключился.");
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    this.roomCode = code;
    this.isHost = true;
    const playerRef = ref(this.db, `rooms/${code}/players/${this.user.uid}`);
    await set(ref(this.db, `rooms/${code}`), {
      createdAt: serverTimestamp(),
      host: this.user.uid,
      players: { [this.user.uid]: { name: `Командир ${this.user.uid.slice(0, 5)}`, joinedAt: Date.now() } },
      game: initialSnapshot
    });
    onDisconnect(playerRef).remove();
    this.watchRoom(code);
    return code;
  }

  async joinRoom(code) {
    if (!this.user) throw new Error("Firebase Authentication ещё не подключился.");
    const normalized = String(code || "").trim().toUpperCase();
    if (!normalized) throw new Error("Введи код комнаты.");
    const roomRef = ref(this.db, `rooms/${normalized}`);
    const snapshot = await get(roomRef);
    if (!snapshot.exists()) throw new Error("Комната с таким кодом не найдена.");
    this.roomCode = normalized;
    this.isHost = snapshot.val().host === this.user.uid;
    const playerRef = ref(this.db, `rooms/${normalized}/players/${this.user.uid}`);
    await set(playerRef, { name: `Командир ${this.user.uid.slice(0, 5)}`, joinedAt: Date.now() });
    onDisconnect(playerRef).remove();
    this.watchRoom(normalized);
    return normalized;
  }

  watchRoom(code) {
    this.unsubscribers.forEach(unsubscribe => unsubscribe());
    this.unsubscribers = [];
    this.roomCode = code;
    const gameUnsub = onValue(ref(this.db, `rooms/${code}/game`), snapshot => {
      const game = snapshot.val();
      if (game) this.callbacks.onGame?.(game);
    });
    const playersUnsub = onValue(ref(this.db, `rooms/${code}/players`), snapshot => {
      this.callbacks.onPlayers?.(Object.values(snapshot.val() || {}));
    });
    this.unsubscribers.push(gameUnsub, playersUnsub);

    if (this.isHost) {
      const commandUnsub = onChildAdded(ref(this.db, `rooms/${code}/commands`), async snapshot => {
        if (this.processedCommands.has(snapshot.key)) return;
        this.processedCommands.add(snapshot.key);
        const command = snapshot.val();
        if (command) this.callbacks.onCommand?.(command);
        await remove(snapshot.ref);
      });
      this.unsubscribers.push(commandUnsub);
    }
  }

  async sendCommand(command) {
    if (!this.roomCode || !this.user) return false;
    await push(ref(this.db, `rooms/${this.roomCode}/commands`), {
      ...command, sender: this.user.uid, createdAt: Date.now()
    });
    return true;
  }

  async publish(snapshot) {
    if (!this.roomCode || !this.isHost) return;
    await set(ref(this.db, `rooms/${this.roomCode}/game`), snapshot);
  }

  async leave() {
    if (this.roomCode && this.user) {
      await remove(ref(this.db, `rooms/${this.roomCode}/players/${this.user.uid}`));
    }
    this.unsubscribers.forEach(unsubscribe => unsubscribe());
    this.unsubscribers = [];
    this.roomCode = null;
    this.isHost = false;
  }

  destroy() {
    this.authUnsubscribe?.();
    this.unsubscribers.forEach(unsubscribe => unsubscribe());
  }
}
