import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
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
  Trash2,
  Truck,
  UserRound,
  Users,
  Video,
  WifiOff,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { isExpenseInReportPeriod, type ReportPeriod } from "@/features/highwayx/data";
import { supabase } from "@/features/highwayx/supabase";
import {
  getCurrentUserProfile,
  signInWithIdentifier,
  signOutUser,
  type UserProfile,
} from "@/features/highwayx/auth";
import {
  cancelTripRecord,
  createDriverAccount,
  fetchActivityLogs,
  fetchDrivers,
  fetchTrips,
  saveTripRecord,
  updateDriverContact,
  type ActivityLogRow,
  type DbTrip,
} from "@/features/highwayx/fleet";
import {
  confirmLoadForDriver,
  deleteTripFileAsAdmin,
  evaluateStartTripReadiness,
  fetchFilesForScope,
  getSignedFileUrl,
  startTripForDriver,
  uploadPrivateFile,
  type FileCategory,
  type TripFileRow,
} from "@/features/highwayx/storage";
import {
  addTripExpense,
  fetchExpenses,
  type DbExpense,
} from "@/features/highwayx/expenses";
import {
  fetchThreadMessages,
  saveTripDriverInstructions,
  sendChatMessage,
  subscribeToDriverThread,
  type DbMessage,
} from "@/features/highwayx/comms";
import {
  calculateDistanceMiles,
  estimateEtaText,
  pushDriverLocation,
  startLiveGpsWatcher,
  subscribeToFleetLocations,
} from "@/features/highwayx/tracking";
import {
  enqueueOfflineAction,
  flushOfflineQueue,
  getOfflineQueue,
} from "@/features/highwayx/offline";
import {
  dispatchDriverNotification,
  updateDriverNotifyPreference,
  type NotifyChannel,
} from "@/features/highwayx/notifications";

type WorkspaceRole = "driver" | "admin";
type DriverSection = "Home" | "My Loads" | "Route" | "Message" | "More";
type AdminSection = "Dashboard" | "Trips" | "Drivers" | "Photo Bank" | "Reports" | "Messages";
type LoadTab = "Assigned" | "Active" | "Complete";
type ExpenseFormKind = "fuel" | "other";

type Checkpoint = {
  id: string;
  category: FileCategory;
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
    category: "yard_front",
    label: "In Yard",
    instruction: "Truck & trailer photos · 4 required before departure",
    requiredCount: 4,
    accept: "image/*",
  },
  {
    id: "picked",
    category: "picked",
    label: "Picked Up",
    instruction: "Bill of lading and load documents",
    requiredCount: 1,
    accept: ".pdf,image/*",
  },
  {
    id: "border",
    category: "border",
    label: "Border",
    instruction: "ACE / ACI e-manifest",
    requiredCount: 1,
    accept: ".pdf,image/*",
    optionalForNoBorder: true,
  },
  {
    id: "delivery",
    category: "delivery",
    label: "At Delivery",
    instruction: "1 seal-break video + 2 door-open photos",
    requiredCount: 3,
    accept: "video/*,image/*",
  },
  {
    id: "delivered",
    category: "pod",
    label: "Delivered (POD)",
    instruction: "Upload Proof of Delivery (POD) to mark trip Complete",
    requiredCount: 1,
    accept: ".pdf,image/*",
  },
];

const currentDateLabel = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
}).format(new Date());
const currentWeekday = currentDateLabel.split(",")[0]?.toUpperCase() ?? "TODAY";

function mapDbStatusToLabel(status: DbTrip["status"]): "Assigned" | "Active" | "Complete" | "Cancelled" {
  if (status === "active") return "Active";
  if (status === "complete") return "Complete";
  if (status === "cancelled") return "Cancelled";
  return "Assigned"; // 'assigned' and 'confirmed' both live in Assigned tab until started
}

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

function shortTime(iso?: string) {
  const d = iso ? new Date(iso) : new Date();
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(d);
}

function formatDateShort(iso?: string | null) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso));
}

function getDriverName(driverId: string, drivers: UserProfile[]) {
  return drivers.find((d) => d.id === driverId)?.full_name ?? "Unassigned";
}

function getTripDriversLabel(trip: DbTrip, drivers: UserProfile[]) {
  const ids = trip.trip_drivers?.map((td) => td.driver_id) ?? [];
  if (ids.length === 0) return "Unassigned";
  return ids.map((id) => getDriverName(id, drivers)).join(" & ");
}

function formatCurrency(amount: number, currency = "USD") {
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

function StatusPill({ status }: { status: string }) {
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
  disabled = false,
  onFiles,
}: {
  label: string;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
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
        disabled={disabled}
        onChange={(event) => {
          const list = event.currentTarget.files;
          if (list && list.length > 0) {
            onFiles(Array.from(list));
            event.currentTarget.value = "";
          }
        }}
      />
    </label>
  );
}

