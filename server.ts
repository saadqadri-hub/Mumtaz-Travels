import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  AuthStatusResponse,
  AuthUser,
  ExpenseCategory,
  FleetDashboardPayload,
  MaintenanceSchedule,
  TripEntry,
  UserRole,
  Vehicle,
  VehicleStatus,
  WsServerMessage,
} from './src/shared/types.ts';
import {
  type AuthenticatedRequest,
  createChallenge,
  requireAuth,
  requireOwner,
  resolveAuthUser,
  signSessionToken,
  verifyClientDataChallenge,
  verifySessionToken,
  verifyWebAuthnAssertionSignature,
} from './server/auth.ts';
import { hashPin, store, verifyPinHash } from './server/store.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface ConnectedSocket {
  ws: WebSocket;
  user: AuthUser;
}

const activeSockets = new Set<ConnectedSocket>();

function broadcastWs(message: WsServerMessage, filter?: (user: AuthUser) => boolean): void {
  const raw = JSON.stringify(message);
  for (const client of activeSockets) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (filter && !filter(client.user)) continue;
    client.ws.send(raw);
  }
}

function isOwnerConfigured(): boolean {
  if (process.env.OWNER_PIN && process.env.OWNER_PIN.trim().length > 0) {
    return true;
  }
  return Boolean(store.getState().owner.pinHash);
}

