import { useCallback, useEffect, useState } from "react";
import { getMe, loginUser, logoutUser, registerUser, setOnSessionExpired } from "../api/client.js";

export function useSession() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [sessionNotice, setSessionNotice] = useState("");

  useEffect(() => {
    setOnSessionExpired(() => {
      setUser(null);
      setSessionNotice("Your session expired. Please sign in again.");
    });
    return () => setOnSessionExpired(null);
  }, []);

  useEffect(() => {
    let active = true;
    getMe()
      .then((me) => {
        if (active) {
          setUser(me);
        }
      })
      .catch(() => {
        if (active) {
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setBooting(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const loggedIn = await loginUser(credentials);
    setSessionNotice("");
    setUser(loggedIn);
    return loggedIn;
  }, []);

  const register = useCallback(async (payload) => {
    const registered = await registerUser(payload);
    setSessionNotice("");
    setUser(registered);
    return registered;
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutUser();
    } finally {
      setUser(null);
    }
  }, []);

  return {
    user,
    booting,
    sessionNotice,
    login,
    register,
    logout,
  };
}
