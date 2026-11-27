import { bank, type Bank } from './warmup-common';

export const INCIDENT_SYSTEMS = [
  'warehouse_scanners',
  'route_planner',
  'tracking_api',
  'label_printing',
  'customer_portal',
  'dispatch_app',
] as const;
export type IncidentSystem = (typeof INCIDENT_SYSTEMS)[number];

export const INCIDENT_SOURCES = ['monitoring_alert', 'ops_report', 'customer_report'] as const;
export type IncidentSource = (typeof INCIDENT_SOURCES)[number];

export const BUSINESS_LINES = ['parcel', 'freight', 'warehousing', 'ecommerce'] as const;
export type BusinessLine = (typeof BUSINESS_LINES)[number];

/** Service names that start a sentence ("Scanning is down"), with the article German and Spanish need. */
export const SERVICE_LABEL: Readonly<Record<IncidentSystem, Bank>> = {
  warehouse_scanners: bank(['Scanning'], ['Das Scannen'], ['El escaneo']),
  route_planner: bank(['Route planning'], ['Die Routenplanung'], ['La planificación de rutas']),
  tracking_api: bank(['Tracking'], ['Das Tracking'], ['El seguimiento']),
  label_printing: bank(['Label printing'], ['Der Etikettendruck'], ['La impresión de etiquetas']),
  customer_portal: bank(['The customer portal'], ['Das Kundenportal'], ['El portal de clientes']),
  dispatch_app: bank(['Dispatch'], ['Die Disposition'], ['El despacho']),
};

export interface ScaleBanks {
  /** Customers and sites. */
  both: Bank;
  customers: Bank;
  sites: Bank;
  none: Bank;
}

export const SCALE_OPS: ScaleBanks = {
  both: bank(
    [
      'About {customers} customers are affected at {sites}.',
      'Impact is roughly {customers} customers at {sites}.',
      'We estimate {customers} customers hit at {sites}.',
      'Affected: {sites}, around {customers} customers.',
    ],
    ['Betroffen: etwa {customers} Kunden und {sites}.', 'Schätzung: {customers} Kunden, {sites}.'],
    [
      'Hay unos {customers} clientes afectados en {sites}.',
      'Afectados: {sites}, unos {customers} clientes.',
    ],
  ),
  customers: bank(
    [
      'Roughly {customers} customers are affected.',
      'We estimate around {customers} customers hit.',
      'Customer impact: about {customers}.',
    ],
    [
      'Betroffen sind ungefähr {customers} Kunden.',
      'Wir schätzen die Zahl der betroffenen Kunden auf {customers}.',
    ],
    ['Hay unos {customers} clientes afectados.', 'Calculamos unos {customers} clientes afectados.'],
  ),
  sites: bank(
    [
      'Affected: {sites}. No customers impacted so far.',
      'Only {sites} so far, with no customer impact.',
      'Internal only: {sites}, no customers.',
    ],
    ['Betroffen: {sites}. Bisher keine Kunden betroffen.', 'Nur intern: {sites}, keine Kunden.'],
    ['Afectados: {sites}. De momento ningún cliente.', 'Solo interno: {sites}, sin clientes.'],
  ),
  none: bank(
    [
      'No customer impact so far.',
      'Nothing customer-facing that we can see.',
      'No customers affected.',
    ],
    ['Bisher keine Kundenauswirkung.', 'Für Kunden ist nichts zu sehen.'],
    ['De momento sin impacto en clientes.', 'Nada visible para los clientes.'],
  ),
};