function verifyOwnerPin(pin: string): boolean {
  const envPin = process.env.OWNER_PIN?.trim();
  if (envPin && envPin.length > 0) {
    const a = Buffer.from(pin);
    const b = Buffer.from(envPin);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  const stored = store.getState().owner.pinHash;
  if (!stored) return false;
  return verifyPinHash(pin, stored);
}

function buildDashboardForUser(user: AuthUser): FleetDashboardPayload {
  const db = store.getState();

  if (user.role === 'owner') {
    return {
      user,
      vehicles: db.vehicles,
      drivers: db.drivers.map((d) => store.toDriverPublic(d)),
      entries: db.entries,
      expenses: db.expenses,
      schedules: db.schedules,
      notifications: db.notifications,
    };
  }

  // Driver RBAC: strictly assigned vehicle, own trip entries, and assigned vehicle maintenance reminders
  const assignedVehicle = db.vehicles.filter((v) => v.id === user.assignedVehicleId);
  const ownEntries: TripEntry[] = db.entries
    .filter((e) => e.driverId === user.id)
    .map((e) => ({
      ...e,
      ownerGrossShare: 0, // Do not expose owner profit metrics to driver role
    }));
  const vehicleSchedules = db.schedules.filter((s) => s.vehicleId === user.assignedVehicleId);
  const driverPublic = db.drivers
    .filter((d) => d.id === user.id)
    .map((d) => store.toDriverPublic(d));

  return {
    user,
    vehicles: assignedVehicle,
    drivers: driverPublic,
    entries: ownEntries,
    expenses: [],
    schedules: vehicleSchedules,
    notifications: [],
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // --- Auth Routes ---
  app.get('/api/auth/status', (_req, res) => {
    const db = store.getState();
    const payload: AuthStatusResponse = {
      ownerConfigured: isOwnerConfigured(),
      ownerName: db.owner.name,
      hasEnvOwnerPin: Boolean(process.env.OWNER_PIN && process.env.OWNER_PIN.trim().length > 0),
      drivers: db.drivers
        .filter((d) => d.active)
        .map((d) => ({
          driverCode: d.driverCode,
          name: d.name,
          hasBiometric: db.webauthnCredentials.some(
            (c) => c.role === 'driver' && c.userId === d.id
          ),
        })),
    };
    res.json(payload);
  });

  app.post('/api/auth/setup-owner', (req, res) => {
    if (isOwnerConfigured()) {
      res.status(409).json({ error: 'Owner PIN is already configured' });
      return;
    }

    const ownerName = typeof req.body?.ownerName === 'string' ? req.body.ownerName.trim() : '';
    const ownerPin = typeof req.body?.ownerPin === 'string' ? req.body.ownerPin.trim() : '';
    const starterDriverPin =
      typeof req.body?.starterDriverPin === 'string' ? req.body.starterDriverPin.trim() : '';

    if (!ownerPin || ownerPin.length < 4 || ownerPin.length > 12) {
      res.status(400).json({ error: 'Owner PIN must be 4 to 12 characters' });
      return;
    }
    if (!starterDriverPin || starterDriverPin.length < 4 || starterDriverPin.length > 12) {
      res.status(400).json({ error: 'Starter Driver PIN must be 4 to 12 characters' });
      return;
    }

    const ownerHash = hashPin(ownerPin);
    const driverHash = hashPin(starterDriverPin);

    const ownerUser = store.mutate((db) => {
      if (ownerName) {
        db.owner.name = ownerName.slice(0, 60);
      }
      db.owner.pinHash = ownerHash;
      for (const d of db.drivers) {
        if (!d.pinHash) {
          d.pinHash = driverHash;
        }
      }
      return {
        id: db.owner.id,
        role: 'owner' as const,
        name: db.owner.name,
        hasBiometric: false,
      };
    });

    const token = signSessionToken(ownerUser.id, 'owner');
    res.status(201).json({ token, user: ownerUser });
  });

  app.post('/api/auth/login-owner', (req, res) => {
    if (!isOwnerConfigured()) {
      res.status(400).json({ error: 'Owner PIN not configured yet' });
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!pin || !verifyOwnerPin(pin)) {
      res.status(401).json({ error: 'Incorrect Owner PIN' });
      return;
    }
    const db = store.getState();
    const user: AuthUser = {
      id: db.owner.id,
      role: 'owner',
      name: db.owner.name,
      hasBiometric: db.webauthnCredentials.some(
        (c) => c.role === 'owner' && c.userId === db.owner.id
      ),
    };
    const token = signSessionToken(user.id, 'owner');
    res.json({ token, user });
  });

  app.post('/api/auth/login-driver', (req, res) => {
    const driverCode =
      typeof req.body?.driverCode === 'string' ? req.body.driverCode.trim().toUpperCase() : '';
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!driverCode || !pin) {
      res.status(400).json({ error: 'Driver ID and PIN are required' });
      return;
    }

    const db = store.getState();
    const driver = db.drivers.find(
      (d) => d.driverCode.toUpperCase() === driverCode && d.active
    );
    if (!driver || !driver.pinHash || !verifyPinHash(pin, driver.pinHash)) {
      res.status(401).json({ error: 'Invalid Driver ID or PIN' });
      return;
    }

    const user: AuthUser = {
      id: driver.id,
      role: 'driver',
      name: driver.name,
      driverCode: driver.driverCode,
      assignedVehicleId: driver.assignedVehicleId,
      hasBiometric: db.webauthnCredentials.some(
        (c) => c.role === 'driver' && c.userId === driver.id
      ),
    };
    const token = signSessionToken(user.id, 'driver');
    res.json({ token, user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // --- WebAuthn Biometric Quick Unlock ---
  app.post('/api/auth/webauthn/register-options', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const challenge = createChallenge(user.role, user.id);
    const db = store.getState();
    const excludeCredentials = db.webauthnCredentials
      .filter((c) => c.userId === user.id && c.role === user.role)
      .map((c) => c.credentialId);

    res.json({
      challenge,
      user: {
        id: Buffer.from(user.id).toString('base64url'),
        name: user.driverCode ? `${user.name} (${user.driverCode})` : user.name,
        displayName: user.name,
      },
      excludeCredentials,
    });
  });

  app.post('/api/auth/webauthn/register', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const credentialId =
      typeof req.body?.credentialId === 'string' ? req.body.credentialId.trim() : '';
    const clientDataJSON =
      typeof req.body?.clientDataJSON === 'string' ? req.body.clientDataJSON.trim() : '';
    const publicKeySpki =
      typeof req.body?.publicKeySpki === 'string' ? req.body.publicKeySpki.trim() : '';
    const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 50) : 'Device Passkey';

    if (!credentialId || !clientDataJSON) {
      res.status(400).json({ error: 'Missing WebAuthn registration payload' });
      return;
    }

    const verified = verifyClientDataChallenge(clientDataJSON, 'webauthn.create', user.role);
    if (!verified.ok || verified.challengeRecord.userId !== user.id) {
      res.status(400).json({ error: verified.ok ? 'User mismatch' : verified.reason });
      return;
    }

    store.mutate((db) => {
      db.webauthnCredentials = db.webauthnCredentials.filter((c) => c.credentialId !== credentialId);
      db.webauthnCredentials.push({
        credentialId,
        publicKeySpkiBase64: publicKeySpki,
        userId: user.id,
        role: user.role,
        label,
        createdAt: new Date().toISOString(),
      });
    });

    res.json({ ok: true, credentialId });
  });

  app.post('/api/auth/webauthn/login-options', (req, res) => {
    const role: UserRole = req.body?.role === 'driver' ? 'driver' : 'owner';
    const driverCode =
      typeof req.body?.driverCode === 'string' ? req.body.driverCode.trim().toUpperCase() : '';
    const db = store.getState();

    let matchingCreds = db.webauthnCredentials.filter((c) => c.role === role);
    if (role === 'driver' && driverCode) {
      const driver = db.drivers.find((d) => d.driverCode.toUpperCase() === driverCode && d.active);
      if (!driver) {
        res.status(404).json({ error: 'Driver ID not found' });
        return;
      }
      matchingCreds = matchingCreds.filter((c) => c.userId === driver.id);
    }

    if (matchingCreds.length === 0) {
      res.status(404).json({ error: 'No biometric credential registered for this account yet' });
      return;
    }

    const challenge = createChallenge(role);
    res.json({
      challenge,
      allowCredentials: matchingCreds.map((c) => c.credentialId),
    });
  });

  app.post('/api/auth/webauthn/login', (req, res) => {
    const role: UserRole = req.body?.role === 'driver' ? 'driver' : 'owner';
    const credentialId =
      typeof req.body?.credentialId === 'string' ? req.body.credentialId.trim() : '';
    const clientDataJSON =
      typeof req.body?.clientDataJSON === 'string' ? req.body.clientDataJSON.trim() : '';
    const authenticatorData =
      typeof req.body?.authenticatorData === 'string' ? req.body.authenticatorData.trim() : '';
    const signature = typeof req.body?.signature === 'string' ? req.body.signature.trim() : '';

    if (!credentialId || !clientDataJSON || !authenticatorData || !signature) {
      res.status(400).json({ error: 'Missing WebAuthn assertion payload' });
      return;
    }

    const verified = verifyClientDataChallenge(clientDataJSON, 'webauthn.get', role);
    if (!verified.ok) {
      res.status(401).json({ error: verified.reason });
      return;
    }

    const db = store.getState();
    const cred = db.webauthnCredentials.find(
      (c) => c.credentialId === credentialId && c.role === role
    );
    if (!cred) {
      res.status(401).json({ error: 'Biometric passkey not recognized' });
      return;
    }

    if (cred.publicKeySpkiBase64) {
      const sigOk = verifyWebAuthnAssertionSignature(
        cred.publicKeySpkiBase64,
        authenticatorData,
        clientDataJSON,
        signature
      );
      if (!sigOk) {
        res.status(401).json({ error: 'Biometric signature verification failed' });
        return;
      }
    }

    const authUser = resolveAuthUser({
      userId: cred.userId,
      role: cred.role,
      exp: Date.now() + 10000,
    });
    if (!authUser) {
      res.status(401).json({ error: 'Account unavailable' });
      return;
    }

    const token = signSessionToken(authUser.id, authUser.role);
    res.json({ token, user: authUser });
  });

  // --- Fleet Dashboard Data ---
  app.get('/api/fleet/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(buildDashboardForUser(req.authUser!));
  });

  // --- Daily Trip & Fuel Entry ---
  app.post('/api/entries', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const db = store.getState();

    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
    const grossEarning = Number(req.body?.grossEarning);
    const fuelCost = Number(req.body?.fuelCost);
    const tripSummary =
      typeof req.body?.tripSummary === 'string' ? req.body.tripSummary.trim().slice(0, 140) : '';

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Valid YYYY-MM-DD date is required' });
      return;
    }
    if (!Number.isFinite(grossEarning) || grossEarning < 0 || grossEarning > 1000000) {
      res.status(400).json({ error: 'Valid gross earning is required' });
      return;
    }
    if (!Number.isFinite(fuelCost) || fuelCost < 0 || fuelCost > 500000) {
      res.status(400).json({ error: 'Valid fuel cost is required' });
      return;
    }

    let targetVehicleId =
      typeof req.body?.vehicleId === 'string' ? req.body.vehicleId.trim() : '';
    let targetDriverId =
      typeof req.body?.driverId === 'string' ? req.body.driverId.trim() : '';

    if (user.role === 'driver') {
      if (!user.assignedVehicleId) {
        res.status(403).json({ error: 'No vehicle assigned to your Driver ID' });
        return;
      }
      targetVehicleId = user.assignedVehicleId;
      targetDriverId = user.id;
    }

    const vehicle = db.vehicles.find((v) => v.id === targetVehicleId);
    if (!vehicle) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }

    if (!targetDriverId) {
      targetDriverId = vehicle.assignedDriverId || '';
    }
    const driver = db.drivers.find((d) => d.id === targetDriverId);
    if (!driver) {
      res.status(400).json({ error: 'Assigned driver not found for this vehicle' });
      return;
    }

    const split = store.computeSplit(grossEarning, fuelCost);
    const entry: TripEntry = {
      id: store.createId('ent'),
      vehicleId: vehicle.id,
      driverId: driver.id,
      date,
      grossEarning: Math.round(grossEarning * 100) / 100,
      fuelCost: Math.round(fuelCost * 100) / 100,
      netAmount: split.netAmount,
      driverShare: split.driverShare,
      ownerGrossShare: split.ownerGrossShare,
      tripSummary: tripSummary || 'Daily Shift Trip',
      loggedByRole: user.role,
      loggedByName: user.name,
      createdAt: new Date().toISOString(),
    };

    store.mutate((state) => {
      state.entries.unshift(entry);
    });

    const notification = store.addNotification({
      type: fuelCost > 0 ? 'expense' : 'trip',
      category: fuelCost > 0 ? 'fuel' : 'trip',
      vehicleId: vehicle.id,
      vehicleName: `${vehicle.name} (${vehicle.registrationNumber})`,
      amount: fuelCost > 0 ? entry.fuelCost : entry.grossEarning,
      titleEn: fuelCost > 0 ? 'Fuel & Daily Earning Logged' : 'Daily Earning Logged',
      titleHi: fuelCost > 0 ? 'ईंधन और दैनिक कमाई दर्ज' : 'दैनिक कमाई दर्ज',
      messageEn: `${user.name} logged ₹${entry.grossEarning.toLocaleString('en-IN')} earning & ₹${entry.fuelCost.toLocaleString('en-IN')} fuel on ${vehicle.name}.`,
      messageHi: `${user.name} ने ${vehicle.name} पर ₹${entry.grossEarning.toLocaleString('en-IN')} कमाई और ₹${entry.fuelCost.toLocaleString('en-IN')} ईंधन दर्ज किया।`,
      actorName: user.name,
    });

    broadcastWs(
      { type: 'entry:created', payload: entry },
      (u) => u.role === 'owner' || u.id === driver.id
    );
    broadcastWs(
      { type: 'notification:new', payload: notification },
      (u) => u.role === 'owner'
    );

    const responseEntry = user.role === 'driver' ? { ...entry, ownerGrossShare: 0 } : entry;
    res.status(201).json({ entry: responseEntry, notification });
  });

  // --- Vehicle Expenses (Service, Maintenance, Insurance, PUC) ---
  app.post('/api/expenses', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const category = req.body?.category as ExpenseCategory;
    const validCategories: ExpenseCategory[] = ['service', 'maintenance', 'insurance', 'puc'];

    if (!validCategories.includes(category)) {
      res.status(400).json({ error: 'Invalid expense category' });
      return;
    }
    if (user.role === 'driver' && (category === 'insurance' || category === 'puc')) {
      res.status(403).json({ error: 'Only Owner can log Insurance or PUC expenses' });
      return;
    }

    const vehicleId =
      user.role === 'driver'
        ? user.assignedVehicleId || ''
        : typeof req.body?.vehicleId === 'string'
          ? req.body.vehicleId.trim()
          : '';
    const amount = Number(req.body?.amount);
    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 140) : '';

    if (!vehicleId) {
      res.status(400).json({ error: 'Vehicle is required' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 2000000) {
      res.status(400).json({ error: 'Valid positive amount is required' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Valid YYYY-MM-DD date is required' });
      return;
    }

    const result = store.addExpenseRecord({
      vehicleId,
      category,
      amount: Math.round(amount * 100) / 100,
      date,
      notes: notes || `${category} expense`,
      loggedByRole: user.role,
      loggedByName: user.name,
    });

    if (!result) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }

    broadcastWs({ type: 'expense:created', payload: result.expense }, (u) => u.role === 'owner');
    broadcastWs({ type: 'notification:new', payload: result.notification }, (u) => u.role === 'owner');

    res.status(201).json(result);
  });

  // --- Vehicles & Drivers Management (Owner Only) ---
  app.post('/api/vehicles', requireAuth, requireOwner, (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
    const registrationNumber =
      typeof req.body?.registrationNumber === 'string'
        ? req.body.registrationNumber.trim().toUpperCase().slice(0, 24)
        : '';
    const model = typeof req.body?.model === 'string' ? req.body.model.trim().slice(0, 60) : '';
    const odometerKm = Number(req.body?.odometerKm || 0);
    const driverMode = req.body?.driverMode === 'new' ? 'new' : 'existing';
    const existingDriverId =
      typeof req.body?.existingDriverId === 'string' ? req.body.existingDriverId.trim() : '';

    if (!name || !registrationNumber) {
      res.status(400).json({ error: 'Vehicle name and registration number are required' });
      return;
    }

    const db = store.getState();
    if (
      db.vehicles.some(
        (v) => v.registrationNumber.toUpperCase() === registrationNumber.toUpperCase()
      )
    ) {
      res.status(409).json({ error: 'A vehicle with this registration number already exists' });
      return;
    }

    const vehicleId = store.createId('veh');
    let assignedDriverId: string | null = null;

    if (driverMode === 'new') {
      const driverName =
        typeof req.body?.newDriverName === 'string' ? req.body.newDriverName.trim().slice(0, 60) : '';
      const driverCode =
        typeof req.body?.newDriverCode === 'string'
          ? req.body.newDriverCode.trim().toUpperCase().slice(0, 16)
          : '';
      const driverPhone =
        typeof req.body?.newDriverPhone === 'string' ? req.body.newDriverPhone.trim().slice(0, 20) : '';
      const driverPin =
        typeof req.body?.newDriverPin === 'string' ? req.body.newDriverPin.trim() : '';

      if (!driverName || !driverCode || driverPin.length < 4) {
        res.status(400).json({ error: 'New driver name, Driver ID, and 4+ digit PIN are required' });
        return;
      }
      if (db.drivers.some((d) => d.driverCode.toUpperCase() === driverCode)) {
        res.status(409).json({ error: 'Driver ID already exists' });
        return;
      }

      assignedDriverId = store.createId('drv');
      const driverHash = hashPin(driverPin);
      store.mutate((state) => {
        state.drivers.push({
          id: assignedDriverId!,
          driverCode,
          name: driverName,
          phone: driverPhone || '+91',
          pinHash: driverHash,
          assignedVehicleId: vehicleId,
          active: true,
          createdAt: new Date().toISOString(),
        });
      });
    } else if (existingDriverId) {
      const drv = db.drivers.find((d) => d.id === existingDriverId);
      if (drv) {
        assignedDriverId = drv.id;
        store.mutate((state) => {
          const target = state.drivers.find((d) => d.id === existingDriverId);
          if (target) target.assignedVehicleId = vehicleId;
        });
      }
    }

    const vehicle: Vehicle = {
      id: vehicleId,
      name,
      registrationNumber,
      model: model || name,
      assignedDriverId,
      status: 'idle',
      currentLat: 19.076 + (Math.random() - 0.5) * 0.04,
      currentLng: 72.8777 + (Math.random() - 0.5) * 0.04,
      speedKmh: 0,
      headingDeg: 0,
      locationLabel: 'Depot Base',
      lastGpsAt: new Date().toISOString(),
      odometerKm: Number.isFinite(odometerKm) && odometerKm >= 0 ? Math.round(odometerKm) : 0,
      createdAt: new Date().toISOString(),
    };

    store.mutate((state) => {
      state.vehicles.push(vehicle);
    });

    broadcastWs({ type: 'vehicle:updated', payload: vehicle }, (u) => u.role === 'owner');
    res.status(201).json({ vehicle });
  });

  app.post('/api/drivers', requireAuth, requireOwner, (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
    const driverCode =
      typeof req.body?.driverCode === 'string'
        ? req.body.driverCode.trim().toUpperCase().slice(0, 16)
        : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 20) : '';
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    const assignedVehicleId =
      typeof req.body?.assignedVehicleId === 'string' && req.body.assignedVehicleId.trim()
        ? req.body.assignedVehicleId.trim()
        : null;

    if (!name || !driverCode || pin.length < 4) {
      res.status(400).json({ error: 'Driver name, Driver ID, and 4+ digit PIN are required' });
      return;
    }

    const db = store.getState();
    if (db.drivers.some((d) => d.driverCode.toUpperCase() === driverCode)) {
      res.status(409).json({ error: 'Driver ID already exists' });
      return;
    }

    const driverId = store.createId('drv');
    const pinHash = hashPin(pin);

    const driverPublic = store.mutate((state) => {
      const created = {
        id: driverId,
        driverCode,
        name,
        phone: phone || '+91',
        pinHash,
        assignedVehicleId,
        active: true,
        createdAt: new Date().toISOString(),
      };
      state.drivers.push(created);
      if (assignedVehicleId) {
        const veh = state.vehicles.find((v) => v.id === assignedVehicleId);
        if (veh) veh.assignedDriverId = driverId;
      }
      return store.toDriverPublic(created);
    });

    res.status(201).json({ driver: driverPublic });
  });

  // --- Live GPS Location & Duty Status ---
  app.patch('/api/vehicles/:id/location', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const vehicleId = String(req.params.id);

    if (user.role === 'driver' && user.assignedVehicleId !== vehicleId) {
      res.status(403).json({ error: 'Drivers can only update their assigned vehicle location' });
      return;
    }

    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const speedKmh = Number(req.body?.speedKmh ?? 0);
    const headingDeg = Number(req.body?.headingDeg ?? 0);
    const status = req.body?.status as VehicleStatus | undefined;
    const locationLabel =
      typeof req.body?.locationLabel === 'string' ? req.body.locationLabel.trim().slice(0, 80) : '';
    const odometerKm =
      req.body?.odometerKm !== undefined ? Number(req.body.odometerKm) : undefined;

    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid latitude and longitude required' });
      return;
    }

    const updated = store.mutate((db) => {
      const veh = db.vehicles.find((v) => v.id === vehicleId);
      if (!veh) return null;
      veh.currentLat = Math.round(lat * 100000) / 100000;
      veh.currentLng = Math.round(lng * 100000) / 100000;
      veh.speedKmh = Number.isFinite(speedKmh) && speedKmh >= 0 ? Math.round(speedKmh) : 0;
      veh.headingDeg = Number.isFinite(headingDeg) ? Math.round(headingDeg) % 360 : veh.headingDeg;
      if (status && ['on_duty', 'idle', 'maintenance'].includes(status)) {
        veh.status = status;
      }
      if (locationLabel) {
        veh.locationLabel = locationLabel;
      }
      if (odometerKm !== undefined && Number.isFinite(odometerKm) && odometerKm >= veh.odometerKm) {
        veh.odometerKm = Math.round(odometerKm);
      }
      veh.lastGpsAt = new Date().toISOString();
      return veh;
    });

    if (!updated) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }

    broadcastWs(
      { type: 'vehicle:location', payload: updated },
      (u) => u.role === 'owner' || u.assignedVehicleId === updated.id
    );

    res.json({ vehicle: updated });
  });

  // --- Per-Vehicle Maintenance Schedules (Owner Only) ---
  app.post('/api/schedules', requireAuth, requireOwner, (req: AuthenticatedRequest, res) => {
    const vehicleId = typeof req.body?.vehicleId === 'string' ? req.body.vehicleId.trim() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : '';
    const category = req.body?.category as ExpenseCategory;
    const dueDate = typeof req.body?.dueDate === 'string' ? req.body.dueDate.trim() : '';
    const dueOdometerKm =
      req.body?.dueOdometerKm !== undefined && req.body?.dueOdometerKm !== ''
        ? Number(req.body.dueOdometerKm)
        : null;
    const estimatedCost = Number(req.body?.estimatedCost || 0);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 140) : '';

    if (!vehicleId || !title || !['service', 'maintenance', 'insurance', 'puc'].includes(category)) {
      res.status(400).json({ error: 'Vehicle, title, and valid category are required' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      res.status(400).json({ error: 'Valid YYYY-MM-DD due date is required' });
      return;
    }

    const db = store.getState();
    if (!db.vehicles.some((v) => v.id === vehicleId)) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }

    const schedule: MaintenanceSchedule = {
      id: store.createId('sch'),
      vehicleId,
      title,
      category,
      dueDate,
      dueOdometerKm: dueOdometerKm !== null && Number.isFinite(dueOdometerKm) ? Math.round(dueOdometerKm) : null,
      estimatedCost: Number.isFinite(estimatedCost) && estimatedCost >= 0 ? Math.round(estimatedCost) : 0,
      status: 'upcoming',
      completedAt: null,
      notes,
    };

    store.mutate((state) => {
      state.schedules.unshift(schedule);
    });

    broadcastWs(
      { type: 'schedule:updated', payload: schedule },
      (u) => u.role === 'owner' || u.assignedVehicleId === vehicleId
    );
    res.status(201).json({ schedule });
  });

  app.patch('/api/schedules/:id/complete', requireAuth, requireOwner, (req: AuthenticatedRequest, res) => {
    const scheduleId = String(req.params.id);
    const actualAmount = Number(req.body?.actualAmount ?? 0);
    const date =
      typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date.trim())
        ? req.body.date.trim()
        : new Date().toISOString().slice(0, 10);

    const schedule = store.mutate((db) => {
      const item = db.schedules.find((s) => s.id === scheduleId);
      if (!item) return null;
      item.status = 'completed';
      item.completedAt = new Date().toISOString();
      return item;
    });

    if (!schedule) {
      res.status(404).json({ error: 'Schedule not found' });
      return;
    }

    let expenseResult = null;
    if (Number.isFinite(actualAmount) && actualAmount > 0) {
      expenseResult = store.addExpenseRecord({
        vehicleId: schedule.vehicleId,
        category: schedule.category,
        amount: Math.round(actualAmount * 100) / 100,
        date,
        notes: `${schedule.title} (Completed)`,
        loggedByRole: 'owner',
        loggedByName: req.authUser!.name,
      });

      if (expenseResult) {
        broadcastWs(
          { type: 'expense:created', payload: expenseResult.expense },
          (u) => u.role === 'owner'
        );
        broadcastWs(
          { type: 'notification:new', payload: expenseResult.notification },
          (u) => u.role === 'owner'
        );
      }
    }

    broadcastWs(
      { type: 'schedule:updated', payload: schedule },
      (u) => u.role === 'owner' || u.assignedVehicleId === schedule.vehicleId
    );

    res.json({ schedule, expense: expenseResult?.expense || null });
  });

  // --- Notifications ---
  app.post('/api/notifications/read-all', requireAuth, requireOwner, (_req, res) => {
    store.mutate((db) => {
      for (const n of db.notifications) {
        n.readByOwner = true;
      }
    });
    res.json({ ok: true });
  });

  // --- HTTP + WebSocket + Vite Middleware ---
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let connEntry: ConnectedSocket | null = null;

    const authTimeout = setTimeout(() => {
      if (!connEntry && ws.readyState === WebSocket.OPEN) {
        ws.close(4001, 'Auth timeout');
      }
    }, 8000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf-8')) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const payload = verifySessionToken(msg.token);
          const user = payload ? resolveAuthUser(payload) : null;
          if (!user) {
            ws.send(JSON.stringify({ type: 'auth:error', payload: 'Invalid token' }));
            ws.close(4003, 'Unauthorized');
            return;
          }
          clearTimeout(authTimeout);
          if (connEntry) activeSockets.delete(connEntry);
          connEntry = { ws, user };
          activeSockets.add(connEntry);
          ws.send(JSON.stringify({ type: 'auth:ok', payload: { role: user.role, id: user.id } }));
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (connEntry) {
        activeSockets.delete(connEntry);
      }
    });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FleetPulse server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
