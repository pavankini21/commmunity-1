import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { formatSupabaseError } from '../lib/errors';
import { getAccountProfiles } from '../services/profileService';
import {
  getMyNotifications,
  subscribeToUserNotifications,
} from '../services/notificationService';
import type { PrivateProfile, PublicProfile } from '../types/database';

interface AuthContextValue {
  isConfigured: boolean;
  session: Session | null;
  user: User | null;
  loading: boolean;
  privateProfile: PrivateProfile | null;
  publicProfile: PublicProfile | null;
  profileLoading: boolean;
  needsOnboarding: boolean;
  schemaError: string | null;
  unreadNotifications: number;
  passwordRecoveryMode: boolean;
  clearPasswordRecovery: () => void;
  refreshProfiles: () => Promise<void>;
  refreshNotificationsCount: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [privateProfile, setPrivateProfile] = useState<PrivateProfile | null>(null);
  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState<boolean>(false);

  const activeUserIdRef = useRef<string | null>(null);

  const resetAccountState = useCallback(() => {
    setPrivateProfile(null);
    setPublicProfile(null);
    setUnreadNotifications(0);
    setSchemaError(null);
    setProfileLoading(false);
  }, []);

  const loadProfilesAndCounts = useCallback(
    async (userId: string) => {
      activeUserIdRef.current = userId;
      setProfileLoading(true);
      try {
        const [{ privateProfile: priv, publicProfile: pub }, notifications] = await Promise.all([
          getAccountProfiles(userId),
          getMyNotifications(userId).catch(() => []),
        ]);
        // Discard stale responses if the user signed out or switched accounts mid-request
        if (activeUserIdRef.current !== userId) return;
        setPrivateProfile(priv);
        setPublicProfile(pub);
        setSchemaError(null);
        setUnreadNotifications(notifications.filter((n) => !n.is_read).length);
      } catch (err) {
        if (activeUserIdRef.current !== userId) return;
        setSchemaError(formatSupabaseError(err, 'Could not load your account profile.'));
      } finally {
        if (activeUserIdRef.current === userId) {
          setProfileLoading(false);
        }
      }
    },
    []
  );

  const refreshProfiles = useCallback(async () => {
    if (!session?.user?.id) return;
    await loadProfilesAndCounts(session.user.id);
  }, [session?.user?.id, loadProfilesAndCounts]);

  const refreshNotificationsCount = useCallback(async () => {
    const uid = session?.user?.id;
    if (!uid) {
      setUnreadNotifications(0);
      return;
    }
    try {
      const list = await getMyNotifications(uid);
      if (activeUserIdRef.current !== uid) return;
      setUnreadNotifications(list.filter((n) => !n.is_read).length);
    } catch {
      // Ignore silent count refresh failure
    }
  }, [session?.user?.id]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        const nextSession = data.session ?? null;
        setSession(nextSession);
        setLoading(false);
        if (nextSession?.user?.id) {
          void loadProfilesAndCounts(nextSession.user.id);
        } else {
          activeUserIdRef.current = null;
          resetAccountState();
        }
      })
      .catch(() => {
        if (!mounted) return;
        activeUserIdRef.current = null;
        resetAccountState();
        setLoading(false);
      });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
      }

      const prevUserId = activeUserIdRef.current;
      const nextUserId = nextSession?.user?.id ?? null;

      setSession(nextSession);
      setLoading(false);

      if (nextUserId) {
        // Clear previous account data immediately before loading the new account
        if (prevUserId !== nextUserId) {
          resetAccountState();
        }
        void loadProfilesAndCounts(nextUserId);
      } else {
        activeUserIdRef.current = null;
        resetAccountState();
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [loadProfilesAndCounts, resetAccountState]);

  useEffect(() => {
    if (!session?.user?.id || !isSupabaseConfigured) return;
    const unsubscribe = subscribeToUserNotifications(session.user.id, () => {
      setUnreadNotifications((prev) => prev + 1);
    });
    return unsubscribe;
  }, [session?.user?.id]);

  const signOut = useCallback(async () => {
    activeUserIdRef.current = null;
    if (supabase) {
      await supabase.auth.signOut({ scope: 'local' });
    }
    setSession(null);
    setPasswordRecoveryMode(false);
    resetAccountState();
  }, [resetAccountState]);

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecoveryMode(false);
  }, []);

  const user = session?.user ?? null;
  const needsOnboarding = Boolean(
    user &&
      !profileLoading &&
      (!publicProfile ||
        !publicProfile.display_name ||
        !publicProfile.city?.trim() ||
        !privateProfile?.phone?.trim())
  );

  return (
    <AuthContext.Provider
      value={{
        isConfigured: isSupabaseConfigured,
        session,
        user,
        loading,
        privateProfile,
        publicProfile,
        profileLoading,
        needsOnboarding,
        schemaError,
        unreadNotifications,
        passwordRecoveryMode,
        clearPasswordRecovery,
        refreshProfiles,
        refreshNotificationsCount,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
