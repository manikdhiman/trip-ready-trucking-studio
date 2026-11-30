import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bell,
  Box,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  CloudUpload,
  FileCheck2,
  FileText,
  Fuel,
  Headphones,
  Image,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Map,
  MapPin,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Navigation,
  PackageCheck,
  Paperclip,
  Plus,
  Route,
  Send,
  Settings2,
  ShieldCheck,
  Truck,
  Upload,
  UserRound,
  Users,
  Video,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  isExpenseVisibleWithin15Days,
  seedActivity,
  seedDrivers,
  seedExpenses,
  seedTrips,
  type HighwayDriver,
  type HighwayExpense,
  type HighwayTrip,
  type ReportPeriod,
  type TripStatus,
  isExpenseInReportPeriod,
} from "@/features/highwayx/data";

type WorkspaceRole = "driver" | "admin";
type DriverSection = "Home" | "My Loads" | "Route" | "Message" | "More";
type AdminSection = "Dashboard" | "Trips" | "Drivers" | "Photo Bank" | "Reports" | "Messages";
type LoadTab = "Assigned" | "Active" | "Complete";
type ExpenseFormKind = "fuel" | "other";

type ChatMessage = {
  id: string;
  sender: string;
  text: string;
  time: string;
  mine: boolean;
};

type Checkpoint = {
  id: string;
  label: string;
  instruction: string;
  requiredCount: number;
  accept: string;
  optionalForNoBorder?: boolean;
};

const driverNavigation: { label: DriverSection; icon: typeof Truck }[] = [
  { label: "Home", icon: LayoutDashboard },
  { label: "My Loads", icon: Box },
  { label: "Route", icon: Route },
  { label: "Message", icon: MessageCircle },
  { label: "More", icon: MoreHorizontal },
];

const adminNavigation: { label: AdminSection; icon: typeof Truck }[] = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Trips", icon: Route },
  { label: "Drivers", icon: Users },
  { label: "Photo Bank", icon: Image },
  { label: "Reports", icon: ClipboardList },
  { label: "Messages", icon: MessageCircle },
];

const checkpoints: Checkpoint[] = [
  {
    id: "yard",
    label: "In Yard",
    instruction: "Truck & trailer photos · 4 required before departure",
    requiredCount: 4,
    accept: "image/*",
  },
  {
    id: "picked",
    label: "Picked Up",
    instruction: "Bill of lading and load documents",
    requiredCount: 1,
    accept: ".pdf,image/*",
  },
  {
    id: "border",
    label: "Border",
    instruction: "ACE / ACI e-manifest",
    requiredCount: 1,
    accept: ".pdf,image/*",
    optionalForNoBorder: true,
  },
  {
    id: "delivery",
    label: "At Delivery",
    instruction: "1 seal-break video + 2 door-open photos",
    requiredCount: 3,
    accept: "video/*,image/*",
  },
  {
    id: "delivered",
    label: "Delivered",
    instruction: "Proof of delivery (POD)",
    requiredCount: 1,
    accept: ".pdf,image/*",
  },
];

const initialUploads: Record<string, number> = {
  "trip-1048:yard": 4,
  "trip-1048:picked": 1,
  "trip-1041:yard": 4,
  "trip-1041:picked": 1,
  "trip-1041:border": 1,
  "trip-1041:delivery": 3,
  "trip-1041:delivered": 1,
};

const initialChat: ChatMessage[] = [
  { id: "chat-1", sender: "Dana · Dispatch", text: "Morning Aaron. Your Chicago delivery is confirmed for 5:40 PM.", time: "8:12 AM", mine: false },
  { id: "chat-2", sender: "You", text: "Copy that. I’m heading to the Windsor fuel stop now.", time: "8:18 AM", mine: true },
  { id: "chat-3", sender: "Dana · Dispatch", text: "Great. Send the border documents once you’re through.", time: "8:21 AM", mine: false },
];

const initialInstructions: Record<string, string> = {
  "drv-aaron": "Stop at the Flying J in Windsor before the bridge. Fill to ¾ tank, then send the ACE manifest to dispatch.",
  "drv-marcus": "Keep the reefer at 2°C. Check in with dispatch before crossing.",
  "drv-sofia": "Use the north entrance at pickup. No border crossing on this load.",
  "drv-james": "No active trip instructions.",
};

const sampleMedia = [
  { id: "media-1", name: "Yard inspection · front and sides", type: "Photo", tripId: "trip-1048", driverId: "drv-aaron", date: "Nov 27, 2026", format: "JPG" },
  { id: "media-2", name: "Signed bill of lading", type: "Document", tripId: "trip-1048", driverId: "drv-aaron", date: "Nov 27, 2026", format: "PDF" },
  { id: "media-3", name: "Fuel receipt · Windsor", type: "Document", tripId: "trip-1048", driverId: "drv-aaron", date: "Nov 28, 2026", format: "PDF" },
  { id: "media-4", name: "Seal check at delivery", type: "Video", tripId: "trip-1041", driverId: "drv-marcus", date: "Nov 26, 2026", format: "MP4" },
  { id: "media-5", name: "Proof of delivery", type: "Document", tripId: "trip-1041", driverId: "drv-marcus", date: "Nov 26, 2026", format: "PDF" },
];

const currentDateLabel = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
}).format(new Date());
const currentWeekday = currentDateLabel.split(",")[0]?.toUpperCase() ?? "TODAY";

function makeCsvDownload(fileName: string, rows: (string | number)[][]) {
  const contents = rows
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadDemoFile(fileName: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function shortTime() {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date());
}

function getDriverName(driverId: string, drivers: HighwayDriver[]) {
  return drivers.find((driver) => driver.id === driverId)?.name ?? "Unassigned";
}

function getTripDrivers(trip: HighwayTrip, drivers: HighwayDriver[]) {
  return trip.driverIds.map((driverId) => getDriverName(driverId, drivers)).join(" & ");
}

function getVisibleExpenses(expenses: HighwayExpense[]) {
  const now = new Date();
  return expenses.filter((expense) => isExpenseVisibleWithin15Days(expense.date, now));
}

function formatCurrency(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
}

function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <div className={`hx-brand ${small ? "hx-brand--small" : ""}`}>
      <span className="hx-brand__mark" aria-hidden="true"><Route /></span>
      <span className="hx-brand__name">Highway<span>X</span></span>
    </div>
  );
}

function StatusPill({ status }: { status: TripStatus | HighwayDriver["status"] }) {
  const statusClass = status.toLowerCase().replaceAll(" ", "-");
  return <span className={`hx-status hx-status--${statusClass}`}>{status}</span>;
}

function PageHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="hx-page-heading">
      <div>
        {eyebrow && <p className="hx-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="hx-page-heading__description">{description}</p>}
      </div>
      {actions && <div className="hx-page-heading__actions">{actions}</div>}
    </div>
  );
}

function UploadField({
  label,
  accept,
  multiple = true,
  onFiles,
}: {
  label: string;
  accept: string;
  multiple?: boolean;
  onFiles: (count: number) => void;
}) {
  return (
    <label className="hx-upload-field">
      <CloudUpload aria-hidden="true" />
      <span>{label}</span>
      <input
        aria-label={label}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={(event) => {
          const count = event.currentTarget.files?.length ?? 0;
          if (count > 0) onFiles(count);
          event.currentTarget.value = "";
        }}
      />
    </label>
  );
}

