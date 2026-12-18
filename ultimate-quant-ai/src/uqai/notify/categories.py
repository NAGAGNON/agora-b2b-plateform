"""Les categories de notification, leur libelle francais et leur nature. Module pur (aucun import du robot) : le tableau de bord le partage."""
from __future__ import annotations

from dataclasses import dataclass

TEST = "test"                                  # notification de test : toujours envoyee quand on la demande, jamais desactivable


@dataclass(frozen=True)
class Category:
    id: str
    label: str
    group: str                                 # securite | trading | rapports
    critical: bool                             # une alerte de securite : delai de peremption plus long, envoyee en priorite
    description: str


GROUPS = {"securite": "Sécurité", "trading": "Trading simulé", "rapports": "Rapports"}

CATEGORIES: tuple[Category, ...] = (
    Category("arret_robot", "Arrêt du robot", "securite", True,
             "Le battement de cœur du robot s'est arrêté (arrêt inattendu), ou le robot a repris. Un arrêt demandé par vous est signalé comme tel."),
    Category("erreur_critique", "Erreur critique", "securite", True,
             "Arrêt d'urgence, blocage de sécurité du Risk Engine (HALT), ou alerte d'erreur grave publiée par le robot."),
    Category("donnees_perimees", "Données de marché inutilisables", "securite", True,
             "Le robot juge les données de certains marchés inutilisables (périmées ou incohérentes) pendant plusieurs minutes. Information DÉDUITE."),
    Category("connexion_perdue", "Perte de connexion", "securite", True,
             "Plusieurs cycles consécutifs du robot ont échoué (réseau, exchange). Le robot ne peut plus analyser normalement."),
    Category("stop_aveugle", "Stop émulé aveugle", "securite", True,
             "Un stop émulé (Kraken CLI paper) ne reçoit plus de prix frais : il n'est plus surveillé."),
    Category("echec_surveillance", "Échec de surveillance d'une position", "securite", True,
             "Le robot signale que la surveillance des stops a échoué pendant un cycle."),
    Category("position_ouverte", "Nouvelle position ouverte", "trading", False, "Une position simulée vient d'être ouverte (ordre exécuté confirmé)."),
    Category("position_cloturee", "Position clôturée", "trading", False, "Une position simulée vient d'être clôturée (hors stop)."),
    Category("stop_declenche", "Stop déclenché", "trading", False, "Une position simulée a été clôturée par son stop."),
    Category("ordre_rejete", "Ordre simulé rejeté", "trading", False, "Un ordre simulé a été refusé par la venue."),
    Category("bilan_quotidien", "Bilan quotidien", "rapports", False, "Résultat simulé du jour, transactions, drawdown, décisions et périodes sans transaction."),
)
BY_ID: dict[str, Category] = {c.id: c for c in CATEGORIES}


def is_known(category: str) -> bool:
    return category in BY_ID


def default_enabled() -> dict[str, bool]:
    return {c.id: True for c in CATEGORIES}
