---
Datum: Fri, 09 Oct 2026
Fach: Software-Engineering
tags:
  - InformatikSystemeLK
  - SoftwareEngineering
  - Vorgehensmodelle
---
> [!highlight] ## 🌊 Wasserfallmodell
> Das klassische, <mark style="background-color: #f3ecf9"><b>➡️ streng sequenzielle</b></mark> Vorgehensmodell: Die Phasen laufen wie ein Wasserfall <mark style="background-color: #f3ecf9"><b>🪜 stufenweise nacheinander</b></mark> ab, jede Phase muss abgeschlossen sein, bevor die nächste beginnt, und jede endet mit einem <mark style="background-color: #f3ecf9"><b>📄 Dokument</b></mark>.

> [!box-yellow] ### 💡 Lehrer-Quote
> Wasserfall kommt mit fast schon 70 % in der Prüfung ran. Wichtig: Fähigkeit, die richtige Diagrammform in der Prüfung zu erkennen.

**Quelle:** [[Einführung_SoftwareEngineering.pdf#page=18|Einführung_SoftwareEngineering.pdf - Seite 18]] (Wasserfallmodell), [[Einführung_SoftwareEngineering.pdf#page=19|Seite 19]] (Stufenmodell), [[Einführung_SoftwareEngineering.pdf#page=10|Seite 10]] (Phasenmodell)

# Steckbrief
---
- stammt aus dem Jahr **1970** (Winston W. Royce), auch **Phasenmodell** oder **Stufenmodell** genannt
- **sequenziell / linear:** Die Phasen bauen als **Kaskade** aufeinander auf.
- Man kann von einer Phase **zur direkten Vorgängerphase zurückgehen** (Rückkopplung), aber **keine Stufe überspringen**.
- **Jede Phase muss komplett abgeschlossen sein**, bevor die nachfolgende beginnen kann.
- **Jede Phase liefert ein oder mehrere abgeschlossene und genehmigte Dokumente** → Meilensteine, Fortschritt ist gut kontrollierbar.

> [!info] Royce selbst hat das Modell kritisiert
> Royce hat das Wort „Wasserfall“ gar nicht benutzt (der Name taucht erst 1976 bei Bell & Thayer auf). In seinem Artikel beschreibt er das rein sequenzielle Vorgehen sogar als **riskant**, weil echte Probleme erst beim Testen am Ende auffallen. Er empfiehlt Rückkopplungen zwischen den Phasen, den Kunden einzubeziehen und das Programm zweimal zu bauen („Do it twice“, zuerst als Pilotversion) – also schon das, was später das [[🌀 Spiralmodell]] und [[🧪 Prototyping & evolutionäres Modell|Prototyping]] ausmacht. Guter Zusatzpunkt in einer Bewertungsaufgabe.

# Schema (6 Phasen)
---
![[Pasted image 20261012130210.png]]

**Für volle Punkte beim Zeichnen** (Erfolgskontrolle 3a, 4 BE):
- alle **6 Phasen** in der richtigen Reihenfolge, **treppenförmig** von links oben nach rechts unten
- **Pfeile nach unten** zur jeweils nächsten Phase
- **Rückkopplungspfeile** nur zur **direkt vorherigen** Phase
- Achse/Pfeil **„Entwicklungszeit“** und Beschriftung **„Rückkopplung möglich“**

| Nr. | Phase               | Was passiert?                                                                                     | Ergebnis (Dokument)                                       |
| --- | ------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1   | **Anforderung**     | Ist-Zustand analysieren, Anforderungen des Kunden erheben und festschreiben                        | Lastenheft (vom Auftraggeber) → **Pflichtenheft** (vom Auftragnehmer) |
| 2   | **Entwurf**         | System- und Softwarearchitektur festlegen: Module, Schnittstellen, Datenmodell (z. B. mit UML)      | Entwurfsdokument / Systemarchitektur, Spezifikation der Komponenten |
| 3   | **Implementierung** | Module programmieren und einzeln testen (Modultest)                                                 | Quellcode, getestete Module                               |
| 4   | **Test**            | Module zusammenfügen (Integration) und das Gesamtsystem testen                                     | Testprotokolle, lauffähiges System                        |
| 5   | **Einführung**      | Installation beim Kunden, Schulung der Nutzer, Abnahme                                             | Abnahmeprotokoll, Benutzerhandbuch                        |
| 6   | **Wartung**         | Betrieb: Fehler beheben, anpassen, erweitern                                                       | neue Versionen / Patches                                  |

> [!box-blue] ### 🔀 Im Skript stehen drei Varianten – nicht verwirren lassen
> - **Seite 18:** 5 Phasen – Anforderungsdefinition → System- und Software-Design → Implementierung und Modultest → Integration und Systemtest → Installation und Wartung
> - **Seite 19:** 7 Stufen – Analyse → Entwurf → Implementierung → Test → Einführung → Wartung → **Außerbetriebnahme**
> - **Seite 10:** Phasenmodell der Uni Stuttgart – SE 1 Definitionsphase (Pflichtenheft, Systemmodell) → SE 2 Entwurfsphase (Systemarchitektur, Spezifikation der Systemkomponenten) → SE 3 Implementierungs- & Realisierungsphase (Systemkomponenten, Quellprogramme) → SE 4 Integrations- & Abnahmephase (System, Benutzungsanleitung)
>
> Das Prinzip ist überall gleich. **In der Prüfung die 6 Phasen aus dem Wochenplan verwenden:** Anforderung, Entwurf, Implementierung, Test, Einführung, Wartung.

# Vor- und Nachteile
---
| Vorteile                                                                                                   | Nachteile                                                                                                        |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| • Dokumentation am Ende jeder Phase<br>• Kompatibel zu anderen Vorgehensmodellen<br>• Geeignet für den Einsatz bei Projekten mit klaren Anforderungen | • Anforderungen werden früh eingefroren<br>• Unflexibel (nachträgliche Änderungen sind nicht eingeplant)<br>• Die Kosten- und Ressourceneinschätzung ist ungenau |
| *ergänzt:*<br>• einfach zu verstehen und zu planen<br>• Fortschritt über Meilensteine gut kontrollierbar<br>• klare Verantwortlichkeiten je Phase | *ergänzt:*<br>• **Fehler fallen erst spät** (in der Testphase) auf → teuer zu beheben<br>• Kunde sieht ein lauffähiges Produkt **erst am Ende**<br>• in der Praxis lassen sich Phasen selten sauber trennen |

Die Punkte unter „ergänzt“ stehen nicht im Skript, sind aber Standardargumente aus der Fachliteratur.

> [!box-green] ### ✍️ Bewertung in 3–4 Sätzen (Auftrag 2.1)
> Das Wasserfallmodell ist einfach zu verstehen und gut planbar, weil jede Phase mit einem genehmigten Dokument abschließt und der Fortschritt so an Meilensteinen kontrolliert werden kann. Es eignet sich deshalb für Projekte mit klaren, stabilen Anforderungen. Nachteilig ist, dass die Anforderungen früh eingefroren werden und nachträgliche Änderungen nicht eingeplant sind, das Modell ist also unflexibel. Da erst nach der Implementierung getestet wird, fallen Fehler spät auf und sind dann teuer zu beheben; außerdem ist die Kosten- und Ressourcenschätzung zu Beginn oft ungenau.

**Geeignet für:** klar definierte, stabile Anforderungen, bekannte Technik, überschaubare Projekte, Festpreisaufträge.
**Ungeeignet für:** innovative Projekte mit unklaren oder sich ändernden Anforderungen → dann lieber [[🌀 Spiralmodell]] oder [[🏃 Agile Methoden (XP & Scrum)|agil]].

# Weiterentwicklungen
---
- [[✅ V-Modell]] – erweitert den Wasserfall um eine Testphase zu jeder Entwicklungsphase
- [[🌀 Spiralmodell]] – macht aus der einmaligen Abfolge eine risikogetriebene Wiederholung
- Gegenüberstellung mit agilen Methoden: [[🏃 Agile Methoden (XP & Scrum)]]
- Überblick über alle Modelle: [[🗺️ Vorgehensmodelle]]


<br><br>

---
# :flashcards: Flashcards
#flashcards/Informatik-Systeme-LK/Software-Engineering/Wasserfallmodell

Wasserfallmodell beschriften (Interaktives Quiz)::![[Fächer/👨‍💻 Informatik Systeme LK/quizzes/Wasserfallmodell/index.html]]

Nenne die 6 Phasen des Wasserfallmodells in der richtigen Reihenfolge.::Anforderung → Entwurf → Implementierung → Test → Einführung → Wartung

Welche Regeln gelten beim Übergang zwischen den Phasen des Wasserfallmodells?::Jede Phase muss komplett abgeschlossen sein, bevor die nächste beginnt, und liefert mindestens ein genehmigtes Dokument. Rücksprünge sind nur zur direkt vorherigen Phase möglich, Phasen dürfen nicht übersprungen werden.

Nenne je zwei Vor- und Nachteile des Wasserfallmodells.
?
- **Vorteile:** Dokumentation am Ende jeder Phase; gut planbar und geeignet bei klaren Anforderungen
- **Nachteile:** Anforderungen werden früh eingefroren → unflexibel bei Änderungen; Fehler fallen erst spät in der Testphase auf / Kosten- und Ressourcenschätzung ungenau

Für welche Projekte eignet sich das Wasserfallmodell – und für welche nicht?::Geeignet bei klaren, stabilen Anforderungen und überschaubaren Projekten. Ungeeignet, wenn die Anforderungen unklar sind oder sich häufig ändern.