export function HighwayXApp() {
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [loginRole, setLoginRole] = useState<WorkspaceRole>("driver");
  const [driverSection, setDriverSection] = useState<DriverSection>("Home");
  const [adminSection, setAdminSection] = useState<AdminSection>("Dashboard");
  const [loadTab, setLoadTab] = useState<LoadTab>("Assigned");
  const [messageTab, setMessageTab] = useState<"Chat" | "Trip Instructions">("Chat");
  const [trips, setTrips] = useState<HighwayTrip[]>(seedTrips);
  const [drivers, setDrivers] = useState<HighwayDriver[]>(seedDrivers);
  const [expenses, setExpenses] = useState<HighwayExpense[]>(seedExpenses);
  const [uploads, setUploads] = useState<Record<string, number>>(initialUploads);
  const [selectedTripId, setSelectedTripId] = useState("trip-1048");
  const [tripDetailId, setTripDetailId] = useState<string | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState("drv-aaron");
  const [selectedAdminTripId, setSelectedAdminTripId] = useState<string | null>(null);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [tripForm, setTripForm] = useState({ origin: "", destination: "", primaryDriver: "drv-sofia", secondaryDriver: "" });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(initialChat);
  const [chatDraft, setChatDraft] = useState("");
  const [instructions, setInstructions] = useState<Record<string, string>>(initialInstructions);
  const [instructionDraft, setInstructionDraft] = useState(initialInstructions["drv-aaron"] ?? "");
  const [notice, setNotice] = useState("");
  const [activity, setActivity] = useState(seedActivity);
  const [expenseFormKind, setExpenseFormKind] = useState<ExpenseFormKind>("fuel");
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [mediaTripFilter, setMediaTripFilter] = useState("all");
  const [mediaDriverFilter, setMediaDriverFilter] = useState("all");
  const [reportTab, setReportTab] = useState("Expenses by trip");
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>("This week");
  const [reportTripFilter, setReportTripFilter] = useState("all");
  const [mobileAdminMenuOpen, setMobileAdminMenuOpen] = useState(false);
  const [driverProfileEditing, setDriverProfileEditing] = useState(false);
  const [driverProfileDraft, setDriverProfileDraft] = useState({ phone: "", email: "" });
  const [driverDocumentCount, setDriverDocumentCount] = useState(0);

  const visibleTrips = useMemo(() => trips.filter((trip) => trip.status !== "Cancelled"), [trips]);
  const activeTrip = trips.find((trip) => trip.status === "Active" && trip.driverIds.includes("drv-aaron")) ?? trips.find((trip) => trip.status === "Active") ?? trips[0];
  const selectedTrip = trips.find((trip) => trip.id === (tripDetailId ?? selectedTripId)) ?? activeTrip;
  const selectedAdminTrip = trips.find((trip) => trip.id === selectedAdminTripId) ?? null;
  const selectedDriver = drivers.find((driver) => driver.id === selectedDriverId) ?? drivers[0];
  const driverTrips = trips.filter((trip) => trip.driverIds.includes("drv-aaron"));
  const selectedDriverTrips = trips.filter((trip) => trip.driverIds.includes(selectedDriverId));
  const recentExpenses = getVisibleExpenses(expenses);
  const reportExpenses = expenses.filter((expense) =>
    (reportTripFilter === "all" || expense.tripId === reportTripFilter)
    && isExpenseInReportPeriod(expense.date, reportPeriod, new Date()),
  );
  const reportTrips = visibleTrips.filter((trip) => reportTripFilter === "all" || trip.id === reportTripFilter);
  const driverCounts = {
    Assigned: driverTrips.filter((trip) => trip.status === "Assigned").length,
    Active: driverTrips.filter((trip) => trip.status === "Active").length,
    Complete: driverTrips.filter((trip) => trip.status === "Complete").length,
  };
  const selectedTripExpenses = recentExpenses.filter((expense) => expense.tripId === selectedTrip?.id);
  const selectedMedia = sampleMedia.find((media) => media.id === selectedMediaId) ?? null;
  const filteredMedia = sampleMedia.filter((media) =>
    (mediaTripFilter === "all" || media.tripId === mediaTripFilter)
    && (mediaDriverFilter === "all" || media.driverId === mediaDriverFilter),
  );
  const fileUploadsFor = (tripId: string, checkpointId: string) => uploads[`${tripId}:${checkpointId}`] ?? 0;
  const logActivity = (person: string, action: string) => {
    setActivity((current) => [{ person, action, time: `Today, ${shortTime()}` }, ...current]);
  };

  const addFiles = (tripId: string, checkpointId: string, count: number) => {
    setUploads((current) => ({
      ...current,
      [`${tripId}:${checkpointId}`]: (current[`${tripId}:${checkpointId}`] ?? 0) + count,
    }));
    setNotice("Files added to the trip record.");
  };

  const handleLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRole(loginRole);
    setNotice(loginRole === "driver" ? "Welcome back, Aaron." : "Welcome to dispatch.");
  };

  const openTrip = (tripId: string) => {
    setSelectedTripId(tripId);
    setTripDetailId(tripId);
    setDriverSection("My Loads");
  };

  const startTrip = () => {
    if (!selectedTrip || fileUploadsFor(selectedTrip.id, "yard") < 4) return;
    setTrips((current) => current.map((trip) => trip.id === selectedTrip.id ? { ...trip, status: "Active" } : trip));
    setSelectedTripId(selectedTrip.id);
    logActivity("Aaron Mitchell", `Started trip ${selectedTrip.tripNo}`);
    setNotice(`${selectedTrip.tripNo} is now active.`);
  };

  const sendMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = chatDraft.trim();
    if (!text) return;
    setChatMessages((current) => [...current, { id: `chat-${Date.now()}`, sender: "You", text, time: shortTime(), mine: true }]);
    setChatDraft("");
    setNotice("Message sent to dispatch.");
    if (role === "admin") logActivity("Dispatch", "Sent a message to Aaron Mitchell");
  };

  const saveInstructions = () => {
    setInstructions((current) => ({ ...current, [selectedDriverId]: instructionDraft }));
    logActivity("Dispatch", `Updated trip instructions for ${getDriverName(selectedDriverId, drivers)}`);
    setNotice("Trip instructions saved.");
  };

  const updateTripForm = (field: keyof typeof tripForm, value: string) => {
    setTripForm((current) => ({ ...current, [field]: value }));
  };

  const openTripEditor = (trip: HighwayTrip) => {
    setSelectedAdminTripId(trip.id);
    setCreateTripOpen(false);
    setTripForm({
      origin: trip.origin,
      destination: trip.destination,
      primaryDriver: trip.driverIds[0] ?? "",
      secondaryDriver: trip.driverIds[1] ?? "",
    });
  };

  const openTripCreator = () => {
    setCreateTripOpen(true);
    setSelectedAdminTripId(null);
    setTripForm({ origin: "", destination: "", primaryDriver: "drv-sofia", secondaryDriver: "" });
  };

  const saveTrip = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const driverIds = [tripForm.primaryDriver, tripForm.secondaryDriver].filter((id, index, list) => id && list.indexOf(id) === index);
    if (driverIds.length === 0 || !tripForm.origin.trim() || !tripForm.destination.trim()) return;

    if (selectedAdminTrip) {
      setTrips((current) => current.map((trip) => trip.id === selectedAdminTrip.id
        ? { ...trip, origin: tripForm.origin.trim(), destination: tripForm.destination.trim(), driverIds }
        : trip));
      logActivity("Dispatch", `Updated ${selectedAdminTrip.tripNo} and driver assignment`);
      setNotice(`${selectedAdminTrip.tripNo} updated.`);
    } else {
      const newId = `trip-${Date.now()}`;
      const tripNumber = `HX-${String(Date.now()).slice(-4)}`;
      const newTrip: HighwayTrip = {
        id: newId,
        tripNo: tripNumber,
        loadNo: `LD-${String(Date.now()).slice(-4)}`,
        driverIds,
        status: "Assigned",
        truck: drivers.find((driver) => driver.id === driverIds[0])?.truck ?? "—",
        trailer: "Unassigned",
        startAt: "Nov 30, 2026 · 07:00 AM",
        finishAt: "Dec 01, 2026 · 04:00 PM",
        origin: tripForm.origin.trim(),
        destination: tripForm.destination.trim(),
        isBorderCrossing: true,
        distanceRemaining: 0,
        eta: "Nov 30, 7:00 AM",
        stops: [
          { city: tripForm.origin.trim(), detail: "Pick-up", time: "Nov 30 · 7:00 AM", complete: false },
          { city: tripForm.destination.trim(), detail: "Delivery", time: "Dec 01 · 4:00 PM", complete: false },
        ],
      };
      setTrips((current) => [newTrip, ...current]);
      logActivity("Dispatch", `Created trip ${tripNumber}`);
      setNotice(`${tripNumber} created and assigned.`);
    }
    setSelectedAdminTripId(null);
    setCreateTripOpen(false);
  };

  const cancelTrip = (trip: HighwayTrip) => {
    setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, status: "Cancelled" } : item));
    logActivity("Dispatch", `Cancelled ${trip.tripNo}`);
    setNotice(`${trip.tripNo} cancelled.`);
  };

  const addExpense = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const amount = Number(formData.get("amount"));
    const date = String(formData.get("date") ?? "");
    const location = String(formData.get("location") ?? "");
    const currency = String(formData.get("currency") ?? "CAD") === "USD" ? "USD" : "CAD";
    const description = String(formData.get("description") ?? "");
    if (!selectedTrip || !date || !location || !description || !Number.isFinite(amount) || amount <= 0) return;
    const quantity = String(formData.get("quantity") ?? "").trim();
    const newExpense: HighwayExpense = {
      id: `exp-${Date.now()}`,
      tripId: selectedTrip.id,
      date,
      location,
      kind: expenseFormKind === "fuel" ? "Fuel" : "Other",
      description,
      amount,
      currency,
      ...(expenseFormKind === "fuel" && quantity ? { quantity } : {}),
    };
    setExpenses((current) => [newExpense, ...current]);
    event.currentTarget.reset();
    setNotice("Expense added to this trip.");
  };

  const downloadTripExpenses = (tripId: string) => {
    const trip = trips.find((item) => item.id === tripId);
    const rows: (string | number)[][] = [["Date", "Trip", "Driver", "Location", "Type", "Description", "Quantity", "Amount", "Currency"]];
    for (const expense of getVisibleExpenses(expenses).filter((item) => item.tripId === tripId)) {
      rows.push([
        expense.date,
        trip?.tripNo ?? "",
        trip ? getTripDrivers(trip, drivers) : "",
        expense.location,
        expense.kind,
        expense.description,
        expense.quantity ?? "",
        expense.amount,
        expense.currency,
      ]);
    }
    makeCsvDownload(`${trip?.tripNo ?? "trip"}-expenses.csv`, rows);
  };

  const setProfileEditing = (driver: HighwayDriver) => {
    setDriverProfileDraft({ phone: driver.phone, email: driver.email });
    setDriverProfileEditing(true);
  };

  const saveProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedDriver) return;
    setDrivers((current) => current.map((driver) => driver.id === selectedDriver.id
      ? { ...driver, phone: driverProfileDraft.phone, email: driverProfileDraft.email }
      : driver));
    setDriverProfileEditing(false);
    setNotice(`${selectedDriver.name}'s profile updated.`);
    logActivity("Dispatch", `Edited ${selectedDriver.name}'s driver profile`);
  };

  const exportReport = () => {
    let rows: (string | number)[][] = [];
    let name = "highwayx-report";
    if (reportTab === "Expenses by trip") {
      rows = [["Trip", "Driver", "Date", "Location", "Type", "Description", "Quantity", "Amount", "Currency"]];
      for (const expense of reportExpenses) {
        const trip = trips.find((item) => item.id === expense.tripId);
        rows.push([trip?.tripNo ?? "—", trip ? getTripDrivers(trip, drivers) : "—", expense.date, expense.location, expense.kind, expense.description, expense.quantity ?? "", expense.amount, expense.currency]);
      }
      name = "highwayx-expenses";
    } else if (reportTab === "Trips by driver") {
      rows = [["Driver", "Trip", "Load", "Status", "Origin", "Destination"]];
      for (const trip of reportTrips) for (const driverId of trip.driverIds) rows.push([getDriverName(driverId, drivers), trip.tripNo, trip.loadNo, trip.status, trip.origin, trip.destination]);
      name = "highwayx-trips-by-driver";
    } else {
      rows = [["Trip", "Driver", "Fuel", "Currency", "Fuel quantity"]];
      for (const trip of reportTrips) {
        const fuel = reportExpenses.filter((expense) => expense.tripId === trip.id && expense.kind === "Fuel");
        for (const expense of fuel) rows.push([trip.tripNo, getTripDrivers(trip, drivers), expense.amount, expense.currency, expense.quantity ?? ""]);
      }
      name = "highwayx-fuel-per-trip";
    }
    if (rows.length === 1) rows.push([`No data for ${reportPeriod}`]);
    makeCsvDownload(`${name}.csv`, rows);
    setNotice("Report downloaded as a CSV file.");
  };

  if (!role) {
    return (
      <div className="hx-login-screen">
        <aside className="hx-login-art">
          <div className="hx-login-art__top"><BrandMark /></div>
          <div className="hx-login-route" aria-hidden="true">
            <div className="hx-login-route__label hx-login-route__label--start"><MapPin /><span>TORONTO</span></div>
            <div className="hx-login-route__line"><span /><span /><span /></div>
            <div className="hx-login-route__truck"><Truck /></div>
            <div className="hx-login-route__label hx-login-route__label--end"><MapPin /><span>CHICAGO</span></div>
            <span className="hx-login-route__miles">523 MI</span>
          </div>
          <div className="hx-login-art__copy">
            <p className="hx-eyebrow">HIGHWAYX · FLEET OPERATIONS</p>
            <h1>Every mile,<br />in good hands.</h1>
            <p>One clear view of every trip, driver and delivery.</p>
          </div>
          <div className="hx-login-art__footer"><span>DRIVE WITH CONFIDENCE</span><span>01 — 04</span></div>
        </aside>
        <main className="hx-login-panel">
          <div className="hx-login-panel__mobile-brand"><BrandMark /></div>
          <div className="hx-login-form-wrap">
            <div className="hx-login-title">
              <span className="hx-login-icon"><LockKeyhole /></span>
              <p className="hx-eyebrow">SECURE WORKSPACE</p>
              <h2>{loginRole === "driver" ? "Driver sign in" : "Admin sign in"}</h2>
              <p>{loginRole === "driver" ? "Sign in to see your loads and route." : "Sign in to manage trips and drivers."}</p>
            </div>
            <form className="hx-form-stack" onSubmit={handleLogin}>
              <label className="hx-field">
                <span>Phone or email</span>
                <input type="text" name="identity" autoComplete="username" defaultValue={loginRole === "driver" ? "aaron.mitchell@highwayx.example" : "dispatch@highwayx.example"} required />
              </label>
              <label className="hx-field">
                <span>Password</span>
                <input type="password" name="password" autoComplete="current-password" defaultValue="highwayx-demo" required />
              </label>
              {loginRole === "driver" && (
                <label className="hx-field">
                  <span>Driver ID</span>
                  <input type="text" name="driver-id" defaultValue="HX-88421" required />
                </label>
              )}
              <Button className="hx-login-submit" type="submit">
                Continue as {loginRole === "driver" ? "driver" : "admin"}<ArrowRight />
              </Button>
            </form>
            <div className="hx-login-toggle">
              <span>{loginRole === "driver" ? "Dispatch team?" : "On the road?"}</span>
              <Button variant="link" onClick={() => setLoginRole(loginRole === "driver" ? "admin" : "driver")}>
                {loginRole === "driver" ? "Admin sign in" : "Driver sign in"}
              </Button>
            </div>
            <div className="hx-demo-note"><ShieldCheck /><span>Demo access · sample data only</span></div>
          </div>
          <div className="hx-login-panel__bottom"><span>© 2026 HighwayX Logistics</span><span><CircleHelp /> Need help?</span></div>
        </main>
      </div>
    );
  }

  if (role === "driver") {
    const trip = selectedTrip ?? activeTrip;
    const activeUploads = trip ? checkpoints.map((checkpoint) => ({
      checkpoint,
      count: fileUploadsFor(trip.id, checkpoint.id),
      skipped: checkpoint.optionalForNoBorder && !trip.isBorderCrossing,
    })) : [];
    const startReady = trip ? fileUploadsFor(trip.id, "yard") >= 4 : false;
    const tabTrips = driverTrips.filter((item) => item.status === loadTab);

    return (
      <div className="hx-driver-stage">
        <div className="hx-driver-frame">
          <header className="hx-driver-header">
            <BrandMark small />
            <Button className="hx-icon-button" variant="ghost" size="icon" aria-label="Notifications" onClick={() => setNotice("You're all caught up.")}><Bell /></Button>
          </header>
          {notice && <div className="hx-notice" role="status"><CheckCircle2 />{notice}<Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={() => setNotice("")}><X /></Button></div>}
          <main className="hx-driver-content">
            {tripDetailId && trip ? (
              <div className="hx-trip-detail">
                <Button variant="ghost" className="hx-back-button" onClick={() => { setTripDetailId(null); setDriverSection("My Loads"); }}><ArrowLeft /> My loads</Button>
                <PageHeading eyebrow="MANAGE TRIP" title={trip.tripNo} description={`${trip.loadNo} · ${getTripDrivers(trip, drivers)}`} actions={<StatusPill status={trip.status} />} />
                <div className="hx-trip-summary">
                  <div className="hx-trip-summary__route"><div><span>Pickup</span><strong>{trip.origin}</strong><small>{trip.startAt}</small></div><ArrowRight /><div><span>Delivery</span><strong>{trip.destination}</strong><small>{trip.finishAt}</small></div></div>
                  <div className="hx-trip-summary__meta"><span><Truck /> Truck <b>{trip.truck}</b></span><span><Box /> Trailer <b>{trip.trailer}</b></span><span><Users /> Driver <b>{getTripDrivers(trip, drivers)}</b></span></div>
                </div>
                <div className="hx-trip-start-row">
                  <div><strong>{trip.status === "Assigned" ? "Ready for departure?" : trip.status === "Complete" ? "Trip delivered" : "Trip in progress"}</strong><p>{trip.status === "Assigned" ? `${fileUploadsFor(trip.id, "yard")} of 4 yard photos uploaded` : trip.status === "Complete" ? "All trip steps are marked complete." : "Keep each checkpoint updated as you go."}</p></div>
                  <Button disabled={trip.status !== "Assigned" || !startReady} onClick={startTrip}>{trip.status === "Active" ? <><Check /> Trip started</> : trip.status === "Complete" ? "Delivered" : <>Start trip <ArrowRight /></>}</Button>
                </div>
                <section className="hx-section-block">
                  <div className="hx-section-heading"><div><p className="hx-eyebrow">TRIP CHECKLIST</p><h2>Progress & documents</h2></div><span className="hx-muted-label">{trip.isBorderCrossing ? "Border crossing" : "Domestic route"}</span></div>
                  <div className="hx-progress-track" aria-label="Trip steps">
                    {checkpoints.map((checkpoint, index) => {
                      const count = fileUploadsFor(trip.id, checkpoint.id);
                      const skipped = checkpoint.optionalForNoBorder && !trip.isBorderCrossing;
                      const complete = skipped || count >= checkpoint.requiredCount;
                      const activeStep = !complete && checkpoints.slice(0, index).every((prior) => fileUploadsFor(trip.id, prior.id) >= prior.requiredCount || (prior.optionalForNoBorder && !trip.isBorderCrossing));
                      return <div key={checkpoint.id} className={`hx-progress-step ${complete ? "is-complete" : activeStep ? "is-current" : ""}`}><span>{complete ? <Check /> : index + 1}</span><small>{checkpoint.label}</small></div>;
                    })}
                  </div>
                  <div className="hx-checkpoint-list">
                    {activeUploads.map(({ checkpoint, count, skipped }) => (
                      <article key={checkpoint.id} className={`hx-checkpoint ${count >= checkpoint.requiredCount || skipped ? "is-done" : ""}`}>
                        <div className="hx-checkpoint__marker">{count >= checkpoint.requiredCount || skipped ? <Check /> : <span>{checkpoints.findIndex((item) => item.id === checkpoint.id) + 1}</span>}</div>
                        <div className="hx-checkpoint__body">
                          <div className="hx-checkpoint__top"><strong>{checkpoint.label}</strong><span>{skipped ? "Not required" : count >= checkpoint.requiredCount ? "Complete" : `${count} / ${checkpoint.requiredCount} files`}</span></div>
                          <p>{skipped ? "No border crossing on this trip." : checkpoint.instruction}</p>
                          {!skipped && <UploadField label={count ? "Add more files" : "Upload files"} accept={checkpoint.accept} onFiles={(fileCount) => addFiles(trip.id, checkpoint.id, fileCount)} />}
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
                <section className="hx-section-block">
                  <div className="hx-section-heading"><div><p className="hx-eyebrow">ON THE ROAD</p><h2>Expenses</h2></div><span className="hx-muted-label">Visible for 15 days</span></div>
                  <div className="hx-expense-switch" role="tablist" aria-label="Expense type">
                    {(["fuel", "other"] as ExpenseFormKind[]).map((kind) => <Button key={kind} role="tab" aria-selected={expenseFormKind === kind} variant={expenseFormKind === kind ? "secondary" : "ghost"} onClick={() => setExpenseFormKind(kind)}>{kind === "fuel" ? <Fuel /> : <FileText />}{kind === "fuel" ? "Fuel receipt" : "Other expense"}</Button>)}
                  </div>
                  <form className="hx-expense-form" onSubmit={addExpense}>
                    <label className="hx-field"><span>Date</span><input name="date" type="date" required /></label>
                    <label className="hx-field"><span>City / province</span><input name="location" placeholder="e.g. Windsor, ON" required /></label>
                    {expenseFormKind === "fuel" ? <label className="hx-field"><span>Quantity</span><input name="quantity" placeholder="e.g. 240 L" required /></label> : <label className="hx-field"><span>Description</span><input name="description" placeholder="e.g. Parking" required /></label>}
                    {expenseFormKind === "fuel" && <label className="hx-field"><span>Receipt details</span><input name="description" placeholder="e.g. Diesel · Flying J" required /></label>}
                    <label className="hx-field"><span>Amount</span><input name="amount" type="number" min="0.01" step="0.01" placeholder="0.00" required /></label>
                    <label className="hx-field"><span>Currency</span><select name="currency" defaultValue="CAD"><option value="CAD">CAD</option><option value="USD">USD</option></select></label>
                    {expenseFormKind === "fuel" && <div className="hx-expense-attachment"><UploadField label="Attach fuel receipt (optional)" accept=".pdf,image/*" onFiles={(fileCount) => addFiles(trip.id, "expense-receipts", fileCount)} />{fileUploadsFor(trip.id, "expense-receipts") > 0 && <span>{fileUploadsFor(trip.id, "expense-receipts")} receipt file{fileUploadsFor(trip.id, "expense-receipts") > 1 ? "s" : ""} attached</span>}</div>}
                    <Button className="hx-expense-submit" type="submit"><Plus /> Add expense</Button>
                  </form>
                  <div className="hx-expense-list">
                    {selectedTripExpenses.length > 0 ? selectedTripExpenses.map((expense) => <div className="hx-expense-row" key={expense.id}><span className="hx-expense-row__icon">{expense.kind === "Fuel" ? <Fuel /> : <FileText />}</span><div><strong>{expense.description}</strong><small>{expense.date} · {expense.location}{expense.quantity ? ` · ${expense.quantity}` : ""}</small></div><b>{formatCurrency(expense.amount, expense.currency)}</b></div>) : <div className="hx-empty-inline">No expense slips have been added to this trip.</div>}
                  </div>
                  {trip.status === "Complete" && <Button variant="outline" className="hx-download-report" onClick={() => downloadTripExpenses(trip.id)}><ArrowDownToLine /> Download expense report</Button>}
                </section>
              </div>
            ) : (
              <>
                {driverSection === "Home" && <DriverHome trips={driverTrips} activeTrip={activeTrip} counts={driverCounts} onOpenTrip={openTrip} onSetSection={setDriverSection} />}
                {driverSection === "My Loads" && <section className="hx-driver-page"><PageHeading eyebrow="YOUR WORK" title="My loads" description="Your assigned, active and completed trips." />
                  <div className="hx-tab-list" role="tablist" aria-label="Load status">{(["Assigned", "Active", "Complete"] as LoadTab[]).map((tab) => <Button key={tab} role="tab" aria-selected={loadTab === tab} variant={loadTab === tab ? "secondary" : "ghost"} onClick={() => setLoadTab(tab)}>{tab}<span className="hx-tab-count">{driverCounts[tab]}</span></Button>)}</div>
                  <div className="hx-load-list">{tabTrips.length ? tabTrips.map((item) => <TripListCard key={item.id} trip={item} drivers={drivers} onOpen={() => openTrip(item.id)} />) : <div className="hx-empty-state"><Box /><h3>No {loadTab.toLowerCase()} loads</h3><p>New trip assignments will appear here.</p></div>}</div>
                </section>}
                {driverSection === "Route" && <DriverRoute trip={activeTrip ?? trip} onOpenTrip={openTrip} />}
                {driverSection === "Message" && <DriverMessages tab={messageTab} setTab={setMessageTab} messages={chatMessages} draft={chatDraft} setDraft={setChatDraft} instructions={instructions["drv-aaron"] ?? "No trip instructions yet."} onSend={sendMessage} />}
                {driverSection === "More" && <DriverProfile driver={drivers.find((item) => item.id === "drv-aaron") ?? drivers[0]} fileCount={driverDocumentCount} onFiles={(count) => { setDriverDocumentCount((current) => current + count); setNotice("Driver document added."); }} onSignOut={() => { setRole(null); setTripDetailId(null); }} />}
              </>
            )}
          </main>
          {!tripDetailId && <nav className="hx-driver-bottom-nav" aria-label="Driver navigation">{driverNavigation.map(({ label, icon: Icon }) => <Button key={label} variant="ghost" className={driverSection === label ? "is-active" : ""} onClick={() => setDriverSection(label)} aria-current={driverSection === label ? "page" : undefined}><Icon /><span>{label}</span></Button>)}</nav>}
        </div>
      </div>
    );
  }

  const statusCounts = {
    total: visibleTrips.length,
    active: trips.filter((trip) => trip.status === "Active").length,
    onRoad: drivers.filter((driver) => driver.status === "On road").length,
    complete: trips.filter((trip) => trip.status === "Complete").length,
  };

  return (
    <div className="hx-admin-shell">
      <aside className="hx-admin-sidebar">
        <div className="hx-admin-sidebar__brand"><BrandMark /></div>
        <div className="hx-workspace-label">FLEET OPERATIONS</div>
        <nav className="hx-admin-nav" aria-label="Admin navigation">
          {adminNavigation.map(({ label, icon: Icon }) => <Button key={label} variant="ghost" className={adminSection === label ? "is-active" : ""} aria-current={adminSection === label ? "page" : undefined} onClick={() => setAdminSection(label)}><Icon /><span>{label}</span>{label === "Messages" && <i className="hx-nav-dot" />}</Button>)}
        </nav>
        <div className="hx-sidebar-bottom"><div className="hx-dispatch-status"><span className="hx-live-indicator" /><div><strong>Dispatch online</strong><small>All systems normal</small></div></div><Button variant="ghost" className="hx-account-button" onClick={() => setRole(null)}><span className="hx-avatar hx-avatar--nav">DB</span><span><strong>Dana Brooks</strong><small>Administrator</small></span><ChevronDown /></Button></div>
      </aside>
      <div className="hx-admin-main">
        <header className="hx-admin-topbar"><div className="hx-admin-topbar__mobile"><BrandMark small /><Button variant="ghost" size="icon" aria-label="Menu" aria-expanded={mobileAdminMenuOpen} onClick={() => setMobileAdminMenuOpen((open) => !open)}><Menu /></Button></div><div className="hx-breadcrumb"><span>HighwayX</span><ChevronRight /><strong>{adminSection}</strong></div><div className="hx-topbar-actions"><span className="hx-topbar-date"><CalendarDays />{currentDateLabel}</span><Button variant="ghost" size="icon" aria-label="Notifications" onClick={() => setNotice("You're all caught up.")}><Bell /><i className="hx-notification-dot" /></Button><span className="hx-avatar">DB</span></div></header>
        {mobileAdminMenuOpen && <nav className="hx-mobile-admin-menu" aria-label="Admin navigation">{adminNavigation.map(({ label, icon: Icon }) => <Button key={label} variant="ghost" className={adminSection === label ? "is-active" : ""} onClick={() => { setAdminSection(label); setMobileAdminMenuOpen(false); }}><Icon /><span>{label}</span></Button>)}</nav>}
        {notice && <div className="hx-notice hx-notice--admin" role="status"><CheckCircle2 />{notice}<Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={() => setNotice("")}><X /></Button></div>}
        <main className="hx-admin-content">
          {adminSection === "Dashboard" && <AdminDashboard trips={visibleTrips} drivers={drivers} counts={statusCounts} activity={activity} onOpenTrip={(id) => { setAdminSection("Trips"); const trip = trips.find((item) => item.id === id); if (trip) openTripEditor(trip); }} onViewTrips={() => setAdminSection("Trips")} />}
          {adminSection === "Trips" && <section>
            <PageHeading eyebrow="FLEET OPERATIONS" title="Trips" description="Create, assign and track every load." actions={<Button onClick={openTripCreator}><Plus /> Create trip</Button>} />
            {(createTripOpen || selectedAdminTrip) && <form className="hx-editor-panel" onSubmit={saveTrip}>
              <div className="hx-editor-panel__header"><div><p className="hx-eyebrow">{selectedAdminTrip ? "TRIP EDITOR" : "NEW ASSIGNMENT"}</p><h2>{selectedAdminTrip ? `Edit ${selectedAdminTrip.tripNo}` : "Create a trip"}</h2></div><Button variant="ghost" size="icon" aria-label="Close trip editor" onClick={() => { setSelectedAdminTripId(null); setCreateTripOpen(false); }}><X /></Button></div>
              <div className="hx-editor-grid"><label className="hx-field"><span>Pickup location</span><input value={tripForm.origin} onChange={(event) => updateTripForm("origin", event.target.value)} placeholder="City, province" required /></label><label className="hx-field"><span>Delivery location</span><input value={tripForm.destination} onChange={(event) => updateTripForm("destination", event.target.value)} placeholder="City, state" required /></label><label className="hx-field"><span>Primary driver</span><select value={tripForm.primaryDriver} onChange={(event) => updateTripForm("primaryDriver", event.target.value)} required>{drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}</select></label><label className="hx-field"><span>Second driver · optional</span><select value={tripForm.secondaryDriver} onChange={(event) => updateTripForm("secondaryDriver", event.target.value)}><option value="">No second driver</option>{drivers.filter((driver) => driver.id !== tripForm.primaryDriver).map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}</select></label></div>
              <div className="hx-editor-panel__actions"><Button type="button" variant="outline" onClick={() => { setSelectedAdminTripId(null); setCreateTripOpen(false); }}>Cancel</Button><Button type="submit">{selectedAdminTrip ? "Save changes" : "Create and assign"}</Button></div>
            </form>}
            <div className="hx-table-toolbar"><span>{visibleTrips.length} trips in your fleet</span><span><span className="hx-live-indicator" /> Live status</span></div>
            <div className="hx-table-wrap"><table className="hx-table"><thead><tr><th>Trip / Load</th><th>Route</th><th>Driver(s)</th><th>Truck</th><th>Dates</th><th>Status</th><th aria-label="Actions" /></tr></thead><tbody>{trips.map((trip) => <tr key={trip.id} className={trip.status === "Cancelled" ? "is-cancelled" : ""}><td><strong>{trip.tripNo}</strong><small>{trip.loadNo}</small></td><td><span>{trip.origin}</span><small>to {trip.destination}</small></td><td>{getTripDrivers(trip, drivers)}</td><td>{trip.truck} <small>· {trip.trailer}</small></td><td><span>{trip.startAt.split(" · ")[0]}</span><small>to {trip.finishAt.split(" · ")[0]}</small></td><td><StatusPill status={trip.status} /></td><td><div className="hx-row-actions"><Button variant="outline" size="sm" onClick={() => openTripEditor(trip)}>{trip.driverIds.length > 1 ? "Edit" : "Assign / edit"}</Button>{trip.status !== "Cancelled" && <Button variant="ghost" size="icon" aria-label={`Cancel ${trip.tripNo}`} onClick={() => cancelTrip(trip)}><X /></Button>}</div></td></tr>)}</tbody></table></div>
          </section>}
          {adminSection === "Drivers" && <section>
            <PageHeading eyebrow="PEOPLE & EQUIPMENT" title="Drivers" description="Driver accounts, assignments and trip tasks." actions={<Button variant="outline" onClick={() => { setDriverProfileEditing(false); setNotice("Driver invitation is available in this demo view."); }}><Plus /> Add driver</Button>} />
            <div className="hx-driver-admin-layout"><div className="hx-driver-directory">{drivers.map((driver) => <button type="button" className={`hx-driver-directory-row ${selectedDriverId === driver.id ? "is-selected" : ""}`} key={driver.id} onClick={() => { setSelectedDriverId(driver.id); setInstructionDraft(instructions[driver.id] ?? ""); setDriverProfileEditing(false); }}><span className="hx-avatar">{driver.initials}</span><span className="hx-driver-directory-row__name"><strong>{driver.name}</strong><small>Truck {driver.truck} · {driver.phone}</small></span><StatusPill status={driver.status} /><ChevronRight /></button>)}</div>
              {selectedDriver && <div className="hx-driver-detail-panel"><div className="hx-driver-detail-panel__heading"><span className="hx-avatar hx-avatar--large">{selectedDriver.initials}</span><div><h2>{selectedDriver.name}</h2><p><StatusPill status={selectedDriver.status} /> <span>Truck {selectedDriver.truck}</span></p></div><Button variant="outline" size="sm" onClick={() => setProfileEditing(selectedDriver)}><Settings2 /> Edit account</Button></div>
                {driverProfileEditing ? <form className="hx-profile-edit-form" onSubmit={saveProfile}><label className="hx-field"><span>Phone</span><input type="tel" value={driverProfileDraft.phone} onChange={(event) => setDriverProfileDraft((current) => ({ ...current, phone: event.target.value }))} required /></label><label className="hx-field"><span>Email</span><input type="email" value={driverProfileDraft.email} onChange={(event) => setDriverProfileDraft((current) => ({ ...current, email: event.target.value }))} required /></label><div><Button type="button" variant="ghost" onClick={() => setDriverProfileEditing(false)}>Cancel</Button><Button type="submit">Save profile</Button></div></form> : <div className="hx-driver-contact-grid"><span><small>Phone</small><strong>{selectedDriver.phone}</strong></span><span><small>Email</small><strong>{selectedDriver.email}</strong></span><span><small>License</small><strong>{selectedDriver.license}</strong></span><span><small>Truck / trailer</small><strong>{selectedDriver.truck} / {selectedDriverTrips.find((trip) => trip.status === "Active")?.trailer ?? "—"}</strong></span></div>}
                <div className="hx-driver-trip-list"><div className="hx-section-heading"><div><p className="hx-eyebrow">ASSIGNED WORK</p><h3>Trips & tasks</h3></div><span className="hx-count-badge">{selectedDriverTrips.length}</span></div>{selectedDriverTrips.length ? selectedDriverTrips.map((trip) => <div className="hx-driver-trip-row" key={trip.id}><div><strong>{trip.tripNo} <span>· {trip.loadNo}</span></strong><small>{trip.origin} → {trip.destination}</small></div><StatusPill status={trip.status} /><Button variant="ghost" size="icon" aria-label={`Edit ${trip.tripNo}`} onClick={() => { setAdminSection("Trips"); openTripEditor(trip); }}><ChevronRight /></Button></div>) : <p className="hx-empty-inline">No trips are assigned to this driver.</p>}</div>
              </div>}
            </div>
          </section>}
          {adminSection === "Photo Bank" && <section>
            <PageHeading eyebrow="TRIP RECORDS" title="Photo Bank" description="Photos, videos and documents organized by trip and driver." actions={<Button variant="outline" onClick={() => makeCsvDownload("highwayx-media-index.csv", [["File", "Type", "Trip", "Driver", "Date"], ...filteredMedia.map((media) => [media.name, media.type, trips.find((trip) => trip.id === media.tripId)?.tripNo ?? "—", getDriverName(media.driverId, drivers), media.date])])}><ArrowDownToLine /> Download index</Button>} />
            <div className="hx-filter-row"><label className="hx-field"><span>Trip</span><select value={mediaTripFilter} onChange={(event) => setMediaTripFilter(event.target.value)}><option value="all">All trips</option>{trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.tripNo}</option>)}</select></label><label className="hx-field"><span>Driver</span><select value={mediaDriverFilter} onChange={(event) => setMediaDriverFilter(event.target.value)}><option value="all">All drivers</option>{drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}</select></label><span className="hx-filter-count">{filteredMedia.length} files</span></div>
            {selectedMedia && <div className="hx-media-preview"><div className="hx-media-preview__icon">{selectedMedia.type === "Video" ? <Video /> : selectedMedia.type === "Photo" ? <Image /> : <FileText />}</div><div><p className="hx-eyebrow">{selectedMedia.type} PREVIEW · {selectedMedia.format}</p><h2>{selectedMedia.name}</h2><p>{trips.find((trip) => trip.id === selectedMedia.tripId)?.tripNo} · {getDriverName(selectedMedia.driverId, drivers)} · {selectedMedia.date}</p></div><Button variant="ghost" size="icon" aria-label="Close preview" onClick={() => setSelectedMediaId(null)}><X /></Button></div>}
            <div className="hx-media-grid">{filteredMedia.map((media) => <article className="hx-media-card" key={media.id}><div className={`hx-media-card__thumb hx-media-card__thumb--${media.type.toLowerCase()}`}>{media.type === "Video" ? <Video /> : media.type === "Photo" ? <Image /> : <FileText />}<span>{media.format}</span></div><div className="hx-media-card__body"><div className="hx-media-card__meta"><span>{media.type}</span><span>{media.date}</span></div><h3>{media.name}</h3><p>{trips.find((trip) => trip.id === media.tripId)?.tripNo} · {getDriverName(media.driverId, drivers)}</p><div className="hx-media-card__actions"><Button variant="outline" size="sm" onClick={() => setSelectedMediaId(media.id)}>View</Button><Button variant="ghost" size="sm" onClick={() => downloadDemoFile(`${media.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}.txt`, `${media.name}\n${media.type} · ${media.format}\n${media.date}\n${getDriverName(media.driverId, drivers)} · ${trips.find((trip) => trip.id === media.tripId)?.tripNo}\n\nDemo file record.`)}><ArrowDownToLine /> Download</Button></div></div></article>)}</div>
          </section>}
          {adminSection === "Reports" && <section>
            <PageHeading eyebrow="FLEET INTELLIGENCE" title="Reports" description="Trip activity, expenses and fuel usage." actions={<Button onClick={exportReport}><ArrowDownToLine /> Export CSV</Button>} />
            <div className="hx-report-controls"><div className="hx-tab-list" role="tablist" aria-label="Report type">{["Expenses by trip", "Trips by driver", "Fuel per trip"].map((tab) => <Button key={tab} role="tab" aria-selected={reportTab === tab} variant={reportTab === tab ? "secondary" : "ghost"} onClick={() => setReportTab(tab)}>{tab}</Button>)}</div><div className="hx-report-filters"><label className="hx-field"><span>Trip</span><select value={reportTripFilter} onChange={(event) => setReportTripFilter(event.target.value)}><option value="all">All trips</option>{visibleTrips.map((trip) => <option key={trip.id} value={trip.id}>{trip.tripNo}</option>)}</select></label><label className="hx-field"><span>Period</span><select value={reportPeriod} onChange={(event) => setReportPeriod(event.target.value as ReportPeriod)}><option>This week</option><option>This month</option><option>This year</option><option>All available</option></select></label></div></div>
            <ReportsTable reportTab={reportTab} trips={reportTrips} drivers={drivers} expenses={reportExpenses} />
            <div className="hx-report-footnote"><ShieldCheck /> Expense slips older than 15 days are excluded from driver views.</div>
          </section>}
          {adminSection === "Messages" && <section>
            <PageHeading eyebrow="DRIVER COMMUNICATIONS" title="Messages" description="Dispatch chat and trip-specific instructions." />
            <div className="hx-admin-message-layout"><aside className="hx-message-people"><div className="hx-eyebrow">DRIVERS</div>{drivers.map((driver) => <button type="button" key={driver.id} className={selectedDriverId === driver.id ? "is-selected" : ""} onClick={() => { setSelectedDriverId(driver.id); setInstructionDraft(instructions[driver.id] ?? ""); }}><span className="hx-avatar">{driver.initials}</span><span><strong>{driver.name}</strong><small>{driver.status}</small></span><ChevronRight /></button>)}</aside>
              <div className="hx-admin-message-body"><div className="hx-admin-message-tabs"><Button variant={messageTab === "Chat" ? "secondary" : "ghost"} onClick={() => setMessageTab("Chat")}><MessageCircle /> Dispatch chat</Button><Button variant={messageTab === "Trip Instructions" ? "secondary" : "ghost"} onClick={() => setMessageTab("Trip Instructions")}><ClipboardList /> Trip instructions</Button></div>
                {messageTab === "Chat" ? <ChatPanel messages={chatMessages} draft={chatDraft} setDraft={setChatDraft} onSend={sendMessage} /> : <div className="hx-instructions-editor"><div><span className="hx-avatar">{selectedDriver?.initials ?? "DB"}</span><div><strong>{selectedDriver?.name ?? "Driver"}</strong><small>Instructions for the current trip</small></div></div><textarea value={instructionDraft} onChange={(event) => setInstructionDraft(event.target.value)} rows={6} placeholder="Pit stops, fuel station, tank level, delivery notes…" /><Button onClick={saveInstructions}><Check /> Save instructions</Button></div>}
              </div>
            </div>
          </section>}
        </main>
        <footer className="hx-admin-footer"><span><span className="hx-live-indicator" /> Fleet data synced just now</span><Button variant="ghost" onClick={() => setRole(null)}><LogOut /> Sign out</Button></footer>
      </div>
    </div>
  );
}

