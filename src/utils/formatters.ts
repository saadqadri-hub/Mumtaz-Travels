import type { TripEntry, UserRole, VehicleExpense } from '../shared/types';

export function formatINR(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(Math.round(amount * 100) / 100);
  return `${sign}₹${abs.toLocaleString('en-IN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
  })}`;
}

export function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDisplayDate(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function currentMonthPrefix(): string {
  return new Date().toISOString().slice(0, 7);
}

export function currentYearPrefix(): string {
  return new Date().toISOString().slice(0, 4);
}

export interface PeriodSummary {
  grossEarning: number;
  fuelCost: number;
  netAfterFuel: number;
  driverShare50: number;
  ownerShare50: number;
  serviceAndMaint: number;
  ownerFinalProfit: number;
  insuranceCost: number;
  pucCost: number;
  finalAnnualEarning: number;
}

export function calculateFinancialSummary(
  entries: TripEntry[],
  expenses: VehicleExpense[]
): PeriodSummary {
  let grossEarning = 0;
  let fuelCost = 0;
  let netAfterFuel = 0;
  let driverShare50 = 0;
  let ownerShare50 = 0;

  for (const e of entries) {
    grossEarning += e.grossEarning;
    fuelCost += e.fuelCost;
    netAfterFuel += e.netAmount;
    driverShare50 += e.driverShare;
    ownerShare50 += e.ownerGrossShare;
  }

  let serviceAndMaint = 0;
  let insuranceCost = 0;
  let pucCost = 0;

  for (const ex of expenses) {
    if (ex.category === 'service' || ex.category === 'maintenance') {
      serviceAndMaint += ex.amount;
    } else if (ex.category === 'insurance') {
      insuranceCost += ex.amount;
    } else if (ex.category === 'puc') {
      pucCost += ex.amount;
    }
  }

  const ownerFinalProfit = ownerShare50 - serviceAndMaint;
  const finalAnnualEarning = ownerFinalProfit - (insuranceCost + pucCost);

  return {
    grossEarning: Math.round(grossEarning * 100) / 100,
    fuelCost: Math.round(fuelCost * 100) / 100,
    netAfterFuel: Math.round(netAfterFuel * 100) / 100,
    driverShare50: Math.round(driverShare50 * 100) / 100,
    ownerShare50: Math.round(ownerShare50 * 100) / 100,
    serviceAndMaint: Math.round(serviceAndMaint * 100) / 100,
    ownerFinalProfit: Math.round(ownerFinalProfit * 100) / 100,
    insuranceCost: Math.round(insuranceCost * 100) / 100,
    pucCost: Math.round(pucCost * 100) / 100,
    finalAnnualEarning: Math.round(finalAnnualEarning * 100) / 100,
  };
}

// --- WebAuthn Base64URL Helpers ---
function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padLen = (4 - (base64Url.length % 4)) % 4;
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

export async function registerBiometricPasskey(token: string): Promise<void> {
  if (!isWebAuthnSupported()) {
    throw new Error('Biometric WebAuthn is not supported in this browser.');
  }

  const optRes = await fetch('/api/auth/webauthn/register-options', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  const optData = await optRes.json();
  if (!optRes.ok) {
    throw new Error(optData.error || 'Failed to start biometric registration');
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(optData.challenge) as BufferSource,
    rp: {
      name: 'FleetPulse Travels',
      id: window.location.hostname,
    },
    user: {
      id: base64UrlToUint8Array(optData.user.id) as BufferSource,
      name: optData.user.name,
      displayName: optData.user.displayName,
    },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
    ],
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      userVerification: 'preferred',
      residentKey: 'preferred',
    },
    timeout: 60000,
    excludeCredentials: (optData.excludeCredentials || []).map((id: string) => ({
      type: 'public-key' as const,
      id: base64UrlToUint8Array(id) as BufferSource,
    })),
  };

  const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error('Biometric registration was cancelled');
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  const spkiBuffer =
    typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
  const publicKeySpki = spkiBuffer
    ? btoa(String.fromCharCode(...new Uint8Array(spkiBuffer)))
    : '';

  const saveRes = await fetch('/api/auth/webauthn/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      credentialId: credential.id,
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      publicKeySpki,
      label: navigator.platform || 'Device Passkey',
    }),
  });
  const saveData = await saveRes.json();
  if (!saveRes.ok) {
    throw new Error(saveData.error || 'Could not save biometric credential');
  }
}

export async function authenticateWithBiometric(
  role: UserRole,
  driverCode?: string
): Promise<{ token: string; user: any }> {
  if (!isWebAuthnSupported()) {
    throw new Error('Biometric WebAuthn is not supported in this browser.');
  }

  const optRes = await fetch('/api/auth/webauthn/login-options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, driverCode }),
  });
  const optData = await optRes.json();
  if (!optRes.ok) {
    throw new Error(optData.error || 'No biometric passkey found');
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToUint8Array(optData.challenge) as BufferSource,
    rpId: window.location.hostname,
    allowCredentials: (optData.allowCredentials || []).map((id: string) => ({
      type: 'public-key' as const,
      id: base64UrlToUint8Array(id) as BufferSource,
    })),
    userVerification: 'preferred',
    timeout: 60000,
  };

  const assertion = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!assertion) {
    throw new Error('Biometric authentication cancelled');
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
  const verifyRes = await fetch('/api/auth/webauthn/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role,
      credentialId: assertion.id,
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      signature: bufferToBase64Url(response.signature),
    }),
  });
  const verifyData = await verifyRes.json();
  if (!verifyRes.ok) {
    throw new Error(verifyData.error || 'Biometric sign-in failed');
  }
  return verifyData;
}
