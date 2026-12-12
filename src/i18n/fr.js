// Dictionnaire français. Mêmes clés que en.js (vérifié par tests/unit/i18n.test.js).
const fr = {
  meta: {
    title: "Bonacord · Demandes d’achat et validations (démo)",
    description:
      "Démo portfolio : soumettre, valider et suivre des demandes d’achat. Organisation fictive, données fictives.",
  },
  language: {
    label: "Langue",
    en: "English",
    fr: "Français",
  },
  roles: {
    EMPLOYEE: "Employé",
    MANAGER: "Responsable",
    DIRECTOR: "Directeur",
    FINANCE: "Finance",
    ADMIN: "Admin",
  },
  departments: {
    HR: "Ressources humaines",
  },
  login: {
    tagline: "Soumettez, validez et suivez les demandes d’achat.",
    intro:
      "Les employés soumettent une demande, le responsable la valide, la finance réserve le budget et émet un bon de commande numéroté. Chaque étape est enregistrée.",
    steps: {
      request: "Demande",
      manager: "Validation du responsable",
      finance: "Contrôle du budget par la finance",
      order: "Bon de commande (PDF)",
    },
    footer:
      "Démo portfolio · Organisation fictive « Orya Services » · Tous les noms et montants sont fictifs.",
    footerShort: "Démo portfolio · Organisation fictive · Données fictives",
    title: "Connexion",
    subtitle: "Utilisez un compte de démo ci-dessous, ou votre e-mail et mot de passe de démo.",
    notice:
      "Ceci est une démo. Les comptes et les données sont fictifs et réinitialisés régulièrement. N’entrez pas de données personnelles réelles.",
    demoAccounts: "Comptes de démo en un clic",
    demoSuffix: "(démo)",
    signInAs: "Se connecter en tant que {name}, {role}",
    or: "ou connectez-vous par e-mail",
    email: "E-mail",
    password: "Mot de passe",
    demoPassword: "Mot de passe de démo : {password}",
    submit: "Se connecter",
    submitting: "Connexion…",
    errors: {
      invalid_input: "Saisissez un e-mail valide et votre mot de passe.",
      invalid_credentials: "E-mail ou mot de passe incorrect.",
      rate_limited: "Trop de tentatives échouées. Attendez 15 minutes, puis réessayez.",
    },
  },
  home: {
    signedInAs: "Connecté en tant que {name} ({role}).",
    next: "Le tableau de bord arrive au jalon 5.",
    logout: "Se déconnecter",
  },
};

export default fr;
