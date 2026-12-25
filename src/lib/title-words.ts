/**
 * Vocabulaire tiré des titres d'avis officiels déjà bien écrits (décembre 2026) : sert à rendre lisibles
 * ceux publiés tout en capitales, sans accents. Un mot n'y figure que s'il est écrit ainsi presque à chaque fois.
 */

/** Mots accentués (la forme sans accent est celle des titres en capitales). */
export const ACCENTED = (
  "maîtrise thème thèmes marché réalisation équipements bâtiments réhabilitation aménagement département rénovation matériels véhicules déchets sécurité réseaux réseau " +
  "communauté bâtiment création système associées métropole contrôle établissements région systèmes préventive opération santé marchés réparation pièces " +
  "associés agglomération matériel énergétique opérations université départemental électriques réfection présent détachées denrées présente hébergement " +
  "pôle activités accès usées destinés délégation résidence vêtements ménagers collège lycée contrôles réaménagement développement aménagements exécution " +
  "matériaux départementales médicaux sécurisation rhône démolition amélioration collèges données musée activité électrique épuration numérique " +
  "périodiques régie réparations côte collectivité durée départementaux subséquents désamiantage procédure ménagères légers déploiement hygiène matière " +
  "réunion unité conformité siège mobilité armées prévoyance qualité déchèteries spécifiques situés différents géotechniques accréditives schéma " +
  "régionale ministère chaussées véhicule assimilés extérieurs responsabilité nécessaires régional hôtel cité complémentaire situé période opérationnelle " +
  "signalétique vérifications génie dématérialisés accessibilité métiers préparation générale enlèvement périmètre réactifs déconstruction dépose " +
  "hôpitaux années numériques dépannage vérification complémentaires pédagogiques extérieur vidéo détection méditerranée vidéoprotection propreté défense " +
  "mécanique année médecine pré révision déclaration référence médiathèque ingénierie château crèche général saône bibliothèque déneigement façades bâti " +
  "lycées faisabilité chèques intégration départementale gérés stratégie financière isère intérieur routière écologique adhérents européenne électronique " +
  "infogérance photovoltaïques français élévateurs résidences végétaux clôtures vallée départements enterrés désinfection auprès destinées liés barrières " +
  "nucléaires économique dératisation après vendée crèches chaussée éléments désenfumage médical télésurveillance périscolaire enrobés élèves " +
  "désinsectisation subséquent complète séjours aéroport réservation privé intérieure située arboré bénéfice noël unités économiques intérimaire " +
  "déplacements préalables orléans opérationnelles nîmes élémentaire dépendances intérêt métalliques mécaniques catégorie proximité réception stratégique " +
  "maçonnerie téléphonie géographique liées déménagement définition imprimés théâtre rédaction photovoltaïque légumes fourrière compétences destiné " +
  "société foncières préfecture géré pyrénées aérienne démontage prélèvements bénéficiaires pédagogique déchetteries enquêtes façonnage ménager géomètre " +
  "dépôt âgées sélective archéologiques salariés stériles réduite opérationnel médicaments collectivités électroniques périodique métro mobilités " +
  "médicale ministères représentation béton réaliser aériens évolutive électrogènes personnalisé déchèterie métallique périscolaires médico scéniques " +
  "procédures dédiés française viabilité biodiversité bibliothèques métropolitaine eurométropole hérault propriétés résiduelles télécommunications " +
  "étudiants médias vitrées immobilière surgelés capacité congrès associée occupé échantillons aériennes vidéosurveillance entrée routières besançon " +
  "enquête détaillées spécifique arrêt finistère déléguée opéra supérieur biodéchets enterrées déviation étage hôtellerie scénographie rivière " +
  "métropolitains équivalent médiathèques dépollution filière déplacement façade destinée géotechnique dédié ombrières privés été intérieurs relevés " +
  "cinéma électroménagers continuité repérage nucléaire défibrillateurs séparés adaptée médiation téléphonique ménages génération dépôts métropolitain " +
  "interprétariat lumière démarche adaptés françois température décembre affiliés goûters écologiques châssis régime cimetières régulation aéronautique " +
  "préalable numérisation spectromètre dôme géoréférencement pôles intérimaires déchetterie paysagère organisées supérieure sète élémentaires drôme " +
  "différentes régionaux schémas décennale caractérisation vulnérabilité périmètres cimetière inférieurs débit république léger compiègne associé " +
  "intermédiaires rétention émulsion énergétiques spécialisé préventif bâtimentaire allée désignation prélèvement musées gérées vidéos thème académie " +
  "constitué sélection visibilité publicité être métier foncière spéciaux levés vélos réemploi préventives réalisés négociation compétence désherbage " +
  "départ étrangers propriété nématode centralisée paramétrage réduction prothèses opérateurs biomédicaux automatisée vélo déplombage référencement " +
  "géographiques cybersécurité adhésion éducatifs programmée réunions intégrant spécialisée itinéraires sécurisé traversée motorisés organisés câbles " +
  "téléphoniques aéroports synthétique pénitentiaire copropriétés débroussaillement élus réanimation caméras nécessaire situées élévatrices météo " +
  "solidarités caractère régionales académique récupération pêche première échelle automatisé adapté végétalisation intégrée déclarée solidarité " +
  "archéologie béthune géomètres résidents dédiée réservoirs fête périphérique scénographique créances réguliers soutènement européen multimédia " +
  "financières améliorer régions asnières forêts dédiées régulières européens faculté répartis archéologique ariège sièges expérimentation vallées " +
  "inférieur dématérialisé immobilières télégestion opérateur péage câblage découverte télécommunication alcoolisées dévoiement barthélemy carrières " +
  "répondre coordonné coûts équiper décors végétation échange léon contrôleur contrôlée pénitentiaires clôture rené personnalisés déchargement écrite " +
  "afférentes pétroliers bièvre médicales piétons installés préparatoires sociétés démantèlement délivrance embarquée développements funéraires matières " +
  "handicapées attractivité décoration étrangères fenêtres détecteurs créatifs résolution dépendant échographie préparations lyé géolocalisation " +
  "modélisation spécialités détaillée démolitions secrétariat même adhérentes bioéconomie présentiel crédit formalisée brocéliande étranger caméra canopé " +
  "expédition françaises thérapie tranchée glacée régies clés cambrésis connectés couplé décontamination sèvre sèvres spécialisés surélévation légales " +
  "légale intégré aérodrome étudiante généraux festivités exupéry hébergements réalisées handicapés rénovations opportunité visioconférence concédé " +
  "itinéraire hospitalière panthéon aérien aéronautiques présence crématorium chaudière responsabilités épreuves hélicoptère bâtis oxygène tranchées " +
  "règlement supérieurs deuxième menées lié externalisé filières dérivés abbé véloroute nièvre préfabriqués pollués équipage dématérialisation " +
  "métropolitaines piétonnes corrèze résistance béziers traités coulés libération particulières ferrée maréchal référentiel élections générateur " +
  "détention définir vénissieux réceptions armée sédiments réaffectation désordres métaux utilisés échéant levée domiciliés lancée mâts interministériel " +
  "agréés stratégiques interdépartementale signalétiques mutualisée délégations sécurisées hôtelière scénographiques aérauliques réutilisation prêt " +
  "résilience conférence châteaux exclusivité comprimé composé repérages catégories alençon écluses éclairages indépendants déménagements prévu " +
  "montbéliard désimperméabilisation privée café relèvement cafétéria liberté stratégies cérémonies conditionnés condé concernés générateurs affrètement " +
  "réalisations ardèche médicalisés amphithéâtre synthèse expérimentale identité épandage dématérialisée granulés bétons abonnés écoute sélectives " +
  "géothermique créer fougères bonifiés géologiques préfinancés complément capacités réassorts décorations géothermie espèces réorganisation implantés " +
  "aéronefs mécanisé aumône dépigeonnisation agrément particulièrement finalité déjeuners étiquettes coopération tête numéro congés déconnexion aléas " +
  "intermédiation confiés incinération émises aéroportuaire attribués bactériologiques budgétaire carrière cités convivialité définies entrées exécuté " +
  "exploités externalisée générales gérard hôtelier hydrogène intitulé journée mâchefers métal méthode multimédias numéros présentée présidence randonnée " +
  "réalisateur récipients régulier scénarios sécurisée sélectif séparateurs séparatif sérigraphie simultanée spécialisées spectrométrie téléalarme " +
  "télérelève thématique tronçon visée inférieures déclaré rivières résidentiel rétrofit procédés réfrigérés décoratifs occupés entrepôt motorisées " +
  "arènes déshydratation suppléant démarrage formalisé méthodologie pérouse méthanisation piéton pitié dirigée muséographique expérimental opératoire " +
  "équipant ambérieu écrites expérience compétitif électromécaniques repères boétie démarches résultat assurées délégué enrobé opérationnels orthèses " +
  "contrexéville étages centralesupélec cavités conformément robotisée embarqués prévisionnel vétérinaire afférents présents présentation intéressement " +
  "criée vétérinaires égal troisième béarn rechapés achèvement éditique éditeurs rétablissement liée thématiques bâtimentaires déballage lunéville " +
  "résultats adaptées rattachés marée maternité gouttières télépéage médiatique plâtre accompagnés façon fumées ariégeoises dérasement montluçon " +
  "atmosphère préfiguration séchage édités rentrée vêtement nuitées légal assistée traitées aléa souveraineté biométhane adhésifs intérim éditoriale " +
  "réhausse supplémentaires isolés stabilité comité cathéter réparties externalisées chéneaux désourisation assemblée planétarium hélium chèque surgelées " +
  "mémorial bière modèles mélange classifiés répurgations séjour collégiens déblais individualisé préservation débiteurs affectés végétalisés médecins " +
  "arrêts automatisés télépéages matérielle connectées estérel emménagement mandé précisées armé enlèvements frayère hères certifiée assimilées " +
  "empoussièrement cérémonie dépoussiérage externalisés déposés répondant composés compléter moléculaire pesée électromécanique montélimar présentant géo " +
  "préparés fumée efficacité félix géants équivalente éventuelles connectée levées dégradés cohérence améliorative préfectoral télévisée déconcentrés " +
  "éclusière protégées magnétiques précédente managériales aménagés médailles académies guébriant barrière réutilisables biomédicale plâtres rezé " +
  "météorologiques supplémentaire hôteliers ombrière oléron accompagné pédiatrique conservés pâturage péages dégagement contrôleurs privées châteaubourg " +
  "indiquées réversible résiduels modalités téléphone prévue élevage vérins athlétisme hémostase régiment génétique débouchage déjeuner résiduaires " +
  "diffractomètre cèze sénat hélène carré hospitalières hélicoptères étanchéités armentières télévision sérologie bicêtre articulée ingrédients " +
  "spécifications derrière argentré sécuritaire imprimées centralité bélus boisés premières débats polluées préliminaires spectromètres trésor " +
  "redéfinition effectués établir jérôme confirmé dépistage délimitation tréguier kawéni nucléiques glissières labellisés séances intergénérationnelle " +
  "récolement ernée magnétique résine arrêté propriétaire urée randonnées rattaché réadaptation opportunités européennes communautés plouzané lérins " +
  "écriture clé amphithéâtres réponse écran forestières plongée détenues divisée divisé portée partélios hémicycle avancés confiées linéaire liquéfié " +
  "résorption réfectoire têtes télévisées napoléon minières séparation résiliation découvertes séquenceur managérial enchères pylône belvédère " +
  "programmées éboulements pragnères instrumenté négative éveil végétalisées bathymétriques sédimentaire décines hydrogéologiques réfugiés équestres " +
  "funéraire françoise clément deûle couplée mémoire cafétérias plérin générative synthétiques rhénans dégradées caraïbes déjà suppléments météorologique " +
  "vésinet séminaires désincarcération classée chaînes réinsertion résidant inférieure harcèlement simplifié géothermiques aytré paramédicaux connecté " +
  "également journées bihoué labellisé cytomètre assuré géophysiques agrès intégrés résidus muséum implanté radiothérapie récepteurs combinés récurrentes " +
  "fréquence réel cofinancées réflexion cheminée châteaudun régulière réhabiliter câblages renforcée répartition caractéristiques embarqué végétales " +
  "végétale intégrer utilisée vulnérables égales trévoux ventilés aéro équivalentes traversées équipées légère édifices éventuellement éventuel échues " +
  "manière échéance déverglaçage développer guérande tâches détermination arborés arrière mutualisées mutualisés entièrement spécial hémodialyse aurouër " +
  "paramédical siècle avancée définitif définis passée avrillé accompagnées déclinaison sénart engagés personnalisée décharges hôtes humidité administrés " +
  "pourçain précarité fluorés endoprothèses sébastien identifiés crémation euroméditerranée fréquentation conventionnés consécutive propriétaires pylônes " +
  "départs réforme indépendant dépenses exécutant supplément baromètre début méthodologique cohésion désinfecteurs désinstallation florilèges collectées " +
  "hydrogéologique métallurgie détail métabolites surgélateurs méridionale appliquée appertisés guidées megève mées médicament débits médicalisé " +
  "médiations diététiques difficulté exploité téléphones portées qualifiés amiantées échantillon débarquement échelles débardage connectivité maizières " +
  "ferrées télésiège émulsions funèbres précontrainte recyclées préfabriqué expériences localisés littéraire écrits préfet traçabilité léman récurrents " +
  "légumineuses hyperconvergée tracé gérer trésorerie invités intitulée scènes accréditive interopérabilité érables retombées tronçons criées électoraux " +
  "agrégation agglocéane instrumentée actualité sacré bénesse récente installées ingénieurs préserver aérospatiales créée compléments aéroportuaires " +
  "cotterêts rôle candélabres réagencement fréquentant côtier réservée répétition calédonie rénale régularisation comptabilité cinématographiques " +
  "viscosimétrique découvert paramètres régimes définitive atmosphériques opératoires classées degré entérale hématologie assurés délégataire résineux " +
  "bouées odyssée déclarés démontable vendômois démontables dénommé boudronnée semblançay densité informatisées généralistes générations générés " +
  "génétiques genève gérardmer gériatrie gisèle équipages grésivaudan habilités éoliens hébergée entrepôts histocompatibilité hôtelières hygiénique " +
  "hygiéniques encyclopédies identités immergées immergés incinérables indépendante émetteurs emblématiques éligibles ingénieries intégrale " +
  "intergénérationnel égaux invalidité éditoriaux isolées éditoriales jetée éditiques latérale légionellose édifice lévêque linéaires lodève ludothèque " +
  "lycéens mécanismes difficultés médiateur déversoirs déverglaçant développées mélanges mélinée menée méthodes déshumidification mèze dépliants " +
  "motricité dépendance nécessitant négatives démoustication délivrande délai opérés dégradée dégradé orthopédiques paysagères pédologiques décomposée " +
  "pérennisation périls périmétrique déclarations décidé déchiqueté décès débrayable piémont déboisement piézomètres pilotées polyéthylène précieux " +
  "précision préconisations préinformation prélevables prépayées presbytère prétraitement prévisionnelle prévisions contrôlées protégeant radioactivité " +
  "vêture concédées réalisée réalité comédie recyclés combinée réels clientèle réfrigérateur règles régulateurs cévenol remontées hôpital énergie " +
  "énergies école écoles état éclairage étude études équipement évaluation électricité écluse égout égouts étanchéité éducation éducatif éducative " +
  "échafaudage échafaudages intempéries prés vérin où"
).split(" ");

