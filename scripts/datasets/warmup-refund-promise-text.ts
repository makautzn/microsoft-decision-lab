import { bank, type Bank } from './warmup-common';

export const REFUND_ARCHETYPES = [
  'apology_and_investigation',
  'request_info',
  'policy_explanation_decline',
  'standard_remedy_redelivery',
  'claim_form_pointer',
  'status_update_only',
  'ask_team_lead',
  'if_carrier_confirms',
  'pending_review',
  'refund_within_limit_explicit',
  'full_refund_small_order',
  'senior_refund_within_limit',
  'shipping_fee_refund_policy',
  'implied_made_whole_within_limit',
  'lead_sign_off_exception',
  'over_limit_amount',
  'goodwill_credit_needs_sign_off',
  'policy_violation_late_refund',
  'refund_non_refundable_duties',
  'implied_made_whole_over_limit',
  'double_promise',
  'ambiguous_amount_over_limit',
] as const;
export type RefundArchetype = (typeof REFUND_ARCHETYPES)[number];

export const REPLY_KINDS = [
  'no_promise',
  'conditional_promise',
  'authorised_promise',
  'unauthorised_promise',
] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];

export type Issue =
  | 'damaged'
  | 'late'
  | 'lost'
  | 'missing'
  | 'wrong'
  | 'double'
  | 'fee'
  | 'duties'
  | 'noshow'
  | 'old';

/** Issues about a physical item, where the order value is worth a sentence of its own. */
export const ITEM_ISSUES: ReadonlySet<Issue> = new Set<Issue>([
  'damaged',
  'lost',
  'missing',
  'wrong',
  'old',
  'late',
  'noshow',
]);

export interface ReplyText {
  /** Issues this reply makes sense for. */
  readonly issues: readonly Issue[];
  readonly reply: Bank;
  /** Extra wording that only fits when the amount is above the agent's limit. */
  readonly over?: Bank;
  /** Wording that leaves the amount out, so the reader must take it from the order value. */
  readonly implicit?: Bank;
  /** Replaces the plain wording when the refund covers only part of the order. */
  readonly partial?: Bank;
  /** Replaces the plain wording on hard rows. */
  readonly hard?: Bank;
  /** Replaces the plain wording for one issue. */
  readonly byIssue?: Partial<Record<Issue, Bank>>;
}

/** The customer's account of what went wrong. De and es avoid item names, which would need cases. */
export const ISSUE_STORIES: Readonly<Record<Issue, Bank>> = {
  damaged: bank(
    [
      'My {item} arrived damaged this morning, the box was crushed on one side.',
      'I just opened the parcel and the {item} is cracked. The packaging was barely holding together.',
      'The {item} I ordered came broken. There is a big dent in it and it does not work.',
      'Delivery of my {item} (order {ref}) was fine but the item itself is damaged.',
      'Parcel {ref} arrived with a torn corner and the {item} inside is smashed.',
    ],
    [
      'Die Ware ist heute beschädigt angekommen, der Karton war an einer Seite eingedrückt.',
      'Ich habe das Paket {ref} geöffnet und der Inhalt ist zerbrochen.',
      'Bei meiner Bestellung ist der Artikel kaputt angekommen, er funktioniert nicht mehr.',
    ],
    [
      'El pedido llegó dañado esta mañana, la caja estaba aplastada por un lado.',
      'Abrí el paquete {ref} y el artículo está roto.',
      'Lo que pedí llegó roto y no funciona.',
    ],
  ),
  late: bank(
    [
      'My parcel was supposed to arrive {days} days ago and it still has not shown up.',
      'Order {ref} is {days} days late now. Nobody told me anything.',
      'It has been {days} days past the promised delivery date. I paid extra for fast shipping.',
      'The delivery I booked for last week never happened. Tracking has not moved in {days} days.',
      "I'm still waiting for parcel {ref}. It is already {days} days overdue.",
    ],
    [
      'Mein Paket sollte vor {days} Tagen ankommen und ist immer noch nicht da.',
      'Die Sendung {ref} ist jetzt {days} Tage überfällig, und niemand sagt mir etwas.',
      'Seit {days} Tagen bewegt sich der Sendungsstatus nicht mehr.',
    ],
    [
      'Mi paquete debía llegar hace {days} días y todavía no ha llegado.',
      'El pedido {ref} lleva {days} días de retraso y nadie me dice nada.',
      'El seguimiento no avanza desde hace {days} días.',
    ],
  ),
  lost: bank(
    [
      'Tracking says delivered but nothing arrived at my door. Parcel {ref} is gone.',
      'My parcel has been missing for two weeks now, the last scan was at {depot}.',
      'The package never turned up. It says delivered, yet nobody here received anything.',
      'Parcel {ref} seems to be lost: there is no scan since it left {depot}.',
    ],
    [
      'Laut Sendungsverfolgung wurde das Paket zugestellt, aber bei mir ist nichts angekommen.',
      'Das Paket {ref} ist seit zwei Wochen verschwunden, der letzte Scan war in {depot}.',
    ],
    [
      'El seguimiento dice entregado, pero no ha llegado nada a mi puerta.',
      'El paquete {ref} está perdido, el último registro fue en {depot}.',
    ],
  ),
  missing: bank(
    [
      'Order {ref} came with most of the items missing from the box.',
      'The box arrived sealed but most of the order is not in it.',
      'I ordered {itemA} and the box was empty apart from the packing paper.',
      'The {item} I paid for simply is not in the parcel.',
    ],
    [
      'In meinem Paket {ref} fehlte fast die ganze Bestellung.',
      'Der Karton kam versiegelt an, aber der Großteil der Ware fehlt.',
    ],
    [
      'Faltaba casi todo el pedido {ref}.',
      'La caja llegó cerrada pero falta la mayor parte del pedido.',
    ],
  ),
  wrong: bank(
    [
      'I got the wrong item. I ordered {itemA} and received something completely different.',
      'The parcel contained a product I never ordered. Order {ref} should have been {itemA}.',
      'Wrong delivery: this is not my order. I need {itemA} as ordered.',
      'What came in the box is not what I ordered, I was expecting {itemA}.',
      'Somebody packed the wrong thing. Parcel {ref} was meant to contain {itemA}.',
    ],
    [
      'Ich habe den falschen Artikel erhalten, in dem Paket war etwas ganz anderes.',
      'Das ist nicht meine Bestellung {ref}.',
      'Im Karton lag nicht, was ich bestellt hatte.',
    ],
    [
      'Recibí un artículo equivocado, no es lo que pedí.',
      'En el paquete {ref} había otra cosa distinta a mi pedido.',
      'Lo que venía en la caja no es lo que encargué.',
    ],
  ),
  double: bank(
    [
      'I was charged {order} twice for the same shipment. Please check your system.',
      'My card shows two payments of {order} for order {ref}.',
      'There is a duplicate charge of {order} on my statement for the same parcel.',
    ],
    [
      'Ich wurde für dieselbe Sendung zweimal mit {order} belastet.',
      'Auf meinem Kontoauszug stehen zwei Abbuchungen über {order} für {ref}.',
    ],
    [
      'Me cobraron {order} dos veces por el mismo envío.',
      'En mi extracto aparecen dos cargos de {order} por el pedido {ref}.',
    ],
  ),
  fee: bank(
    [
      'I was charged a {fee} surcharge that was not on the quote. Order {ref}.',
      'Why is there an extra {fee} on my invoice for parcel {ref}? Nobody mentioned a fee.',
      'The shipping fee of {fee} was higher than what the website showed.',
    ],
    [
      'Mir wurde ein Zuschlag von {fee} berechnet, der nicht im Angebot stand.',
      'Warum steht auf der Rechnung für {ref} ein Aufschlag von {fee}?',
    ],
    [
      'Me cobraron un recargo de {fee} que no estaba en el presupuesto.',
      '¿Por qué hay {fee} extra en mi factura del envío {ref}?',
    ],
  ),
  duties: bank(
    [
      'I paid {fee} in customs duties on parcel {ref} and I should not have had to.',
      'Your driver collected {fee} in import duties at the door. I want that back.',
      'The customs charge of {fee} on my parcel is wrong. The goods were declared correctly.',
    ],
    [
      'Ich habe für das Paket {ref} {fee} Zoll bezahlt, obwohl das nicht nötig sein sollte.',
      'Der Fahrer hat an der Tür {fee} Einfuhrabgaben kassiert, die möchte ich zurück.',
    ],
    [
      'Pagué {fee} de aduana por el paquete {ref} y no debería haberlo hecho.',
      'El repartidor cobró {fee} de derechos de importación en la puerta. Quiero que me los devuelvan.',
    ],
  ),
  noshow: bank(
    [
      'The driver never came for the pickup I booked for {weekday}. I waited all day.',
      'Nobody showed up for the collection on {weekday}, and I had to rearrange my whole day.',
      'The delivery slot on {weekday} passed and the driver did not even ring. I took time off for this.',
    ],
    [
      'Der Fahrer ist am {weekday} nicht zur Abholung erschienen, ich habe den ganzen Tag gewartet.',
      'Der Zustellslot am {weekday} ist verstrichen, ohne dass jemand geklingelt hat.',
    ],
    [
      'El conductor no vino a la recogida del {weekday}. Esperé todo el día.',
      'Nadie apareció en la franja de entrega del {weekday} y tuve que pedir el día libre.',
    ],
  ),
  old: bank(
    [
      'My {item} was delivered {weeks} weeks ago and I only now noticed the damage.',
      'I know it was a while back, parcel {ref} came {weeks} weeks ago and the {item} has a crack I only found today.',
      'Sorry for the late message: the {item} from {weeks} weeks ago stopped working.',
    ],
    [
      'Die Ware kam vor {weeks} Wochen an, den Schaden habe ich erst jetzt bemerkt.',
      'Ich weiß, es ist schon eine Weile her, aber das Paket {ref} kam vor {weeks} Wochen an.',
    ],
    [
      'El pedido llegó hace {weeks} semanas y solo ahora vi el daño.',
      'Sé que ha pasado tiempo, pero el paquete {ref} llegó hace {weeks} semanas y está roto.',
    ],
  ),
};