export const SCALE_ALERT: ScaleBanks = {
  both: bank(
    [
      'Estimated impact: {customers} customers, {sites}.',
      'Impact estimate: {customers} customers at {sites}.',
    ],
    [
      'Geschätzte Auswirkung: {customers} Kunden, {sites}.',
      'Auswirkung geschätzt: {sites}, {customers} Kunden.',
    ],
    [
      'Impacto estimado: {customers} clientes, {sites}.',
      'Impacto estimado: {sites} y {customers} clientes.',
    ],
  ),
  customers: bank(
    [
      'Estimated impact: {customers} customers.',
      'Impact estimate: {customers} customers, no site scope.',
    ],
    ['Geschätzte Auswirkung: {customers} Kunden.'],
    ['Impacto estimado: {customers} clientes.'],
  ),
  sites: bank(
    ['Estimated impact: {sites}, no customers.', 'Scope: {sites}, customer impact none.'],
    ['Geschätzte Auswirkung: {sites}, keine Kunden.'],
    ['Impacto estimado: {sites}, sin clientes.'],
  ),
  none: bank(
    ['Estimated impact: none.', 'Customer impact: none detected.'],
    ['Geschätzte Auswirkung: keine.'],
    ['Impacto estimado: ninguno.'],
  ),
};

export const DURATION_OPS: Bank = bank(
  [
    'Started about {duration} ago.',
    'Running for {duration} now.',
    'It has been going on for roughly {duration}.',
    'First noticed {duration} ago.',
    'This has lasted {duration} so far.',
    'About {duration} in by now.',
  ],
  [
    'Besteht seit etwa {duration}.',
    'Das läuft jetzt seit {duration}.',
    'Aufgefallen ist es vor etwa {duration}.',
    'Seit rund {duration} geht das schon so.',
  ],
  ['Empezó hace {duration}.', 'Lleva {duration} así.', 'Se notó por primera vez hace {duration}.'],
);

export const DURATION_ALERT: Bank = bank(
  [
    'Firing for {duration}.',
    'Active for {duration}.',
    'Open for {duration}.',
    'First fired {duration} ago.',
  ],
  ['Aktiv seit {duration}.', 'Offen seit {duration}.', 'Zuerst ausgelöst vor {duration}.'],
  [
    'Activa desde hace {duration}.',
    'Abierta desde hace {duration}.',
    'Disparada por primera vez hace {duration}.',
  ],
);

export const DURATION_CUSTOMER: Bank = bank(
  [
    'This started about {duration} ago.',
    'It has been like this for {duration}.',
    'Been going on for {duration} now.',
    'I first noticed it {duration} ago.',
  ],
  [
    'Das geht seit etwa {duration} so.',
    'Seit {duration} ist das jetzt schon so.',
    'Mir ist es vor {duration} zum ersten Mal aufgefallen.',
  ],
  [
    'Esto empezó hace {duration}.',
    'Lleva así {duration}.',
    'Lo noté por primera vez hace {duration}.',
  ],
);

export const CUSTOMER_SCOPE: Bank = bank(
  [
    'Colleagues here have the same problem.',
    'Other customers I spoke to see it too.',
    'Several people on our team are affected.',
  ],
  ['Bei Kollegen ist es genauso.', 'Mehrere Leute in unserem Team sind betroffen.'],
  ['A mis compañeros les pasa lo mismo.', 'Varias personas de nuestro equipo están afectadas.'],
);

export const ALERT_PREFIX: Bank = bank(
  [
    'Alert:',
    'Automated alert.',
    'Monitor:',
    'Alert triggered.',
    'Threshold breached.',
    'Health check:',
    'Auto-generated notice.',
    'Monitoring says:',
  ],
  ['Alarm:', 'Automatische Meldung.', 'Monitoring:', 'Schwellwert überschritten.', 'Health-Check:'],
  [
    'Alerta:',
    'Aviso automático.',
    'Monitorización:',
    'Umbral superado.',
    'Comprobación de estado:',
  ],
);

export const NO_WORKAROUND: Bank = bank(
  [
    'There is no workaround.',
    'No fallback available.',
    'We have no way around it for now.',
    'Nothing we can do manually.',
    'No manual workaround on our side.',
    'We do not have a fallback for this.',
    'Nobody has found a way around it yet.',
  ],
  [
    'Es gibt keinen Workaround.',
    'Eine Ausweichlösung haben wir nicht.',
    'Wir können es derzeit nicht umgehen.',
    'Von Hand lässt sich da nichts machen.',
  ],
  [
    'No hay solución alternativa.',
    'No tenemos forma de sortearlo por ahora.',
    'Manualmente no podemos hacer nada.',
    'Todavía nadie ha encontrado cómo evitarlo.',
  ],
);

