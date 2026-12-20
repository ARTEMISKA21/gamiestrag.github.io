import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously } from "firebase/auth";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyAnan9zcyPnBs-uMbhcwSCtlSWvv30dnv4",
  authDomain: "gamiestrag.firebaseapp.com",
  projectId: "gamiestrag",
  storageBucket: "gamiestrag.firebasestorage.app",
  messagingSenderId: "390023803331",
  appId: "1:390023803331:web:0403ff33d182faa9a50d76",
  measurementId: "G-5GXWT0DN1R",
  // Добавь databaseURL после создания Realtime Database в Firebase Console:
  // databaseURL: "https://gamiestrag-default-rtdb.europe-west1.firebasedatabase.app"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
export const ready = signInAnonymously(auth);
о
