import { bank, type Bank } from './warmup-common';
import { BOOKING_TEXT } from './warmup-tool-router-booking';
import { CHANGE_CLAIM_TEXT } from './warmup-tool-router-change-claim';
import { NONE_TEXT } from './warmup-tool-router-none';
import { TRACK_TEXT } from './warmup-tool-router-track';
import type {
  ConversationKind,
  RouterArchetype,
  RouterText,
  Tool,
} from './warmup-tool-router-types';

export {
  CONVERSATION_KINDS,
  ROUTER_ARCHETYPES,
  TOOLS,
  type ConversationKind,
  type RouterArchetype,
  type RouterText,
  type Tool,
} from './warmup-tool-router-types';

export const ROUTER_TEXT: Readonly<Record<RouterArchetype, RouterText>> = {
  ...TRACK_TEXT,
  ...BOOKING_TEXT,
  ...CHANGE_CLAIM_TEXT,
  ...NONE_TEXT,
};

/** Statuses a delivery change can still act on: the parcel has not arrived yet. */
export const STATUS_PHRASES: Bank = bank(
  [
    'out for delivery and expected before 17:00',
    'at the local depot and due out for delivery tomorrow',
    'still in transit and expected on {weekday}',
    'out for delivery and should arrive this afternoon',
  ],
  [
    'in der Zustellung ist und vor 17:00 Uhr erwartet wird',
    'im Depot liegt und morgen ausgeliefert werden soll',
    'noch unterwegs ist und am {weekday} erwartet wird',
    'in der Zustellung ist und heute Nachmittag ankommen sollte',
  ],
  [
    'está en reparto y llegará antes de las 17:00',
    'está en el centro local y saldrá a reparto mañana',
    'sigue en tránsito y se espera para el {weekday}',
    'está en reparto y debería llegar esta tarde',
  ],
);

/** Third-person summaries of the earlier conversation, shown in conversation_so_far. */
export const CONVERSATIONS: Readonly<Record<ConversationKind, Bank>> = {
  status_given: bank(
    [
      'The customer asked where parcel {ref} is. The assistant replied that it is {status}.',
      'Earlier the customer wanted an update on {ref}. The assistant said that it is {status}.',
      'The customer checked on {ref} and was told by the assistant that it is {status}.',
    ],
    [
      'Kundenfrage zum Paket {ref}: Der Assistent antwortete, dass die Sendung {status}.',
      'Die Kundschaft wollte den Stand von {ref} wissen. Der Assistent sagte, dass die Sendung {status}.',
    ],
    [
      'Consulta sobre el paquete {ref}: el asistente respondió que el envío {status}.',
      'Se preguntó por el estado de {ref}. El asistente indicó que el envío {status}.',
    ],
  ),
  quote_given: bank(
    [
      'The customer asked for a price to send a {kg} kg parcel. The assistant quoted {price} for standard delivery and {price2} for express.',
      'Earlier the customer wanted a price for a {kg} kg parcel. The assistant offered standard delivery at {price} and express at {price2}.',
      'The assistant gave the customer two prices for a {kg} kg parcel: {price} for standard and {price2} for express.',
    ],
    [
      'Die Kundschaft fragte nach dem Preis für ein Paket mit {kg} kg. Der Assistent nannte {price} für Standard und {price2} für Express.',
      'Der Assistent nannte für ein Paket mit {kg} kg zwei Preise: {price} für Standard, {price2} für Express.',
    ],
    [
      'Se consultó el precio de un paquete de {kg} kg. El asistente indicó {price} por el envío estándar y {price2} por el exprés.',
      'El asistente dio dos precios para un paquete de {kg} kg: {price} el estándar y {price2} el exprés.',
    ],
  ),
  claim_info: bank(
    [
      'The customer reported that parcel {ref} arrived damaged. The assistant explained that a claim can be opened and asked for photos.',
      'Earlier the customer said {ref} was damaged on arrival. The assistant said a claim is possible and asked for photos of the damage.',
      'The assistant told the customer that a damage claim for {ref} needs photos of the box and the contents.',
    ],
    [
      'Die Kundschaft meldete, dass das Paket {ref} beschädigt ankam. Der Assistent erklärte, dass eine Reklamation möglich ist, und bat um Fotos.',
      'Der Assistent sagte, dass für {ref} eine Schadensmeldung mit Fotos von Karton und Inhalt nötig ist.',
    ],
    [
      'Se informó de que el paquete {ref} llegó dañado. El asistente explicó que se puede abrir una reclamación y pidió fotos.',
      'El asistente indicó que para {ref} una reclamación por daños necesita fotos de la caja y del contenido.',
    ],
  ),
  faq_answered: bank(
    [
      'The customer asked about the maximum parcel weight. The assistant said it is 30 kg.',
      'The customer asked when the depot is open. The assistant said it is open on Saturdays until noon.',
      'The customer asked how long standard delivery takes. The assistant said two to four working days.',
    ],
    [
      'Die Kundschaft fragte nach dem maximalen Paketgewicht. Der Assistent nannte 30 kg.',
      'Gefragt wurde, wie lange die Standardzustellung dauert. Der Assistent antwortete: zwei bis vier Werktage.',
    ],
    [
      'Se preguntó por el peso máximo de un paquete. El asistente indicó 30 kg.',
      'Se preguntó cuánto tarda la entrega estándar. El asistente respondió: de dos a cuatro días laborables.',
    ],
  ),
};