function DriverHome({
  trips,
  activeTrip,
  counts,
  onOpenTrip,
  onSetSection,
}: {
  trips: HighwayTrip[];
  activeTrip: HighwayTrip | undefined;
  counts: Record<LoadTab, number>;
  onOpenTrip: (id: string) => void;
  onSetSection: (section: DriverSection) => void;
}) {
  const nextAssigned = trips.find((trip) => trip.status === "Assigned");
  const liveTrip = activeTrip ?? nextAssigned;
  return (
    <section className="hx-driver-page hx-driver-home">
      <div className="hx-driver-greeting"><div><p className="hx-eyebrow">{currentDateLabel}</p><h1>Good morning,<br /><span>Aaron</span></h1><p>You're all set for the day.</p></div><span className="hx-avatar hx-avatar--large">AM</span></div>
      {liveTrip ? <article className="hx-active-load"><div className="hx-active-load__top"><span className="hx-active-load__tag"><span className="hx-live-indicator" />{liveTrip.status === "Active" ? "ACTIVE LOAD" : "NEXT ASSIGNMENT"}</span><span>{liveTrip.tripNo}</span></div><h2>{liveTrip.origin}</h2><div className="hx-route-divider"><span /><i /><span /></div><h2>{liveTrip.destination}</h2><div className="hx-active-load__meta"><span><Box />{liveTrip.loadNo}</span><span><Truck />Truck {liveTrip.truck}</span></div><Button onClick={() => onOpenTrip(liveTrip.id)}>Manage trip <ArrowRight /></Button></article> : <div className="hx-no-active"><span><PackageCheck /></span><div><strong>No active loads</strong><p>Check back when dispatch assigns your next trip.</p></div></div>}
      <div className="hx-driver-counts"><div className="hx-section-heading"><div><p className="hx-eyebrow">YOUR LOADS</p><h2>Trip overview</h2></div><Button variant="ghost" size="sm" onClick={() => onSetSection("My Loads")}>All loads <ArrowRight /></Button></div><div className="hx-count-grid">{(["Assigned", "Active", "Complete"] as LoadTab[]).map((tab) => <button key={tab} type="button" className={`hx-count-card hx-count-card--${tab.toLowerCase()}`} onClick={() => onSetSection("My Loads")}><span>{tab === "Assigned" ? <ClipboardList /> : tab === "Active" ? <Navigation /> : <BadgeCheck />}</span><strong>{counts[tab]}</strong><small>{tab}</small></button>)}</div></div>
      {nextAssigned && <button type="button" className="hx-next-assignment" onClick={() => onOpenTrip(nextAssigned.id)}><span><CalendarDays /></span><span><small>UP NEXT · {nextAssigned.startAt.split(" · ")[0]}</small><strong>{nextAssigned.origin} to {nextAssigned.destination}</strong></span><ChevronRight /></button>}
    </section>
  );
}