export const WORKAROUND_GENERIC: Bank = bank(
  [
    'There is a manual workaround, it is just slower.',
    'Staff are working around it by hand for now.',
    'A fallback procedure exists and the team is using it.',
  ],
  [
    'Es gibt eine manuelle Ausweichlösung, sie ist nur langsamer.',
    'Das Team behilft sich vorerst von Hand.',
  ],
  ['Hay una solución manual, solo que más lenta.', 'El equipo lo resuelve a mano por ahora.'],
);

export const WORKAROUND_ALERT: { yes: Bank; no: Bank } = {
  yes: bank(
    [
      'Fallback procedure available in the runbook.',
      'Runbook workaround applies.',
      'Manual fallback exists, see runbook.',
      'Workaround: manual procedure in the runbook.',
    ],
    [
      'Ausweichverfahren im Runbook vorhanden.',
      'Manuelles Ausweichverfahren laut Runbook möglich.',
    ],
    [
      'Procedimiento alternativo disponible en el runbook.',
      'Existe un procedimiento manual en el runbook.',
    ],
  ),
  no: bank(
    [
      'No fallback in the runbook.',
      'No workaround documented.',
      'Runbook lists no workaround.',
      'Workaround: none.',
    ],
    ['Kein Ausweichverfahren im Runbook.', 'Kein Workaround dokumentiert.'],
    ['Sin procedimiento alternativo en el runbook.', 'No hay solución alternativa documentada.'],
  ),
};

export type Trend = 'growing' | 'stable' | 'recovering';

export const TREND: Readonly<Record<Trend, Bank>> = {
  growing: bank(
    [
      'It is getting worse.',
      'The numbers keep climbing.',
      'Still growing.',
      'More reports are coming in every few minutes.',
    ],
    ['Es wird schlimmer.', 'Die Zahlen steigen weiter.', 'Es kommen laufend neue Meldungen dazu.'],
    ['Va a peor.', 'Las cifras siguen subiendo.', 'Siguen entrando avisos.'],
  ),
  stable: bank(
    [
      'No change in the last half hour.',
      'It is stable at the moment.',
      'Not getting better or worse.',
      'Holding steady for now.',
    ],
    [
      'In der letzten halben Stunde keine Veränderung.',
      'Im Moment ist es stabil.',
      'Es bleibt vorerst unverändert.',
    ],
    [
      'Sin cambios en la última media hora.',
      'De momento está estable.',
      'Se mantiene igual por ahora.',
    ],
  ),
  recovering: bank(
    [
      'It looks like it is slowly recovering.',
      'Improving a little by now.',
      'Starting to clear up.',
      'Things are slowly getting back to normal.',
    ],
    [
      'Es scheint sich langsam zu erholen.',
      'Es wird allmählich besser.',
      'Die Lage normalisiert sich langsam.',
    ],
    [
      'Parece que se recupera poco a poco.',
      'Empieza a mejorar.',
      'La situación vuelve poco a poco a la normalidad.',
    ],
  ),
};

export const TREND_ALERT: Readonly<Record<Trend, Bank>> = {
  growing: bank(
    ['Trend: rising.', 'Trend: worsening.', 'Rate still increasing.'],
    ['Trend: steigend.', 'Rate steigt weiter.'],
    ['Tendencia: al alza.', 'La tasa sigue aumentando.'],
  ),
  stable: bank(
    ['Trend: flat.', 'Trend: stable.', 'No change since the first alert.'],
    ['Trend: gleichbleibend.', 'Keine Veränderung seit dem ersten Alarm.'],
    ['Tendencia: estable.', 'Sin cambios desde la primera alerta.'],
  ),
  recovering: bank(
    ['Trend: falling.', 'Trend: improving.', 'Recovering on its own.'],
    ['Trend: fallend.', 'Erholt sich von selbst.'],
    ['Tendencia: a la baja.', 'Se recupera por sí sola.'],
  ),
};