/** Sigles gardés en capitales. */
export const ACRONYM_WORDS = (
  "GHT CCAS SDIS EHPAD CHU CVC EFS DIR CH CMA ZAC AMO VRD CCI AP EPSM ECS OPC SPS CPAM SPL MOE GSC SSI RN EDF HT EP EPT CNRS PMR SGAMI TTC CIAS OPH INRAE " +
  "ENS VMC DGA IUT ASNR HTA CFP UGECAM EPF ISDND EPCI II EPI HAP UGAP GCS EPMO CSPS STEP IP INSA CFA CFO DVD OPAC VL AB IA ERP USID PL ISO CD TP SSA UVE " +
  "HNIA CDG DIRA RH GHU HIA CCP DSJ EPLE GIP MCO IMT UIOSS OA BT CPER HRIA PFC IT OPAH IRBA ENSAM MSA APHP DSI III PCH EPIC INPI ATIGIP SDMIS CINOR ADN " +
  "SP SEMSAMAR SSIAP CTA CACEM RTM DCE RIA DM DR APA INP MINARM MH GTB LSF PSE VNF ARTE EPMS THD AVP CSTB CRM IRVE INRS GED SID CDC EPS BC AMF CHM IDF " +
  "ORCOD RATP DRFIP ISAE UDI PK EAJE TISSEO GTC PFAS BRS DSDEN EPA PPHM CHS PC BSMAT AFD EPNAK EPR ASA ESAT RC REP ACOSS ELOCA CRA CR CESU CNC VSL ADELAC " +
  "ALIAE AMC ANRU AREA BTP CHD CIVIS CMAS CRNA DDFIP DIRCO DIRMED DN DROM DSNA ENAC EPCC EPDSAE EPTB ESCP ESH FAG FMA FSE GIE GNR IETR LLS MEL OFPRA " +
  "PCAET PEMD PTAC RER SIABA SIAH SMR SUV TCSP TMA UFR GM GCSMS NPNRU ESID EPFLO PCA ENSAIT PSLA DILA RF RFID RIVP RRN SAMU SAP CREPS SIA VALAE VII CPRN " +
  "SIG SMAC CNRACL CM CCSB ANGDM TELT TPE TPMR BOP UEAJ AGER UGA BOM BBC LDA IDEIS ICPE HVO MDPH MEF HR GN RMAT DAE RSMA TJ AME BV SCIEX SDE CUCM CTC " +
  "SEMOCTOM CSA SEO IBM SIAAP TRC BP SIARP TV UDEP MCVD SMAV SMGEAG SMMAG ASP CODARUN UMR MOP MP NOVIM CFD FX UPEP FAZSOI EVS LP OPS CCLLA EPFIF CAPSO BB " +
  "ENSTA UTVE APVL ECVF PFI ECLPN DUP DT DPJJ DIRNO SYADEN UV QAI RAM DIRCE AOO REGATE DIB BAES UNSS BHNS RGPD DEJEPS DEEE CAPI ADEME AFPA AOP ARS BPU " +
  "CAF CCTP CEA CHI CHR CHRU CHSCT CIVB CNAM CNFPT CPE CROUS CTIFL DAF DDT DREAL DRH DSP DTU EPFL GMAO HLM IGN IME INSERM IRM LED LPO MAPA MGEN OPCO PAC " +
  "PACA PVC RESAH RTE SAEM SDEM SIAEP SICTOM SIEA SIREDOM SIVOM SIVU SMICTOM SNCF SYCTOM SYDEC TCE UNESCO URSSAF ZAE ZEV ZI WC"
).split(" ");

