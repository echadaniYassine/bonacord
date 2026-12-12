// Demo accounts shown on the login page (fictional people, fake data).
// One per role, matching db/seed/seed.mjs.
export const DEMO_ACCOUNTS = Object.freeze([
  { role: "EMPLOYEE", email: "karim.benali@orya.example", name: "Karim Benali", department: "HR" },
  { role: "MANAGER", email: "salma.idrissi@orya.example", name: "Salma Idrissi", department: "HR" },
  { role: "DIRECTOR", email: "driss.naciri@orya.example", name: "Driss Naciri" },
  { role: "FINANCE", email: "youssef.alaoui@orya.example", name: "Youssef Alaoui" },
  { role: "ADMIN", email: "nadia.el.fassi@orya.example", name: "Nadia El Fassi" },
]);

// Password of every seeded account. Public on purpose: it is a demo.
export const DEMO_PASSWORD_DEFAULT = "bonacord-demo";

export const isDemoMode = () => process.env.DEMO_MODE === "1";