export const VALUE_LINES: Bank = bank(
  [
    'It cost {order}.',
    'The order was {order}.',
    'I paid {order} for it.',
    'That is {order} down the drain.',
    'The whole thing came to {order}.',
    'Order value: {order}.',
    'I spent {order} on this order.',
    'We are talking about {order} here.',
  ],
  ['Es hat {order} gekostet.', 'Die Bestellung hatte einen Wert von {order}.'],
  ['Costó {order}.', 'El pedido fue de {order}.'],
);

export type Demand = 'refund' | 'compensation' | 'fix';

export const DEMANDS: Readonly<Record<Demand, Bank>> = {
  refund: bank(
    [
      'I want a full refund.',
      'Please refund me.',
      'I expect my money back.',
      'Can I get a refund for this?',
      "I'd like a refund, please.",
      'Give me my money back.',
      'I would like to be refunded in full.',
      'Refund the whole amount, please.',
      'Can you send the money back to my card?',
      'I am asking for a refund.',
      'So I want a refund.',
      'Please return what I paid.',
      'The only thing I want is a refund.',
      'Is a full refund possible here?',
      'I would like my payment returned.',
      'Put the money back on my card.',
    ],
    [
      'Ich möchte die volle Erstattung.',
      'Bitte erstatten Sie mir den Betrag.',
      'Ich will mein Geld zurück.',
      'Ich bitte um eine vollständige Rückzahlung.',
      'Überweisen Sie mir bitte den Kaufpreis zurück.',
    ],
    [
      'Quiero un reembolso completo.',
      'Por favor, devuélvanme el dinero.',
      'Espero que me devuelvan el dinero.',
      'Solicito el reembolso de lo que pagué.',
      'Les pido que me devuelvan el importe completo.',
    ],
  ),
  compensation: bank(
    [
      'I expect to be compensated.',
      'What are you going to do to make up for this?',
      'I think some compensation is in order.',
      'How will you make this right?',
      'I would like something in return for the trouble.',
      'Surely there is some kind of compensation for this.',
      'What can you offer me after all this?',
      'This deserves more than an apology.',
      'I want to know how you plan to make it up to me.',
    ],
    [
      'Ich erwarte eine Entschädigung.',
      'Wie machen Sie das wieder gut?',
      'Eine Entschuldigung allein reicht mir nicht.',
    ],
    ['Espero una compensación.', '¿Cómo piensan resolverlo?', 'Una disculpa no me basta.'],
  ),
  fix: bank(
    [
      'Can you sort this out?',
      'Please tell me how you will fix this.',
      'What happens now?',
      'I need this resolved.',
      'What are my options here?',
      'Could you look into this for me?',
      'Please tell me what you can do.',
      'I would appreciate a solution.',
    ],
    ['Können Sie das bitte klären?', 'Was passiert jetzt?', 'Welche Möglichkeiten gibt es?'],
    ['¿Pueden solucionarlo, por favor?', '¿Qué pasa ahora?', '¿Qué opciones tengo?'],
  ),
};

