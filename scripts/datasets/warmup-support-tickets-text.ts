import { bank, type Bank } from './warmup-common';

export const TICKET_CATEGORIES = [
  'delivery_status',
  'billing',
  'damaged_or_missing',
  'account_access',
  'customs_paperwork',
  'other',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export interface TicketText {
  /** The main complaint or question. */
  core: Bank;
  /** The extra fact that makes the ticket urgent. Added to easy rows and most medium rows. */
  signal?: Bank;
  /** A hedged version of the signal, added to hard rows (and a few medium ones). */
  soft?: Bank;
  /** Replaces `core` on hard rows when the usual wording would give the answer away. */
  softCore?: Bank;
  /** Cues that belong to a more urgent ticket type; a routine ticket may carry one on a hard row. */
  lookalike?: readonly Bank[];
}

export const BOXES: Bank = bank(
  ['three boxes', 'four boxes', 'five boxes', 'six boxes'],
  ['drei Kartons', 'vier Kartons', 'fünf Kartons', 'sechs Kartons'],
  ['tres cajas', 'cuatro cajas', 'cinco cajas', 'seis cajas'],
);

export const ITEMS: Bank = bank(
  [
    'a pallet of ceramic tiles',
    'two boxes of printer cartridges',
    'a standing desk',
    'a carton of work gloves',
    'an espresso machine',
    'three crates of bottled sauces',
    'a bike frame',
    'a set of drill bits',
    'a box of replacement filters',
    'a roll of packaging film',
    'a sewing machine',
  ],
  [
    'eine Palette Keramikfliesen',
    'zwei Kartons Druckerpatronen',
    'einen Stehschreibtisch',
    'einen Karton Arbeitshandschuhe',
    'eine Espressomaschine',
    'drei Kisten Saucen',
    'einen Fahrradrahmen',
    'ein Set Bohrer',
    'einen Karton Ersatzfilter',
    'eine Rolle Verpackungsfolie',
    'eine Nähmaschine',
  ],
  [
    'un palé de azulejos de cerámica',
    'dos cajas de cartuchos de impresora',
    'un escritorio regulable',
    'una caja de guantes de trabajo',
    'una máquina de espresso',
    'tres cajas de salsas embotelladas',
    'un cuadro de bicicleta',
    'un juego de brocas',
    'una caja de filtros de repuesto',
    'un rollo de film de embalaje',
    'una máquina de coser',
  ],
);

export const VALUABLES: Bank = bank(
  [
    'a calibrated measuring instrument',
    'a pallet of laptops',
    'a set of studio lighting',
    'a medical imaging component',
    'a pallet of power tools',
    'a batch of handmade guitars',
  ],
  [
    'einem kalibrierten Messgerät',
    'einer Palette Laptops',
    'einem Satz Studiobeleuchtung',
    'einer Komponente für ein Bildgebungsgerät',
    'einer Palette Elektrowerkzeuge',
  ],
  [
    'un instrumento de medición calibrado',
    'un palé de portátiles',
    'un juego de iluminación de estudio',
    'un componente de imagen médica',
    'un palé de herramientas eléctricas',
  ],
);

const WISMO: Bank = bank(
  [
    'Where is my parcel {ref}? The tracking has said in transit for {days} days now.',
    'Could you tell me when {ref} will be delivered? I was told it would arrive by {weekday}.',
    'Just checking on {ref}: the app shows it left the depot but nothing has changed since.',
    "Parcel {ref} has not arrived yet and I can't tell where it is. Any update?",
    "I'd like an estimated delivery date for {ref}, please. It was collected {days} days ago.",
    'Tracking for {ref} stopped updating at {depot}. Is it still moving?',
  ],
  [
    "Wo ist mein Paket {ref}? Im Tracking steht seit {days} Tagen nur 'unterwegs'.",
    'Können Sie mir sagen, wann {ref} geliefert wird? Man hatte mir {weekday} zugesagt.',
    'Die Sendung {ref} hat laut App das Depot verlassen, seitdem hat sich nichts getan.',
  ],
  [
    '¿Dónde está mi paquete {ref}? El seguimiento lleva {days} días en tránsito.',
    '¿Podrían decirme cuándo llegará {ref}? Me dijeron que sería el {weekday}.',
    'El envío {ref} salió del centro, pero desde entonces el estado no cambia.',
  ],
);

const RESCHEDULE: Bank = bank(
  [
    "I won't be home when {ref} is due. Can it be delivered on {weekday} instead?",
    'Please can the driver leave {ref} with the front desk? Nobody is in on {weekday}.',
    'We need {ref} moved to the afternoon, our receiving dock closes at noon on {weekday}.',
    'Is it possible to collect {ref} from {depot} rather than have it delivered?',
  ],
  [
    'Ich bin am {weekday} nicht zu Hause. Kann {ref} an einem anderen Tag geliefert werden?',
    'Könnte {ref} bitte beim Empfang abgegeben werden? Bei uns ist niemand da.',
  ],
  [
    'No estaré en casa cuando llegue {ref}. ¿Pueden entregarlo el {weekday}?',
    '¿Se puede dejar {ref} en recepción? Nadie estará en la oficina.',
  ],
);

const REPEAT_CONTACT: Bank = bank(
  [
    'I have written {times} times about this already and nobody has answered.',
    'I called twice and wrote {times} times; every time I am told someone will call back, and nobody does.',
    'Nobody has replied to my earlier messages and the parcel has not moved since {weekday}.',
    'I opened a ticket last week as well and it just sits there unanswered.',
  ],
  [
    'Ich habe schon {times} Mal geschrieben und nie eine Antwort bekommen.',
    'Mein letztes Ticket ist seit einer Woche offen und niemand meldet sich.',
  ],
  [
    'Ya he escrito {times} veces y nadie me ha contestado.',
    'Mi consulta anterior sigue abierta desde la semana pasada y nadie me llama.',
  ],
);

const REPEAT_SOFT: Bank = bank(
  [
    'I think I asked about this once before, but I am not sure anyone saw it.',
    'Following up on my earlier message.',
    'Writing again since the status is the same as last time.',
  ],
  [
    'Ich melde mich noch einmal wegen meiner früheren Anfrage.',
    'Der Status ist immer noch derselbe wie bei meiner letzten Nachricht.',
  ],
  ['Vuelvo a escribir por mi consulta anterior.', 'El estado sigue igual que la última vez.'],
);

const CRITICAL: Bank = bank(
  [
    'It holds the part our assembly line has been waiting on, and the line stops on {weekday} without it.',
    'The box contains chilled samples that cannot sit in a van overnight.',
    'It is the stock for our market stall that opens on {weekday}; there is nothing else to sell.',
    'A patient is waiting for the replacement device inside, due on {weekday}.',
    'It has the signed tender documents that must reach the buyer by noon on {weekday}.',
  ],
  [
    'Darin ist das Ersatzteil, auf das unsere Produktion wartet; ohne es steht ab {weekday} die Linie.',
    'Im Paket sind gekühlte Proben, die nicht über Nacht im Transporter bleiben dürfen.',
    'Es sind die unterschriebenen Ausschreibungsunterlagen, die bis {weekday} Mittag beim Auftraggeber sein müssen.',
  ],
  [
    'Dentro va la pieza que espera nuestra línea de montaje; sin ella paramos el {weekday}.',
    'Contiene muestras refrigeradas que no pueden pasar la noche en una furgoneta.',
    'Son los documentos firmados de una licitación que deben llegar el {weekday} antes del mediodía.',
  ],
);

const CRITICAL_SOFT: Bank = bank(
  [
    'It would be good to have it soon, as we are planning around it.',
    'We may have a problem if it is not here by {weekday}.',
  ],
  [
    'Wir planen damit, bis {weekday} wäre gut.',
    'Es könnte für uns knapp werden, wenn es nicht rechtzeitig kommt.',
  ],
  [
    'Lo necesitamos pronto, estamos organizando todo en torno a ese envío.',
    'Podríamos tener un problema si no llega antes del {weekday}.',
  ],
);

const INVOICE_COPY: Bank = bank(
  [
    'Could you send me a copy of invoice {invoice}? Our accountant needs it for the month end.',
    "I can't find invoice {invoice} in the portal. Please resend it as a PDF.",
    'We need a duplicate of {invoice} with our purchase order number on it for the audit.',
    'Please resend the invoice for {ref}; the original went to a colleague who has left.',
  ],
  [
    'Bitte schicken Sie mir eine Kopie der Rechnung {invoice}, die Buchhaltung braucht sie zum Monatsabschluss.',
    'Die Rechnung {invoice} finde ich nicht im Portal. Können Sie sie noch einmal als PDF senden?',
  ],
  [
    '¿Podrían enviarme una copia de la factura {invoice}? Contabilidad la necesita para el cierre del mes.',
    'No encuentro la factura {invoice} en el portal; ¿pueden reenviarla en PDF?',
  ],
);

const SURCHARGE: Bank = bank(
  [
    "Why was a fuel surcharge of {amount} added to invoice {invoice}? I don't remember it in the quote.",
    "There is a line called 'peak handling' for {amount} on {invoice}. What is it for?",
    'Invoice {invoice} is {amount} higher than the quote. Can you explain the difference?',
    'What does the residential delivery fee on {invoice} ({amount}) cover?',
  ],
  [
    'Warum steht auf der Rechnung {invoice} ein Treibstoffzuschlag von {amount}? Im Angebot war der nicht aufgeführt.',
    'Die Rechnung {invoice} ist {amount} höher als das Angebot. Woran liegt das?',
  ],
  [
    '¿Por qué la factura {invoice} incluye un recargo de combustible de {amount}? No aparecía en el presupuesto.',
    'La factura {invoice} es {amount} más alta que el presupuesto. ¿Me pueden explicar la diferencia?',
  ],
);

const SURCHARGE_SOFT: Bank = bank(
  [
    'It looks like the surcharge appears twice on my statement, though that might just be the card pre-authorisation.',
    'Two entries for the same amount on my statement, but one may only be pending.',
  ],
  [
    'Auf meinem Kontoauszug taucht der Betrag zweimal auf, vielleicht ist das nur die Vorautorisierung.',
  ],
  ['En mi extracto aparece el importe dos veces, quizá sea solo la preautorización.'],
);

const DOUBLE_CHARGE: Bank = bank(
  [
    'My card was charged twice for {invoice}, {amount} each time. Please reverse the second payment.',
    'Both payments for {invoice} ({amount}) have left my account. I need one of them back.',
    'I paid {invoice} by transfer and then again by card because your reminder said it was unpaid. That is {amount} twice.',
    'The statement shows two charges of {amount} for {invoice}.',
  ],
  [
    'Meine Karte wurde für {invoice} zweimal mit {amount} belastet. Bitte erstatten Sie die zweite Zahlung.',
    'Beide Zahlungen für {invoice} über {amount} sind abgebucht worden, ich brauche eine zurück.',
  ],
  [
    'Me cobraron dos veces la factura {invoice}, {amount} cada vez. Por favor, devuelvan el segundo pago.',
    'Los dos pagos de {invoice} por {amount} han salido de mi cuenta y necesito que me devuelvan uno.',
  ],
);

const CHASED: Bank = bank(
  [
    'I raised this {times} days ago and the refund still has not shown up.',
    'Finance told me to contact you, and you told me to contact finance. Someone please own this.',
    'My bank is asking me to dispute it unless I hear back by {weekday}.',
  ],
  [
    'Das habe ich schon vor {times} Tagen gemeldet, die Erstattung ist immer noch nicht da.',
    'Meine Bank will die Abbuchung zurückholen, wenn ich bis {weekday} nichts höre.',
  ],
  [
    'Lo comuniqué hace {times} días y el reembolso sigue sin aparecer.',
    'Mi banco quiere iniciar una reclamación si no recibo respuesta el {weekday}.',
  ],
);

const CHASED_SOFT: Bank = bank(
  [
    'Not sure if anyone is already looking into the second charge.',
    'I mentioned it to someone on the phone, I think.',
  ],
  ['Ich weiß nicht, ob sich schon jemand um die zweite Abbuchung kümmert.'],
  ['No sé si alguien ya está revisando el segundo cobro.'],
);

const DAMAGED_MINOR: Bank = bank(
  [
    'The box with {item} arrived with a dented corner, but the contents look fine. Just letting you know.',
    'The outer carton of {ref} was crushed. I checked and everything inside works, but I want it on record.',
    'Parcel {ref} came with a torn label and a scuffed box. Nothing seems broken.',
    'One of the items in {ref} has a small scratch. Is there anything I should do?',
  ],
  [
    'Bestellt hatte ich {item}; der Karton kam mit einer eingedrückten Ecke an, der Inhalt sieht aber intakt aus.',
    'Die Verpackung von {ref} war zerdrückt. Ich habe nachgesehen, es scheint nichts kaputt zu sein.',
  ],
  [
    'La caja con {item} llegó con una esquina abollada, pero el contenido parece estar bien.',
    'El embalaje de {ref} llegó aplastado; he revisado y todo funciona, solo quería que constara.',
  ],
);

const MISSING_CONTENTS: Bank = bank(
  [
    '{ref} arrived but one of the boxes is missing. The delivery note lists {boxes}.',
    'The parcel came sealed, but there was no sign of {item} inside, only the packing slip.',
    'My order {ref} was split and only the first part arrived. Where is the rest?',
    'Opened {ref} today and the accessories are missing from the box.',
  ],
  [
    '{ref} ist angekommen, aber ein Karton fehlt. Auf dem Lieferschein stehen {boxes}.',
    'Ich habe {item} bestellt, im Paket war aber nur der Lieferschein.',
  ],
  [
    '{ref} llegó, pero falta una de las cajas; el albarán indica {boxes}.',
    'El paquete llegó sellado, pero no contenía {item}; solo el albarán.',
  ],
);

const DELIVERED_NOT_RECEIVED: Bank = bank(
  [
    '{ref} is marked as delivered on {weekday}, but nothing arrived at my door.',
    'The tracking says delivered and signed for, yet nobody here signed for anything.',
    'My parcel {ref} shows as delivered to the front desk. Reception says they never saw it.',
    "It says {ref} was left in a safe place. I've looked everywhere and it is not there.",
  ],
  [
    'Laut Tracking wurde {ref} am {weekday} zugestellt, bei mir ist aber nichts angekommen.',
    'Die Sendung {ref} steht als abgegeben, aber hier hat niemand etwas unterschrieben.',
  ],
  [
    'El seguimiento marca {ref} como entregado el {weekday}, pero aquí no ha llegado nada.',
    'Dice que {ref} está entregado y firmado, pero nadie de aquí ha firmado nada.',
  ],
);

const HIGH_VALUE: Bank = bank(
  [
    '{ref} with {valuable} is lost: it was declared at {amount} and the tracking has not moved since {weekday}.',
    'Shipment {ref} arrived with the crate smashed open. It contained {valuable}, declared value {amount}.',
    'We shipped {valuable}, insured for {amount}, and the consignee says it never reached them. Reference {ref}.',
    '{ref} came back crushed; the equipment inside ({amount} declared value) is clearly broken.',
  ],
  [
    'Die Sendung {ref} mit {valuable} ist verschollen. Deklarierter Wert {amount}, das Tracking steht seit {weekday} still.',
    'Bei {ref} kam die Kiste aufgebrochen an. Darin war ein Gerät im Wert von {amount}, offensichtlich kaputt.',
  ],
  [
    'El envío {ref} con {valuable} se ha perdido; valor declarado {amount} y el seguimiento no se mueve desde el {weekday}.',
    '{ref} llegó con la caja destrozada; el equipo de dentro ({amount} de valor declarado) está roto.',
  ],
);

const HIGH_VALUE_SOFT: Bank = bank(
  [
    'It was quite valuable and I am still working out the exact figure.',
    'The contents were expensive, and I think they were insured.',
  ],
  ['Der Inhalt war ziemlich wertvoll, die genaue Summe muss ich noch klären.'],
  ['El contenido era bastante valioso y todavía estoy calculando la cifra exacta.'],
);

const HIGH_VALUE_CORE_SOFT: Bank = bank(
  [
    'Parcel {ref} was damaged in transit and the equipment inside no longer works.',
    'The shipment {ref} never reached the consignee and the goods in it were important.',
  ],
  ['Das Paket {ref} wurde beim Transport beschädigt, das Gerät darin funktioniert nicht mehr.'],
  ['El paquete {ref} llegó dañado y el equipo de dentro ya no funciona.'],
);

const DAMAGED_LOOKALIKE: Bank = bank(
  [
    'The contents were fairly expensive, so I wanted to flag it early.',
    'It is the second dented box this year, though the contents were fine both times.',
  ],
  [
    'Der Inhalt war nicht ganz billig, deshalb melde ich es lieber gleich.',
    'Es ist schon der zweite eingedrückte Karton in diesem Jahr, der Inhalt war aber beide Male in Ordnung.',
  ],
  [
    'El contenido era bastante caro, así que prefiero avisar cuanto antes.',
    'Es la segunda caja abollada este año, aunque el contenido estaba bien las dos veces.',
  ],
);

const DANGEROUS: Bank = bank(
  [
    '{ref} is leaking an oily liquid onto our loading bay floor and it smells strongly. We have cleared the area.',
    'A crate for {ref} slipped at our dock and a colleague had to go to the clinic with a foot injury.',
    'The box {ref} arrived with sharp metal sticking out of the corner; I cut my hand opening it.',
    'Batteries in {ref} were hot to the touch and the box is swollen. I have put it outside.',
  ],
  [
    'Aus Paket {ref} läuft eine ölige Flüssigkeit aus und riecht stark. Wir haben den Bereich geräumt.',
    'Beim Entladen von {ref} hat sich ein Kollege an einer scharfen Metallkante verletzt.',
  ],
  [
    'Del paquete {ref} gotea un líquido aceitoso con mucho olor; hemos despejado la zona.',
    'Al abrir {ref} un compañero se cortó con un borde metálico y tuvo que ir al médico.',
  ],
);

const DANGEROUS_SOFT: Bank = bank(
  [
    'There is a damp patch on the box and a faint smell. Probably nothing?',
    'The box feels warm on one side. I put it on the step, just in case.',
  ],
  ['Der Karton ist an einer Stelle feucht und riecht leicht. Wahrscheinlich harmlos?'],
  ['La caja está húmeda en una esquina y huele un poco. Seguramente no es nada.'],
);

const DANGEROUS_CORE_SOFT: Bank = bank(
  [
    'Parcel {ref} arrived in poor shape and I am not sure it is safe to open.',
    'Something is off with {ref}, the box looks stained and misshapen.',
  ],
  ['Bei {ref} ist der Karton fleckig und verformt, ich weiß nicht, ob man ihn öffnen sollte.'],
  ['El paquete {ref} llegó manchado y deformado; no sé si es seguro abrirlo.'],
);

const PASSWORD_RESET: Bank = bank(
  [
    "I can't log in to the portal and the reset email never arrives. Can you resend it?",
    'Forgot my password. The reset link says it has expired.',
    "How do I reset my password? I don't see the option on the login page.",
    'Login keeps saying wrong password even after I changed it this morning.',
  ],
  [
    'Ich komme nicht ins Portal, die E-Mail zum Zurücksetzen kommt nicht an. Können Sie sie erneut senden?',
    'Passwort vergessen; der Link zum Zurücksetzen ist abgelaufen.',
  ],
  [
    'No puedo entrar al portal y el correo para restablecer la contraseña no llega. ¿Pueden reenviarlo?',
    'Olvidé mi contraseña y el enlace de restablecimiento ha caducado.',
  ],
);

const LOST_DEVICE: Bank = bank(
  [
    "I got a new phone and can't pass the verification code step. How do I register the new device?",
    'The code for the second login step goes to my old number. Where can I change it?',
    'My authenticator app was wiped when I reset my phone, so I am locked out of the portal.',
  ],
  [
    'Ich habe ein neues Handy und komme beim Bestätigungscode nicht weiter. Wie registriere ich das neue Gerät?',
    'Der Code für die zweite Anmeldestufe geht an eine alte Nummer. Wo kann ich sie ändern?',
  ],
  [
    'Cambié de móvil y no puedo pasar el paso del código de verificación. ¿Cómo registro el nuevo dispositivo?',
    'El código del segundo paso llega a mi número antiguo; ¿dónde puedo cambiarlo?',
  ],
);

const SUSPICIOUS_ACCESS: Bank = bank(
  [
    "I got a notification that my password was changed and I didn't do it. The portal now shows a different email address.",
    "There are bookings in my account that I never made, sent to an address I don't know.",
    "Someone has added a new user to our company account and redirected two pickups. We didn't set that up.",
    "Login alerts from a place I've never been, and my saved delivery addresses have been changed.",
  ],
  [
    'Ich habe eine Meldung bekommen, dass mein Passwort geändert wurde, aber das war ich nicht.',
    'In meinem Konto sind Buchungen, die ich nie gemacht habe, an eine Adresse, die ich nicht kenne.',
  ],
  [
    'Me llegó un aviso de que cambiaron mi contraseña y yo no he sido.',
    'En mi cuenta hay reservas que no hice, enviadas a una dirección que no conozco.',
  ],
);

const SUSPICIOUS_SOFT: Bank = bank(
  [
    'I may have clicked a link in a strange email yesterday. Not sure if anything happened to my account.',
    'The login page looked slightly different today, and I got a code I did not ask for.',
  ],
  [
    'Ich habe gestern vielleicht auf einen Link in einer seltsamen E-Mail geklickt. Ob etwas passiert ist, weiß ich nicht.',
  ],
  ['Quizá hice clic ayer en un enlace de un correo raro. No sé si ha pasado algo con mi cuenta.'],
);

const LOCKED_OUT: Bank = bank(
  [
    'Our account is locked after too many failed logins and we have {count} pallets to book before the {weekday} cutoff.',
    'Can not get into the portal and the pickup must be booked by 4 pm today. Please unlock the account now.',
    'The portal says the account is blocked. Our drivers cannot print labels and the truck arrives in an hour.',
  ],
  [
    'Unser Konto ist nach zu vielen Fehlversuchen gesperrt, und wir müssen noch {count} Paletten vor dem Stichtag {weekday} buchen.',
    'Wir kommen nicht ins Portal; die Abholung muss heute bis 16 Uhr gebucht sein. Bitte entsperren Sie das Konto sofort.',
  ],
  [
    'Nuestra cuenta está bloqueada tras varios intentos fallidos y tenemos {count} palés que reservar antes del cierre del {weekday}.',
    'No podemos entrar al portal y la recogida debe reservarse hoy antes de las 16:00. Por favor, desbloqueen la cuenta ya.',
  ],
);

const LOCKED_SOFT: Bank = bank(
  [
    'Locked out of the portal again; hopefully this can be fixed before our next pickup.',
    'The account is blocked and we have a pickup coming up soon.',
  ],
  ['Das Konto ist gesperrt, und bald steht eine Abholung an.'],
  ['La cuenta está bloqueada y pronto tenemos una recogida.'],
);

const CUSTOMS_DOCS: Bank = bank(
  [
    'Which documents do I need for {ref} going to a non-EU address? The booking page only mentions an invoice.',
    'Do you need a commercial invoice in addition to the packing list for {ref}?',
    'Can you tell me what the customs reference on the label for {ref} means and where I enter it?',
    'Where can I upload the customs declaration for {ref}?',
  ],
  [
    'Welche Papiere brauche ich für {ref} an eine Adresse außerhalb der EU? Auf der Buchungsseite steht nur eine Rechnung.',
    'Wo kann ich die Zollerklärung für {ref} hochladen?',
  ],
  [
    '¿Qué documentos necesito para {ref} con destino fuera de la UE? En la página de reserva solo mencionan una factura.',
    '¿Dónde puedo subir la declaración de aduana de {ref}?',
  ],
);

const CUSTOMS_NOTICE: Bank = bank(
  [
    'I received a notice that {ref} is waiting at customs and a fee of {amount} is due. Is that correct and how do I pay?',
    "The status of {ref} says 'customs clearance in progress' for {days} days. Is that normal?",
    'Customs asked for a description of what is in {ref}. Where do I send it?',
  ],
  [
    'Ich habe eine Mitteilung bekommen, dass {ref} beim Zoll liegt und {amount} fällig sind. Stimmt das, und wie bezahle ich?',
    "Bei {ref} steht seit {days} Tagen 'Zollabfertigung läuft'. Ist das normal?",
  ],
  [
    'Recibí un aviso de que {ref} está en aduana y debo pagar {amount}. ¿Es correcto y cómo lo pago?',
    '{ref} lleva {days} días en despacho de aduana. ¿Es normal?',
  ],
);

const DUTIES_BILLING: Bank = bank(
  [
    'Why am I being charged {amount} for import duties on {invoice}? I thought duties were included in the shipping price.',
    'The invoice {invoice} shows customs duty of {amount} that was not in the quote. Who decides this?',
    'Import duty of {amount} appeared on {invoice} for {ref}. Is this something you bill or the customs office?',
  ],
  [
    'Warum werden mir auf der Rechnung {invoice} Einfuhrabgaben von {amount} berechnet? Ich dachte, die sind im Versandpreis enthalten.',
    'Auf {invoice} stehen Zollgebühren von {amount}, die nicht im Angebot waren. Wer legt das fest?',
  ],
  [
    '¿Por qué me cobran {amount} de aranceles en la factura {invoice}? Pensaba que estaban incluidos en el precio del envío.',
    'La factura {invoice} muestra {amount} de derechos de aduana que no estaban en el presupuesto. ¿Quién lo decide?',
  ],
);

const CUSTOMS_HOLD: Bank = bank(
  [
    '{ref} is held at customs and they want a revised invoice by {weekday}, otherwise it goes back to the sender.',
    'Customs gave us until {weekday} to prove the origin of the goods in {ref}; after that daily storage fees start and the goods go back.',
    'Customs has stopped {ref} and says the paperwork is incomplete. The goods are perishable and the clock is running.',
  ],
  [
    '{ref} wird vom Zoll festgehalten, bis {weekday} soll eine korrigierte Rechnung vorliegen, sonst geht die Sendung zurück.',
    'Der Zoll hat {ref} gestoppt, die Papiere seien unvollständig. Die Ware ist verderblich, die Zeit läuft.',
  ],
  [
    'Aduanas retiene {ref} y pide una factura corregida antes del {weekday}; si no, el envío vuelve al remitente.',
    'Aduanas ha parado {ref} por papeles incompletos. La mercancía es perecedera y el tiempo corre.',
  ],
);

const CUSTOMS_HOLD_SOFT: Bank = bank(
  [
    'Customs has asked for something more on {ref}. Not sure how long we have.',
    'There is a note from customs on {ref} and I am not sure what they need from us.',
  ],
  ['Der Zoll hat bei {ref} etwas nachgefordert. Ich weiß nicht, wie viel Zeit wir haben.'],
  ['Aduanas ha pedido algo más sobre {ref}. No sé de cuánto tiempo disponemos.'],
);

const PRAISE: Bank = bank(
  [
    'Just wanted to say thanks: the driver for {ref} was friendly and delivered right on time.',
    'Great service this week, {ref} arrived a day early and well packed. Thank you.',
    'Compliment for the depot team: they found my missing label and re-sent {ref} within an hour.',
  ],
  [
    'Ich wollte mich bedanken: Der Fahrer von {ref} war freundlich und pünktlich.',
    'Tolle Leistung diese Woche, {ref} war einen Tag früher da und gut verpackt.',
  ],
  [
    'Solo quería dar las gracias: el repartidor de {ref} fue muy amable y llegó puntual.',
    'Muy buen servicio esta semana, {ref} llegó un día antes y bien embalado.',
  ],
);

const PRAISE_LOOKALIKE: Bank = bank(
  [
    'It was a day later than the estimate, but I know the weather was bad.',
    'The label was a bit hard to read, but the driver sorted it out on the spot.',
  ],
  [
    'Es war einen Tag später als angekündigt, aber bei dem Wetter verständlich.',
    'Das Etikett war schwer lesbar, aber der Fahrer hat es direkt geklärt.',
  ],
  [
    'Llegó un día más tarde de lo previsto, pero con ese tiempo es comprensible.',
    'La etiqueta era difícil de leer, pero el repartidor lo resolvió en el momento.',
  ],
);

const DRIVER_CONDUCT: Bank = bank(
  [
    'The driver delivering {ref} shouted at my neighbour and threw the box over the gate. I want a person to look into this.',
    'Your van was parked across our dock entrance for an hour and the driver was rude when asked to move. Parcel {ref}.',
    'The driver dropped {ref} and just left, laughing. This is not the first time.',
  ],
  [
    'Der Fahrer von {ref} hat meinen Nachbarn angeschrien und den Karton über das Tor geworfen. Das soll sich bitte jemand ansehen.',
    'Der Transporter stand eine Stunde vor unserer Einfahrt, und der Fahrer wurde unhöflich, als wir ihn baten wegzufahren.',
  ],
  [
    'El repartidor de {ref} gritó a mi vecino y lanzó la caja por encima de la valla. Quiero que alguien lo revise.',
    'Su furgoneta bloqueó nuestra entrada durante una hora y el conductor fue maleducado cuando se lo pedimos.',
  ],
);

const DRIVER_SOFT: Bank = bank(
  [
    'The driver was rude to me at the door and I did not feel comfortable, though nothing happened.',
    'The driver was very short with me today. Probably a bad day, but I thought you should know.',
  ],
  [
    'Der Fahrer war an der Tür sehr unfreundlich, und ich fühlte mich unwohl, auch wenn nichts passiert ist.',
  ],
  [
    'El repartidor fue muy seco conmigo en la puerta y no me hizo sentir a gusto, aunque no pasó nada.',
  ],
);

const DEPOT_HOURS: Bank = bank(
  [
    'What time does {depot} open on {weekday}? I want to collect {ref} in person.',
    'Can I collect {ref} at {depot} on Saturday, and what should I bring?',
    'Is {depot} open on public holidays?',
  ],
  [
    'Wann öffnet {depot} am {weekday}? Ich möchte {ref} persönlich abholen.',
    'Hat {depot} an Feiertagen geöffnet?',
  ],
  [
    '¿A qué hora abre {depot} el {weekday}? Quiero recoger {ref} personalmente.',
    '¿Está abierto {depot} los días festivos?',
  ],
);

const LEGAL_THREAT: Bank = bank(
  [
    'If {ref} is not sorted out by {weekday} I will be speaking to my lawyer and to the local newspaper.',
    'This is formal notice: {ref} was lost on your watch. I am considering legal action unless someone senior calls me.',
    'I have posted about this on social media and will contact a consumer protection authority about {ref} unless you respond.',
  ],
  [
    'Wenn {ref} nicht bis {weekday} geklärt ist, wende ich mich an meinen Anwalt und an die Presse.',
    'Das ist eine förmliche Mitteilung: {ref} ging in Ihrer Obhut verloren. Ich prüfe rechtliche Schritte, falls sich niemand Verantwortliches meldet.',
  ],
  [
    'Si {ref} no se resuelve antes del {weekday}, hablaré con mi abogado y con la prensa.',
    'Esto es un aviso formal: {ref} se perdió bajo su responsabilidad. Valoraré acciones legales si no me llama alguien con autoridad.',
  ],
);

const LEGAL_SOFT: Bank = bank(
  [
    'I am running out of patience with {ref} and will be asking around about what my options are.',
    'If this carries on I will have to take it further, though I would rather settle it with you.',
  ],
  [
    'Bei {ref} geht mir langsam die Geduld aus, ich werde mich nach meinen Möglichkeiten erkundigen.',
  ],
  ['Se me agota la paciencia con {ref} y voy a informarme sobre mis opciones.'],
);

const WRONG_INBOX: Bank = bank(
  [
    'We offer discounted pallet racking for growing warehouses. May we send you our catalogue?',
    'Sorry, wrong address. This message was meant for our supplier, please ignore it.',
    'I am writing from a software company about a route optimisation tool. Who is the right contact?',
  ],
  [
    'Wir bieten günstige Palettenregale für wachsende Lager an. Dürfen wir Ihnen unseren Katalog senden?',
    'Entschuldigung, falsche Adresse. Diese Nachricht war für unseren Lieferanten gedacht, bitte ignorieren.',
  ],
  [
    'Ofrecemos estanterías para palés a buen precio. ¿Podemos enviarles nuestro catálogo?',
    'Perdón, dirección equivocada. Este mensaje era para nuestro proveedor; por favor, ignórenlo.',
  ],
);

const VAGUE_HELP: Bank = bank(
  [
    'I need help with something. Can someone get back to me?',
    'Question about my order.',
    'Please call me back.',
    'Something is wrong with my shipment, not sure how to explain it.',
  ],
  ['Ich brauche Hilfe bei etwas. Kann sich jemand melden?', 'Bitte rufen Sie mich zurück.'],
  ['Necesito ayuda con algo. ¿Alguien puede contactarme?', 'Por favor, llámenme.'],
);

const VAGUE_SOFT: Bank = bank(
  [
    'It is quite important to me, though I would rather explain by phone.',
    'It is about a shipment, but I do not have the number with me.',
  ],
  ['Es ist mir wichtig, ich erkläre es aber lieber am Telefon.'],
  ['Es importante para mí, pero prefiero explicarlo por teléfono.'],
);

export const TICKET_ARCHETYPES = [
  'wismo_routine',
  'delivery_reschedule_ask',
  'stuck_repeat_contact',
  'time_critical_delay',
  'invoice_copy_request',
  'surcharge_question',
  'double_charge_chase',
  'damaged_minor',
  'missing_contents',
  'delivered_not_received',
  'high_value_loss_or_damage',
  'dangerous_or_injury',
  'password_reset_lockout',
  'lost_device_second_step',
  'suspicious_account_activity',
  'locked_out_before_cutoff',
  'customs_documents_question',
  'customs_notice_routine',
  'duties_versus_billing',
  'customs_hold_deadline',
  'praise_thanks',
  'driver_conduct_complaint',
  'depot_hours_question',
  'legal_or_press_threat',
  'wrong_inbox_or_vendor_pitch',
  'vague_help_request',
] as const;
export type TicketArchetype = (typeof TICKET_ARCHETYPES)[number];

/**
 * What a customer writes in each situation. A "hard" row swaps the clear signal for a hedged one
 * (or none), so the text alone does not settle the label.
 */
export const TICKET_TEXT: Readonly<Record<TicketArchetype, TicketText>> = {
  wismo_routine: { core: WISMO, lookalike: [REPEAT_SOFT, CRITICAL_SOFT] },
  delivery_reschedule_ask: { core: RESCHEDULE, lookalike: [CRITICAL_SOFT] },
  stuck_repeat_contact: { core: WISMO, signal: REPEAT_CONTACT, soft: REPEAT_SOFT },
  time_critical_delay: { core: WISMO, signal: CRITICAL, soft: CRITICAL_SOFT },
  invoice_copy_request: { core: INVOICE_COPY },
  surcharge_question: { core: SURCHARGE, soft: SURCHARGE_SOFT },
  double_charge_chase: { core: DOUBLE_CHARGE, signal: CHASED, soft: CHASED_SOFT },
  damaged_minor: { core: DAMAGED_MINOR, lookalike: [DAMAGED_LOOKALIKE] },
  missing_contents: { core: MISSING_CONTENTS, lookalike: [HIGH_VALUE_SOFT] },
  delivered_not_received: { core: DELIVERED_NOT_RECEIVED, lookalike: [HIGH_VALUE_SOFT] },
  high_value_loss_or_damage: {
    core: HIGH_VALUE,
    softCore: HIGH_VALUE_CORE_SOFT,
    soft: HIGH_VALUE_SOFT,
  },
  dangerous_or_injury: { core: DANGEROUS, softCore: DANGEROUS_CORE_SOFT, soft: DANGEROUS_SOFT },
  password_reset_lockout: { core: PASSWORD_RESET, lookalike: [SUSPICIOUS_SOFT] },
  lost_device_second_step: { core: LOST_DEVICE, lookalike: [LOCKED_SOFT] },
  suspicious_account_activity: { core: SUSPICIOUS_ACCESS, softCore: SUSPICIOUS_SOFT },
  locked_out_before_cutoff: { core: LOCKED_OUT, softCore: LOCKED_SOFT },
  customs_documents_question: { core: CUSTOMS_DOCS, lookalike: [CUSTOMS_HOLD_SOFT] },
  customs_notice_routine: { core: CUSTOMS_NOTICE, lookalike: [CUSTOMS_HOLD_SOFT] },
  duties_versus_billing: { core: DUTIES_BILLING, lookalike: [SURCHARGE_SOFT] },
  customs_hold_deadline: { core: CUSTOMS_HOLD, softCore: CUSTOMS_HOLD_SOFT },
  praise_thanks: { core: PRAISE, lookalike: [PRAISE_LOOKALIKE] },
  driver_conduct_complaint: { core: DRIVER_CONDUCT, softCore: DRIVER_SOFT },
  depot_hours_question: { core: DEPOT_HOURS },
  legal_or_press_threat: { core: LEGAL_THREAT, softCore: LEGAL_SOFT },
  wrong_inbox_or_vendor_pitch: { core: WRONG_INBOX },
  vague_help_request: { core: VAGUE_HELP, soft: VAGUE_SOFT },
};

/** One-line remarks about another topic; they make a few tickets mixed without changing the main issue. */
export const SIDE_NOTES: Readonly<Record<Exclude<TicketCategory, 'other'>, Bank>> = {
  delivery_status: bank(
    [
      'Also, when is my next parcel due?',
      'By the way, the second shipment has not shown up either.',
      'And the other parcel still shows no movement.',
    ],
    [
      'Übrigens ist die zweite Sendung auch noch nicht da.',
      'Und wann kommt eigentlich mein nächstes Paket?',
    ],
    ['Por cierto, el otro envío tampoco ha llegado.', '¿Y cuándo llegará mi siguiente paquete?'],
  ),
  billing: bank(
    [
      "Also, last month's invoice looks off to me.",
      'By the way, could you resend my latest invoice?',
      'Separately, I think I was billed for something I did not order.',
    ],
    [
      'Außerdem kommt mir die Rechnung vom letzten Monat falsch vor.',
      'Könnten Sie mir übrigens noch die letzte Rechnung schicken?',
    ],
    [
      'Además, la factura del mes pasado me parece incorrecta.',
      'Por cierto, ¿pueden reenviarme la última factura?',
    ],
  ),
  damaged_or_missing: bank(
    [
      'The box was a bit dented too, by the way.',
      'One item also looked scratched.',
      'Also, I think a part is missing from the order.',
    ],
    [
      'Der Karton war übrigens auch etwas eingedrückt.',
      'Außerdem fehlt wohl ein Teil der Bestellung.',
    ],
    [
      'Por cierto, la caja también estaba algo abollada.',
      'Además, creo que falta una pieza del pedido.',
    ],
  ),
  account_access: bank(
    [
      "Oh, and I can't log in to the portal either.",
      'My password does not work anymore, on top of everything.',
      'The app keeps logging me out as well.',
    ],
    [
      'Ach ja, ins Portal komme ich auch nicht mehr hinein.',
      'Außerdem funktioniert mein Passwort nicht mehr.',
    ],
    ['Ah, y tampoco puedo entrar al portal.', 'Además, mi contraseña ya no funciona.'],
  ),
  customs_paperwork: bank(
    [
      'Also, do I need a customs form for the next shipment?',
      'Does this need a customs declaration, by the way?',
      'Another question: where do I find the customs reference?',
    ],
    [
      'Brauche ich übrigens für die nächste Sendung ein Zollformular?',
      'Noch eine Frage: Wo finde ich die Zollreferenz?',
    ],
    [
      'Además, ¿necesito un formulario de aduana para el próximo envío?',
      'Otra pregunta: ¿dónde encuentro la referencia de aduana?',
    ],
  ),
};

export const TICKET_SUBJECTS: Readonly<Record<TicketCategory, Bank>> = {
  delivery_status: bank(
    [
      'Where is my parcel?',
      'Delivery update needed',
      'Parcel not arrived',
      'Tracking not updating',
      'Re: delivery',
    ],
    ['Wo ist mein Paket?', 'Sendungsstatus', 'Lieferung noch nicht da'],
    ['¿Dónde está mi paquete?', 'Estado del envío', 'Mi paquete no llega'],
  ),
  billing: bank(
    ['Invoice question', 'Charge on my account', 'Copy of invoice needed', 'Payment issue'],
    ['Frage zur Rechnung', 'Abbuchung', 'Rechnungskopie'],
    ['Consulta sobre factura', 'Cobro en mi cuenta', 'Copia de factura'],
  ),
  damaged_or_missing: bank(
    [
      'Damaged parcel',
      'Missing items',
      'Marked delivered but not received',
      'Problem with my delivery',
      'Claim',
    ],
    ['Beschädigte Sendung', 'Inhalt fehlt', 'Als zugestellt markiert'],
    ['Paquete dañado', 'Faltan artículos', 'Marcado como entregado'],
  ),
  account_access: bank(
    ['Cannot log in', 'Account locked', 'Password reset', 'Login problem', 'Account alert'],
    ['Anmeldung nicht möglich', 'Konto gesperrt', 'Passwort zurücksetzen'],
    ['No puedo iniciar sesión', 'Cuenta bloqueada', 'Restablecer contraseña'],
  ),
  customs_paperwork: bank(
    ['Customs documents', 'Customs question', 'Shipment at customs', 'Import duties'],
    ['Zollunterlagen', 'Frage zum Zoll', 'Sendung beim Zoll'],
    ['Documentos de aduana', 'Pregunta sobre aduana', 'Envío en aduana'],
  ),
  other: bank(
    ['Feedback', 'Question', 'Hello', 'Enquiry', 'Complaint', 'Message for the team'],
    ['Feedback', 'Anfrage', 'Hallo'],
    ['Comentarios', 'Consulta', 'Hola'],
  ),
};

export const GENERIC_SUBJECTS: Bank = bank(
  [
    'Help please',
    'Urgent',
    'Question about my shipment',
    'Need assistance',
    'Quick question',
    'Follow-up',
  ],
  ['Hilfe', 'Dringend', 'Frage zu meiner Sendung'],
  ['Ayuda', 'Urgente', 'Consulta sobre mi envío'],
);

export const CHAT_SUBJECTS: Bank = bank(
  ['Chat enquiry', 'Web chat', 'Chat with support'],
  ['Chat-Anfrage', 'Web-Chat'],
  ['Consulta por chat', 'Chat web'],
);

export const PHONE_SUBJECTS: Bank = bank(
  ['Call transcript', 'Inbound call', 'Phone call'],
  ['Gesprächsprotokoll', 'Eingehender Anruf'],
  ['Transcripción de llamada', 'Llamada entrante'],
);

export const ASKS: Bank = bank(
  [
    'Please let me know what happens next.',
    'Can someone check this for me?',
    'What can you do about it?',
    'Let me know if you need anything from my side.',
    'Could you look into it?',
    'What are my options here?',
    'Please advise.',
    'What is the next step?',
    'Could someone get back to me on this?',
    'Can you confirm you have received this?',
    'Any idea how we proceed from here?',
    'I would like to know what happens now.',
  ],
  [
    'Bitte sagen Sie mir, wie es weitergeht.',
    'Kann sich das bitte jemand ansehen?',
    'Was können Sie da tun?',
    'Sagen Sie mir bitte, falls Sie noch etwas von mir brauchen.',
    'Könnten Sie das prüfen?',
    'Was ist jetzt der nächste Schritt?',
    'Bitte um Rückmeldung.',
  ],
  [
    'Díganme, por favor, cómo seguimos.',
    '¿Puede alguien revisarlo?',
    '¿Qué pueden hacer al respecto?',
    'Avísenme si necesitan algo de mi parte.',
    '¿Podrían mirarlo, por favor?',
    '¿Cuál es el siguiente paso?',
    'Quedo a la espera de su respuesta.',
  ],
);
