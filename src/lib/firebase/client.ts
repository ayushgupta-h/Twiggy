"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type Auth,
  type UserCredential,
} from "firebase/auth";

function getFirebaseConfig() {
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ?? "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ?? "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ?? "",
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || undefined,
    messagingSenderId:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() || undefined,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() ?? "",
  };
}

export function isFirebaseBrowserConfigured(): boolean {
  const cfg = getFirebaseConfig();
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}

export function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  const cfg = getFirebaseConfig();
  if (!cfg.apiKey || !cfg.authDomain || !cfg.projectId || !cfg.appId) {
    throw new Error(
      "Firebase Auth env vars are missing in .env.local (NEXT_PUBLIC_FIREBASE_API_KEY, AUTH_DOMAIN, PROJECT_ID, APP_ID).",
    );
  }
  return initializeApp(cfg);
}

export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

export function warmUpFirebaseAuth(): void {
  if (!isFirebaseBrowserConfigured()) return;
  try {
    getFirebaseAuth();
  } catch {
    // ignore pre-warm errors; user-initiated sign-in will report them clearly
  }
}

function buildGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

export async function signInWithGooglePopup(): Promise<UserCredential> {
  const auth = getFirebaseAuth();
  return signInWithPopup(auth, buildGoogleProvider());
}

export async function signInWithGoogleRedirect(): Promise<never> {
  const auth = getFirebaseAuth();
  return signInWithRedirect(auth, buildGoogleProvider());
}

export async function consumeGoogleRedirectResult(): Promise<UserCredential | null> {
  if (!isFirebaseBrowserConfigured()) return null;
  try {
    return await getRedirectResult(getFirebaseAuth());
  } catch {
    return null;
  }
}

export async function signInWithEmailFirebase(
  email: string,
  password: string,
): Promise<UserCredential> {
  const auth = getFirebaseAuth();
  return signInWithEmailAndPassword(auth, email, password);
}

export async function signUpWithEmailFirebase(
  email: string,
  password: string,
  displayName?: string,
): Promise<UserCredential> {
  const auth = getFirebaseAuth();
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  const trimmedName = displayName?.trim();
  if (trimmedName) {
    await updateProfile(cred.user, { displayName: trimmedName });
  }
  return cred;
}

export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseBrowserConfigured()) return;
  await signOut(getFirebaseAuth());
}
