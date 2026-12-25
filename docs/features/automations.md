# Automations

An automation does a recurring step of the office's work with a customer and shows in one chart how far each customer got. The first one, „Fotos vor der Fahrt“, collects photos and facts from a customer before somebody drives there. WerkFlow KI is a different feature ([AI automations](ai-automations.md)).

## Current Product Baseline

Admin and Büro of a released organization give a customer a photo link and follow the customer on „Automationen“ (`/automationen`). The customer opens the link on a phone (`/fotos`), without an account, adds the photos the page asks for and sends the request with address and phone number. It becomes an Anfrage with those photos.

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
- **The customer's page.** It says „Sie“. The gas warning stands first and waits for no server. Then come the topic, its two or three photos, at most three questions with a field for the customer's own words, and address and phone. Every answer can be left out: „Trotzdem weiter“ and, after a gap was named once, „Trotzdem senden“. The page shows the business's name and phone number and nothing the office wrote about the customer. It names no cause and asks nobody to open a device.
- **Photo steps.** Each step asks for one photo and shows a drawn example. The phone's own dialog offers camera and gallery. The phone shrinks the photo to 2,560 px on its long edge, so small print stays readable, and uploads it while the customer goes on. A photo that breaks off is sent again when the connection returns or on „Noch einmal übertragen“; a finished one stays. A photo the server refused is never sent again: the page asks for another one, or at a limit leads on without it. „Foto entfernen“ takes a photo back until the request is sent. After a reload a tick stands for each photo that arrived, without the picture. The page never says what a photo shows.
- **What is stored of a photo.** The server accepts only a complete JPEG of at most 6 MB, whatever the file is called, removes the location and every other metadata, and deletes the original. The key comes from the link's own case. An upload that breaks off goes with the storage purge.
- **Photos before sending.** The office sees how many photos arrived, never the photos. A photo belongs to one motif of one topic; a new one takes its place. The first one moves the case to „Fotos da“; removing the last one moves it back. Sending turns the photos of the chosen topic into documents of the Anfrage, named after what they were asked for, and drops the photos of a topic the customer left. A sent case takes no photo and gives none back.
- **„Vom Kunden“.** The library names the customer, not a member, as the one who uploaded such a photo. Its organization export leaves „Hochgeladen von (ID)“ empty. A later version and a copy name the member who made them.
- **Photo limits.** One link takes 30 photos in an hour, one case 60 and one organization 2,000 in 24 hours. Each refusal names its limit, and the customer can go on without the photo.
- **Draft.** Until it is sent, the entry stays in the browser tab, so a reload keeps it. Sending clears it. If another tab already sent the request, a tab that still holds an entry says that a later change needs a call.
- **Code.** `/fotos` without a link asks for the code. A code works once and turns into a link of its own; a repeat of the same press after a lost answer gets the same link.
- **Sent.** The case becomes one open Anfrage with number and history entry „Vom Kunden geschickt“, and Büro finds it under „Aufgaben“. The caller is the name the office gave the case; without a number from the customer it takes the office's. A second press or a second link of the same case makes no second Anfrage and changes nothing on the first; the page then asks the customer to call about a later change. From then on every link of the case shows only that everything arrived.
- **Dead links.** An unknown, expired or used link or code and one of an organization whose release ended get the same answer, and the page offers the code field.
- **Limits of the page.** One client address calls the server 300 times an hour and tries 30 codes, one link is used 60 times an hour, one organization's links 5,000 times in 24 hours. A dead link counts for no organization. Each refusal names its limit, and a limiter that cannot decide refuses.
- **Organization export.** It holds the cases and the photos of a sent one, never the release, a link's hash or a photo nobody sent.

The browser learns only that a case changed. The server reads the customer, after it checked role, organization and release.

### Current limits

- „Datenschutz“ on the customer's page is a marked draft (werk-flow/werkflow-planning#1281).
- A browser that cannot open a HEIC photo, as on many Android phones, asks for another one. An iPhone hands over a JPEG or opens HEIC itself.
- Photos nobody sent stay with their case until the office deletes it (werk-flow/werkflow-planning#1281).
- Nothing deletes a case on time yet. The owner set 90 days after a case is closed (werk-flow/werkflow-planning#1281).
- The WhatsApp button hands the whole message, its link included, to WhatsApp in an address, before the office presses „Senden“ there.
- A phone number written with one leading zero counts as a German one. For a number without a country code or a leading zero, WhatsApp asks for the contact.
