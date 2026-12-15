// =====================================================================
//  RÉGLAGES DU SITE — c'est le seul fichier à modifier au quotidien.
//  Après une modification, enregistre (commit) : le site se met à jour
//  tout seul en une minute environ.
// =====================================================================

export default {

  // ----- Nom et textes -------------------------------------------------
  nom: "Third Culture Kid",
  accroche: "Les recettes de la famille, d'ici et d'ailleurs. Celles du carnet, celles des fiches tachées de sauce, et celles qu'on n'avait jamais écrites.",
  // Titre de l'encadré « astuces / souvenirs » sous chaque recette
  titrePetitMot: "Le petit mot",

  // ----- Catégories (dans l'ordre d'affichage) -------------------------
  categories: ["Apéritif", "Entrée", "Soupe", "Plat", "Accompagnement", "Dessert", "Pâtisserie", "Sauce", "Boisson", "Autre"],

  // ----- Tags proposés -------------------------------------------------
  // Apparaissent comme boutons à cocher dans le formulaire. On peut aussi
  // écrire un tag nouveau directement sur une recette.
  tags: [
    "Végétarien", "Végan", "Sans gluten", "Sans lactose",
    "Viande", "Bœuf", "Veau", "Agneau", "Poulet", "Poisson", "Fruits de mer",
    "Salade", "Légumes", "Pâtes", "Riz", "Œufs",
    "Épicé", "Rapide", "Petit budget", "Pour les fêtes", "Se prépare à l'avance",
  ],

  // ----- Couleurs ------------------------------------------------------
  // Codes couleur au format #rrggbb. Un sélecteur en ligne aide à les
  // trouver : cherche « color picker » sur le web.
  couleurs: {
    // Mode clair (journée)
    clair: {
      fond: "#ffffff",          // fond des pages
      texte: "#1d1915",         // texte principal
      bandeau: "#f4b400",       // grand bandeau de l'accueil et encadré « petit mot »
      texteBandeau: "#1d1915",  // texte posé sur le bandeau
      accent: "#c9341b",        // boutons, numéros des étapes, liens, la cocotte
      texteAccent: "#ffffff",   // texte écrit sur les boutons de couleur accent
      doux: "#f7f3ec",          // fond des cartes de recettes
      ligne: "#e6dfd3",         // traits de séparation
      discret: "#6b6259",       // petits textes secondaires
    },
    // Mode sombre (quand le téléphone ou l'ordinateur est en mode nuit)
    sombre: {
      fond: "#16120e",
      texte: "#f3ede4",
      bandeau: "#4a3604",
      texteBandeau: "#fbe7b0",
      accent: "#ff7356",
      texteAccent: "#1d1915",
      doux: "#221c16",
      ligne: "#3a322a",
      discret: "#b3a99c",
    },
  },

  // ----- Polices (noms exacts de Google Fonts : fonts.google.com) -----
  polices: {
    titres: "Fraunces",
    texte: "Work Sans",
  },

  // ----- Accès ---------------------------------------------------------
  // false : tout le monde peut lire les recettes avec le lien.
  // true  : il faut un compte pour lire (voir aussi supabase/schema.sql, partie 4).
  siteprive: false,

  // « Mot de passe oublié ? » par e-mail : laisse false tant que tu n'as pas
  // configuré un service d'envoi d'e-mails dans Supabase (voir le guide).
  // Avec false, le bouton explique de te demander un nouveau mot de passe.
  emailsMotDePasse: false,
  // Qui contacter pour un nouveau mot de passe (affiché sur la page de connexion)
  contact: "Alex",

  // ----- Connexion à Supabase (Project Settings > API) ----------------
  // Laisse vide pour essayer le site en « mode démo » sur ton ordinateur.
  supabase: {
    url: "https://iddxfdsegrdyyvrinjsa.supabase.co",
    cle: "sb_publishable_tnZkLUK3ng-ZCGLMFWjRhg_RhYA-hyR",   // clé publique, faite pour être visible
  },
};
