import { useEffect, useState } from 'react';
import {
    createUserWithEmailAndPassword,
    sendPasswordResetEmail,
    signInWithEmailAndPassword,
    signInWithPopup,
    signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import type { UnitPrefs } from '../core/types';
import { formatElevation } from '../core/units';
import type { SavedPeak, SavedRoute } from '../services/cloudSaves';
import { SegmentedControl } from './SegmentedControl';

interface AuthModalProps {
    isOpen: boolean;
    user: User | null;
    cloudSynced: boolean;
    savedPeaks: readonly SavedPeak[];
    savedRoutes: readonly SavedRoute[];
    units: UnitPrefs;
    onSelectSavedPeak: (peak: SavedPeak) => void;
    onRemoveSavedPeak: (id: string) => void;
    onSelectSavedRoute: (saved: SavedRoute) => void;
    onRemoveSavedRoute: (id: string) => void;
    onToggleTempUnit: () => void;
    onToggleElevUnit: () => void;
    onToggleWindUnit: () => void;
    onClose: () => void;
}

type ProfileTab = 'peaks' | 'routes' | 'account';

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
            return `This domain (${window.location.hostname}) is not authorized in Firebase Auth. Add it in Firebase Console.`;
        case 'auth/operation-not-allowed':
            return 'Google Sign-In is not enabled in Firebase Console (Authentication → Sign-in method).';
        default:
            return code ? `Authentication failed (${code}).` : 'Authentication failed. Try again.';
    }
}

