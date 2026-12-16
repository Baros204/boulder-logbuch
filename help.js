"use strict";
// Hilfeseite: Boulder-Begriffe als Karten.
//
// Neuen Begriff hinzufügen: einfach ein Objekt in GLOSSARY ergänzen.
//   id     – kurzer Name ohne Umlaute/Leerzeichen; Bild wird unter bilder/<id>.jpg gesucht
//   group  – Schlüssel aus GLOSSARY_GROUPS
//   de, en – deutscher Name und englischer Begriff
//   text   – Erklärung in ein bis zwei Sätzen
//   styles – (optional) Wandstil-Buttons beim Eintragen, die ein „?“ zu diesem Begriff bekommen

const GLOSSARY_GROUPS = [
  ["wand", "Wandstile"],
  ["griff", "Griffarten & Griffhaltungen"],
  ["fuss", "Füße & Tritte"],
  ["technik", "Bewegungen & Technik"],
  ["begriff", "Begriffe aus der Halle"],
  ["sicherheit", "Sicherheit & Ausrüstung"],
];

const GLOSSARY = [
  // ---------- Wandstile ----------
  {
    id: "senkrecht", group: "wand", de: "Senkrechte Wand", en: "Vertical", styles: ["Senkrecht"],
    text: "Eine Wand, die genau gerade nach oben geht. Hier lernst du am besten das Zusammenspiel aus Füßen, Hüfte und Händen.",
  },
  {
    id: "platte", group: "wand", de: "Platte", en: "Slab", styles: ["Platte"],
    text: "Eine Wand, die flacher als senkrecht ist, also von dir weg geneigt. Hier zählen Balance, Vertrauen in die Füße und präzises Antreten mehr als Armkraft.",
  },
  {
    id: "ueberhang", group: "wand", de: "Überhang", en: "Overhang", styles: ["Überhang"],
    text: "Eine Wand, die über die Senkrechte hinaus zu dir hin geneigt ist. Sie kostet viel Kraft in Armen und Rumpf – Körperspannung und gute Fußarbeit sparen Energie.",
  },
  {
    id: "dach", group: "wand", de: "Dach", en: "Roof", styles: ["Dach"],
    text: "Ein fast waagrechter Überhang, an dem du mit dem Rücken zum Boden kletterst. Ohne Körperspannung und Fußhaken (Hooks) fliegen hier die Füße sofort weg.",
  },
  {
    id: "verschneidung", group: "wand", de: "Verschneidung", en: "Dihedral / Corner", styles: ["Verschneidung"],
    text: "Eine Innenecke, in der zwei Wandflächen wie ein aufgeschlagenes Buch aufeinandertreffen. Oft kletterst du hier mit Spreizen und Gegendruck zwischen beiden Flächen.",
  },
  {
    id: "kante", group: "wand", de: "Kante", en: "Arête",
    text: "Eine Außenecke der Wand, die du wie einen Griff nutzen kannst. In vielen Hallen ist die Kante nur erlaubt, wenn sie farbig markiert ist.",
  },
  {
    id: "riss", group: "wand", de: "Riss", en: "Crack",
    text: "Ein Spalt in der Wand, in den du Finger, Hände oder Füße verklemmst. In der Halle selten, am Fels dafür eine eigene Kunst.",
  },

  // ---------- Griffarten & Griffhaltungen ----------
  {
    id: "henkel", group: "griff", de: "Henkel", en: "Jug", styles: ["Henkel"],
    text: "Ein großer Griff, den du wie einen Eimerhenkel umfassen kannst. Henkel sind die entspanntesten Griffe und gut zum Ausschütteln der Arme.",
  },
  {
    id: "leiste", group: "griff", de: "Leiste", en: "Crimp / Edge", styles: ["Leisten"],
    text: "Eine schmale Kante, auf der oft nur die Fingerkuppen Platz haben. Leisten belasten die Fingersehnen stark, deshalb gut aufwärmen.",
  },
  {
    id: "sloper", group: "griff", de: "Sloper", en: "Sloper", styles: ["Sloper"],
    text: "Ein runder, abschüssiger Griff ohne richtige Kante, auf Deutsch auch Aufleger. Er hält nur über Reibung mit möglichst viel Handfläche – tief unter dem Griff zu hängen hilft.",
  },
  {
    id: "zange", group: "griff", de: "Zange", en: "Pinch", styles: ["Zangen"],
    text: "Ein Griff, den du zwischen Daumen und Fingern zusammendrückst. Hier ist Daumenkraft gefragt, die viele Anfänger unterschätzen.",
  },
  {
    id: "loch", group: "griff", de: "Loch / Fingerloch", en: "Pocket", styles: ["Löcher"],
    text: "Ein Griff, in den nur ein bis drei Finger hineinpassen. Kleine Löcher, vor allem Einfingerlöcher, sind hart für die Sehnen – nicht ruckartig belasten.",
  },
  {
    id: "seitgriff", group: "griff", de: "Seitgriff", en: "Sidepull",
    text: "Ein Griff, dessen gute Seite senkrecht steht, sodass du zur Seite ziehst statt nach unten. Er hält am besten, wenn du dich mit den Füßen gegen die Zugrichtung lehnst.",
  },
  {
    id: "untergriff", group: "griff", de: "Untergriff", en: "Undercling",
    text: "Ein Griff, den du von unten mit der Handfläche nach oben fasst. Er wird besser, je höher du die Füße stellst und den Körper hochdrückst.",
  },
  {
    id: "gaston", group: "griff", de: "Gaston / Gegendruckgriff", en: "Gaston",
    text: "Ein Seitgriff, den du von dir weg nach außen drückst, Ellbogen zeigt nach außen – wie beim Aufschieben einer Aufzugstür. Kostet viel Schulterkraft.",
  },
  {
    id: "volumen", group: "griff", de: "Volumen", en: "Volume",
    text: "Ein großes, hohles Bauteil (oft Dreieck oder Pyramide), das an die Wand geschraubt wird. Es kann Griff und Tritt sein, gehört aber nur zum Boulder, wenn es dieselbe Farbe hat oder freigegeben ist.",
  },
  {
    id: "struktur", group: "griff", de: "Struktur", en: "Feature",
    text: "Fest in die Wand eingebaute Formen wie Wülste oder Felsimitate. Ob du sie nutzen darfst, hängt von der Halle ab – meist sind sie für alle Boulder erlaubt.",
  },
  {
    id: "aufgestellt", group: "griff", de: "Aufgestellt", en: "Full Crimp",
    text: "Griffhaltung auf Leisten, bei der die Finger steil angewinkelt sind und oft der Daumen über dem Zeigefinger liegt. Sehr kräftig, aber die größte Belastung für die Ringbänder.",
  },
  {
    id: "halbaufgestellt", group: "griff", de: "Halbaufgestellt", en: "Half Crimp",
    text: "Die Finger sind etwa im rechten Winkel gebeugt, der Daumen liegt nicht obendrauf. Ein guter Kompromiss aus Kraft und Schonung der Finger.",
  },
  {
    id: "haengend", group: "griff", de: "Hängend / offene Hand", en: "Open Hand",
    text: "Die Finger sind kaum gebeugt und hängen locker am Griff. Ideal für Sloper und runde Griffe und die schonendste Haltung für die Sehnen.",
  },

  // ---------- Füße & Tritte ----------
  {
    id: "tritt", group: "fuss", de: "Tritt", en: "Foothold",
    text: "Jeder Griff, auf den du einen Fuß stellst. Gutes Klettern beginnt mit genauem Hinschauen auf den Tritt, bevor du den Fuß aufsetzt.",
  },
  {
    id: "innenrist", group: "fuss", de: "Innenrist / Außenrist", en: "Inside / Outside Edge",
    text: "Antreten mit der Innen- oder Außenkante des Schuhs statt mit der Spitze. Damit kannst du die Hüfte nah an die Wand drehen und sparst Armkraft.",
  },
  {
    id: "reibung", group: "fuss", de: "Reibungstritt", en: "Smear",
    text: "Du stellst den Fuß ohne Tritt flach auf die Wand und hältst nur durch Reibung. Funktioniert am besten mit viel Gewicht auf dem Fuß und tiefer Ferse.",
  },
  {
    id: "heelhook", group: "fuss", de: "Fersenhaken / Hook", en: "Heel Hook",
    text: "Du hakst die Ferse über oder hinter einem Griff ein und ziehst mit dem Bein. Das entlastet die Arme, besonders im Überhang.",
  },
  {
    id: "toehook", group: "fuss", de: "Zehenhaken", en: "Toe Hook",
    text: "Du hakst den Fußrücken bzw. die Schuhspitze von unten hinter einen Griff. Hält die Füße im Dach und im steilen Überhang an der Wand.",
  },
  {
    id: "kneebar", group: "fuss", de: "Knieklemmer", en: "Kneebar",
    text: "Du verklemmst den Unterschenkel zwischen Tritt und einem Griff darüber. Gut gesetzt kannst du darin sogar die Hände loslassen und ausruhen.",
  },
  {
    id: "fusswechsel", group: "fuss", de: "Fußwechsel / Umtreten", en: "Foot Swap",
    text: "Du wechselst auf einem Tritt den Fuß, z. B. indem du den neuen Fuß oben daraufsetzt und den alten herausziehst. Wichtig, wenn du sonst mit dem falschen Bein weitermusst.",
  },
  {
    id: "spreizen", group: "fuss", de: "Spreizen / Stemmen", en: "Stemming / Bridging",
    text: "Du drückst dich mit Füßen (oder Händen) gegen zwei gegenüberliegende Flächen, z. B. in einer Verschneidung. So kannst du oft ganz ohne Griffe stehen.",
  },
  {
    id: "rockover", group: "fuss", de: "Rockover / Aufsteher", en: "Rockover",
    text: "Du stellst einen Fuß hoch und verlagerst das ganze Gewicht darüber, bis du aufstehen kannst. Typische Bewegung an Platten und senkrechten Wänden.",
  },
  {
    id: "flagging", group: "fuss", de: "Flaggen / Ausgleichsbein", en: "Flag / Flagging",
    text: "Ein Bein wird ohne Tritt seitlich an die Wand gestreckt, um als Gegengewicht zu wirken. Verhindert, dass du wie eine Tür von der Wand wegklappst.",
  },
  {
    id: "fahrrad", group: "fuss", de: "Fahrrad", en: "Bicycle",
    text: "Ein Fuß drückt von oben auf einen Griff, der andere zieht als Zehenhaken von unten am selben Griff. Hält die Füße im steilen Gelände fest.",
  },

  // ---------- Bewegungen & Technik ----------
  {
    id: "dyno", group: "technik", de: "Dyno", en: "Dyno", styles: ["Dyno"],
    text: "Ein Sprung zum nächsten Griff, bei dem du kurz den Kontakt zur Wand verlierst. Schwung aus den Beinen und das richtige Timing sind wichtiger als reine Armkraft.",
  },
  {
    id: "deadpoint", group: "technik", de: "Deadpoint / Totpunkt", en: "Deadpoint",
    text: "Ein dynamischer Zug, bei dem du den nächsten Griff genau im Moment der Schwerelosigkeit greifst. Anders als beim Dyno bleiben Füße oder eine Hand an der Wand.",
  },
  {
    id: "koordination", group: "technik", de: "Koordinationszug", en: "Coordination Move / Comp Style", styles: ["Koordination"],
    text: "Mehrere Bewegungen gehen fließend ineinander über, z. B. Anlaufen, Springen und Weiterschwingen. Typisch für moderne Hallen- und Wettkampfboulder.",
  },
  {
    id: "aegypter", group: "technik", de: "Ägypter / Eindrehen", en: "Drop Knee",
    text: "Du drehst ein Knie nach innen und unten, sodass die Hüfte seitlich an die Wand kommt. So erreichst du weiter entfernte Griffe mit weniger Kraft.",
  },
  {
    id: "frosch", group: "technik", de: "Frosch", en: "Frog Position",
    text: "Beide Knie zeigen nach außen und die Hüfte ist dicht an der Wand, wie bei einem Frosch. Sehr stabile Position, um weit nach oben zu greifen.",
  },
  {
    id: "piazen", group: "technik", de: "Piazen / Schuppen", en: "Layback / Lieback",
    text: "Du ziehst mit beiden Händen seitlich an einer Kante oder Schuppe und drückst die Füße dagegen. Kraftraubend, deshalb zügig klettern.",
  },
  {
    id: "mantle", group: "technik", de: "Mantle / Ausstieg", en: "Mantle", styles: ["Mantle"],
    text: "Du drückst dich über eine Kante hoch, wie beim Herausstemmen aus einem Schwimmbecken. Typisch am Ausstieg oben auf einem Boulderblock.",
  },
  {
    id: "kreuzen", group: "technik", de: "Überkreuzen", en: "Crossover / Cross",
    text: "Eine Hand greift über oder unter der anderen hindurch zum nächsten Griff. Spart oft einen Umgreifzug, fühlt sich aber anfangs verdreht an.",
  },
  {
    id: "zusammengreifen", group: "technik", de: "Zusammengreifen / Nachgreifen", en: "Match",
    text: "Beide Hände kommen auf denselben Griff. Bei Startgriffen und dem Top-Griff musst du oft zusammengreifen.",
  },
  {
    id: "kompression", group: "technik", de: "Kompression / Pressen", en: "Compression",
    text: "Du drückst mit beiden Händen (oder Hand und Fuß) von zwei Seiten gegeneinander, z. B. an einem Volumen. Braucht viel Spannung in Brust, Schultern und Rumpf.",
  },
  {
    id: "koerperspannung", group: "technik", de: "Körperspannung", en: "Body Tension",
    text: "Die Kraft im Rumpf, die Hände und Füße miteinander verbindet. Ohne sie rutschen im Überhang die Füße ab.",
  },
  {
    id: "blockieren", group: "technik", de: "Blockieren", en: "Lock-off",
    text: "Du hältst einen Arm fest angewinkelt, während die andere Hand weitergreift. Braucht Kraft im Bizeps und in der Schulter.",
  },
  {
    id: "campusen", group: "technik", de: "Campusen", en: "Campusing",
    text: "Klettern nur mit den Armen, ohne die Füße zu benutzen. Gutes Krafttraining, aber hohe Belastung für Finger und Schultern – nichts für den Anfang.",
  },
  {
    id: "cutloose", group: "technik", de: "Füße fliegen weg", en: "Cut Loose",
    text: "Die Füße lösen sich von der Wand und du hängst kurz nur an den Händen. Danach die Füße kontrolliert wieder auf die Tritte bringen.",
  },
  {
    id: "abklettern", group: "technik", de: "Abklettern", en: "Downclimb",
    text: "Du kletterst nach dem Top oder bei einem Abbruch wieder nach unten, statt abzuspringen. Schont Knie und Sprunggelenke.",
  },

  // ---------- Begriffe aus der Halle ----------
  {
    id: "boulder", group: "begriff", de: "Boulder / Problem", en: "Boulder Problem",
    text: "Eine festgelegte Abfolge von Griffen, meist durch dieselbe Farbe markiert. Ein Boulder ist kurz und ohne Seil, man fällt auf eine Matte.",
  },
  {
    id: "start", group: "begriff", de: "Start", en: "Start",
    text: "Die markierten Startgriffe, oft mit einem Schild oder Klebeband. Meist musst du beide Hände auf den Startgriffen haben und mit den Füßen vom Boden weg sein.",
  },
  {
    id: "sitzstart", group: "begriff", de: "Sitzstart", en: "Sit Start / SDS",
    text: "Du startest im Sitzen auf der Matte, mit dem Po am Boden. Die ersten Züge aus dem Sitzen sind oft schwerer, als sie aussehen.",
  },
  {
    id: "top", group: "begriff", de: "Top", en: "Top",
    text: "Der letzte Griff eines Boulders. Er gilt als geschafft, wenn du ihn mit beiden Händen kontrolliert hältst – oder oben auf dem Block stehst.",
  },
  {
    id: "zone", group: "begriff", de: "Zone / Bonus", en: "Zone",
    text: "Ein markierter Zwischengriff, vor allem im Wettkampf. Wer ihn hält, bekommt Teilpunkte, auch ohne das Top zu erreichen.",
  },
  {
    id: "flash", group: "begriff", de: "Flash", en: "Flash",
    text: "Du schaffst einen Boulder im allerersten Versuch. Zuschauen oder Tipps (Beta) vorher sind dabei erlaubt.",
  },
  {
    id: "onsight", group: "begriff", de: "Onsight", en: "Onsight",
    text: "Ein Flash ganz ohne Vorwissen: Du hast niemandem zugeschaut und keine Tipps bekommen. Am Boulder seltener genutzt als beim Seilklettern.",
  },
  {
    id: "durchstieg", group: "begriff", de: "Durchstieg", en: "Send",
    text: "Du kletterst einen Boulder vom Start bis zum Top, ohne zu fallen. „Gesendet“ heißt: geschafft.",
  },
  {
    id: "projekt", group: "begriff", de: "Projekt", en: "Project",
    text: "Ein Boulder, an dem du über mehrere Versuche oder Tage arbeitest. Projekte sind der Weg, um im Grad aufzusteigen.",
  },
  {
    id: "beta", group: "begriff", de: "Beta", en: "Beta",
    text: "Die Lösung eines Boulders: welche Griffe, Tritte und Bewegungen du in welcher Reihenfolge nutzt. „Beta geben“ heißt, jemandem diese Lösung zu verraten.",
  },
  {
    id: "crux", group: "begriff", de: "Crux / Schlüsselstelle", en: "Crux",
    text: "Die schwierigste Stelle eines Boulders. Wer die Crux schafft, kommt meist auch durch den Rest.",
  },
  {
    id: "grad", group: "begriff", de: "Grad / Schwierigkeit", en: "Grade",
    text: "Die Bewertung, wie schwer ein Boulder ist, z. B. nach Fb-Skala (6A), V-Skala (V3) oder hallenintern mit Zahlen oder Farben. Grade sind immer etwas subjektiv.",
  },
  {
    id: "sandbag", group: "begriff", de: "Sandbag / Soft", en: "Sandbag / Soft",
    text: "„Sandbag“ heißt, ein Boulder ist schwerer als sein Grad. „Soft“ ist das Gegenteil: leichter als angegeben.",
  },
  {
    id: "routenbauer", group: "begriff", de: "Routenbauer", en: "Route Setter",
    text: "Die Person, die Griffe an die Wand schraubt und Boulder entwirft. Hallen schrauben regelmäßig um, damit es immer neue Boulder gibt.",
  },
  {
    id: "highball", group: "begriff", de: "Highball", en: "Highball",
    text: "Ein besonders hoher Boulder, bei dem ein Sturz von oben ernst werden kann. Vor allem am Fels ein Thema.",
  },
  {
    id: "pump", group: "begriff", de: "Dicke Arme", en: "Pump",
    text: "Die Unterarme brennen und werden hart, die Griffe lassen sich kaum noch halten. Zeit für eine Pause – Ausschütteln hilft nur kurz.",
  },

  // ---------- Sicherheit & Ausrüstung ----------
  {
    id: "fallen", group: "sicherheit", de: "Fallen & Abrollen", en: "Falling",
    text: "Lande mit leicht gebeugten Knien auf beiden Füßen und roll dich nach hinten ab, statt dich mit den Händen abzustützen. Halte die Arme dabei nah am Körper, das schützt Handgelenke und Ellbogen.",
  },
  {
    id: "fallzone", group: "sicherheit", de: "Fallzone", en: "Fall Zone",
    text: "Der Bereich der Matte unter einem Boulder, in den Kletternde fallen können. Dort nicht stehen, sitzen oder Sachen liegen lassen.",
  },
  {
    id: "spotten", group: "sicherheit", de: "Spotten", en: "Spotting",
    text: "Eine Person steht hinter dir und lenkt deinen Sturz so, dass du mit Füßen und Oberkörper sicher auf der Matte landest. Nicht auffangen, sondern Kopf und Rücken schützen.",
  },
  {
    id: "aufwaermen", group: "sicherheit", de: "Aufwärmen", en: "Warm-up",
    text: "Vor schweren Bouldern Gelenke mobilisieren und mit leichten Bouldern anfangen. Senkt das Verletzungsrisiko für Finger und Schultern deutlich.",
  },
  {
    id: "ringband", group: "sicherheit", de: "Ringbandverletzung", en: "Pulley Injury",
    text: "Eine häufige Fingerverletzung, oft mit hörbarem Knacken bei Belastung auf Leisten. Bei Schmerz sofort aufhören und zum Arzt gehen.",
  },
  {
    id: "chalk", group: "sicherheit", de: "Magnesia / Chalk", en: "Chalk",
    text: "Weißes Pulver, das die Hände trocken hält und für mehr Reibung sorgt. Flüssigchalk staubt weniger und ist in vielen Hallen gern gesehen.",
  },
  {
    id: "buerste", group: "sicherheit", de: "Bürste", en: "Brush",
    text: "Damit putzt du Chalk und Gummiabrieb von den Griffen. Ein gebürsteter Griff hält spürbar besser.",
  },
  {
    id: "kletterschuhe", group: "sicherheit", de: "Kletterschuhe", en: "Climbing Shoes",
    text: "Enge Schuhe mit Reibungsgummi für präzises Antreten. Stark vorgespannte (downturned) Schuhe helfen im Überhang, flache sind bequemer für Anfänger.",
  },
  {
    id: "tape", group: "sicherheit", de: "Tape", en: "Tape",
    text: "Klebeband für Finger, um Haut zu schützen oder offene Stellen abzudecken. Als Schutz gegen Ringbandverletzungen wirkt es kaum.",
  },
  {
    id: "crashpad", group: "sicherheit", de: "Crashpad", en: "Crashpad",
    text: "Eine tragbare Sturzmatte fürs Bouldern am Fels. In der Halle liegt dafür eine durchgehende Weichbodenmatte.",
  },
];