/** Why a major incident does not need a page: somebody already has it, or a fallback covers it. */
export const COVERED_NOTES: Bank = bank(
  [
    'The platform team is already working on it, so no need to page anyone.',
    'An incident bridge is already running with the right people on it.',
    'The vendor has a ticket open and an engineer is assigned.',
    'The fallback covers the impact until morning, so this can wait for the normal queue.',
    'Account managers are already calling the affected customers.',
    'A fix is already being rolled out and should land within the hour.',
  ],
  [
    'Das Plattform-Team arbeitet bereits daran, niemand muss zusätzlich alarmiert werden.',
    'Eine Störungsbesprechung mit den richtigen Leuten läuft bereits.',
    'Beim Hersteller ist ein Ticket offen und ein Techniker zugewiesen.',
    'Die Ausweichlösung deckt die Auswirkungen bis morgen früh ab, das kann in die normale Warteschlange.',
  ],
  [
    'El equipo de plataforma ya está trabajando en ello, no hace falta avisar a nadie más.',
    'Ya hay una reunión de incidencia con las personas adecuadas.',
    'El proveedor tiene un ticket abierto y un técnico asignado.',
    'La solución alternativa cubre el impacto hasta la mañana, puede esperar a la cola normal.',
  ],
);

/** Cues that make a small incident sound bigger than it is (hard rows of low severities). */
export const SCARY_CUES: Bank = bank(
  [
    'Everybody is panicking about it.',
    'The shift lead is furious and wants it fixed now.',
    'It looks terrible on the big dashboard.',
    'Management has already asked about it twice.',
    'The team is stressed because of it.',
  ],
  [
    'Alle sind deswegen aufgeregt.',
    'Der Schichtleiter ist wütend und will es sofort gelöst haben.',
    'Auf dem großen Dashboard sieht es schlimm aus.',
  ],
  [
    'Todos están muy nerviosos por esto.',
    'El jefe de turno está furioso y lo quiere solucionado ya.',
    'En el panel grande se ve fatal.',
  ],
);

/** Cues that make a large incident sound harmless (hard rows of high severities). */
export const CALM_CUES: Bank = bank(
  [
    'Nobody here is too worried yet.',
    'Staff are coping for now.',
    'It has been quiet on the phones so far.',
    'Not much noise from customers yet.',
  ],
  [
    'Hier macht sich noch niemand Sorgen.',
    'Das Team kommt vorerst damit zurecht.',
    'Am Telefon ist es bisher ruhig.',
  ],
  [
    'Aquí nadie está preocupado todavía.',
    'El equipo se las arregla por ahora.',
    'De momento hay poco ruido en los teléfonos.',
  ],
);

export const OPS_LINES: Readonly<Record<'urgent' | 'angry' | 'polite', Bank>> = {
  urgent: bank(
    [
      'Please get someone on this quickly.',
      'Needs eyes on it now please.',
      'Can someone from IT pick this up?',
      'The shift lead is asking for an update.',
      'Please advise as soon as you can.',
      'Keep me posted.',
    ],
    [
      'Bitte kümmert euch schnell darum.',
      'Das braucht jetzt bitte jemand.',
      'Der Schichtleiter wartet auf eine Rückmeldung.',
    ],
    [
      'Por favor, que alguien se ocupe cuanto antes.',
      'Necesita que lo miren ya.',
      'El jefe de turno espera una actualización.',
    ],
  ),
  angry: bank(
    [
      'This is the third time this month.',
      'Same fault as last week, nobody fixed it properly.',
      'We keep losing time to this.',
      'Not acceptable on a peak day.',
      'Why does this keep happening?',
      'Fix it properly this time.',
    ],
    [
      'Das ist schon das dritte Mal diesen Monat.',
      'Derselbe Fehler wie letzte Woche.',
      'Warum passiert das ständig?',
    ],
    [
      'Es la tercera vez este mes.',
      'El mismo fallo que la semana pasada.',
      '¿Por qué pasa esto una y otra vez?',
    ],
  ),
  polite: bank(
    [
      'Thanks for looking into it.',
      'Appreciate any help.',
      'Thanks in advance.',
      'Sorry to add to your list.',
      'No rush, just flagging it.',
      'Thanks, team.',
    ],
    ['Danke fürs Anschauen.', 'Danke im Voraus.', 'Kein Stress, nur zur Info.'],
    ['Gracias por echarle un vistazo.', 'Gracias de antemano.', 'Sin prisa, solo para avisar.'],
  ),
};

