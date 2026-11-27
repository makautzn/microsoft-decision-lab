import { bank } from './warmup-common';
import type { RouterArchetype, RouterText } from './warmup-tool-router-types';

export const CHANGE_CLAIM_TEXT = {
  change_redirect_address: {
    core: bank(
      [
        "Please redirect {ref} to my office address instead. I won't be at home.",
        'Can you change the delivery address for {ref}? I moved last week.',
        "I need {ref} delivered to my sister's place instead of my home address.",
        'Could the parcel {ref} go to a parcel shop near my work instead?',
        'I typed the wrong street number for {ref}. Can the address be corrected before it goes out?',
        "Can I have my parcel delivered to a different address? It's already on its way.",
        "I'm away this week. Please send {ref} to my neighbour at number twelve on the same street.",
        'Change the address on {ref} to our warehouse, please.',
        'We need the shipment sent to our other office instead of the one on the label.',
      ],
      [
        'Bitte leiten Sie {ref} an meine Büroadresse um. Ich bin zu Hause nicht da.',
        'Können Sie die Lieferadresse für {ref} ändern? Ich bin letzte Woche umgezogen.',
        'Ich brauche {ref} bei meiner Schwester statt bei mir zu Hause.',
        'Wir brauchen die Sendung an unserem anderen Standort statt an der Adresse auf dem Etikett.',
      ],
      [
        'Por favor, redirijan {ref} a la dirección de mi oficina. No estaré en casa.',
        '¿Pueden cambiar la dirección de entrega de {ref}? Me mudé la semana pasada.',
        'Necesito que {ref} se entregue en casa de mi hermana en vez de en la mía.',
        'Necesitamos el envío en nuestra otra oficina y no en la dirección de la etiqueta.',
      ],
    ),
    after: {
      status_given: bank(
        [
          'Thanks. Can it go to my office instead? I will not be home.',
          'Ok. Could it be redirected to my neighbour instead?',
          "That's no good for me. Please send it to my work address.",
        ],
        [
          'Danke. Kann es stattdessen an mein Büro gehen? Ich bin nicht zu Hause.',
          'Okay. Könnte es zu meinen Nachbarn umgeleitet werden?',
        ],
        [
          'Gracias. ¿Puede ir a mi oficina en vez de a casa? No estaré.',
          'Vale. ¿Podrían desviarlo a casa de mis vecinos?',
        ],
      ),
    },
  },

  change_reschedule_date: {
    core: bank(
      [
        "Can you move the delivery of {ref} from {weekday} to {weekday2}? I won't be here.",
        "I'd like to reschedule my delivery. {weekday2} would suit me better.",
        'Please deliver {ref} on {weekday2} instead of {weekday}.',
        'Could the driver come in the afternoon instead of the morning? It is for parcel {ref}.',
        "Is it possible to postpone the delivery by a few days? I'm travelling until {weekday2}.",
        'I need to change the delivery date for {ref}. Nobody will be in on {weekday}.',
        "Can the delivery be brought forward? I'm only home tomorrow.",
        'Reschedule the delivery for {ref} to next week, please.',
      ],
      [
        'Können Sie die Zustellung von {ref} vom {weekday} auf den {weekday2} verschieben? Ich bin nicht da.',
        'Ich möchte meine Lieferung umplanen. Der {weekday2} würde mir besser passen.',
        'Könnte der Fahrer nachmittags statt vormittags kommen? Es geht um {ref}.',
        'Kann die Lieferung vorgezogen werden? Ich bin nur morgen zu Hause.',
      ],
      [
        '¿Pueden mover la entrega de {ref} del {weekday} al {weekday2}? No voy a estar.',
        'Quisiera cambiar la fecha de mi entrega. El {weekday2} me vendría mejor.',
        '¿Podría venir el repartidor por la tarde en lugar de por la mañana? Es por {ref}.',
        '¿Se puede adelantar la entrega? Solo estaré en casa mañana.',
      ],
    ),
  },

  change_delivery_instructions: {
    core: bank(
      [
        'Please tell the driver to leave {ref} behind the side gate. The latch is on the inside.',
        'Can the driver ring the bell twice? Ours is quiet.',
        'Could {ref} be left with the neighbour if I am not in?',
        "I'd like the parcel to be left in the garage rather than at the front door.",
        "Please have the driver call me before arriving. It's for {ref}.",
        'Add a note to my delivery: back door, the front one is blocked.',
        'Can the courier bring {ref} to the reception desk instead of our individual office?',
      ],
      [
        'Bitte sagen Sie dem Fahrer, dass er {ref} hinter dem Seitentor abstellen soll.',
        'Kann der Fahrer zweimal klingeln? Unsere Klingel ist leise.',
        'Könnte {ref} bei den Nachbarn abgegeben werden, falls ich nicht da bin?',
        'Der Fahrer soll das Paket bitte in der Garage statt vor der Haustür lassen.',
      ],
      [
        'Por favor, díganle al repartidor que deje {ref} detrás de la puerta lateral.',
        '¿Puede el repartidor llamar dos veces al timbre? El nuestro suena poco.',
        '¿Podrían dejar {ref} con los vecinos si no estoy?',
        'Quisiera que dejen el paquete en el garaje y no en la puerta principal.',
      ],
    ),
    hard: bank(
      [
        "Can someone else accept {ref} for me? I'll be at work all week.",
        "Will the driver leave {ref} if nobody opens? I'd rather he didn't.",
        "What happens if I'm not home for {ref}? I'd prefer a safe place.",
      ],
      [
        'Kann jemand anderes {ref} für mich annehmen? Ich bin die ganze Woche auf der Arbeit.',
        'Lässt der Fahrer {ref} einfach da, wenn niemand öffnet? Das wäre mir nicht recht.',
      ],
      [
        '¿Puede otra persona recibir {ref} por mí? Estaré trabajando toda la semana.',
        '¿Dejará el repartidor {ref} si nadie abre? Preferiría que no.',
      ],
    ),
    after: {
      status_given: bank(
        [
          'Great. If I am not home, can the driver leave it with my neighbour at number 14?',
          "Thanks. Could the driver leave it in the porch if I'm out?",
          'Ok. Please ask him to ring the second bell, the first one is broken.',
        ],
        [
          'Prima. Falls ich nicht da bin, kann der Fahrer es bei den Nachbarn in Nummer 14 abgeben?',
          'Danke. Könnte er es auf der Veranda lassen, falls ich nicht da bin?',
        ],
        [
          'Genial. Si no estoy en casa, ¿puede el repartidor dejarlo con los vecinos del número 14?',
          'Gracias. ¿Podría dejarlo en el porche si no estoy?',
        ],
      ),
    },
  },

  change_followup_short: {
    core: bank(
      [
        'Great. If I am not home, can the driver leave it with my neighbour at number 14?',
        "Thanks. I won't be there though. Can it go to the parcel shop instead?",
        'Ok. Could he come after six instead?',
        'Thanks. Can the driver leave it in the porch if I am out?',
      ],
      [
        'Prima. Falls ich nicht da bin, kann der Fahrer es bei den Nachbarn in Nummer 14 abgeben?',
        'Danke. Ich bin dann aber nicht da. Kann es stattdessen zum Paketshop?',
        'Okay. Könnte er stattdessen nach sechs Uhr kommen?',
      ],
      [
        'Genial. Si no estoy en casa, ¿puede el repartidor dejarlo con los vecinos del número 14?',
        'Gracias. Pero no estaré. ¿Puede ir al punto de recogida?',
        'Vale. ¿Podría venir después de las seis?',
      ],
    ),
    hard: bank(
      [
        'Not today though.',
        'Can it wait until {weekday}?',
        'Tomorrow would be better.',
        'Can it come later?',
      ],
      ['Heute passt es aber nicht.', 'Kann es bis {weekday} warten?'],
      ['Hoy no me va bien.', '¿Puede esperar hasta el {weekday}?'],
    ),
  },

  multi_change_and_track: {
    core: bank(
      [
        "Please move the delivery of {ref} to {weekday2}. And while you're at it, where is it right now?",
        'I need {ref} delivered to my office instead. Is it still at the depot, by the way?',
        'Can you redirect {ref} to my neighbour? Also, has it been scanned yet?',
      ],
      [
        'Bitte verschieben Sie die Zustellung von {ref} auf den {weekday2}. Und wo ist das Paket gerade?',
        'Ich brauche {ref} stattdessen im Büro. Liegt es übrigens noch im Depot?',
      ],
      [
        'Por favor, muevan la entrega de {ref} al {weekday2}. Y, de paso, ¿dónde está ahora?',
        'Necesito {ref} en mi oficina. Por cierto, ¿sigue en el centro de distribución?',
      ],
    ),
    hard: bank(
      [
        'Where is {ref}? Actually, more importantly, can it be delivered on {weekday2} instead?',
        'Status of {ref}, I suppose, but what I really need is to have it delivered to the office instead.',
      ],
      [
        'Wo ist {ref}? Wichtiger ist eigentlich, ob es stattdessen am {weekday2} geliefert werden kann.',
        'Den Status von {ref} vielleicht noch, aber vor allem brauche ich die Lieferung ins Büro.',
      ],
      [
        '¿Dónde está {ref}? En realidad, lo importante es si puede entregarse el {weekday2}.',
        'El estado de {ref}, supongo, pero lo que de verdad necesito es que lo entreguen en la oficina.',
      ],
    ),
  },

  claim_damaged: {
    core: bank(
      [
        'My parcel {ref} arrived with a crushed corner and what was inside is broken. I want to file a claim.',
        'I ordered {item} and it arrived smashed. How do I claim for the damage?',
        'Parcel {ref} arrived damaged. I have photos. Please open a claim.',
        'Everything in the delivery was soaked through. How can I get compensation for it?',
        'The packaging was torn open and part of the contents was missing. I want to report the damage for {ref}.',
        '{ref} was delivered in terrible shape. I need to make a damage claim.',
        'My delivery was clearly dropped: the box is flattened. I want compensation.',
      ],
      [
        'Mein Paket {ref} kam mit einer eingedrückten Ecke an und der Inhalt ist kaputt. Ich möchte eine Schadensmeldung einreichen.',
        'Die Lieferung ist komplett durchnässt angekommen. Wie bekomme ich eine Entschädigung?',
        '{ref} wurde in schlechtem Zustand zugestellt. Ich muss einen Schaden melden.',
        'Der Karton ist plattgedrückt. Ich möchte eine Entschädigung.',
      ],
      [
        'Mi paquete {ref} llegó con una esquina aplastada y lo que había dentro está roto. Quiero presentar una reclamación.',
        'Pedí {item} y llegó destrozado. ¿Cómo reclamo por los daños?',
        '{ref} se entregó en muy mal estado. Necesito hacer una reclamación por daños.',
        'La caja llegó aplastada. Quiero una compensación.',
      ],
    ),
    hard: bank(
      [
        'The box looked fine when {ref} arrived, but the item inside is cracked. What can be done?',
        "Parcel {ref} came open and some of it is missing. It's not totally ruined, but I want this recorded.",
        "Part of {ref} arrived in bad shape. I'm not asking for a refund, only to report it.",
      ],
      [
        'Der Karton von {ref} sah unversehrt aus, aber der Inhalt ist gesprungen. Was kann man tun?',
        '{ref} kam geöffnet an und ein Teil fehlt. Es ist nicht alles hin, aber ich möchte das festhalten lassen.',
      ],
      [
        'La caja de {ref} parecía intacta, pero lo de dentro está rajado. ¿Qué se puede hacer?',
        '{ref} llegó abierto y falta una parte. No está todo perdido, pero quiero que quede constancia.',
      ],
    ),
  },

  claim_lost: {
    core: bank(
      [
        "My parcel {ref} was never delivered and it's been {days} days. I want to file a claim for the lost parcel.",
        '{ref} is lost. The tracking has not moved for {days} days. How do I claim?',
        'Package {ref} has disappeared. Please open a claim; the goods were worth about {amount}.',
        "Nothing has arrived and the tracking is stuck. I'd like to claim for the missing parcel.",
        'It has been {days} days since the last scan of {ref}. I consider it lost and want compensation.',
      ],
      [
        'Mein Paket {ref} wurde nie zugestellt, das ist {days} Tage her. Ich möchte eine Reklamation für das verlorene Paket einreichen.',
        '{ref} ist verloren. Das Tracking bewegt sich seit {days} Tagen nicht. Wie reiche ich eine Reklamation ein?',
        'Es ist nichts angekommen und das Tracking steht still. Ich möchte für das fehlende Paket Schadenersatz.',
      ],
      [
        'Mi paquete {ref} nunca llegó y han pasado {days} días. Quiero presentar una reclamación por pérdida.',
        '{ref} se ha perdido. El seguimiento no se mueve desde hace {days} días. ¿Cómo reclamo?',
        'No ha llegado nada y el seguimiento está parado. Quiero reclamar por el paquete extraviado.',
      ],
    ),
  },

  claim_followup_short: {
    core: bank(
      [
        'Yes, please open the claim.',
        'Here are the photos I took. Can you start the claim now?',
        "Yes, I'd like to do that. What do you need from me?",
      ],
      ['Ja, bitte eröffnen Sie die Reklamation.', 'Ja, das möchte ich. Was brauchen Sie von mir?'],
      ['Sí, abran la reclamación, por favor.', 'Sí, quiero hacerlo. ¿Qué necesitan de mí?'],
    ),
    hard: bank(
      ['Ok, do that.', 'Yes please.', 'Go ahead then.'],
      ['Ja, bitte.', 'Dann machen Sie das.'],
      ['Sí, por favor.', 'Adelante entonces.'],
    ),
  },

  multi_claim_then_track: {
    core: bank(
      [
        'I want to file a claim for {ref}, it arrived smashed. And can you also tell me where my second parcel is?',
        "My parcel {ref} was damaged in transit and I'd like to claim. Separately, is my other order on its way?",
        'Claim first, please: {ref} came broken. If there is a quick way, tell me where the replacement is as well.',
      ],
      [
        'Ich möchte für {ref} eine Schadensmeldung einreichen, es kam zerschlagen an. Und wo ist eigentlich mein zweites Paket?',
        'Zuerst die Reklamation: {ref} kam kaputt an. Falls es schnell geht, sagen Sie mir auch, wo der Ersatz ist.',
      ],
      [
        'Quiero presentar una reclamación por {ref}, llegó destrozado. Y, aparte, ¿dónde está mi segundo paquete?',
        'Primero la reclamación: {ref} llegó roto. Si es rápido, díganme también dónde está el recambio.',
      ],
    ),
    hard: bank(
      [
        'Where is {ref}? Sorry, forget that: it came damaged, so what I really need is to file a claim.',
        'The tracking for {ref} still says in transit, but the driver left a damaged box with my neighbour. I need to claim for the damage; the status can wait.',
      ],
      [
        'Wo ist {ref}? Vergessen Sie das: Es kam beschädigt an, ich brauche vor allem eine Schadensmeldung.',
        'Das Tracking von {ref} zeigt noch unterwegs, aber der Fahrer hat bei den Nachbarn einen beschädigten Karton abgegeben. Ich brauche die Reklamation, der Status kann warten.',
      ],
      [
        '¿Dónde está {ref}? Perdón, olviden eso: llegó dañado, así que lo que de verdad necesito es reclamar.',
        'El seguimiento de {ref} dice que sigue en tránsito, pero el repartidor dejó una caja dañada con mis vecinos. Necesito reclamar por los daños; el estado puede esperar.',
      ],
    ),
  },
} satisfies Partial<Record<RouterArchetype, RouterText>>;
