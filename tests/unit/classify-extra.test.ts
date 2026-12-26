import { describe, expect, it } from "vitest";
import { classifySector } from "@/lib/collect/classify";

const c = (t: string) => classifySector([], t).sector;

describe("classement des métiers : offres auparavant sans métier", () => {
  it("reconnaît les expressions ajoutées", () => {
    expect(c("ACCORD CADRE A BON DE COMMANDE POUR DES PRESTATIONS VIDEO")).toBe("communication-evenementiel");
    expect(c("Restructuration du collège Joseph FONTANET à Frontenex")).toBe("travaux-btp");
    expect(c("Réalisation de signalisation horizontale sur les routes départementales")).toBe("travaux-btp");
    expect(c("Prestations de numérisation et d'océrisation de documents d'archives")).toBe("services-aux-entreprises");
    expect(c("Etude hydrologique et de ruissellement sur le bassin versant")).toBe("ingenierie-etudes");
    expect(c("Analyses de polluants")).toBe("ingenierie-etudes");
    expect(c("service de déneigement")).toBe("espaces-verts");
    expect(c("Prestations de transports sanitaires terrestres")).toBe("transport-logistique");
    expect(c("Prestations de collecte et de recyclage de vêtements professionnels usagés")).toBe("dechets-environnement");
    expect(c("Direction artistique du festival")).toBe("communication-evenementiel");
  });
  it("fourniture et livraison : un marché de fournitures, pas de transport", () => {
    expect(c("FOURNITURE ET LIVRAISON DE PRODUITS DE PAPETERIE")).toBe("fournitures-industrielles");
    expect(c("Fourniture et livraison de matériaux de carrière")).toBe("fournitures-industrielles");
    expect(c("EMISSION, FOURNITURE ET LIVRAISON DES TITRES RESTAURANT")).toBe("services-aux-entreprises");
    expect(c("Fourniture et livraison de repas en liaison froide")).toBe("restauration-alimentation");
    expect(c("Fourniture et livraison de véhicules utilitaires")).toBe("transport-logistique");
    expect(c("Livraison de colis pour les agences")).toBe("transport-logistique");
  });
  it("gens du voyage et maintenance de logiciels : ni transport, ni maintenance industrielle", () => {
    expect(c("Gestion des aires d'accueil des gens du voyage")).toBe("services-aux-entreprises");
    expect(c("Aménagement d'une aire d'accueil des gens du voyage")).toBe("travaux-btp");
    expect(c("Tierce maintenance applicative des bases de données")).toBe("informatique");
    expect(c("Maintenance et suivi des logiciels métiers")).toBe("informatique");
    expect(c("Maintenance préventive des pompes")).toBe("maintenance-industrielle");
  });
  it("courrier et colis : du transport, ni des déchets, ni des télécoms", () => {
    // Titres réels rangés dans « Déchets » à cause du mot « collecte » (26/12)
    for (const t of [
      "Affranchissement, Collecte, Remise et Expédition en France et à l'étranger des courriers et colis de la MDPH",
      "Prestations de collecte, de remise et d'affranchissement du courrier",
      "Prestations de remise, collecte, affranchissement, distribution de courrier et colis pour les besoins de l'Eurométropole",
      "Prise en charge du courrier de la collectivité 2027-2031 : remise, collecte, affranchissement et expédition",
      "Marché Public Réservé Pour La Remise, Collecte, Affranchissement Et Distribution Des Plis",
      "Prestation d'affranchissement par massification avec collecte du courrier pour le Centre hospitalier",
      "Collecte et remise de sacoches courrier et colis infra-départementale",
      "Marché de transport des sacoches",
      "Transport de courrier interne pour la Cpam de Saône-et-Loire",
      "Services postaux",
    ])
      expect(c(t), t).toBe("transport-logistique");
    // Code officiel 64 : la poste (641) n'est pas la téléphonie (642)
    expect(classifySector(["64122000"], "Collecte du courrier papier").sector).toBe("transport-logistique");
    expect(classifySector(["64110000"], "Services postaux et services associés").sector).toBe("transport-logistique");
    expect(classifySector(["64212000"], "Services de téléphonie mobile").sector).toBe("telecoms");
    expect(classifySector(["64000000"], "Services de télécommunications").sector).toBe("telecoms");
  });
  it("courrier : les pièges restent dans leur métier", () => {
    expect(c("Collecte des ordures ménagères et tri sélectif")).toBe("dechets-environnement");
    expect(c("Collecte et valorisation des déchets, remise en état des bennes")).toBe("dechets-environnement");
    expect(c("Marché d'impression, mise sous plis, affranchissement et expédition des notifications")).toBe("communication-evenementiel");
    expect(c("Prestations d'impression, collecte et affranchissement des courriers")).not.toBe("transport-logistique");
    expect(c("Equipements salles de courrier : matériels de traitement et de collecte du courrier")).not.toBe("transport-logistique");
    expect(c("Fourniture de colis de Noël pour les aînés")).toBe("fournitures-industrielles");
    expect(c("Modification de la date de remise des plis, envoi par courrier, travaux de voirie")).toBe("travaux-btp");
    expect(c("Fourniture de sacoches pour ordinateurs")).toBe("fournitures-industrielles");
    expect(c("Location et maintenance de machines à affranchir, acheminement du courrier")).toBe("maintenance-industrielle");
    expect(c("Téléphonie fixe et mobile de la commune")).toBe("telecoms");
  });
  it("ne change pas les classements existants", () => {
    expect(c("Maintenance des ascenseurs")).toBe("maintenance-industrielle");
    expect(c("Fourniture de carburant")).toBe("transport-logistique");
    expect(c("Contrat d'assurance flotte automobile")).toBe("assurances-finance");
    expect(c("Médecine de prévention pour les agents")).toBe(null);
  });
});
