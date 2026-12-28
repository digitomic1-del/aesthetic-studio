import AsyncStorage from '@react-native-async-storage/async-storage';
import { PANEL_URL } from './config';

const STORAGE_REFERRAL_CODE = '@estudio_referral_code_cache';

export async function getCachedReferralCode(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(STORAGE_REFERRAL_CODE)) || '';
  } catch {
    return '';
  }
}

export async function saveCachedReferralCode(code: string) {
  try {
    await AsyncStorage.setItem(STORAGE_REFERRAL_CODE, String(code || '').trim().toUpperCase());
  } catch {}
}

export async function checkPlanLimitRequest(token: string, resource: string, used: number): Promise<{ allowed: boolean; reason?: string; limit?: number; used?: number }> {
  try {
    const res = await fetch(`${PANEL_URL}/api/app/plan-limit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ resource, used }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.ok) return j;
    return { allowed: false, reason: 'plan_limit_unavailable' };
  } catch {
    return { allowed: false, reason: 'network_error' };
  }
}

export async function postOnboardingStep(token: string, step?: string, dismissed?: boolean) {
  try {
    await fetch(`${PANEL_URL}/api/app/onboarding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ step, dismissed }),
    });
  } catch {}
}