function glossaryForStyle(style) {
  return GLOSSARY.find((t) => t.styles && t.styles.includes(style)) || null;
}

// Eine Karte bauen (für die Hilfeseite und das Popup)
function termCard(t) {
  const card = document.createElement("article");
  card.className = "term-card";

  const fig = document.createElement("div");
  fig.className = "term-img";
  const img = document.createElement("img");
  img.alt = t.de;
  img.loading = "lazy";
  // Reihenfolge: eigenes Foto (bilder/<id>.jpg) → Skizze (bilder/skizzen/<id>.svg) → Platzhalter
  const sources = [`bilder/${t.id}.jpg`, `bilder/skizzen/${t.id}.svg`];
  img.onerror = () => {
    sources.shift();
    if (sources.length) {
      img.src = sources[0];
      return;
    }
    img.remove();
    fig.classList.add("empty");
    fig.textContent = "Platz für ein Bild";
  };
  img.src = sources[0];
  fig.appendChild(img);

  const h = document.createElement("h3");
  h.textContent = t.de + " ";
  const en = document.createElement("span");
  en.className = "term-en";
  en.textContent = `(${t.en})`;
  h.appendChild(en);

  const p = document.createElement("p");
  p.textContent = t.text;

  card.append(fig, h, p);
  return card;
}

