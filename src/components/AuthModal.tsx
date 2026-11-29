import { useState } from 'react';
import {
    createUserWithEmailAndPassword,
    sendPasswordResetEmail,
    signInWithEmailAndPassword,
    signInWithPopup,
    signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';

interface AuthModalProps {
    isOpen: boolean;
    user: User | null;
    onClose: () => void;
}

function formatAuthError(code?: string): string {
    switch (code) {
        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
            return 'Incorrect email or password.';
        case 'auth/email-already-in-use':
            return 'An account with this email already exists.';
        case 'auth/weak-password':
            return 'Password must be at least 6 characters.';
        case 'auth/invalid-email':
            return 'Enter a valid email address.';
        case 'auth/popup-closed-by-user':
            return 'Sign-in window closed before completing.';
        case 'auth/popup-blocked':
            return 'Pop-up was blocked by your browser. Allow pop-ups and try again.';
        case 'auth/unauthorized-domain':
            return `This domain (${window.location.hostname}) is not authorized in Firebase Auth. Try localhost or add it in Firebase Console.`;
        case 'auth/operation-not-allowed':
            return 'Google Sign-In is not enabled in Firebase Console (Authentication → Sign-in method).';
        default:
            return code ? `Authentication failed (${code}).` : 'Authentication failed. Try again.';
    }
}

export function AuthModal({ isOpen, user, onClose }: AuthModalProps) {
    const [mode, setMode] = useState<'signin' | 'signup'>('signin');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setInfo(null);
        setBusy(true);
        try {
            if (mode === 'signin') {
                await signInWithEmailAndPassword(auth, email.trim(), password);
            } else {
                await createUserWithEmailAndPassword(auth, email.trim(), password);
            }
            setPassword('');
            onClose();
        } catch (err) {
            setError(formatAuthError((err as { code?: string }).code));
        } finally {
            setBusy(false);
        }
    };

    const handleGoogle = async () => {
        setError(null);
        setInfo(null);
        setBusy(true);
        try {
            await signInWithPopup(auth, googleProvider);
            onClose();
        } catch (err) {
            setError(formatAuthError((err as { code?: string }).code));
        } finally {
            setBusy(false);
        }
    };

    const handleResetPassword = async () => {
        if (!email.trim()) {
            setError('Enter your email address first.');
            return;
        }
        setError(null);
        setBusy(true);
        try {
            await sendPasswordResetEmail(auth, email.trim());
            setInfo('Password reset email sent.');
        } catch (err) {
            setError(formatAuthError((err as { code?: string }).code));
        } finally {
            setBusy(false);
        }
    };

    const handleSignOut = async () => {
        setBusy(true);
        try {
            await signOut(auth);
            onClose();
        } finally {
            setBusy(false);
        }
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Aspect Account"
            onClick={onClose}
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 80,
                background: 'rgba(6, 10, 16, 0.56)',
                backdropFilter: 'blur(18px)',
                WebkitBackdropFilter: 'blur(18px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 16,
            }}
        >
            <div
                className="liquid-glass-sheet aspect-modal-emerge"
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: '100%',
                    maxWidth: 380,
                    borderRadius: 28,
                    padding: '22px 22px 20px 22px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                    }}
                >
                    <div>
                        <div className="hud-heading" style={{ fontSize: 18, fontWeight: 700 }}>
                            {user ? 'Account' : mode === 'signin' ? 'Sign In' : 'Create Account'}
                        </div>
                        <div style={{ fontSize: 11, color: '#8A949E', marginTop: 3 }}>
                            {user
                                ? 'Synced with Aspect Cloud'
                                : 'Save pins, routes, and alpine logbook'}
                        </div>
                    </div>
                    <button
                        type="button"
                        className="aspect-glass-btn"
                        onClick={onClose}
                        aria-label="Close account modal"
                        style={{
                            width: 28,
                            height: 28,
                            borderRadius: 9999,
                            background: 'rgba(255, 255, 255, 0.08)',
                            border: '0.5px solid rgba(255, 255, 255, 0.12)',
                            color: '#8A949E',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        ×
                    </button>
                </div>

                {user ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div
                            style={{
                                padding: '12px 14px',
                                borderRadius: 16,
                                background: 'var(--inset-tile-bg)',
                                border: '0.5px solid var(--inset-tile-border)',
                            }}
                        >
                            <div className="hud-label" style={{ fontSize: 9, marginBottom: 4 }}>
                                Signed In As
                            </div>
                            <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF' }}>
                                {user.displayName || user.email}
                            </div>
                            {user.displayName && user.email && (
                                <div style={{ fontSize: 11, color: '#8A949E', marginTop: 2 }}>
                                    {user.email}
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            disabled={busy}
                            onClick={handleSignOut}
                            style={{
                                height: 38,
                                borderRadius: 9999,
                                background: 'rgba(244, 63, 94, 0.16)',
                                border: '0.5px solid rgba(244, 63, 94, 0.45)',
                                color: '#FB7185',
                                fontFamily: 'var(--font-display)',
                                fontSize: 13,
                                fontWeight: 600,
                                cursor: 'pointer',
                            }}
                        >
                            {busy ? 'Signing out...' : 'Sign Out'}
                        </button>
                    </div>
                ) : (
                    <>
                        <form
                            onSubmit={handleSubmit}
                            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
                        >
                            <input
                                type="email"
                                required
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="Email"
                                autoComplete="email"
                                style={{
                                    height: 40,
                                    padding: '0 14px',
                                    borderRadius: 14,
                                    background: 'rgba(255, 255, 255, 0.06)',
                                    border: '0.5px solid rgba(255, 255, 255, 0.14)',
                                    color: '#FFFFFF',
                                    fontFamily: 'var(--font-display)',
                                    fontSize: 13,
                                    outline: 'none',
                                }}
                            />
                            <input
                                type="password"
                                required
                                minLength={6}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Password"
                                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                                style={{
                                    height: 40,
                                    padding: '0 14px',
                                    borderRadius: 14,
                                    background: 'rgba(255, 255, 255, 0.06)',
                                    border: '0.5px solid rgba(255, 255, 255, 0.14)',
                                    color: '#FFFFFF',
                                    fontFamily: 'var(--font-display)',
                                    fontSize: 13,
                                    outline: 'none',
                                }}
                            />

                            {error && (
                                <div style={{ fontSize: 11, color: '#FB7185', padding: '0 2px' }}>
                                    {error}
                                </div>
                            )}
                            {info && (
                                <div style={{ fontSize: 11, color: '#34D399', padding: '0 2px' }}>
                                    {info}
                                </div>
                            )}

                            <button
                                type="submit"
                                disabled={busy}
                                style={{
                                    marginTop: 2,
                                    height: 38,
                                    borderRadius: 9999,
                                    background: '#0A84FF',
                                    border: 'none',
                                    color: '#FFFFFF',
                                    fontFamily: 'var(--font-display)',
                                    fontSize: 13,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                }}
                            >
                                {busy
                                    ? 'Please wait...'
                                    : mode === 'signin'
                                        ? 'Sign In'
                                        : 'Create Account'}
                            </button>
                        </form>

                        <button
                            type="button"
                            disabled={busy}
                            onClick={handleGoogle}
                            className="aspect-glass-btn"
                            style={{
                                height: 38,
                                borderRadius: 9999,
                                background: 'rgba(255, 255, 255, 0.08)',
                                border: '0.5px solid rgba(255, 255, 255, 0.14)',
                                color: '#F5F7FA',
                                fontFamily: 'var(--font-display)',
                                fontSize: 13,
                                fontWeight: 600,
                                cursor: 'pointer',
                            }}
                        >
                            Continue with Google
                        </button>

                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                fontSize: 11,
                                color: '#8A949E',
                                paddingTop: 2,
                            }}
                        >
                            <button
                                type="button"
                                onClick={() => {
                                    setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
                                    setError(null);
                                    setInfo(null);
                                }}
                                style={{
                                    background: 'none',
                                    border: 'none',
                                    color: '#0A84FF',
                                    fontSize: 11,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    padding: 0,
                                }}
                            >
                                {mode === 'signin' ? 'Create an account' : 'Already have an account?'}
                            </button>

                            {mode === 'signin' && (
                                <button
                                    type="button"
                                    onClick={handleResetPassword}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        color: '#8A949E',
                                        fontSize: 11,
                                        cursor: 'pointer',
                                        padding: 0,
                                    }}
                                >
                                    Forgot password?
                                </button>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}