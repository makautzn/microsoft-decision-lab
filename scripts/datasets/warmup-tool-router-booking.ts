import { bank } from './warmup-common';
import type { RouterArchetype, RouterText } from './warmup-tool-router-types';

export const BOOKING_TEXT = {
  quote_basic_parcel: {
    core: bank(
      [
        'How much does it cost to send a {kg} kg parcel across the country?',
        'Can I get a price for shipping {item}?',
        'I need a quote for a {kg} kg box, standard delivery.',
        'What are your rates for a small parcel, about {kg} kg?',
        'Roughly what would it cost to ship {item} within the country?',
        'What would it cost to send {item} to a customer abroad?',
        'Last month I sent {ref}. What would the same shipment cost today?',
        'Price check: {kg} kg, door to door. What do you charge?',
        'How much is it to send something that weighs about {kg} kg?',
        'Same size as {ref}, but going to a different address. What would it cost?',
      ],
      [
        'Was kostet der Versand eines Pakets mit {kg} kg innerhalb des Landes?',
        'Ich möchte {item} verschicken. Können Sie mir einen Preis nennen?',
        'Was verlangen Sie für ein kleines Paket mit etwa {kg} kg?',
        'Ich brauche ein Angebot für einen Karton mit {kg} kg, Standardzustellung.',
      ],
      [
        '¿Cuánto cuesta enviar un paquete de {kg} kg dentro del país?',
        'Quiero enviar {item}. ¿Me pueden dar un precio?',
        '¿Qué tarifa tienen para un paquete pequeño de unos {kg} kg?',
        'Necesito un presupuesto para una caja de {kg} kg, entrega estándar.',
      ],
    ),
  },

  quote_pallet_freight: {
    core: bank(
      [
        'We need a price to move {palletKg} kg of goods on a pallet from our warehouse to a customer. What would that cost?',
        'Can you quote for {count} pallets, about {palletKg} kg each? We have a forklift at both ends.',
        'What does a full pallet to the other side of the country cost?',
        'We regularly send out goods like {item}. Could you show me your freight rates?',
        'Please send me a freight quote for one pallet, {palletKg} kg, with a tail-lift truck at delivery.',
      ],
      [
        'Wir brauchen ein Angebot für den Transport von {palletKg} kg Ware auf einer Palette zu einem Kunden. Was würde das kosten?',
        'Können Sie uns einen Preis für {count} Paletten nennen, jeweils etwa {palletKg} kg?',
        'Was kostet eine volle Palette ans andere Ende des Landes?',
      ],
      [
        'Necesitamos un presupuesto para mover {palletKg} kg de mercancía en un palé hasta un cliente. ¿Cuánto costaría?',
        '¿Pueden darnos un precio para {count} palés de unos {palletKg} kg cada uno?',
        '¿Cuánto cuesta un palé completo hasta el otro extremo del país?',
      ],
    ),
  },

  quote_international_express: {
    core: bank(
      [
        'How much would it cost to send a {kg} kg parcel to another country by express?',
        'I need to send documents abroad urgently. What does express cost?',
        'What is the price for express delivery overseas for a {kg} kg box?',
        'Can you give me a price for sending {item} to a customer in another country, as fast as possible?',
      ],
      [
        'Was würde es kosten, ein Paket mit {kg} kg per Express ins Ausland zu schicken?',
        'Ich muss dringend Unterlagen ins Ausland senden. Was kostet Express?',
        'Können Sie mir einen Preis nennen, um {item} so schnell wie möglich an einen Kunden im Ausland zu schicken?',
      ],
      [
        '¿Cuánto costaría enviar un paquete de {kg} kg al extranjero con servicio exprés?',
        'Tengo que enviar documentos al extranjero con urgencia. ¿Cuánto cuesta el exprés?',
        '¿Pueden darme un precio para enviar {item} a un cliente en otro país lo más rápido posible?',
      ],
    ),
  },

  quote_compare_options: {
    core: bank(
      [
        'Interesting. What would it cost if I choose the slower option?',
        'And if I drop it off at the depot myself, is it cheaper?',
        'Can you quote the same parcel with extra insurance?',
        'Thanks. What would the price be for a bigger box?',
      ],
      [
        'Interessant. Was würde die langsamere Variante kosten?',
        'Und wenn ich es selbst im Depot abgebe, ist es dann günstiger?',
      ],
      [
        'Interesante. ¿Cuánto costaría la opción más lenta?',
        '¿Y si lo llevo yo mismo al depósito, sale más barato?',
      ],
    ),
  },

  quote_missing_details: {
    core: bank(
      [
        'How much do you charge?',
        'What are your prices?',
        'I want to know what it costs to send something.',
        'Can I get a price?',
      ],
      ['Was kostet bei Ihnen der Versand?', 'Wie sind Ihre Preise?'],
      ['¿Cuánto cobran por un envío?', '¿Qué precios tienen?'],
    ),
  },

  multi_quote_then_pickup: {
    core: bank(
      [
        "First I need a price for a {kg} kg parcel, and then I'd like to arrange a pickup if the price works.",
        "How much would it be to send {item}? If it's reasonable, I'll also want someone to collect it.",
        "Mainly I'm after a quote for {count} boxes. Booking the pickup can come after.",
      ],
      [
        'Zuerst brauche ich einen Preis für ein Paket mit {kg} kg. Wenn er passt, möchte ich auch eine Abholung vereinbaren.',
        'Hauptsächlich möchte ich ein Angebot für {count} Kartons. Die Abholung kann danach kommen.',
      ],
      [
        'Primero necesito un precio para un paquete de {kg} kg. Si me encaja, también quiero una recogida.',
        'Sobre todo busco un presupuesto para {count} cajas. La recogida puede venir después.',
      ],
    ),
    hard: bank(
      [
        'Can you pick up {item} on {weekday}? Actually, first tell me what it would cost.',
        "I'd like to book a collection, but I have no idea what it costs, so that comes first: what do you charge for {kg} kg?",
        'Before I book anything: price for {count} boxes, please. Pickup details afterwards.',
      ],
      [
        'Könnten Sie {item} am {weekday} abholen? Halt, zuerst: Was würde es kosten?',
        'Bevor ich etwas buche: Was kostet es für {count} Kartons? Die Abholung klären wir danach.',
      ],
      [
        '¿Podrían recoger {item} el {weekday}? Mejor dicho, primero díganme cuánto costaría.',
        'Antes de reservar nada: ¿cuánto cuesta para {count} cajas? Lo de la recogida, después.',
      ],
    ),
  },

  pickup_book_simple: {
    core: bank(
      [
        "I'd like to book a pickup for {item} on {weekday}.",
        'Can someone collect {count} boxes from our address on {weekday}?',
        'Please arrange a courier to pick up a parcel tomorrow afternoon.',
        'I need a collection for a parcel that is ready to go. Is {weekday} possible?',
        "Could you send a driver to pick up {item}? It's packed and labelled.",
        'Book me a pickup for {weekday} between nine and twelve, please.',
        'We have {count} parcels for dispatch. Can you collect them on {weekday}?',
        "Can I schedule a pickup for next {weekday}? It's one box, about {kg} kg.",
      ],
      [
        'Ich möchte {item} am {weekday} abholen lassen.',
        'Kann am {weekday} jemand {count} Kartons bei uns abholen?',
        'Bitte schicken Sie morgen Nachmittag einen Fahrer, um ein Paket abzuholen.',
        'Wir haben {count} Pakete zum Versand bereit. Können Sie sie am {weekday} abholen?',
      ],
      [
        'Quisiera programar una recogida de {item} para el {weekday}.',
        '¿Pueden recoger {count} cajas en nuestra dirección el {weekday}?',
        'Necesito que un mensajero recoja un paquete mañana por la tarde.',
        'Tenemos {count} paquetes listos para enviar. ¿Pueden recogerlos el {weekday}?',
      ],
    ),
  },

  pickup_recurring_business: {
    core: bank(
      [
        'We need a pickup every {weekday} from our warehouse. How do we set that up?',
        'Our company ships {count} parcels each week. Can you set up a regular collection on {weekday}?',
        'Please add a standing weekly pickup at our depot address, {weekday} mornings.',
        "We'd like a daily pickup at our dock around four in the afternoon. Who can arrange that?",
      ],
      [
        'Wir brauchen jeden {weekday} eine Abholung an unserem Lager. Wie richten wir das ein?',
        'Unsere Firma verschickt jede Woche {count} Pakete. Können Sie eine regelmäßige Abholung am {weekday} einrichten?',
      ],
      [
        'Necesitamos una recogida todos los {weekday} en nuestro almacén. ¿Cómo lo configuramos?',
        'Nuestra empresa envía {count} paquetes cada semana. ¿Pueden programar una recogida regular el {weekday}?',
      ],
    ),
  },

  pickup_return_item: {
    core: bank(
      [
        'I want to return {item} I ordered. Can a courier collect it from my home?',
        'I need to send back a parcel. Can you pick it up from my address on {weekday}?',
        "I'd like to arrange a return collection for {item}. The label is already printed.",
        "Can someone collect a return from my place? It's a small box, {kg} kg.",
        "I received {ref} but I'm sending it back. Can you collect it on {weekday}?",
        "Please pick up {ref} again; it's a return and it's packed.",
      ],
      [
        'Ich möchte {item} zurückgeben. Kann ein Kurier die Rücksendung bei mir abholen?',
        'Ich muss ein Paket zurückschicken. Können Sie es am {weekday} bei mir abholen?',
        'Ich habe {ref} erhalten und schicke es zurück. Können Sie es am {weekday} abholen?',
      ],
      [
        'Quiero devolver {item}. ¿Puede un mensajero recoger la devolución en mi casa?',
        'Necesito devolver un paquete. ¿Pueden recogerlo en mi dirección el {weekday}?',
        'Recibí {ref} pero lo voy a devolver. ¿Pueden recogerlo el {weekday}?',
      ],
    ),
    hard: bank(
      [
        '{ref} is the wrong item. Can someone collect it so I can send it back?',
        "The thing in {ref} doesn't fit. I want it picked up and sent back; what do I do?",
        "I'd like to return {ref} to the sender. Can you arrange for it to be collected from me?",
      ],
      [
        '{ref} ist der falsche Artikel. Kann das jemand bei mir abholen, damit ich ihn zurückschicken kann?',
        'Ich möchte {ref} an den Absender zurückgeben. Können Sie veranlassen, dass es bei mir abgeholt wird?',
      ],
      [
        '{ref} es el artículo equivocado. ¿Pueden recogerlo para que lo devuelva?',
        'Quiero devolver {ref} al remitente. ¿Pueden organizar que lo recojan en mi casa?',
      ],
    ),
  },

  pickup_followup_short: {
    core: bank(
      [
        'Standard is fine. Can someone collect it on {weekday}?',
        'OK, the cheaper one then. Can a driver come tomorrow?',
        "Thanks. I'd like to go with standard; can you send someone to pick it up?",
      ],
      [
        'Standard reicht. Kann das am {weekday} jemand abholen?',
        'Gut, dann die günstigere Variante. Kann morgen ein Fahrer kommen?',
      ],
      [
        'Vale, el estándar. ¿Pueden recogerlo el {weekday}?',
        'Bien, entonces la opción más barata. ¿Puede venir un mensajero mañana?',
      ],
    ),
    hard: bank(
      ['Fine, go ahead.', 'Standard then.', "Ok, let's do it. Tomorrow?"],
      ['Gut, machen wir so.', 'Dann Standard.'],
      ['Bien, adelante.', 'Entonces el estándar.'],
    ),
  },

  multi_pickup_and_quote: {
    core: bank(
      [
        'I need a pickup on {weekday} for {count} boxes. Also, what would the price be?',
        "Please book a collection for {item} on {weekday}; I'd also like to know the cost beforehand if possible.",
        'Can someone collect a parcel from me on {weekday}? Mainly the pickup, but a rough price would be nice.',
      ],
      [
        'Ich brauche am {weekday} eine Abholung für {count} Kartons. Außerdem: Was würde das kosten?',
        'Bitte buchen Sie eine Abholung für {item} am {weekday}. Den Preis würde ich gern vorab wissen.',
      ],
      [
        'Necesito una recogida el {weekday} para {count} cajas. Además, ¿cuánto costaría?',
        'Reserven por favor una recogida de {item} el {weekday}; me gustaría saber el precio antes, si es posible.',
      ],
    ),
    hard: bank(
      [
        'How much would it be? Anyway, the main thing is I need it collected on {weekday}, so please book that.',
        'Price and pickup for {count} boxes: the pickup is what I need now, the price can wait.',
      ],
      [
        'Was würde es kosten? Egal, die Hauptsache ist, dass es am {weekday} abgeholt wird. Bitte buchen Sie das.',
        'Preis und Abholung für {count} Kartons: Die Abholung brauche ich jetzt, der Preis kann warten.',
      ],
      [
        '¿Cuánto costaría? En fin, lo principal es que lo recojan el {weekday}, así que resérvenlo.',
        'Precio y recogida para {count} cajas: lo que necesito ahora es la recogida, el precio puede esperar.',
      ],
    ),
  },
} satisfies Partial<Record<RouterArchetype, RouterText>>;
