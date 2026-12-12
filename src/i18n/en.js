// English dictionary. Every key here must exist in fr.js (checked by tests/unit/i18n.test.js).
const en = {
  meta: {
    title: "Bonacord · Purchase requests and approvals (demo)",
    description: "Portfolio demo: submit, approve and track purchase requests. Fictional organization, fake data.",
  },
  language: {
    label: "Language",
    en: "English",
    fr: "Français",
  },
  roles: {
    EMPLOYEE: "Employee",
    MANAGER: "Manager",
    DIRECTOR: "Director",
    FINANCE: "Finance",
    ADMIN: "Admin",
  },
  departments: {
    HR: "Human resources",
  },
  login: {
    tagline: "Submit, approve and track purchase requests.",
    intro:
      "Employees submit a request, managers approve it, finance reserves the budget and issues a numbered purchase order. Every step is recorded.",
    steps: {
      request: "Request",
      manager: "Manager approval",
      finance: "Budget check by finance",
      order: "Purchase order (PDF)",
    },
    footer: "Portfolio demo · Fictional organization “Orya Services” · All names and amounts are fake.",
    footerShort: "Portfolio demo · Fictional organization · Fake data",
    title: "Sign in",
    subtitle: "Use a demo account below, or your demo email and password.",
    notice:
      "This is a demo. Accounts and data are fictional and are reset regularly. Do not enter real personal data.",
    demoAccounts: "One-click demo accounts",
    demoSuffix: "(demo)",
    signInAs: "Sign in as {name}, {role}",
    or: "or sign in with email",
    email: "Email",
    password: "Password",
    demoPassword: "Demo password: {password}",
    submit: "Sign in",
    submitting: "Signing in…",
    errors: {
      invalid_input: "Enter a valid email and your password.",
      invalid_credentials: "Email or password is incorrect.",
      rate_limited: "Too many failed attempts. Wait 15 minutes, then try again.",
    },
  },
  home: {
    signedInAs: "Signed in as {name} ({role}).",
    next: "The dashboard arrives in milestone 5.",
    logout: "Sign out",
  },
};

export default en;