function TripListCard({ trip, drivers, onOpen }: { trip: HighwayTrip; drivers: HighwayDriver[]; onOpen: () => void }) {
  return <article className="hx-load-card"><div className="hx-load-card__top"><div><span className="hx-eyebrow">{trip.tripNo}</span><span className="hx-load-number">{trip.loadNo}</span></div><StatusPill status={trip.status} /></div><div className="hx-load-card__route"><div><span>FROM</span><strong>{trip.origin}</strong></div><span className="hx-load-card__arrow"><ArrowRight /></span><div><span>TO</span><strong>{trip.destination}</strong></div></div><div className="hx-load-card__footer"><span><Users />{getTripDrivers(trip, drivers)}</span><span><Truck />{trip.truck} / {trip.trailer}</span><Button variant="outline" size="sm" onClick={onOpen}>Manage <ChevronRight /></Button></div></article>;
}

function DriverRoute({ trip, onOpenTrip }: { trip: HighwayTrip | undefined; onOpenTrip: (id: string) => void }) {
  if (!trip) return <section className="hx-driver-page"><PageHeading eyebrow="YOUR ROUTE" title="Route" description="Your planned stops for the trip." /><div className="hx-empty-state"><Map /><h3>No active route</h3><p>A route will appear when dispatch assigns your next trip.</p></div></section>;
  return <section className="hx-driver-page"><PageHeading eyebrow="YOUR ROUTE" title="Route" description={`${trip.tripNo} · ${trip.origin} to ${trip.destination}`} actions={<Button variant="outline" size="sm" onClick={() => onOpenTrip(trip.id)}>Manage trip</Button>} /><div className="hx-route-map"><div className="hx-route-map__grid" /><div className="hx-route-map__land hx-route-map__land--one" /><div className="hx-route-map__land hx-route-map__land--two" /><div className="hx-route-map__path"><span className="hx-route-map__pin hx-route-map__pin--start"><MapPin /></span><span className="hx-route-map__path-line" /><span className="hx-route-map__pin hx-route-map__pin--end"><Navigation /></span></div><div className="hx-route-map__labels"><strong>{trip.origin}</strong><span>{trip.distanceRemaining ? `${trip.distanceRemaining} mi remaining` : "Route overview"}</span><strong>{trip.destination}</strong></div><div className="hx-route-map__eta"><Clock3 /><span>Estimated arrival</span><strong>{trip.eta}</strong></div></div><div className="hx-stop-list"><div className="hx-section-heading"><div><p className="hx-eyebrow">TRIP {trip.tripNo}</p><h2>Stops & route</h2></div><span className="hx-count-badge">{trip.stops.length}</span></div>{trip.stops.map((stop, index) => <div className={`hx-stop-row ${stop.complete ? "is-complete" : ""}`} key={`${trip.id}-${stop.city}`}><span className="hx-stop-row__number">{stop.complete ? <Check /> : index + 1}</span><div><strong>{stop.city}</strong><small>{stop.detail}</small></div><span className="hx-stop-row__time">{stop.time}</span></div>)}</div></section>;
}

