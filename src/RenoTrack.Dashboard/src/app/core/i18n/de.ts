/**
 * Every visible string in the Dashboard, in German — the primary language (D72/D79).
 *
 * One module is where a wording change happens; text is never written inline in a template.
 *
 * **This is not Angular i18n.** No `$localize`, no message extraction, no catalogue, no second
 * build: `$localize` compiles one bundle per locale and cannot switch at runtime, which is exactly
 * what a `DE | EN` toggle in the header needs. A typed dictionary gives runtime switching, no new
 * dependency, *and* compile-time completeness — `en.ts` is annotated with the derived `Strings`
 * type, so a German key with no English translation fails the build.
 *
 * Note also what this file is **not** for: raw backend `ProblemDetails` `detail` text. Server
 * messages are English and phrased for an API caller, so the Dashboard maps a status code — or a
 * `ValidationException`'s field key — onto its own wording here instead of echoing the server's.
 */
export const DE = {
  app: {
    name: 'RenoTrack',
  },

  nav: {
    cockpit: 'Cockpit',
    leads: 'Anfragen',
    inspections: 'Besichtigungen',
    /** For the bar at the bottom of a phone, where a fifth of the width has to do. */
    inspectionsShort: 'Termine',
    angebote: 'Angebote',
    invoices: 'Rechnungen',
    projects: 'Projekte',
    catalog: 'Katalog',
    notifications: 'Benachrichtigungen',
    logout: 'Abmelden',
    mainNavigation: 'Hauptnavigation',
    skipToContent: 'Zum Inhalt springen',
    users: 'Benutzer',
    backup: 'Datensicherung',
    changePassword: 'Passwort ändern',
    more: 'Mehr',
    moreNavigation: 'Weitere Bereiche',
  },

  roles: {
    admin: 'Verwaltung',
    inspector: 'Bauleitung',
  },

  actions: {
    save: 'Speichern',
    cancel: 'Abbrechen',
    close: 'Schließen',
    retry: 'Erneut versuchen',
    reset: 'Zurücksetzen',
    refresh: 'Aktualisieren',
    open: 'Öffnen',
    login: 'Anmelden',
    showAll: 'Alle anzeigen',
    back: 'Zurück',
    create: 'Anlegen',
    confirm: 'Bestätigen',
    remove: 'Entfernen',
    edit: 'Bearbeiten',
    /** Überschrift der Aktionsspalte — nur für Screenreader, sichtbar bleibt sie leer. */
    actionsColumn: 'Aktionen',
    clearSearch: 'Suche löschen',
    loadMore: 'Mehr laden',
    search: 'Suchen',
    saveAnyway: 'Trotzdem speichern',
  },

  /** Aktionen auf Kontaktdaten — überall gleich, egal auf welchem Bildschirm sie auftauchen. */
  contact: {
    call: 'Anrufen',
    whatsApp: 'WhatsApp',
    email: 'E-Mail',
    route: 'Route',
  },

  states: {
    loading: 'Wird geladen …',
    emptyTitle: 'Keine Einträge',
    emptyBody: 'Für die aktuelle Auswahl gibt es nichts anzuzeigen.',
    errorTitle: 'Daten konnten nicht geladen werden',
    errorBody:
      'Bitte erneut versuchen. Besteht das Problem weiterhin, wenden Sie sich an die Administration.',
    noResultsTitle: 'Keine Treffer',
    noResultsBody: 'Passen Sie die Filter an, um mehr Ergebnisse zu sehen.',
  },

  /**
   * Fehlermeldungen nach HTTP-Status. **Niemals der `detail`-Text des Servers** — der ist englisch
   * und für einen API-Aufrufer formuliert, nicht für die Verwaltung eines Handwerksbetriebs.
   */
  errors: {
    validation: 'Die Eingabe ist unvollständig oder ungültig.',
    unauthenticated: 'Die Sitzung ist abgelaufen. Bitte erneut anmelden.',
    forbidden: 'Für diese Aktion fehlt Ihnen die Berechtigung.',
    notFound: 'Der Eintrag wurde nicht gefunden.',
    conflict:
      'Der Vorgang hat sich zwischenzeitlich geändert. Bitte die Seite neu laden und erneut versuchen.',
    gone: 'Dieser Link ist abgelaufen.',
    offline: 'Keine Verbindung zum Server. Bitte die Netzwerkverbindung prüfen.',
    server: 'Auf dem Server ist ein Fehler aufgetreten.',
    tooLarge: 'Die Datei ist zu groß.',
    rateLimited:
      'Zu viele Versuche in kurzer Zeit. Bitte einen Moment warten und erneut versuchen.',
    reference: 'Referenz für die Administration: {0}',
    conflicts: {
      LeadHasActiveAngebot: 'Für diese Anfrage gibt es bereits ein offenes Angebot.',
      LeadHasNoEmail: 'Der Kunde hat keine E-Mail-Adresse. Bitte zuerst in der Anfrage ergänzen.',
      LeadContactMissing:
        'Es fehlen Kontaktdaten des Kunden. Bitte zuerst Telefon und E-Mail in der Anfrage ergänzen.',
      AngebotAlreadyConverted: 'Zu diesem Angebot gibt es bereits ein Projekt.',
      ProjectNotReadyToComplete:
        'Es sind noch Rechnungen offen, oder das Projekt ist noch nicht vollständig abgerechnet.',
      ProjectCompleted: 'Das Projekt ist bereits abgeschlossen.',
      CustomerAddressMissing:
        'Die Rechnungsanschrift des Kunden fehlt. Bitte zuerst im Projekt ergänzen.',
      InvoiceDataIncomplete:
        'Der Rechnung fehlen Pflichtangaben. Bitte die Rechnung stornieren und vollständig neu anlegen.',
      AccountEmailInUse: 'Diese E-Mail-Adresse gehört bereits zu einem Benutzerkonto.',
      AccountHasOpenWork: 'Diesem Konto sind noch offene Vorgänge zugewiesen.',
      AccountInactive: 'Dieses Konto ist deaktiviert.',
      BackupNotConfigured: 'Auf diesem Rechner ist kein Sicherungsordner eingerichtet.',
      BackupRunning: 'Es läuft bereits eine Datensicherung. Bitte einen Moment warten.',
      EmailDisabled: 'Der E-Mail-Versand ist in dieser Installation ausgeschaltet.',
    },
  },

  login: {
    title: 'Anmelden',
    subtitle: 'Interner Bereich für Verwaltung und Bauleitung.',
    email: 'E-Mail',
    password: 'Passwort',
    submit: 'Anmelden',
    signingIn: 'Wird angemeldet …',
    failed:
      'Anmeldung fehlgeschlagen. Bitte E-Mail-Adresse und Passwort prüfen. Nach mehreren Fehlversuchen wird das Konto vorübergehend gesperrt.',
    emailRequired: 'Bitte eine gültige E-Mail-Adresse eingeben',
    passwordRequired: 'Bitte das Passwort eingeben',
    unavailable:
      'Der Server ist nicht erreichbar. Bitte die Verbindung prüfen und erneut versuchen.',
    signedOutElsewhere: 'Sie wurden in einem anderen Tab abgemeldet.',
  },

  /** Das Cockpit — die Führungsansicht nach der Anmeldung. */
  cockpit: {
    greetingMorning: 'Guten Morgen',
    greetingDay: 'Guten Tag',
    greetingEvening: 'Guten Abend',
    subtitleAdmin: 'Die Lage des Betriebs auf einen Blick.',
    subtitleInspector: 'Ihre Baustellen, Termine und Angebote.',
    updatedAt: 'Stand',

    kpi: {
      revenue: 'Bezahlt {0}',
      revenueHint: 'Tatsächlich eingegangene Zahlungen.',
      openQuotes: 'Angebotsvolumen offen',
      openQuotesHint: 'Beim Kunden, Entscheidung steht aus.',
      outstanding: 'Offene Forderungen',
      outstandingHint: 'Gestellt und noch nicht bezahlt.',
      overdue: 'Überfällig',
      overdueHint: 'Zahlungsziel überschritten.',
      projects: 'Aktive Projekte',
      projectsHint: 'Baustellen in Ausführung.',
      today: 'Termine heute',
      todayHint: 'Ihre Vor-Ort-Termine.',
      quotesToWrite: 'Angebote zu erstellen',
      quotesToWriteHint: 'Besichtigung erledigt, Angebot fehlt noch.',
      week: 'Termine in 7 Tagen',
      weekHint: 'Offene Besichtigungen ab heute.',
      drafts: 'Angefangene Angebote',
      draftsHint: 'Entwürfe, noch nicht eingereicht.',
    },


    funnel: {
      heading: 'Vom Kontakt zum Auftrag',
      subheading: 'Wie viele Anfragen gerade in jeder Stufe stehen.',
      /**
       * Nennt ausdrücklich die Bezugsgröße: „50 % von Neue Anfragen“ statt nur „50 %“.
       * Die Zahl vergleicht den aktuellen Bestand dieser Stufe mit dem der vorherigen — es ist
       * keine Quote über den Zeitverlauf, und ohne den Bezug wird sie genau so missverstanden.
       */
      stages: {
        New: 'Neue Anfragen',
        InspectionScheduled: 'Besichtigung geplant',
        InspectionDone: 'Besichtigung erledigt',
        AngebotInProgress: 'Angebot in Arbeit',
        AngebotSent: 'Beim Kunden',
        Won: 'Gewonnen',
      },
      conversion: 'Abschlussquote {0} % — {1} von {2} entschiedenen Anfragen gewonnen.',
    },

    decisions: {
      heading: 'Was jetzt ansteht',
      subheading: 'Nach Dringlichkeit. Jeder Eintrag führt direkt zur Arbeit.',
      nothing: 'Nichts Dringendes',
      nothingBody: 'Aktuell wartet kein Vorgang auf Ihre Entscheidung.',
      awaitingProject: 'Angenommen – Projekt anlegen',
      awaitingProjectHint: 'Kunde hat zugesagt, Projekt fehlt noch',
      quotesToApprove: 'Angebote zur Freigabe',
      quotesToApproveHint: 'Warten auf die Verwaltung',
      invoicesOverdue: 'Rechnungen überfällig',
      invoicesOverdueHint: 'Zahlungsziel überschritten',
      awaitingCustomer: 'Kunden ohne Rückmeldung',
      awaitingCustomerHint: 'Angebot versendet, keine Entscheidung',
      leadsToSchedule: 'Besichtigung planen',
      leadsToScheduleHint: 'Neue Anfragen ohne Termin',
      quotesToWrite: 'Angebote zu erstellen',
      quotesToWriteHint: 'Besichtigung erledigt, Angebot fehlt noch',
      quotesChangesRequested: 'Angebote überarbeiten',
      quotesChangesRequestedHint: 'Die Verwaltung hat Änderungen angefordert',
      inspectionsToday: 'Besichtigungen heute',
      inspectionsTodayHint: 'Vor-Ort-Termine im Tagesplan',
      visitsOverdue: 'Besichtigungen überfällig',
      visitsOverdueHint: 'Termin vorbei, nicht als erledigt markiert',
      followUp: 'Bei Kunden nachfassen',
      followUpHint: 'Angebot seit mindestens {0} Tagen ohne Antwort',
      draftsToFinish: 'Entwürfe fertigstellen',
      draftsToFinishHint: 'Angefangen, noch nicht eingereicht',
      mailsFailed: 'E-Mails nicht gesendet',
      mailsFailedHint: 'Prüfen und erneut senden',
      backupOverdue: 'Datensicherung überfällig',
      backupOverdueHint: 'Die letzte Sicherung ist zu alt',
      backupUnknown: 'Der Stand der Datensicherung konnte nicht geprüft werden.',
    },

    schedule: {
      heading: 'Tagesplan',
      subheading: 'Heute und morgen vor Ort.',
      today: 'Heute',
      tomorrow: 'Morgen',
      empty: 'Keine Termine',
      done: 'erledigt',
    },

    projects: {
      heading: 'Laufende Projekte',
      subheading: 'Auftragswert und Status der aktiven Baustellen.',
      empty: 'Keine aktiven Projekte.',
    },
    overview: 'Kennzahlen',
  },

  leads: {
    title: 'Anfragen',
    subtitleAdmin: 'Alle Anfragen im Überblick.',
    subtitleInspector: 'Ihre zugewiesenen Anfragen.',
    count: 'Anfragen',
    readOnlyHint:
      'Der Status wird nicht hier geändert, sondern durch die jeweilige Aktion im Ablauf.',
    columns: {
      customer: 'Kunde',
      contact: 'Kontakt',
      source: 'Quelle',
      status: 'Status',
      inspector: 'Bauleitung',
      visit: 'Besichtigung',
      created: 'Eingegangen',
    },
    unassigned: 'Nicht zugewiesen',
    noVisit: 'Nicht geplant',
    visitDone: 'erledigt',
    contactMissing: 'Kontaktdaten fehlen',
    newLead: 'Neue Anfrage',
    view: 'Ansicht',
    viewBoard: 'Board',
    viewList: 'Liste',
    boardColumnEmpty: 'Keine Anfragen',
    waitingPrefix: 'Seit',
    waitingSuffix: 'Tagen ohne Termin',
    search: 'Name, Telefon, E-Mail oder Adresse suchen',
    visitsUnavailable: 'Termin nicht verfügbar',
    boardColumnFailed: 'Konnte nicht geladen werden.',
    boardMore: 'Mehr laden ({0} von {1})',
  },

  /** Das Formular für manuelle Anlage (FR-2.1) und für die Korrektur der Kontaktdaten. */
  leadForm: {
    createTitle: 'Neue Anfrage anlegen',
    createHint:
      'Für Anfragen per Telefon, E-Mail oder Kleinanzeigen. Telefon und E-Mail können später ergänzt werden. Anfragen über das Kontaktformular der Website werden automatisch angelegt.',
    editTitle: 'Kontaktdaten korrigieren',
    editHint:
      'Nur die Kontaktdaten werden geändert. Status, Zuweisung und Notizen bleiben unverändert.',
    name: 'Name',
    phone: 'Telefon',
    email: 'E-Mail',
    address: 'Adresse',
    notes: 'Notizen',
    source: 'Quelle',
    optional: 'optional',
    invalidEmail: 'Bitte eine gültige E-Mail-Adresse eingeben.',
    created: 'Anfrage wurde angelegt.',
    updated: 'Kontaktdaten wurden aktualisiert.',
  },

  angebote: {
    title: 'Angebote',
    subtitle: 'Alle Angebote, ihr Status und ihr Wert.',
    count: 'Angebote',
    columns: {
      number: 'Nummer',
      customer: 'Kunde',
      status: 'Status',
      net: 'Netto',
      gross: 'Brutto',
      created: 'Erstellt',
      sent: 'Versendet',
    },
    totalValue: 'Summe (Brutto)',
    status: {
      Draft: 'Entwurf',
      InReview: 'In Prüfung',
      ChangesRequested: 'Änderungen erbeten',
      ApprovedInternally: 'Intern freigegeben',
      Sent: 'Versendet',
      CustomerApproved: 'Angenommen',
      CustomerRejected: 'Abgelehnt',
      Superseded: 'Ersetzt',
    },
    search: 'Angebotsnummer oder Kunde suchen',
    filterFollowUp: 'Nachfassen',
    filterAwaitingProject: 'Zusage ohne Projekt',
    waiting: 'seit {0} Tagen ohne Antwort',
  },

  /** Das Angebotsdokument — Wireframes D1 (Erstellung) und D3 (Prüfung). */
  angebotDetail: {
    downloadPdf: 'PDF herunterladen',
    downloadPdfDraftHint: 'Noch nicht freigegeben – das PDF trägt den Vermerk „Entwurf“.',
    downloadPdfFailed: 'Das PDF konnte nicht erstellt werden.',
    progress: 'Fortschritt',
    steps: {
      draft: 'Entwurf',
      review: 'Prüfung',
      approved: 'Freigegeben',
      sent: 'Beim Kunden',
      decision: 'Entscheidung',
    },
    backToList: 'Zurück zur Angebotsübersicht',
    documentLabel: 'Angebot',
    createdOn: 'erstellt am',
    grossTotal: 'Gesamtsumme (brutto)',
    netTotal: 'Nettobetrag',
    summary: 'Zusammenstellung',
    vatLine: 'zzgl. {0} % MwSt',
    positions: 'Positionen',
    positionsHint: 'Abschnitte und Leistungen dieses Angebots.',
    customerRejectedTitle: 'Der Kunde hat dieses Angebot abgelehnt',
    customerRejectionReason: 'Begründung des Kunden',
    position: 'Pos.',
    subtotal: 'Zwischensumme',
    emptyTitle: 'Noch keine Positionen',
    emptyBody: 'Legen Sie einen Abschnitt an und fügen Sie darin Leistungen hinzu.',
    emptyBodyRead: 'Für dieses Angebot wurden noch keine Positionen erfasst.',
    sectionEmpty: 'Dieser Abschnitt enthält noch keine Leistungen.',

    addSection: 'Abschnitt hinzufügen',
    addSectionHint: 'Abschnitte gliedern das Angebot, z. B. „Baustelleneinrichtung“.',
    sectionTitle: 'Bezeichnung',
    removeSection: 'Abschnitt entfernen',
    addItem: 'Leistung hinzufügen',
    addItemHint: 'Aus dem Katalog übernehmen oder frei erfassen.',
    specification: 'Beschreibung',
    fromCatalog: 'aus Katalog',
    fromCatalogAction: 'Aus Katalog wählen',
    linkedToCatalog: 'Mit Katalogeintrag verknüpft',
    makeCustom: 'Verknüpfung lösen',
    customItemHint: 'Freie Position — Bezeichnung und Einheit werden hier erfasst.',
    customUnit: 'Eigene Einheit',
    standardUnit: 'Standardeinheit',
    saveToCatalog: 'In Katalog übernehmen',
    required: 'Pflichtfeld',

    columns: {
      description: 'Leistung',
      quantity: 'Menge',
      unit: 'Einheit',
      unitPrice: 'Einzelpreis',
      vat: 'MwSt',
      lineTotal: 'Gesamt',
      actions: 'Aktionen',
    },

    submitForReview: 'Zur Prüfung einreichen',
    requestChanges: 'Änderungen anfordern',
    requestChangesHint:
      'Die Bauleitung erhält Ihren Kommentar und kann das Angebot danach wieder bearbeiten.',
    comment: 'Kommentar',
    approve: 'Freigeben',
    send: 'An Kunden senden',
    convert: 'In Projekt umwandeln',

    reviewHistory: 'Prüfverlauf',
    reviewHistoryHint: 'Alle Rückmeldungen der Verwaltung zu diesem Angebot.',
    noComments: 'Noch keine Rückmeldungen.',
    byAdmin: 'Verwaltung',

    editItem: 'Position bearbeiten',
    editItemHint:
      'Die Änderungen gelten nur für dieses Angebot. Ein Katalogeintrag, der aus dieser Position entstanden ist, bleibt unverändert.',
    itemUpdated: 'Position wurde aktualisiert.',
    inCatalog: 'Im Katalog',

    changesRequestedTitle: 'Die Verwaltung hat Änderungen angefordert',
    changesRequestedBody:
      'Bitte prüfen Sie die Anmerkung und passen Sie das Angebot an. Anschließend reichen Sie es erneut zur Prüfung ein — auch dann, wenn Sie keine Änderung für nötig halten.',
    latestComment: 'Aktuelle Anmerkung',

    awaitingRework:
      'Die Verwaltung hat Änderungen angefordert. Sobald Sie das Angebot bearbeiten, gilt es wieder als Entwurf und kann erneut eingereicht werden.',
    inReviewHint: 'Dieses Angebot liegt zur Prüfung bei der Verwaltung.',

    sectionAdded: 'Abschnitt hinzugefügt.',
    sectionRemoved: 'Abschnitt entfernt.',
    itemAdded: 'Leistung hinzugefügt.',
    itemRemoved: 'Leistung entfernt.',
    savedToCatalog: 'Position wurde in den Katalog übernommen.',
    submitted: 'Angebot zur Prüfung eingereicht.',
    approved: 'Angebot freigegeben.',
    sent: 'Angebot wurde an den Kunden gesendet.',
    resend: 'Link erneut senden',
    resent: 'Ein neuer Link wurde an den Kunden gesendet. Der bisherige Link ist jetzt ungültig.',
    changesRequested: 'Änderungen wurden angefordert.',
    converted: 'Projekt wurde angelegt.',
    markSent: 'Als versendet markieren',
    sendNeedsEmail:
      'Für diese Anfrage ist keine E-Mail-Adresse hinterlegt. Bitte dort ergänzen oder das PDF selbst schicken und „Als versendet markieren“ nutzen.',
    convertNeedsContact:
      'Telefon und E-Mail des Kunden fehlen noch. Bitte zuerst in der Anfrage ergänzen, dann in ein Projekt umwandeln.',
    markedSent: 'Das Angebot ist als versendet markiert.',
    revise: 'Angebot überarbeiten',
    revised: 'Die Überarbeitung ist angelegt. Ändern Sie die Positionen und reichen Sie sie zur Prüfung ein.',
    replaces: 'Ersetzt',
    replacedBy: 'Ersetzt durch',
    customerApproved: 'Kunde hat zugesagt',
    customerRejected: 'Kunde hat abgelehnt',
    decisionRecorded: 'Die Entscheidung des Kunden wurde gespeichert.',
    rejectTitle: 'Absage des Kunden speichern?',
    rejectHint:
      'Das Angebot wird als abgelehnt gespeichert. Das kann nicht rückgängig gemacht werden.',
    rejectReason: 'Begründung des Kunden (optional)',

    returnForCorrection: 'Zur Korrektur zurückholen',
    returnedForCorrection:
      'Das Angebot ist wieder ein Entwurf. Nach der Korrektur bitte erneut einreichen und freigeben.',
    conflictReloaded:
      'Das Angebot wurde inzwischen geändert oder ist nicht mehr bearbeitbar. Die aktuelle Fassung wurde neu geladen — bitte prüfen und erneut versuchen.',
    authorFallback: 'der zuständigen Bauleitung',

    duplicate: 'Als Vorlage verwenden',
    duplicateTitle: 'Angebot für eine andere Anfrage übernehmen',
    duplicateHint:
      'Es entsteht ein neuer Entwurf mit denselben Abschnitten und Leistungen. Das ursprüngliche Angebot bleibt unverändert.',
    duplicateTarget: 'Ziel-Anfrage',
    duplicateTargetHint:
      'Es werden Ihre eigenen Anfragen angezeigt. Hat eine Anfrage bereits ein laufendes Angebot, wird die Übernahme abgelehnt.',
    noDuplicateTargets: 'Ihnen ist derzeit keine weitere Anfrage zugewiesen.',
    duplicated: 'Neuer Entwurf wurde aus diesem Angebot erstellt.',

    confirm: {
      submitTitle: 'Angebot einreichen?',
      submitBody:
        'Das Angebot geht zur Prüfung an die Verwaltung und kann bis zur Rückmeldung nicht mehr bearbeitet werden.',
      submitByAdminBody:
        'Das Angebot von {0} geht zur Prüfung und kann bis zur Freigabe oder Rückgabe nicht mehr bearbeitet werden. Es wird keine Benachrichtigung versendet.',
      returnForCorrectionTitle: 'Zur Korrektur zurückholen?',
      returnForCorrectionBody:
        'Das Angebot von {0} wird wieder zum Entwurf, damit Sie es selbst korrigieren können. Anschließend muss es erneut eingereicht und freigegeben werden. Es wird kein Kommentar gespeichert und keine E-Mail versendet.',
      approveTitle: 'Angebot freigeben?',
      approveBody: 'Nach der Freigabe kann das Angebot an den Kunden gesendet werden.',
      sendTitle: 'Angebot an Kunden senden?',
      sendBody:
        'Der Kunde erhält eine E-Mail mit einem persönlichen Link zur Zusage oder Absage. Dieser Schritt kann nicht rückgängig gemacht werden.',
      resendTitle: 'Link erneut senden?',
      resendBody:
        'Der Kunde erhält eine neue E-Mail mit einem neuen Link. Der bisherige Link wird dabei ungültig — falls der Kunde ihn noch geöffnet hat, funktioniert er nicht mehr.',
      convertTitle: 'Projekt anlegen?',
      convertBody:
        'Aus dem angenommenen Angebot wird ein Projekt mit dem vereinbarten Auftragswert erstellt.',
      reviseTitle: 'Angebot überarbeiten?',
      reviseBody:
        'Es entsteht ein neues Angebot mit neuer Nummer und denselben Positionen, das Sie ändern können. Dieses Angebot bleibt unverändert gespeichert und wird als „Ersetzt“ markiert; der Link des Kunden funktioniert nicht mehr.',
      markSentTitle: 'Als versendet markieren?',
      markSentBody:
        'Für Angebote, die Sie selbst als PDF verschickt haben, z. B. aus dem Firmenpostfach. RenoTrack sendet keine E-Mail. Die Zusage oder Absage des Kunden tragen Sie danach selbst ein.',
      customerApprovedTitle: 'Zusage des Kunden speichern?',
      customerApprovedBody:
        'Das Angebot wird als angenommen gespeichert. Danach können Sie daraus ein Projekt anlegen. Das kann nicht rückgängig gemacht werden.',
    },
    sentOn: 'gesendet am',
    toProject: 'Zum Projekt',
    renameSection: 'Umbenennen',
    moveUp: 'Abschnitt nach oben',
    moveDown: 'Abschnitt nach unten',
    sectionUpdated: 'Abschnitt gespeichert.',
    sectionMoved: 'Abschnitt verschoben.',
    removeSectionTitle: 'Abschnitt entfernen?',
    removeSectionBody:
      '„{0}“ enthält {1} Leistung(en) im Wert von {2} netto. Alles darin wird entfernt und kann nicht wiederhergestellt werden.',
    removeItemTitle: 'Leistung entfernen?',
    removeItemBody:
      '„{0}“ ({1} netto) wird aus dem Angebot entfernt und kann nicht wiederhergestellt werden.',
    quantityInvalid: 'Bitte eine Menge ab 0,01 mit höchstens zwei Nachkommastellen eingeben.',
    priceInvalid: 'Bitte einen Preis ab 0 € mit höchstens zwei Nachkommastellen eingeben.',
    linkedHint:
      'Bezeichnung, Beschreibung und Einheit kommen aus dem Katalog. Zum Ändern die Verknüpfung lösen.',
    duplicateSearch: 'Anfrage suchen',
  },

  /** Der Katalog-Auswahldialog (Wireframe D2). */
  catalog: {
    pickerTitle: 'Katalog durchsuchen',
    pickerHint: 'Bezeichnung, Einheit und Beschreibung werden aus dem Katalogeintrag übernommen.',
    search: 'Bezeichnung oder Beschreibung suchen',
    searchPrompt: 'Geben Sie einen Suchbegriff ein.',
    noResults: 'Keine passenden Katalogeinträge gefunden.',

    // Die Katalogverwaltung (Wireframe F1). Beide Rollen lesen, nur die Verwaltung pflegt.
    title: 'Katalog',
    subtitle: 'Die gemeinsame Leistungsbibliothek für alle Angebote.',
    count: 'Einträge',
    columns: {
      title: 'Bezeichnung',
      specification: 'Beschreibung',
      unit: 'Einheit',
      price: 'Einzelpreis',
      created: 'Angelegt',
    },
    newItem: 'Neuer Eintrag',
    createTitle: 'Katalogeintrag anlegen',
    editTitle: 'Katalogeintrag bearbeiten',
    itemTitle: 'Bezeichnung',
    specification: 'Beschreibung',
    unit: 'Einheit',
    price: 'Einzelpreis (netto)',
    retire: 'Ausmustern',
    retireTitle: 'Katalogeintrag ausmustern?',
    retireBody:
      'Der Eintrag verschwindet aus der Suche und aus dieser Liste. Er wird nicht gelöscht: bestehende Angebote behalten ihre Verknüpfung, und der Eintrag bleibt als direkte Referenz gültig.',
    itemCreated: 'Katalogeintrag wurde angelegt.',
    itemUpdated: 'Katalogeintrag wurde aktualisiert.',
    itemRetired: 'Katalogeintrag wurde ausgemustert.',
    editHint:
      'Änderungen gelten nur für neue Angebote. Bereits erstellte Angebotspositionen bleiben unverändert.',
    readOnlyHint: 'Der Katalog wird von der Verwaltung gepflegt.',
    contributeHint:
      'Eigene Positionen übernehmen Sie direkt aus einem Angebot in den Katalog.',
    useCustomUnit: 'Eigene Einheit eingeben',
    useStandardUnit: 'Standardeinheit wählen',
  },

  /** Die Lead-Detailseite (Wireframe C1) mit den beiden Aktionen, die den Vorgang bewegen. */
  leadDetail: {
    backToPipeline: 'Zurück zur Übersicht',
    label: 'Anfrage',
    contact: 'Kontakt',
    phone: 'Telefon',
    email: 'E-Mail',
    address: 'Adresse',
    inspector: 'Bauleitung',
    notes: 'Notizen',
    scheduleInspection: 'Besichtigung planen',
    scheduleHint:
      'Der gewählten Bauleitung wird die Anfrage gleichzeitig zugewiesen.',
    dateTime: 'Termin',
    chooseInspector: 'Bitte auswählen',
    createAngebot: 'Angebot erstellen',
    angebote: 'Angebote zu dieser Anfrage',
    angeboteHint: 'Alle Angebote, die für diese Anfrage erstellt wurden.',
    noAngebote: 'Für diese Anfrage wurde noch kein Angebot erstellt.',
    scheduled: 'Besichtigung wurde geplant.',
    angebotCreated: 'Angebotsentwurf wurde angelegt.',

    editContact: 'Kontaktdaten bearbeiten',
    addNotes: 'Notiz hinzufügen',
    editNotes: 'Notizen bearbeiten',
    notesHint: 'Der bisherige Text wird ersetzt und nicht aufbewahrt. Der Verlauf nennt nur, wer ihn geändert hat.',
    notesSaved: 'Notizen wurden gespeichert.',
    assignInspector: 'Bauleitung zuweisen',
    changeInspector: 'Bauleitung ändern',
    assignTitle: 'Bauleitung zuweisen',
    assignHint:
      'Die zugewiesene Bauleitung sieht diese Anfrage in ihrer eigenen Übersicht. Der Status der Anfrage ändert sich dadurch nicht.',
    assigned: 'Bauleitung wurde zugewiesen.',

    disqualify: 'Anfrage nicht weiterverfolgen',
    disqualifyTitle: 'Anfrage nicht weiterverfolgen?',
    disqualifyBody:
      'Das kann nicht rückgängig gemacht werden. Die Anfrage bleibt gespeichert und ist über den Filter „Nicht weiterverfolgt“ auffindbar.',
    disqualifyVisitWarning:
      'Für diese Anfrage ist eine Besichtigung geplant. Sie verschwindet aus dem Terminplan, und niemand wird automatisch benachrichtigt. Bitte informieren Sie den Kunden und die Bauleitung selbst.',
    disqualifyReason: 'Grund',
    disqualified: 'Die Anfrage wird nicht weiterverfolgt.',
    disqualifiedBanner: 'Diese Anfrage wird nicht weiterverfolgt.',
    conflictReloaded:
      'Die Anfrage wurde inzwischen geändert. Der aktuelle Stand wurde neu geladen — bitte prüfen und bei Bedarf erneut versuchen.',
    visits: 'Besichtigungen',
    noVisits: 'Für diese Anfrage gibt es noch keine Besichtigung.',
    projects: 'Projekt',
    noProjects: 'Das Angebot ist angenommen, das Projekt wurde noch nicht angelegt.',
    partFailed: 'Dieser Teil konnte nicht geladen werden. Bitte laden Sie die Seite neu.',
    dateInPast: 'Dieser Termin liegt in der Vergangenheit. Bitte prüfen, oder erneut speichern.',
  },

  /** Die Vor-Ort-Ansicht (Wireframe C3) — der einzige bewusst mobil-zuerst gebaute Bildschirm. */
  /** Das Notizbuch eines Kunden: vor Ort frei schreiben und fotografieren, später ausarbeiten (D157). */
  notebook: {
    label: 'Notizbuch',
    open: 'Notizbuch öffnen',
    view: 'Notizbuch ansehen',
    backToLead: 'Zurück zur Anfrage',
    notes: 'Notizen',
    placeholder: 'Einfach drauflosschreiben: Maße, Wünsche, Besonderheiten …',
    savesItself: 'Wird automatisch gespeichert.',
    saving: 'Wird gespeichert …',
    saved: 'Gespeichert',
    offline: 'Keine Verbindung. Der Text ist auf diesem Gerät gesichert und wird automatisch nachgesendet.',
    refused: 'Nicht gespeichert.',
    conflict: 'Bitte entscheiden, welcher Text gilt.',
    conflictBody:
      'Diese Notizen wurden inzwischen an anderer Stelle geändert, zum Beispiel auf einem zweiten Gerät. Dort steht jetzt:',
    takeTheirs: 'Diesen Text übernehmen',
    keepMine: 'Meinen Text behalten',
    remaining: 'Noch {0} Zeichen.',
    photosHint: 'Jedes Foto wird sofort hochgeladen. Zum Vergrößern antippen.',
    photoRemoved: 'Foto wurde entfernt.',
    removeTitle: 'Foto entfernen?',
    removeBody:
      'Das Foto wird endgültig aus dem Notizbuch gelöscht. In eine Besichtigung übernommene Fotos bleiben dort erhalten.',
    empty: 'In diesem Notizbuch steht noch nichts.',
    writeUp: 'Vor Ort etwas notiert oder fotografiert? Text und Fotos lassen sich hier übernehmen.',
    takeOver: 'Aus dem Notizbuch übernehmen',
    takeOverHint: 'Der Text kommt in die Notizen der Besichtigung und kann dort überarbeitet werden. Fotos werden kopiert.',
    takeText: 'Text in die Notizen übernehmen',
    textTaken: 'Text eingefügt. Bitte prüfen und speichern.',
    textTooLong: 'Der Text passt nicht mehr in die Notizen (höchstens {0} Zeichen).',
    choosePhoto: 'Foto {0} auswählen',
    chooseAll: 'Alle Fotos auswählen',
    chooseNone: 'Auswahl aufheben',
    takePhotos: 'Fotos übernehmen ({0})',
    photosTaken: 'Übernommene Fotos: {0}.',
  },

  inspectionDetail: {
    backToSchedule: 'Zurück zum Terminplan',
    label: 'Besichtigung',
    onSite: 'Vor Ort',
    openLead: 'Anfrage öffnen',
    photosHint: 'Aufnahmen dokumentieren den Zustand vor Beginn der Arbeiten. Zum Vergrößern antippen.',
    gallery: {
      none: 'Noch keine Fotos.',
      loadFailed: 'Die Fotos konnten nicht geladen werden.',
      open: 'Foto {0} öffnen',
      position: '{0} von {1}',
      previous: 'Vorheriges Foto',
      next: 'Nächstes Foto',
      remove: 'Foto {0} entfernen',
      close: 'Schließen',
      viewer: 'Fotoansicht',
    },
    addPhoto: 'Foto hochladen',
    markComplete: 'Besichtigung abschließen',
    confirmTitle: 'Besichtigung abschließen?',
    confirmBody:
      'Danach können weder Fotos noch Notizen ergänzt werden. Die Anfrage ist anschließend bereit für ein Angebot.',
    completedHint:
      'Diese Besichtigung ist abgeschlossen und kann nicht mehr verändert werden.',
    notesSaved: 'Notizen wurden gespeichert.',
    completed: 'Besichtigung wurde abgeschlossen.',

    choosePhotos: 'Fotos auswählen',
    takePhoto: 'Foto aufnehmen',
    photosSelected: 'Ausgewählte Fotos: {0}',
    uploading: 'Wird hochgeladen … {0} von {1}',
    photosUploaded: 'Hochgeladene Fotos: {0}.',
    photosFailed: 'Nicht hochgeladen: {0}.',
    reopen: 'Besichtigung wieder öffnen',
    reopenTitle: 'Besichtigung wieder öffnen?',
    reopenBody:
      'Die Besichtigung wird wieder bearbeitbar, damit Notizen und Fotos korrigiert werden können. Der Vorgang wird protokolliert. Die Anfrage bleibt auf „Besichtigung erledigt“ — der Termin hat stattgefunden.',
    reopened: 'Besichtigung wurde wieder geöffnet.',

    reassign: 'Bauleitung ändern',
    reassignTitle: 'Besichtigung übertragen',
    reassignHint:
      'Die Anfrage wird derselben Bauleitung zugewiesen. Nach dem Abschluss ist eine Übertragung nicht mehr möglich.',
    reassigned: 'Besichtigung wurde übertragen.',

    reschedule: 'Termin verschieben',
    rescheduleHint:
      'RenoTrack benachrichtigt niemanden automatisch. Bitte informieren Sie den Kunden und die Bauleitung selbst.',
    rescheduleUnchanged: 'Bitte einen anderen Termin wählen.',
    rescheduled: 'Termin wurde verschoben.',
    conflictReloaded:
      'Die Besichtigung wurde inzwischen geändert. Der aktuelle Stand wurde neu geladen — bitte prüfen und bei Bedarf erneut versuchen.',

    leadDisqualifiedHint:
      'Die zugehörige Anfrage wird nicht weiterverfolgt. Diese Besichtigung kann nicht mehr bearbeitet werden.',
    draftRestored: 'Ihre nicht gespeicherten Notizen wurden wiederhergestellt.',
    notesUnsaved: 'Noch nicht gespeichert.',
    photoFormat: 'Erlaubt sind Bilder im Format JPEG, PNG oder WebP bis 15 MB.',
    caption: 'Bildunterschrift (optional)',
    captionFor: 'Bildunterschrift für Foto {0}',
    unsentPhotos:
      'Es sind noch Fotos ausgewählt, die nicht hochgeladen wurden. Nach dem Abschluss geht das nicht mehr. Bitte zuerst hochladen oder entfernen.',
  },

  /** Die Projekt-Detailseite mit dem Rechnungsablauf (Wireframes E1–E3). */
  projectDetail: {
    backToList: 'Zurück zur Projektübersicht',
    label: 'Projekt',
    fromAngebot: 'aus Angebot',
    originatingLead: 'Anfrage öffnen',
    agreed: 'Auftragswert',
    invoiced: 'Bereits berechnet',
    remaining: 'Offen zu berechnen',
    overInvoiced:
      'Es wurde mehr berechnet als vereinbart. Das ist zulässig, sollte aber geprüft werden.',

    invoices: 'Rechnungen',
    invoicesHint: 'Alle Rechnungen dieses Projekts, einschließlich stornierter.',
    noInvoices: 'Für dieses Projekt wurde noch keine Rechnung gestellt.',
    addInvoice: 'Rechnung anlegen',
    addInvoiceHint:
      'Der Betrag wird anhand der Mehrwertsteuersätze des Angebots automatisch aufgeteilt.',
    grossAmount: 'Betrag (brutto)',
    dueDate: 'Fällig am',
    description: 'Leistungsbeschreibung',
    descriptionHint: 'Steht so auf der Rechnung.',
    descriptionTooLong: 'Die Beschreibung ist zu lang.',
    servicePeriod: 'Leistungszeitraum',
    servicePeriodHint: 'Optional. Für einen einzelnen Leistungstag nur „Von“ ausfüllen.',
    servicePeriodStart: 'Von',
    servicePeriodEnd: 'Bis',
    servicePeriodEndWithoutStart: 'Bitte zuerst den Beginn angeben.',
    servicePeriodEndBeforeStart: 'Das Ende liegt vor dem Beginn.',

    send: 'Senden',
    sendInvoiceTitle: 'Rechnung an Kunden senden?',
    sendInvoiceBody:
      'Die Rechnung wird als PDF erstellt und archiviert. Der Kunde erhält eine E-Mail mit dem PDF im Anhang und einem persönlichen Link zur Rechnung. Die versendete Rechnung kann danach nicht mehr geändert werden.',
    // Phase 14 Slice 3a (D113) — the archived invoice PDF.
    sendRefused:
      'Die Rechnung konnte nicht versendet werden. Bitte prüfen Sie, ob eine Rechnungsanschrift hinterlegt ist und die Rechnung noch nicht versendet wurde.',
    downloadPdf: 'PDF',
    downloadPdfLabel: 'PDF herunterladen: Rechnung',
    documentDownloadFailed: 'Das Rechnungsdokument konnte nicht geladen werden.',
    previewPdf: 'Vorschau (PDF)',
    previewPdfLabel: 'Vorschau als PDF (Entwurf): Rechnung',
    previewRefused:
      'Die Vorschau konnte nicht erstellt werden. Bitte prüfen Sie, ob eine Rechnungsanschrift und eine Leistungsbeschreibung hinterlegt sind.',
    markPaid: 'Als bezahlt buchen',
    markPaidHint: 'Es wird immer der volle Rechnungsbetrag gebucht.',
    paidAt: 'Zahlungseingang am',
    method: 'Zahlungsart',
    void: 'Stornieren',
    voidTitle: 'Rechnung stornieren?',
    voidHint:
      'Die Rechnung bleibt mit ihrer Nummer erhalten und wird als storniert gekennzeichnet.',
    voidReason: 'Grund',

    completeProject: 'Projekt abschließen',
    completed: 'Projekt wurde abgeschlossen.',
    overrideTitle: 'Projekt trotz offener Beträge abschließen?',
    overrideBody:
      'Es gibt noch offene oder gar keine Rechnungen, oder ein Teil der Auftragssumme ist noch nicht berechnet. Der Abschluss ist mit Begründung dennoch möglich; die Begründung wird protokolliert.',
    overrideReason: 'Begründung',
    completeAnyway: 'Trotzdem abschließen',

    invoiceCreated: 'Rechnung wurde angelegt.',
    invoiceSent: 'Rechnung wurde an den Kunden gesendet.',
    invoicePaid: 'Zahlung wurde gebucht.',
    invoiceVoided: 'Rechnung wurde storniert.',

    // Phase 14 Slice 2b (D112) — the customer's billing address, Admin only.
    billingAddress: 'Rechnungsanschrift',
    billingAddressHint:
      'Wird auf Rechnungen an diesen Kunden gedruckt. Änderungen an der ursprünglichen Anfrage werden hier nicht übernommen.',
    noBillingAddress: 'Keine Anschrift hinterlegt.',
    billingAddressLoadFailed: 'Die Rechnungsanschrift konnte nicht geladen werden.',
    editBillingAddress: 'Anschrift bearbeiten',
    addBillingAddress: 'Anschrift hinterlegen',
    billingAddressDialogHint: 'Zeilenumbrüche werden so übernommen, wie sie hier stehen.',
    billingAddressTooLong: 'Die Anschrift ist zu lang.',
    billingAddressSaved: 'Rechnungsanschrift wurde gespeichert.',

    putOnHold: 'Projekt pausieren',
    holdTitle: 'Projekt pausieren?',
    holdBody:
      'Die Arbeiten ruhen vorübergehend, etwa bis Material eintrifft. Rechnungen bleiben davon unberührt und können weiterhin gestellt werden.',
    resume: 'Projekt fortsetzen',
    resumeTitle: 'Projekt fortsetzen?',
    resumeBody: 'Das Projekt wird wieder als laufend geführt.',
    heldMessage: 'Projekt wurde pausiert.',
    resumedMessage: 'Projekt wurde fortgesetzt.',
    onHoldHint:
      'Dieses Projekt ruht. Ein Abschluss ist erst nach dem Fortsetzen möglich.',
    statusActions: 'Projektstatus',
    completeTitle: 'Projekt abschließen?',
    completeBody:
      'Ein abgeschlossenes Projekt kann nicht wieder geöffnet werden, und es sind keine weiteren Rechnungen möglich.',
    amountInvalid: 'Bitte einen Betrag ab 0,01 € mit höchstens zwei Nachkommastellen eingeben.',
    amountExceedsRemaining:
      'Dieser Betrag liegt über dem, was noch zu berechnen ist. Bitte prüfen.',
  },

  paymentMethod: {
    BankTransfer: 'Überweisung',
    Cash: 'Barzahlung',
    Other: 'Sonstige',
  },

  invoices: {
    title: 'Rechnungen',
    subtitle: 'Gestellt, bezahlt, offen und überfällig.',
    count: 'Rechnungen',
    columns: {
      number: 'Nummer',
      customer: 'Kunde',
      status: 'Status',
      issued: 'Gestellt',
      due: 'Fällig',
      gross: 'Brutto',
      description: 'Leistung',
      paid: 'Bezahlt am',
      project: 'Projekt',
    },
    openProject: 'Zum Projekt →',
    status: {
      Draft: 'Entwurf',
      Sent: 'Versendet',
      Paid: 'Bezahlt',
      Overdue: 'Überfällig',
      Void: 'Storniert',
    },
    overdueBadge: 'überfällig',
    search: 'Rechnungsnummer oder Kunde suchen',
    export: 'Exportieren (CSV)',
    exportTitle: 'Rechnungen exportieren',
    exportHint:
      'Alle in diesem Zeitraum gestellten Rechnungen als CSV-Datei für Excel oder die Buchhaltung. Entwürfe sind nicht enthalten, stornierte Rechnungen schon.',
    exportAction: 'Herunterladen',
    exportRangeInvalid: 'Bitte Beginn und Ende angeben. Das Ende darf nicht vor dem Beginn liegen.',
  },

  projects: {
    title: 'Projekte',
    subtitle: 'Aktive und abgeschlossene Baustellen.',
    count: 'Projekte',
    columns: {
      customer: 'Kunde',
      angebot: 'Angebot',
      status: 'Status',
      agreed: 'Auftragswert',
      created: 'Angelegt',
      completed: 'Abgeschlossen',
    },
    status: {
      Active: 'Aktiv',
      OnHold: 'Pausiert',
      Completed: 'Abgeschlossen',
    },
    search: 'Kunde oder Angebotsnummer suchen',
  },

  inspections: {
    title: 'Besichtigungen',
    subtitle: 'Geplante und erledigte Vor-Ort-Termine.',
    count: 'Termine',
    columns: {
      when: 'Termin',
      customer: 'Kunde',
      address: 'Adresse',
      inspector: 'Bauleitung',
      status: 'Status',
    },
    open: 'Offen',
    done: 'Erledigt',
    photos: 'Fotos',
    rangeThisWeek: 'Diese Woche',
    rangeNextWeek: 'Nächste Woche',
    rangeMonth: 'Nächste 30 Tage',
    photo: 'Foto',
    rangeOverdue: 'Überfällig',
    weekNavigation: 'Woche wählen',
    previousWeek: 'Vorherige Woche',
    nextWeek: 'Nächste Woche',
    everyone: 'Alle Bauleitungen',
    overdueSince: 'Seit {0} Tagen offen',
    noneOverdue: 'Keine überfälligen Besichtigungen',
    noneOverdueBody: 'Jeder vergangene Termin ist abgeschlossen.',
    noneInRange: 'Keine Termine in diesem Zeitraum',
    noneInRangeBody: 'Wählen Sie eine andere Woche oder prüfen Sie die überfälligen Termine.',
  },

  /** Die sieben Lead-Status (`StateMachine.md` §1.1) — vollständig, sonst Compile-Fehler. */
  /**
   * Der Versandstatus ausgehender E-Mails (PermissionMatrix §9). Nur für die Verwaltung.
   *
   * Nötig, weil ein abgeschlossener Geschäftsvorgang auch dann gültig bleibt, wenn seine
   * Benachrichtigung fehlschlägt — und zwei der sechs Absender sind anonyme öffentliche
   * Endpunkte, bei denen niemand aus dem Haus anwesend war, dem man es hätte sagen können.
   */
  news: {
    title: 'Neuigkeiten',
    subtitle: 'Neue Anfragen über die Website und angenommene Angebote.',
    badge: '{0} neu',
    new: 'Neu',
    kind: { NewLead: 'Neue Anfrage', AngebotAccepted: 'Angebot angenommen' },
    empty: 'Noch nichts Neues',
    emptyBody: 'Neue Anfragen und angenommene Angebote erscheinen hier.',
    banner: 'Es gibt Neuigkeiten',
    bannerLeads: 'Neue Anfragen: {0}',
    bannerAcceptances: 'Angenommene Angebote: {0}',
    open: 'Ansehen',
  },

  mailStatus: {
    sent: 'E-Mail gesendet',
    sentHint:
      'Der Mailserver hat die E-Mail angenommen. Bis sie beim Kunden erscheint, können einige Minuten vergehen.',
    failed: 'E-Mail nicht gesendet',
    open: 'E-Mail-Versand nicht abgeschlossen',
  },

  notifications: {
    title: 'Benachrichtigungen',
    subtitle: 'Neuigkeiten und der Versand der E-Mails.',
    count: 'E-Mails',
    columns: {
      type: 'Anlass',
      reference: 'Bezug',
      status: 'Status',
      recipient: 'Empfänger',
      attempts: 'Versuche',
      created: 'Angelegt',
      lastAttempt: 'Letzter Versuch',
    },
    status: {
      Pending: 'Ausstehend',
      Sending: 'Wird gesendet',
      Sent: 'Gesendet',
      Failed: 'Fehlgeschlagen',
    },
    type: {
      NewWebsiteLead: 'Neue Anfrage über die Website',
      AngebotSubmittedForReview: 'Angebot zur Prüfung eingereicht',
      AngebotChangesRequested: 'Änderungen am Angebot erbeten',
      AngebotReady: 'Angebot an Kunden',
      InvoiceReady: 'Rechnung an Kunden',
      AngebotDecision: 'Entscheidung des Kunden',
    },
    retry: 'Erneut senden',
    retryTitle: 'Benachrichtigung erneut senden?',
    retryBody:
      'Es wird ausschließlich die E-Mail erneut versendet. Der zugrunde liegende Geschäftsvorgang wird nicht wiederholt. Der Empfänger wird dabei neu ermittelt.',
    retrySent: 'E-Mail wurde gesendet.',
    retryFailed: 'Der Versand ist erneut fehlgeschlagen. Der Vorgang wurde vermerkt.',
    noRecipient: 'Nicht ermittelt',
    sendingHint:
      'Ein Vorgang kann in „Wird gesendet“ hängen bleiben, wenn ein Versuch abgebrochen wurde. Ein erneuter Versand ist dann der einzige Weg, ihn abzuschließen.',
    failure: {
      preparation:
        'Die E-Mail konnte nicht vorbereitet werden. Prüfen Sie die Kontaktdaten des Kunden.',
      transport: 'Der Mailserver war nicht erreichbar oder hat die Nachricht abgelehnt.',
      unknown: 'Der Versand ist fehlgeschlagen.',
    },
    entity: {
      Lead: 'Anfrage',
      Angebot: 'Angebot',
      Invoice: 'Rechnung',
    },
  },

  /** Benutzerverwaltung (PermissionMatrix.md §8, D117) — nur Verwaltung. */
  backup: {
    title: 'Datensicherung',
    subtitle: 'Sichert die Datenbank und alle hochgeladenen Fotos in den Sicherungsordner.',
    last: 'Letzte Sicherung',
    never: 'Noch keine',
    backUpNow: 'Jetzt sichern',
    running: 'Sicherung läuft …',
    done: 'Sicherung erstellt.',
    notConfigured: 'Auf diesem Rechner ist kein Sicherungsordner eingerichtet.',
    hint: 'Es werden die letzten 8 Sicherungen aufbewahrt. Eine Sicherung ändert keine Daten.',
    columns: { file: 'Datei', created: 'Erstellt', size: 'Größe' },
    overdue: 'Die letzte Sicherung ist zu alt oder es gibt noch keine. Bitte jetzt sichern.',
    notVerified:
      'Die Sicherung wurde geschrieben, konnte aber nicht geprüft werden. Verlassen Sie sich nicht auf diese Datei und sichern Sie erneut.',
  },

  users: {
    title: 'Benutzer',
    subtitle:
      'Konten der Bauleitung anlegen, sperren, entsperren und Passwörter zurücksetzen. Konten der Verwaltung werden nur über das Bereitstellungswerkzeug verwaltet.',
    count: 'Konten',
    newInspector: 'Bauleitung anlegen',
    columns: {
      name: 'Name',
      email: 'E-Mail',
      role: 'Rolle',
      status: 'Status',
      created: 'Angelegt',
    },
    role: {
      Admin: 'Verwaltung',
      Inspector: 'Bauleitung',
      Unassigned: 'Ohne Rolle',
    },
    active: 'Aktiv',
    inactive: 'Gesperrt',
    mustChange: 'Passwortänderung ausstehend',
    toolManaged: 'Nur über das Werkzeug',
    deactivate: 'Sperren',
    reactivate: 'Entsperren',
    resetPassword: 'Passwort zurücksetzen',
    createTitle: 'Konto für die Bauleitung anlegen',
    createBody:
      'Das Konto erhält die Rolle Bauleitung. Bei der ersten Anmeldung muss das vorläufige Passwort geändert werden.',
    name: 'Name',
    email: 'E-Mail-Adresse',
    temporaryPassword: 'Vorläufiges Passwort',
    generate: 'Neu erzeugen',
    passwordHandover:
      'Geben Sie das Passwort persönlich oder telefonisch weiter. Es wird nach dem Schließen nicht mehr angezeigt.',
    policy:
      'Mindestens 12 Zeichen, mit Groß- und Kleinbuchstaben, einer Ziffer und einem Sonderzeichen.',
    required: 'Pflichtfeld.',
    created: 'Das Konto wurde angelegt.',
    deactivateTitle: 'Konto sperren?',
    deactivateBody:
      'Die Person kann sich danach nicht mehr anmelden, und alle Sitzungen werden beendet. Bereits ausgestellte Zugangstoken bleiben bis zu ihrem Ablauf gültig (standardmäßig 15 Minuten). Zugewiesene Arbeit bleibt zugewiesen.',
    openWorkTitle: 'Noch offene Arbeit',
    openLeads: 'Offene Anfragen',
    openInspections: 'Offene Besichtigungen',
    activeAngebote: 'Aktive Angebote',
    openWorkLoading: 'Offene Arbeit wird geladen …',
    openWorkUnavailable: 'Die offene Arbeit konnte nicht geladen werden.',
    deactivated: 'Das Konto wurde gesperrt.',
    remove: 'Löschen',
    removeTitle: 'Bauleitung löschen?',
    removeBody:
      'Für Mitarbeiter, die das Unternehmen verlassen haben. Die Person kann sich nicht mehr anmelden und verschwindet aus dieser Liste. Ihre bisherigen Besichtigungen und Angebote bleiben mit ihrem Namen erhalten. Ihre E-Mail-Adresse wird wieder frei. Das kann nicht rückgängig gemacht werden.',
    removeBlocked:
      'Noch nicht möglich: Weisen Sie die offenen Anfragen und Besichtigungen zuerst einer anderen Bauleitung zu.',
    removedDeleted: 'Das Konto wurde gelöscht.',
    removedHidden: 'Das Konto wurde entfernt. Die bisherigen Besichtigungen und Angebote bleiben erhalten.',
    reactivateTitle: 'Konto entsperren?',
    reactivateBody: 'Die Person kann sich danach wieder mit ihrem bisherigen Passwort anmelden.',
    reactivated: 'Das Konto wurde entsperrt.',
    resetTitle: 'Passwort zurücksetzen?',
    resetBody:
      'Das bisherige Passwort wird ungültig und alle Sitzungen werden beendet. Bei der nächsten Anmeldung muss das vorläufige Passwort geändert werden. Bereits ausgestellte Zugangstoken bleiben bis zu ihrem Ablauf gültig (standardmäßig 15 Minuten).',
    resetDone: 'Das Passwort wurde zurückgesetzt.',
    errors: {
      policy: 'Das Passwort erfüllt die Anforderungen nicht.',
      wrongCurrent: 'Das aktuelle Passwort ist nicht korrekt.',
      email: 'Die E-Mail-Adresse ist ungültig.',
      duplicate: 'Es gibt bereits ein Konto mit dieser E-Mail-Adresse.',
      stale: 'Das Konto wurde zwischenzeitlich geändert. Die Liste wurde neu geladen.',
      forbidden: 'Für diese Aktion fehlt Ihnen die Berechtigung.',
      generic: 'Der Vorgang konnte nicht ausgeführt werden.',
    },
  },

  /** Eigenes Konto: Passwort ändern (D117). */
  account: {
    title: 'Passwort ändern',
    subtitle: 'Ändern Sie das Passwort Ihres eigenen Kontos.',
    forcedTitle: 'Bitte vergeben Sie ein neues Passwort',
    forcedBody:
      'Ihr Konto wurde mit einem vorläufigen Passwort eingerichtet oder zurückgesetzt. Bevor Sie weiterarbeiten können, müssen Sie ein eigenes Passwort festlegen.',
    currentPassword: 'Aktuelles Passwort',
    newPassword: 'Neues Passwort',
    confirmPassword: 'Neues Passwort wiederholen',
    mismatch: 'Die beiden Eingaben stimmen nicht überein.',
    submit: 'Passwort ändern',
    submitting: 'Wird gespeichert …',
    changed: 'Ihr Passwort wurde geändert. Andere Sitzungen wurden beendet.',
  },

  leadStatus: {
    New: 'Neu',
    InspectionScheduled: 'Besichtigung geplant',
    InspectionDone: 'Besichtigung erledigt',
    AngebotInProgress: 'Angebot in Arbeit',
    AngebotSent: 'Angebot versendet',
    Won: 'Gewonnen',
    Lost: 'Verloren',
    Disqualified: 'Nicht weiterverfolgt',
  },

  leadDisqualificationReason: {
    SpamOrInvalid: 'Spam oder ungültig',
    Duplicate: 'Doppelte Anfrage',
    Unreachable: 'Kunde nicht erreichbar',
    CustomerWithdrew: 'Kunde hat abgesagt',
    DeclinedByCompany: 'Von uns abgelehnt',
  },

  leadSource: {
    Website: 'Website',
    Phone: 'Telefon',
    Email: 'E-Mail',
    Kleinanzeigen: 'Kleinanzeigen',
  },

  filters: {
    allLeads: 'Alle außer nicht weiterverfolgte',
    legend: 'Filter',
    status: 'Status',
    allStatuses: 'Alle Status',
    inspector: 'Bauleitung',
    from: 'Von',
    to: 'Bis',
  },

  paging: {
    of: 'von',
    page: 'Seite',
    previous: 'Zurück',
    next: 'Weiter',
    showing: '{0}–{1} von {2}',
  },

  /**
   * Datums-/Zeitmuster je Sprache.
   *
   * Im Wörterbuch, weil **das Muster selbst** sich unterscheidet, nicht nur die Monatsnamen: Deutsch
   * schreibt `04.08.2026`, Englisch `4 Aug 2026`. Die aktive Locale an die Pipe zu geben übersetzt
   * nur die Wörter; erst ein eigenes Muster ändert Reihenfolge und Trennzeichen (D79).
   *
   * **Geld fehlt hier bewusst.** Die Währung ist immer EUR und wird von `CurrencyPipe` aus der
   * aktiven Locale formatiert — der Wert ändert sich nie mit der Sprache, nur seine Darstellung.
   */
  // How a unit code is shown on screen. The stored code and the customer's PDF are unchanged.
  units: {
    m2: 'm²',
    Stk: 'Stk',
    lfm: 'lfm',
    pauschal: 'pauschal',
    m: 'm',
  },

  formats: {
    date: 'dd.MM.yyyy',
    dateTime: 'dd.MM.yyyy · HH:mm',
    time: 'HH:mm',
    weekday: 'EEEE, dd.MM.',
    month: 'LLL',
  },

  language: {
    label: 'Sprache',
    de: 'DE',
    en: 'EN',
  },

  a11y: {
    loading: 'Inhalt wird geladen',
  },

  connection: {
    title: 'Keine Verbindung',
    body:
      'Der Server ist gerade nicht erreichbar. Sie sind weiterhin angemeldet. Sobald die Verbindung steht, geht es hier weiter.',
  },

  unsaved: {
    title: 'Ungespeicherte Eingaben',
    body:
      'Ihre Eingaben auf dieser Seite sind noch nicht gespeichert. Wenn Sie fortfahren, gehen sie verloren.',
    inDialog: 'Eingaben verwerfen?',
    keep: 'Weiter bearbeiten',
    discard: 'Verwerfen',
  },

  titles: {
    login: 'Anmelden',
    cockpit: 'Cockpit',
    leads: 'Anfragen',
    notebook: 'Notizbuch',
    inspections: 'Besichtigungen',
    angebote: 'Angebote',
    invoices: 'Rechnungen',
    projects: 'Projekte',
    catalog: 'Katalog',
    notifications: 'Benachrichtigungen',
    users: 'Benutzer',
    backup: 'Datensicherung',
    changePassword: 'Passwort ändern',
    connection: 'Keine Verbindung',
  },

  receivables: {
    heading: 'Forderungen',
    subheading: 'Versendete Rechnungen, die noch nicht bezahlt sind. Entwürfe zählen nicht.',
    open: 'Offen',
    notDue: 'Noch nicht fällig',
    overdue: 'Überfällig',
    nothingOpen: 'Keine offenen Rechnungen.',
    issued: '{0} gestellt',
    paid: '{0} bezahlt',
    voided: '{0} storniert',
    drafts: 'Entwürfe ({0})',
    failed: 'Die Übersicht der Forderungen konnte nicht geladen werden.',
  },

  timeline: {
    heading: 'Verlauf',
    hint: 'Was bisher geschehen ist, das Neueste zuerst.',
    empty: 'Noch keine Einträge.',
    showAll: 'Alle {0} Einträge anzeigen',
    openProject: 'Projekt öffnen',
    unknown: 'Vorgang geändert',
    customer: 'Kunde',
    system: 'Automatisch oder über die Website',
    actions: {
      LeadCreated: 'Anfrage eingegangen',
      LeadContactDetailsUpdated: 'Kontaktdaten geändert',
      LeadNotesUpdated: 'Notizen geändert',
      LeadInspectorAssigned: 'Bauleitung zugewiesen',
      LeadDisqualified: 'Nicht weiterverfolgt',
      InspectionScheduled: 'Besichtigung geplant',
      InspectionRescheduled: 'Besichtigung verschoben',
      InspectionReassigned: 'Besichtigung neu zugewiesen',
      InspectionDone: 'Besichtigung abgeschlossen',
      InspectionReopened: 'Besichtigung wieder geöffnet',
      AngebotCreated: 'Angebot begonnen',
      AngebotEditedByAdmin: 'Angebot von der Verwaltung bearbeitet',
      AngebotSubmittedForReview: 'Angebot zur Prüfung eingereicht',
      AngebotReturnedForCorrection: 'Angebot zur Korrektur geöffnet',
      AngebotChangesRequested: 'Änderungen angefordert für Angebot',
      AngebotApproved: 'Angebot freigegeben',
      AngebotSent: 'Angebot an den Kunden gesendet',
      AngebotLinkReissued: 'Neuer Kundenlink für Angebot',
      AngebotRevised: 'Neue Fassung erstellt für Angebot',
      AngebotCustomerApproved: 'Angebot vom Kunden angenommen',
      AngebotCustomerRejected: 'Angebot vom Kunden abgelehnt',
      ProjectCreated: 'Projekt angelegt',
      ProjectPutOnHold: 'Projekt pausiert',
      ProjectResumed: 'Projekt fortgesetzt',
      ProjectCompleted: 'Projekt abgeschlossen',
      CustomerAddressCorrected: 'Rechnungsanschrift geändert',
      InvoiceCreated: 'Rechnung angelegt:',
      InvoiceSent: 'Rechnung gesendet:',
      InvoicePaid: 'Rechnung bezahlt:',
      InvoiceVoided: 'Rechnung storniert:',
    },
  },

  search: {
    title: 'Suche',
    hint: 'Kunden, Angebote, Projekte und Rechnungen auf einmal durchsuchen.',
    label: 'Name, Telefon, Adresse oder Nummer',
    shortcut: 'Strg K',
    tooShort: 'Bitte mindestens {0} Zeichen eingeben.',
    nothing: 'Nichts gefunden zu „{0}“.',
    showAll: 'Alle {0} anzeigen',
  },
} as const;