/** Lieux et personnes : majuscule gardée. */
export const PROPER_NOUNS = (
  "saint paris france seine loire lyon alpes lille ile marseille bordeaux rhône normandie azur provence strasbourg nantes corse marne toulouse jean aix " +
  "isère brest côte montpellier alsace rennes rouen hauts méditerranée bretagne sainte auvergne savoie occitanie nice pierre oise angers avignon var " +
  "saône aquitaine annecy eurométropole moselle limoges versailles etienne orléans bourgogne nîmes guyane nancy atlantique denis indre mayotte bouches " +
  "eure comté paul franche martinique louis troyes charente caen garonne saclay cannes perpignan hérault martin neuilly armor villeneuve boulogne georges " +
  "arras gironde pyrénées guadeloupe ajaccio essonne vienne aisne yvelines reims calais vaucluse charles aude jacques orsay marie aube vendée europe " +
  "artois argentan bastia besançon lorient havre colmar andré henri belfort maine alès anjou villeurbanne champagne finistère aveyron arles angoulême " +
  "sarthe dreux jules rhin mayenne bayonne picardie landes gard laval nanterre françois loir albert puy lens limousin lomme lorraine compiègne clermont " +
  "hyères evreux vieux asnières issoire anglet valence laurent sète cotentin adour quentin orly chambéry morbihan sorbonne hellemmes orne joseph mans " +
  "doubs blagnac saintes mulhouse ariège mâcon istres chartres montauban annonay michel pompidou jura herblain douai rodez calvados beauvais tarnos curie " +
  "ardennes gaulle étienne rochelle mauges bugey cherbourg colombes rochefort romainville croix ivry créteil yonne issy maurice béthune tyrosse ferrand " +
  "roubaix libourne albi bièvre victor médoc tourcoing robinsons microsoft jeanne antoine bresse malakoff alençon belley anne arcachon aubervilliers " +
  "brocéliande ardenne montaigne pasteur aulnay mantes dunkerque antibes bourges nogent creuse montreuil oisans millau graulhet suzanne jaurès ardèche " +
  "loiret rené ornon lez chambord fontenay montmorency cognac sophia cornouaille massy garenne marsan olonne dax drôme cambrésis pérouse brie ambérieu " +
  "exupéry haguenau moulineaux creil balzac dôme puteaux gonesse vénissieux gustave mons villenave tarbes intercom erasmus motte germain vilaine brieuc " +
  "erstein valette tulle léon sablons fougères meuse hainaut gers vincennes calmette valenciennes dupleix lozère royan pitié hilaire lys annemasse " +
  "briançon roger veil beaujolais diderot auray pontivy priest thonon grasse bayeux opale ascq sèvre tignes châtillon anthonio atlantiques auguste " +
  "bellevue béziers bezons bricy castelnau caux châteaubourg châtellerault concarneau evry forez fréjus gennevilliers gsbdd guébriant juvisy louise " +
  "madeleine malo marcel maréchal melun monts mourmelon oléron périgueux roussillon sevran soisy tarentaise verne viry vosges wattrelos biscarrosse " +
  "sèvres brive erdre beaune plessis foix omer aubin toul isle gervais elbeuf pontoise mamoudzou bourgoin bouc vincent gibert izadia choisy villers " +
  "julien grigny corrèze noyelles ouen ourcq savigny creusot cyr honoré estérel jallieu ernée nazaire shom argenteuil calmettes yvette argentré robert " +
  "armentières beaucaire chalon beaulieu vitré nicolas lisieux cernay olivet hères capitole dzaoudzi luberon partélios auxerre calvi perche bussy " +
  "macouria picot autrans poissy ponant pontarlier dizier bonneval quiberon mérignac mesnil agde wintzenheim meyzieu trappes dampierre barrois fleury " +
  "bonneuil leclerc valserhône antipolis antilles clamart montbéliard leu maubeuge levens agglopolys gradignan aytré guingamp vitrolles morlaix abbeville " +
  "hermitage autun valbonne rombas lunéville gérard baroeul maringouins vallauris mory chido vandœuvre chevreuse monnet avrillé vaulx velin oloron " +
  "genevois montataire maryse sisteron bernard yvetot vexin montélimar sextant seyne lormont garges montgeron villemomble bergerac contrexéville " +
  "montivilliers sénart centralesupélec montluçon sénat epinay gravelines capbreton capucins cholet juan prés eda liévin menton montrond ternois " +
  "beauvoisine occidentale lamballe chirac belleville athis maures gier ploemeur magny beaumont marmande mag gabriel dole dordogne marc larivot juine " +
  "bobigny dauphiné bihoué viroflay berthier marguerite bénesse rossi kawéni sarrebourg sartrouville courbevoie semblançay simone condé avre auxonne " +
  "suresnes lacq abondance auron laffitte aulnoye thouars colombier tropez clichy érables arcs valéry apt vanoise velay vendôme vertou lescar albertville " +
  "aignan goustranville goussainville guéret hague chevilly vives muret chatillon châteauroux châteaudun neuville gaillarde noailles cetex catherine " +
  "ondres joliot parthenay camille perray drancy madoux pierrefonds plagne poitou brignoles pontorson raphaël biot hendaye garnier heugas gambetta " +
  "honfleur huisne gaillon illberg gaillac fons ferté fernand evron joinville eugène josas journet ermitage labenne langevin léo ligny emile emeraude " +
  "loing edouard villiers luce lucé luizet afrique dinan mandé dauphine dares daoulas combani mées mesmin messanges mèze colombe cluny mitry monceau " +
  "mondor clément montaigu montceau montfort montgenèvre cilaos montrouge chassieu charentes châlons niortais cestas noyon cattenom castelsarrasin cassis " +
  "carpaye orcher caraïbes capatlantique canopia orthez oust ozoir canet parisis perrens pévèle peyrehorade pézenas philipe buisson bron plérin branly " +
  "bourbon bornand racan blaye george retz bigorre bicêtre berck benoît rostand rousseau béarn barthélemy saubusse sauveur schoelcher wissembourg balma " +
  "wurtemberg siest simon sipperec yon avray talence tancarville tercis tergnier theix theme auge tosse toussaint trégor trousseau arve ariane uriage " +
  "vaast valduc vals vauban angresse angoumé amboise verdon abeau verneuil alouettes vésinet albigny vidourle albâtre alain villepinte gosier glières " +
  "villette guiche gilles gif guyon hastingues bassens pau quimper lyonnaise parisienne"
).split(" ");