function ChatPanel({ messages, draft, setDraft, onSend }: { messages: ChatMessage[]; draft: string; setDraft: (value: string) => void; onSend: (event: FormEvent<HTMLFormElement>) => void }) {
  return <div className="hx-chat-panel"><div className="hx-chat-head"><span className="hx-avatar">DB</span><div><strong>Dispatch team</strong><small><span className="hx-live-indicator" /> Usually replies in a few minutes</small></div></div><div className="hx-chat-messages">{messages.map((message) => <div key={message.id} className={`hx-chat-message ${message.mine ? "is-mine" : ""}`}><small>{message.mine ? "You" : message.sender}</small><p>{message.text}</p><time>{message.time}</time></div>)}</div><form className="hx-chat-compose" onSubmit={onSend}><Button variant="ghost" size="icon" type="button" aria-label="Attach a file"><Paperclip /></Button><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Write a message…" aria-label="Message to dispatch" /><Button size="icon" type="submit" aria-label="Send message" disabled={!draft.trim()}><Send /></Button></form></div>;
}

function DriverMessages({ tab, setTab, messages, draft, setDraft, instructions, onSend }: { tab: "Chat" | "Trip Instructions"; setTab: (tab: "Chat" | "Trip Instructions") => void; messages: ChatMessage[]; draft: string; setDraft: (value: string) => void; instructions: string; onSend: (event: FormEvent<HTMLFormElement>) => void }) {
  return <section className="hx-driver-page"><PageHeading eyebrow="DISPATCH DESK" title="Messages" description="Stay connected with your dispatch team." /><div className="hx-tab-list" role="tablist" aria-label="Messages"><Button role="tab" aria-selected={tab === "Chat"} variant={tab === "Chat" ? "secondary" : "ghost"} onClick={() => setTab("Chat")}><MessageCircle />Chat</Button><Button role="tab" aria-selected={tab === "Trip Instructions"} variant={tab === "Trip Instructions" ? "secondary" : "ghost"} onClick={() => setTab("Trip Instructions")}><ClipboardList />Trip instructions</Button></div>{tab === "Chat" ? <ChatPanel messages={messages} draft={draft} setDraft={setDraft} onSend={onSend} /> : <div className="hx-driver-instructions"><span className="hx-instruction-icon"><ClipboardList /></span><p className="hx-eyebrow">FROM DISPATCH</p><h2>Trip instructions</h2><p>{instructions}</p><span className="hx-instruction-updated"><CheckCircle2 /> Current instructions</span></div>}</section>;
}

