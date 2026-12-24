import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "@clerk/react";
import api from "../api/client.js";
import { getSocket } from "../socket.js";
import { applyBrand, DEFAULT_BRAND } from "../theme.js";

const CampusContext = createContext(null);

/**
 * Loads the signed-in user's campus (tenant), applies its branding to the
 * whole UI and exposes role flags. Also listens for account blocks
 * (suspension, campus not onboarded) raised by any API call.
 */
export function CampusProvider({ children }) {
  const { isSignedIn, isLoaded } = useAuth();
  const [state, setState] = useState({ loading: true, campus: null, status: "loading" });
  const [block, setBlock] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const res = await api.get("/campus/current");
      setState({ loading: false, ...res.data });
      applyBrand(res.data.campus?.branding?.primaryColor || DEFAULT_BRAND);
      if (res.data.status === "ok") setBlock(null);
    } catch (err) {
      const code = err.response?.data?.code;
      setState((s) => ({ ...s, loading: false, status: code || "error" }));
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    if (isSignedIn) refresh();
    else {
      setState({ loading: false, campus: null, status: "signed_out" });
      applyBrand(DEFAULT_BRAND);
    }
  }, [isLoaded, isSignedIn, refresh]);

  useEffect(() => {
    const onBlock = (e) => setBlock(e.detail);
    window.addEventListener("cc:blocked", onBlock);
    return () => window.removeEventListener("cc:blocked", onBlock);
  }, []);

  // Live re-theme when an admin changes branding
  useEffect(() => {
    if (!isSignedIn) return;
    const socket = getSocket();
    const onUpdate = (campus) => {
      setState((s) => ({ ...s, campus }));
      applyBrand(campus?.branding?.primaryColor || DEFAULT_BRAND);
    };
    socket.on("campus_updated", onUpdate);
    return () => socket.off("campus_updated", onUpdate);
  }, [isSignedIn]);

  return (
    <CampusContext.Provider value={{ ...state, block, refresh }}>{children}</CampusContext.Provider>
  );
}

export function useCampus() {
  return useContext(CampusContext) || { loading: true, campus: null, status: "loading" };
}