/** Whether the summary of an earlier conversation quotes a tracking number. */
export const CONVERSATION_HAS_REF: Readonly<Record<ConversationKind, boolean>> = {
  status_given: true,
  quote_given: false,
  claim_info: true,
  faq_answered: false,
};

/** A harmless extra sentence per tool: context that does not change which tool is needed. */
export const DETAILS: Readonly<Record<Tool, Bank>> = {
  track_shipment: bank(
    [
      'It was supposed to arrive on {weekday}.',
      'The last update I saw was a few days ago.',
      "I've been waiting for {days} days now.",
      'A quick answer would be really appreciated.',
      "It's a birthday gift, so timing matters.",
    ],
    [
      'Es sollte am {weekday} ankommen.',
      'Das letzte Update, das ich gesehen habe, liegt einige Tage zurück.',
      'Ich warte jetzt seit {days} Tagen.',
      'Eine schnelle Antwort wäre sehr hilfreich.',
    ],
    [
      'Debía llegar el {weekday}.',
      'Llevo {days} días esperando.',
      'Es un regalo de cumpleaños, así que el momento importa.',
      'La última actualización que vi fue hace unos días.',
    ],
  ),
  get_quote: bank(
    [
      "It's already well packed.",
      'Standard delivery is fine for now.',
      "I've shipped with other carriers before.",
      'A rough figure is fine for now.',
    ],
    [
      'Es ist schon gut verpackt.',
      'Standardzustellung reicht erst einmal.',
      'Ich habe schon mit anderen Anbietern verschickt.',
      'Eine grobe Zahl reicht mir fürs Erste.',
    ],
    [
      'Ya está bien embalado.',
      'Por ahora vale la entrega estándar.',
      'Ya he enviado con otras empresas antes.',
      'Por ahora me vale una cifra aproximada.',
    ],
  ),
  schedule_pickup: bank(
    [
      'Everything is packed and labelled.',
      'Someone will be there when the driver arrives.',
      'Nothing needs special handling.',
      'There is parking right outside.',
      'The driver can call me on arrival.',
    ],
    [
      'Alles ist verpackt und beschriftet.',
      'Beim Eintreffen des Fahrers ist jemand vor Ort.',
      'Es braucht keine besondere Handhabung.',
      'Direkt vor dem Haus gibt es Parkplätze.',
      'Der Fahrer kann mich bei der Ankunft anrufen.',
    ],
    [
      'Todo está embalado y etiquetado.',
      'Habrá alguien cuando llegue el repartidor.',
      'No necesita un trato especial.',
      'Hay aparcamiento justo enfrente.',
      'El repartidor puede llamarme al llegar.',
    ],
  ),
  change_delivery: bank(
    [
      "I'd like a confirmation once it's done.",
      'Sorry for the short notice.',
      'Nobody is in on {weekday}.',
      "It's the only delivery I'm expecting this week.",
      "I've used your service before without any problems.",
    ],
    [
      'Ich hätte gern eine Bestätigung, sobald es erledigt ist.',
      'Entschuldigung für die kurzfristige Anfrage.',
      'Am {weekday} ist niemand da.',
      'Es ist die einzige Lieferung, die ich diese Woche erwarte.',
      'Ich habe Ihren Service schon früher ohne Probleme genutzt.',
    ],
    [
      'Me gustaría recibir una confirmación cuando esté hecho.',
      'Perdón por avisar con tan poco tiempo.',
      'El {weekday} no hay nadie.',
      'Es la única entrega que espero esta semana.',
      'Ya he usado su servicio antes sin ningún problema.',
    ],
  ),
  file_claim: bank(
    [
      'I have photos of the box and the contents.',
      'The goods were worth about {amount}.',
      'I kept all the packaging.',
      "It was a gift, so I'm quite annoyed.",
      'The delivery note is still in the box.',
    ],
    [
      'Ich habe Fotos vom Karton und vom Inhalt.',
      'Die Ware hatte einen Wert von etwa {amount}.',
      'Die komplette Verpackung habe ich aufbewahrt.',
    ],
    [
      'Tengo fotos de la caja y del contenido.',
      'La mercancía valía unos {amount}.',
      'Guardé todo el embalaje.',
    ],
  ),
  none: bank(
    [
      'Sorry if this is a silly question.',
      "I'm new to this.",
      'Just curious.',
      "I haven't used your service before.",
      "It's for my own planning.",
    ],
    [
      'Entschuldigung, falls das eine dumme Frage ist.',
      'Ich bin neu hier.',
      'Ich frage nur aus Neugier.',
    ],
    [
      'Perdón si es una pregunta tonta.',
      'Es la primera vez que uso el servicio.',
      'Solo por curiosidad.',
    ],
  ),
};

