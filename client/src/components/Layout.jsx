import { Suspense, useEffect } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { UserButton, useAuth } from "@clerk/react";
import {
  Bell,
  CheckSquare,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Shield,
  Globe2,
  User,
} from "lucide-react";
import NotificationBell from "./NotificationBell.jsx";
import CampusGate from "./CampusGate.jsx";
import { connectSocket, disconnectSocket } from "../socket.js";
import { useCampus } from "../context/CampusContext.jsx";
import { safeUrl } from "../utils/safeUrl.js";

const baseLinks = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/my-tasks", label: "My Tasks", icon: CheckSquare },
  { to: "/chat", label: "Chat", icon: MessageSquare },
  { to: "/notifications", label: "Alerts", icon: Bell },
  { to: "/profile", label: "Profile", icon: User },
];

function CampusMark({ campus }) {
  const logo = safeUrl(campus?.branding?.logoUrl);
  return (
    <Link to="/dashboard" className="group flex items-center gap-2.5 font-bold text-slate-900">
      {logo ? (
        <img src={logo} alt="" className="h-10 w-10 rounded-xl object-cover ring-1 ring-slate-200" />
      ) : (
        <span className="brand-gradient flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-glow transition-transform group-hover:scale-105">
          <GraduationCap size={20} />
        </span>
      )}
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-base font-extrabold tracking-tight text-slate-900">
          {campus?.name || "CampusConnect"}
        </span>
        <span className="-mt-0.5 truncate text-[10px] font-semibold uppercase tracking-wider text-brand-600">
          {campus?.branding?.tagline || "Powered by CampusConnect"}
        </span>
      </div>
    </Link>
  );
}

export default function Layout() {
  const { isSignedIn } = useAuth();
  const { campus, status, loading, isCampusAdmin, isSuperAdmin, block, emailDomain } = useCampus();

  useEffect(() => {
    if (isSignedIn) {
      connectSocket(); // token is fetched fresh by the socket's auth callback
    } else {
      disconnectSocket();
    }
  }, [isSignedIn]);

  // Full-screen states: suspended account / campus, not onboarded, seat limit
  const blockedCode = block?.code || (["NO_CAMPUS", "SEAT_LIMIT", "SUSPENDED", "CAMPUS_SUSPENDED"].includes(status) ? status : null);
  if (!loading && blockedCode && !(blockedCode === "NO_CAMPUS" && isSuperAdmin)) {
    return <CampusGate status={blockedCode} message={block?.message} emailDomain={emailDomain} />;
  }

  const links = [
    ...baseLinks,
    ...(isCampusAdmin ? [{ to: "/admin", label: "Admin", icon: Shield }] : []),
    ...(isSuperAdmin ? [{ to: "/platform", label: "Platform", icon: Globe2 }] : []),
  ];

  const navClass = ({ isActive }) =>
    `flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-all ${
      isActive ? "bg-brand-50 text-brand-700 shadow-sm shadow-brand-100" : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-800">
      <header className="glass-header sticky top-0 z-30 border-b border-slate-200/80">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-6">
            <CampusMark campus={campus} />
            <nav className="hidden items-center gap-0.5 lg:flex">
              {links.map(({ to, label, icon: Icon }) => (
                <NavLink key={to} to={to} end={to === "/projects"} className={navClass}>
                  <Icon size={16} />
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <Link
              to="/projects/create"
              className="hidden items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-brand-200 transition-colors hover:bg-brand-700 sm:inline-flex"
            >
              <Plus size={15} /> New Project
            </Link>
            <NotificationBell />
            <div className="border-l border-slate-200 pl-2">
              <UserButton />
            </div>
          </div>
        </div>

        {/* Compact navigation (tablet & mobile) */}
        <nav className="flex gap-1 overflow-x-auto border-t border-slate-100 bg-white/95 px-2 py-2 lg:hidden">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/projects"}
              className={({ isActive }) =>
                `flex min-w-[60px] flex-1 flex-col items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition-colors ${
                  isActive ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-500 hover:text-slate-900"
                }`
              }
            >
              <Icon size={16} />
              {label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
        <Suspense fallback={<div className="py-16 text-center text-sm text-slate-500">Loading…</div>}>
          <Outlet />
        </Suspense>
      </main>

      <footer className="border-t border-slate-200/80 bg-white py-6 text-xs text-slate-500">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 sm:flex-row sm:px-6">
          <p>
            © {new Date().getFullYear()} {campus?.name ? `${campus.name} · ` : ""}Powered by CampusConnect
          </p>
          <div className="flex items-center gap-4 text-slate-400">
            <span>Skill matching</span>
            <span>•</span>
            <span>Team workspaces</span>
            <span>•</span>
            <span>Real-time chat</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
