import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppNotification,
  DriverPublic,
  ExpenseCategory,
  MaintenanceSchedule,
  TripEntry,
  UserRole,
  Vehicle,
  VehicleExpense,
  VehicleStatus,
} from '../src/shared/types.ts';

export interface StoredDriver {
  id: string;
  driverCode: string;
  name: string;
  phone: string;
  pinHash: string;
  assignedVehicleId: string | null;
  active: boolean;
  createdAt: string;
}

export interface StoredWebAuthnCredential {
  credentialId: string;
  publicKeySpkiBase64: string;
  userId: string;
  role: UserRole;
  label: string;
  createdAt: string;
}

export interface FleetDatabase {
  owner: {
    id: string;
    name: string;
    pinHash: string | null;
  };
  drivers: StoredDriver[];
  vehicles: Vehicle[];
  entries: TripEntry[];
  expenses: VehicleExpense[];
  schedules: MaintenanceSchedule[];
  notifications: AppNotification[];
  webauthnCredentials: StoredWebAuthnCredential[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'fleet-store.json');

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPinHash(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(pin, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derived.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derived, originalBuf);
}

function isoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function createInitialDatabase(): FleetDatabase {
  const now = new Date().toISOString();

  const vehicle1Id = 'veh-1';
  const vehicle2Id = 'veh-2';
  const driver1Id = 'drv-1';
  const driver2Id = 'drv-2';

  const d0 = isoDateOffset(0);
  const d1 = isoDateOffset(-1);
  const d2 = isoDateOffset(-2);
  const d5 = isoDateOffset(-5);
  const d18 = isoDateOffset(-18);

  const seedEntries: TripEntry[] = [
    {
      id: 'ent-1',
      vehicleId: vehicle1Id,
      driverId: driver1Id,
      date: d0,
      grossEarning: 4800,
      fuelCost: 1200,
      netAmount: 3600,
      driverShare: 1800,
      ownerGrossShare: 1800,
      tripSummary: 'Airport Pickup & City Tour (220 km)',
      loggedByRole: 'driver',
      loggedByName: 'Rajesh Sharma',
      createdAt: now,
    },
    {
      id: 'ent-2',
      vehicleId: vehicle2Id,
      driverId: driver2Id,
      date: d0,
      grossEarning: 3900,
      fuelCost: 900,
      netAmount: 3000,
      driverShare: 1500,
      ownerGrossShare: 1500,
      tripSummary: 'Corporate Outstation Drop (175 km)',
      loggedByRole: 'driver',
      loggedByName: 'Vikram Singh',
      createdAt: now,
    },
    {
      id: 'ent-3',
      vehicleId: vehicle1Id,
      driverId: driver1Id,
      date: d1,
      grossEarning: 5400,
      fuelCost: 1400,
      netAmount: 4000,
      driverShare: 2000,
      ownerGrossShare: 2000,
      tripSummary: 'Lonavala Round Trip',
      loggedByRole: 'driver',
      loggedByName: 'Rajesh Sharma',
      createdAt: now,
    },
    {
      id: 'ent-4',
      vehicleId: vehicle2Id,
      driverId: driver2Id,
      date: d1,
      grossEarning: 3400,
      fuelCost: 800,
      netAmount: 2600,
      driverShare: 1300,
      ownerGrossShare: 1300,
      tripSummary: 'BKC Full-Day Rental',
      loggedByRole: 'driver',
      loggedByName: 'Vikram Singh',
      createdAt: now,
    },
    {
      id: 'ent-5',
      vehicleId: vehicle1Id,
      driverId: driver1Id,
      date: d2,
      grossEarning: 4200,
      fuelCost: 1100,
      netAmount: 3100,
      driverShare: 1550,
      ownerGrossShare: 1550,
      tripSummary: 'Pune Express Transfer',
      loggedByRole: 'owner',
      loggedByName: 'Fleet Owner',
      createdAt: now,
    },
    {
      id: 'ent-6',
      vehicleId: vehicle2Id,
      driverId: driver2Id,
      date: d5,
      grossEarning: 4600,
      fuelCost: 1000,
      netAmount: 3600,
      driverShare: 1800,
      ownerGrossShare: 1800,
      tripSummary: 'Nashik Day Charter',
      loggedByRole: 'driver',
      loggedByName: 'Vikram Singh',
      createdAt: now,
    },
    {
      id: 'ent-7',
      vehicleId: vehicle1Id,
      driverId: driver1Id,
      date: d18,
      grossEarning: 6200,
      fuelCost: 1600,
      netAmount: 4600,
      driverShare: 2300,
      ownerGrossShare: 2300,
      tripSummary: 'Mahabaleshwar Weekend Package',
      loggedByRole: 'owner',
      loggedByName: 'Fleet Owner',
      createdAt: now,
    },
  ];

  const seedExpenses: VehicleExpense[] = [
    {
      id: 'exp-1',
      vehicleId: vehicle1Id,
      category: 'service',
      amount: 1450,
      date: d2,
      notes: '10,000 km synthetic oil & filter service',
      loggedByRole: 'owner',
      loggedByName: 'Fleet Owner',
      createdAt: now,
    },
    {
      id: 'exp-2',
      vehicleId: vehicle2Id,
      category: 'maintenance',
      amount: 850,
      date: d1,
      notes: 'Front brake pad cleaning & wheel alignment',
      loggedByRole: 'owner',
      loggedByName: 'Fleet Owner',
      createdAt: now,
    },
    {
      id: 'exp-3',
      vehicleId: vehicle1Id,
      category: 'insurance',
      amount: 2400,
      date: d18,
      notes: 'Comprehensive commercial passenger vehicle policy',
      loggedByRole: 'owner',
      loggedByName: 'Fleet Owner',
      createdAt: now,
    },
    {
      id: 'exp-4',
      vehicleId: vehicle2Id,
      category: 'puc',
      amount: 350,
      date: d5,
      notes: '6-month PUC emission certificate renewal',
      loggedByRole: 'owner',
      loggedByName: 'Fleet Owner',
      createdAt: now,
    },
  ];

  const seedSchedules: MaintenanceSchedule[] = [
    {
      id: 'sch-1',
      vehicleId: vehicle1Id,
      title: 'Periodic Engine & AC Service',
      category: 'service',
      dueDate: isoDateOffset(12),
      dueOdometerKm: 65000,
      estimatedCost: 4200,
      status: 'upcoming',
      completedAt: null,
      notes: 'Check AC compressor belt and coolant levels',
    },
    {
      id: 'sch-2',
      vehicleId: vehicle1Id,
      title: 'PUC Certificate Renewal',
      category: 'puc',
      dueDate: isoDateOffset(5),
      dueOdometerKm: null,
      estimatedCost: 350,
      status: 'upcoming',
      completedAt: null,
      notes: 'Authorized emission testing center',
    },
    {
      id: 'sch-3',
      vehicleId: vehicle2Id,
      title: 'Commercial Insurance Renewal',
      category: 'insurance',
      dueDate: isoDateOffset(24),
      dueOdometerKm: null,
      estimatedCost: 18500,
      status: 'upcoming',
      completedAt: null,
      notes: 'Zero-dep commercial taxi renewal',
    },
    {
      id: 'sch-4',
      vehicleId: vehicle2Id,
      title: 'Tyre Rotation & Balancing',
      category: 'maintenance',
      dueDate: isoDateOffset(-2),
      dueOdometerKm: 44000,
      estimatedCost: 1200,
      status: 'upcoming',
      completedAt: null,
      notes: 'Due immediately before next highway trip',
    },
  ];

  const seedNotifications: AppNotification[] = [
    {
      id: 'not-1',
      type: 'trip',
      category: 'fuel',
      vehicleId: vehicle1Id,
      vehicleName: 'Innova Crysta (MH-02-TR-4401)',
      amount: 1200,
      titleEn: 'Fuel & Daily Earning Logged',
      titleHi: 'ईंधन और दैनिक कमाई दर्ज',
      messageEn: 'Rajesh Sharma logged ₹4,800 earning and ₹1,200 fuel.',
      messageHi: 'राजेश शर्मा ने ₹4,800 कमाई और ₹1,200 ईंधन दर्ज किया।',
      actorName: 'Rajesh Sharma',
      createdAt: now,
      readByOwner: false,
    },
    {
      id: 'not-2',
      type: 'expense',
      category: 'maintenance',
      vehicleId: vehicle2Id,
      vehicleName: 'Swift Dzire Tour (MH-02-TR-7812)',
      amount: 850,
      titleEn: 'Maintenance Charge Recorded',
      titleHi: 'मेंटेनेंस खर्च दर्ज',
      messageEn: '₹850 logged for front brake cleaning & alignment.',
      messageHi: 'ब्रेक क्लीनिंग और अलाइनमेंट के लिए ₹850 दर्ज।',
      actorName: 'Fleet Owner',
      createdAt: now,
      readByOwner: false,
    },
  ];

  return {
    owner: {
      id: 'owner-1',
      name: 'Fleet Owner',
      pinHash: null,
    },
    drivers: [
      {
        id: driver1Id,
        driverCode: 'DRV-101',
        name: 'Rajesh Sharma',
        phone: '+91 98201 44101',
        pinHash: '', // Set during first-run setup or by owner
        assignedVehicleId: vehicle1Id,
        active: true,
        createdAt: now,
      },
      {
        id: driver2Id,
        driverCode: 'DRV-102',
        name: 'Vikram Singh',
        phone: '+91 98201 44102',
        pinHash: '',
        assignedVehicleId: vehicle2Id,
        active: true,
        createdAt: now,
      },
    ],
    vehicles: [
      {
        id: vehicle1Id,
        name: 'Innova Crysta',
        registrationNumber: 'MH-02-TR-4401',
        model: 'Toyota Innova Crysta 2023',
        assignedDriverId: driver1Id,
        status: 'on_duty',
        currentLat: 19.076,
        currentLng: 72.8777,
        speedKmh: 42,
        headingDeg: 65,
        locationLabel: 'Western Express Hwy, Mumbai',
        lastGpsAt: now,
        odometerKm: 63420,
        createdAt: now,
      },
      {
        id: vehicle2Id,
        name: 'Swift Dzire Tour',
        registrationNumber: 'MH-02-TR-7812',
        model: 'Maruti Dzire Tour S 2024',
        assignedDriverId: driver2Id,
        status: 'on_duty',
        currentLat: 19.1136,
        currentLng: 72.8697,
        speedKmh: 28,
        headingDeg: 140,
        locationLabel: 'Andheri East · Airport Road',
        lastGpsAt: now,
        odometerKm: 44180,
        createdAt: now,
      },
    ],
    entries: seedEntries,
    expenses: seedExpenses,
    schedules: seedSchedules,
    notifications: seedNotifications,
    webauthnCredentials: [],
  };
}

class StoreManager {
  private db: FleetDatabase;

  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        this.db = JSON.parse(raw) as FleetDatabase;
      } catch {
        this.db = createInitialDatabase();
        this.persist();
      }
    } else {
      this.db = createInitialDatabase();
      this.persist();
    }
  }

  private persist(): void {
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.db, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  }

  getState(): FleetDatabase {
    return this.db;
  }

  mutate<T>(fn: (db: FleetDatabase) => T): T {
    const result = fn(this.db);
    this.persist();
    return result;
  }

  toDriverPublic(driver: StoredDriver): DriverPublic {
    const hasBiometric = this.db.webauthnCredentials.some(
      (c) => c.role === 'driver' && c.userId === driver.id
    );
    return {
      id: driver.id,
      driverCode: driver.driverCode,
      name: driver.name,
      phone: driver.phone,
      assignedVehicleId: driver.assignedVehicleId,
      active: driver.active,
      hasBiometric,
      createdAt: driver.createdAt,
    };
  }

  computeSplit(grossEarning: number, fuelCost: number) {
    const netAmount = Math.round((grossEarning - fuelCost) * 100) / 100;
    const driverShare = Math.round(netAmount * 0.5 * 100) / 100;
    const ownerGrossShare = Math.round((netAmount - driverShare) * 100) / 100;
    return { netAmount, driverShare, ownerGrossShare };
  }

  createId(prefix: string): string {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }

  addNotification(input: Omit<AppNotification, 'id' | 'createdAt' | 'readByOwner'>): AppNotification {
    const notification: AppNotification = {
      ...input,
      id: this.createId('not'),
      createdAt: new Date().toISOString(),
      readByOwner: false,
    };
    this.mutate((db) => {
      db.notifications.unshift(notification);
      if (db.notifications.length > 100) {
        db.notifications = db.notifications.slice(0, 100);
      }
    });
    return notification;
  }

  updateVehicleStatus(vehicleId: string, status: VehicleStatus): Vehicle | null {
    return this.mutate((db) => {
      const veh = db.vehicles.find((v) => v.id === vehicleId);
      if (!veh) return null;
      veh.status = status;
      return veh;
    });
  }

  addExpenseRecord(params: {
    vehicleId: string;
    category: ExpenseCategory;
    amount: number;
    date: string;
    notes: string;
    loggedByRole: UserRole;
    loggedByName: string;
  }): { expense: VehicleExpense; notification: AppNotification } | null {
    const veh = this.db.vehicles.find((v) => v.id === params.vehicleId);
    if (!veh) return null;

    const expense: VehicleExpense = {
      id: this.createId('exp'),
      vehicleId: params.vehicleId,
      category: params.category,
      amount: params.amount,
      date: params.date,
      notes: params.notes,
      loggedByRole: params.loggedByRole,
      loggedByName: params.loggedByName,
      createdAt: new Date().toISOString(),
    };

    const catLabels: Record<ExpenseCategory, { en: string; hi: string }> = {
      service: { en: 'Service Charge', hi: 'सर्विस चार्ज' },
      maintenance: { en: 'Maintenance Charge', hi: 'मेंटेनेंस चार्ज' },
      insurance: { en: 'Insurance Cost', hi: 'बीमा खर्च' },
      puc: { en: 'PUC Cost', hi: 'पीयूसी खर्च' },
    };

    const notification: AppNotification = {
      id: this.createId('not'),
      type: 'expense',
      category: params.category,
      vehicleId: veh.id,
      vehicleName: `${veh.name} (${veh.registrationNumber})`,
      amount: params.amount,
      titleEn: `New ${catLabels[params.category].en}`,
      titleHi: `नया ${catLabels[params.category].hi}`,
      messageEn: `${params.loggedByName} logged ₹${params.amount.toLocaleString('en-IN')} for ${veh.name}.`,
      messageHi: `${params.loggedByName} ने ${veh.name} के लिए ₹${params.amount.toLocaleString('en-IN')} दर्ज किया।`,
      actorName: params.loggedByName,
      createdAt: new Date().toISOString(),
      readByOwner: false,
    };

    this.mutate((db) => {
      db.expenses.unshift(expense);
      db.notifications.unshift(notification);
      if (db.notifications.length > 100) {
        db.notifications = db.notifications.slice(0, 100);
      }
    });

    return { expense, notification };
  }
}

export const store = new StoreManager();
