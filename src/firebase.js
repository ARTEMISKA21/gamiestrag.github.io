import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { getDatabase, ref, set, get, update, onValue, push, remove, serverTimestamp } from 'firebase/database';

// Firebase web config из ТЗ. Это публичная конфигурация клиента, не секретный ключ.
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
let app, auth, db;
try { app=initializeApp(firebaseConfig); auth=getAuth(app); db=getDatabase(app); } catch(e) { console.warn('Firebase init:',e); }
export { auth, db, ref, set, get, update, onValue, push, remove, serverTimestamp, signInAnonymously, onAuthStateChanged };
