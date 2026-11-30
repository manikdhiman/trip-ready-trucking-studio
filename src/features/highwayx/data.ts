export type TripStatus = "Assigned" | "Active" | "Complete" | "Cancelled";
export type ReportPeriod = "This week" | "This month" | "This year" | "All available";

export type HighwayTrip = {
  id: string;
  tripNo: string;
  loadNo: string;
  driverIds: string[];
  status: TripStatus;
  truck: string;
  trailer: string;
  startAt: string;
  finishAt: string;
  origin: string;
  destination: string;
  isBorderCrossing: boolean;
  distanceRemaining: number;
  eta: string;
  stops: { city: string; detail: string; time: string; complete: boolean }[];
};

export type HighwayDriver = {
  id: string;
  name: string;
  initials: string;
  phone: string;
  email: string;
  truck: string;
  license: string;
  status: "On road" | "Available" | "Off duty";
};

export type HighwayExpense = {
  id: string;
  tripId: string;
  date: string;
  location: string;
  kind: "Fuel" | "Other";
  description: string;
  quantity?: string;
  amount: number;
  currency: "USD" | "CAD";
};

export const seedDrivers: HighwayDriver[] = [
  {
    id: "drv-aaron",
    name: "Aaron Mitchell",
    initials: "AM",
    phone: "+1 (416) 555-0184",
    email: "aaron.mitchell@highwayx.example",
    truck: "284",
    license: "ON-A2394-88421",
    status: "On road",
  },
  {
    id: "drv-marcus",
    name: "Marcus Reed",
    initials: "MR",
    phone: "+1 (647) 555-0127",
    email: "marcus.reed@highwayx.example",
    truck: "317",
    license: "ON-B7416-22809",
    status: "On road",
  },
  {
    id: "drv-sofia",
    name: "Sofia Chen",
    initials: "SC",
    phone: "+1 (905) 555-0148",
    email: "sofia.chen@highwayx.example",
    truck: "196",
    license: "ON-C1968-44027",
    status: "Available",
  },
  {
    id: "drv-james",
    name: "James Carter",
    initials: "JC",
    phone: "+1 (519) 555-0166",
    email: "james.carter@highwayx.example",
    truck: "228",
    license: "ON-D8821-70134",
    status: "Off duty",
  },
];

export const seedTrips: HighwayTrip[] = [
  {
    id: "trip-1048",
    tripNo: "HX-1048",
    loadNo: "LD-8261",
    driverIds: ["drv-aaron", "drv-marcus"],
    status: "Active",
    truck: "284",
    trailer: "6107",
    startAt: "Nov 27, 2026 · 06:30 AM",
    finishAt: "Nov 29, 2026 · 04:00 PM",
    origin: "Mississauga, ON",
    destination: "Chicago, IL",
    isBorderCrossing: true,
    distanceRemaining: 428,
    eta: "Today, 5:40 PM",
    stops: [
      { city: "Mississauga, ON", detail: "HighwayX yard · Pick-up", time: "Nov 27 · 6:30 AM", complete: true },
      { city: "Windsor, ON", detail: "Fuel stop · Flying J", time: "Nov 28 · 10:15 AM", complete: true },
      { city: "Detroit, MI", detail: "Ambassador Bridge · Border", time: "Nov 28 · 12:45 PM", complete: false },
      { city: "Chicago, IL", detail: "Northline Distribution · Delivery", time: "Nov 28 · 5:40 PM", complete: false },
    ],
  },
  {
    id: "trip-1052",
    tripNo: "HX-1052",
    loadNo: "LD-8297",
    driverIds: ["drv-aaron"],
    status: "Assigned",
    truck: "284",
    trailer: "6112",
    startAt: "Nov 30, 2026 · 07:00 AM",
    finishAt: "Dec 01, 2026 · 03:30 PM",
    origin: "Brampton, ON",
    destination: "Cleveland, OH",
    isBorderCrossing: true,
    distanceRemaining: 0,
    eta: "Nov 30, 7:00 AM",
    stops: [
      { city: "Brampton, ON", detail: "Warehouse 4 · Pick-up", time: "Nov 30 · 7:00 AM", complete: false },
      { city: "Cleveland, OH", detail: "Lakefront Freight · Delivery", time: "Dec 01 · 3:30 PM", complete: false },
    ],
  },
  {
    id: "trip-1054",
    tripNo: "HX-1054",
    loadNo: "LD-8310",
    driverIds: ["drv-sofia"],
    status: "Assigned",
    truck: "196",
    trailer: "6044",
    startAt: "Nov 29, 2026 · 08:00 AM",
    finishAt: "Nov 30, 2026 · 01:00 PM",
    origin: "Toronto, ON",
    destination: "Montreal, QC",
    isBorderCrossing: false,
    distanceRemaining: 0,
    eta: "Nov 29, 8:00 AM",
    stops: [
      { city: "Toronto, ON", detail: "Cedar Street Foods · Pick-up", time: "Nov 29 · 8:00 AM", complete: false },
      { city: "Montreal, QC", detail: "Marché Central · Delivery", time: "Nov 30 · 1:00 PM", complete: false },
    ],
  },
  {
    id: "trip-1041",
    tripNo: "HX-1041",
    loadNo: "LD-8194",
    driverIds: ["drv-marcus", "drv-aaron"],
    status: "Complete",
    truck: "317",
    trailer: "6078",
    startAt: "Nov 24, 2026 · 05:45 AM",
    finishAt: "Nov 26, 2026 · 02:10 PM",
    origin: "Hamilton, ON",
    destination: "Pittsburgh, PA",
    isBorderCrossing: true,
    distanceRemaining: 0,
    eta: "Delivered Nov 26",
    stops: [
      { city: "Hamilton, ON", detail: "Industrial Park · Pick-up", time: "Nov 24 · 5:45 AM", complete: true },
      { city: "Pittsburgh, PA", detail: "Keystone Supply · Delivery", time: "Nov 26 · 2:10 PM", complete: true },
    ],
  },
];

