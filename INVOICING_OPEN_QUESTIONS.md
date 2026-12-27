# INVOICING_OPEN_QUESTIONS.md — What the Company and Its Tax Adviser Must Decide

**Status:** Living document, 2026-12-25. It decides nothing. It lists what RenoTrack does today, what the documents ask for, and which questions belong to the company or its tax adviser. **It is no tax or legal advice**; the sources were read on that date. **Updated 2026-12-27:** the adviser is away, and Q1, Q3, Q4, Q5, Q11 were decided from published sources (`ARCHITECTURE_DECISIONS.md` D166). The adviser should still confirm them.

---

## 1. Partial payments, DATEV and payment reminders

| | Documented requirement | Today | Needs a decision |
|---|---|---|---|
| **Several invoices per project** | FR-8.1, BR-3 | Built | No |
| **Several payments for one invoice** | None. FR-8.4 asks for "mark as Paid"; `ERD.md` says one payment per invoice is expected in v1 | Full payment only: `MarkPaid` takes no amount. The database already allows several payments | **Company:** does this happen often enough? What does the status say in between, and who may correct a payment? |
| **DATEV** | None | A CSV list of issued invoices (D135). It is not a DATEV file | **Tax adviser:** see §1.1 |
| **Payment reminders** | None. FR-9 lists no such email | Overdue invoices are shown (D124). Nothing is sent and no fee is charged | **Company:** see §1.2 |

None of the three is required for v1. **None was built, because each changes a business rule.** Suggested order: partial payments first, because the reminders and the DATEV export both depend on the open amount.

### 1.1 Questions for a DATEV export

1. Is a list enough, or does the adviser want a DATEV posting batch? A list needs no more work.
2. Adviser number, client number, start of the fiscal year, length of the account numbers.
3. Chart of accounts (SKR03 or SKR04), and the revenue account and tax key for each VAT rate in use.
4. One collective account for all customers, or one account per customer?
5. Accounting on invoices issued (*Soll*) or on payments received (*Ist*)? With *Ist*, payments must be exported too.
6. Do the invoice PDFs go along, and how are voided invoices posted?

### 1.2 Questions for payment reminders

1. Should RenoTrack write them, or only show which invoices need one?
2. How many levels, how many days apart, and does an Admin confirm each one? Suggested: yes, always.
3. Fees and interest. Interest is 5 percentage points above the base rate for consumers and 9 between businesses [4]. The reminder that puts the customer in default cannot itself be charged [4].
4. **A consumer is in default 30 days after the invoice only if the invoice says so** [4]. RenoTrack's invoice prints the due date and no such sentence. Should it?

---

## 2. What the invoice prints today

| § 14 (4) UStG [3] | On the PDF | Open |
|---|---|---|
| Names and addresses of both | Yes. Sending is refused without the customer's address | – |
| Tax number or VAT id | Yes. Generation is refused without one of them | – |
| Date and consecutive number | Yes, by German time (D111) | **Q1** |
| Quantity and kind of the service | One description, quantity always "1,00 psch." | **Q2** |
| Date or period of the service | Yes, or the sentence that it is an advance payment | Decided (Q3) |
| Net, VAT rate, VAT, gross, per rate | Yes, each rate on its own line | – |
| Two-year retention notice for private customers | Yes, on every invoice | Decided (Q4) |
| Unchanged original kept | Yes, the PDF as sent, with no way to delete it (BR-15) | **Q8** |

---

## 3. Checklist for the tax adviser

