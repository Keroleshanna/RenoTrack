import { Strings } from './strings';

/**
 * The English Dashboard (D79).
 *
 * German is primary; this is the second language, so a non-German-speaking user can operate the
 * whole workflow. It is **annotated** with `Strings`, not merely checked against it, so a key added
 * to `de.ts` without a translation here is a compile error.
 *
 * Two wording rules:
 *
 * - **The commercial documents are translated: *Angebot* → "Quote", *Rechnung* → "Invoice".** An
 *   English-speaking user has to be able to operate the commercial workflow, and a UI that keeps
 *   saying *Angebot* does not let them.
 * - **The domain keeps its own names.** `Angebot` remains the aggregate, the route segment and the
 *   API resource. Only the label a user reads changes.
 */
export const EN: Strings = {
  app: {
    name: 'RenoTrack',
  },

  nav: {
    cockpit: 'Cockpit',
    leads: 'Enquiries',
    inspections: 'Site visits',
    inspectionsShort: 'Visits',
    angebote: 'Quotes',
    invoices: 'Invoices',
    projects: 'Projects',
    catalog: 'Catalog',
    notifications: 'Notifications',
    logout: 'Sign out',
    mainNavigation: 'Main navigation',
    skipToContent: 'Skip to content',
    users: 'Users',
    backup: 'Backup',
    changePassword: 'Change password',
    more: 'More',
    moreNavigation: 'More areas',
  },

  roles: {
    admin: 'Office',
    inspector: 'Site management',
  },

  actions: {
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    retry: 'Try again',
    reset: 'Reset',
    refresh: 'Refresh',
    open: 'Open',
    login: 'Sign in',
    showAll: 'Show all',
    back: 'Back',
    create: 'Create',
    confirm: 'Confirm',
    remove: 'Remove',
    edit: 'Edit',
    /** Heading for the actions column — screen readers only; it stays visually empty. */
    actionsColumn: 'Actions',
    clearSearch: 'Clear search',
    loadMore: 'Load more',
    search: 'Search',
    saveAnyway: 'Save anyway',
  },

  /** Actions on contact details — identical wherever they appear. */
  contact: {
    call: 'Call',
    whatsApp: 'WhatsApp',
    email: 'Email',
    route: 'Directions',
  },

  states: {
    loading: 'Loading …',
    emptyTitle: 'Nothing here',
    emptyBody: 'There is nothing to show for the current selection.',
    errorTitle: 'Could not load data',
    errorBody: 'Please try again. If the problem continues, contact your administrator.',
    noResultsTitle: 'No matches',
    noResultsBody: 'Adjust the filters to see more results.',
  },

  errors: {
    validation: 'The input is incomplete or invalid.',
    unauthenticated: 'Your session has expired. Please sign in again.',
    forbidden: 'You do not have permission for this action.',
    notFound: 'The record could not be found.',
    conflict: 'This record changed in the meantime. Please reload the page and try again.',
    gone: 'This link has expired.',
    offline: 'No connection to the server. Please check your network.',
    server: 'The server ran into an error.',
    tooLarge: 'The file is too large.',
    rateLimited: 'Too many attempts in a short time. Please wait a moment and try again.',
    reference: 'Reference for your administrator: {0}',
    conflicts: {
      LeadHasActiveAngebot: 'This enquiry already has an open quote.',
      LeadHasNoEmail: 'The customer has no email address. Add one to the enquiry first.',
      LeadContactMissing:
        'The customer\'s contact details are incomplete. Add phone and email to the enquiry first.',
      AngebotAlreadyConverted: 'This quote already has a project.',
      ProjectNotReadyToComplete:
        'Some invoices are still open, or the project has not been invoiced in full.',
      ProjectCompleted: 'The project is already completed.',
      CustomerAddressMissing:
        'The customer\'s billing address is missing. Add it to the project first.',
      InvoiceDataIncomplete:
        'The invoice is missing required details. Void it and create it again in full.',
      AccountEmailInUse: 'This email address already belongs to an account.',
      AccountHasOpenWork: 'This account still has open work assigned.',
      AccountInactive: 'This account is deactivated.',
      BackupNotConfigured: 'No backup folder is set up on this computer.',
      BackupRunning: 'A backup is already running. Please wait a moment.',
      EmailDisabled: 'Sending email is switched off in this installation.',
    },
  },

  login: {
    title: 'Sign in',
    subtitle: 'Internal area for office administration and site management.',
    email: 'Email',
    password: 'Password',
    submit: 'Sign in',
    signingIn: 'Signing in …',
    failed:
      'Sign-in failed. Please check the email address and password. After several failed attempts the account is temporarily locked.',
    emailRequired: 'Please enter a valid email address',
    passwordRequired: 'Please enter your password',
    unavailable: 'The server cannot be reached. Please check your connection and try again.',
    signedOutElsewhere: 'You were signed out in another tab.',
  },

  cockpit: {
    greetingMorning: 'Good morning',
    greetingDay: 'Good afternoon',
    greetingEvening: 'Good evening',
    subtitleAdmin: 'How the business stands, at a glance.',
    subtitleInspector: 'Your sites, appointments and quotes.',
    updatedAt: 'As of',

    kpi: {
      revenue: 'Paid in {0}',
      revenueHint: 'Payments actually received.',
      openQuotes: 'Open quote volume',
      openQuotesHint: 'With customers, awaiting a decision.',
      outstanding: 'Outstanding',
      outstandingHint: 'Invoiced and not yet paid.',
      overdue: 'Overdue',
      overdueHint: 'Past the payment date.',
      projects: 'Active projects',
      projectsHint: 'Sites currently in progress.',
      today: 'Appointments today',
      todayHint: 'Your on-site visits.',
      quotesToWrite: 'Quotes to write',
      quotesToWriteHint: 'Visit done, quote not started.',
      week: 'Visits in 7 days',
      weekHint: 'Open site visits from today.',
      drafts: 'Quotes started',
      draftsHint: 'Drafts, not submitted yet.',
    },


    funnel: {
      heading: 'From enquiry to order',
      subheading: 'How many enquiries stand at each stage right now.',
      /**
       * Names the denominator outright: "50 % of New enquiries" rather than a bare "50 %".
       * The figure compares this stage's current count with the previous stage's current count —
       * it is not a rate over time, and without the reference it is read as one.
       */
      stages: {
        New: 'New enquiries',
        InspectionScheduled: 'Visit scheduled',
        InspectionDone: 'Visit done',
        AngebotInProgress: 'Quote in progress',
        AngebotSent: 'With customer',
        Won: 'Won',
      },
      conversion: 'Win rate {0} % — {1} of {2} decided enquiries won.',
    },

    decisions: {
      heading: 'What needs you now',
      subheading: 'By urgency. Every entry opens the work itself.',
      nothing: 'Nothing urgent',
      nothingBody: 'No item is waiting on your decision right now.',
      awaitingProject: 'Accepted – create the project',
      awaitingProjectHint: 'Customer said yes, no project yet',
      quotesToApprove: 'Quotes to approve',
      quotesToApproveHint: 'Waiting on the office',
      invoicesOverdue: 'Invoices overdue',
      invoicesOverdueHint: 'Past the payment date',
      awaitingCustomer: 'Customers not responding',
      awaitingCustomerHint: 'Quote sent, no decision yet',
      leadsToSchedule: 'Schedule a site visit',
      leadsToScheduleHint: 'New enquiries with no appointment',
      quotesToWrite: 'Quotes to write',
      quotesToWriteHint: 'Visit done, quote not started',
      quotesChangesRequested: 'Quotes to revise',
      quotesChangesRequestedHint: 'The office has requested changes',
      inspectionsToday: 'Site visits today',
      inspectionsTodayHint: "On today's schedule",
      visitsOverdue: 'Site visits overdue',
      visitsOverdueHint: 'Date passed, not marked as done',
      followUp: 'Follow up with customers',
      followUpHint: 'No answer to the quote for at least {0} days',
      draftsToFinish: 'Finish drafts',
      draftsToFinishHint: 'Started, not submitted yet',
      mailsFailed: 'Emails not sent',
      mailsFailedHint: 'Check and send again',
      backupOverdue: 'Backup overdue',
      backupOverdueHint: 'The last backup is too old',
      backupUnknown: 'The state of the backups could not be checked.',
    },

    schedule: {
      heading: 'Schedule',
      subheading: 'On site today and tomorrow.',
      today: 'Today',
      tomorrow: 'Tomorrow',
      empty: 'No appointments',
      done: 'done',
    },

    projects: {
      heading: 'Projects under way',
      subheading: 'Order value and status of the active sites.',
      empty: 'No active projects.',
    },
    overview: 'Key figures',
  },

  leads: {
    title: 'Enquiries',
    subtitleAdmin: 'Every enquiry at a glance.',
    subtitleInspector: 'Your assigned enquiries.',
    count: 'enquiries',
    readOnlyHint: 'Status is not changed here — it moves through the action that causes it.',
    columns: {
      customer: 'Customer',
      contact: 'Contact',
      source: 'Source',
      status: 'Status',
      inspector: 'Site management',
      visit: 'Site visit',
      created: 'Received',
    },
    unassigned: 'Unassigned',
    noVisit: 'Not scheduled',
    visitDone: 'done',
    contactMissing: 'Contact details missing',
    newLead: 'New enquiry',
    view: 'View',
    viewBoard: 'Board',
    viewList: 'List',
    boardColumnEmpty: 'No enquiries',
    waitingPrefix: 'For',
    waitingSuffix: 'days without a visit',
    search: 'Search name, phone, email or address',
    visitsUnavailable: 'Visit unavailable',
    boardColumnFailed: 'Could not be loaded.',
    boardMore: 'Load more ({0} of {1})',
  },

  /** The form for manual entry (FR-2.1) and for correcting contact details. */
  leadForm: {
    createTitle: 'Add an enquiry',
    createHint:
      'For enquiries by phone, email or Kleinanzeigen. Phone and email can be added later. Enquiries through the website contact form are created automatically.',
    editTitle: 'Correct contact details',
    editHint:
      'Only the contact details change. Status, assignment and notes are left untouched.',
    name: 'Name',
    phone: 'Telephone',
    email: 'Email',
    address: 'Address',
    notes: 'Notes',
    source: 'Source',
    optional: 'optional',
    invalidEmail: 'Please enter a valid email address.',
    created: 'Enquiry created.',
    updated: 'Contact details updated.',
  },

  angebote: {
    title: 'Quotes',
    subtitle: 'Every quote, its status and its value.',
    count: 'quotes',
    columns: {
      number: 'Number',
      customer: 'Customer',
      status: 'Status',
      net: 'Net',
      gross: 'Gross',
      created: 'Created',
      sent: 'Sent',
    },
    totalValue: 'Total (gross)',
    status: {
      Draft: 'Draft',
      InReview: 'In review',
      ChangesRequested: 'Changes requested',
      ApprovedInternally: 'Approved internally',
      Sent: 'Sent',
      CustomerApproved: 'Accepted',
      CustomerRejected: 'Declined',
      Superseded: 'Replaced',
    },
    search: 'Search quote number or customer',
    filterFollowUp: 'Follow up',
    filterAwaitingProject: 'Accepted, no project yet',
    waiting: 'no answer for {0} days',
  },

  /** The quote document — Wireframes D1 (builder) and D3 (review). */
  angebotDetail: {
    downloadPdf: 'Download PDF',
    downloadPdfDraftHint: 'Not approved yet – the PDF is marked as a draft.',
    downloadPdfFailed: 'The PDF could not be created.',
    progress: 'Progress',
    steps: {
      draft: 'Draft',
      review: 'Review',
      approved: 'Approved',
      sent: 'With customer',
      decision: 'Decision',
    },
    backToList: 'Back to quotes',
    documentLabel: 'Quote',
    createdOn: 'created on',
    grossTotal: 'Total (gross)',
    netTotal: 'Net amount',
    summary: 'Summary',
    vatLine: 'plus {0} % VAT',
    positions: 'Positions',
    positionsHint: 'The sections and line items of this quote.',
    customerRejectedTitle: 'The customer rejected this Angebot',
    customerRejectionReason: "The customer's reason",
    position: 'Pos.',
    subtotal: 'Subtotal',
    emptyTitle: 'No positions yet',
    emptyBody: 'Add a section first, then add line items to it.',
    emptyBodyRead: 'No positions have been recorded for this quote yet.',
    sectionEmpty: 'This section has no line items yet.',

    addSection: 'Add section',
    addSectionHint: 'Sections structure the quote, e.g. "Site setup".',
    sectionTitle: 'Title',
    removeSection: 'Remove section',
    addItem: 'Add line item',
    addItemHint: 'Take it from the Catalog, or enter it freely.',
    specification: 'Specification',
    fromCatalog: 'from Catalog',
    fromCatalogAction: 'Choose from Catalog',
    linkedToCatalog: 'Linked to a Catalog entry',
    makeCustom: 'Unlink',
    customItemHint: 'Custom line — description and unit are entered here.',
    customUnit: 'Custom unit',
    standardUnit: 'Standard unit',
    saveToCatalog: 'Save to Catalog',
    required: 'Required',

    columns: {
      description: 'Item',
      quantity: 'Qty',
      unit: 'Unit',
      unitPrice: 'Unit price',
      vat: 'VAT',
      lineTotal: 'Total',
      actions: 'Actions',
    },

    submitForReview: 'Submit for review',
    requestChanges: 'Request changes',
    requestChangesHint:
      'Site management receives your comment and can edit the quote again afterwards.',
    comment: 'Comment',
    approve: 'Approve',
    send: 'Send to customer',
    convert: 'Convert to project',

    reviewHistory: 'Review history',
    reviewHistoryHint: 'Every response the office has given on this quote.',
    noComments: 'No responses yet.',
    byAdmin: 'Office',

    editItem: 'Edit line',
    editItemHint:
      'The change applies to this quote only. A Catalog entry created from this line is unaffected.',
    itemUpdated: 'Line updated.',
    inCatalog: 'In Catalog',

    changesRequestedTitle: 'The office has requested changes',
    changesRequestedBody:
      'Read the comment and adjust the quote, then submit it for review again — including when you conclude that nothing needs changing.',
    latestComment: 'Latest comment',

    awaitingRework:
      'The office has requested changes. As soon as you edit the quote it becomes a draft again and can be resubmitted.',
    inReviewHint: 'This quote is with the office for review.',

    sectionAdded: 'Section added.',
    sectionRemoved: 'Section removed.',
    itemAdded: 'Line item added.',
    itemRemoved: 'Line item removed.',
    savedToCatalog: 'The item was saved to the Catalog.',
    submitted: 'Quote submitted for review.',
    approved: 'Quote approved.',
    sent: 'The quote was sent to the customer.',
    resend: 'Send the link again',
    resent: 'A new link has been sent to the customer. The previous link is now invalid.',
    changesRequested: 'Changes were requested.',
    converted: 'Project created.',
    markSent: 'Mark as sent',
    sendNeedsEmail:
      'This enquiry has no email address. Add it there, or send the PDF yourself and use “Mark as sent”.',
    convertNeedsContact:
      "The customer's phone and email are still missing. Add them to the enquiry first, then convert to a project.",
    markedSent: 'The quote is marked as sent.',
    revise: 'Revise quote',
    revised: 'The revision is ready. Change the positions and submit it for review.',
    replaces: 'Replaces',
    replacedBy: 'Replaced by',
    customerApproved: 'Customer accepted',
    customerRejected: 'Customer declined',
    decisionRecorded: "The customer's decision was saved.",
    rejectTitle: "Save the customer's rejection?",
    rejectHint: 'The quote will be saved as declined. This cannot be undone.',
    rejectReason: "Customer's reason (optional)",

    returnForCorrection: 'Take back for correction',
    returnedForCorrection:
      'The quote is a draft again. After correcting it, submit and approve it once more.',
    conflictReloaded:
      'The quote has changed in the meantime or can no longer be edited. The current version has been reloaded — please check it and try again.',
    authorFallback: 'the responsible site manager',

    duplicate: 'Use as a template',
    duplicateTitle: 'Reuse this quote for another enquiry',
    duplicateHint:
      'A new draft is created with the same sections and lines. This quote is left untouched.',
    duplicateTarget: 'Target enquiry',
    duplicateTargetHint:
      'Your own enquiries are listed. If one already has a quote in progress, the copy is refused.',
    noDuplicateTargets: 'You have no other enquiry assigned to you at the moment.',
    duplicated: 'A new draft was created from this quote.',

    confirm: {
      submitTitle: 'Submit this quote?',
      submitBody:
        'The quote goes to the office for review and cannot be edited until they respond.',
      submitByAdminBody:
        'The quote by {0} goes to review and cannot be edited until it is approved or returned. No notification is sent.',
      returnForCorrectionTitle: 'Take back for correction?',
      returnForCorrectionBody:
        'The quote by {0} becomes a draft again so that you can correct it yourself. It must then be submitted and approved once more. No comment is stored and no email is sent.',
      approveTitle: 'Approve this quote?',
      approveBody: 'Once approved, the quote can be sent to the customer.',
      sendTitle: 'Send this quote to the customer?',
      sendBody:
        'The customer receives an email with a personal link to accept or decline. This cannot be undone.',
      resendTitle: 'Send the link again?',
      resendBody:
        'The customer receives a new email with a new link. The previous link stops working immediately — if they still have it open, it will no longer work.',
      convertTitle: 'Create the project?',
      convertBody:
        'The accepted quote becomes a project with the agreed order value.',
      reviseTitle: 'Revise this quote?',
      reviseBody:
        "A new quote with a new number and the same positions is created for you to change. This quote stays saved as it is and is marked “Replaced”; the customer's link stops working.",
      markSentTitle: 'Mark as sent?',
      markSentBody:
        'For quotes you sent yourself as a PDF, e.g. from the company mailbox. RenoTrack sends no email. You record the customer\'s answer yourself afterwards.',
      customerApprovedTitle: "Save the customer's acceptance?",
      customerApprovedBody:
        'The quote will be saved as accepted. You can then create a project from it. This cannot be undone.',
    },
    sentOn: 'sent on',
    toProject: 'Go to project',
    renameSection: 'Rename',
    moveUp: 'Move section up',
    moveDown: 'Move section down',
    sectionUpdated: 'Section saved.',
    sectionMoved: 'Section moved.',
    removeSectionTitle: 'Remove section?',
    removeSectionBody:
      '“{0}” contains {1} item(s) worth {2} net. Everything in it is removed and cannot be restored.',
    removeItemTitle: 'Remove item?',
    removeItemBody: '“{0}” ({1} net) is removed from the quote and cannot be restored.',
    quantityInvalid: 'Enter a quantity of at least 0.01 with at most two decimals.',
    priceInvalid: 'Enter a price of at least €0 with at most two decimals.',
    linkedHint: 'Title, description and unit come from the catalog. Unlink to change them.',
    duplicateSearch: 'Search enquiries',
  },

  /** The Catalog picker dialog (Wireframe D2). */
  catalog: {
    pickerTitle: 'Search the Catalog',
    pickerHint: 'Title, unit and specification are taken from the Catalog entry itself.',
    search: 'Search name or description',
    searchPrompt: 'Enter a search term.',
    noResults: 'No matching Catalog entries.',

    // Catalog management (Wireframe F1). Both roles read it; only Admin curates.
    title: 'Catalog',
    subtitle: 'The shared library of services behind every quote.',
    count: 'entries',
    columns: {
      title: 'Title',
      specification: 'Specification',
      unit: 'Unit',
      price: 'Unit price',
      created: 'Added',
    },
    newItem: 'New entry',
    createTitle: 'Add a Catalog entry',
    editTitle: 'Edit Catalog entry',
    itemTitle: 'Title',
    specification: 'Specification',
    unit: 'Unit',
    price: 'Unit price (net)',
    retire: 'Retire',
    retireTitle: 'Retire this Catalog entry?',
    retireBody:
      'The entry disappears from search and from this list. It is not deleted: existing quotes keep their link to it, and it stays valid as a direct reference.',
    itemCreated: 'Catalog entry created.',
    itemUpdated: 'Catalog entry updated.',
    itemRetired: 'Catalog entry retired.',
    editHint:
      'Changes apply to new quotes only. Lines already written into a quote are unaffected.',
    readOnlyHint: 'The Catalog is curated by the office.',
    contributeHint: 'You add your own lines to the Catalog from within a quote.',
    useCustomUnit: 'Enter a custom unit',
    useStandardUnit: 'Choose a standard unit',
  },

  /** The Lead detail page (Wireframe C1) and the two actions that move an enquiry. */
  leadDetail: {
    backToPipeline: 'Back to the pipeline',
    label: 'Enquiry',
    contact: 'Contact',
    phone: 'Phone',
    email: 'Email',
    address: 'Address',
    inspector: 'Site management',
    notes: 'Notes',
    scheduleInspection: 'Schedule site visit',
    scheduleHint: 'The chosen site manager is assigned to this enquiry at the same time.',
    dateTime: 'Date and time',
    chooseInspector: 'Please choose',
    createAngebot: 'Create quote',
    angebote: 'Quotes for this enquiry',
    angeboteHint: 'Every quote written for this enquiry.',
    noAngebote: 'No quote has been written for this enquiry yet.',
    scheduled: 'Site visit scheduled.',
    angebotCreated: 'Draft quote created.',

    editContact: 'Edit contact details',
    addNotes: 'Add a note',
    editNotes: 'Edit notes',
    notesHint: 'The current text is replaced and not kept. The history only names who changed it.',
    notesSaved: 'Notes saved.',
    assignInspector: 'Assign site management',
    changeInspector: 'Change site management',
    assignTitle: 'Assign site management',
    assignHint:
      'The assigned colleague sees this enquiry in their own list. The status of the enquiry is unchanged.',
    assigned: 'Site management assigned.',

    disqualify: 'Stop pursuing enquiry',
    disqualifyTitle: 'Stop pursuing this enquiry?',
    disqualifyBody:
      'This cannot be undone. The enquiry stays on record and can be found with the “Not pursued” filter.',
    disqualifyVisitWarning:
      'A site visit is scheduled for this enquiry. It disappears from the schedule, and nobody is notified automatically. Please tell the customer and the site manager yourself.',
    disqualifyReason: 'Reason',
    disqualified: 'The enquiry is no longer pursued.',
    disqualifiedBanner: 'This enquiry is not being pursued.',
    conflictReloaded:
      'The enquiry has changed in the meantime. The current state has been reloaded — please check it and try again if needed.',
    visits: 'Site visits',
    noVisits: 'There is no site visit for this enquiry yet.',
    projects: 'Project',
    noProjects: 'The quote is accepted; the project has not been created yet.',
    partFailed: 'This part could not be loaded. Please reload the page.',
    dateInPast: 'This date is in the past. Check it, or save again.',
  },

  /** The on-site view (Wireframe C3) — the one deliberately mobile-first screen. */
  notebook: {
    label: 'Notebook',
    open: 'Open notebook',
    view: 'View notebook',
    backToLead: 'Back to the enquiry',
    notes: 'Notes',
    placeholder: 'Just start writing: measurements, wishes, anything unusual …',
    savesItself: 'Saved automatically.',
    saving: 'Saving …',
    saved: 'Saved',
    offline: 'No connection. The text is kept on this device and will be sent automatically.',
    refused: 'Not saved.',
    conflict: 'Please decide which text to keep.',
    conflictBody: 'These notes were changed somewhere else in the meantime, for example on a second device. It now says:',
    takeTheirs: 'Use this text',
    keepMine: 'Keep my text',
    remaining: '{0} characters left.',
    photosHint: 'Every photo is uploaded at once. Tap to enlarge.',
    photoRemoved: 'Photo removed.',
    removeTitle: 'Remove photo?',
    removeBody: 'The photo is deleted from the notebook for good. Photos taken over into a site visit stay there.',
    empty: 'There is nothing in this notebook yet.',
    writeUp: 'Took notes or photos on site? Text and photos can be taken over here.',
    takeOver: 'Take over from the notebook',
    takeOverHint: 'The text goes into the notes of the site visit, where it can be edited. Photos are copied.',
    takeText: 'Take the text into the notes',
    textTaken: 'Text added. Please check and save it.',
    textTooLong: 'The text does not fit into the notes any more (at most {0} characters).',
    choosePhoto: 'Select photo {0}',
    chooseAll: 'Select all photos',
    chooseNone: 'Clear selection',
    takePhotos: 'Take over photos ({0})',
    photosTaken: 'Photos taken over: {0}.',
  },

  inspectionDetail: {
    backToSchedule: 'Back to the schedule',
    label: 'Site visit',
    onSite: 'On site',
    openLead: 'Open enquiry',
    photosHint: 'Photos record the condition before any work begins. Tap one to enlarge it.',
    gallery: {
      none: 'No photos yet.',
      loadFailed: 'The photos could not be loaded.',
      open: 'Open photo {0}',
      position: '{0} of {1}',
      previous: 'Previous photo',
      next: 'Next photo',
      remove: 'Remove photo {0}',
      close: 'Close',
      viewer: 'Photo viewer',
    },
    addPhoto: 'Upload photo',
    markComplete: 'Complete site visit',
    confirmTitle: 'Complete this site visit?',
    confirmBody:
      'No further photos or notes can be added afterwards. The enquiry is then ready for a quote.',
    completedHint: 'This site visit is complete and can no longer be changed.',
    notesSaved: 'Notes saved.',
    completed: 'Site visit completed.',

    choosePhotos: 'Choose photos',
    takePhoto: 'Take a photo',
    photosSelected: 'Selected photos: {0}',
    uploading: 'Uploading … {0} of {1}',
    photosUploaded: 'Photos uploaded: {0}.',
    photosFailed: 'Not uploaded: {0}.',
    reopen: 'Reopen visit',
    reopenTitle: 'Reopen this site visit?',
    reopenBody:
      'The visit becomes editable again so notes and photos can be corrected. The action is recorded in the audit trail. The enquiry stays at "Visit done" — the visit did take place.',
    reopened: 'Site visit reopened.',

    reassign: 'Change site management',
    reassignTitle: 'Hand this visit to a colleague',
    reassignHint:
      'The enquiry is assigned to the same colleague. Once the visit is completed it can no longer be handed over.',
    reassigned: 'Site visit handed over.',

    reschedule: 'Move appointment',
    rescheduleHint:
      'RenoTrack does not notify anyone automatically. Please inform the customer and site management yourself.',
    rescheduleUnchanged: 'Please choose a different time.',
    rescheduled: 'Appointment moved.',
    conflictReloaded:
      'The site visit has changed in the meantime. The current state has been reloaded — please check it and try again if needed.',

    leadDisqualifiedHint:
      'The enquiry behind this site visit is not being pursued. The visit can no longer be changed.',
    draftRestored: 'Your unsaved notes have been restored.',
    notesUnsaved: 'Not saved yet.',
    photoFormat: 'Allowed are JPEG, PNG or WebP pictures up to 15 MB.',
    caption: 'Caption (optional)',
    captionFor: 'Caption for photo {0}',
    unsentPhotos:
      'Some selected photos have not been uploaded yet. That is no longer possible once the visit is complete. Upload or remove them first.',
  },

  /** The Project detail page and its invoice workflow (Wireframes E1–E3). */
  projectDetail: {
    backToList: 'Back to projects',
    label: 'Project',
    fromAngebot: 'from quote',
    originatingLead: 'Open enquiry',
    agreed: 'Agreed total',
    invoiced: 'Invoiced',
    remaining: 'Left to invoice',
    overInvoiced:
      'More has been invoiced than agreed. That is allowed, but worth checking.',

    invoices: 'Invoices',
    invoicesHint: 'Every invoice on this project, voided ones included.',
    noInvoices: 'No invoice has been raised for this project yet.',
    addInvoice: 'Add invoice',
    addInvoiceHint: "The amount is split automatically across the quote's VAT rates.",
    grossAmount: 'Amount (gross)',
    dueDate: 'Due on',
    description: 'Description of work',
    descriptionHint: 'Printed on the invoice exactly as written.',
    descriptionTooLong: 'The description is too long.',
    servicePeriod: 'Service period',
    servicePeriodHint: 'Optional. For a single day of work, fill in “From” only.',
    servicePeriodStart: 'From',
    servicePeriodEnd: 'To',
    servicePeriodEndWithoutStart: 'Please enter the start first.',
    servicePeriodEndBeforeStart: 'The end is before the start.',

    send: 'Send',
    sendInvoiceTitle: 'Send this invoice to the customer?',
    sendInvoiceBody:
      'The invoice is created as a PDF and archived. The customer receives an email with the PDF attached and a personal link to the invoice. The sent invoice cannot be changed afterwards.',
    // Phase 14 Slice 3a (D113) — the archived invoice PDF.
    sendRefused:
      'The invoice could not be sent. Please check that a billing address is on file and that the invoice has not already been sent.',
    downloadPdf: 'PDF',
    downloadPdfLabel: 'Download PDF: invoice',
    documentDownloadFailed: 'The invoice document could not be loaded.',
    previewPdf: 'Preview (PDF)',
    previewPdfLabel: 'Preview as PDF (draft): invoice',
    previewRefused:
      'The preview could not be created. Please check that a billing address and a description are set.',
    markPaid: 'Mark as paid',
    markPaidHint: 'The full invoice amount is always recorded.',
    paidAt: 'Paid on',
    method: 'Payment method',
    void: 'Void',
    voidTitle: 'Void this invoice?',
    voidHint: 'The invoice keeps its number and is marked as voided.',
    voidReason: 'Reason',

    completeProject: 'Complete project',
    completed: 'Project completed.',
    overrideTitle: 'Complete the project despite open amounts?',
    overrideBody:
      'There are still open invoices or none at all, or part of the agreed total is still left to invoice. Completion is possible with a reason, which is recorded.',
    overrideReason: 'Reason',
    completeAnyway: 'Complete anyway',

    invoiceCreated: 'Invoice created.',
    invoiceSent: 'The invoice was sent to the customer.',
    invoicePaid: 'Payment recorded.',
    invoiceVoided: 'Invoice voided.',

    // Phase 14 Slice 2b (D112) — the customer's billing address, Admin only.
    billingAddress: 'Billing address',
    billingAddressHint:
      'Printed on invoices to this customer. Changes to the original enquiry are not carried over here.',
    noBillingAddress: 'No address on file.',
    billingAddressLoadFailed: 'The billing address could not be loaded.',
    editBillingAddress: 'Edit address',
    addBillingAddress: 'Add address',
    billingAddressDialogHint: 'Line breaks are kept exactly as entered here.',
    billingAddressTooLong: 'The address is too long.',
    billingAddressSaved: 'Billing address saved.',

    putOnHold: 'Put on hold',
    holdTitle: 'Put this project on hold?',
    holdBody:
      'Work pauses for now — waiting on materials, say. Invoicing is unaffected and can continue.',
    resume: 'Resume project',
    resumeTitle: 'Resume this project?',
    resumeBody: 'The project goes back to being active.',
    heldMessage: 'Project put on hold.',
    resumedMessage: 'Project resumed.',
    onHoldHint: 'This project is on hold. It has to be resumed before it can be completed.',
    statusActions: 'Project status',
    completeTitle: 'Complete the project?',
    completeBody: 'A completed project cannot be reopened, and no further invoices can be created.',
    amountInvalid: 'Enter an amount of at least €0.01 with no more than two decimals.',
    amountExceedsRemaining: 'This is more than what is left to invoice. Please check it.',
  },

  paymentMethod: {
    BankTransfer: 'Bank transfer',
    Cash: 'Cash',
    Other: 'Other',
  },

  invoices: {
    title: 'Invoices',
    subtitle: 'Raised, paid, open and overdue.',
    count: 'invoices',
    columns: {
      number: 'Number',
      customer: 'Customer',
      status: 'Status',
      issued: 'Issued',
      due: 'Due',
      gross: 'Gross',
      description: 'Description',
      paid: 'Paid on',
      project: 'Project',
    },
    openProject: 'Open project →',
    status: {
      Draft: 'Draft',
      Sent: 'Sent',
      Paid: 'Paid',
      Overdue: 'Overdue',
      Void: 'Voided',
    },
    overdueBadge: 'overdue',
    search: 'Search invoice number or customer',
    export: 'Export (CSV)',
    exportTitle: 'Export invoices',
    exportHint:
      'Every invoice issued in this period as a CSV file for Excel or your accountant. Drafts are left out, voided invoices are included.',
    exportAction: 'Download',
    exportRangeInvalid: 'Enter a start and an end. The end must not be before the start.',
  },

  projects: {
    title: 'Projects',
    subtitle: 'Active and completed sites.',
    count: 'projects',
    columns: {
      customer: 'Customer',
      angebot: 'Quote',
      status: 'Status',
      agreed: 'Order value',
      created: 'Started',
      completed: 'Completed',
    },
    status: {
      Active: 'Active',
      OnHold: 'On hold',
      Completed: 'Completed',
    },
    search: 'Search customer or quote number',
  },

  inspections: {
    title: 'Site visits',
    subtitle: 'Scheduled and completed on-site appointments.',
    count: 'appointments',
    columns: {
      when: 'Appointment',
      customer: 'Customer',
      address: 'Address',
      inspector: 'Site management',
      status: 'Status',
    },
    open: 'Open',
    done: 'Done',
    photos: 'Photos',
    rangeThisWeek: 'This week',
    rangeNextWeek: 'Next week',
    rangeMonth: 'Next 30 days',
    photo: 'photo',
    rangeOverdue: 'Overdue',
    weekNavigation: 'Choose a week',
    previousWeek: 'Previous week',
    nextWeek: 'Next week',
    everyone: 'Everyone',
    overdueSince: 'Open for {0} days',
    noneOverdue: 'No overdue site visits',
    noneOverdueBody: 'Every past visit has been completed.',
    noneInRange: 'No visits in this period',
    noneInRangeBody: 'Choose another week, or check the overdue visits.',
  },

  /**
   * The seven Lead statuses. `Angebot` is translated to "Quote" here: a status chip must stay
   * readable at a glance, and "Quote (Angebot)" is too long for one.
   */
  /**
   * Delivery status of outgoing email (PermissionMatrix §9). Admin only.
   *
   * Needed because a committed business operation stays successful when its notification fails —
   * and two of the six senders are anonymous public endpoints, where nobody from the company was
   * present to be told.
   */
  news: {
    title: 'News',
    subtitle: 'New enquiries from the website and accepted quotes.',
    badge: '{0} new',
    new: 'New',
    kind: { NewLead: 'New enquiry', AngebotAccepted: 'Quote accepted' },
    empty: 'Nothing new yet',
    emptyBody: 'New enquiries and accepted quotes appear here.',
    banner: 'There is news',
    bannerLeads: 'New enquiries: {0}',
    bannerAcceptances: 'Accepted quotes: {0}',
    open: 'View',
  },

  mailStatus: {
    sent: 'Email sent',
    sentHint: 'The mail server accepted the email. It can take a few minutes to reach the customer.',
    failed: 'Email not sent',
    open: 'Sending not finished',
  },

  notifications: {
    title: 'Notifications',
    subtitle: 'News and the sending of emails.',
    count: 'emails',
    columns: {
      type: 'Trigger',
      reference: 'Reference',
      status: 'Status',
      recipient: 'Recipient',
      attempts: 'Attempts',
      created: 'Created',
      lastAttempt: 'Last attempt',
    },
    status: {
      Pending: 'Pending',
      Sending: 'Sending',
      Sent: 'Sent',
      Failed: 'Failed',
    },
    type: {
      NewWebsiteLead: 'New website enquiry',
      AngebotSubmittedForReview: 'Quote submitted for review',
      AngebotChangesRequested: 'Changes requested on a quote',
      AngebotReady: 'Quote to the customer',
      InvoiceReady: 'Invoice to the customer',
      AngebotDecision: "Customer's decision",
    },
    retry: 'Send again',
    retryTitle: 'Send this notification again?',
    retryBody:
      'Only the email is sent again. The underlying business operation is never repeated. The recipient is resolved afresh.',
    retrySent: 'The email was sent.',
    retryFailed: 'Sending failed again. The attempt has been recorded.',
    noRecipient: 'Not resolved',
    sendingHint:
      'A record can be left in “Sending” if an attempt was interrupted. Sending again is then the only way to finish it.',
    failure: {
      preparation: 'The email could not be prepared. Check the customer\'s contact details.',
      transport: 'The mail server could not be reached or refused the message.',
      unknown: 'Sending failed.',
    },
    entity: {
      Lead: 'Enquiry',
      Angebot: 'Quote',
      Invoice: 'Invoice',
    },
  },

  backup: {
    title: 'Backup',
    subtitle: 'Backs up the database and every uploaded photo to the backup folder.',
    last: 'Last backup',
    never: 'None yet',
    backUpNow: 'Back up now',
    running: 'Backing up …',
    done: 'Backup created.',
    notConfigured: 'No backup folder is set up on this computer.',
    hint: 'The last 8 backups are kept. A backup changes no data.',
    columns: { file: 'File', created: 'Created', size: 'Size' },
    overdue: 'The last backup is too old, or there is none yet. Please back up now.',
    notVerified:
      'The backup was written but could not be verified. Do not rely on this file, and back up again.',
  },

  users: {
    title: 'Users',
    subtitle:
      'Create, deactivate and reactivate site-management accounts and reset their passwords. Office accounts are managed only through the provisioning tool.',
    count: 'Accounts',
    newInspector: 'New site-management account',
    columns: {
      name: 'Name',
      email: 'Email',
      role: 'Role',
      status: 'Status',
      created: 'Created',
    },
    role: {
      Admin: 'Office',
      Inspector: 'Site management',
      Unassigned: 'No role',
    },
    active: 'Active',
    inactive: 'Deactivated',
    mustChange: 'Password change pending',
    toolManaged: 'Tool only',
    deactivate: 'Deactivate',
    reactivate: 'Reactivate',
    resetPassword: 'Reset password',
    createTitle: 'Create a site-management account',
    createBody:
      'The account receives the site-management role. The temporary password must be changed at the first sign-in.',
    name: 'Name',
    email: 'Email address',
    temporaryPassword: 'Temporary password',
    generate: 'Generate again',
    passwordHandover:
      'Pass the password on in person or by phone. It is not shown again once this dialog closes.',
    policy: 'At least 12 characters, with upper- and lower-case letters, a digit and a symbol.',
    required: 'Required.',
    created: 'The account was created.',
    deactivateTitle: 'Deactivate account?',
    deactivateBody:
      'The person can no longer sign in, and every session is ended. Access tokens already issued stay valid until they expire (15 minutes by default). Assigned work stays assigned.',
    openWorkTitle: 'Work still open',
    openLeads: 'Open enquiries',
    openInspections: 'Open site visits',
    activeAngebote: 'Active quotes',
    openWorkLoading: 'Loading open work …',
    openWorkUnavailable: 'The open work could not be loaded.',
    deactivated: 'The account was deactivated.',
    remove: 'Delete',
    removeTitle: 'Delete site manager?',
    removeBody:
      'For staff who have left the company. The person can no longer sign in and disappears from this list. Their past site visits and quotes keep their name. Their email address becomes free again. This cannot be undone.',
    removeBlocked:
      'Not possible yet: assign the open enquiries and site visits to another site manager first.',
    removedDeleted: 'The account was deleted.',
    removedHidden: 'The account was removed. The past site visits and quotes are kept.',
    reactivateTitle: 'Reactivate account?',
    reactivateBody: 'The person can sign in again with their existing password.',
    reactivated: 'The account was reactivated.',
    resetTitle: 'Reset password?',
    resetBody:
      'The current password stops working and every session is ended. The temporary password must be changed at the next sign-in. Access tokens already issued stay valid until they expire (15 minutes by default).',
    resetDone: 'The password was reset.',
    errors: {
      policy: 'The password does not meet the requirements.',
      wrongCurrent: 'The current password is not correct.',
      email: 'The email address is not valid.',
      duplicate: 'An account with this email address already exists.',
      stale: 'The account changed in the meantime. The list has been reloaded.',
      forbidden: 'You do not have permission for this action.',
      generic: 'The action could not be completed.',
    },
  },

  account: {
    title: 'Change password',
    subtitle: 'Change the password of your own account.',
    forcedTitle: 'Please choose a new password',
    forcedBody:
      'Your account was set up or reset with a temporary password. You need to choose your own password before you can continue.',
    currentPassword: 'Current password',
    newPassword: 'New password',
    confirmPassword: 'Repeat new password',
    mismatch: 'The two entries do not match.',
    submit: 'Change password',
    submitting: 'Saving …',
    changed: 'Your password was changed. Other sessions have been ended.',
  },

  leadStatus: {
    New: 'New',
    InspectionScheduled: 'Visit scheduled',
    InspectionDone: 'Visit done',
    AngebotInProgress: 'Quote in progress',
    AngebotSent: 'Quote sent',
    Won: 'Won',
    Lost: 'Lost',
    Disqualified: 'Not pursued',
  },

  leadDisqualificationReason: {
    SpamOrInvalid: 'Spam or invalid',
    Duplicate: 'Duplicate enquiry',
    Unreachable: 'Customer unreachable',
    CustomerWithdrew: 'Customer withdrew',
    DeclinedByCompany: 'Declined by us',
  },

  leadSource: {
    Website: 'Website',
    Phone: 'Phone',
    Email: 'Email',
    Kleinanzeigen: 'Kleinanzeigen',
  },

  filters: {
    allLeads: 'All except not pursued',
    legend: 'Filters',
    status: 'Status',
    allStatuses: 'All statuses',
    inspector: 'Site management',
    from: 'From',
    to: 'To',
  },

  paging: {
    of: 'of',
    page: 'Page',
    previous: 'Previous',
    next: 'Next',
    showing: '{0}–{1} of {2}',
  },

  units: {
    m2: 'm²',
    Stk: 'pcs',
    lfm: 'lin. m',
    pauschal: 'lump sum',
    m: 'm',
  },

  formats: {
    date: 'd MMM yyyy',
    dateTime: 'd MMM yyyy · HH:mm',
    time: 'HH:mm',
    weekday: 'EEEE, d MMM',
    month: 'LLL',
  },

  language: {
    label: 'Language',
    de: 'DE',
    en: 'EN',
  },

  a11y: {
    loading: 'Loading content',
  },

  connection: {
    title: 'No connection',
    body:
      'The server cannot be reached right now. You are still signed in. Work continues here as soon as the connection is back.',
  },

  unsaved: {
    title: 'Unsaved input',
    body: 'What you entered on this page has not been saved. If you continue, it is lost.',
    inDialog: 'Discard your input?',
    keep: 'Keep editing',
    discard: 'Discard',
  },

  titles: {
    login: 'Sign in',
    cockpit: 'Cockpit',
    leads: 'Enquiries',
    notebook: 'Notebook',
    inspections: 'Site visits',
    angebote: 'Quotes',
    invoices: 'Invoices',
    projects: 'Projects',
    catalog: 'Catalog',
    notifications: 'Notifications',
    users: 'Users',
    backup: 'Backup',
    changePassword: 'Change password',
    connection: 'No connection',
  },

  receivables: {
    heading: 'Receivables',
    subheading: 'Sent invoices that are not paid yet. Drafts do not count.',
    open: 'Open',
    notDue: 'Not due yet',
    overdue: 'Overdue',
    nothingOpen: 'No open invoices.',
    issued: 'Issued in {0}',
    paid: 'Paid in {0}',
    voided: 'Voided in {0}',
    drafts: 'Drafts ({0})',
    failed: 'The receivables could not be loaded.',
  },

  timeline: {
    heading: 'History',
    hint: 'What has happened so far, newest first.',
    empty: 'Nothing recorded yet.',
    showAll: 'Show all {0} entries',
    openProject: 'Open project',
    unknown: 'Record changed',
    customer: 'Customer',
    system: 'Automatic or through the website',
    actions: {
      LeadCreated: 'Enquiry received',
      LeadContactDetailsUpdated: 'Contact details changed',
      LeadNotesUpdated: 'Notes changed',
      LeadInspectorAssigned: 'Site manager assigned',
      LeadDisqualified: 'No longer pursued',
      InspectionScheduled: 'Site visit scheduled',
      InspectionRescheduled: 'Site visit moved',
      InspectionReassigned: 'Site visit reassigned',
      InspectionDone: 'Site visit completed',
      InspectionReopened: 'Site visit reopened',
      AngebotCreated: 'Quote started',
      AngebotEditedByAdmin: 'Quote edited by the office',
      AngebotSubmittedForReview: 'Quote submitted for review',
      AngebotReturnedForCorrection: 'Quote opened for correction',
      AngebotChangesRequested: 'Changes requested for quote',
      AngebotApproved: 'Quote approved',
      AngebotSent: 'Quote sent to the customer',
      AngebotLinkReissued: 'New customer link for quote',
      AngebotRevised: 'New revision created for quote',
      AngebotCustomerApproved: 'Quote accepted by the customer',
      AngebotCustomerRejected: 'Quote rejected by the customer',
      ProjectCreated: 'Project created',
      ProjectPutOnHold: 'Project paused',
      ProjectResumed: 'Project resumed',
      ProjectCompleted: 'Project completed',
      CustomerAddressCorrected: 'Billing address changed',
      InvoiceCreated: 'Invoice created:',
      InvoiceSent: 'Invoice sent:',
      InvoicePaid: 'Invoice paid:',
      InvoiceVoided: 'Invoice voided:',
    },
  },

  search: {
    title: 'Search',
    hint: 'Search customers, quotes, projects and invoices at once.',
    label: 'Name, phone, address or number',
    shortcut: 'Ctrl K',
    tooShort: 'Enter at least {0} characters.',
    nothing: 'Nothing found for “{0}”.',
    showAll: 'Show all {0}',
  },
};
