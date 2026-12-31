# KPI definitions

The figures on the Reports screen, in the CSV export and in the MCP tool `get_kpis` come from
[`src/server/modules/kpis.ts`](../src/server/modules/kpis.ts), except the three numbers of
[Needs action](#needs-action), which come from the services of each list. This page says what each one means. If you
change a formula, change this page in the same commit.

## Rules for all of them

- **Period.** Clinic calendar days, both ends included, in the clinic's time zone. "90 days" is today and the 89 days
  before it.
- **Comparison.** The period of the same length that ends the day before this one starts.
- **Money.** Integer cents, VAT included, after the discount and without the part the insurer pays.
- **Nothing to divide by.** A rate over zero cases is shown as "–", never as 0 %.
- **Cohorts.** Acceptance looks at the quotes _presented_ in the period, whenever they were accepted. Recent periods
  start low and rise as patients decide.

## Needs action

The block at the top of Reports. Its three numbers are of today: they do not follow the period selector or the from/to
dates. They are not computed in `kpis.ts` but by the services of each list, so the number and the list it opens always
agree.

| Line                                               | Counts                                                                                                                                                                               | Opens                             | Comes from                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | --------------------------------------------------- |
| **Quotes with no answer for more than 7 days**     | Plans in stage presented or negotiation presented more than 7 days (7 × 24 h) ago. Needs `plans:read` and `money:read`                                                               | `/pipeline?board=plans&waiting=1` | `quotesWaitingCount` in `boards.ts`                 |
| **Leads with no first answer after {minutes} min** | Leads in stage new with no first answer that arrived more than the clinic's lead answer limit ago (minutes, set in settings). The same count as the Today screen. Needs `leads:read` | `/leads?late=1`                   | `waitingLeads` (its `late` count) in `leads.ts`     |
| **Overdue recalls**                                | Active check-up schedules due before today, in the clinic's time zone, for patients who are not archived. It counts schedules, not patients. Needs `recall:read`                     | `/recall?view=overdue`            | `recallCounts` (its `overdue` count) in `recall.ts` |

A line at zero is shown muted, as a "nothing to do" sentence with no link. A line the user may not read is not shown. An external dentist counts only
their own plans and patients.

## Headline figures

| Figure                   | Formula                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| **Acceptance in euros**  | Accepted euros of the quotes presented in the period ÷ euros presented in the period                                        |
| **Acceptance in quotes** | Quotes presented in the period that were accepted, in full or in part ÷ quotes presented                                    |
| **New patients**         | Different people whose first visit in the period was attended                                                               |
| **First response time**  | Median minutes from a lead's arrival to the first contact, over the leads of the period that have one                       |
| **First visits kept**    | First visits attended ÷ (attended + no-show + late cancellation)                                                            |
| **Accepted and started** | Plans accepted in the period with at least one treatment done ÷ plans accepted in the period                                |
| **Work done**            | Price of the accepted treatments marked as done in the period                                                               |
| **Collected**            | Payments received in the period, by date received, without cancelled ones                                                   |
| **No-show rate**         | No-shows ÷ (attended + no-shows), all kinds of visit                                                                        |
| **Check-ups up to date** | Active check-up schedules not overdue ÷ all active ones, for patients who are not archived. Today's value, not the period's |

A quote accepted in part counts as one accepted quote, and only the accepted treatments count in euros. That is why both
acceptance figures sit side by side: a clinic can close many small quotes and lose the large ones.

## Acceptance by size of quote

The same two rates, split by the patient's total for the quote:

| Band             | From (included) | To (not included) |
| ---------------- | --------------- | ----------------- |
| Under 300 €      | 0 €             | 300 €             |
| 300 to 1,500 €   | 300 €           | 1,500 €           |
| 1,500 to 5,000 € | 1,500 €         | 5,000 €           |
| 5,000 € or more  | 5,000 €         | –                 |

The bands together hold every quote presented in the period.

## By source

For the leads that arrived in the period, grouped by where they came from:

- **Leads**: how many arrived.
- **First visits**: how many ever booked one.
- **Patients**: how many attended it.
- **Accepted**: euros accepted by those people, whenever they accepted.
- **Cost per patient**: spend on that source in the months the period touches ÷ patients. Spend is typed in by month, so
  use whole months to compare sources.

## By dentist and by coordinator

Quotes presented in the period, grouped by the responsible dentist or by the person who presented them, with both
acceptance rates.

## Why quotes are lost

Quotes rejected in the period, by the reason given when they were closed, with their total.

## Open plans today

Plans in each open stage right now. Accepted plans count their accepted euros; the rest, their total.
