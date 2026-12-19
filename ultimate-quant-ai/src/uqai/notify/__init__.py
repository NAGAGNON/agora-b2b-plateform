"""Notifications personnelles (Telegram).  Un processus SEPARE du robot et du tableau de bord : `uqai notify`.

Ce qu'il fait :    lire la base du robot EN LECTURE SEULE, detecter des evenements (confirmes ou deduits), les ranger dans sa propre base `notify.db` (file d'envoi,
                   historique, preferences, curseurs) et les envoyer a UN SEUL destinataire Telegram.
Ce qu'il ne fait pas : toucher au moteur, au Risk Engine, au coffre de cles ou a un exchange ; ecrire dans la base du robot ; envoyer autre chose que des messages construits
                   a partir de champs autorises.
Independance :     il detecte l'arret du robot en observant son battement de coeur : le robot n'annonce jamais lui-meme sa propre mort.
"""
