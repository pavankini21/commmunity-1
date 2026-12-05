import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { formatSupabaseError, isSchemaSetupError } from '../lib/errors';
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

  const loadProfilesAndCounts = useCallback(async (userId: string) => {
    setProfileLoading(true);
    try {
      const [{ privateProfile: priv, publicProfile: pub }, notifications] = await Promise.all([
        getAccountProfiles(userId),
        getMyNotifications(userId).catch(() => []),
      ]);
      setPrivateProfile(priv);
      setPublicProfile(pub);
      setSchemaError(null);
      setUnreadNotifications(notifications.filter((n) => !n.is_read).length);
    } catch (err) {
      if (isSchemaSetupError(err)) {
        setSchemaError(formatSupabaseError(err));
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const refreshProfiles = useCallback(async () => {
    if (!session?.user?.id) return;
    await loadProfilesAndCounts(session.user.id);
  }, [session?.user?.id, loadProfilesAndCounts]);

  const refreshNotificationsCount = useCallback(async () => {
    if (!session?.user?.id) {
      setUnreadNotifications(0);
      return;
    }
    try {
      const list = await getMyNotifications(session.user.id);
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
        setSession(data.session ?? null);
        setLoading(false);
        if (data.session?.user?.id) {
          void loadProfilesAndCounts(data.session.user.id);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setLoading(false);
      });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
      }
      setSession(nextSession);
      setLoading(false);

      if (nextSession?.user?.id) {
        void loadProfilesAndCounts(nextSession.user.id);
      } else {
        setPrivateProfile(null);
        setPublicProfile(null);
        setUnreadNotifications(0);
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [loadProfilesAndCounts]);

  useEffect(() => {
    if (!session?.user?.id || !isSupabaseConfigured) return;
    const unsubscribe = subscribeToUserNotifications(session.user.id, () => {
      setUnreadNotifications((prev) => prev + 1);
    });
    return unsubscribe;
  }, [session?.user?.id]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setPrivateProfile(null);
    setPublicProfile(null);
    setUnreadNotifications(0);
  }, []);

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