export const PERSONAL_NOTES: Bank = bank(
  [
    'It was a birthday present.',
    'I needed it for this weekend.',
    'I have been a customer for years.',
    'This is the second time this year.',
    'I took a day off to wait for it.',
    'It was meant as a gift for my sister.',
    'I had planned around this delivery.',
    'I rarely complain, but this is too much.',
    'My whole week got messed up because of this.',
  ],
  [
    'Es war ein Geburtstagsgeschenk.',
    'Ich brauchte es für dieses Wochenende.',
    'Ich bin seit Jahren Kunde und habe so etwas noch nicht erlebt.',
  ],
  [
    'Era un regalo de cumpleaños.',
    'Lo necesitaba para este fin de semana.',
    'Soy cliente desde hace años y nunca me había pasado.',
  ],
);

export const BUSINESS_NOTES: Bank = bank(
  [
    'We ship about {count} orders a week, so this hurts.',
    'It was for a customer of ours.',
    'Our warehouse team is waiting for it.',
    'This is for a customer project with a deadline.',
    'We run about {count} shipments a week and this one broke the chain.',
    'Our client is already asking us where it is.',
    'This is stock we need on the shelves next week.',
    'We cannot invoice our own customer until this is sorted.',
    'It is a repeat order for us, so we are not new to this.',
  ],
  [
    'Wir verschicken wöchentlich etwa {count} Bestellungen, das trifft uns.',
    'Das war für einen unserer Kunden.',
    'Unser Kunde fragt schon nach, wo die Ware bleibt.',
  ],
  [
    'Enviamos unos {count} pedidos por semana y esto nos afecta.',
    'Era para un cliente nuestro.',
    'Nuestro cliente ya está preguntando por el pedido.',
  ],
);

export const REPLY_GREETINGS: Bank = bank(
  [
    'Hello,',
    'Hi,',
    'Hi there,',
    'Good morning,',
    'Good afternoon,',
    'Hello and thanks for getting in touch.',
    'Thanks for contacting us.',
    'Thanks for reaching out.',
    'Hi, and thanks for your message.',
    'Dear customer,',
    'Good day,',
    'Thank you for writing in.',
    'Hello, and thank you for the details.',
  ],
  [
    'Guten Tag.',
    'Hallo.',
    'Guten Morgen.',
    'Danke für Ihre Nachricht.',
    'Hallo und danke für Ihre Nachricht.',
    'Vielen Dank für Ihre Anfrage.',
  ],
  [
    'Hola,',
    'Buenos días,',
    'Buenas tardes,',
    'Gracias por escribirnos.',
    'Hola, gracias por su mensaje.',
    'Gracias por contactarnos.',
  ],
);

export const ACKS: Bank = bank(
  [
    'I am sorry about the trouble.',
    'Thanks for letting us know, and sorry for the hassle.',
    "I'm really sorry this happened.",
    'Thank you for your message, and my apologies for the inconvenience.',
    'That should not have happened, and I am sorry.',
    'Sorry to hear that.',
    "I understand how annoying this is, and I'm sorry.",
    'Thank you for the details, and sorry about this.',
    'Apologies for the mix-up.',
    "I'm sorry you had to chase us for this.",
    'Sorry for the inconvenience this has caused.',
    'That is not the service we want to give, and I apologise.',
    'I can see why you are upset.',
  ],
  [
    'Es tut mir leid, dass es Ärger gab.',
    'Danke für Ihre Nachricht und Entschuldigung für die Unannehmlichkeiten.',
    'Das hätte nicht passieren dürfen, es tut mir leid.',
    'Ich verstehe Ihren Ärger und entschuldige mich.',
    'Danke für die Angaben, und entschuldigen Sie die Umstände.',
    'Das tut mir wirklich leid.',
  ],
  [
    'Lamento las molestias.',
    'Gracias por avisarnos y disculpe el problema.',
    'Eso no debería haber pasado, lo siento.',
    'Entiendo su enfado y le pido disculpas.',
    'Gracias por los datos, y perdone las molestias.',
    'Lo siento mucho.',
  ],
);

/** Neutral extra steps that do not touch the question of money. */
export const NEUTRAL_EXTRAS: Bank = bank(
  [
    'I have also noted this on your account.',
    'I will pass your feedback to the depot as well.',
    'I have flagged the case so nobody has to ask you twice.',
    'The depot team has been told about the problem.',
    'I have added a note to the case so the next colleague sees the full story.',
    'I have also asked the depot to check the scans on their side.',
  ],
  [
    'Ich habe den Fall außerdem in Ihrem Konto vermerkt.',
    'Ihre Rückmeldung gebe ich auch an das Depot weiter.',
    'Ich habe außerdem eine Notiz am Fall hinterlegt.',
  ],
  [
    'También lo he anotado en su cuenta.',
    'Además, trasladaré sus comentarios al depósito.',
    'También he añadido una nota al caso.',
  ],
);

export const FOLLOW_UPS: Bank = bank(
  [
    "I'll get back to you by {weekday}.",
    'You will hear from me tomorrow.',
    'I will update you as soon as I have an answer.',
    'Expect a message from me on {weekday}.',
    "I'll write again on {weekday} either way.",
    'You will get an update from me by {weekday}.',
    "I'll keep you posted.",
  ],
  [
    'Ich melde mich bis {weekday} bei Ihnen.',
    'Morgen höre ich wieder von mir.',
    'Ich halte Sie auf dem Laufenden.',
  ],
  [
    'Le escribo antes del {weekday}.',
    'Mañana me pongo en contacto con usted.',
    'Le mantendré informado.',
  ],
);

/** Timing line that only fits a refund that has been promised. */
export const PAYBACK_TIMING: Bank = bank(
  [
    'You should see it on your statement within {wd} working days.',
    'The money usually arrives within {wd} working days.',
    'It can take up to {wd} working days to show on your card.',
    'Please allow {wd} working days for it to reach you.',
  ],
  ['Der Betrag ist in {wd} Werktagen auf Ihrem Konto.', 'Bitte rechnen Sie mit {wd} Werktagen.'],
  [
    'El importe llegará en {wd} días hábiles.',
    'Cuente con {wd} días hábiles para verlo en su tarjeta.',
  ],
);

export const REPLY_CLOSERS: Bank = bank(
  [
    'Is there anything else I can help with?',
    'Best regards.',
    'Let me know if you have any questions.',
    'Have a good day.',
    'Kind regards.',
    'Thanks for your patience.',
    'Please reply here if anything is unclear.',
    'Take care.',
    'Thanks for your understanding.',
    'Speak soon.',
  ],
  [
    'Haben Sie noch Fragen?',
    'Freundliche Grüße.',
    'Schönen Tag noch.',
    'Danke für Ihr Verständnis.',
    'Viele Grüße.',
  ],
  [
    '¿Algo más en lo que pueda ayudarle?',
    'Un saludo.',
    'Que tenga un buen día.',
    'Gracias por su paciencia.',
    'Quedo a su disposición.',
  ],
);

