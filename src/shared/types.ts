export type UserRole = 'owner' | 'driver';
export type Language = 'en' | 'hi';

export type VehicleStatus = 'on_duty' | 'idle' | 'maintenance';
export type ExpenseCategory = 'service' | 'maintenance' | 'insurance' | 'puc';

export interface Vehicle {
  id: string;
  name: string;
  registrationNumber: string;
  model: string;
  assignedDriverId: string | null;
  status: VehicleStatus;
  currentLat: number;
  currentLng: number;
  speedKmh: number;
  headingDeg: number;
  locationLabel: string;
  lastGpsAt: string;
  odometerKm: number;
  createdAt: string;
}

export interface DriverPublic {
  id: string;
  driverCode: string;
  name: string;
  phone: string;
  assignedVehicleId: string | null;
  active: boolean;
  hasBiometric: boolean;
  createdAt: string;
}

export interface TripEntry {
  id: string;
  vehicleId: string;
  driverId: string;
  date: string; // YYYY-MM-DD
  grossEarning: number;
  fuelCost: number;
  netAmount: number; // grossEarning - fuelCost
  driverShare: number; // 50% of netAmount
  ownerGrossShare: number; // 50% of netAmount
  tripSummary: string;
  loggedByRole: UserRole;
  loggedByName: string;
  createdAt: string;
}

export interface VehicleExpense {
  id: string;
  vehicleId: string;
  category: ExpenseCategory;
  amount: number;
  date: string; // YYYY-MM-DD
  notes: string;
  loggedByRole: UserRole;
  loggedByName: string;
  createdAt: string;
}

export interface MaintenanceSchedule {
  id: string;
  vehicleId: string;
  title: string;
  category: ExpenseCategory;
  dueDate: string; // YYYY-MM-DD
  dueOdometerKm: number | null;
  estimatedCost: number;
  status: 'upcoming' | 'completed';
  completedAt: string | null;
  notes: string;
}

export interface AppNotification {
  id: string;
  type: 'expense' | 'trip' | 'gps' | 'maintenance';
  category?: string;
  vehicleId: string;
  vehicleName: string;
  amount?: number;
  titleEn: string;
  titleHi: string;
  messageEn: string;
  messageHi: string;
  actorName: string;
  createdAt: string;
  readByOwner: boolean;
}

export interface AuthUser {
  id: string;
  role: UserRole;
  name: string;
  driverCode?: string;
  assignedVehicleId?: string | null;
  hasBiometric: boolean;
}

export interface AuthStatusResponse {
  ownerConfigured: boolean;
  ownerName: string;
  hasEnvOwnerPin: boolean;
  drivers: Array<{
    driverCode: string;
    name: string;
    hasBiometric: boolean;
  }>;
}

export interface FleetDashboardPayload {
  user: AuthUser;
  vehicles: Vehicle[];
  drivers: DriverPublic[];
  entries: TripEntry[];
  expenses: VehicleExpense[];
  schedules: MaintenanceSchedule[];
  notifications: AppNotification[];
}

export interface WsServerMessage {
  type:
    | 'auth:ok'
    | 'auth:error'
    | 'notification:new'
    | 'entry:created'
    | 'expense:created'
    | 'vehicle:location'
    | 'vehicle:updated'
    | 'schedule:updated';
  payload: unknown;
}
