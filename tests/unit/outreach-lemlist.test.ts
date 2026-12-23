import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { isAutoReply, isNegativeReply, isSpamChallenge, replyExcerpt, senderAddress } from "@/lib/outreach/replies";
import { abWinner } from "@/lib/visibility-send";

describe("méthode lemlist", () => {
  it("reconnaît les réponses automatiques (elles n'arrêtent pas la séquence)", () => {
    expect(isAutoReply("Réponse automatique : RC Services")).toBe(true);
    expect(isAutoReply("Automatic reply: Nettoyage à Rennes")).toBe(true);
    expect(isAutoReply("Absence du bureau")).toBe(true);
    expect(isAutoReply("Re: Nettoyage à Rennes")).toBe(false);
    // Vrais messages reçus le 7 décembre : des filtres anti-spam, pas des réponses.
    expect(isSpamChallenge("Ma messagerie est protégée par la solution anti-spam Buzzee. Merci de bien vouloir cliquer sur le bouton ci-dessous pour débloquer votre email.")).toBe(true);
    expect(isSpamChallenge("L'adresse est protégée des spams par oryanoo.com. Afin de valider votre identité, merci de bien vouloir saisir le code")).toBe(true);
    expect(isSpamChallenge("Bonjour, oui ça nous intéresse, rappelez-moi demain.")).toBe(false);
  });
  it("lit l'adresse de l'expéditeur", () => {
    expect(senderAddress("Christelle <Christelle@Menuiserie.fr>")).toBe("christelle@menuiserie.fr");
    expect(senderAddress("a@b.fr")).toBe("a@b.fr");
  });
  it("test A/B : une gagnante seulement avec assez d'envois et un écart net", () => {
    expect(abWinner({ 1: { n: 100, ok: 20 }, 2: { n: 100, ok: 2 } })).toBeNull();
    expect(abWinner({ 1: { n: 200, ok: 20 }, 2: { n: 200, ok: 19 } })).toBeNull();
    expect(abWinner({ 1: { n: 200, ok: 10 }, 2: { n: 200, ok: 20 } })).toBe(2);
  });
  it("distingue un refus d'une réponse intéressée", () => {
    expect(isNegativeReply("Non merci, pas intéressé")).toBe(true);
    expect(isNegativeReply("Merci de ne plus me contacter")).toBe(true);
    expect(isNegativeReply("Stop")).toBe(true);
    expect(isNegativeReply("Oui, ça m'intéresse, rappelez-moi")).toBe(false);
    expect(isNegativeReply("Pouvez-vous m'envoyer un devis ?")).toBe(false);
  });
  it("garde la réponse sans le message cité", () => {
    expect(replyExcerpt("Oui volontiers\n\nLe lun. 7 déc. 2026, RC Services a écrit :\n> Bonjour")).toBe("Oui volontiers");
    // Réponse et historique collés sur une ligne, avec des codes HTML
    expect(replyExcerpt("Bonjour, vous travaillez à 93420?&nbsp; Le 18 déc. 2026 à 08:34, Mouhamet Dosseh | atlas Nova &lt;notifications@linkprob2b.com&gt; a écrit&nbsp;: Orliac Gregoire x atlas Nova Bonjour")).toBe("Bonjour, vous travaillez à 93420?");
    expect(replyExcerpt("Merci, c&#39;est noté &amp; transmis")).toBe("Merci, c'est noté & transmis");
  });
});

describe("classifyReply : réponse adaptée au type de réponse", () => {
  it("intérêt explicite → page de mise en relation", async () => {
    const { classifyReply } = await import("@/lib/outreach/replies");
    expect(classifyReply("Oui, ça nous intéresse, appelez-moi demain.")).toBe("POSITIVE");
    expect(classifyReply("Volontiers, envoyez-moi un devis")).toBe("POSITIVE");
  });
  it("question ou réponse ambiguë → pas de réponse automatique", async () => {
    const { classifyReply } = await import("@/lib/outreach/replies");
    expect(classifyReply("Quels sont vos tarifs ?")).toBe("QUESTION");
    expect(classifyReply("Intéressant, vous intervenez aussi à Vitré ?")).toBe("QUESTION");
    expect(classifyReply("Bien reçu, je transmets au responsable.")).toBe("QUESTION");
  });
  it("refus → arrêt définitif", async () => {
    const { classifyReply } = await import("@/lib/outreach/replies");
    expect(classifyReply("Non merci, pas intéressé.")).toBe("NEGATIVE");
    expect(classifyReply("Merci de ne plus nous contacter")).toBe("NEGATIVE");
  });
});