export function AuthModal({
    isOpen,
    user,
    cloudSynced,
    savedPeaks,
    savedRoutes,
    units,
    onSelectSavedPeak,
    onRemoveSavedPeak,
    onSelectSavedRoute,
    onRemoveSavedRoute,
    onToggleTempUnit,
    onToggleElevUnit,
    onToggleWindUnit,
    onClose,
}: AuthModalProps) {
    const [mode, setMode] = useState<'signin' | 'signup'>('signin');
    const [activeTab, setActiveTab] = useState<ProfileTab>(user ? 'peaks' : 'account');

    useEffect(() => {
        if (isOpen) {
            setActiveTab(user ? 'peaks' : 'account');
        }
    }, [isOpen, user]);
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
            aria-label="Aspect Profile & Cloud"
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
                    maxWidth: 420,
                    maxHeight: '86dvh',
                    borderRadius: 28,
                    padding: '22px 22px 20px 22px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                    overflow: 'hidden',
                }}
            >
                {/* Header */}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexShrink: 0,
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                        {user?.photoURL ? (
                            <img
                                src={user.photoURL}
                                alt={user.displayName ?? 'Profile'}
                                referrerPolicy="no-referrer"
                                style={{
                                    width: 40,
                                    height: 40,
                                    borderRadius: 9999,
                                    objectFit: 'cover',
                                    border: '0.5px solid rgba(255,255,255,0.2)',
                                    flexShrink: 0,
                                }}
                            />
                        ) : user ? (
                            <div
                                style={{
                                    width: 40,
                                    height: 40,
                                    borderRadius: 9999,
                                    background: 'var(--accent-blue-dim)',
                                    border: '0.5px solid rgba(10, 132, 255, 0.55)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontFamily: 'var(--font-display)',
                                    fontSize: 15,
                                    fontWeight: 700,
                                    color: '#FFFFFF',
                                    flexShrink: 0,
                                }}
                            >
                                {(user.displayName || user.email || 'A').charAt(0).toUpperCase()}
                            </div>
                        ) : null}

                        <div style={{ minWidth: 0 }}>
                            <div
                                className="hud-heading"
                                style={{
                                    fontSize: 18,
                                    fontWeight: 700,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {user
                                    ? user.displayName || 'Aspect Profile'
                                    : mode === 'signin'
                                      ? 'Aspect Profile'
                                      : 'Create Account'}
                            </div>
                            <div
                                style={{
                                    fontSize: 11,
                                    color: '#8A949E',
                                    marginTop: 2,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {user
                                    ? `${user.email ?? 'Signed in'} · ${cloudSynced ? 'Cloud Synced' : 'Local Cache'}`
                                    : 'Save peaks & routes locally or sync with Cloud'}
                            </div>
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
                            flexShrink: 0,
                        }}
                    >
                        ×
                    </button>
                </div>

                {/* Profile Navigation Tabs */}
                <SegmentedControl<ProfileTab>
                    options={[
                        { value: 'peaks', label: `Peaks (${savedPeaks.length})` },
                        { value: 'routes', label: `Routes (${savedRoutes.length})` },
                        { value: 'account', label: user ? 'Preferences' : 'Sign In' },
                    ]}
                    value={activeTab}
                    onChange={setActiveTab}
                    ariaLabel="Profile sections"
                    height={32}
                    fontSize={11}
                />

                {/* Scrollable Body */}
                <div
                    className="aspect-tab-enter"
                    key={activeTab}
                    style={{
                        flex: 1,
                        minHeight: 0,
                        overflowY: 'auto',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                        paddingRight: 2,
                    }}
                >
                    {activeTab === 'peaks' && (
                        <>
                            {savedPeaks.length === 0 ? (
                                <div
                                    style={{
                                        padding: '22px 14px',
                                        borderRadius: 16,
                                        background: 'var(--inset-tile-bg)',
                                        border: '0.5px solid var(--inset-tile-border)',
                                        textAlign: 'center',
                                        fontSize: 12,
                                        color: '#8A949E',
                                        lineHeight: 1.5,
                                    }}
                                >
                                    No saved peaks yet. Tap the bookmark icon on any peak in the Telemetry sheet to save it here.
                                </div>
                            ) : (
                                savedPeaks.map((peak) => (
                                    <div
                                        key={peak.id}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 8,
                                            padding: '10px 12px',
                                            borderRadius: 16,
                                            background: 'var(--inset-tile-bg)',
                                            border: '0.5px solid var(--inset-tile-border)',
                                        }}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onSelectSavedPeak(peak);
                                                onClose();
                                            }}
                                            style={{
                                                flex: 1,
                                                minWidth: 0,
                                                textAlign: 'left',
                                                background: 'none',
                                                border: 'none',
                                                padding: 0,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            <div
                                                style={{
                                                    fontSize: 13,
                                                    fontWeight: 600,
                                                    color: '#FFFFFF',
                                                    whiteSpace: 'nowrap',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                }}
                                            >
                                                {peak.name}
                                            </div>
                                            <div
                                                className="tabular-nums"
                                                style={{ fontSize: 11, color: '#8A949E', marginTop: 2 }}
                                            >
                                                {peak.subtitle} · {peak.lat.toFixed(2)}°, {peak.lon.toFixed(2)}°
                                            </div>
                                        </button>
                                        <button
                                            type="button"
                                            className="aspect-glass-btn"
                                            onClick={() => onRemoveSavedPeak(peak.id)}
                                            aria-label={`Remove ${peak.name}`}
                                            style={{
                                                width: 26,
                                                height: 26,
                                                borderRadius: 9999,
                                                background: 'rgba(255, 255, 255, 0.06)',
                                                border: '0.5px solid rgba(255, 255, 255, 0.1)',
                                                color: '#8A949E',
                                                cursor: 'pointer',
                                                flexShrink: 0,
                                            }}
                                        >
                                            ×
                                        </button>
                                    </div>
                                ))
                            )}
                        </>
                    )}

                    {activeTab === 'routes' && (
                        <>
                            {savedRoutes.length === 0 ? (
                                <div
                                    style={{
                                        padding: '22px 14px',
                                        borderRadius: 16,
                                        background: 'var(--inset-tile-bg)',
                                        border: '0.5px solid var(--inset-tile-border)',
                                        textAlign: 'center',
                                        fontSize: 12,
                                        color: '#8A949E',
                                        lineHeight: 1.5,
                                    }}
                                >
                                    No saved routes yet. Tap the bookmark icon next to any hiking route in the Telemetry sheet to save it here.
                                </div>
                            ) : (
                                savedRoutes.map((saved) => (
                                    <div
                                        key={saved.id}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 8,
                                            padding: '10px 12px',
                                            borderRadius: 16,
                                            background: 'var(--inset-tile-bg)',
                                            border: '0.5px solid var(--inset-tile-border)',
                                        }}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onSelectSavedRoute(saved);
                                                onClose();
                                            }}
                                            style={{
                                                flex: 1,
                                                minWidth: 0,
                                                textAlign: 'left',
                                                background: 'none',
                                                border: 'none',
                                                padding: 0,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            <div
                                                style={{
                                                    fontSize: 13,
                                                    fontWeight: 600,
                                                    color: '#FFFFFF',
                                                    whiteSpace: 'nowrap',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                }}
                                            >
                                                {saved.route.name}
                                            </div>
                                            <div
                                                className="tabular-nums"
                                                style={{ fontSize: 11, color: '#8A949E', marginTop: 2 }}
                                            >
                                                {saved.peakName} · {saved.route.distanceKm.toFixed(1)} km · +
                                                {formatElevation(saved.route.elevationGainM, units.elev)}
                                            </div>
                                        </button>
                                        <button
                                            type="button"
                                            className="aspect-glass-btn"
                                            onClick={() => onRemoveSavedRoute(saved.id)}
                                            aria-label={`Remove ${saved.route.name}`}
                                            style={{
                                                width: 26,
                                                height: 26,
                                                borderRadius: 9999,
                                                background: 'rgba(255, 255, 255, 0.06)',
                                                border: '0.5px solid rgba(255, 255, 255, 0.1)',
                                                color: '#8A949E',
                                                cursor: 'pointer',
                                                flexShrink: 0,
                                            }}
                                        >
                                            ×
                                        </button>
                                    </div>
                                ))
                            )}
                        </>
                    )}

                    {activeTab === 'account' && (
                        <>
                            {/* Unit Preferences */}
                            <div
                                style={{
                                    padding: '12px 14px',
                                    borderRadius: 16,
                                    background: 'var(--inset-tile-bg)',
                                    border: '0.5px solid var(--inset-tile-border)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 10,
                                }}
                            >
                                <div className="hud-label" style={{ fontSize: 9 }}>
                                    Telemetry Units
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <span style={{ fontSize: 12, color: '#F5F7FA' }}>Temperature</span>
                                    <SegmentedControl
                                        options={[
                                            { value: 'C', label: '°C' },
                                            { value: 'F', label: '°F' },
                                        ]}
                                        value={units.temp}
                                        onChange={(next) => {
                                            if (next !== units.temp) onToggleTempUnit();
                                        }}
                                        ariaLabel="Temperature unit"
                                        width={76}
                                        height={28}
                                        fontSize={11}
                                    />
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <span style={{ fontSize: 12, color: '#F5F7FA' }}>Elevation</span>
                                    <SegmentedControl
                                        options={[
                                            { value: 'm', label: 'm' },
                                            { value: 'ft', label: 'ft' },
                                        ]}
                                        value={units.elev}
                                        onChange={(next) => {
                                            if (next !== units.elev) onToggleElevUnit();
                                        }}
                                        ariaLabel="Elevation unit"
                                        width={76}
                                        height={28}
                                        fontSize={11}
                                    />
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <span style={{ fontSize: 12, color: '#F5F7FA' }}>Wind Speed</span>
                                    <SegmentedControl
                                        options={[
                                            { value: 'kmh', label: 'km/h' },
                                            { value: 'mph', label: 'mph' },
                                        ]}
                                        value={units.wind}
                                        onChange={(next) => {
                                            if (next !== units.wind) onToggleWindUnit();
                                        }}
                                        ariaLabel="Wind speed unit"
                                        width={96}
                                        height={28}
                                        fontSize={11}
                                    />
                                </div>
                            </div>

                            {user ? (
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
                                        flexShrink: 0,
                                    }}
                                >
                                    {busy ? 'Signing out...' : 'Sign Out'}
                                </button>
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
                                            flexShrink: 0,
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
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
