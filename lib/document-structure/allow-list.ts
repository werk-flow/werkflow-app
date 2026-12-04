// The words the structure probe shows verbatim, sorted (de collation) and
// reviewed: German function words, form and field labels of SHK documents,
// units, months, weekdays and trade terms. No proper noun, no brand name, no
// entry of the name deny-list (allow-list.test.ts). Every other word becomes
// a placeholder. Add a word only when it can never identify a person.

export const ALLOW_LIST_ENTRIES: readonly string[] = `
% °C € ab aber Abfluss Abgas Abgasanlage Abgasleitung Abgasmessung Abgastemperatur Abgaswerte
abgerechnet Abgleich Ablauf Abluft Abnahme Abnahmeprotokoll Abrechnung Abschlag Abschläge
Abschlagsrechnung Abschlagszahlung Absperrventil Abwasser acht Adresse AG AGB alle allem allen aller
alles als also Altbau alte alten Alternativposition Aluminium am Amtsgericht an anbei anbieten
andere anderen anders Anfahrt Anfahrtspauschale Angebot Angebote angeboten Angebots-Nr.
Angebotsabgabe Angebotsannahme Angebotsdatum Angebotsgültigkeit Angebotsnummer Angebotssumme
angeschlossen Anlage Anlagen Anlagendaten Anlagendruck Anlagennummer Anlagenstandort Anmerkung
Anmerkungen Annahme Anschluss Anschlüsse Anschrift Ansprechpartner Ansprechpartnerin Anzahlung
Anzahlungen Apr. April Arbeitsauftrag Arbeitsbericht Arbeitslohn Arbeitsnachweis Arbeitsstunden
Arbeitszeit Arbeitszeiten Armatur Armaturen Art.-Nr. Artikel Artikel-Nr. Artikelnummer auch auf
Auftrag Aufträge Auftraggeber Auftragnehmer Auftrags-Nr. Auftragsbestätigung Auftragsdatum
Auftragserteilung Auftragsnummer Aug. aus Ausbau Ausdehnungsgefäß Ausführung Ausführungstermin
Ausführungszeitraum ausgebaut ausgeführt ausschließlich Ausschreibung Ausschreibungen Außenfühler
Außengewinde Außerbetriebnahme Austausch Auszubildender Azubi Bad Bäder Badewanne Badsanierung Bank
Bankverbindung bar Barzahlung Bauherr Bauherrin Baujahr Bauleiter Bauleitung Baustelle Baustellen
Bauvorhaben Bearbeiter beauftragt Becken Bedarfsposition Bedingungen Befestigungsmaterial Befüllung
Beginn bei beiliegend beim Beleg Belegdatum Belegnummer Bemerkung Bemerkungen berechnet bereits
Beschreibung bestätigen bestätigt Bestellnummer bestellt Bestellung Betrag Beträge Betreff Betrieb
bezahlt Bezeichnung BGB BIC bieten Bieter Bieterangaben Bindefrist bis bitte Blatt Boden Bogen
Bohrung Boiler Branche Breite Brenner Brennwert Brennwertkessel Brennwerttherme Brutto Bruttobetrag
BV bzw bzw. ca. circa cm CO Co. CO2 da dabei Dach Dachboden dafür daher Damen damit Dämmung Dank
danke dann darf darum das dass Datum Dauer davon dazu Debitor Debitorennummer Decke defekt dem
Demontage demontiert den denen denn der deren des dessen Dez. Dezember DG Di. Dichtheitsprüfung
Dichtung Dichtungen die Dienstag dies diese diesem diesen dieser dieses Display DN Do. doch
Donnerstag dort Dose drei dritte Druck Druckminderer Druckprüfung durch Durchbruch durchgeführt
Durchlauferhitzer Durchmesser Durchwahl Dusche Duschen Duschwanne E-Mail e.K. Edelstahl Effizienz EG
Eigentümer Eimer ein Einbau eine einem einen einer eines Einfamilienhaus Eingang eingebaut
eingestellt Einheit Einheiten Einheitspreis eins einschließlich Einstellung Einzelpreis Einzelpreise
Elektrik Elektro elf Email Emission Ende Endsumme Energie Energieberatung enthalten Enthärtung
Entleerung Entlüfter Entlüftung Entsorgung Entsorgungskosten entweder EP er Erdgas Erdgeschoss
Erdwärme erfolgen erfolgt erfolgte erledigt erneuert Erneuerung Ersatzteil Ersatzteile ersetzt erste
ersten erteilen Erweiterung es Estrich Etage etwa etwas EUR Eventualposition Fabriknummer
Fachbetrieb Fahrtkosten Fahrzeit fällig Fälligkeit falls Fam. Familie Fax Feb. Februar
Feiertagszuschlag Fernbedienung Fertigstellung Filter Firma Fitting Fittings Fläche Flächenheizung
Flansch Fliesen Flüssiggas folgende folgenden folgendes folgt Förderantrag Fördermittel Forderung
Förderung Fr. Fracht Fragen Frau Freitag freuen freundlichen Frist Fristen Fühler Fülldruck fünf
Funktionsprüfung für Fußbodenheizung ganz Garantie Gas Gasbrenner Gaskessel Gasleitung Gastherme
Gaszähler GbR Gebäude Gebäudeenergiegesetz Gebäudetechnik Gebühr Gebühren geehrte geehrten geehrter
Gefährdungsanalyse GEG gegen Gegenstand geliefert gem. gemäß Gemeinde Genossenschaft geöffnet
geprüft gereinigt gern gerne gesamt Gesamtbetrag Gesamtpreis Gesamtpreise Gesamtstunden Gesamtsumme
Geschäftsführer Geschäftsführerin Geschäftsführung geschlossen Geschoss Geselle gestern
Gewährleistung Gewerbe Gewerbekunde Gewicht Gewinde gez. ggf. GmbH GP Grundposition Gruppe Gruß
Grüße Grüßen Gully gültig Gültigkeit Guss Guthaben Gutschrift Haftung halb halbjährlich Händen
Handwerk Handwerker Handwerkskammer Handy hat hatte Haus Hausanschluss Hausnummer Haustechnik
Hausverwaltung Hauswasserstation Hd. Heizkessel Heizkörper Heizkreis Heizkreise Heizkreisverteiler
Heizlast Heizöl Heizraum Heizung Heizungen Heizungsanlage Heizungsbau Heizungspumpe Heizungstechnik
Heizwasser Helfer Herr Herren Herrn Hersteller heute hier hiermit Hinweis Hinweise höchstens Höhe
Holz Homepage Hr. HRA HRB hundert Hydraulik hydraulischer Hygiene IBAN ich ihm ihn ihnen ihr ihre
ihrem ihren ihrer ihres im in inbegriffen Inbetriebnahme incl. Inhaber Inhaberin Inhalt inkl.
Innengewinde Innung insgesamt Inspektion Installateur Installation Instandhaltung Instandsetzung
Internet Intervall Isolierung ist ja Jahr Jahre Jahren Jahres jährlich jährliche Januar je jede
jedem jeden jeder jedes jedoch jetzt jeweils Jul. Juli Jun. Juni Kabel Kalibrierung Kälte
Kältemittel Kaltwasser Kamin kann Kapazität Kartusche Kategorie Kd.-Nr. kein keine keinem keinen
keiner Kernbohrung Kessel kg Kilogramm Kilometer Kleinmaterial Kleinteile Klima Klimaanlage
Klimagerät km Kollektor Kollektoren können könnte Kontakt Kontoinhaber Kontrolle Konvektor Kosten
Kostenschätzung Kostenvoranschlag kPa Kreditor Kreis Kugelhahn Kühlung Kunde Kunden Kunden-Nr.
Kundendaten Kundendienst Kundenkonto Kundenliste Kundennummer Kündigung Kündigungsfrist Kundin
Kunststoff Kunststoffrohr Kupfer Kupferrohr Kurzbeschreibung Kurztext kW kWh Land Länge Langtext
Lastschrift Laufzeit laut Legionellen Leistung Leistungen Leistungsbeschreibung Leistungsdatum
Leistungsort Leistungsumfang Leistungsverzeichnis Leistungszeitraum Leitung Leitungen lfd. lfm
Lieferadresse Lieferanschrift Lieferant Lieferanten Lieferantennummer Lieferdatum Lieferschein
Lieferumfang Lieferung links Liste Liter Lohn Lohnkosten Los Lose lt. ltr. Luft-Wasser-Wärmepumpe
Lüfter Lüftung Lüftungsanlage m2 m² m3 m³ MAG Mahnung Mai Mail man März Material Materialien
Materialkosten Materialliste mbar mbH ME mehr Mehrfamilienhaus Mehrkosten Mehrwertsteuer Meister
Meisterbetrieb Membran Menge Mengen Messing Messprotokoll Messung Messwerte Meter mfg Mi. Mieter
Min. mind. Minderkosten mindestens Minute Minuten Mischbatterie Mischer Mischventil mit Mitarbeiter
Mitarbeiterin Mittwoch mm Mo. Mobil Modell Modernisierung Monat Monate Monaten monatlich monatliche
Monats Montag Montage Montagematerial Monteur Monteure montiert Muffe muss müssen MwSt MwSt. nach
nachfolgend Nachlass Nachname Nachtrag Nachträge Nachtragsangebot Nachtzuschlag Name Nebenangebot
nein Netto Netto-Betrag Nettobetrag Netz neu Neubau neue neuen neuer neun nicht nichts
Niedertemperatur noch Notdienst Notiz Notizen Nov. November NOx Nr. Nummer nur O2 ob oben
Obergeschoss Objekt Objektadresse Objektnummer oder offen OG OHG ohne ok Okt. Oktober Öl Ölbrenner
Ölkessel Öltank Optimierung Ordnungszahl Ort OZ Pa Paar Paket pauschal Pauschale Pause Pausen PE
Pelletkessel Pellets per Personal Photovoltaik PLZ Pos. Pos.-Nr. Position Positionen Postleitzahl PP
Preis Preisanpassung Preise Preisliste Privat Privatkunde pro Probenahme Projekt Projekte
Projektnummer Prüfbericht Prüfprotokoll Prüfung Psch. Puffer Pufferspeicher Pumpe Pumpen Putz PV PVC
qm Quartal Rabatt Radiator Radiatoren Raum Räume Rechnung Rechnungen Rechnungs-Nr. Rechnungsadresse
Rechnungsanschrift Rechnungsbetrag Rechnungsdatum Rechnungsempfänger Rechnungsnummer
Rechnungsstellung rechts Referenz Regelung Regenwasser Regiearbeiten Regiebericht Regieleistung
Registergericht Regler Reinigung Reparatur Reparaturen Restbetrag Restforderung Rohr Rohre
Rohrisolierung Rohrleitung Rohrleitungen Rolle Rückfragen Rücklauf Rücklauftemperatur
Rückschlagventil Rückspülfilter Rußzahl Sa. Sachbearbeiter Sack Saldo Samstag Sanierung Sanitär
Sanitäranlage Sanitärtechnik Satz Schalter Schelle Schellen Schlussrechnung Schornstein
Schornsteinfeger sechs sehr sein seine Seite Seiten Sensor Sensoren Sep. Sept. September Serien-Nr.
Seriennummer Service Servicebericht Set sich Sicherheitsventil Sicherung Sichtprüfung sie sieben
siehe sind Siphon Sitz Skonto Skontobetrag so So. sofern Solar Solaranlage Solarthermie Sole soll
sollen Sonnabend Sonntag sowie Speicher Split-Gerät Spüle Spülkasten Spülung St.-Nr. Stadt Stahl
Stahlrohr Stand statt Status Stck. Std Std. Steckdose stehen Stemmarbeiten Steuer Steuernummer
Steuerung Stk Stk. Störung Störungen Störungsbeseitigung Str. Straße Strom Stück Stunde Stunden
Stundenbericht Stundenlohn Stundensatz Stundenzettel Submission Summe Tag Tage Tagen täglich Tank
Tankanlage tausend Techniker Technikraum Teilrechnung Teilzahlung Tel. Telefax Telefon Temperatur
Termin Termine Therme Thermostat Thermostatkopf Thermostatventil Tiefe Titel Toilette Tonne
Trinkwasser Trinkwasserhygiene Typ über Übergabe Übergabeprotokoll Übersicht Überstunden Überweisung
UG Uhr Uhrzeit um Umbau Umfang Umsatzsteuer Umwälzpumpe und undicht uns unser unsere unserer unten
unter Untergeschoss Unterschrift Unterschriften Untertitel Urinal USt USt-IdNr. USt. usw. VE Ventil
Ventilator Ventile Verbrauch Verbrauchsmaterial Verbundrohr vereinbart Verfügung Vergabe
Vergabenummer Vergütung verlängert Verlängerung Vermieter Verpackung Verrechnungssatz Versand
Verschleißteile Verschraubung Version Verteiler Vertrag Verträge Vertragsbedingungen Vertragsbeginn
Vertragsdauer Vertragsende Vertragsgegenstand Vertragsnummer Vertragspartner Verwaltung
Verwendungszweck Verzeichnis Verzug vgl. vielen vier vierteljährlich VOB Volumen vom von vor
Vorauszahlung vorbehaltlich Vorgang Vorgangsnummer vorhanden Vorlauf Vorlauftemperatur Vorname
während Wand Wanne war waren Wärmedämmung Wärmemengenzähler Wärmepumpe Wärmepumpen Warmwasser
Warmwasserspeicher Wartung Wartungen Wartungsarbeiten Wartungsauftrag Wartungsbericht
Wartungsintervall Wartungskosten Wartungspauschale Wartungsprotokoll Wartungstermin Wartungsumfang
Wartungsvertrag Wartungsverträge was Waschbecken Waschtisch Wasser Wasserenthärtung Wasserzähler WC
Web Wegezeit weitere weiteren welche wenn werden wie wieder wir wird Wirkungsgrad wo Woche Wochen
Wochenendzuschlag wöchentlich Wohnraumlüftung Wohnung Wohnungen wurde wurden z. z.B. zahlbar Zähler
Zahlung Zahlungen Zahlungsbedingungen Zahlungseingang Zahlungserinnerung Zahlungsweise Zahlungsziel
zehn Zeichen Zeit Zeitraum Zink Zinsen Zirkulation Zirkulationspumpe Zoll zu Zubehör Zuluft zum zur
Zuschlag Zuschläge Zuschuss zuzüglich zwei zweite zwischen Zwischensumme zwölf zzgl.
`
  .split(/\s+/)
  .filter((entry) => entry !== '');