describe("message d'absence reçu sous l'objet normal", () => {
  it("absence reconnue au texte (cas réel du 21/12) ou à l'en-tête Auto-Submitted", async () => {
    const { isAutoReplyMessage } = await import("@/lib/outreach/replies");
    expect(isAutoReplyMessage("Bonjour, Nous sommes absents du lundi 21 décembre 2026 au vendredi 1er janvier 2026 compris. Nous prendrons connaissance de votre message à mon retour. Vous souhaitant de très bonnes fêtes de fin d'année ????✨")).toBe(true);
    expect(isAutoReplyMessage("Nos bureaux seront fermés jusqu'au 4 janvier inclus.")).toBe(true);
    expect(isAutoReplyMessage("Je suis en congés, de retour le 5 janvier. En cas d'urgence, contactez le standard.")).toBe(true);
    expect(isAutoReplyMessage("Votre demande est enregistrée.", { "Auto-Submitted": "auto-replied" })).toBe(true);
  });
  it("une vraie réponse n'est jamais prise pour une absence", async () => {
    const { isAutoReplyMessage } = await import("@/lib/outreach/replies");
    expect(isAutoReplyMessage("Je suis absent jusqu'au 4 janvier, rappelez-moi ensuite, votre offre m'intéresse.")).toBe(false);
    expect(isAutoReplyMessage("Quels sont vos tarifs pour un bureau de 200 m² ?")).toBe(false);
    expect(isAutoReplyMessage("Nous sommes intéressés, vous pouvez passer mardi.", { "auto-submitted": "no" })).toBe(false);
    expect(isAutoReplyMessage("Non merci, nous sommes équipés.")).toBe(false);
    expect(isAutoReplyMessage("L'accès au chantier est fermé du 3 au 7, pouvez-vous intervenir le 10 ?")).toBe(false);
  });
});

describe("réponses reçues entre le 18 et le 22 décembre", () => {
  it("refus formulés poliment", async () => {
    const { classifyReply } = await import("@/lib/outreach/replies");
    expect(classifyReply("Bonjour, Je vous remercie pour votre sollicitation mais nous ne souhaitons pas changer de partenaire pour le moment.")).toBe("NEGATIVE");
    expect(classifyReply("Je vous remercie pour votre mail mais nous n'avons pas ce type de besoin à l'heure actuelle.")).toBe("NEGATIVE");
    expect(classifyReply("Pas intéressé .! Electricité 06 00 00 00 40")).toBe("NEGATIVE");
    expect(classifyReply("Stop ! Envoyé depuis mon appareil Galaxy")).toBe("NEGATIVE");
  });
  it("numéro donné : à appeler, sans prendre celui de la signature", async () => {
    const { classifyReply, offeredPhone } = await import("@/lib/outreach/replies");
    const t = "Bonjour; Vous pouvez prendre contact avec Monsieur Martin au 0600000024. Cordialement, CHAUFFAGE EXEMPLE Tél. 02 00 00 00 33";
    expect(classifyReply(t)).toBe("POSITIVE");
    expect(offeredPhone(t)).toBe("06 00 00 00 24");
    expect(offeredPhone("Rappelez-moi au +33 6 12 34 56 78")).toBe("06 12 34 56 78");
    expect(offeredPhone("Oui pourquoi pas. Bonne journée, Alix 0600000020 EXEMPLE")).toBeNull();
  });
  it("accusés de réception : pas une réponse", async () => {
    const { isAutoReplyMessage } = await import("@/lib/outreach/replies");
    expect(isAutoReply("Nous avons bien reçu votre message")).toBe(true);
    expect(isAutoReply("Réception de votre demande")).toBe(true);
    expect(isAutoReplyMessage("Bonjour, Nous avons bien reÃ§u votre courriel, et mettons tout en oeuvre pour vous apporter une réponse dans un délai maximum de deux jours ouvrés.")).toBe(true);
    expect(isAutoReplyMessage("Nous avons bien reçu votre message, êtes-vous disponible mardi pour répondre à nos questions ?")).toBe(false);
  });
  it("l'adresse de réponse est toujours la boîte lue par le site", async () => {
    const { outreachReplyTo } = await import("@/lib/outreach/send");
    const box = "notifications@linkprob2b.com";
    expect(outreachReplyTo(null, box)).toBe(box);
    expect(outreachReplyTo("", box)).toBe(box);
    expect(outreachReplyTo("Notifications@linkprob2b.com", box)).toBe("Notifications@linkprob2b.com");
    expect(outreachReplyTo("contact@exemple.fr", box)).toBe(`contact@exemple.fr, ${box}`);
  });
  it("l'objet annonce le métier cité au début de la présentation", async () => {
    const { subjectActivity } = await import("@/lib/outreach/data");
    const conseil = "Conseil en gestion, assistance administrative et accompagnement opérationnel des entreprises, organismes de formation et sociétés de transport.";
    expect(subjectActivity(["Services aux entreprises", "Transport et logistique", "Formation", "Conseil"], [null, conseil])).toBe("Conseil");
    expect(subjectActivity(["Services aux entreprises", "Transport et logistique", "Formation"], [null, conseil])).toBeNull();
    expect(subjectActivity(["Fournitures industrielles", "Travaux et BTP"], [null, "usinage bois complexes"])).toBeNull();
    expect(subjectActivity(["Services aux entreprises", "Nettoyage et propreté"], [null, null])).toBe("Nettoyage et propreté");
    expect(subjectActivity(["Services aux entreprises"], [])).toBe("Services aux entreprises");
  });
});