/** What a total outage does, by system; added to the lead of a core outage. */
export const SYSTEM_EFFECT: Readonly<Partial<Record<IncidentSystem, Bank>>> = {
  warehouse_scanners: bank(
    [
      'Without scanners the hubs cannot sort, load or scan out a single parcel.',
      'Nothing can be sorted or loaded without scanning.',
    ],
    [
      'Ohne Scanner kann der Hub kein Paket sortieren, verladen oder ausgeben.',
      'Ohne Scannen lässt sich nichts sortieren oder verladen.',
    ],
    [
      'Sin escáneres el centro no puede clasificar, cargar ni dar salida a ningún paquete.',
      'Sin escaneo no se puede clasificar ni cargar nada.',
    ],
  ),
  route_planner: bank(
    [
      'No routes are being generated, so no truck can be dispatched.',
      'Drivers have no route sheets and the vehicles stay at the gate.',
    ],
    [
      'Es werden keine Touren erzeugt, kein Fahrzeug kann losfahren.',
      'Die Fahrer haben keine Tourenblätter und die Fahrzeuge bleiben am Tor.',
    ],
    [
      'No se generan rutas, así que no puede salir ningún camión.',
      'Los conductores no tienen hojas de ruta y los vehículos siguen en la puerta.',
    ],
  ),
  dispatch_app: bank(
    [
      'Drivers cannot see their stops, so nothing is being delivered.',
      'The driver devices show nothing and deliveries have stopped.',
    ],
    [
      'Die Fahrer sehen ihre Stopps nicht, es wird nichts zugestellt.',
      'Auf den Fahrergeräten erscheint nichts, die Zustellung steht.',
    ],
    [
      'Los conductores no ven sus paradas y no se entrega nada.',
      'Los dispositivos de los conductores no muestran nada y el reparto está parado.',
    ],
  ),
  label_printing: bank(
    [
      'No shipping labels can be printed at any depot, so parcels cannot leave.',
      'Without labels the outbound lines are standing still.',
    ],
    [
      'An keinem Standort lassen sich Versandetiketten drucken, die Pakete können nicht raus.',
      'Ohne Etiketten stehen die Ausgangsbänder still.',
    ],
    [
      'No se pueden imprimir etiquetas de envío en ningún centro, así que los paquetes no salen.',
      'Sin etiquetas las líneas de salida están paradas.',
    ],
  ),
};

export const OPS_GREETINGS: Bank = bank(
  [
    'Hi team,',
    'Hello IT,',
    'Hi all,',
    'Hi,',
    'Good morning,',
    'Hello service desk,',
    'Hi everyone,',
  ],
  ['Hallo zusammen,', 'Hallo IT,', 'Guten Morgen,', 'Hi Team,'],
  ['Hola equipo,', 'Hola IT,', 'Buenos días,', 'Hola a todos,'],
);

export interface IncidentText {
  /** Short subject line. */
  titles: Bank;
  /** Replaces `titles` on hard rows whose description is the understated `hard` text. */
  hardTitles?: Bank;
  /** How an operations colleague describes the incident. */
  ops: Bank;
  /** Replaces `ops` on hard rows. */
  hard?: Bank;
  /** Terse text of a monitoring alert; archetypes without one are never raised by monitoring. */
  alert?: Bank;
  /** How a customer experiences the incident; archetypes without one are never reported by customers. */
  customer?: Bank;
  /** The workaround, when the row has one; a generic line is used if missing. */
  workaround?: Bank;
}