/** Replaces the quote details for an urgent shipment abroad, where "no rush" would contradict the ask. */
export const EXPRESS_DETAILS: Bank = bank(
  [
    'It has to arrive within a few days.',
    'The recipient is waiting for it.',
    "It's a one-off shipment.",
    'It is a sample for a customer.',
  ],
  [
    'Es muss innerhalb weniger Tage ankommen.',
    'Der Empfänger wartet darauf.',
    'Es ist eine einmalige Sendung.',
    'Es ist ein Muster für einen Kunden.',
  ],
  [
    'Tiene que llegar en pocos días.',
    'El destinatario lo está esperando.',
    'Es un envío puntual.',
    'Es una muestra para un cliente.',
  ],
);

/** Replaces the status details for a parcel the tracking page already shows as delivered. */
export const DELIVERED_DETAILS: Bank = bank(
  [
    "I've already asked my neighbours.",
    'I checked the porch and the mailroom too.',
    "It's been {days} days since I ordered it.",
    'I really need it this week.',
    "I don't want to wait much longer.",
  ],
  [
    'Bei den Nachbarn habe ich schon gefragt.',
    'Auch im Hausflur und auf dem Balkon habe ich nachgesehen.',
    'Ich brauche es unbedingt diese Woche.',
  ],
  [
    'Ya pregunté a los vecinos.',
    'También miré en el portal y en el garaje.',
    'Lo necesito sin falta esta semana.',
  ],
);

/** Replaces the status details for a request about who received a delivery. */
export const PROOF_DETAILS: Bank = bank(
  [
    'I need this for my records.',
    'A written answer is fine for me.',
    'Our accounts team is asking me for it.',
    'It is for a file I have to complete this week.',
  ],
  [
    'Ich brauche das für meine Unterlagen.',
    'Eine schriftliche Antwort genügt mir.',
    'Unsere Buchhaltung fragt danach.',
  ],
  [
    'Lo necesito para mis registros.',
    'Me basta con una respuesta por escrito.',
    'Nuestro departamento de contabilidad me lo está pidiendo.',
  ],
);

/** Replaces the status details when the customer has no tracking number to quote. */
export const NO_NUMBER_DETAILS: Bank = bank(
  [
    "I'd like to know whether I should keep waiting.",
    "I've been waiting in for it.",
    "I'm not sure where else to look.",
    'It should have been here by now.',
  ],
  [
    'Ich möchte wissen, ob ich weiter warten soll.',
    'Ich warte zu Hause darauf.',
    'Ich weiß nicht, wo ich sonst nachsehen soll.',
  ],
  ['Quiero saber si debo seguir esperando.', 'Estoy esperando en casa.', 'No sé dónde más mirar.'],
);

/** Replaces the claim details for a parcel that never arrived, where photos of the goods cannot exist. */
export const LOST_DETAILS: Bank = bank(
  [
    'The goods were worth about {amount}.',
    "It was a gift, so I'm quite annoyed.",
    "I've asked the neighbours and nobody has it.",
    "It's been {days} days now.",
    'I paid extra for tracked delivery.',
  ],
  [
    'Die Ware hatte einen Wert von etwa {amount}.',
    'Bei den Nachbarn habe ich schon nachgefragt, dort ist es nicht.',
    'Es sind schon {days} Tage vergangen.',
  ],
  [
    'La mercancía valía unos {amount}.',
    'Ya pregunté a los vecinos y no lo tienen.',
    'Han pasado ya {days} días.',
  ],
);