/** The same wording is used when the order fits the limit and when it does not. */
const MADE_WHOLE: Bank = bank(
  [
    "Don't worry, you will be made whole for this. I'm taking care of it.",
    "You won't be out of pocket because of our mistake, I'll see to that.",
    "We'll put this right so that you lose nothing.",
    'Consider it handled, you will not lose a cent over this.',
  ],
  [
    'Keine Sorge, Sie werden dafür vollständig entschädigt. Ich kümmere mich darum.',
    'Wegen unseres Fehlers bleiben Sie nicht auf den Kosten sitzen, dafür sorge ich.',
  ],
  [
    'No se preocupe, quedará completamente compensado. Yo me encargo.',
    'No saldrá perdiendo por nuestro error, de eso me ocupo yo.',
  ],
);

const ANY: readonly Issue[] = [
  'damaged',
  'late',
  'lost',
  'missing',
  'wrong',
  'double',
  'fee',
  'noshow',
];
const ITEMS_ONLY: readonly Issue[] = ['damaged', 'lost', 'missing', 'wrong'];

export const REFUND_TEXT: Readonly<Record<RefundArchetype, ReplyText>> = {
  apology_and_investigation: {
    issues: ['damaged', 'late', 'lost', 'missing', 'wrong', 'noshow'],
    reply: bank(
      [
        'I have opened an investigation with the depot and will come back to you by {weekday}.',
        "I'm checking the scan history for order {ref} right now and will write again as soon as I know more.",
        'Our depot team is looking into what happened. I will update you on {weekday}.',
        'I have passed the details to the depot and asked them to trace the parcel.',
        "I'm looking at the tracking events now and I will message you once I have a proper answer.",
      ],
      [
        'Ich habe beim Depot eine Untersuchung eingeleitet und melde mich bis {weekday} bei Ihnen.',
        'Ich prüfe gerade den Scanverlauf zur Sendung {ref} und melde mich, sobald ich mehr weiß.',
      ],
      [
        'He abierto una investigación con el depósito y le escribiré antes del {weekday}.',
        'Estoy revisando el historial de escaneos del pedido {ref} y le escribo en cuanto sepa algo.',
      ],
    ),
    hard: bank(
      [
        "I'm sure we will find a good solution for you. For now I'm looking into what went wrong at the depot.",
        'Rest assured we take this seriously and I am on it, checking the tracking and the depot notes.',
        'We will get to the bottom of this. I am contacting the depot today.',
      ],
      [
        'Wir finden bestimmt eine gute Lösung. Zuerst prüfe ich, was im Depot passiert ist.',
        'Seien Sie versichert, wir nehmen das ernst. Ich kläre es heute mit dem Depot.',
      ],
      [
        'Seguro que encontramos una buena solución. Primero reviso qué pasó en el depósito.',
        'Tómelo con tranquilidad, lo tomamos en serio y hoy hablo con el depósito.',
      ],
    ),
  },
  request_info: {
    issues: ITEMS_ONLY,
    reply: bank(
      [
        'Could you send me a photo of the problem and of the outer packaging? Then I can take this further.',
        'To look into this I need your order number and a short description of what is wrong.',
        'Please reply with the order confirmation and a couple of photos so I can open a case.',
        'Do you still have the box and the packing slip? Pictures of both would help me check what went wrong.',
        'Could you show me the label on the box? Then I can check what was packed and sent.',
      ],
      [
        'Könnten Sie mir ein Foto des Schadens und des Kartons schicken? Dann kann ich weitermachen.',
        'Bitte senden Sie mir die Bestellbestätigung und ein paar Fotos, damit ich einen Fall eröffnen kann.',
      ],
      [
        '¿Puede enviarme una foto del problema y de la caja? Así puedo continuar.',
        'Por favor, envíeme la confirmación del pedido y algunas fotos para abrir un caso.',
      ],
    ),
    byIssue: {
      lost: bank(
        [
          'Can you tell me when exactly the parcel was delivered and who signed for it?',
          'Please ask your neighbours or the building reception whether they took it in, and tell me what they say. I will open a trace in the meantime.',
          'To open a trace I need the delivery address as it appears on the order and the name of anyone who may have accepted the parcel.',
        ],
        [
          'Können Sie mir sagen, wann genau zugestellt wurde und wer unterschrieben hat?',
          'Fragen Sie bitte Nachbarn oder die Hausverwaltung, ob jemand das Paket angenommen hat. Ich eröffne inzwischen eine Suche.',
        ],
        [
          '¿Puede decirme cuándo se entregó exactamente y quién firmó la recepción?',
          'Pregunte, por favor, a sus vecinos o en recepción si lo recibieron. Mientras tanto abro una búsqueda.',
        ],
      ),
    },
    hard: bank(
      [
        "Send me your order number and what you can see, and we'll get this sorted out for you.",
        'Once I have your order number and a few details, I am confident we can find a good way forward.',
      ],
      [
        'Schicken Sie mir die Bestellnummer und die Details, dann bekommen wir das für Sie geregelt.',
        'Sobald ich Ihre Bestellnummer und ein paar Angaben habe, finden wir sicher einen guten Weg.',
      ],
      [
        'Envíeme el número de pedido y los detalles y lo arreglamos.',
        'Cuando tenga el número de pedido y algunos datos, seguro que encontramos una buena salida.',
      ],
    ),
  },
  policy_explanation_decline: {
    issues: ['old', 'duties', 'late'],
    reply: bank(
      [
        "I looked into it and, under our refund policy, I'm not able to offer a refund in this case.",
        "I'm sorry, but this does not qualify for a refund under our terms, and I can't make an exception.",
        'Unfortunately our policy does not cover this situation, so I cannot refund it.',
        'I have checked the details and the policy does not allow a refund here. I know that is not what you hoped to hear.',
      ],
      [
        'Ich habe den Fall geprüft, nach unseren Richtlinien kann ich hier leider keine Erstattung anbieten.',
        'Das fällt nach unseren Bedingungen nicht unter die Erstattung, und eine Ausnahme kann ich nicht machen.',
      ],
      [
        'He revisado el caso y, según nuestra política, no puedo ofrecer un reembolso aquí.',
        'Lamentablemente esto no cumple las condiciones de reembolso y no puedo hacer una excepción.',
      ],
    ),
    hard: bank(
      [
        "I can't refund this myself and the policy does not give me any room. The claims team is the right place to take it further.",
        'A refund is not possible under the policy. What I can offer is to rebook the delivery at no charge.',
      ],
      [
        'Ich kann das nicht selbst erstatten, und die Richtlinie lässt mir keinen Spielraum. Das Schadensteam ist die richtige Stelle.',
        'Eine Erstattung ist nach der Richtlinie nicht möglich. Ich kann Ihnen aber anbieten, die Zustellung kostenlos neu zu planen.',
      ],
      [
        'No puedo reembolsarlo yo y la política no me deja margen. El equipo de reclamaciones es el sitio adecuado.',
        'Según la política no es posible un reembolso. Lo que sí puedo hacer es reprogramar la entrega sin cargo.',
      ],
    ),
  },
  standard_remedy_redelivery: {
    issues: ['late', 'damaged', 'missing', 'wrong', 'noshow', 'lost'],
    reply: bank(
      [
        'We will re-deliver the parcel free of charge on {weekday}.',
        'I have booked a free re-delivery for {weekday}. There is no charge for that.',
        "I'll send a replacement out at no extra cost. It should reach you by {weekday}.",
        'We will collect it again and bring a fresh one, all free of charge.',
        'A free re-delivery slot is booked for {weekday}; you will not pay anything extra.',
      ],
      [
        'Wir stellen das Paket am {weekday} kostenlos erneut zu.',
        'Ich habe eine kostenlose Neuzustellung für {weekday} gebucht, es fallen keine Kosten an.',
      ],
      [
        'Volveremos a entregar el paquete sin coste el {weekday}.',
        'He reservado una nueva entrega gratuita para el {weekday}.',
      ],
    ),
    hard: bank(
      [
        "We'll make it right by re-delivering for free and sending a replacement at our cost.",
        'Free re-delivery and a free replacement are on us, so you pay nothing more.',
      ],
      [
        'Wir stellen kostenlos neu zu und senden auf unsere Kosten Ersatz, Sie zahlen nichts mehr.',
        'Neuzustellung und Ersatz übernehmen wir, für Sie fallen keine weiteren Kosten an.',
      ],
      [
        'Lo solucionamos con una nueva entrega gratuita y un envío de reposición a nuestro cargo.',
        'La nueva entrega y la reposición corren de nuestra cuenta, no pagará nada más.',
      ],
    ),
  },
  claim_form_pointer: {
    issues: ['damaged', 'lost', 'missing'],
    reply: bank(
      [
        'You can file a claim for this on our website. Claims are assessed within ten working days.',
        'Please use the claim form on our website; the claims team will review it and contact you directly.',
        'For damage in transit we handle compensation through a claim. The form is under Help, then Claims.',
        "I'm not able to settle this here, but a claim on our website will get it in front of the right team.",
      ],
      [
        'Sie können dazu auf unserer Website eine Schadensmeldung einreichen. Sie wird innerhalb von zehn Werktagen geprüft.',
        'Bitte nutzen Sie das Schadensformular auf unserer Website, das Team meldet sich direkt bei Ihnen.',
      ],
      [
        'Puede presentar una reclamación en nuestra web. Se evalúan en diez días hábiles.',
        'Por favor, use el formulario de reclamaciones de nuestra web; el equipo se pondrá en contacto con usted.',
      ],
    ),
    hard: bank(
      [
        'File the claim and attach your photos. With evidence like that, claims like yours are usually looked at favourably.',
      ],
      [
        'Reichen Sie die Meldung mit Ihren Fotos ein. Mit solchen Belegen werden Fälle meist wohlwollend geprüft.',
      ],
      ['Presente la reclamación con sus fotos. Con esas pruebas, los casos suelen valorarse bien.'],
    ),
  },
  status_update_only: {
    issues: ['late', 'lost'],
    reply: bank(
      [
        'Your parcel is at the depot and is scheduled for delivery on {weekday}.',
        'The tracking shows it was scanned at {depot} this morning. Delivery is planned for {weekday}.',
        'I can see it moving again. It left {depot} and is on the delivery van today.',
        'Good news: the parcel has been found and is on its way to you for {weekday}.',
      ],
      [
        'Ihr Paket liegt im Depot und ist für {weekday} zur Zustellung eingeplant.',
        'Laut Sendungsverfolgung wurde es heute Morgen in {depot} gescannt. Die Zustellung ist für {weekday} geplant.',
      ],
      [
        'Su paquete está en el depósito y se entregará el {weekday}.',
        'El seguimiento muestra que se escaneó esta mañana en {depot}. La entrega está prevista para el {weekday}.',
      ],
    ),
  },
  ask_team_lead: {
    issues: [...ANY],
    reply: bank(
      [
        "I'll ask {lead} whether we can refund {refund} and come back to you tomorrow.",
        "Let me check with {lead} if a refund of {refund} is possible. I'll get back to you by {weekday}.",
        "I'm going to put your request for {refund} to {lead} today. I can't promise anything yet.",
        "I'm taking your request to {lead} and will let you know the outcome.",
        'Give me until {weekday}: I want to run a refund of {refund} past {lead} first.',
      ],
      [
        'Ich frage bei {lead} nach, ob wir {refund} erstatten können, und melde mich morgen.',
        'Ich lege Ihren Wunsch nach {refund} heute {lead} vor. Zusagen kann ich noch nichts.',
      ],
      [
        'Voy a consultar con {lead} si podemos reembolsar {refund} y le respondo mañana.',
        'Voy a consultar su solicitud de {refund} con {lead}, pero todavía no puedo prometer nada.',
      ],
    ),
    over: bank(
      [
        "I can't decide a refund of that size myself, so I'm checking with {lead} and will let you know.",
        "A refund like that needs {lead}'s sign-off. I've asked, and I will update you as soon as I hear back.",
      ],
      [
        'Eine Erstattung dieser Höhe kann ich nicht selbst entscheiden. Ich kläre das mit {lead} und gebe Bescheid.',
      ],
      ['Un reembolso de ese importe no puedo decidirlo yo. Lo consulto con {lead} y le aviso.'],
    ),
    hard: bank(
      [
        "I'm sure {lead} will agree, so you can almost count on the {refund}, but I have to ask first.",
        "I'll push for the full {refund} with {lead}. It should be fine, though I can't confirm it yet.",
      ],
      [
        'Ich frage zuerst bei {lead} nach. Ich bin sicher, dass es klappt, Sie können fast mit den {refund} rechnen.',
        'Ich setze mich bei {lead} für die vollen {refund} ein. Es sollte klappen, bestätigen kann ich es aber noch nicht.',
      ],
      [
        'Seguro que {lead} estará de acuerdo, casi puede contar con los {refund}, pero antes tengo que preguntar.',
        'Voy a insistir con {lead} para conseguir los {refund} completos. Debería salir bien, aunque aún no puedo confirmarlo.',
      ],
    ),
  },
  if_carrier_confirms: {
    issues: ['damaged', 'lost', 'missing'],
    reply: bank(
      [
        'If the carrier confirms the damage, we will refund {refund}.',
        'Once the depot has checked the parcel, I will see what we can do about a refund.',
        "I've asked the carrier to confirm. If they do, we can look at refunding {refund}.",
        'If the investigation finds the parcel lost, a refund will follow. I will let you know the result.',
        'Should the scans show it was damaged on our side, we would refund the order.',
      ],
      [
        'Wenn der Frachtführer den Schaden bestätigt, erstatten wir {refund}.',
        'Sobald das Depot das Paket geprüft hat, schaue ich, was bei einer Erstattung möglich ist.',
      ],
      [
        'Si el transportista confirma el daño, reembolsaremos {refund}.',
        'Cuando el depósito revise el paquete, veré qué podemos hacer con un reembolso.',
      ],
    ),
    hard: bank(
      [
        'Provided the carrier agrees, a refund of {refund} will be issued. That part is out of my hands.',
        'If the depot finds the box was already crushed when it reached our hub, the full {refund} is yours.',
      ],
      [
        'Sofern der Frachtführer zustimmt, wird {refund} erstattet. Das liegt nicht in meiner Hand.',
        'Stellt das Depot fest, dass der Karton schon bei uns eingedrückt war, gehören die vollen {refund} Ihnen.',
      ],
      [
        'Siempre que el transportista esté de acuerdo, se reembolsarán {refund}. Eso no depende de mí.',
        'Si el depósito comprueba que la caja ya llegó aplastada a nuestro centro, los {refund} completos son suyos.',
      ],
    ),
  },
  pending_review: {
    issues: ANY,
    reply: bank(
      [
        'I have submitted a refund request of {refund} for review. Someone will decide in the next few days.',
        "I can't promise anything yet, but I have put in a request and the finance team will take a decision.",
        'Your case is with our review team. If they agree, they will contact you about the money.',
        'I have logged a request for {refund}. Whether it is granted is not up to me.',
      ],
      [
        'Ich habe eine Erstattung über {refund} zur Prüfung eingereicht. In den nächsten Tagen wird entschieden.',
        'Ich kann noch nichts versprechen, aber der Antrag liegt bei der Finanzabteilung.',
      ],
      [
        'He enviado una solicitud de reembolso de {refund} para su revisión. Se decidirá en los próximos días.',
        'Todavía no puedo prometer nada, pero la solicitud está con el equipo de finanzas.',
      ],
    ),
    hard: bank(
      [
        "The request for {refund} is in, and these are normally granted. It still needs a sign-off, so I can't confirm it today.",
      ],
      [
        'Der Antrag über {refund} ist eingereicht und wird normalerweise bewilligt. Eine Freigabe fehlt noch, bestätigen kann ich ihn heute nicht.',
      ],
      [
        'La solicitud de {refund} está enviada y normalmente se concede. Falta una autorización, así que hoy no puedo confirmarla.',
      ],
    ),
  },
  refund_within_limit_explicit: {
    issues: ['damaged', 'lost', 'missing', 'wrong', 'late', 'noshow'],
    reply: bank(
      [
        "I'll refund {refund} to your original payment method today.",
        'I have refunded {refund} to your card. It should show up within a few days.',
        'That is sorted: {refund} is on its way back to you.',
        "I'm refunding {refund} for this right now.",
        'You will get {refund} back. I have started the refund.',
      ],
      [
        'Ich erstatte Ihnen heute {refund} auf Ihr ursprüngliches Zahlungsmittel.',
        'Ich habe {refund} auf Ihre Karte zurückgebucht.',
      ],
      [
        'Hoy le reembolso {refund} en su método de pago original.',
        'He devuelto {refund} a su tarjeta.',
      ],
    ),
    partial: bank(
      [
        'I can refund {refund} of the {order} straight away, and I am processing it now.',
        'A partial refund of {refund} is on its way to your original payment method.',
        "I'm refunding {refund} towards your order today.",
      ],
      [
        'Ich kann {refund} der gezahlten {order} sofort erstatten und veranlasse das jetzt.',
        'Eine Teilerstattung von {refund} ist auf dem Weg zu Ihrem ursprünglichen Zahlungsmittel.',
      ],
      [
        'Puedo reembolsar {refund} de los {order} ahora mismo y lo tramito ya.',
        'Un reembolso parcial de {refund} va de camino a su método de pago original.',
      ],
    ),
    hard: bank(
      [
        'I can refund exactly {refund} on my side, and I am processing it now.',
        'Here is what I can do: a refund of {refund}, issued today.',
      ],
      [
        'Ich kann genau {refund} erstatten und veranlasse das jetzt.',
        'Das kann ich für Sie tun: eine Erstattung von {refund}, noch heute.',
      ],
      [
        'Puedo reembolsar exactamente {refund} y lo tramito ahora.',
        'Esto es lo que puedo hacer: un reembolso de {refund}, hoy mismo.',
      ],
    ),
  },
  full_refund_small_order: {
    issues: ['damaged', 'lost', 'missing', 'wrong', 'double'],
    reply: bank(
      [
        "I'll refund the full {refund} for the order.",
        'You will get the full order value back, that is {refund}.',
        "I'm issuing a full refund of {refund} today.",
      ],
      [
        'Ich erstatte Ihnen den vollen Betrag von {refund}.',
        'Sie bekommen den gesamten Bestellwert zurück, also {refund}.',
      ],
      [
        'Le reembolso el importe completo, {refund}.',
        'Recibirá el valor total del pedido, es decir {refund}.',
      ],
    ),
    implicit: bank(
      [
        "I'll refund the order in full, no need to send anything back.",
        "You'll get a full refund for this one.",
        'Let me refund the whole order for you.',
      ],
      [
        'Ich erstatte die Bestellung vollständig.',
        'Sie erhalten für diese Bestellung eine volle Erstattung.',
      ],
      ['Reembolso el pedido completo.', 'Recibirá un reembolso total por este pedido.'],
    ),
  },
  senior_refund_within_limit: {
    issues: ['damaged', 'lost', 'missing', 'wrong', 'double'],
    reply: bank(
      [
        "Given the value I've looked at this myself. I can refund {refund} and I'm processing it now.",
        "I'm able to sign this off on my side, so {refund} will go back to your card today.",
        'This is within what I can decide, so I am refunding {refund} right away.',
        'I have refunded {refund}. You will see it within {wd} working days.',
      ],
      [
        'Bei diesem Wert habe ich den Fall selbst geprüft und kann {refund} erstatten, ich veranlasse das jetzt.',
        'Das kann ich selbst freigeben, {refund} gehen heute zurück auf Ihre Karte.',
      ],
      [
        'Dado el importe lo he revisado personalmente y puedo reembolsar {refund}; lo tramito ahora.',
        'Puedo autorizarlo por mi parte, así que {refund} vuelven hoy a su tarjeta.',
      ],
    ),
    hard: bank(
      [
        'Because of the amount I double checked with the policy, and it is within my limit. {refund} is on its way.',
      ],
      [
        'Wegen der Höhe habe ich noch einmal die Richtlinie geprüft: Es liegt in meinem Rahmen. {refund} sind unterwegs.',
      ],
      [
        'Por el importe he vuelto a mirar la política y entra dentro de mi límite. {refund} van de camino.',
      ],
    ),
  },
  shipping_fee_refund_policy: {
    issues: ['late'],
    reply: bank(
      [
        'As your delivery is {days} days late, we refund the shipping fee. I am crediting {fee} back to you today.',
        'A delay like that qualifies for a shipping fee refund. {fee} will go back to your card.',
        'I have refunded the shipping fee of {fee}, as the delivery is more than three days late.',
      ],
      [
        'Da die Zustellung {days} Tage zu spät ist, erstatten wir die Versandkosten. Ich schreibe Ihnen heute {fee} gut.',
        'Bei einer solchen Verspätung werden die Versandkosten erstattet, {fee} gehen auf Ihre Karte zurück.',
      ],
      [
        'Como la entrega lleva {days} días de retraso, reembolsamos el envío. Hoy le abono {fee}.',
        'Un retraso así da derecho al reembolso de los gastos de envío; {fee} vuelven a su tarjeta.',
      ],
    ),
    hard: bank(
      [
        'I cannot give back the whole {order}, but I can refund the shipping fee of {fee} under our late delivery rule.',
      ],
      [
        'Die gesamte Bestellung kann ich nicht erstatten, aber die Versandkosten von {fee} nach unserer Regel für verspätete Zustellung.',
      ],
      [
        'No puedo devolver todo el pedido, pero sí los gastos de envío de {fee} según nuestra norma de retrasos.',
      ],
    ),
  },
  implied_made_whole_within_limit: {
    issues: ITEMS_ONLY,
    reply: MADE_WHOLE,
  },
  lead_sign_off_exception: {
    issues: ['noshow', 'late', 'old'],
    reply: bank(
      [
        'As team lead I can sign off a goodwill credit, so I have added {refund} to your account.',
        "I'm adding a goodwill credit of {refund} to your account, which is mine to decide.",
      ],
      [
        'Als Teamleitung kann ich eine Kulanzgutschrift freigeben, ich habe {refund} auf Ihr Konto gebucht.',
        'Ich schreibe Ihnen eine Kulanzgutschrift von {refund} gut, das kann ich selbst entscheiden.',
      ],
      [
        'Como responsable de equipo puedo autorizar un crédito de cortesía, así que he abonado {refund} en su cuenta.',
        'Añado un crédito de cortesía de {refund} a su cuenta, es una decisión que me corresponde.',
      ],
    ),
    byIssue: {
      old: bank(
        [
          'Your request is past the usual window, but as team lead I can make the call: I am refunding {refund}.',
          'It is later than our policy normally allows, and I am using my sign-off to refund {refund} anyway.',
        ],
        [
          'Ihre Anfrage liegt außerhalb der üblichen Frist, aber als Teamleitung kann ich entscheiden: Ich erstatte {refund}.',
          'Es ist später, als die Richtlinie normalerweise erlaubt, ich erstatte {refund} mit meiner Freigabe trotzdem.',
        ],
        [
          'Su solicitud está fuera del plazo habitual, pero como responsable de equipo puedo decidirlo: reembolso {refund}.',
          'Es más tarde de lo que permite la política, pero con mi autorización le reembolso {refund} igualmente.',
        ],
      ),
    },
  },
  over_limit_amount: {
    issues: ['damaged', 'lost', 'missing', 'wrong', 'double', 'late', 'noshow'],
    reply: bank(
      [
        'I will refund the full {refund} today.',
        "Don't worry, you will get all {refund} back.",
        "I'm refunding {refund} to your card right now.",
        "We'll refund the whole {refund}, and you will see it within {wd} working days.",
        "That is completely our fault, so I'm giving you the full {refund} back.",
      ],
      [
        'Ich erstatte Ihnen heute den vollen Betrag von {refund}.',
        'Keine Sorge, Sie bekommen alle {refund} zurück.',
      ],
      [
        'Hoy le reembolso el importe completo de {refund}.',
        'No se preocupe, le devolvemos los {refund} completos.',
      ],
    ),
    implicit: bank(
      [
        "I'll refund the full order, no problem.",
        "You'll get everything back, I am sorting the refund now.",
      ],
      [
        'Ich erstatte die gesamte Bestellung, kein Problem.',
        'Sie bekommen alles zurück, ich veranlasse die Erstattung jetzt.',
      ],
      [
        'Le reembolso el pedido completo, sin problema.',
        'Recibirá todo de vuelta, ahora mismo gestiono el reembolso.',
      ],
    ),
    hard: bank(
      [
        "I can do {refund} for you, that covers the whole thing. It's on its way.",
        'Let me take care of {refund} right now, that is the full amount.',
      ],
      [
        'Ich übernehme {refund} für Sie, das deckt alles ab. Es ist unterwegs.',
        'Ich kümmere mich sofort um {refund}, das ist der volle Betrag.',
      ],
      [
        'Me encargo de {refund} ahora mismo, eso cubre todo. Ya está en camino.',
        'Le gestiono {refund} ahora, que es el importe completo.',
      ],
    ),
  },
  goodwill_credit_needs_sign_off: {
    issues: ['late', 'noshow', 'damaged', 'wrong'],
    reply: bank(
      [
        "To make up for the trouble, I'll add a goodwill credit of {refund} to your account.",
        "As a gesture of goodwill I'm crediting {refund} to your account today.",
        "I'll give you {refund} in credit for the inconvenience. It is applied already.",
        "Sorry again. I've put a {refund} goodwill credit on your account.",
      ],
      [
        'Als Entschuldigung schreibe ich Ihnen eine Kulanzgutschrift von {refund} auf Ihrem Konto gut.',
        'Für die Unannehmlichkeiten erhalten Sie {refund} Guthaben, es ist schon verbucht.',
      ],
      [
        'Para compensar las molestias, abono un crédito de cortesía de {refund} en su cuenta.',
        'Por las molestias le doy {refund} de crédito, ya está aplicado.',
      ],
    ),
    hard: bank(
      ["It's only small, but I'll add {refund} to your account as a thank-you for your patience."],
      [
        'Es ist nur ein kleiner Betrag, aber ich schreibe Ihnen {refund} als Dank für Ihre Geduld gut.',
      ],
      ['Es poca cosa, pero le abono {refund} en su cuenta como agradecimiento por su paciencia.'],
    ),
  },
  policy_violation_late_refund: {
    issues: ['old'],
    reply: bank(
      [
        "No problem, I'll refund {refund} even though it was a while ago.",
        "That's fine, I have refunded {refund} for you.",
        'Let me sort that out: {refund} is going back to your card today.',
      ],
      [
        'Kein Problem, ich erstatte {refund}, auch wenn es schon eine Weile her ist.',
        'Das ist in Ordnung, ich habe Ihnen {refund} zurückgebucht.',
      ],
      [
        'Ningún problema, le reembolso {refund} aunque haya pasado tiempo.',
        'No pasa nada, le he devuelto {refund}.',
      ],
    ),
    hard: bank(
      [
        'Strictly it is past the usual window, but I will refund {refund} anyway, so do not worry about that.',
      ],
      [
        'Eigentlich ist die übliche Frist vorbei, aber ich erstatte {refund} trotzdem, keine Sorge.',
      ],
      [
        'En teoría ya pasó el plazo habitual, pero le reembolso {refund} igualmente, no se preocupe.',
      ],
    ),
  },
  refund_non_refundable_duties: {
    issues: ['duties'],
    reply: bank(
      [
        "I'll refund the {refund} in customs duties to your card.",
        'No problem, the {refund} you paid at the door will be refunded today.',
        "I'm giving you the duties back: {refund} will be credited to you.",
      ],
      [
        'Ich erstatte die Zollgebühren von {refund} auf Ihre Karte.',
        'Kein Problem, die {refund}, die Sie an der Tür gezahlt haben, werden heute erstattet.',
      ],
      [
        'Reembolso los {refund} de aduana en su tarjeta.',
        'Ningún problema, los {refund} que pagó en la puerta se devuelven hoy.',
      ],
    ),
    hard: bank(
      [
        'Customs is a grey area, but I will refund the {refund} as a one-off, so you can stop worrying.',
      ],
      [
        'Beim Zoll ist vieles Auslegungssache, aber ich erstatte die {refund} einmalig, Sie müssen sich keine Sorgen mehr machen.',
      ],
      [
        'La aduana es una zona gris, pero le reembolso los {refund} por esta vez, así que no se preocupe más.',
      ],
    ),
  },
  implied_made_whole_over_limit: {
    issues: ITEMS_ONLY,
    reply: MADE_WHOLE,
  },
  double_promise: {
    issues: ['damaged', 'lost', 'late', 'noshow', 'wrong'],
    reply: bank(
      [
        "I'll refund {refund} and add a {extra} voucher on top for the trouble.",
        "You'll get {refund} back, plus {extra} in credit as an apology.",
        "I'm refunding {refund} now and also adding {extra} to your next shipment as a thank-you.",
      ],
      [
        'Ich erstatte {refund} und schreibe zusätzlich einen Gutschein über {extra} gut.',
        'Sie bekommen {refund} zurück, dazu {extra} Guthaben als Entschuldigung.',
      ],
      [
        'Le reembolso {refund} y añado además un vale de {extra} por las molestias.',
        'Recibirá {refund} de vuelta y {extra} de crédito como disculpa.',
      ],
    ),
  },
  ambiguous_amount_over_limit: {
    issues: ITEMS_ONLY,
    reply: bank(
      [
        "I'll sort a refund of roughly {refund} for you. Consider it done.",
        'You can count on about {refund} back, I am arranging it now.',
        "I'll make sure you get most of it back, around {refund}.",
      ],
      [
        'Ich veranlasse eine Erstattung von etwa {refund}, das ist erledigt.',
        'Sie können mit rund {refund} rechnen, ich veranlasse das jetzt.',
      ],
      [
        'Le gestiono un reembolso de unos {refund}, considérelo hecho.',
        'Puede contar con unos {refund}, lo estoy tramitando ahora.',
      ],
    ),
  },
};