function DriverProfile({ driver, fileCount, onFiles, onSignOut }: { driver: HighwayDriver | undefined; fileCount: number; onFiles: (count: number) => void; onSignOut: () => void }) {
  if (!driver) return null;
  return <section className="hx-driver-page"><PageHeading eyebrow="ACCOUNT" title="More" description="Your profile and important documents." /><div className="hx-profile-card"><div className="hx-profile-card__top"><span className="hx-avatar hx-avatar--large">{driver.initials}</span><div><h2>{driver.name}</h2><p>Driver ID · HX-88421</p></div><Button variant="ghost" size="icon" aria-label="Profile settings"><Settings2 /></Button></div><div className="hx-profile-fields"><span><small>Phone</small><strong>{driver.phone}</strong></span><span><small>Email</small><strong>{driver.email}</strong></span><span><small>Driver license</small><strong>{driver.license}</strong></span><span><small>Truck / trailer</small><strong>{driver.truck} / 6107</strong></span></div></div><div className="hx-driver-documents"><div className="hx-section-heading"><div><p className="hx-eyebrow">ON FILE</p><h2>My documents</h2></div><span className="hx-count-badge">{3 + fileCount}</span></div>{["Driver license", "Passport", "Medical certificate"].map((document, index) => <div className="hx-document-row" key={document}><span className="hx-document-icon"><FileCheck2 /></span><div><strong>{document}</strong><small>{index === 0 ? "Verified · Expires Mar 2027" : index === 1 ? "Verified · Expires Aug 2028" : "Verified · Expires Jan 2027"}</small></div><CheckCircle2 /></div>)}{fileCount > 0 && <div className="hx-document-row"><span className="hx-document-icon"><FileText /></span><div><strong>{fileCount} added document{fileCount > 1 ? "s" : ""}</strong><small>Just uploaded</small></div><CheckCircle2 /></div>}<UploadField label="Upload passport, license or other" accept=".pdf,image/*" onFiles={onFiles} /></div><Button variant="outline" className="hx-signout-button" onClick={onSignOut}><LogOut /> Sign out</Button></section>;
}

