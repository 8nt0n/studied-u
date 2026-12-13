---
Fach: 👨‍💻 Informatik Systeme LK
tags:
  - InformatikSystemeLK
  - Klasse11-alt
---
> [!highlight] ## 📐 Schaltalgebra
> Hierarchie, Symbole – ähnliche Rechengesetze wie in der Mathe.

- Aufgebaut aus Grundverknüpfungen: <mark style="background-color: #f3ecf9"><b>UND</b></mark>, <mark style="background-color: #f3ecf9"><b>ODER</b></mark>, <mark style="background-color: #f3ecf9"><b>NICHT</b></mark> (+ Klammern)
- **Reihenfolge:** NICHT > Klammer > UND > ODER

**UND:** Q = A ∧ B | Q = A UND B
- Merksatz: "Alles UND"er einem Dach (Dach sieht aus wie das UND-Zeichen)

**ODER:** Q = A ∨ B | Q = A ODER B
- Merksatz: Entweder ... Oder (Arme wie ein V)

**Nicht/Negation:** Q = A ∧ B → Balken über dem Term negiert ihn (z. B. $\overline{A \land B}$)
- **Wichtig:** Negationszeichen, die mehrere Variablen überspannen, müssen mit den nach "De Morgan" aufgestellten Gesetzen aufgelöst werden.

## Gesetze nach De Morgan
- NICHT(A UND B) (NAND) == NICHT(A) ODER NICHT(B)
- NICHT(A ODER B) (NOR) == NICHT(A) UND NICHT(B)
- → NAND == OR mit invertierten Inputs
- → NOR == AND mit invertierten Inputs

## Auflösen von Klammern
- (A ∧ B) ∨ (C ∧ D) == A∧C ∨ A∧D ∨ B∧C ∨ B∧D
- **Erklärbar:** ∧ (Und) bindet stärker als ∨ (Oder) → keine Änderung nötig, Klammern wurden sowieso nie gebraucht
- **Erklärbar:** wie beim Multiplizieren in der Mathe machte auch (A+B)(C+D) == A*C + A*D + B*C + B*D – ist hier bloß mit logischen Verknüpfungen: das ist das **zweite Distributivgesetz** (spezielle Ausnahme)

<br><br>
# :flashcards: Flashcards
#flashcards/Informatik-Systeme-LK/Klasse-11-alt/Grundlagen-der-Rechentechnik

In welcher Rangfolge werden logische Operatoren in der Schaltalgebra ausgewertet?::NICHT > Klammer > UND > ODER.
<!--SR:!2026-09-22,4,270-->

Wie lauten die beiden Gesetze von De Morgan?::NICHT(A UND B) == NICHT(A) ODER NICHT(B), und NICHT(A ODER B) == NICHT(A) UND NICHT(B). Anders gesagt: NAND == OR mit invertierten Eingängen, NOR == AND mit invertierten Eingängen.
<!--SR:!2026-09-22,4,270-->

Wozu braucht man die Gesetze von De Morgan konkret?::Um Negationszeichen aufzulösen, die mehrere Variablen gleichzeitig überspannen (z. B. $\overline{A \land B}$).

Was besagt das zweite Distributivgesetz in der Schaltalgebra?::(A∧B) ∨ (C∧D) lässt sich wie beim Ausmultiplizieren in der Mathe auflösen zu A∧C ∨ A∧D ∨ B∧C ∨ B∧D.
<!--SR:!2026-09-20,3,250-->