- [x] **Q1 Numbers** (decided: gaps are allowed, a number must only be unique [3]). Is `RE-YYYY-NNNNN` acceptable, with gaps where a reservation was not used and a voided invoice that keeps its number?
- [ ] **Q2 Description.** Is one free text with "1,00 psch." enough, together with the accepted Angebot, or must the lines appear?
- [x] **Q3 Service date** (decided: the forms ask for it, D166). Should RenoTrack refuse to send an invoice without one? It is required except for an advance payment whose date is not fixed yet [3].
- [x] **Q4 Retention notice** (decided). For work on a property, an invoice to a private customer must say that it is to be kept for two years [3]. **Printed on every invoice since D166.** The law prescribes no wording.
- [x] **Q5 Advance, partial and final invoices** (decided: an invoice without a service date says that it is an advance payment, and an invoice for the rest may leave out the earlier ones, D166). RenoTrack has one kind of invoice. A final invoice does not list earlier payments and their VAT. Is that needed for the company's projects?
- [ ] **Q6 Reverse charge (§ 13b).** Does the company work for other construction companies? Then the invoice shows no VAT and carries "Steuerschuldnerschaft des Leistungsempfängers" [3]. RenoTrack has no such text.
- [ ] **Q7 Rates of 0 % and 7 %.** RenoTrack offers them and prints no reason. An exemption must be explained on the invoice [3]. When may staff use them at all?
- [ ] **Q8 Storage.** Invoices must be kept for eight years [3]. Is the archive with its daily backup enough for GoBD, and who writes the description of the procedure?
- [ ] **Q9 Correcting by void and reissue** (BR-9). Does a voided invoice need a cancellation document for the customer? RenoTrack marks it and sends none.
- [ ] **Q10 Labour costs.** Private customers can deduct them (§ 35a EStG) if the invoice shows them separately. Does the company want that?
- [x] **Q11 E-Rechnung** (decided: private customers only, so nothing to build). See §4.
- [ ] **Q12 Approval of a printed sample.** One invoice each with one rate, two rates, a service period and a long text.

---

## 4. E-Rechnung

**The rules** [1][2]:

| From | Applies to |
|---|---|
| 1 January 2025 | Every business in Germany must be able to **receive** one. A mailbox is enough to begin with |
| **1 January 2027** | Businesses whose total turnover in 2026 was **above 800,000 €** must **issue** them to other businesses |
| 1 January 2028 | All businesses must issue them to other businesses |

- **Invoices to private customers are not covered**, nor are invoices up to 250 €.
- **An ordinary PDF is not an E-Rechnung.** It needs XRechnung or a suitable ZUGFeRD profile.
- Until the end of 2027, a business below the limit may send a PDF if the customer agrees.
- For construction work, the structured part may name the trades and their totals, with the detailed list as an embedded attachment [2].

**RenoTrack issues ordinary PDFs only.** So:

| The company | What follows |
|---|---|
| Works for private customers only | Nothing to build. Confirm it with the adviser |
| Has business customers, 2026 turnover up to 800,000 € | PDF with the customer's consent until the end of 2027. Build it during 2027 |
| **Has business customers, 2026 turnover above 800,000 €** | **RenoTrack must not issue those invoices for services from 1 January 2027 on.** Use other software for them until it is built |

**Questions:** What was the total turnover in 2026? Which customers are businesses, landlords or property managers? RenoTrack does not record whether a customer is a business. Does a public authority require XRechnung?

**If it is needed**, it is a slice of its own: customer type and VAT id, ZUGFeRD (the same PDF with the data inside), checked with the official validator, and kept in the archive as sent.

---

## Sources

1. DIHK, *E-Rechnung: 2027 endet für größere Betriebe die allgemeine Übergangsfrist* — https://www.dihk.de/de/serviceportal/fuer-gewerbetreibende-unternehmer/recht-regeln-und-sicherheit/e-rechnung-2027-endet-fuer-groessere-betriebe-die-allgemeine-uebergangsfrist--194590
2. IHK zu Essen, *E-Rechnung für inländische B2B-Umsätze* — https://www.ihk.de/meo/recht-und-steuern/steuerrecht/umsatzsteuer/e-rechnung-ab-01-01-2025-6277246
3. IHK Hannover, *Pflichtangaben in Rechnungen* — https://www.ihk.de/hannover/hauptnavigation/recht/steuerrecht/umsatzsteuer/umsatzsteuer-national2/pflichtangaben-in-rechnungen-5217552
4. IHK zu Essen, *Mahnung und Verzug* — https://www.ihk.de/meo/recht-und-steuern/insolvenzrecht/mahnung-und-verzug-2096584

The questions in §1.1 and Q10 come from general knowledge and not from these sources.