function AdminDashboard({
  trips,
  drivers,
  counts,
  activity,
  onOpenTrip,
  onViewTrips,
}: {
  trips: HighwayTrip[];
  drivers: HighwayDriver[];
  counts: { total: number; active: number; onRoad: number; complete: number };
  activity: { person: string; action: string; time: string }[];
  onOpenTrip: (id: string) => void;
  onViewTrips: () => void;
}) {
  const currentTrip = trips.find((trip) => trip.status === "Active");
  return <section className="hx-dashboard"><PageHeading eyebrow={`${currentWeekday} · FLEET OVERVIEW`} title="Good morning, Dana" description="Here’s what’s happening across your fleet today." actions={<Button variant="outline" onClick={onViewTrips}><Route /> View trips</Button>} /><div className="hx-kpi-grid"><MetricCard icon={<Route />} label="Total trips" value={counts.total} note="Across all statuses" tone="blue" /><MetricCard icon={<Activity />} label="Active trips" value={counts.active} note="Currently moving" tone="green" /><MetricCard icon={<Truck />} label="Drivers on road" value={counts.onRoad} note="2 drivers · 2 trucks" tone="amber" /><MetricCard icon={<BadgeCheck />} label="Completed" value={counts.complete} note="Delivered this week" tone="neutral" /></div><div className="hx-dashboard-grid"><section className="hx-ops-map-panel"><div className="hx-panel-heading"><div><p className="hx-eyebrow">LIVE FLEET</p><h2>On the road</h2></div><span className="hx-live-label"><span className="hx-live-indicator" /> Updating live</span></div>{currentTrip ? <div className="hx-map-visual"><div className="hx-map-visual__grid" /><div className="hx-map-region hx-map-region--one" /><div className="hx-map-region hx-map-region--two" /><div className="hx-map-road hx-map-road--one" /><div className="hx-map-road hx-map-road--two" /><div className="hx-map-route"><span className="hx-map-route__start" /><span className="hx-map-route__line" /><span className="hx-map-route__truck"><Truck /></span><span className="hx-map-route__destination"><MapPin /></span></div><div className="hx-map-city hx-map-city--toronto">MISSISSAUGA</div><div className="hx-map-city hx-map-city--windsor">WINDSOR</div><div className="hx-map-city hx-map-city--detroit">DETROIT</div><div className="hx-map-city hx-map-city--chicago">CHICAGO</div><div className="hx-map-pin-label"><strong>{getDriverName(currentTrip.driverIds[0] ?? "", drivers)}</strong><small>{currentTrip.tripNo}</small></div><div className="hx-map-scale">NORTH AMERICA · CENTRAL</div></div> : <div className="hx-map-empty"><Map /><span>No active routes right now.</span></div>}<div className="hx-live-trip-row"><div><span className="hx-live-indicator" /><strong>{currentTrip ? getTripDrivers(currentTrip, drivers) : "No active driver"}</strong><small>{currentTrip?.origin} → {currentTrip?.destination}</small></div><span className="hx-live-trip-row__distance"><small>DISTANCE LEFT</small><strong>{currentTrip ? `${currentTrip.distanceRemaining} mi` : "—"}</strong></span><span className="hx-live-trip-row__eta"><small>ETA</small><strong>{currentTrip?.eta ?? "—"}</strong></span><Button variant="ghost" size="icon" aria-label="Open active trip" disabled={!currentTrip} onClick={() => currentTrip && onOpenTrip(currentTrip.id)}><ArrowRight /></Button></div></section><section className="hx-activity-panel"><div className="hx-panel-heading"><div><p className="hx-eyebrow">AUDIT TRAIL</p><h2>Recent activity</h2></div><span className="hx-activity-icon"><Activity /></span></div><div className="hx-activity-list">{activity.slice(0, 6).map((item, index) => <div className="hx-activity-item" key={`${item.person}-${item.action}-${index}`}><span className={`hx-activity-marker ${index === 0 ? "is-new" : ""}`} /><div><p><strong>{item.person}</strong> {item.action}</p><small>{item.time}</small></div></div>)}</div><Button variant="outline" className="hx-activity-view" onClick={onViewTrips}>View trip activity <ArrowRight /></Button></section></div><section className="hx-upcoming-panel"><div className="hx-panel-heading"><div><p className="hx-eyebrow">TODAY'S DISPATCH</p><h2>Trips to watch</h2></div><Button variant="ghost" size="sm" onClick={onViewTrips}>All trips <ArrowRight /></Button></div><div className="hx-upcoming-list">{trips.filter((trip) => trip.status !== "Complete").slice(0, 3).map((trip) => <button type="button" className="hx-upcoming-row" key={trip.id} onClick={() => onOpenTrip(trip.id)}><span className="hx-upcoming-time"><Clock3 />{trip.startAt.split(" · ")[1] ?? "—"}</span><span className="hx-upcoming-route"><strong>{trip.origin} <ArrowRight /> {trip.destination}</strong><small>{trip.tripNo} · {getTripDrivers(trip, drivers)}</small></span><StatusPill status={trip.status} /><ChevronRight /></button>)}</div></section></section>;
}