export const seedExpenses: HighwayExpense[] = [
  {
    id: "exp-1",
    tripId: "trip-1048",
    date: "2026-11-27",
    location: "London, ON",
    kind: "Fuel",
    description: "Diesel · Shell Truck Stop",
    quantity: "462 L",
    amount: 684.32,
    currency: "CAD",
  },
  {
    id: "exp-2",
    tripId: "trip-1048",
    date: "2026-11-28",
    location: "Windsor, ON",
    kind: "Other",
    description: "Bridge toll",
    amount: 28.5,
    currency: "CAD",
  },
  {
    id: "exp-3",
    tripId: "trip-1041",
    date: "2026-11-25",
    location: "Erie, PA",
    kind: "Fuel",
    description: "Diesel · Pilot Travel Center",
    quantity: "116 gal",
    amount: 348.9,
    currency: "USD",
  },
];

export const seedActivity = [
  { person: "Dana Brooks", action: "Assigned Marcus Reed to HX-1048", time: "Today, 8:42 AM" },
  { person: "You", action: "Updated delivery window for HX-1052", time: "Today, 8:16 AM" },
  { person: "Aaron Mitchell", action: "Uploaded fuel receipt · HX-1048", time: "Yesterday, 6:08 PM" },
  { person: "Dana Brooks", action: "Created trip HX-1054", time: "Yesterday, 2:32 PM" },
];

const millisecondsPerDay = 24 * 60 * 60 * 1000;

export function isExpenseVisibleWithin15Days(expenseDate: string, now: Date): boolean {
  const expenseDay = Date.parse(`${expenseDate}T00:00:00.000Z`);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const ageInDays = Math.floor((today - expenseDay) / millisecondsPerDay);

  return Number.isFinite(expenseDay) && ageInDays >= 0 && ageInDays <= 15;
}

export function isExpenseInReportPeriod(expenseDate: string, period: ReportPeriod, now: Date): boolean {
  const expense = new Date(`${expenseDate}T00:00:00.000Z`);
  if (!Number.isFinite(expense.getTime())) return false;

  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const expenseDay = Date.UTC(expense.getUTCFullYear(), expense.getUTCMonth(), expense.getUTCDate());
  const ageInDays = Math.floor((today - expenseDay) / millisecondsPerDay);
  if (ageInDays < 0) return false;
  if (period === "All available") return true;
  if (period === "This week") return ageInDays < 7;
  if (period === "This month") {
    return expense.getUTCFullYear() === now.getUTCFullYear() && expense.getUTCMonth() === now.getUTCMonth();
  }
  return expense.getUTCFullYear() === now.getUTCFullYear();
}