/** Words from another tool's vocabulary that do not change what the customer wants. */
export const CONTRASTS: Readonly<Partial<Record<Tool, Bank>>> = {
  track_shipment: bank(
    [
      "I'm not complaining, I just want to know where it is.",
      'No need for any claim, I only want a status.',
      "I don't want to change anything, I only want to see where it is.",
      'This is only a question about where it is, nothing more.',
      "I'm not after a refund, just the location.",
    ],
    [
      'Ich möchte mich nicht beschweren, ich will nur wissen, wo es ist.',
      'Ändern möchte ich nichts, ich will nur den Stand sehen.',
      'Es geht mir nur um den aktuellen Aufenthaltsort, um nichts sonst.',
    ],
    [
      'No es una queja, solo quiero saber dónde está.',
      'No quiero cambiar nada, solo ver el estado.',
      'Solo pregunto por la ubicación, nada más.',
    ],
  ),
  get_quote: bank(
    [
      "I'm not ready to book anything yet, I only want a price.",
      'No pickup needed for now, just the cost.',
      "I'm only comparing prices at the moment.",
      'Nothing to book today, I just need a figure for a budget.',
      "I'd like to know the cost before I decide anything.",
    ],
    [
      'Ich möchte noch nichts buchen, nur einen Preis erfahren.',
      'Eine Abholung brauche ich noch nicht, nur die Kosten.',
      'Ich will erst die Kosten kennen, bevor ich etwas entscheide.',
    ],
    [
      'Todavía no quiero reservar nada, solo el precio.',
      'Por ahora no necesito recogida, solo el coste.',
      'Primero quiero saber el coste antes de decidir nada.',
    ],
  ),
  schedule_pickup: bank(
    [
      'I already have the price, I just need the date booked.',
      'No quote needed, I know the rates.',
      'The price is not the issue, I only need a driver at the door.',
      'The cost is already agreed, so this is only about the date.',
      "I don't need any advice, just a driver and a time slot.",
    ],
    [
      'Den Preis kenne ich schon, ich brauche nur den Termin.',
      'Ein Angebot brauche ich nicht, nur die Abholung.',
      'Der Preis ist vereinbart, es geht nur noch um den Termin.',
    ],
    [
      'Ya tengo el precio, solo necesito reservar la fecha.',
      'No necesito presupuesto, solo que alguien venga a recogerlo.',
      'El precio ya está acordado, solo falta la fecha.',
    ],
  ),
  change_delivery: bank(
    [
      'No complaint, I just need a different arrangement.',
      'Nothing is wrong with the parcel, I only need the delivery sorted differently.',
      "I'm not asking for a status, only a change to how it arrives.",
      "It's not lost or damaged, it just needs to arrive another way.",
      'The parcel is fine, the arrangement is what has to change.',
    ],
    [
      'Es gibt keine Beschwerde, ich brauche nur eine andere Regelung.',
      'Mit dem Paket ist alles in Ordnung, die Zustellung soll nur anders laufen.',
      'Es ist nichts kaputt, es muss nur anders ankommen.',
    ],
    [
      'No es una queja, solo necesito otra solución.',
      'El paquete está bien; solo quiero que la entrega se haga de otra forma.',
      'No está perdido ni dañado, solo tiene que llegar de otra manera.',
    ],
  ),
  file_claim: bank(
    [
      "I don't need a status, I need this claim opened.",
      "I'm not asking for the postage back, only compensation for the goods.",
      "Please don't just send me the tracking page again.",
      'Telling me where it was last scanned is not what I need.',
      'A status update will not fix this.',
    ],
    [
      'Einen Status brauche ich nicht, ich möchte diese Reklamation eröffnen.',
      'Bitte schicken Sie mir nicht nur wieder die Tracking-Seite.',
      'Der Ort des letzten Scans hilft mir nicht weiter.',
    ],
    [
      'No necesito el estado, necesito que abran esta reclamación.',
      'Por favor, no me envíen otra vez solo la página de seguimiento.',
      'Saber dónde se escaneó por última vez no me ayuda.',
    ],
  ),
};