// Umlaute & Groß-/Kleinschreibung bei der Suche ignorieren
function normalize(s) {
  return s.toLowerCase()
    .replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss");
}

function renderHelp() {
  const query = normalize(document.getElementById("helpSearch").value.trim());
  const box = document.getElementById("helpContent");
  const nav = document.getElementById("helpNav");
  box.innerHTML = "";
  nav.innerHTML = "";
  let found = 0;

  GLOSSARY_GROUPS.forEach(([key, title]) => {
    const terms = GLOSSARY.filter((t) => t.group === key &&
      (!query || normalize(`${t.de} ${t.en} ${t.text}`).includes(query)));
    if (!terms.length) return;
    found += terms.length;

    const h = document.createElement("h2");
    h.className = "section-title";
    h.id = "group-" + key;
    h.textContent = `${title} `;
    const count = document.createElement("span");
    count.textContent = `(${terms.length})`;
    h.appendChild(count);

    const grid = document.createElement("div");
    grid.className = "term-grid";
    terms.forEach((t) => grid.appendChild(termCard(t)));
    box.append(h, grid);

    const jump = document.createElement("button");
    jump.type = "button";
    jump.className = "chip small-chip";
    jump.textContent = title;
    jump.onclick = () => h.scrollIntoView({ behavior: "smooth", block: "start" });
    nav.appendChild(jump);
  });

  if (!found) box.innerHTML = '<p class="empty">Kein Begriff gefunden.</p>';
}

// Popup beim Eintragen
function openTerm(id) {
  const t = GLOSSARY.find((x) => x.id === id);
  if (!t) return;
  const body = document.getElementById("termBody");
  body.innerHTML = "";
  body.appendChild(termCard(t));
  document.getElementById("dlgTerm").showModal();
}

document.getElementById("btnAllTerms").onclick = () => {
  document.getElementById("dlgTerm").close();
  showView("viewHelp"); // aus stats.js
};
document.getElementById("helpSearch").oninput = renderHelp;

renderHelp();
