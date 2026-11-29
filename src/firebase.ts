import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyA7QF1efoa5z-PTNuH_tn-_xkFs_D-GncQ',
  authDomain: 'omniflow-6dd21.firebaseapp.com',
  projectId: 'omniflow-6dd21',
  storageBucket: 'omniflow-6dd21.firebasestorage.app',
  messagingSenderId: '966909032696',
  appId: '1:966909032696:web:cc0540ac68917d9873630d',
};

const app = initializeApp(firebaseConfig);

const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
if (typeof window !== 'undefined' && recaptchaSiteKey) {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const db = getFirestore(app);