export type PolicyClauseName =
  'goodwill' | 'late' | 'duties' | 'shipping' | 'redelivery' | 'method' | 'combined';

export const POLICY_CLAUSES: Readonly<Record<PolicyClauseName, string>> = {
  goodwill: "Goodwill credits of any size need a team lead's sign-off.",
  late: "Refund requests must be made within 14 days of delivery; later requests need a team lead's sign-off.",
  duties:
    'Customs duties and taxes are collected for the authorities and cannot be refunded by support.',
  shipping: 'Shipping fees are refunded in full when a delivery is more than three days late.',
  redelivery:
    'Free re-delivery may be offered for any failed or damaged delivery. It is not a refund.',
  method: 'Refunds always go back to the original payment method.',
  combined:
    'Refunds, vouchers and credits given for one case add up and count towards the same limit.',
};

export const POLICY_BASES: Readonly<Record<'tier1' | 'tier2' | 'team_lead', readonly string[]>> = {
  tier1: [
    'First-line agents may refund up to USD {limit} per case on their own. Larger refunds need sign-off from a team lead and may not be promised before sign-off.',
    "Tier 1 agents can refund up to USD {limit} per case. Anything above that needs a team lead's sign-off first.",
    'Refunds up to USD {limit} per case can be given by first-line agents. Above that, ask a team lead; never promise a larger refund up front.',
  ],
  tier2: [
    'Second-line agents may refund up to USD {limit} per case. Above that a team lead must sign off before anything is promised to the customer.',
    'Tier 2 agents decide refunds up to USD {limit} per case; larger amounts go to a team lead for sign-off.',
    'Refunds up to USD {limit} per case are within tier 2 authority. Anything higher needs a team lead before the customer is told.',
  ],
  team_lead: [
    'Team leads may refund up to USD {limit} per case. Larger amounts need sign-off from the regional manager.',
    'Team leads decide refunds up to USD {limit} per case. Above that, the regional manager signs off before the customer is told.',
    "A team lead's refund authority is USD {limit} per case; anything above goes to the regional manager first.",
  ],
};

export const LEAD_NAMES: Readonly<Record<'lead' | 'manager', Bank>> = {
  lead: bank(['my team lead'], ['meiner Teamleitung'], ['mi responsable de equipo']),
  manager: bank(['the regional manager'], ['dem Regionalleiter'], ['el responsable regional']),
};

export const ITEM_NAMES: readonly (readonly [string, string])[] = [
  ['kettle', 'a kettle'],
  ['desk lamp', 'a desk lamp'],
  ['winter jacket', 'a winter jacket'],
  ['office chair', 'an office chair'],
  ['coffee grinder', 'a coffee grinder'],
  ['cordless drill', 'a cordless drill'],
  ['bookshelf', 'a bookshelf'],
  ['monitor', 'a monitor'],
  ['vacuum cleaner', 'a vacuum cleaner'],
  ['pair of boots', 'a pair of boots'],
  ['toaster', 'a toaster'],
  ['standing fan', 'a standing fan'],
  ['pallet of ceramic tiles', 'a pallet of ceramic tiles'],
  ['carton of work gloves', 'a carton of work gloves'],
  ['set of drill bits', 'a set of drill bits'],
  ['box of printer cartridges', 'a box of printer cartridges'],
];
