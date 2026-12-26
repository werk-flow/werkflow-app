# Automations

An automation does a recurring step of the office's work with a customer and shows in one chart how far each customer got. The first one, „Fotos vor der Fahrt“, collects photos and facts from a customer before somebody drives there. WerkFlow KI is a different feature ([AI automations](ai-automations.md)).

## Current Product Baseline

Admin and Büro of a released organization give a customer a photo link and follow the customer on „Automationen“ (`/automationen`). The page behind the link does not exist yet, so no customer can send photos and no case leaves the first stage by itself (werk-flow/werkflow-planning#1277).

- **Release.** WerkFlow releases the automations to one organization at a time, in the database; no role inside the organization can. Without the release the organization has no sidebar entry, the page answers "not found", every action refuses, and the start-up of a member without a released organization carries no label, icon or script of the feature. When a release ends, the cases stay stored and nobody reaches them.
- **Roles.** Admin and Büro see and do the same. A field worker gets no entry and lands on the dashboard; every action refuses them.
- **Chart.** Five stages in a row, each with its number of customers: „Link gesendet“, „Geöffnet“, „Fotos da“, „KI hat geprüft“, „Bereit“. A press on a stage lists its customers below, newest first, one page at a time; the address keeps the stage. On a desktop the chart moves by dragging and with the arrow keys, and „Zurück zur Mitte“ brings it back. On a phone it is a list from top to bottom. The numbers and the list move by themselves when a case changes. When that refresh fails, the last customers stay in sight with a retry.
- **Stage.** A case stores when each stage was reached, never the stage. It stands at the furthest one it reached, so a skipped check holds nobody back.
- **„Neuer Link“.** The office enters the customer's name and, if it has one, the phone number. „Link erstellen“ stores the case and shows the finished message once. A repeat after a lost answer adds no second customer; it gives the same one a fresh link.
- **Handing on.** WerkFlow sends nothing. WhatsApp, E-Mail and, on a phone, SMS open the office's own app with the message; „Kopieren“ copies it. For a call there is a short address with a code to read out. The message says „Sie“, names the business and its phone number from the document profile, and does not name the customer.
- **Link and code.** A link holds for 14 days. A code has 8 signs without look-alikes and holds for 24 hours. A further link never ends an earlier one. The database holds both only as hashes, the code's keyed, so the app cannot show one a second time. The link's secret stands after the `#` of its address, so no server log and no link preview receives it.
- **„Erinnern“.** A customer who has sent no photo two days after the latest link gets the button „Erinnern“: a further link with a message that asks again. Before that, „Neuer Link“ stands in the row's menu. A customer who has sent everything gets no further link.
- **„Löschen“.** The office deletes a case for good, with its links and codes, as long as no Anfrage came out of it.
- **Limits.** One organization creates 500 links in 24 hours; the refusal says so.
- **Organization export.** It holds the cases, never the release or a link's hash.

The browser learns only that a case changed. The server reads the customer, after it checked role, organization and release.

### Current limits

- Nothing deletes a case on time yet. The owner set 90 days after a case is closed (werk-flow/werkflow-planning#1281).
- The WhatsApp button hands the whole message, its link included, to WhatsApp in an address, before the office presses „Senden“ there.
- A phone number written with one leading zero counts as a German one. For a number without a country code or a leading zero, WhatsApp asks for the contact.
