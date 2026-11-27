import { bank } from './warmup-common';
import type { RouterArchetype, RouterText } from './warmup-tool-router-types';

/** Closing remarks that fit after any kind of earlier answer, so they do not need a new tool. */
const THANKS_AFTER = bank(
  [
    "Thanks, that's all I needed.",
    'Great, thank you!',
    'Perfect, thanks for your help.',
    'Ok, got it. Thanks.',
    'That answers it, cheers.',
    'Thank you, have a good day.',
    'Cool, nothing else from me.',
    'Brilliant, thanks a lot.',
  ],
  ['Danke, mehr brauche ich nicht.', 'Super, vielen Dank!', 'Alles klar, danke für die Hilfe.'],
  [
    'Gracias, eso es todo lo que necesitaba.',
    'Genial, muchas gracias.',
    'Perfecto, gracias por la ayuda.',
  ],
);

export const NONE_TEXT = {
  thanks_or_greeting: {
    core: bank(
      [
        'Hello, is anyone there?',
        'Hi, I just wanted to say thanks for the quick service last week.',
        'Good morning!',
        'Hey, just testing whether this chat works.',
        'Hi there. Not a question, I only wanted to say your driver was very friendly.',
      ],
      [
        'Hallo, ist da jemand?',
        'Guten Morgen!',
        'Hallo, ich wollte mich nur für die schnelle Lieferung bedanken.',
      ],
      [
        'Hola, ¿hay alguien ahí?',
        'Buenos días.',
        'Hola, solo quería dar las gracias por el servicio rápido.',
      ],
    ),
    after: {
      status_given: THANKS_AFTER,
      quote_given: THANKS_AFTER,
      claim_info: THANKS_AFTER,
      faq_answered: THANKS_AFTER,
    },
  },

  opening_hours_or_depot_info: {
    core: bank(
      [
        'What time does your depot open on Saturdays?',
        'Until when can I drop off a parcel at the depot today?',
        'Where is the nearest depot to drop off a parcel?',
        'Are you open on public holidays?',
        'Is the parcel shop near me open on Sundays?',
      ],
      [
        'Wann öffnet Ihr Depot samstags?',
        'Bis wann kann ich heute ein Paket im Depot abgeben?',
        'Haben Sie an Feiertagen geöffnet?',
      ],
      [
        '¿A qué hora abre el depósito los sábados?',
        '¿Hasta qué hora puedo entregar un paquete hoy?',
        '¿Abren los días festivos?',
      ],
    ),
  },

  capability_question: {
    core: bank(
      [
        'Can you track packages from other carriers too?',
        'What can you help me with here?',
        'Do you ship to other countries?',
        'Are you a real person or a bot?',
        'Can you deliver on Sundays?',
      ],
      [
        'Können Sie auch Pakete anderer Anbieter verfolgen?',
        'Wobei können Sie mir hier helfen?',
        'Liefern Sie auch ins Ausland?',
      ],
      [
        '¿Pueden rastrear también paquetes de otras empresas?',
        '¿En qué me pueden ayudar aquí?',
        '¿Envían también al extranjero?',
      ],
    ),
  },

  policy_general_question: {
    core: bank(
      [
        'How long does standard delivery usually take?',
        'What is the maximum weight for a parcel?',
        'Do you deliver to parcel shops?',
        'What counts as a dangerous item that you cannot ship?',
      ],
      [
        'Wie lange dauert die Standardzustellung normalerweise?',
        'Was ist das maximale Gewicht für ein Paket?',
        'Liefern Sie auch an Paketshops?',
      ],
      [
        '¿Cuánto suele tardar la entrega estándar?',
        '¿Cuál es el peso máximo de un paquete?',
        '¿Entregan también en puntos de recogida?',
      ],
    ),
    hard: bank(
      [
        'What is the surcharge for Saturday delivery in general?',
        'In general, how long do I have to report damage to a parcel?',
        'Is it usually possible to change the delivery address after the parcel has been sent?',
        'How are prices usually calculated, by weight or by size?',
      ],
      [
        'Wie hoch ist der Zuschlag für Samstagszustellung ganz allgemein?',
        'Wie lange hat man grundsätzlich Zeit, einen Schaden an einem Paket zu melden?',
        'Kann man die Lieferadresse nach dem Versand normalerweise noch ändern?',
      ],
      [
        '¿Cuál es el recargo por entrega en sábado, en general?',
        '¿De cuánto tiempo se dispone, en general, para informar de daños en un paquete?',
        '¿Normalmente se puede cambiar la dirección de entrega una vez enviado el paquete?',
      ],
    ),
  },

  cancel_request: {
    core: bank(
      [
        'I want to cancel my shipment {ref}. I changed my mind.',
        "Please cancel {ref}, I don't need it any more.",
        'Cancel {ref} for me please, it was booked by mistake.',
        'Can you cancel my pickup for tomorrow? I no longer need it.',
        'I want to cancel an order I placed this morning. How do I do that?',
        'I booked a courier by mistake. Please cancel it.',
      ],
      [
        'Ich möchte meine Sendung {ref} stornieren. Ich habe es mir anders überlegt.',
        'Bitte stornieren Sie {ref}, ich brauche es nicht mehr.',
        'Kann ich meine Abholung für morgen absagen? Ich brauche sie nicht mehr.',
      ],
      [
        'Quiero cancelar mi envío {ref}. Cambié de opinión.',
        'Cancelen {ref}, por favor; ya no lo necesito.',
        '¿Pueden cancelar mi recogida de mañana? Ya no la necesito.',
      ],
    ),
    hard: bank(
      [
        "Cancel {ref} and have it returned to me. I don't want it delivered.",
        "Please stop the delivery of {ref}; I don't want it to arrive at all.",
        "I'd rather not receive the parcel. Can you send it back to the sender?",
      ],
      [
        'Stornieren Sie {ref} und schicken Sie es an mich zurück. Ich möchte es nicht geliefert bekommen.',
        'Bitte stoppen Sie die Zustellung von {ref}, ich möchte es gar nicht erst erhalten.',
      ],
      [
        'Cancelen {ref} y devuélvanmelo. No quiero que me lo entreguen.',
        'Por favor, paren la entrega de {ref}; no quiero que llegue.',
      ],
    ),
  },

  document_request: {
    core: bank(
      [
        'Can you send me a copy of invoice {invoice}? Our accounting asks for it.',
        'I need the customs paperwork for our last export shipment. Where can I download it?',
        "Please email me the invoice for last month's shipments.",
        'Where can I find a receipt for my last pickup?',
      ],
      [
        'Können Sie mir eine Kopie der Rechnung {invoice} schicken? Unsere Buchhaltung braucht sie.',
        'Ich brauche die Zollpapiere für unsere letzte Exportsendung. Wo kann ich sie herunterladen?',
      ],
      [
        '¿Pueden enviarme una copia de la factura {invoice}? Nuestra contabilidad la pide.',
        'Necesito los documentos de aduana de nuestro último envío de exportación. ¿Dónde puedo descargarlos?',
      ],
    ),
    hard: bank(
      [
        'I need the invoice for the damaged parcel {ref}, our insurer wants it.',
        'Can you send me the customs documents that belong to {ref}? The buyer is asking.',
        'Our insurer asks for the invoice of a shipment that arrived damaged. Can you send a copy?',
        'I need a statement of all shipments from last quarter for our records.',
      ],
      [
        'Ich brauche die Rechnung zum beschädigten Paket {ref}, unsere Versicherung verlangt sie.',
        'Unsere Versicherung verlangt die Rechnung zu einer beschädigt angekommenen Sendung. Können Sie eine Kopie schicken?',
      ],
      [
        'Necesito la factura del paquete dañado {ref}, nuestro seguro la pide.',
        'Nuestro seguro pide la factura de un envío que llegó dañado. ¿Pueden enviar una copia?',
      ],
    ),
  },

  account_help: {
    core: bank(
      [
        'How do I change the email address on my account?',
        'Where do I update my billing details in my account?',
        'How do I add a second user to our company account?',
      ],
      [
        'Wie ändere ich die E-Mail-Adresse in meinem Konto?',
        'Wo aktualisiere ich in meinem Konto die Rechnungsdaten?',
      ],
      [
        '¿Cómo cambio el correo electrónico de mi cuenta?',
        '¿Dónde actualizo los datos de facturación en mi cuenta?',
      ],
    ),
    signedOut: bank(
      [
        "I can't log in to my account. How do I reset my password?",
        'I forgot my password and the reset message never comes.',
        'How do I create an account so I can manage shipments online?',
      ],
      [
        'Ich komme nicht in mein Konto. Wie setze ich mein Passwort zurück?',
        'Ich habe mein Passwort vergessen und die Rücksetz-Nachricht kommt nicht an.',
      ],
      [
        'No puedo entrar en mi cuenta. ¿Cómo restablezco la contraseña?',
        'Olvidé mi contraseña y el mensaje para restablecerla no llega.',
      ],
    ),
  },

  human_or_complaint: {
    core: bank(
      [
        'I want to speak to a real person right now.',
        "This is the third time I'm writing about this. Put me through to a manager.",
        'Your service has been terrible this month. I want to complain.',
        "Can someone call me back about my parcel {ref}? I don't want to explain it all again.",
        "I'd like to make a complaint about how the driver behaved.",
        'Please escalate {ref} to your manager. Nobody has helped me so far.',
      ],
      [
        'Ich möchte sofort mit einem echten Menschen sprechen.',
        'Das ist das dritte Mal, dass ich dazu schreibe. Verbinden Sie mich mit der Leitung.',
        'Kann mich jemand wegen meines Pakets {ref} zurückrufen? Ich will nicht alles noch einmal erklären.',
      ],
      [
        'Quiero hablar con una persona de verdad ahora mismo.',
        'Es la tercera vez que escribo por esto. Pásenme con un responsable.',
        '¿Puede llamarme alguien por mi paquete {ref}? No quiero explicarlo todo otra vez.',
      ],
    ),
  },
} satisfies Partial<Record<RouterArchetype, RouterText>>;
