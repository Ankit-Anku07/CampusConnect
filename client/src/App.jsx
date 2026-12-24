import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Show, useAuth } from "@clerk/react";
import { setupApi } from "./api/client.js";
import { setSocketTokenGetter } from "./socket.js";
import Layout from "./components/Layout.jsx";
import Loader from "./components/Loader.jsx";
import { CampusProvider, useCampus } from "./context/CampusContext.jsx";
import SignInPage from "./pages/SignInPage.jsx";
import SignUpPage from "./pages/SignUpPage.jsx";

// Route-level code splitting: the app shipped as a single ~600 kB bundle, so
// even the landing page downloaded the whole chat + workspace UI up front.
const Dashboard = lazy(() => import("./pages/Dashboard.jsx"));
const Profile = lazy(() => import("./pages/Profile.jsx"));
const ProfileEdit = lazy(() => import("./pages/ProfileEdit.jsx"));
const Projects = lazy(() => import("./pages/Projects.jsx"));
const CreateProject = lazy(() => import("./pages/CreateProject.jsx"));
const EditProject = lazy(() => import("./pages/EditProject.jsx"));
const ProjectDetails = lazy(() => import("./pages/ProjectDetails.jsx"));
const ProjectRequests = lazy(() => import("./pages/ProjectRequests.jsx"));
const ChatPage = lazy(() => import("./pages/ChatPage.jsx"));
const MyTasksPage = lazy(() => import("./pages/MyTasksPage.jsx"));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage.jsx"));
const LandingPage = lazy(() => import("./pages/LandingPage.jsx"));
const NotFound = lazy(() => import("./pages/NotFound.jsx"));
const AdminConsole = lazy(() => import("./pages/AdminConsole.jsx"));
const PlatformConsole = lazy(() => import("./pages/PlatformConsole.jsx"));
const ShowcasePage = lazy(() => import("./pages/ShowcasePage.jsx"));
const UnsubscribePage = lazy(() => import("./pages/UnsubscribePage.jsx"));
const ForCampuses = lazy(() => import("./pages/ForCampuses.jsx"));

/** Client-side role gate (the API enforces the same rules server-side). */
function RoleGate({ role, children }) {
  const { loading, isCampusAdmin, isSuperAdmin } = useCampus();
  if (loading) return <Loader />;
  const allowed = role === "platform" ? isSuperAdmin : isCampusAdmin;
  return allowed ? children : <Navigate to="/dashboard" replace />;
}

function PageFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-500">
      Loading...
    </div>
  );
}

function ApiSetup() {
  const { getToken } = useAuth();
  // Clerk Core 3: getToken() throws when offline (it used to return null) — treat as "no token"
  const safeGetToken = async () => {
    try {
      return await getToken();
    } catch {
      return null;
    }
  };
  setupApi(safeGetToken);
  setSocketTokenGetter(safeGetToken);
  return null;
}

function Protected({ children }) {
  const { isLoaded } = useAuth();
  if (!isLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading...
      </div>
    );
  }
  return (
    <>
      <Show when="signed-in">{children}</Show>
      <Show when="signed-out">
        <Navigate to="/sign-in" replace />
      </Show>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ApiSetup />
      <CampusProvider>
      <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/sign-in/*" element={<SignInPage />} />
        <Route path="/sign-up/*" element={<SignUpPage />} />
        <Route
          element={
            <Protected>
              <Layout />
            </Protected>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/profile/edit" element={<ProfileEdit />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/create" element={<CreateProject />} />
          <Route path="/projects/:id" element={<ProjectDetails />} />
          <Route path="/projects/:id/edit" element={<EditProject />} />
          <Route path="/projects/:id/requests" element={<ProjectRequests />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/my-tasks" element={<MyTasksPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/admin" element={<RoleGate role="admin"><AdminConsole /></RoleGate>} />
          <Route path="/platform" element={<RoleGate role="platform"><PlatformConsole /></RoleGate>} />
        </Route>
        <Route path="/" element={<LandingPage />} />
        <Route path="/for-campuses" element={<ForCampuses />} />
        <Route path="/showcase/:id" element={<ShowcasePage />} />
        <Route path="/unsubscribe" element={<UnsubscribePage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      </CampusProvider>
    </BrowserRouter>
  );
}
