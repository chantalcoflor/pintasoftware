export const E2E_ACCOUNTS = {
  ADMIN: {
    email: "admin@pinta.cppmi.local",
    login: "admin",
    password: "Pinta-Admin-2026!",
    home: "/admin",
  },
  ENGINEERING: {
    email: "engineering@pinta.cppmi.local",
    login: "engineering@pinta.cppmi.local",
    password: "Pinta-Eng-2026!",
    home: "/engineering",
  },
  IT_ADMIN: {
    email: "it@pinta.cppmi.local",
    login: "itadmin",
    password: "Pinta-IT-2026!",
    home: "/it",
  },
  APPLICATOR: {
    email: "applicator@pinta.cppmi.local",
    login: "202437",
    password: "Pinta-App-2026!",
    home: "/me",
  },
} as const;

/** Throwaway account the lockout test is allowed to lock. */
export const LOCKOUT_ACCOUNT = {
  email: "e2e-lockout@pinta.cppmi.local",
  login: "e2e-lockout",
  password: "Pinta-Lock-2026!",
} as const;

/** Reason text of the throwaway leave the suite creates and removes. */
export const E2E_LEAVE_REASON = "E2E test leave (auto-removed)";
