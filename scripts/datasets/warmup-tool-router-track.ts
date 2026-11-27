import { bank } from './warmup-common';
import type { RouterArchetype, RouterText } from './warmup-tool-router-types';

export const TRACK_TEXT = {
  track_status_with_number: {
    core: bank(
      [
        'Where is my parcel {ref}?',
        'Can you check the status of {ref} for me?',
        'Could you tell me where shipment {ref} is right now?',
        "I need an update on {ref}, the tracking page isn't loading for me.",
        'What is the latest scan for {ref}?',
        "Has {ref} left the depot yet? I'd like to know where it is.",
        'Tracking number {ref}: where is it at the moment?',
        'Status of {ref}, please. It was collected {days} days ago.',
        'Please look up {ref}. I just want to know whether it is on its way.',
        'Has {ref} been delivered yet?',
        'Is {ref} still on schedule for {weekday}?',
        'Quick one: where has {ref} got to?',
      ],
      [
        'Wo ist mein Paket {ref}?',
        'Können Sie mir den Status der Sendung {ref} nennen?',
        'Bitte prüfen Sie, wo sich {ref} gerade befindet. Die Tracking-Seite lädt bei mir nicht.',
        'Hat {ref} das Depot schon verlassen? Ich möchte wissen, wo es ist.',
        'Sendungsnummer {ref}: Wo ist das Paket im Moment?',
      ],
      [
        '¿Dónde está mi paquete {ref}?',
        '¿Pueden decirme el estado del envío {ref}?',
        'Necesito saber por dónde va {ref}, la página de seguimiento no me carga.',
        '¿{ref} ya salió del centro? Quisiera saber dónde está.',
        'Número de seguimiento {ref}: ¿dónde está ahora mismo?',
      ],
    ),
  },

  track_eta_question: {
    core: bank(
      [
        'When will {ref} be delivered? I need to plan around it.',
        'Is {ref} still arriving on {weekday}, or has it slipped?',
        'What time window should I expect for {ref}?',
        'Any idea when {ref} gets here? It said {weekday} originally.',
        'When is my parcel going to arrive? I am waiting in for a delivery.',
        'Can you tell me the expected delivery date for my order?',
        'My package was supposed to come by {weekday}. Where is it now?',
        'Is my shipment still due on {weekday}?',
        'Do you know roughly when the driver will get to me today?',
      ],
      [
        'Wann wird {ref} zugestellt? Ich muss das einplanen.',
        'Wann kommt mein Paket an? Ich warte auf eine Lieferung.',
        'Ist meine Sendung noch für {weekday} vorgesehen?',
        'Wissen Sie, wann der Fahrer heute ungefähr bei mir ist?',
      ],
      [
        '¿Cuándo llegará {ref}? Tengo que organizarme.',
        '¿Cuándo llega mi paquete? Estoy esperando una entrega.',
        '¿Mi envío sigue previsto para el {weekday}?',
        '¿Saben más o menos a qué hora pasará hoy el repartidor?',
      ],
    ),
  },

  track_no_number: {
    core: bank(
      [
        "Where is my latest order? I don't have the tracking number with me.",
        "I'm waiting for a parcel from last week and have no tracking number. Can you find out where it is?",
        'Can you tell me where my delivery is? I ordered it on {weekday} and nothing has come.',
        'Could you check the status of my shipment? I only have the order confirmation, not a tracking code.',
        'Has my package been sent yet? I never got a tracking link.',
        "My parcel hasn't turned up. Can you see where it is from my account?",
      ],
      [
        'Wo ist meine letzte Bestellung? Die Sendungsnummer habe ich gerade nicht zur Hand.',
        'Ich warte seit {weekday} auf ein Paket und habe keine Tracking-Nummer. Können Sie nachsehen, wo es ist?',
        'Wurde mein Paket schon verschickt? Einen Tracking-Link habe ich nie bekommen.',
      ],
      [
        '¿Dónde está mi último pedido? No tengo el número de seguimiento a mano.',
        'Espero un paquete desde el {weekday} y no tengo código de seguimiento. ¿Pueden ver dónde está?',
        '¿Ya enviaron mi paquete? Nunca me llegó un enlace de seguimiento.',
      ],
    ),
    hard: bank(
      [
        'The website says my tracking number is unknown, but my order was supposed to be here already. What is going on with it?',
        "I never got a tracking number, so I can't look anything up. Has the parcel even been collected?",
        'There is nothing in my account about the parcel from last week. Can you check where it ended up?',
      ],
      [
        'Auf der Website heißt es, meine Sendungsnummer sei unbekannt, dabei sollte das Paket längst da sein. Was ist damit los?',
        'Ich habe nie eine Tracking-Nummer bekommen. Wurde das Paket überhaupt abgeholt?',
      ],
      [
        'La web dice que mi número de seguimiento no existe, pero el paquete ya debería estar aquí. ¿Qué pasa con él?',
        'Nunca recibí un número de seguimiento. ¿Han recogido siquiera el paquete?',
      ],
    ),
  },

  track_followup_short: {
    core: bank(
      [
        'Thanks. Is there any update since this morning?',
        'OK, and what time roughly?',
        'Can you check again? It was supposed to be here by now.',
        'Thanks. Where is it right now, exactly?',
        'And has it been scanned anywhere since then?',
        'Thanks, and is there a more precise window?',
      ],
      [
        'Danke. Gibt es seit heute Morgen etwas Neues?',
        'Okay, und wann ungefähr?',
        'Wo genau befindet es sich jetzt?',
      ],
      [
        'Gracias. ¿Hay alguna novedad desde esta mañana?',
        'Vale, ¿y a qué hora más o menos?',
        '¿Dónde está exactamente ahora?',
      ],
    ),
    hard: bank(
      [
        'And now?',
        'Any change?',
        'Still there?',
        'Hmm, and then?',
        'So where does that leave me?',
        'Is that still the latest?',
        'Nothing new since then?',
        'Same as an hour ago?',
      ],
      ['Und jetzt?', 'Hat sich etwas getan?', 'Und dann?', 'Immer noch dasselbe?', 'Und seitdem?'],
      ['¿Y ahora?', '¿Algún cambio?', '¿Y luego?', '¿Sigue igual?', '¿Y desde entonces?'],
    ),
  },

  track_says_delivered: {
    core: bank(
      [
        "The tracking for {ref} says delivered, but I can't find it anywhere. Where was it left?",
        '{ref} is marked as delivered on {weekday}. Can you tell me who signed for it?',
        'It shows delivered, but nobody here received anything. Can you check the delivery details for {ref}?',
        'My parcel {ref} says it was dropped off at the door. Where exactly did the driver put it?',
        "Tracking says my parcel was delivered but I can't see it. Where was it left?",
      ],
      [
        'Laut Tracking wurde {ref} zugestellt, ich finde es aber nirgends. Wo wurde es abgelegt?',
        '{ref} ist als zugestellt markiert. Können Sie mir sagen, wer es angenommen hat?',
        'Es heißt zugestellt, aber bei uns ist nichts angekommen. Wo wurde das Paket abgegeben?',
      ],
      [
        'Según el seguimiento, {ref} está entregado, pero no lo encuentro. ¿Dónde lo dejaron?',
        '{ref} figura como entregado. ¿Pueden decirme quién lo recibió?',
        'Dice entregado, pero aquí no ha llegado nada. ¿Dónde dejó el repartidor el paquete?',
      ],
    ),
    hard: bank(
      [
        "{ref} says delivered, but it isn't here. What happened to it?",
        'Delivered according to the app, yet nothing arrived. Can someone look into this?',
        'It was marked delivered an hour ago and the box is not here. Where did it go?',
      ],
      [
        '{ref} steht als zugestellt im System, ist aber nicht da. Was ist damit passiert?',
        'Laut App zugestellt, aber es ist nichts angekommen. Kann sich das jemand ansehen?',
      ],
      [
        '{ref} figura como entregado, pero no está aquí. ¿Qué pasó con él?',
        'Según la app está entregado, pero no ha llegado nada. ¿Alguien puede mirarlo?',
      ],
    ),
  },

  track_proof_of_delivery: {
    core: bank(
      [
        'Who signed for {ref}, and at what time?',
        'Can you tell me when {ref} was delivered and who accepted it?',
        'I need the exact delivery time and the name on the signature for {ref}.',
        "Who received {ref}? I'd like the time and the place it was handed over.",
      ],
      [
        'Wer hat {ref} angenommen, und um wie viel Uhr?',
        'Können Sie mir sagen, wann {ref} zugestellt wurde und wer es entgegengenommen hat?',
      ],
      [
        '¿Quién firmó la recepción de {ref} y a qué hora?',
        '¿Pueden decirme cuándo se entregó {ref} y quién lo recibió?',
      ],
    ),
    hard: bank(
      [
        'Our customer says {ref} never reached them, but your records show it as delivered. When was that, and who took it?',
        'A colleague says nothing came, yet {ref} counts as delivered on your side. Can you tell me the date, the time and the person?',
        'Can I get the delivery details for {ref}: date, time and who took it? There is a disagreement about it.',
      ],
      [
        'Unser Kunde sagt, {ref} sei nie angekommen, bei Ihnen steht aber zugestellt. Wann war das, und wer hat es angenommen?',
        'Können Sie mir zu {ref} Datum, Uhrzeit und die annehmende Person nennen? Es gibt Streit darüber.',
      ],
      [
        'Nuestro cliente dice que {ref} nunca llegó, pero ustedes lo dan por entregado. ¿Cuándo fue y quién lo recibió?',
        '¿Pueden darme los datos de entrega de {ref}: fecha, hora y quién lo recibió? Hay una discusión por esto.',
      ],
    ),
  },

  multi_track_then_claim: {
    core: bank(
      [
        'First of all, where is {ref}? If it is really lost, I will also want to file a claim.',
        'Mainly I want to know where {ref} is right now. If it turns out to be damaged I may claim, but that comes later.',
        "Can you tell me the status of {ref}? Separately, if it doesn't arrive, how would I make a claim?",
        'I need the current status of {ref} before anything else. Depending on that I might claim for the damage.',
      ],
      [
        'Zuerst möchte ich wissen, wo {ref} ist. Falls es wirklich verloren ist, will ich auch eine Reklamation einreichen.',
        'Hauptsächlich brauche ich den aktuellen Status von {ref}. Eine Schadensmeldung käme erst danach.',
      ],
      [
        'Lo primero: ¿dónde está {ref}? Si de verdad se perdió, también querré presentar una reclamación.',
        'Sobre todo necesito saber el estado de {ref}. Una reclamación, en todo caso, vendría después.',
      ],
    ),
    hard: bank(
      [
        'I want to file a claim for {ref}... actually no, first let me see where it is. Can you check the status?',
        'The box was dented when it left the depot, apparently, and I may claim later. For now, just tell me where {ref} is.',
        "Is {ref} lost? Please tell me where it is first. If you can't find it, then we talk about a claim.",
      ],
      [
        'Ich wollte für {ref} eine Reklamation einreichen... nein, erst möchte ich wissen, wo es ist. Können Sie den Status prüfen?',
        'Ist {ref} verloren? Sagen Sie mir bitte zuerst, wo es ist. Wenn Sie es nicht finden, reden wir über eine Reklamation.',
      ],
      [
        'Quería presentar una reclamación por {ref}... mejor no, primero quiero saber dónde está. ¿Pueden revisar el estado?',
        '¿Se perdió {ref}? Díganme primero dónde está. Si no lo encuentran, hablamos de una reclamación.',
      ],
    ),
  },
} satisfies Partial<Record<RouterArchetype, RouterText>>;
