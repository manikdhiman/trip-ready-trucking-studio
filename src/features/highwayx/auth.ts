import { supabase } from './supabase';

export interface UserProfile {
  id: string;
  driver_id: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: 'admin' | 'driver';
  notify_preference: 'app' | 'sms' | 'email';
  is_active: boolean;
}

export async function signInWithIdentifier(
  identifier: string,
  password: string,
  expectedDriverId?: string
): Promise<UserProfile> {
  const cleanId = identifier.trim();
  let authResult;

  if (cleanId.includes('@')) {
    authResult = await supabase.auth.signInWithPassword({
      email: cleanId,
      password,
    });
  } else if (/^\+?[0-9\s\-()]{7,15}$/.test(cleanId)) {
    const cleanPhone = cleanId.replace(/[\s\-()]/g, '');
    authResult = await supabase.auth.signInWithPassword({
      phone: cleanPhone,
      password,
    });
  } else {
    const { data: resolvedEmail, error: rpcError } = await supabase.rpc('get_email_by_driver_id', {
      p_driver_id: cleanId,
    });

    if (rpcError || !resolvedEmail) {
      throw new Error('Driver ID not found or account is inactive.');
    }

    authResult = await supabase.auth.signInWithPassword({
      email: resolvedEmail,
      password,
    });
  }

  if (authResult.error || !authResult.data.user) {
    throw new Error(authResult.error?.message || 'Invalid login credentials.');
  }

  const profile = await getCurrentUserProfile(authResult.data.user.id);
  if (!profile) {
    await supabase.auth.signOut();
    throw new Error('User profile not found in database.');
  }

  if (!profile.is_active) {
    await supabase.auth.signOut();
    throw new Error('Your account has been deactivated. Contact admin.');
  }

  if (expectedDriverId && expectedDriverId.trim()) {
    const cleanExpected = expectedDriverId.trim().toUpperCase();
    if (!profile.driver_id || profile.driver_id.toUpperCase() !== cleanExpected) {
      await supabase.auth.signOut();
      throw new Error('Driver ID does not match this account.');
    }
  }

  await supabase.from('activity_logs').insert({
    actor_id: profile.id,
    action: 'USER_LOGIN',
    entity_type: 'profile',
    entity_id: profile.id,
    details: { role: profile.role },
  });

  return profile;
}

export async function getCurrentUserProfile(userId?: string): Promise<UserProfile | null> {
  let uid = userId;
  if (!uid) {
    const { data } = await supabase.auth.getUser();
    uid = data.user?.id;
  }
  if (!uid) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .single();

  if (error || !data) return null;
  return data as UserProfile;
}

export async function signOutUser(): Promise<void> {
  await supabase.auth.signOut();
}