function MetricCard({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: number; note: string; tone: string }) {
  return <article className="hx-kpi-card"><span className={`hx-kpi-card__icon hx-kpi-card__icon--${tone}`}>{icon}</span><div className="hx-kpi-card__label">{label}</div><strong>{value}</strong><small>{note}</small></article>;
}

function ReportsTable({ reportTab, trips, drivers, expenses }: { reportTab: string; trips: HighwayTrip[]; drivers: HighwayDriver[]; expenses: HighwayExpense[] }) {
  if (reportTab === "Trips by driver") return <div className="hx-table-wrap"><table className="hx-table"><thead><tr><th>Driver</th><th>Trip</th><th>Load</th><th>Route</th><th>Status</th></tr></thead><tbody>{trips.flatMap((trip) => trip.driverIds.map((driverId) => <tr key={`${trip.id}-${driverId}`}><td>{getDriverName(driverId, drivers)}</td><td><strong>{trip.tripNo}</strong></td><td>{trip.loadNo}</td><td>{trip.origin} <ArrowRight /> {trip.destination}</td><td><StatusPill status={trip.status} /></td></tr>))}</tbody></table></div>;
  if (reportTab === "Fuel per trip") return <div className="hx-table-wrap"><table className="hx-table"><thead><tr><th>Trip</th><th>Driver</th><th>Fuel location</th><th>Quantity</th><th>Amount</th></tr></thead><tbody>{expenses.filter((expense) => expense.kind === "Fuel").map((expense) => { const trip = trips.find((item) => item.id === expense.tripId); return <tr key={expense.id}><td><strong>{trip?.tripNo ?? "—"}</strong></td><td>{trip ? getTripDrivers(trip, drivers) : "—"}</td><td>{expense.location}</td><td>{expense.quantity ?? "—"}</td><td><strong>{formatCurrency(expense.amount, expense.currency)}</strong></td></tr>; })}</tbody></table></div>;
  return <div className="hx-table-wrap"><table className="hx-table"><thead><tr><th>Trip</th><th>Driver</th><th>Date</th><th>Location</th><th>Expense</th><th>Amount</th></tr></thead><tbody>{expenses.map((expense) => { const trip = trips.find((item) => item.id === expense.tripId); return <tr key={expense.id}><td><strong>{trip?.tripNo ?? "—"}</strong></td><td>{trip ? getTripDrivers(trip, drivers) : "—"}</td><td>{expense.date}</td><td>{expense.location}</td><td><span className="hx-report-kind">{expense.kind === "Fuel" ? <Fuel /> : <FileText />}{expense.description}</span></td><td><strong>{formatCurrency(expense.amount, expense.currency)}</strong></td></tr>; })}</tbody></table></div>;
}