export function HighwayXApp() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginRole, setLoginRole] = useState<WorkspaceRole>("driver");
  const role: WorkspaceRole | null = profile?.role ?? null;

  const [driverSection, setDriverSection] = useState<DriverSection>("Home");
  const [adminSection, setAdminSection] = useState<AdminSection>("Dashboard");
  const [loadTab, setLoadTab] = useState<LoadTab>("Assigned");
  const [messageTab, setMessageTab] = useState<"Chat" | "Trip Instructions">("Chat");

  const [trips, setTrips] = useState<DbTrip[]>([]);
  const [drivers, setDrivers] = useState<UserProfile[]>([]);
  const [expenses, setExpenses] = useState<DbExpense[]>([]);
  const [files, setFiles] = useState<TripFileRow[]>([]);
  const [activity, setActivity] = useState<ActivityLogRow[]>([]);

  const [selectedTripId, setSelectedTripId] = useState<string>("");
  const [tripDetailId, setTripDetailId] = useState<string | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState<string>("");
  const [selectedAdminTripId, setSelectedAdminTripId] = useState<string | null>(null);

  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [tripForm, setTripForm] = useState({
    load_number: "",
    truck_number: "",
    trailer_number: "",
    origin: "",
    destination: "",
    stopsText: "",
    border_crossing: false,
    start_date: "",
    finish_date: "",
    primaryDriver: "",
    secondaryDriver: "",
  });

  const [createDriverOpen, setCreateDriverOpen] = useState(false);
  const [newDriverForm, setNewDriverForm] = useState({
    full_name: "",
    driver_id: "",
    email: "",
    phone: "",
    password: "",
  });

  const [chatMessages, setChatMessages] = useState<DbMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatAttachment, setChatAttachment] = useState<File | null>(null);
  const [instructionTripId, setInstructionTripId] = useState<string>("");
  const [instructionDraft, setInstructionDraft] = useState("");

  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [queuedCount, setQueuedCount] = useState(0);

  const [expenseFormKind, setExpenseFormKind] = useState<ExpenseFormKind>("fuel");
  const [expenseReceiptFile, setExpenseReceiptFile] = useState<File | null>(null);

  const [selectedMedia, setSelectedMedia] = useState<{ file: TripFileRow; signedUrl: string } | null>(null);
  const [mediaTripFilter, setMediaTripFilter] = useState("all");
  const [mediaDriverFilter, setMediaDriverFilter] = useState("all");

  const [reportTab, setReportTab] = useState("Expenses by trip");
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>("This week");
  const [reportTripFilter, setReportTripFilter] = useState("all");

  const [mobileAdminMenuOpen, setMobileAdminMenuOpen] = useState(false);
  const [driverProfileEditing, setDriverProfileEditing] = useState(false);
  const [driverProfileDraft, setDriverProfileDraft] = useState({ phone: "", email: "" });

  // 1. Restore session on mount
  useEffect(() => {
    let mounted = true;
    getCurrentUserProfile().then((p) => {
      if (mounted) {
        setProfile(p);
        setAuthLoading(false);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session && mounted) {
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // 2. Offline detection & auto-sync queue (Requirement #10)
  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOffline(!navigator.onLine);
    setQueuedCount(getOfflineQueue().length);

    const handleOnline = async () => {
      setIsOffline(false);
      const synced = await flushOfflineQueue(async (item) => {
        if (item.kind === "confirm_load") {
          await confirmLoadForDriver(String(item.payload.driverId), String(item.payload.tripId));
        } else if (item.kind === "start_trip") {
          await startTripForDriver(String(item.payload.driverId), String(item.payload.tripId));
        } else if (item.kind === "gps_ping") {
          await pushDriverLocation(
            String(item.payload.tripId),
            String(item.payload.driverId),
            Number(item.payload.lat),
            Number(item.payload.lng)
          );
        }
      });
      setQueuedCount(getOfflineQueue().length);
      if (synced > 0) {
        setNotice(`Back online · synced ${synced} queued update(s).`);
        loadAllData();
      }
    };

    const handleOffline = () => setIsOffline(true);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [profile]);

  // 3. Load initial data after login
  const loadAllData = async () => {
    if (!profile) return;
    try {
      const [tripsData, filesData, expensesData] = await Promise.all([
        fetchTrips(),
        fetchFilesForScope(profile.role === "driver" ? { driverId: profile.id } : undefined),
        fetchExpenses(
          profile.role === "driver"
            ? { driverId: profile.id, applyDriver15DayRule: true }
            : undefined
        ),
      ]);
      setTrips(tripsData);
      setFiles(filesData);
      setExpenses(expensesData);

      if (tripsData.length > 0 && !selectedTripId) {
        setSelectedTripId(tripsData[0].id);
      }

      if (profile.role === "admin") {
        const [driversData, logsData] = await Promise.all([fetchDrivers(), fetchActivityLogs(30)]);
        setDrivers(driversData);
        setActivity(logsData);
        if (driversData.length > 0 && !selectedDriverId) {
          setSelectedDriverId(driversData[0].id);
        }
      } else {
        setDrivers([profile]);
      }
    } catch (err) {
      console.error("Data load error:", err);
    }
  };

  useEffect(() => {
    if (profile) {
      loadAllData();
    }
  }, [profile]);

  // 4. Live Chat subscription per driver thread (Requirement #8)
  const activeChatThreadId = role === "admin" ? selectedDriverId : profile?.id ?? "";
  useEffect(() => {
    if (!activeChatThreadId) return;
    fetchThreadMessages(activeChatThreadId).then(setChatMessages).catch(() => {});

    const unsub = subscribeToDriverThread(activeChatThreadId, (newMsg) => {
      setChatMessages((prev) => (prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]));
    });
    return unsub;
  }, [activeChatThreadId]);

  // 5. Live GPS tracking when driver has an active trip & Admin live map listener (Requirement #9)
  const driverActiveTrip = useMemo(
    () => trips.find((t) => t.status === "active" && t.trip_drivers?.some((td) => td.driver_id === profile?.id)),
    [trips, profile]
  );

  useEffect(() => {
    if (role === "driver" && profile && driverActiveTrip) {
      return startLiveGpsWatcher({
        tripId: driverActiveTrip.id,
        driverId: profile.id,
        onLocation: (lat, lng) => {
          if (!navigator.onLine) {
            enqueueOfflineAction("gps_ping", { tripId: driverActiveTrip.id, driverId: profile.id, lat, lng });
            setQueuedCount(getOfflineQueue().length);
          }
        },
      });
    }

    if (role === "admin") {
      return subscribeToFleetLocations((updated) => {
        setTrips((prev) =>
          prev.map((t) =>
            t.id !== updated.trip_id
              ? t
              : {
                  ...t,
                  trip_drivers: t.trip_drivers?.map((td) =>
                    td.driver_id === updated.driver_id ? { ...td, ...updated } : td
                  ),
                }
          )
        );
      });
    }
  }, [role, profile, driverActiveTrip?.id]);

  // Derived collections
  const visibleTrips = useMemo(() => trips.filter((t) => t.status !== "cancelled"), [trips]);
  const driverTrips = useMemo(
    () =>
      role === "driver" && profile
        ? trips.filter((t) => t.trip_drivers?.some((td) => td.driver_id === profile.id))
        : trips,
    [trips, role, profile]
  );
  const selectedTrip = trips.find((t) => t.id === (tripDetailId ?? selectedTripId)) ?? driverActiveTrip ?? driverTrips[0];
  const selectedAdminTrip = trips.find((t) => t.id === selectedAdminTripId) ?? null;
  const selectedDriver = drivers.find((d) => d.id === selectedDriverId) ?? drivers[0];

  const driverCounts: Record<LoadTab, number> = {
    Assigned: driverTrips.filter((t) => mapDbStatusToLabel(t.status) === "Assigned").length,
    Active: driverTrips.filter((t) => mapDbStatusToLabel(t.status) === "Active").length,
    Complete: driverTrips.filter((t) => mapDbStatusToLabel(t.status) === "Complete").length,
  };

  // Auth handlers
  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginError("");
    setLoginLoading(true);
    const formData = new FormData(event.currentTarget);
    const identity = String(formData.get("identity") ?? "");
    const password = String(formData.get("password") ?? "");
    const driverId = loginRole === "driver" ? String(formData.get("driver-id") ?? "") : undefined;

    try {
      const loggedIn = await signInWithIdentifier(identity, password, driverId);
      setProfile(loggedIn);
      setNotice(`Welcome back, ${loggedIn.full_name}.`);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setProfile(null);
    setTripDetailId(null);
  };

  // Driver Actions
  const openTrip = (tripId: string) => {
    setSelectedTripId(tripId);
    setTripDetailId(tripId);
    setDriverSection("My Loads");
  };

  const handleConfirmLoad = async (tripId: string) => {
    if (!profile) return;
    if (isOffline) {
      enqueueOfflineAction("confirm_load", { driverId: profile.id, tripId });
      setQueuedCount(getOfflineQueue().length);
      setNotice("Offline: Load confirmation queued and will sync automatically.");
      return;
    }
    setBusy(true);
    try {
      await confirmLoadForDriver(profile.id, tripId);
      await loadAllData();
      setNotice("Load confirmed. Complete your yard photos & documents to start.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Unable to confirm load.");
    } finally {
      setBusy(false);
    }
  };

  const handleCheckpointUpload = async (tripId: string, checkpoint: Checkpoint, pickedFiles: File[]) => {
    if (!profile) return;
    setBusy(true);
    try {
      const yardSlots: FileCategory[] = ["yard_front", "yard_back", "yard_left", "yard_right"];
      for (let i = 0; i < pickedFiles.length; i++) {
        const cat: FileCategory =
          checkpoint.id === "yard" ? yardSlots[i % yardSlots.length] : checkpoint.category;
        await uploadPrivateFile({
          driverId: profile.id,
          tripId,
          category: cat,
          rawFile: pickedFiles[i],
        });
      }
      await loadAllData();
      if (checkpoint.category === "pod") {
        setNotice("POD uploaded! Trip is now marked Complete and expense report is unlocked.");
      } else {
        setNotice(`${pickedFiles.length} file(s) compressed and uploaded.`);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleProfileDocUpload = async (category: "license" | "passport", pickedFiles: File[]) => {
    if (!profile || pickedFiles.length === 0) return;
    setBusy(true);
    try {
      await uploadPrivateFile({
        driverId: profile.id,
        tripId: null,
        category,
        rawFile: pickedFiles[0],
      });
      await loadAllData();
      setNotice(`${category === "license" ? "Driver license" : "Passport"} uploaded.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Document upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleStartTrip = async (tripId: string) => {
    if (!profile) return;
    if (isOffline) {
      enqueueOfflineAction("start_trip", { driverId: profile.id, tripId });
      setQueuedCount(getOfflineQueue().length);
      setNotice("Offline: Start Trip queued for sync.");
      return;
    }
    setBusy(true);
    try {
      await startTripForDriver(profile.id, tripId);
      await loadAllData();
      setNotice("Trip started! Live GPS tracking is now active.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not start trip.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddExpense = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile || !selectedTrip) return;
    const form = event.currentTarget;
    const fd = new FormData(form);
    const datePart = String(fd.get("date") ?? "");
    const timePart = String(fd.get("time") ?? "12:00");
    const expenseTime = datePart ? new Date(`${datePart}T${timePart}`).toISOString() : new Date().toISOString();

    setBusy(true);
    try {
      await addTripExpense({
        tripId: selectedTrip.id,
        driverId: profile.id,
        expenseType: expenseFormKind,
        amount: Number(fd.get("amount") ?? 0),
        currency: String(fd.get("currency") ?? "USD"),
        fuelQuantity: expenseFormKind === "fuel" ? Number(fd.get("quantity") ?? 0) : null,
        fuelUnit: expenseFormKind === "fuel" ? (String(fd.get("fuel_unit") ?? "litre") as "litre" | "gallon") : null,
        vendorOrNote: `${String(fd.get("location") ?? "")} · ${String(fd.get("description") ?? "")}`,
        expenseTime,
        receiptFile: expenseReceiptFile,
      });
      form.reset();
      setExpenseReceiptFile(null);
      await loadAllData();
      setNotice("Expense saved to trip record.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to save expense.");
    } finally {
      setBusy(false);
    }
  };

  const downloadTripExpenses = (tripId: string) => {
    const trip = trips.find((t) => t.id === tripId);
    const tripExps = expenses.filter((e) => e.trip_id === tripId);
    makeCsvDownload(`highwayx-${trip?.load_number ?? tripId}-expenses.csv`, [
      ["Load #", "Date/Time", "Type", "Details", "Fuel Qty", "Unit", "Amount", "Currency"],
      ...tripExps.map((e) => [
        trip?.load_number ?? "",
        new Date(e.expense_time).toLocaleString(),
        e.expense_type,
        e.vendor_or_note ?? "",
        e.fuel_quantity ?? "",
        e.fuel_unit ?? "",
        e.amount,
        e.currency,
      ]),
    ]);
  };

  // Messaging & Instructions
  const handleSendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile || !activeChatThreadId) return;
    if (!chatDraft.trim() && !chatAttachment) return;
    setBusy(true);
    try {
      const sent = await sendChatMessage({
        driverThreadId: activeChatThreadId,
        senderId: profile.id,
        body: chatDraft,
        attachmentFile: chatAttachment,
        tripId: selectedTrip?.id ?? null,
      });
      setChatMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setChatDraft("");
      setChatAttachment(null);
      if (role === "admin") {
        await dispatchDriverNotification({
          driverId: activeChatThreadId,
          title: "New message from HighwayX Dispatch",
          message: sent.body || "Dispatch sent you an attachment.",
        });
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInstructions = async () => {
    if (!profile || !selectedDriverId || !instructionTripId) return;
    setBusy(true);
    try {
      await saveTripDriverInstructions({
        adminId: profile.id,
        tripId: instructionTripId,
        driverId: selectedDriverId,
        instructions: instructionDraft,
      });
      await dispatchDriverNotification({
        driverId: selectedDriverId,
        title: "Updated Trip Instructions",
        message: instructionDraft.slice(0, 140),
      });
      await loadAllData();
      setNotice("Trip instructions saved for this driver and trip.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to save instructions.");
    } finally {
      setBusy(false);
    }
  };

  // Admin Trip & Driver CRUD
  const openTripEditor = (trip: DbTrip) => {
    setSelectedAdminTripId(trip.id);
    setCreateTripOpen(false);
    setTripForm({
      load_number: trip.load_number,
      truck_number: trip.truck_number,
      trailer_number: trip.trailer_number,
      origin: trip.origin,
      destination: trip.destination,
      stopsText: (trip.stops ?? []).join(", "),
      border_crossing: trip.border_crossing,
      start_date: trip.start_date ? trip.start_date.slice(0, 16) : "",
      finish_date: trip.finish_date ? trip.finish_date.slice(0, 16) : "",
      primaryDriver: trip.trip_drivers?.[0]?.driver_id ?? "",
      secondaryDriver: trip.trip_drivers?.[1]?.driver_id ?? "",
    });
  };

  const openTripCreator = () => {
    setSelectedAdminTripId(null);
    setCreateTripOpen(true);
    setTripForm({
      load_number: `LD-${Math.floor(1000 + Math.random() * 9000)}`,
      truck_number: "",
      trailer_number: "",
      origin: "",
      destination: "",
      stopsText: "",
      border_crossing: false,
      start_date: new Date().toISOString().slice(0, 16),
      finish_date: "",
      primaryDriver: drivers[0]?.id ?? "",
      secondaryDriver: "",
    });
  };

  const handleSaveTrip = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile) return;
    setBusy(true);
    try {
      const stops = tripForm.stopsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await saveTripRecord(profile.id, {
        id: selectedAdminTrip?.id,
        load_number: tripForm.load_number,
        truck_number: tripForm.truck_number,
        trailer_number: tripForm.trailer_number,
        origin: tripForm.origin,
        destination: tripForm.destination,
        stops,
        border_crossing: tripForm.border_crossing,
        start_date: new Date(tripForm.start_date).toISOString(),
        finish_date: tripForm.finish_date ? new Date(tripForm.finish_date).toISOString() : "",
        driver_ids: [tripForm.primaryDriver, tripForm.secondaryDriver],
      });
      setSelectedAdminTripId(null);
      setCreateTripOpen(false);
      await loadAllData();
      setNotice(`Trip ${tripForm.load_number} saved.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to save trip.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancelTrip = async (trip: DbTrip) => {
    if (!profile) return;
    await cancelTripRecord(profile.id, trip.id, trip.load_number);
    await loadAllData();
    setNotice(`Trip ${trip.load_number} cancelled.`);
  };

  const handleCreateDriver = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      await createDriverAccount(newDriverForm);
      setCreateDriverOpen(false);
      setNewDriverForm({ full_name: "", driver_id: "", email: "", phone: "", password: "" });
      await loadAllData();
      setNotice("Driver account created.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to create driver.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDriverContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile || !selectedDriver) return;
    await updateDriverContact(profile.id, selectedDriver.id, driverProfileDraft);
    setDriverProfileEditing(false);
    await loadAllData();
    setNotice("Driver contact updated.");
  };

  const handlePreviewFile = async (file: TripFileRow) => {
    try {
      const signedUrl = await getSignedFileUrl(file.storage_path);
      setSelectedMedia({ file, signedUrl });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Unable to load signed preview.");
    }
  };

  const handleDeletePhotoBankFile = async (file: TripFileRow) => {
    if (!profile || role !== "admin") return;
    await deleteTripFileAsAdmin(profile.id, file);
    if (selectedMedia?.file.id === file.id) setSelectedMedia(null);
    await loadAllData();
    setNotice("File deleted from storage.");
  };

  // ==========================================
  // RENDER: SESSION LOADING OR LOGIN SCREEN
  // ==========================================
  if (authLoading) {
    return (
      <div className="hx-login-screen">
        <main className="hx-login-panel">
          <div className="hx-login-form-wrap">
            <BrandMark />
            <p>Restoring session...</p>
          </div>
        </main>
      </div>
    );
  }

  if (!role || !profile) {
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
                <input
                  type="text"
                  name="identity"
                  autoComplete="username"
                  placeholder={loginRole === "driver" ? "Email, phone, or Driver ID" : "Admin email or phone"}
                  required
                />
              </label>
              <label className="hx-field">
                <span>Password</span>
                <input type="password" name="password" autoComplete="current-password" placeholder="Enter your password" required />
              </label>
              {loginRole === "driver" && (
                <label className="hx-field">
                  <span>Driver ID</span>
                  <input type="text" name="driver-id" placeholder="e.g. DRV-101" required />
                </label>
              )}
              {loginError && <p className="hx-notice" role="alert">{loginError}</p>}
              <Button className="hx-login-submit" type="submit" disabled={loginLoading}>
                {loginLoading ? "Signing in..." : <>Continue as {loginRole === "driver" ? "driver" : "admin"}<ArrowRight /></>}
              </Button>
            </form>
            <div className="hx-login-toggle">
              <span>{loginRole === "driver" ? "Dispatch team?" : "On the road?"}</span>
              <Button variant="link" onClick={() => setLoginRole(loginRole === "driver" ? "admin" : "driver")}>
                {loginRole === "driver" ? "Admin sign in" : "Driver sign in"}
              </Button>
            </div>
            <div className="hx-demo-note"><ShieldCheck /><span>Protected by database row-level security</span></div>
          </div>
          <div className="hx-login-panel__bottom"><span>© 2026 HighwayX Logistics</span><span><CircleHelp /> Need help?</span></div>
        </main>
      </div>
    );
  }

  // ==========================================
  // RENDER: DRIVER APP
  // ==========================================
  if (role === "driver") {
    const trip = selectedTrip;
    const myAssignment = trip?.trip_drivers?.find((td) => td.driver_id === profile.id);
    const tripFiles = trip ? files.filter((f) => f.trip_id === trip.id) : [];
    const profileDocs = files.filter((f) => f.trip_id === null);

    const readiness = evaluateStartTripReadiness({
      loadConfirmed: Boolean(myAssignment?.load_confirmed),
      driverProfileFiles: profileDocs,
      tripFiles,
    });

    const getCheckpointCount = (cp: Checkpoint) => {
      if (cp.id === "yard") return tripFiles.filter((f) => f.category.startsWith("yard_")).length;
      return tripFiles.filter((f) => f.category === cp.category).length;
    };

    const tabTrips = driverTrips.filter((t) => mapDbStatusToLabel(t.status) === loadTab);
    const selectedTripExpenses = expenses.filter((e) => e.trip_id === trip?.id);

    // Current trip instructions for this driver
    const activeInstructionRow =
      trip?.trip_drivers?.find((td) => td.driver_id === profile.id && td.instructions) ??
      driverTrips.flatMap((t) => t.trip_drivers ?? []).find((td) => td.driver_id === profile.id && td.instructions);

    return (
      <div className="hx-driver-stage">
        <div className="hx-driver-frame">
          <header className="hx-driver-header">
            <BrandMark small />
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              {isOffline && (
                <span className="hx-status hx-status--assigned" title="Offline mode">
                  <WifiOff size={14} /> Offline ({queuedCount})
                </span>
              )}
              <Button className="hx-icon-button" variant="ghost" size="icon" aria-label="Notifications" onClick={() => setNotice("You're all caught up.")}><Bell /></Button>
            </div>
          </header>
          {notice && <div className="hx-notice" role="status"><CheckCircle2 />{notice}<Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={() => setNotice("")}><X /></Button></div>}
          <main className="hx-driver-content">
            {tripDetailId && trip ? (
              <div className="hx-trip-detail">
                <Button variant="ghost" className="hx-back-button" onClick={() => { setTripDetailId(null); setDriverSection("My Loads"); }}><ArrowLeft /> My loads</Button>
                <PageHeading eyebrow="MANAGE TRIP" title={trip.load_number} description={`Truck ${trip.truck_number} · ${getTripDriversLabel(trip, drivers)}`} actions={<StatusPill status={mapDbStatusToLabel(trip.status)} />} />
                <div className="hx-trip-summary">
                  <div className="hx-trip-summary__route">
                    <div><span>Pickup</span><strong>{trip.origin}</strong><small>{formatDateShort(trip.start_date)}</small></div>
                    <ArrowRight />
                    <div><span>Delivery</span><strong>{trip.destination}</strong><small>{formatDateShort(trip.finish_date)}</small></div>
                  </div>
                  <div className="hx-trip-summary__meta">
                    <span><Truck /> Truck <b>{trip.truck_number}</b></span>
                    <span><Box /> Trailer <b>{trip.trailer_number}</b></span>
                    <span><Users /> Driver <b>{getTripDriversLabel(trip, drivers)}</b></span>
                  </div>
                </div>

                {/* Step 1: Confirm Load -> Upload Docs + 4 Yard Photos -> Start Trip */}
                <div className="hx-trip-start-row">
                  <div>
                    <strong>
                      {!readiness.loadConfirmed
                        ? "Step 1: Confirm this load"
                        : trip.status === "active"
                          ? "Trip in progress · GPS live"
                          : trip.status === "complete"
                            ? "Trip delivered"
                            : "Ready for departure?"}
                    </strong>
                    <p>
                      {!readiness.loadConfirmed
                        ? "Confirm your assignment first before uploading yard photos."
                        : trip.status === "complete"
                          ? "POD uploaded. Expense report is unlocked below."
                          : `Yard photos: ${readiness.yardCount}/4 · License: ${readiness.hasLicense ? "OK" : "Missing"} · Passport: ${readiness.hasPassport ? "OK" : "Missing"}`}
                    </p>
                  </div>
                  {!readiness.loadConfirmed ? (
                    <Button disabled={busy} onClick={() => handleConfirmLoad(trip.id)}>
                      <Check /> Confirm load
                    </Button>
                  ) : (
                    <Button
                      disabled={trip.status === "active" || trip.status === "complete" || !readiness.canStart || busy}
                      onClick={() => handleStartTrip(trip.id)}
                    >
                      {trip.status === "active" ? <><Check /> Trip started</> : trip.status === "complete" ? "Delivered" : <>Start trip <ArrowRight /></>}
                    </Button>
                  )}
                </div>

                <section className="hx-section-block">
                  <div className="hx-section-heading">
                    <div><p className="hx-eyebrow">TRIP CHECKLIST</p><h2>Progress & documents</h2></div>
                    <span className="hx-muted-label">{trip.border_crossing ? "Border crossing" : "Domestic route"}</span>
                  </div>
                  <div className="hx-progress-track" aria-label="Trip steps">
                    {checkpoints.map((checkpoint, index) => {
                      const count = getCheckpointCount(checkpoint);
                      const skipped = checkpoint.optionalForNoBorder && !trip.border_crossing;
                      const complete = skipped || count >= checkpoint.requiredCount;
                      const activeStep = !complete && checkpoints.slice(0, index).every((prior) => getCheckpointCount(prior) >= prior.requiredCount || (prior.optionalForNoBorder && !trip.border_crossing));
                      return <div key={checkpoint.id} className={`hx-progress-step ${complete ? "is-complete" : activeStep ? "is-current" : ""}`}><span>{complete ? <Check /> : index + 1}</span><small>{checkpoint.label}</small></div>;
                    })}
                  </div>
                  <div className="hx-checkpoint-list">
                    {checkpoints.map((checkpoint, idx) => {
                      const count = getCheckpointCount(checkpoint);
                      const skipped = checkpoint.optionalForNoBorder && !trip.border_crossing;
                      return (
                        <article key={checkpoint.id} className={`hx-checkpoint ${count >= checkpoint.requiredCount || skipped ? "is-done" : ""}`}>
                          <div className="hx-checkpoint__marker">{count >= checkpoint.requiredCount || skipped ? <Check /> : <span>{idx + 1}</span>}</div>
                          <div className="hx-checkpoint__body">
                            <div className="hx-checkpoint__top"><strong>{checkpoint.label}</strong><span>{skipped ? "Not required" : count >= checkpoint.requiredCount ? "Complete" : `${count} / ${checkpoint.requiredCount} files`}</span></div>
                            <p>{skipped ? "No border crossing on this trip." : checkpoint.instruction}</p>
                            {!skipped && (
                              <UploadField
                                label={busy ? "Compressing & uploading..." : count ? "Add more files" : "Upload files"}
                                accept={checkpoint.accept}
                                disabled={busy || !readiness.loadConfirmed}
                                onFiles={(picked) => handleCheckpointUpload(trip.id, checkpoint, picked)}
                              />
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>

                <section className="hx-section-block">
                  <div className="hx-section-heading"><div><p className="hx-eyebrow">ON THE ROAD</p><h2>Expenses</h2></div><span className="hx-muted-label">Visible for 15 days</span></div>
                  <div className="hx-expense-switch" role="tablist" aria-label="Expense type">
                    {(["fuel", "other"] as ExpenseFormKind[]).map((kind) => (
                      <Button key={kind} role="tab" aria-selected={expenseFormKind === kind} variant={expenseFormKind === kind ? "secondary" : "ghost"} onClick={() => setExpenseFormKind(kind)}>
                        {kind === "fuel" ? <Fuel /> : <FileText />}{kind === "fuel" ? "Fuel receipt" : "Other expense"}
                      </Button>
                    ))}
                  </div>
                  <form className="hx-expense-form" onSubmit={handleAddExpense}>
                    <label className="hx-field"><span>Date</span><input name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></label>
                    <label className="hx-field"><span>Time</span><input name="time" type="time" defaultValue="12:00" required /></label>
                    <label className="hx-field"><span>City / province</span><input name="location" placeholder="e.g. Windsor, ON" required /></label>
                    {expenseFormKind === "fuel" ? (
                      <>
                        <label className="hx-field"><span>Fuel quantity</span><input name="quantity" type="number" step="0.01" placeholder="e.g. 240" required /></label>
                        <label className="hx-field">
                          <span>Unit</span>
                          <select name="fuel_unit" defaultValue="litre">
                            <option value="litre">Litres (L)</option>
                            <option value="gallon">Gallons (gal)</option>
                          </select>
                        </label>
                        <label className="hx-field"><span>Station / notes</span><input name="description" placeholder="e.g. Diesel · Flying J" required /></label>
                      </>
                    ) : (
                      <label className="hx-field"><span>Description</span><input name="description" placeholder="e.g. Scale ticket / Parking" required /></label>
                    )}
                    <label className="hx-field"><span>Amount</span><input name="amount" type="number" min="0.01" step="0.01" placeholder="0.00" required /></label>
                    <label className="hx-field"><span>Currency</span><select name="currency" defaultValue="USD"><option value="USD">USD</option><option value="CAD">CAD</option></select></label>
                    <div className="hx-expense-attachment">
                      <UploadField
                        label={expenseReceiptFile ? `Selected: ${expenseReceiptFile.name}` : "Attach receipt photo (optional)"}
                        accept=".pdf,image/*"
                        multiple={false}
                        onFiles={(picked) => setExpenseReceiptFile(picked[0] ?? null)}
                      />
                    </div>
                    <Button className="hx-expense-submit" type="submit" disabled={busy}><Plus /> Add expense</Button>
                  </form>
                  <div className="hx-expense-list">
                    {selectedTripExpenses.length > 0 ? selectedTripExpenses.map((expense) => (
                      <div className="hx-expense-row" key={expense.id}>
                        <span className="hx-expense-row__icon">{expense.expense_type === "fuel" ? <Fuel /> : <FileText />}</span>
                        <div>
                          <strong>{expense.vendor_or_note ?? expense.expense_type}</strong>
                          <small>
                            {new Date(expense.expense_time).toLocaleString()}
                            {expense.fuel_quantity ? ` · ${expense.fuel_quantity} ${expense.fuel_unit}` : ""}
                          </small>
                        </div>
                        <b>{formatCurrency(expense.amount, expense.currency)}</b>
                      </div>
                    )) : <div className="hx-empty-inline">No expense slips in the last 15 days for this trip.</div>}
                  </div>
                  {trip.status === "complete" && (
                    <Button variant="outline" className="hx-download-report" onClick={() => downloadTripExpenses(trip.id)}>
                      <ArrowDownToLine /> Download expense report
                    </Button>
                  )}
                </section>
              </div>
            ) : (
              <>
                {driverSection === "Home" && (
                  <DriverHome
                    profile={profile}
                    trips={driverTrips}
                    activeTrip={driverActiveTrip}
                    counts={driverCounts}
                    onOpenTrip={openTrip}
                    onSetSection={setDriverSection}
                  />
                )}
                {driverSection === "My Loads" && (
                  <section className="hx-driver-page">
                    <PageHeading eyebrow="YOUR WORK" title="My loads" description="Your assigned, active and completed trips." />
                    <div className="hx-tab-list" role="tablist" aria-label="Load status">
                      {(["Assigned", "Active", "Complete"] as LoadTab[]).map((tab) => (
                        <Button key={tab} role="tab" aria-selected={loadTab === tab} variant={loadTab === tab ? "secondary" : "ghost"} onClick={() => setLoadTab(tab)}>
                          {tab}<span className="hx-tab-count">{driverCounts[tab]}</span>
                        </Button>
                      ))}
                    </div>
                    <div className="hx-load-list">
                      {tabTrips.length ? tabTrips.map((item) => (
                        <TripListCard key={item.id} trip={item} drivers={drivers} onOpen={() => openTrip(item.id)} />
                      )) : (
                        <div className="hx-empty-state"><Box /><h3>No {loadTab.toLowerCase()} loads</h3><p>New trip assignments will appear here.</p></div>
                      )}
                    </div>
                  </section>
                )}
                {driverSection === "Route" && <DriverRoute trip={driverActiveTrip ?? trip} profileId={profile.id} onOpenTrip={openTrip} />}
                {driverSection === "Message" && (
                  <DriverMessages
                    profile={profile}
                    tab={messageTab}
                    setTab={setMessageTab}
                    messages={chatMessages}
                    draft={chatDraft}
                    setDraft={setChatDraft}
                    attachment={chatAttachment}
                    setAttachment={setChatAttachment}
                    instructions={activeInstructionRow?.instructions || "No trip instructions yet."}
                    onSend={handleSendMessage}
                    onPreviewFile={handlePreviewFile}
                  />
                )}
                {driverSection === "More" && (
                  <DriverProfile
                    profile={profile}
                    profileDocs={profileDocs}
                    onUploadDoc={handleProfileDocUpload}
                    onChangeNotify={async (channel) => {
                      await updateDriverNotifyPreference(profile.id, channel);
                      setProfile({ ...profile, notify_preference: channel });
                      setNotice(`Notifications set to ${channel.toUpperCase()}.`);
                    }}
                    onSignOut={handleSignOut}
                  />
                )}
              </>
            )}
          </main>
          {!tripDetailId && (
            <nav className="hx-driver-bottom-nav" aria-label="Driver navigation">
              {driverNavigation.map(({ label, icon: Icon }) => (
                <Button key={label} variant="ghost" className={driverSection === label ? "is-active" : ""} onClick={() => setDriverSection(label)}>
                  <Icon /><span>{label}</span>
                </Button>
              ))}
            </nav>
          )}
        </div>

        {/* Private Signed-URL Modal Preview */}
        {selectedMedia && (
          <div className="hx-media-preview" style={{ position: "fixed", inset: "1rem", zIndex: 50, background: "var(--background)", border: "1px solid var(--border)", padding: "1rem", borderRadius: "12px", overflow: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
              <strong>{selectedMedia.file.category.toUpperCase()}</strong>
              <Button variant="ghost" size="icon" onClick={() => setSelectedMedia(null)}><X /></Button>
            </div>
            {selectedMedia.file.file_type === "image" ? (
              <img src={selectedMedia.signedUrl} alt={selectedMedia.file.category} style={{ maxWidth: "100%", borderRadius: "8px" }} />
            ) : selectedMedia.file.file_type === "video" ? (
              <video src={selectedMedia.signedUrl} controls style={{ maxWidth: "100%", borderRadius: "8px" }} />
            ) : (
              <a href={selectedMedia.signedUrl} target="_blank" rel="noreferrer" className="hx-login-submit">Open PDF Document</a>
            )}
          </div>
        )}
      </div>
    );
  }

  // ==========================================
  // RENDER: ADMIN WORKSPACE
  // ==========================================
  const statusCounts = {
    total: visibleTrips.length,
    active: trips.filter((t) => t.status === "active").length,
    onRoad: trips.filter((t) => t.status === "active").reduce((acc, t) => acc + (t.trip_drivers?.length ?? 0), 0),
    complete: trips.filter((t) => t.status === "complete").length,
  };

  const filteredMedia = files.filter(
    (f) => (mediaTripFilter === "all" || f.trip_id === mediaTripFilter) && (mediaDriverFilter === "all" || f.driver_id === mediaDriverFilter)
  );

  const reportExpenses = expenses.filter(
    (e) => (reportTripFilter === "all" || e.trip_id === reportTripFilter) && isExpenseInReportPeriod(e.expense_time, reportPeriod, new Date())
  );
  const reportTrips = visibleTrips.filter((t) => reportTripFilter === "all" || t.id === reportTripFilter);

  const exportReport = () => {
    makeCsvDownload(`highwayx-${reportTab.toLowerCase().replaceAll(" ", "-")}.csv`, [
      ["Trip / Load", "Driver", "Date", "Type", "Details", "Fuel", "Amount", "Currency"],
      ...reportExpenses.map((e) => {
        const t = trips.find((item) => item.id === e.trip_id);
        return [
          t?.load_number ?? "—",
          getDriverName(e.driver_id, drivers),
          new Date(e.expense_time).toLocaleString(),
          e.expense_type,
          e.vendor_or_note ?? "",
          e.fuel_quantity ? `${e.fuel_quantity} ${e.fuel_unit}` : "",
          e.amount,
          e.currency,
        ];
      }),
    ]);
  };

  return (
    <div className="hx-admin-shell">
      <aside className="hx-admin-sidebar">
        <div className="hx-admin-sidebar__brand"><BrandMark /></div>
        <div className="hx-workspace-label">FLEET OPERATIONS</div>
        <nav className="hx-admin-nav" aria-label="Admin navigation">
          {adminNavigation.map(({ label, icon: Icon }) => (
            <Button key={label} variant="ghost" className={adminSection === label ? "is-active" : ""} onClick={() => setAdminSection(label)}>
              <Icon /><span>{label}</span>
            </Button>
          ))}
        </nav>
        <div className="hx-sidebar-bottom">
          <div className="hx-dispatch-status"><span className="hx-live-indicator" /><div><strong>Dispatch online</strong><small>Realtime synced</small></div></div>
          <Button variant="ghost" className="hx-account-button" onClick={handleSignOut}>
            <span className="hx-avatar hx-avatar--nav">{profile.full_name.slice(0, 2).toUpperCase()}</span>
            <span><strong>{profile.full_name}</strong><small>Administrator</small></span>
            <ChevronDown />
          </Button>
        </div>
      </aside>

      <div className="hx-admin-main">
        <header className="hx-admin-topbar">
          <div className="hx-admin-topbar__mobile">
            <BrandMark small />
            <Button variant="ghost" size="icon" aria-label="Menu" onClick={() => setMobileAdminMenuOpen((o) => !o)}><Menu /></Button>
          </div>
          <div className="hx-breadcrumb"><span>HighwayX</span><ChevronRight /><strong>{adminSection}</strong></div>
          <div className="hx-topbar-actions">
            <span className="hx-topbar-date"><CalendarDays />{currentDateLabel}</span>
            <Button variant="ghost" size="icon" aria-label="Notifications" onClick={() => setNotice("You're all caught up.")}><Bell /></Button>
            <span className="hx-avatar">{profile.full_name.slice(0, 2).toUpperCase()}</span>
          </div>
        </header>

        {mobileAdminMenuOpen && (
          <nav className="hx-mobile-admin-menu" aria-label="Admin navigation">
            {adminNavigation.map(({ label, icon: Icon }) => (
              <Button key={label} variant="ghost" className={adminSection === label ? "is-active" : ""} onClick={() => { setAdminSection(label); setMobileAdminMenuOpen(false); }}>
                <Icon /><span>{label}</span>
              </Button>
            ))}
          </nav>
        )}

        {notice && <div className="hx-notice hx-notice--admin" role="status"><CheckCircle2 />{notice}<Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={() => setNotice("")}><X /></Button></div>}

        <main className="hx-admin-content">
          {adminSection === "Dashboard" && (
            <AdminDashboard
              adminName={profile.full_name}
              trips={visibleTrips}
              drivers={drivers}
              counts={statusCounts}
              activity={activity}
              onOpenTrip={(id) => {
                setAdminSection("Trips");
                const trip = trips.find((item) => item.id === id);
                if (trip) openTripEditor(trip);
              }}
              onViewTrips={() => setAdminSection("Trips")}
            />
          )}

          {adminSection === "Trips" && (
            <section>
              <PageHeading eyebrow="FLEET OPERATIONS" title="Trips" description="Create, assign and track every load." actions={<Button onClick={openTripCreator}><Plus /> Create trip</Button>} />
              {(createTripOpen || selectedAdminTrip) && (
                <form className="hx-editor-panel" onSubmit={handleSaveTrip}>
                  <div className="hx-editor-panel__header">
                    <div><p className="hx-eyebrow">{selectedAdminTrip ? "TRIP EDITOR" : "NEW ASSIGNMENT"}</p><h2>{selectedAdminTrip ? `Edit ${selectedAdminTrip.load_number}` : "Create a trip"}</h2></div>
                    <Button variant="ghost" size="icon" onClick={() => { setSelectedAdminTripId(null); setCreateTripOpen(false); }}><X /></Button>
                  </div>
                  <div className="hx-editor-grid">
                    <label className="hx-field"><span>Load #</span><input value={tripForm.load_number} onChange={(e) => setTripForm({ ...tripForm, load_number: e.target.value })} required /></label>
                    <label className="hx-field"><span>Truck #</span><input value={tripForm.truck_number} onChange={(e) => setTripForm({ ...tripForm, truck_number: e.target.value })} placeholder="e.g. TRK-402" required /></label>
                    <label className="hx-field"><span>Trailer #</span><input value={tripForm.trailer_number} onChange={(e) => setTripForm({ ...tripForm, trailer_number: e.target.value })} placeholder="e.g. TRL-889" required /></label>
                    <label className="hx-field"><span>Pickup location</span><input value={tripForm.origin} onChange={(e) => setTripForm({ ...tripForm, origin: e.target.value })} placeholder="City, province/state" required /></label>
                    <label className="hx-field"><span>Delivery location</span><input value={tripForm.destination} onChange={(e) => setTripForm({ ...tripForm, destination: e.target.value })} placeholder="City, province/state" required /></label>
                    <label className="hx-field"><span>Stops (comma separated)</span><input value={tripForm.stopsText} onChange={(e) => setTripForm({ ...tripForm, stopsText: e.target.value })} placeholder="Windsor ON, Detroit MI" /></label>
                    <label className="hx-field"><span>Start date & time</span><input type="datetime-local" value={tripForm.start_date} onChange={(e) => setTripForm({ ...tripForm, start_date: e.target.value })} required /></label>
                    <label className="hx-field"><span>Finish date & time</span><input type="datetime-local" value={tripForm.finish_date} onChange={(e) => setTripForm({ ...tripForm, finish_date: e.target.value })} /></label>
                    <label className="hx-field">
                      <span>Border crossing</span>
                      <select value={tripForm.border_crossing ? "yes" : "no"} onChange={(e) => setTripForm({ ...tripForm, border_crossing: e.target.value === "yes" })}>
                        <option value="no">No (Domestic)</option>
                        <option value="yes">Yes (Requires e-manifest)</option>
                      </select>
                    </label>
                    <label className="hx-field">
                      <span>Primary driver</span>
                      <select value={tripForm.primaryDriver} onChange={(e) => setTripForm({ ...tripForm, primaryDriver: e.target.value })} required>
                        <option value="">Select driver</option>
                        {drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name} ({d.driver_id})</option>)}
                      </select>
                    </label>
                    <label className="hx-field">
                      <span>Second driver · optional</span>
                      <select value={tripForm.secondaryDriver} onChange={(e) => setTripForm({ ...tripForm, secondaryDriver: e.target.value })}>
                        <option value="">No second driver</option>
                        {drivers.filter((d) => d.id !== tripForm.primaryDriver).map((d) => <option key={d.id} value={d.id}>{d.full_name} ({d.driver_id})</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="hx-editor-panel__actions">
                    <Button type="button" variant="outline" onClick={() => { setSelectedAdminTripId(null); setCreateTripOpen(false); }}>Cancel</Button>
                    <Button type="submit" disabled={busy}>{selectedAdminTrip ? "Save changes" : "Create and assign"}</Button>
                  </div>
                </form>
              )}
              <div className="hx-table-toolbar"><span>{visibleTrips.length} active/scheduled trips</span><span><span className="hx-live-indicator" /> Live status</span></div>
              <div className="hx-table-wrap">
                <table className="hx-table">
                  <thead><tr><th>Load #</th><th>Route</th><th>Driver(s)</th><th>Truck / Trailer</th><th>Border</th><th>Dates</th><th>Status</th><th /></tr></thead>
                  <tbody>
                    {trips.map((trip) => (
                      <tr key={trip.id} className={trip.status === "cancelled" ? "is-cancelled" : ""}>
                        <td><strong>{trip.load_number}</strong></td>
                        <td><span>{trip.origin}</span><small>to {trip.destination}</small></td>
                        <td>{getTripDriversLabel(trip, drivers)}</td>
                        <td>{trip.truck_number} <small>· {trip.trailer_number}</small></td>
                        <td>{trip.border_crossing ? "Yes" : "No"}</td>
                        <td><span>{formatDateShort(trip.start_date)}</span><small>to {formatDateShort(trip.finish_date)}</small></td>
                        <td><StatusPill status={mapDbStatusToLabel(trip.status)} /></td>
                        <td>
                          <div className="hx-row-actions">
                            <Button variant="outline" size="sm" onClick={() => openTripEditor(trip)}>Edit</Button>
                            {trip.status !== "cancelled" && <Button variant="ghost" size="icon" onClick={() => handleCancelTrip(trip)}><X /></Button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {adminSection === "Drivers" && (
            <section>
              <PageHeading
                eyebrow="PEOPLE & EQUIPMENT"
                title="Drivers"
                description="Create driver accounts, manage contacts and inspect assignments."
                actions={<Button onClick={() => setCreateDriverOpen(true)}><Plus /> Add driver</Button>}
              />
              {createDriverOpen && (
                <form className="hx-editor-panel" onSubmit={handleCreateDriver}>
                  <div className="hx-editor-panel__header">
                    <div><p className="hx-eyebrow">NEW DRIVER ACCOUNT</p><h2>Add driver</h2></div>
                    <Button variant="ghost" size="icon" onClick={() => setCreateDriverOpen(false)}><X /></Button>
                  </div>
                  <div className="hx-editor-grid">
                    <label className="hx-field"><span>Full name</span><input value={newDriverForm.full_name} onChange={(e) => setNewDriverForm({ ...newDriverForm, full_name: e.target.value })} required /></label>
                    <label className="hx-field"><span>Driver ID</span><input value={newDriverForm.driver_id} onChange={(e) => setNewDriverForm({ ...newDriverForm, driver_id: e.target.value })} placeholder="e.g. DRV-102" required /></label>
                    <label className="hx-field"><span>Email</span><input type="email" value={newDriverForm.email} onChange={(e) => setNewDriverForm({ ...newDriverForm, email: e.target.value })} required /></label>
                    <label className="hx-field"><span>Phone</span><input type="tel" value={newDriverForm.phone} onChange={(e) => setNewDriverForm({ ...newDriverForm, phone: e.target.value })} placeholder="+1..." /></label>
                    <label className="hx-field"><span>Initial Password</span><input type="password" value={newDriverForm.password} onChange={(e) => setNewDriverForm({ ...newDriverForm, password: e.target.value })} minLength={6} required /></label>
                  </div>
                  <div className="hx-editor-panel__actions">
                    <Button type="button" variant="outline" onClick={() => setCreateDriverOpen(false)}>Cancel</Button>
                    <Button type="submit" disabled={busy}>Create driver account</Button>
                  </div>
                </form>
              )}

              <div className="hx-driver-admin-layout">
                <div className="hx-driver-directory">
                  {drivers.map((driver) => (
                    <button
                      type="button"
                      className={`hx-driver-directory-row ${selectedDriverId === driver.id ? "is-selected" : ""}`}
                      key={driver.id}
                      onClick={() => {
                        setSelectedDriverId(driver.id);
                        setDriverProfileEditing(false);
                      }}
                    >
                      <span className="hx-avatar">{driver.full_name.slice(0, 2).toUpperCase()}</span>
                      <span className="hx-driver-directory-row__name"><strong>{driver.full_name}</strong><small>{driver.driver_id} · {driver.phone || driver.email}</small></span>
                      <StatusPill status={driver.is_active ? "Active" : "Inactive"} />
                      <ChevronRight />
                    </button>
                  ))}
                </div>

                {selectedDriver && (
                  <div className="hx-driver-detail-panel">
                    <div className="hx-driver-detail-panel__heading">
                      <span className="hx-avatar hx-avatar--large">{selectedDriver.full_name.slice(0, 2).toUpperCase()}</span>
                      <div><h2>{selectedDriver.full_name}</h2><p>Driver ID: <strong>{selectedDriver.driver_id}</strong></p></div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setDriverProfileDraft({ phone: selectedDriver.phone ?? "", email: selectedDriver.email ?? "" });
                          setDriverProfileEditing(true);
                        }}
                      >
                        <Settings2 /> Edit contact
                      </Button>
                    </div>
                    {driverProfileEditing ? (
                      <form className="hx-profile-edit-form" onSubmit={handleSaveDriverContact}>
                        <label className="hx-field"><span>Phone</span><input type="tel" value={driverProfileDraft.phone} onChange={(e) => setDriverProfileDraft({ ...driverProfileDraft, phone: e.target.value })} /></label>
                        <label className="hx-field"><span>Email</span><input type="email" value={driverProfileDraft.email} onChange={(e) => setDriverProfileDraft({ ...driverProfileDraft, email: e.target.value })} required /></label>
                        <div>
                          <Button type="button" variant="ghost" onClick={() => setDriverProfileEditing(false)}>Cancel</Button>
                          <Button type="submit">Save profile</Button>
                        </div>
                      </form>
                    ) : (
                      <div className="hx-driver-contact-grid">
                        <span><small>Phone</small><strong>{selectedDriver.phone || "—"}</strong></span>
                        <span><small>Email</small><strong>{selectedDriver.email || "—"}</strong></span>
                        <span><small>Notify Preference</small><strong>{selectedDriver.notify_preference.toUpperCase()}</strong></span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}

          {adminSection === "Photo Bank" && (
            <section>
              <PageHeading eyebrow="TRIP RECORDS" title="Photo Bank" description="Private storage files with signed links. Kept until deleted by admin." />
              <div className="hx-filter-row">
                <label className="hx-field">
                  <span>Trip</span>
                  <select value={mediaTripFilter} onChange={(e) => setMediaTripFilter(e.target.value)}>
                    <option value="all">All trips</option>
                    {trips.map((t) => <option key={t.id} value={t.id}>{t.load_number}</option>)}
                  </select>
                </label>
                <label className="hx-field">
                  <span>Driver</span>
                  <select value={mediaDriverFilter} onChange={(e) => setMediaDriverFilter(e.target.value)}>
                    <option value="all">All drivers</option>
                    {drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                  </select>
                </label>
                <span className="hx-filter-count">{filteredMedia.length} files</span>
              </div>

              {selectedMedia && (
                <div className="hx-media-preview">
                  <div className="hx-media-preview__icon">
                    {selectedMedia.file.file_type === "image" ? (
                      <img src={selectedMedia.signedUrl} alt={selectedMedia.file.category} style={{ maxHeight: "220px", borderRadius: "8px" }} />
                    ) : selectedMedia.file.file_type === "video" ? (
                      <video src={selectedMedia.signedUrl} controls style={{ maxHeight: "220px", borderRadius: "8px" }} />
                    ) : (
                      <a href={selectedMedia.signedUrl} target="_blank" rel="noreferrer">Open Signed PDF</a>
                    )}
                  </div>
                  <div>
                    <p className="hx-eyebrow">{selectedMedia.file.category.toUpperCase()}</p>
                    <h2>{getDriverName(selectedMedia.file.driver_id, drivers)}</h2>
                    <p>{formatDateShort(selectedMedia.file.uploaded_at)}</p>
                  </div>
                  <Button variant="ghost" size="icon" onClick={() => setSelectedMedia(null)}><X /></Button>
                </div>
              )}

              <div className="hx-media-grid">
                {filteredMedia.map((media) => (
                  <article className="hx-media-card" key={media.id}>
                    <div className={`hx-media-card__thumb hx-media-card__thumb--${media.file_type}`}>
                      {media.file_type === "video" ? <Video /> : media.file_type === "image" ? <Image /> : <FileText />}
                      <span>{media.category}</span>
                    </div>
                    <div className="hx-media-card__body">
                      <div className="hx-media-card__meta"><span>{media.file_type}</span><span>{formatDateShort(media.uploaded_at)}</span></div>
                      <h3>{media.category.replaceAll("_", " ").toUpperCase()}</h3>
                      <p>{trips.find((t) => t.id === media.trip_id)?.load_number ?? "Driver Doc"} · {getDriverName(media.driver_id, drivers)}</p>
                      <div className="hx-media-card__actions">
                        <Button variant="outline" size="sm" onClick={() => handlePreviewFile(media)}>View</Button>
                        <Button variant="ghost" size="sm" onClick={() => handleDeletePhotoBankFile(media)} aria-label="Delete file">
                          <Trash2 size={14} /> Delete
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {adminSection === "Reports" && (
            <section>
              <PageHeading eyebrow="FLEET INTELLIGENCE" title="Reports" description="All historical expenses & trips (15-day hide never deletes admin records)." actions={<Button onClick={exportReport}><ArrowDownToLine /> Export CSV</Button>} />
              <div className="hx-report-controls">
                <div className="hx-tab-list" role="tablist" aria-label="Report type">
                  {["Expenses by trip", "Trips by driver", "Fuel per trip"].map((tab) => (
                    <Button key={tab} role="tab" aria-selected={reportTab === tab} variant={reportTab === tab ? "secondary" : "ghost"} onClick={() => setReportTab(tab)}>
                      {tab}
                    </Button>
                  ))}
                </div>
                <div className="hx-report-filters">
                  <label className="hx-field">
                    <span>Trip</span>
                    <select value={reportTripFilter} onChange={(e) => setReportTripFilter(e.target.value)}>
                      <option value="all">All trips</option>
                      {visibleTrips.map((t) => <option key={t.id} value={t.id}>{t.load_number}</option>)}
                    </select>
                  </label>
                  <label className="hx-field">
                    <span>Period</span>
                    <select value={reportPeriod} onChange={(e) => setReportPeriod(e.target.value as ReportPeriod)}>
                      <option>This week</option>
                      <option>This month</option>
                      <option>This year</option>
                      <option>All available</option>
                    </select>
                  </label>
                </div>
              </div>
              <ReportsTable reportTab={reportTab} trips={reportTrips} drivers={drivers} expenses={reportExpenses} />
            </section>
          )}

          {adminSection === "Messages" && (
            <section>
              <PageHeading eyebrow="DRIVER COMMUNICATIONS" title="Messages" description="Live dispatch chat and per-driver trip instructions." />
              <div className="hx-admin-message-layout">
                <aside className="hx-message-people">
                  <div className="hx-eyebrow">DRIVERS</div>
                  {drivers.map((driver) => (
                    <button
                      type="button"
                      key={driver.id}
                      className={selectedDriverId === driver.id ? "is-selected" : ""}
                      onClick={() => {
                        setSelectedDriverId(driver.id);
                        const driverAssignedTrips = trips.filter((t) => t.trip_drivers?.some((td) => td.driver_id === driver.id));
                        const firstTrip = driverAssignedTrips[0];
                        setInstructionTripId(firstTrip?.id ?? "");
                        const existingInstr = firstTrip?.trip_drivers?.find((td) => td.driver_id === driver.id)?.instructions ?? "";
                        setInstructionDraft(existingInstr);
                      }}
                    >
                      <span className="hx-avatar">{driver.full_name.slice(0, 2).toUpperCase()}</span>
                      <span><strong>{driver.full_name}</strong><small>{driver.driver_id}</small></span>
                      <ChevronRight />
                    </button>
                  ))}
                </aside>
                <div className="hx-admin-message-body">
                  <div className="hx-admin-message-tabs">
                    <Button variant={messageTab === "Chat" ? "secondary" : "ghost"} onClick={() => setMessageTab("Chat")}><MessageCircle /> Dispatch chat</Button>
                    <Button variant={messageTab === "Trip Instructions" ? "secondary" : "ghost"} onClick={() => setMessageTab("Trip Instructions")}><ClipboardList /> Trip instructions</Button>
                  </div>
                  {messageTab === "Chat" ? (
                    <ChatPanel
                      currentUserId={profile.id}
                      headerTitle={selectedDriver?.full_name ?? "Driver"}
                      messages={chatMessages}
                      draft={chatDraft}
                      setDraft={setChatDraft}
                      attachment={chatAttachment}
                      setAttachment={setChatAttachment}
                      onSend={handleSendMessage}
                      onPreviewFile={handlePreviewFile}
                    />
                  ) : (
                    <div className="hx-instructions-editor">
                      <label className="hx-field">
                        <span>Select driver's trip</span>
                        <select
                          value={instructionTripId}
                          onChange={(e) => {
                            const tid = e.target.value;
                            setInstructionTripId(tid);
                            const t = trips.find((item) => item.id === tid);
                            const existing = t?.trip_drivers?.find((td) => td.driver_id === selectedDriverId)?.instructions ?? "";
                            setInstructionDraft(existing);
                          }}
                        >
                          <option value="">Choose a trip</option>
                          {trips
                            .filter((t) => t.trip_drivers?.some((td) => td.driver_id === selectedDriverId))
                            .map((t) => (
                              <option key={t.id} value={t.id}>{t.load_number} ({t.origin} → {t.destination})</option>
                            ))}
                        </select>
                      </label>
                      <textarea
                        value={instructionDraft}
                        onChange={(e) => setInstructionDraft(e.target.value)}
                        rows={6}
                        placeholder="Pit stops, gas stations, how much to fill the tank, delivery notes…"
                      />
                      <Button disabled={!instructionTripId || busy} onClick={handleSaveInstructions}><Check /> Save instructions</Button>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </main>
        <footer className="hx-admin-footer">
          <span><span className="hx-live-indicator" /> Fleet data synced</span>
          <Button variant="ghost" onClick={handleSignOut}><LogOut /> Sign out</Button>
        </footer>
      </div>
    </div>
  );
}

// ==========================================
// SUB-COMPONENTS
// ==========================================
function DriverHome({
  profile,
  trips,
  activeTrip,
  counts,
  onOpenTrip,
  onSetSection,
}: {
  profile: UserProfile;
  trips: DbTrip[];
  activeTrip: DbTrip | undefined;
  counts: Record<LoadTab, number>;
  onOpenTrip: (id: string) => void;
  onSetSection: (section: DriverSection) => void;
}) {
  const nextAssigned = trips.find((t) => mapDbStatusToLabel(t.status) === "Assigned");
  const liveTrip = activeTrip ?? nextAssigned;
  const firstName = profile.full_name.split(" ")[0] || profile.full_name;

  return (
    <section className="hx-driver-page hx-driver-home">
      <div className="hx-driver-greeting">
        <div><p className="hx-eyebrow">{currentDateLabel}</p><h1>Good morning,<br /><span>{firstName}</span></h1><p>You're all set for the day.</p></div>
        <span className="hx-avatar hx-avatar--large">{profile.full_name.slice(0, 2).toUpperCase()}</span>
      </div>
      {liveTrip ? (
        <article className="hx-active-load">
          <div className="hx-active-load__top"><span className="hx-active-load__tag"><span className="hx-live-indicator" />{liveTrip.status === "active" ? "ACTIVE LOAD" : "NEXT ASSIGNMENT"}</span><span>{liveTrip.load_number}</span></div>
          <h2>{liveTrip.origin}</h2>
          <div className="hx-route-divider"><span /><i /><span /></div>
          <h2>{liveTrip.destination}</h2>
          <div className="hx-active-load__meta"><span><Box />{liveTrip.load_number}</span><span><Truck />Truck {liveTrip.truck_number}</span></div>
          <Button onClick={() => onOpenTrip(liveTrip.id)}>Manage trip <ArrowRight /></Button>
        </article>
      ) : (
        <div className="hx-no-active"><span><PackageCheck /></span><div><strong>No active loads</strong><p>Check back when dispatch assigns your next trip.</p></div></div>
      )}
      <div className="hx-driver-counts">
        <div className="hx-section-heading"><div><p className="hx-eyebrow">YOUR LOADS</p><h2>Trip overview</h2></div><Button variant="ghost" size="sm" onClick={() => onSetSection("My Loads")}>All loads <ArrowRight /></Button></div>
        <div className="hx-count-grid">
          {(["Assigned", "Active", "Complete"] as LoadTab[]).map((tab) => (
            <button key={tab} type="button" className={`hx-count-card hx-count-card--${tab.toLowerCase()}`} onClick={() => onSetSection("My Loads")}>
              <span>{tab === "Assigned" ? <ClipboardList /> : tab === "Active" ? <Navigation /> : <BadgeCheck />}</span>
              <strong>{counts[tab]}</strong>
              <small>{tab}</small>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function TripListCard({ trip, drivers, onOpen }: { trip: DbTrip; drivers: UserProfile[]; onOpen: () => void }) {
  return (
    <article className="hx-load-card">
      <div className="hx-load-card__top">
        <div><span className="hx-eyebrow">{trip.load_number}</span><span className="hx-load-number">Truck {trip.truck_number}</span></div>
        <StatusPill status={mapDbStatusToLabel(trip.status)} />
      </div>
      <div className="hx-load-card__route">
        <div><span>FROM</span><strong>{trip.origin}</strong></div>
        <span className="hx-load-card__arrow"><ArrowRight /></span>
        <div><span>TO</span><strong>{trip.destination}</strong></div>
      </div>
      <div className="hx-load-card__footer">
        <span><Users />{getTripDriversLabel(trip, drivers)}</span>
        <span><Truck />{trip.truck_number} / {trip.trailer_number}</span>
        <Button variant="outline" size="sm" onClick={onOpen}>Manage <ChevronRight /></Button>
      </div>
    </article>
  );
}

function DriverRoute({ trip, profileId, onOpenTrip }: { trip: DbTrip | undefined; profileId: string; onOpenTrip: (id: string) => void }) {
  if (!trip) {
    return (
      <section className="hx-driver-page">
        <PageHeading eyebrow="YOUR ROUTE" title="Route" description="Your planned stops for the trip." />
        <div className="hx-empty-state"><h3>No active route</h3><p>A route will appear when dispatch assigns your next trip.</p></div>
      </section>
    );
  }
  const gps = trip.trip_drivers?.find((td) => td.driver_id === profileId);

  return (
    <section className="hx-driver-page">
      <PageHeading eyebrow="YOUR ROUTE" title="Route" description={`${trip.load_number} · ${trip.origin} to ${trip.destination}`} actions={<Button variant="outline" size="sm" onClick={() => onOpenTrip(trip.id)}>Manage trip</Button>} />
      <div className="hx-route-map">
        {gps?.last_lat && gps?.last_lng ? (
          <iframe
            title="Live GPS Map"
            style={{ width: "100%", height: "220px", border: 0, borderRadius: "10px" }}
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${gps.last_lng - 0.15},${gps.last_lat - 0.15},${gps.last_lng + 0.15},${gps.last_lat + 0.15}&layer=mapnik&marker=${gps.last_lat},${gps.last_lng}`}
          />
        ) : (
          <div className="hx-route-map__labels"><strong>{trip.origin}</strong><span>GPS activates when trip starts</span><strong>{trip.destination}</strong></div>
        )}
      </div>
      <div className="hx-stop-list">
        <div className="hx-section-heading"><div><p className="hx-eyebrow">TRIP {trip.load_number}</p><h2>Planned stops</h2></div><span className="hx-count-badge">{trip.stops?.length ?? 0}</span></div>
        {(trip.stops ?? []).map((stop, index) => (
          <div className="hx-stop-row" key={`${trip.id}-${stop}-${index}`}>
            <span className="hx-stop-row__number">{index + 1}</span>
            <div><strong>{stop}</strong></div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ChatPanel({
  currentUserId,
  headerTitle,
  messages,
  draft,
  setDraft,
  attachment,
  setAttachment,
  onSend,
  onPreviewFile,
}: {
  currentUserId: string;
  headerTitle: string;
  messages: DbMessage[];
  draft: string;
  setDraft: (value: string) => void;
  attachment: File | null;
  setAttachment: (f: File | null) => void;
  onSend: (event: FormEvent<HTMLFormElement>) => void;
  onPreviewFile: (file: TripFileRow) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="hx-chat-panel">
      <div className="hx-chat-head">
        <span className="hx-avatar">{headerTitle.slice(0, 2).toUpperCase()}</span>
        <div><strong>{headerTitle}</strong><small><span className="hx-live-indicator" /> Realtime chat</small></div>
      </div>
      <div className="hx-chat-messages">
        {messages.map((m) => {
          const mine = m.sender_id === currentUserId;
          return (
            <div key={m.id} className={`hx-chat-message ${mine ? "is-mine" : ""}`}>
              <small>{mine ? "You" : m.sender?.full_name ?? "Dispatch"}</small>
              {m.body && <p>{m.body}</p>}
              {m.attachment && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onPreviewFile({
                      id: m.attachment!.id,
                      trip_id: null,
                      driver_id: m.driver_thread_id,
                      category: "chat",
                      storage_path: m.attachment!.storage_path,
                      file_type: m.attachment!.file_type as "image" | "video" | "pdf",
                      uploaded_at: m.created_at,
                    })
                  }
                >
                  <Paperclip size={14} /> View attachment
                </Button>
              )}
              <time>{shortTime(m.created_at)}</time>
            </div>
          );
        })}
      </div>
      <form className="hx-chat-compose" onSubmit={onSend}>
        <input
          ref={fileInputRef}
          type="file"
          hidden
          accept="image/*,video/*,.pdf"
          onChange={(e) => setAttachment(e.currentTarget.files?.[0] ?? null)}
        />
        <Button variant="ghost" size="icon" type="button" aria-label="Attach a file" onClick={() => fileInputRef.current?.click()}>
          <Paperclip />
        </Button>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={attachment ? `Attached: ${attachment.name}` : "Write a message…"}
        />
        <Button size="icon" type="submit" aria-label="Send message" disabled={!draft.trim() && !attachment}>
          <Send />
        </Button>
      </form>
    </div>
  );
}

function DriverMessages({
  profile,
  tab,
  setTab,
  messages,
  draft,
  setDraft,
  attachment,
  setAttachment,
  instructions,
  onSend,
  onPreviewFile,
}: {
  profile: UserProfile;
  tab: "Chat" | "Trip Instructions";
  setTab: (tab: "Chat" | "Trip Instructions") => void;
  messages: DbMessage[];
  draft: string;
  setDraft: (value: string) => void;
  attachment: File | null;
  setAttachment: (f: File | null) => void;
  instructions: string;
  onSend: (event: FormEvent<HTMLFormElement>) => void;
  onPreviewFile: (file: TripFileRow) => void;
}) {
  return (
    <section className="hx-driver-page">
      <PageHeading eyebrow="DISPATCH DESK" title="Messages" description="Stay connected with your dispatch team." />
      <div className="hx-tab-list" role="tablist" aria-label="Messages">
        <Button role="tab" aria-selected={tab === "Chat"} variant={tab === "Chat" ? "secondary" : "ghost"} onClick={() => setTab("Chat")}><MessageCircle />Chat</Button>
        <Button role="tab" aria-selected={tab === "Trip Instructions"} variant={tab === "Trip Instructions" ? "secondary" : "ghost"} onClick={() => setTab("Trip Instructions")}><ClipboardList />Trip instructions</Button>
      </div>
      {tab === "Chat" ? (
        <ChatPanel
          currentUserId={profile.id}
          headerTitle="Dispatch team"
          messages={messages}
          draft={draft}
          setDraft={setDraft}
          attachment={attachment}
          setAttachment={setAttachment}
          onSend={onSend}
          onPreviewFile={onPreviewFile}
        />
      ) : (
        <div className="hx-driver-instructions">
          <span className="hx-instruction-icon"><ClipboardList /></span>
          <p className="hx-eyebrow">FROM DISPATCH</p>
          <h2>Trip instructions</h2>
          <p>{instructions}</p>
          <span className="hx-instruction-updated"><CheckCircle2 /> Current instructions</span>
        </div>
      )}
    </section>
  );
}

function DriverProfile({
  profile,
  profileDocs,
  onUploadDoc,
  onChangeNotify,
  onSignOut,
}: {
  profile: UserProfile;
  profileDocs: TripFileRow[];
  onUploadDoc: (category: "license" | "passport", files: File[]) => void;
  onChangeNotify: (channel: NotifyChannel) => void;
  onSignOut: () => void;
}) {
  const hasLicense = profileDocs.some((d) => d.category === "license");
  const hasPassport = profileDocs.some((d) => d.category === "passport");

  return (
    <section className="hx-driver-page">
      <PageHeading eyebrow="ACCOUNT" title="More" description="Your profile, required documents and notification preferences." />
      <div className="hx-profile-card">
        <div className="hx-profile-card__top">
          <span className="hx-avatar hx-avatar--large">{profile.full_name.slice(0, 2).toUpperCase()}</span>
          <div><h2>{profile.full_name}</h2><p>Driver ID · {profile.driver_id}</p></div>
        </div>
        <div className="hx-profile-fields">
          <span><small>Phone</small><strong>{profile.phone || "—"}</strong></span>
          <span><small>Email</small><strong>{profile.email || "—"}</strong></span>
          <span>
            <small>Notification channel</small>
            <select
              value={profile.notify_preference}
              onChange={(e) => onChangeNotify(e.target.value as NotifyChannel)}
            >
              <option value="app">In-App Notifications</option>
              <option value="sms">SMS Text Message</option>
              <option value="email">Email</option>
            </select>
          </span>
        </div>
      </div>

      <div className="hx-driver-documents">
        <div className="hx-section-heading"><div><p className="hx-eyebrow">REQUIRED BEFORE START TRIP</p><h2>My documents</h2></div></div>
        <div className="hx-document-row">
          <span className="hx-document-icon"><FileCheck2 /></span>
          <div><strong>Driver License</strong><small>{hasLicense ? "Uploaded & on file" : "Required before starting any trip"}</small></div>
          {hasLicense && <CheckCircle2 />}
        </div>
        <UploadField label={hasLicense ? "Replace Driver License" : "Upload Driver License"} accept=".pdf,image/*" multiple={false} onFiles={(f) => onUploadDoc("license", f)} />

        <div className="hx-document-row" style={{ marginTop: "0.75rem" }}>
          <span className="hx-document-icon"><FileCheck2 /></span>
          <div><strong>Passport</strong><small>{hasPassport ? "Uploaded & on file" : "Required before starting any trip"}</small></div>
          {hasPassport && <CheckCircle2 />}
        </div>
        <UploadField label={hasPassport ? "Replace Passport" : "Upload Passport"} accept=".pdf,image/*" multiple={false} onFiles={(f) => onUploadDoc("passport", f)} />
      </div>

      <Button variant="outline" className="hx-signout-button" onClick={onSignOut}><LogOut /> Sign out</Button>
    </section>
  );
}

function AdminDashboard({
  adminName,
  trips,
  drivers,
  counts,
  activity,
  onOpenTrip,
  onViewTrips,
}: {
  adminName: string;
  trips: DbTrip[];
  drivers: UserProfile[];
  counts: { total: number; active: number; onRoad: number; complete: number };
  activity: ActivityLogRow[];
  onOpenTrip: (id: string) => void;
  onViewTrips: () => void;
}) {
  const currentTrip = trips.find((t) => t.status === "active");
  const liveDriverGps = currentTrip?.trip_drivers?.find((td) => td.last_lat && td.last_lng);

  // Example destination coordinates fallback for live distance/ETA calculation when GPS is active
  const destLat = 41.8781;
  const destLng = -87.6298;
  const distanceLeft =
    liveDriverGps?.last_lat && liveDriverGps?.last_lng
      ? calculateDistanceMiles(liveDriverGps.last_lat, liveDriverGps.last_lng, destLat, destLng)
      : null;

  return (
    <section className="hx-dashboard">
      <PageHeading eyebrow={`${currentWeekday} · FLEET OVERVIEW`} title={`Good morning, ${adminName.split(" ")[0]}`} description="Live fleet status, GPS tracking and audit trail." actions={<Button variant="outline" onClick={onViewTrips}><Route /> View trips</Button>} />
      <div className="hx-kpi-grid">
        <MetricCard icon={<Route />} label="Total trips" value={counts.total} note="Across all statuses" tone="blue" />
        <MetricCard icon={<Activity />} label="Active trips" value={counts.active} note="Currently moving" tone="green" />
        <MetricCard icon={<Truck />} label="Drivers on road" value={counts.onRoad} note="Active assignments" tone="amber" />
        <MetricCard icon={<BadgeCheck />} label="Completed" value={counts.complete} note="POD verified" tone="neutral" />
      </div>

      <div className="hx-dashboard-grid">
        <section className="hx-ops-map-panel">
          <div className="hx-panel-heading"><div><p className="hx-eyebrow">LIVE FLEET GPS</p><h2>On the road</h2></div><span className="hx-live-label"><span className="hx-live-indicator" /> Realtime GPS</span></div>
          {currentTrip && liveDriverGps?.last_lat && liveDriverGps?.last_lng ? (
            <iframe
              title="Fleet Live Map"
              style={{ width: "100%", height: "250px", border: 0, borderRadius: "10px" }}
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${liveDriverGps.last_lng - 0.25},${liveDriverGps.last_lat - 0.25},${liveDriverGps.last_lng + 0.25},${liveDriverGps.last_lat + 0.25}&layer=mapnik&marker=${liveDriverGps.last_lat},${liveDriverGps.last_lng}`}
            />
          ) : (
            <div className="hx-map-empty"><span>{currentTrip ? "Waiting for driver phone GPS ping..." : "No active routes right now."}</span></div>
          )}
          <div className="hx-live-trip-row">
            <div><span className="hx-live-indicator" /><strong>{currentTrip ? getTripDriversLabel(currentTrip, drivers) : "No active driver"}</strong><small>{currentTrip ? `${currentTrip.origin} → ${currentTrip.destination}` : "—"}</small></div>
            <span className="hx-live-trip-row__distance"><small>DISTANCE LEFT</small><strong>{distanceLeft !== null ? `${distanceLeft} mi` : "—"}</strong></span>
            <span className="hx-live-trip-row__eta"><small>ETA</small><strong>{distanceLeft !== null ? estimateEtaText(distanceLeft) : "—"}</strong></span>
            <Button variant="ghost" size="icon" disabled={!currentTrip} onClick={() => currentTrip && onOpenTrip(currentTrip.id)}><ArrowRight /></Button>
          </div>
        </section>

        <section className="hx-activity-panel">
          <div className="hx-panel-heading"><div><p className="hx-eyebrow">AUDIT TRAIL</p><h2>Recent activity</h2></div><span className="hx-activity-icon"><Activity /></span></div>
          <div className="hx-activity-list">
            {activity.slice(0, 6).map((item, index) => (
              <div className="hx-activity-item" key={item.id}>
                <span className={`hx-activity-marker ${index === 0 ? "is-new" : ""}`} />
                <div>
                  <p><strong>{item.actor?.full_name ?? "System"}</strong> · {item.action.replaceAll("_", " ")}</p>
                  <small>{new Date(item.created_at).toLocaleString()}</small>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}

function MetricCard({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: number; note: string; tone: string }) {
  return <article className="hx-kpi-card"><span className={`hx-kpi-card__icon hx-kpi-card__icon--${tone}`}>{icon}</span><div className="hx-kpi-card__label">{label}</div><strong>{value}</strong><small>{note}</small></article>;
}

function ReportsTable({ reportTab, trips, drivers, expenses }: { reportTab: string; trips: DbTrip[]; drivers: UserProfile[]; expenses: DbExpense[] }) {
  if (reportTab === "Trips by driver") {
    return (
      <div className="hx-table-wrap">
        <table className="hx-table">
          <thead><tr><th>Driver</th><th>Load #</th><th>Truck</th><th>Route</th><th>Status</th></tr></thead>
          <tbody>
            {trips.flatMap((trip) =>
              (trip.trip_drivers ?? []).map((td) => (
                <tr key={`${trip.id}-${td.driver_id}`}>
                  <td>{getDriverName(td.driver_id, drivers)}</td>
                  <td><strong>{trip.load_number}</strong></td>
                  <td>{trip.truck_number}</td>
                  <td>{trip.origin} <ArrowRight /> {trip.destination}</td>
                  <td><StatusPill status={mapDbStatusToLabel(trip.status)} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  }
  if (reportTab === "Fuel per trip") {
    return (
      <div className="hx-table-wrap">
        <table className="hx-table">
          <thead><tr><th>Load #</th><th>Driver</th><th>Details</th><th>Quantity</th><th>Amount</th></tr></thead>
          <tbody>
            {expenses
              .filter((e) => e.expense_type === "fuel")
              .map((e) => {
                const trip = trips.find((t) => t.id === e.trip_id);
                return (
                  <tr key={e.id}>
                    <td><strong>{trip?.load_number ?? "—"}</strong></td>
                    <td>{getDriverName(e.driver_id, drivers)}</td>
                    <td>{e.vendor_or_note ?? "—"}</td>
                    <td>{e.fuel_quantity ? `${e.fuel_quantity} ${e.fuel_unit}` : "—"}</td>
                    <td><strong>{formatCurrency(e.amount, e.currency)}</strong></td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="hx-table-wrap">
      <table className="hx-table">
        <thead><tr><th>Load #</th><th>Driver</th><th>Date / Time</th><th>Details</th><th>Amount</th></tr></thead>
        <tbody>
          {expenses.map((e) => {
            const trip = trips.find((t) => t.id === e.trip_id);
            return (
              <tr key={e.id}>
                <td><strong>{trip?.load_number ?? "—"}</strong></td>
                <td>{getDriverName(e.driver_id, drivers)}</td>
                <td>{new Date(e.expense_time).toLocaleString()}</td>
                <td><span className="hx-report-kind">{e.expense_type === "fuel" ? <Fuel /> : <FileText />}{e.vendor_or_note ?? e.expense_type}</span></td>
                <td><strong>{formatCurrency(e.amount, e.currency)}</strong></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