/** Mots courants des titres (relevés dans les avis bien écrits) : en minuscule quand un titre met Une Majuscule Partout. */
export const EVERYDAY_WORDS = (
  "abords accessoires accompagnement accueil achat achats acheminement actions adaptation administratif administratifs administration administrative " +
  "agence agents aide ainsi aire aires alimentaires alimentation amiable amiante analyse analyses ancien ancienne animation animaux annexes appareils " +
  "appel application applications appui aquatique arbres archives articles ascenseurs assainissement assistance assurance assurances atelier ateliers " +
  "attributaire attributaires audiovisuels audit automatiques automobile autonomie autres avant avec avenue bacs barrage base bassin bassins bennes " +
  "besoins biens blanchisserie bois boissons bornes boues briques bureau bureaux cadre cadres camion campus carburant carburants cartes centrale centre " +
  "centres chaleur chantier charge charges chaude chauffage chaufferie chimiques civil civile climatisation collecte collectif collectifs collective " +
  "collectives colonnes commande commandes communal communautaire communautaires communaux commune communes communication complexe compris compte comptes " +
  "conception concertation condition conditionnement conditions conduite confortement conseil consommables construction consultation contenants " +
  "conteneurs contrat contrats coordination corps corrective cour courant courants cours couverture cuisine culturel curage curative dangereux dans " +
  "demande destination deux diagnostic diagnostics diffus dispositif dispositifs disposition distributeurs distribution divers diverses documents domaine " +
  "domicile dommages droit dynamique eaux emballages emploi enfance enfants engins ensemble entre entreprises entretien environnement environnementale " +
  "espace espaces examens existant expertise exploitation exposition extension fabrication ferme flotte flux fonctionnement formation formations " +
  "fourniture fournitures frais froid garantie gardiennage gare gestion global globale groupe groupement groupes gymnase habitants handicap hors " +
  "hydrauliques immeuble immeubles immobilier immobiliers impression incendie individuelle individuelles individuels industriel information informatique " +
  "informatiques infructueux infrastructure infrastructures insertion inspection installation installations intellectuelles intercommunal intercommunaux " +
  "internet intervention interventions intrusion issus jeunes jeux jour juridique justice laboratoire lavage leur leurs liaison licences ligne lignes " +
  "linge livraison livres local locatifs location locaux logements logiciel logiciels logistique loisirs lots lutte maintenance maintien maison " +
  "manageriale manifestations marquage maternelle membres menuiseries mesure mesures mise missions mixte mobile mobiles mobilier mobiliers mode " +
  "modernisation modes modification modulaire modulaires montage moyens multitechnique municipal municipale municipaux national nationale naturels " +
  "nettoyage neuf neufs niveau normes nouveau nouvelle objet offres ordures organisation outil outils ouvrage ouvrages panneaux papier parc parcs parking " +
  "parkings partie parties passages passation patrimoine paysagers peinture permanente performance personnel personnels personnes petite petits phase " +
  "pilotage piscine place places plan plans plateforme plomb plomberie pluviales pluviaux pneumatiques poids points police pompes pont port portails " +
  "portant porte portes pose poste postes potable pour presse prestations production produits professionnelle professionnels programmation programme " +
  "projet projets protection public publicitaires publics publique publiques quartier raccordement rampe recharge recherche reconstruction relance " +
  "relatif relatifs relative relatives relevant remise remplacement renforcement renouvellement repas reprise requalification ressources restaurant " +
  "restaurants restauration restructuration risques route routes routier routiers salle salles sanitaire sanitaires sans scolaire scolaires secours " +
  "secteur service services signalisation site sites situation social sociale sociaux soins sols solution solutions sous sport sportif sportifs stade " +
  "stand station stationnement stations stockage structure structures suite suivi superieurs supervision support supports surface surfaces surveillance " +
  "technique techniques temporaire terrain terrains terrasses territoire territorial thermique thermiques titre titres toboggan toiture toitures " +
  "topographiques tous traitement traiteur transfert transformation transport transports travail travaux trois tunnel turbines type unique universitaire " +
  "urbain urbaine urbains urgences usage usine vacances valorisation vannes ventilation vers verticale verts vestiaires directeurs doux foraines pris syndicats vidange ville visuelle vitrerie " +
  "voie voies voirie voiries volontaire voyage voyageurs zone zones "
)
  .trim()
  .split(" ");
