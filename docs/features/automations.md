# Automations

An automation does a recurring step of the office's work with a customer and shows in one chart how far each customer got. The first one, „Fotos vor der Fahrt“, collects photos and facts from a customer before somebody drives there. WerkFlow KI is a different feature ([AI automations](ai-automations.md)).

## Current Product Baseline

Admin and Büro of a released organization give a customer a photo link and follow the customer on „Automationen“ (`/automationen`). The customer opens the link on a phone (`/fotos`), without an account, and sends the request with address and phone number. It becomes an Anfrage. The server takes photos for a case, but the page does not ask for any yet (werk-flow/werkflow-planning#1277).

- **Release.** WerkFlow releases the automations to one organization at a time, in the database; no role inside the organization can. Without the release the organization has no sidebar entry, the page answers "not found", every action refuses, and the start-up of a member without a released organization carries no label, icon or script of the feature. When a release ends, the cases stay stored and nobody reaches them.
- **Roles.** Admin and Büro see and do the same. A field worker gets no entry and lands on the dashboard; every action refuses them.
- **Chart.** Five stages in a row, each with its number of customers: „Link gesendet“, „Geöffnet“, „Fotos da“, „KI hat geprüft“, „Bereit“. A press on a stage lists its customers below, newest first, one page at a time; the address keeps the stage. On a desktop the chart moves by dragging and with the arrow keys, and „Zurück zur Mitte“ brings it back. On a phone it is a list from top to bottom. The numbers and the list move by themselves when a case changes. When that refresh fails, the last customers stay in sight with a retry.
- **Stage.** A case stores when each stage was reached, never the stage. It stands at the furthest one it reached, so a skipped check holds nobody back.
- **„Neuer Link“.** The office enters the customer's name and, if it has one, the phone number. „Link erstellen“ stores the case and shows the finished message once. A repeat after a lost answer adds no second customer; it gives the same one a fresh link.
- **Handing on.** WerkFlow sends nothing. WhatsApp, E-Mail and, on a phone, SMS open the office's own app with the message; „Kopieren“ copies it. For a call there is a short address with a code to read out. The message says „Sie“, names the business and its phone number from the document profile, and does not name the customer.
- **Link and code.** A link holds for 14 days. A code has 8 signs without look-alikes and holds for 24 hours. A further link never ends an earlier one. The database holds both only as hashes, the code's keyed, so the app cannot show one a second time. The link's secret stands after the `#` of its address, so no server log and no link preview receives it.
- **„Erinnern“.** A customer who has sent no photo two days after the latest link gets the button „Erinnern“: a further link with a message that asks again. Before that, „Neuer Link“ stands in the row's menu. A customer who has sent everything gets no further link.
- **„Löschen“.** The office deletes a case for good, with its links, codes and photos, as long as no Anfrage came out of it.
- **Limits.** One organization creates 500 links in 24 hours; the refusal says so.
- **The customer's page.** It says „Sie“. The gas warning stands first and waits for no server. Then come the topic, at most three questions with a field for the customer's own words, and address and phone. Every answer can be left out: „Trotzdem weiter“ and, after a gap was named once, „Trotzdem senden“. The page shows the business's name and phone number and nothing the office wrote about the customer. It names no cause and asks nobody to open a device.
- **What is stored of a photo.** The server accepts only a complete JPEG of at most 6 MB, whatever the file is called, removes the location and every other metadata, and deletes the original. The key comes from the link's own case. An upload that breaks off goes with the storage purge.
- **Photos before sending.** A new photo replaces the previous one for the same motif and topic. The first moves the case to „Fotos da“. Removing the last moves it back. A late upload cannot restore a photo the customer removed or replaced. Sending keeps only the chosen topic's photos as documents of the Anfrage. Each name includes the motif and the Anfrage number. The [library](document-management.md#current-product-baseline) numbers duplicate names. A sent case takes no photo and gives none back.
- **„Vom Kunden“.** The library names the customer, not a member, as the one who uploaded such a photo. Its organization export leaves „Hochgeladen von (ID)“ empty. A later version and a copy name the member who made them.
- **Photo limits.** One link takes 30 photos in an hour, one case 60 and one organization 2,000 in 24 hours. Each refusal names its limit. After a lost reply, the customer can still confirm a stored photo at the upload limit. The page limits still apply.
- **Draft.** Until it is sent, the entry stays in the browser tab, so a reload keeps it. Sending clears it.
- **Code.** `/fotos` without a link asks for the code. A code works once and turns into a link of its own; a repeat of the same press after a lost answer gets the same link.
- **Sent.** The case becomes one open Anfrage with number and history entry „Vom Kunden geschickt“, and Büro finds it under „Aufgaben“. The caller is the name the office gave the case; without a number from the customer it takes the office's. A second press or a second link of the same case makes no second Anfrage and changes nothing on the first; the page then asks the customer to call about a later change. From then on every link of the case shows only that everything arrived.
- **Dead links.** An unknown, expired or used link or code and one of an organization whose release ended get the same answer, and the page offers the code field.
- **Limits of the page.** One client address calls the server 300 times an hour and tries 30 codes, one link is used 60 times an hour, one organization's links 5,000 times in 24 hours. A dead link counts for no organization. Each refusal names its limit, and a limiter that cannot decide refuses.
- **Organization export.** It holds the cases and the photos of a sent one, never the release, a link's hash or a photo nobody sent.

The browser learns only that a case changed. The server reads the customer, after it checked role, organization and release.

### Current limits

- „Datenschutz“ on the customer's page is a marked draft (werk-flow/werkflow-planning#1281).
- Photos nobody sent stay with their case until the office deletes it (werk-flow/werkflow-planning#1281).
- Nothing deletes a case on time yet. The owner set 90 days after a case is closed (werk-flow/werkflow-planning#1281).
- The WhatsApp button hands the whole message, its link included, to WhatsApp in an address, before the office presses „Senden“ there.
- A phone number written with one leading zero counts as a German one. For a number without a country code or a leading zero, WhatsApp asks for the contact.
