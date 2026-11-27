import { bank } from './warmup-common';
import type { IncidentText } from './warmup-incident-severity-text';

export const INCIDENT_ARCHETYPES = [
  'cosmetic_ui_glitch',
  'printer_jam_single',
  'slow_report_export',
  'scanner_battery_single',
  'flapping_alert_noise',
  'scan_sync_delay_minor',
  'route_planner_slow',
  'tracking_events_delayed',
  'portal_login_errors_some',
  'label_quality_site',
  'dispatch_sync_lag',
  'portal_feature_broken',
  'scary_but_isolated',
  'escalating_minor_capacity',
  'borderline_moderate',
  'scanners_down_one_hub',
  'tracking_api_errors_elevated',
  'route_planner_fails_peak',
  'portal_outage_region',
  'label_printing_multi_site',
  'dispatch_crash_after_update',
  'small_scope_critical_customer',
  'major_with_workaround',
  'borderline_major',
  'tracking_api_full_outage',
  'core_system_down',
  'portal_outage_global',
] as const;
export type IncidentArchetype = (typeof INCIDENT_ARCHETYPES)[number];

const COSMETIC: IncidentText = {
  titles: bank(
    [
      'Visual glitch on the customer portal',
      'Cosmetic problem on one of the portal pages',
      'Small display issue in the portal',
      'Portal page looks off',
    ],
    ['Optischer Fehler im Kundenportal', 'Darstellungsproblem auf einer Seite des Portals'],
    ['Fallo visual en el portal de clientes', 'Problema de visualización en una página del portal'],
  ),
  hardTitles: bank(
    [
      'Red error banner flashes on the tracking page',
      'Wrong currency symbol flashes on the quote page',
      'Warning icon shows up on the booking page',
    ],
    [
      'Rotes Fehlerbanner blitzt auf der Tracking-Seite auf',
      'Falsches Währungssymbol blitzt auf der Angebotsseite auf',
    ],
    [
      'Un aviso rojo de error parpadea en la página de seguimiento',
      'Un símbolo de moneda equivocado parpadea en la página de presupuestos',
    ],
  ),
  ops: bank(
    [
      'A label on the booking page is misspelled. Nothing else is wrong and bookings go through.',
      'The status badge shows the wrong colour for delivered parcels, but the status itself is correct.',
      'The page footer still shows last year. Purely visual.',
    ],
    [
      'Auf der Buchungsseite ist eine Beschriftung falsch geschrieben. Sonst funktioniert alles und Buchungen laufen durch.',
      'Die Fußzeile zeigt noch das letzte Jahr. Rein optisch.',
    ],
    [
      'Hay una errata en la página de reservas. Todo lo demás funciona y las reservas se completan.',
      'El pie de página aún muestra el año pasado. Es solo estético.',
    ],
  ),
  hard: bank(
    [
      'Every customer who opens the tracking page briefly sees a red "Error" banner before the page loads normally. Nothing is actually broken.',
      'The price label on the quote page flashes the wrong currency symbol for a moment and then corrects itself. Everyone sees it, but nothing changes.',
      'A big warning triangle shows up on the booking page for a second on every visit. The booking itself works every time.',
    ],
    [
      'Alle Kunden sehen auf der Tracking-Seite kurz ein rotes Fehlerbanner, danach lädt die Seite normal.',
      'Auf der Angebotsseite blitzt kurz das falsche Währungssymbol auf. Es ist für alle sichtbar, ändert aber nichts.',
    ],
    [
      'Todos los clientes ven un instante un aviso rojo de error en la página de seguimiento y luego carga bien.',
      'En la página de presupuestos parpadea un símbolo de moneda equivocado y se corrige solo. Lo ve todo el mundo, pero no cambia nada.',
    ],
  ),
  customer: bank(
    [
      'The "book pickup" button is slightly cut off on my phone, but it still works if I tap the left side.',
      'There is a typo on the confirmation page, it says "recieved". Just letting you know.',
      'The tracking page shows a broken image where the truck icon should be. Everything else seems fine.',
    ],
    [
      'Der Button zur Abholung ist auf meinem Handy etwas abgeschnitten, funktioniert aber.',
      'Auf der Bestätigungsseite steht ein Tippfehler. Nur zur Info.',
    ],
    [
      'El botón de reservar recogida se ve cortado en mi móvil, pero funciona.',
      'Hay una errata en la página de confirmación. Solo para que lo sepan.',
    ],
  ),
};

const PRINTER_JAM: IncidentText = {
  titles: bank(
    [
      'Label printer jammed at {depot}',
      'Thermal printer out of labels at the packing bench',
      'Label printer offline at one station',
      'Printer at {depot} prints blank labels',
    ],
    [
      'Etikettendrucker an {depot} hat einen Papierstau',
      'Thermodrucker an einem Packplatz ohne Etiketten',
    ],
    [
      'Impresora de etiquetas atascada en {depot}',
      'Una impresora de etiquetas sin conexión en un puesto',
    ],
  ),
  ops: bank(
    [
      'One label printer at {depot} keeps jamming. The team moved to the spare printer next to it.',
      'A single thermal printer at the outbound bench is offline. The other printers are fine and output is normal.',
      'The printer on lane 3 printed blank labels for a few minutes. Swapped the roll and it works again.',
    ],
    [
      'Ein Etikettendrucker an {depot} bleibt hängen. Das Team arbeitet am Ersatzgerät daneben weiter.',
      'Ein Thermodrucker am Ausgang ist offline, die anderen Drucker laufen normal.',
    ],
    [
      'Una impresora de etiquetas de {depot} se atasca. El equipo usa la de repuesto que hay al lado.',
      'Una impresora térmica de la salida está sin conexión; las demás funcionan con normalidad.',
    ],
  ),
  alert: bank(
    ['Printer status: offline for one station.', 'Device check failed: label printer unreachable.'],
    ['Gerätestatus: ein Etikettendrucker offline.'],
    ['Estado del dispositivo: impresora de etiquetas sin conexión.'],
  ),
  workaround: bank(
    ['The spare printer next to it is in use.', 'Staff print from the neighbouring station.'],
    ['Das Team druckt am Nachbarplatz.'],
    ['El equipo imprime desde el puesto de al lado.'],
  ),
};

const SLOW_EXPORT: IncidentText = {
  titles: bank(
    [
      'Slow invoice export in the portal',
      'Report download takes minutes',
      'CSV export times out sometimes',
    ],
    ['Rechnungsexport im Portal langsam', 'Berichtsdownload dauert Minuten'],
    ['Exportación lenta de facturas en el portal', 'La descarga de informes tarda varios minutos'],
  ),
  ops: bank(
    [
      'The monthly report export takes about three minutes for large accounts. Normal pages load fine.',
      'CSV exports from the portal are slow today. Small exports are quick, big ones take a while but finish.',
      'Report downloads crawl for the bigger accounts, everything else in the portal feels normal.',
    ],
    [
      'Der Export der Monatsberichte dauert bei großen Konten etwa drei Minuten, normale Seiten laden zügig.',
      'CSV-Exporte aus dem Portal sind heute langsam, kleine gehen schnell, große dauern, laufen aber durch.',
    ],
    [
      'La exportación mensual tarda unos tres minutos en las cuentas grandes. El resto de páginas va bien.',
      'Las exportaciones CSV del portal van lentas hoy, pero terminan.',
    ],
  ),
  alert: bank(
    [
      'Latency warning: export endpoint p95 above 20 seconds.',
      'Slow response on report export, nothing else degraded.',
    ],
    ['Latenzwarnung: Export-Endpunkt im 95. Perzentil über 20 Sekunden.'],
    ['Aviso de latencia: el servicio de exportación supera los 20 segundos en el percentil 95.'],
  ),
  customer: bank(
    [
      'Downloading my monthly report takes forever, around three minutes. It does finish in the end.',
      'The export of my shipment list is really slow today but it works.',
      'Report download is painfully slow for us this week, though nothing fails.',
    ],
    [
      'Der Download meines Monatsberichts dauert ewig, etwa drei Minuten, klappt aber am Ende.',
      'Der Export meiner Sendungsliste ist heute sehr langsam, funktioniert aber.',
    ],
    [
      'Descargar mi informe mensual tarda mucho, unos tres minutos, pero termina.',
      'La exportación de mi lista de envíos va muy lenta hoy, pero funciona.',
    ],
  ),
  workaround: bank(
    [
      'Exports of a smaller date range work fine.',
      'Splitting the export into months avoids the wait.',
    ],
    ['Kleinere Zeiträume lassen sich normal exportieren.'],
    ['Los periodos más cortos se exportan sin problema.'],
  ),
};

const SCANNER_BATTERY: IncidentText = {
  titles: bank(
    [
      'Handheld scanner dies after an hour at {depot}',
      'Scanner battery drains quickly',
      'One scanner will not charge in its dock',
    ],
    ['Handscanner an {depot} ist nach einer Stunde leer', 'Ein Scanner lädt in der Station nicht'],
    ['Un lector de mano se queda sin batería en {depot}', 'Un escáner no carga en su base'],
  ),
  ops: bank(
    [
      'One handheld at {depot} runs out of battery after about an hour. Replaced it with a spare from the cage.',
      'A single scanner will not charge in its dock. Everyone else is scanning normally.',
      'Reporting a worn-out scanner battery at the inbound dock, spare unit already in use.',
    ],
    [
      'Ein Handscanner an {depot} ist nach etwa einer Stunde leer, Ersatz aus dem Lager ist schon im Einsatz.',
      'Ein einzelner Scanner lädt in der Station nicht, alle anderen scannen normal.',
    ],
    [
      'Un lector de mano de {depot} se queda sin batería a la hora. Ya usamos uno de repuesto.',
      'Un escáner no carga en su base. Todos los demás funcionan con normalidad.',
    ],
  ),
  alert: bank(
    [
      'Device health: one scanner battery below 10 percent.',
      'Battery wear warning for one handheld.',
    ],
    ['Gerätezustand: Akku eines Scanners unter 10 Prozent.'],
    ['Estado del dispositivo: batería de un lector por debajo del 10 %.'],
  ),
  workaround: bank(
    ['A spare unit from the cage is in use.', 'Staff share the other scanners for now.'],
    ['Ein Ersatzgerät aus dem Lager ist im Einsatz.'],
    ['Se usa un equipo de repuesto del almacén.'],
  ),
};

const FLAPPING: IncidentText = {
  titles: bank(
    [
      'Intermittent health check warning',
      'Alert keeps flapping and recovering',
      'Repeated blips on the monitoring dashboard',
    ],
    [
      'Sporadische Warnung der Gesundheitsprüfung',
      'Alarm wechselt ständig zwischen gut und schlecht',
    ],
    [
      'Aviso intermitente de la comprobación de estado',
      'La alerta salta y se recupera una y otra vez',
    ],
  ),
  ops: bank(
    [
      'The health check fired three times this hour and cleared itself every time. No complaints from anyone.',
      'Noisy alert again. It flips between failing and fine, and nobody has reported a problem.',
      'Short error spikes, each gone within a minute or two. Looks like the usual flapping.',
    ],
    [
      'Die Prüfung hat diese Stunde dreimal ausgelöst und sich jedes Mal selbst erholt. Keine Beschwerden.',
      'Wieder der laute Alarm. Er wechselt zwischen Fehler und in Ordnung, gemeldet hat niemand etwas.',
    ],
    [
      'La comprobación saltó tres veces esta hora y se recuperó sola. Nadie ha avisado de ningún problema.',
      'Otra vez la alerta ruidosa. Alterna entre fallo y normal y nadie ha informado de nada.',
    ],
  ),
  hard: bank(
    [
      'The health check failed twice and recovered, and two customers phoned about missing scans. Could be related, could be coincidence.',
      'Alert flapping again, but this time a depot lead says scans were slow for a few minutes. Unclear whether the two are connected.',
      'Brief error spikes again. One shipper mentioned a delayed update, though we cannot tie it to the spikes.',
    ],
    [
      'Die Prüfung ist zweimal fehlgeschlagen und wieder okay, zwei Kunden meldeten fehlende Scans. Ob das zusammenhängt, ist unklar.',
      'Der Alarm wechselt wieder, aber ein Standortleiter sagt, die Scans seien kurz langsam gewesen. Ob beides zusammenhängt, wissen wir nicht.',
    ],
    [
      'La comprobación falló dos veces y se recuperó, y dos clientes llamaron por escaneos que faltaban. Puede ser casualidad o no.',
      'La alerta vuelve a saltar, pero un jefe de centro dice que los escaneos fueron lentos unos minutos. No está claro si están relacionados.',
    ],
  ),
  alert: bank(
    [
      'Health check failed 3 times in 30 minutes, each time recovered within a minute.',
      'Error rate spiked briefly above threshold, back to normal after 2 minutes. Third time today.',
    ],
    [
      'Gesundheitsprüfung dreimal in 30 Minuten fehlgeschlagen, jeweils nach einer Minute wieder in Ordnung.',
    ],
    ['La comprobación de estado falló 3 veces en 30 minutos y se recuperó cada vez en un minuto.'],
  ),
};

const SCAN_SYNC_DELAY: IncidentText = {
  titles: bank(
    [
      'Scan events arriving late at {depot}',
      'Scanner uploads delayed by about 15 minutes',
      'Parcel scans reach the system late',
    ],
    [
      'Scan-Ereignisse an {depot} kommen verspätet an',
      'Scanner-Uploads um etwa 15 Minuten verzögert',
    ],
    ['Los escaneos de {depot} llegan con retraso', 'Subida de escaneos retrasada unos 15 minutos'],
  ),
  ops: bank(
    [
      'Scan events from the dock are reaching the system about 15 minutes late. Parcels are physically moving as normal.',
      'Scans upload in bursts instead of continuously, so tracking lags a quarter of an hour behind.',
      'Scanner data is delayed, roughly 10 to 20 minutes. Loading is not affected.',
    ],
    [
      'Scan-Ereignisse erreichen das System etwa 15 Minuten zu spät. Die Pakete laufen ganz normal weiter.',
      'Scanner-Daten kommen mit 10 bis 20 Minuten Verzögerung an. Das Verladen ist nicht betroffen.',
    ],
    [
      'Los escaneos llegan al sistema con unos 15 minutos de retraso. Los paquetes siguen moviéndose con normalidad.',
      'Los datos de los escáneres se retrasan entre 10 y 20 minutos. La carga no se ve afectada.',
    ],
  ),
  alert: bank(
    [
      'Event ingest lag above 10 minutes for scanner feed.',
      'Scanner upload latency warning: median 14 minutes.',
    ],
    ['Ingest-Verzögerung des Scanner-Feeds über 10 Minuten.'],
    ['Retraso de ingesta del flujo de escáneres superior a 10 minutos.'],
  ),
  workaround: bank(
    [
      'Staff can still scan offline and the data syncs later.',
      'Tracking catches up once the batch lands.',
    ],
    ['Scans werden offline gespeichert und später nachgeliefert.'],
    ['Los escaneos se guardan sin conexión y se sincronizan después.'],
  ),
};

const ROUTE_SLOW: IncidentText = {
  titles: bank(
    [
      'Route planning very slow',
      'Planner takes minutes per run',
      'Route optimisation runs slowly at the morning cut',
    ],
    ['Routenplanung sehr langsam', 'Planer braucht Minuten pro Lauf'],
    ['La planificación de rutas va muy lenta', 'El planificador tarda minutos en cada ejecución'],
  ),
  ops: bank(
    [
      'Planning a route set takes about six minutes instead of seconds. Dispatchers are waiting and trucks are leaving a bit late.',
      'The route planner is crawling. Plans do come out, just slowly, and the first wave leaves around 15 minutes behind.',
      'Optimisation runs are very slow this morning, but dispatchers can still finish the plans.',
    ],
    [
      'Eine Tourenplanung dauert etwa sechs Minuten statt Sekunden. Die Disponenten warten, die ersten Fahrzeuge fahren etwas später los.',
      'Die Optimierung läuft heute früh sehr langsam, die Disponenten können die Pläne aber noch fertigstellen.',
    ],
    [
      'Planificar un conjunto de rutas tarda unos seis minutos en vez de segundos. Los despachadores esperan y los camiones salen algo tarde.',
      'La optimización va muy lenta esta mañana, pero se pueden terminar los planes.',
    ],
  ),
  alert: bank(
    [
      'Planner job duration above threshold: 6 min, normally under 30 seconds.',
      'Queue depth rising on route optimisation jobs.',
    ],
    ['Laufzeit der Planungsjobs über dem Schwellwert: 6 Minuten, normal unter 30 Sekunden.'],
    [
      'Duración de los trabajos del planificador por encima del umbral: 6 minutos, normalmente menos de 30 segundos.',
    ],
  ),
  workaround: bank(
    [
      "Dispatchers reuse yesterday's routes for repeat stops.",
      'Planning in smaller batches is faster.',
    ],
    ['Die Disponenten nutzen für Stammstopps die Touren von gestern.'],
    ['Los despachadores reutilizan las rutas de ayer para paradas repetidas.'],
  ),
};

const TRACKING_DELAYED: IncidentText = {
  titles: bank(
    [
      'Tracking page shows stale status',
      'Some parcels show old tracking status',
      'Tracking updates lag behind for a few shipments',
    ],
    ['Tracking-Seite zeigt veralteten Status', 'Bei einigen Paketen fehlt der aktuelle Status'],
    [
      'La página de seguimiento muestra un estado antiguo',
      'Algunos paquetes no actualizan su seguimiento',
    ],
  ),
  ops: bank(
    [
      'Tracking shows stale status for a share of parcels, mostly ones scanned in the last hour. Newer scans catch up eventually.',
      'Some customers see the same tracking status for hours even though the parcel has moved on.',
      'Status updates on the tracking pages lag by up to 40 minutes for some shipments.',
    ],
    [
      'Das Tracking zeigt bei einem Teil der Pakete einen alten Status. Neuere Scans holen den Rückstand nach.',
      'Manche Kunden sehen stundenlang denselben Status, obwohl das Paket längst weiter ist.',
    ],
    [
      'El seguimiento muestra un estado antiguo en parte de los paquetes. Los escaneos nuevos se van actualizando.',
      'Algunos clientes ven el mismo estado durante horas aunque el paquete ya haya avanzado.',
    ],
  ),
  customer: bank(
    [
      'My parcel has shown "in transit" since this morning but the driver already called to say it is on the way.',
      'The tracking page for my shipment has not changed for hours. Is something wrong with the system?',
      'Tracking says the parcel is still at the depot, but my customer received it an hour ago.',
    ],
    [
      'Mein Paket steht seit heute Morgen auf "unterwegs", der Fahrer hat aber schon angerufen.',
      'Die Tracking-Seite meiner Sendung hat sich seit Stunden nicht verändert. Stimmt etwas mit dem System nicht?',
    ],
    [
      'Mi paquete lleva desde esta mañana en "en tránsito", pero el repartidor ya llamó para avisar.',
      'La página de seguimiento de mi envío no cambia desde hace horas. ¿Pasa algo con el sistema?',
    ],
  ),
  alert: bank(
    [
      'Tracking freshness check: 8 percent of parcels older than 30 minutes.',
      'Stale status ratio above threshold on the tracking feed.',
    ],
    ['Aktualitätsprüfung des Trackings: 8 Prozent der Pakete älter als 30 Minuten.'],
    ['Comprobación de frescura del seguimiento: 8 % de los paquetes con más de 30 minutos.'],
  ),
  workaround: bank(
    [
      'The driver app still shows the correct status.',
      'Customer service can look up the real status by hand.',
    ],
    ['In der Fahrer-App ist der Status korrekt.'],
    ['La app del repartidor muestra el estado correcto.'],
  ),
};

const PORTAL_LOGIN: IncidentText = {
  titles: bank(
    [
      'Some customers cannot log in to the portal',
      'Intermittent login errors in the portal',
      'Login fails with "try again later"',
    ],
    ['Einige Kunden können sich nicht im Portal anmelden', 'Sporadische Anmeldefehler im Portal'],
    [
      'Algunos clientes no pueden iniciar sesión en el portal',
      'Errores de inicio de sesión intermitentes',
    ],
  ),
  ops: bank(
    [
      'A small share of logins to the portal fail with a generic error. A second attempt usually works.',
      'Login errors are being reported by a few accounts. The mobile app logs in fine.',
      'Some customers cannot sign in on the first try. Most get in after a retry.',
    ],
    [
      'Ein kleiner Teil der Anmeldungen im Portal schlägt mit einer allgemeinen Fehlermeldung fehl. Ein zweiter Versuch klappt meist.',
      'Einige Konten melden Anmeldefehler. Die mobile App funktioniert.',
    ],
    [
      'Una pequeña parte de los inicios de sesión falla con un error genérico. Al reintentar suele funcionar.',
      'Algunas cuentas informan de errores de acceso. La app móvil funciona.',
    ],
  ),
  customer: bank(
    [
      'I cannot log in to the portal. It says "try again later". It worked for my colleague a minute ago.',
      'Login keeps failing for me with an error message, the second time it let me in.',
      "Can't sign in to book a pickup. The app on my phone works though.",
    ],
    [
      'Ich komme nicht ins Portal, es heißt "später erneut versuchen". Bei einem Kollegen ging es eben.',
      'Die Anmeldung scheitert bei mir mit einer Fehlermeldung, beim zweiten Mal klappte es.',
    ],
    [
      'No puedo entrar al portal, dice "inténtelo más tarde". A un compañero le funcionó hace un momento.',
      'El inicio de sesión me da un error; a la segunda me dejó entrar.',
    ],
  ),
  alert: bank(
    [
      'Login failure rate 6 percent, threshold 5.',
      'Auth service error ratio slightly above threshold.',
    ],
    ['Anmeldefehlerrate 6 Prozent, Schwelle 5.'],
    ['Tasa de errores de inicio de sesión del 6 %, umbral 5.'],
  ),
  workaround: bank(
    [
      'The mobile app works, and a retry usually gets people in.',
      'A second attempt gets most people in.',
    ],
    ['Die App funktioniert, und ein neuer Versuch klappt meist.'],
    ['La app móvil funciona y un reintento suele bastar.'],
  ),
};

const LABEL_QUALITY: IncidentText = {
  titles: bank(
    [
      'Smudged labels at {depot}',
      'Labels print faded and scanners misread them',
      'Barcode labels unreadable on one line',
    ],
    ['Verschmierte Etiketten an {depot}', 'Etiketten drucken blass, Scanner lesen sie nicht'],
    ['Etiquetas borrosas en {depot}', 'Las etiquetas salen pálidas y los escáneres no las leen'],
  ),
  ops: bank(
    [
      'Labels at {depot} come out faded and about one in five fails to scan. Reprinting fixes it.',
      'Barcode quality dropped on the outbound line. Scanners misread a share of the labels and staff reprint them.',
      'Smudged print on labels since the roll change. Slows the line but nothing is lost.',
    ],
    [
      'Die Etiketten an {depot} drucken blass, etwa jedes fünfte lässt sich nicht scannen. Neu drucken hilft.',
      'Seit dem Rollenwechsel ist der Druck verschmiert. Das bremst die Linie, verloren geht nichts.',
    ],
    [
      'Las etiquetas de {depot} salen pálidas y una de cada cinco no se escanea. Al reimprimir se arregla.',
      'Desde el cambio de rollo la impresión sale borrosa. Frena la línea, pero no se pierde nada.',
    ],
  ),
  alert: bank(
    [
      'Scan failure rate on outbound labels above 15 percent.',
      'Barcode read rate dropped on the outbound line.',
    ],
    ['Fehlerquote beim Lesen von Ausgangsetiketten über 15 Prozent.'],
    ['Tasa de fallos de lectura en las etiquetas de salida superior al 15 %.'],
  ),
  workaround: bank(
    ['Reprinting the label works.', 'Staff reprint on the backup printer.'],
    ['Neu drucken funktioniert.'],
    ['Reimprimir las etiquetas funciona.'],
  ),
};

const DISPATCH_LAG: IncidentText = {
  titles: bank(
    [
      'Driver app updates arrive late',
      'Job changes reach drivers after a delay',
      'Dispatch sync lagging',
    ],
    [
      'Updates in der Fahrer-App kommen verspätet an',
      'Auftragsänderungen erreichen die Fahrer mit Verzögerung',
    ],
    [
      'Las actualizaciones de la app del repartidor llegan tarde',
      'Los cambios de ruta llegan con retraso a los conductores',
    ],
  ),
  ops: bank(
    [
      'New and changed jobs reach the driver app 5 to 10 minutes late. Drivers can still work their routes.',
      'Dispatch changes sync slowly to the driver devices. A few drivers drove to cancelled stops.',
      'Driver devices pick up route changes late. Dispatchers phone drivers for anything urgent.',
    ],
    [
      'Neue und geänderte Aufträge erreichen die Fahrer-App 5 bis 10 Minuten zu spät. Die Touren lassen sich weiterfahren.',
      'Änderungen aus der Disposition kommen langsam auf den Fahrergeräten an. Einige Fahrer fuhren zu stornierten Stopps.',
    ],
    [
      'Los trabajos nuevos o modificados llegan a la app del conductor con 5 a 10 minutos de retraso. Las rutas se pueden seguir.',
      'Los cambios de despacho tardan en sincronizarse con los dispositivos. Algunos conductores fueron a paradas canceladas.',
    ],
  ),
  alert: bank(
    [
      'Sync lag to driver devices above 5 minutes.',
      'Dispatch push latency warning, median 7 minutes.',
    ],
    ['Sync-Verzögerung zu den Fahrergeräten über 5 Minuten.'],
    ['Retraso de sincronización con los dispositivos de los conductores superior a 5 minutos.'],
  ),
  workaround: bank(
    [
      'Dispatchers phone drivers for urgent changes.',
      'Drivers refresh the app by hand to pick up changes.',
    ],
    ['Disponenten rufen die Fahrer bei dringenden Änderungen an.'],
    ['Los despachadores llaman a los conductores para cambios urgentes.'],
  ),
};

const FEATURE_BROKEN: IncidentText = {
  titles: bank(
    [
      'Pickup booking form rejects some postcodes',
      'Address book export does nothing',
      'Invoice download button returns an error',
    ],
    [
      'Buchungsformular lehnt manche Postleitzahlen ab',
      'Der Rechnungsdownload liefert einen Fehler',
    ],
    [
      'El formulario de recogida rechaza algunos códigos postales',
      'El botón de descarga de facturas da error',
    ],
  ),
  ops: bank(
    [
      'The pickup booking form rejects some postcode formats. The rest of the portal works.',
      'Invoice download throws an error for part of the accounts. Other portal functions are fine.',
      'The address book export button does nothing on any account. The rest of the portal is fine.',
    ],
    [
      'Das Buchungsformular lehnt einige Postleitzahl-Formate ab. Der Rest des Portals funktioniert.',
      'Der Rechnungsdownload bricht bei einem Teil der Konten mit einem Fehler ab. Andere Funktionen laufen.',
    ],
    [
      'El formulario de recogida rechaza algunos formatos de código postal. El resto del portal funciona.',
      'La descarga de facturas da error en parte de las cuentas. Las demás funciones están bien.',
    ],
  ),
  customer: bank(
    [
      'The pickup form will not accept my postcode, it says invalid. Everything else on the portal is fine.',
      'When I click download invoice I just get an error page. I need it for my accounts team.',
      'Address book export does nothing for me. Can you send the file?',
    ],
    [
      'Das Abholformular akzeptiert meine Postleitzahl nicht. Alles andere im Portal läuft.',
      'Beim Klick auf Rechnung herunterladen bekomme ich nur eine Fehlerseite.',
    ],
    [
      'El formulario de recogida no acepta mi código postal. Lo demás del portal va bien.',
      'Al pulsar descargar factura solo me sale una página de error.',
    ],
  ),
  workaround: bank(
    ['Booking by phone or email works.', 'Support can send the file by hand.'],
    ['Eine Buchung per Telefon oder E-Mail funktioniert.'],
    ['Se puede reservar por teléfono o por correo.'],
  ),
};

const SCARY_ISOLATED: IncidentText = {
  titles: bank(
    [
      'ALL scanners dead at {depot}',
      'Total scanner failure at {depot}',
      'Everything stopped at {depot}',
    ],
    ['ALLE Scanner an {depot} ausgefallen', 'Totalausfall der Scanner an {depot}'],
    ['TODOS los escáneres de {depot} caídos', 'Parada total de escáneres en {depot}'],
  ),
  ops: bank(
    [
      'ALL scanners at {depot} are dead and the shift lead is panicking. It is one depot only and the team switched to paper manifests.',
      'Complete scanning outage at {depot}! Everybody is stuck. Well, one inbound door; the rest of the depot works.',
      'Total failure of the dock scanners at {depot}. Other depots are unaffected and staff already scan with the backup handhelds.',
    ],
    [
      'ALLE Scanner an {depot} sind tot und der Schichtleiter ist außer sich. Es betrifft nur diesen Standort, das Team nutzt Papierlisten.',
      'Totalausfall der Dock-Scanner an {depot}. Andere Standorte sind nicht betroffen, das Team scannt mit den Ersatzgeräten.',
    ],
    [
      'TODOS los escáneres de {depot} están muertos y el jefe de turno está desesperado. Solo es un centro y el equipo usa listas en papel.',
      'Fallo total de los escáneres de muelle en {depot}. Los demás centros no están afectados y se escanea con los equipos de reserva.',
    ],
  ),
  alert: bank(
    [
      'Scanner gateway at {depot}: all devices disconnected. Other sites normal.',
      'No scan events from {depot} for {duration}, all other sites fine.',
    ],
    ['Scanner-Gateway an {depot}: alle Geräte getrennt. Andere Standorte normal.'],
    [
      'Pasarela de escáneres de {depot}: todos los dispositivos desconectados. Los demás centros, con normalidad.',
    ],
  ),
  workaround: bank(
    ['The team scans with the backup handhelds.', 'Paper manifests keep the dock working.'],
    ['Das Team scannt mit den Ersatzgeräten.'],
    ['El equipo escanea con los equipos de reserva.'],
  ),
};

const ESCALATING: IncidentText = {
  titles: bank(
    [
      'Event queue backlog growing',
      'Message backlog keeps rising',
      'Disk usage on the queue server climbing',
    ],
    ['Rückstau in der Ereigniswarteschlange wächst', 'Nachrichten-Rückstau steigt weiter'],
    ['La cola de eventos sigue creciendo', 'El retraso de mensajes no deja de aumentar'],
  ),
  ops: bank(
    [
      'The event queue is growing by about 2,000 messages every ten minutes and nothing drains it. At this rate the disk is full in about {eta} minutes.',
      'Backlog on the processing queue keeps rising. Customers see small delays only so far, but it fills up in roughly {eta} minutes.',
      'Not much visible yet, just a growing backlog, but the queue is on track to fill the disk in {eta} minutes and then everything stops.',
    ],
    [
      'Die Warteschlange wächst um etwa 2.000 Nachrichten alle zehn Minuten und leert sich nicht. So ist die Platte in etwa {eta} Minuten voll.',
      'Der Rückstau wächst weiter. Kunden merken bisher nur kleine Verzögerungen, aber in etwa {eta} Minuten ist die Warteschlange voll.',
    ],
    [
      'La cola crece unos 2.000 mensajes cada diez minutos y no se vacía. A este ritmo el disco se llena en unos {eta} minutos.',
      'El retraso de la cola sigue aumentando. Los clientes solo notan pequeñas demoras, pero se llena en unos {eta} minutos.',
    ],
  ),
  hard: bank(
    [
      'The processing backlog is a bit bigger than an hour ago. It may level off, but if the trend holds the queue is full in about {eta} minutes.',
      'Queue is slowly climbing. Nobody has noticed an effect yet; I only mention it because the trend points at a full disk in about {eta} minutes.',
    ],
    [
      'Der Rückstau ist etwas größer als vor einer Stunde. Er könnte sich einpendeln, hält der Trend an, ist die Warteschlange in etwa {eta} Minuten voll.',
    ],
    [
      'El retraso es algo mayor que hace una hora. Puede estabilizarse, pero si sigue la tendencia la cola se llena en unos {eta} minutos.',
    ],
  ),
  alert: bank(
    [
      'Queue backlog increasing for {duration}. Disk projected full in {eta} minutes.',
      'Consumer lag growing, projected capacity reached in {eta} minutes.',
    ],
    ['Rückstau wächst seit {duration}. Speicher laut Prognose in {eta} Minuten voll.'],
    [
      'El retraso de la cola crece desde hace {duration}. Disco lleno según la previsión en {eta} minutos.',
    ],
  ),
  workaround: bank(
    [
      'Old messages can be purged by hand if it comes to that.',
      'A manual drain of the queue is possible.',
    ],
    ['Alte Nachrichten lassen sich im Notfall von Hand löschen.'],
    ['Si hace falta, se pueden purgar mensajes antiguos a mano.'],
  ),
};

const BORDERLINE: IncidentText = {
  titles: bank(
    [
      'Delays building up at several depots',
      'Slow processing, some customers affected',
      'Degraded service, unclear how far it reaches',
    ],
    ['Verzögerungen an mehreren Standorten', 'Langsame Verarbeitung, einige Kunden betroffen'],
    ['Retrasos en varios centros', 'Servicio degradado, no está claro el alcance'],
  ),
  ops: bank(
    [
      'Processing is slow and customers have started to ask where their parcels are. We cannot tell yet how far it reaches.',
      'Event data is arriving about 20 minutes late at a few depots. No workaround that we know of, but parcels keep moving.',
      'Service is degraded: delays of 20 to 30 minutes, some customers have called, no workaround. Not a full outage.',
    ],
    [
      'Die Verarbeitung ist langsam und Kunden fragen nach ihren Paketen. Wie weit es reicht, wissen wir noch nicht.',
      'Die Ereignisdaten kommen an einigen Standorten etwa 20 Minuten zu spät an. Die Pakete laufen weiter.',
    ],
    [
      'El procesamiento va lento y los clientes preguntan por sus paquetes. Aún no sabemos hasta dónde llega.',
      'Los datos de eventos llegan con unos 20 minutos de retraso en algunos centros. Los paquetes siguen avanzando.',
    ],
  ),
  customer: bank(
    [
      'Our parcels have been scanned very late for the last hour. A few of our depots report the same. Is something going on?',
      'The system seems slow today and some of our shipments show no update. Not sure how widespread it is.',
    ],
    [
      'Unsere Pakete werden seit einer Stunde sehr spät gescannt. Einige unserer Standorte melden dasselbe. Gibt es ein Problem?',
    ],
    [
      'Nuestros paquetes se escanean muy tarde desde hace una hora. Varios de nuestros centros dicen lo mismo. ¿Pasa algo?',
    ],
  ),
  alert: bank(
    [
      'Processing delay above 15 minutes at several sites. Customer impact unconfirmed.',
      'Event latency elevated at multiple sites.',
    ],
    [
      'Verarbeitungsverzögerung über 15 Minuten an mehreren Standorten. Kundenauswirkung unbestätigt.',
    ],
    [
      'Retraso de procesamiento superior a 15 minutos en varios centros. Impacto en clientes sin confirmar.',
    ],
  ),
  workaround: bank(
    ['Manual lookups work but are slow.', 'Staff can check parcels by hand, one at a time.'],
    ['Manuelle Abfragen gehen, sind aber langsam.'],
    ['Las consultas manuales funcionan, pero son lentas.'],
  ),
};

const SCANNERS_DOWN_HUB: IncidentText = {
  titles: bank(
    [
      'Scanning down at the {depot} hub',
      'No scans coming out of {depot} right now',
      'Hub scanners offline at {depot}',
    ],
    ['Scanner am Hub {depot} ausgefallen', 'Derzeit keine Scans von {depot}'],
    ['Escáneres caídos en el centro {depot}', 'Sin escaneos desde {depot} por ahora'],
  ),
  ops: bank(
    [
      'All dock scanners at the {depot} hub are offline. Parcels cannot be sorted or loaded properly and the hub is falling behind.',
      'No scan data is coming out of {depot}. The outbound trucks are loading much slower than normal.',
      'Scanners at {depot} lost their connection and are not coming back. Inbound is piling up on the floor.',
    ],
    [
      'Alle Dock-Scanner am Hub {depot} sind offline. Sortieren und Verladen gehen kaum noch, der Hub gerät in Rückstand.',
      'Aus {depot} kommen keine Scandaten mehr. Die Lkw werden viel langsamer beladen als sonst.',
    ],
    [
      'Todos los escáneres de muelle del centro {depot} están sin conexión. Apenas se puede clasificar ni cargar y el centro se retrasa.',
      'No llegan datos de escaneo de {depot}. La carga de los camiones va mucho más lenta de lo normal.',
    ],
  ),
  alert: bank(
    [
      'Scanner gateway unreachable for {depot}: all devices disconnected.',
      'No scan events received from {depot} for {duration}.',
    ],
    ['Scanner-Gateway für {depot} nicht erreichbar: alle Geräte getrennt.'],
    ['Pasarela de escáneres de {depot} inaccesible: todos los dispositivos desconectados.'],
  ),
  workaround: bank(
    [
      'Printed manifests are slow but usable.',
      'The hub switched to paper lists, which keeps trucks moving at a third of normal speed.',
    ],
    ['Papierlisten sind langsam, aber nutzbar.'],
    ['Los manifiestos impresos son lentos pero útiles.'],
  ),
};

const TRACKING_ERRORS: IncidentText = {
  titles: bank(
    [
      'Tracking API returning errors',
      'High error rate on tracking lookups',
      'Tracking requests failing for many customers',
    ],
    ['Tracking-API liefert Fehler', 'Hohe Fehlerquote bei Tracking-Abfragen'],
    [
      'La API de seguimiento devuelve errores',
      'Alta tasa de errores en las consultas de seguimiento',
    ],
  ),
  ops: bank(
    [
      'About a third of tracking lookups fail with a server error. Customers keep refreshing and the call centre is getting busy.',
      'The tracking service is erroring for many requests. It works if you retry a few times, but integrations from big shippers are failing.',
      'Tracking responses time out for a large share of customers. Call volume is rising.',
    ],
    [
      'Etwa jede dritte Tracking-Abfrage endet mit einem Serverfehler. Kunden laden ständig neu und das Callcenter ist ausgelastet.',
      'Der Tracking-Dienst liefert bei vielen Anfragen Fehler. Die Anbindungen großer Versender schlagen fehl.',
    ],
    [
      'Alrededor de un tercio de las consultas de seguimiento falla con un error del servidor. Los clientes recargan sin parar y el centro de llamadas se llena.',
      'El servicio de seguimiento da error en muchas peticiones. Las integraciones de los grandes cargadores fallan.',
    ],
  ),
  customer: bank(
    [
      'Your tracking keeps returning a server error and our integration has failed all morning. Our customers are asking where their orders are.',
      'Every second lookup on the tracking page fails. We cannot give our customers any status.',
      'Tracking is not working for us, we get timeouts. We have a lot of customers waiting for updates.',
    ],
    [
      'Ihr Tracking liefert ständig einen Serverfehler und unsere Anbindung ist seit heute früh gestört. Unsere Kunden fragen nach ihren Bestellungen.',
      'Jede zweite Abfrage auf der Tracking-Seite schlägt fehl. Wir können unseren Kunden keinen Status nennen.',
    ],
    [
      'Su seguimiento devuelve un error del servidor y nuestra integración falla desde la mañana. Nuestros clientes preguntan por sus pedidos.',
      'Una de cada dos consultas en la página de seguimiento falla. No podemos dar ningún estado a nuestros clientes.',
    ],
  ),
  alert: bank(
    [
      'Error rate on tracking endpoint 31 percent, threshold 5 percent.',
      'HTTP 5xx ratio on tracking lookups far above threshold.',
    ],
    ['Fehlerquote am Tracking-Endpunkt 31 Prozent, Schwelle 5 Prozent.'],
    ['Tasa de errores del endpoint de seguimiento: 31 %, umbral 5 %.'],
  ),
  workaround: bank(
    [
      'Customers can use the status email as a fallback.',
      'The status email still goes out as a fallback.',
    ],
    ['Kunden können ersatzweise die Status-Mail nutzen.'],
    ['Los clientes pueden usar el correo de estado como alternativa.'],
  ),
};

const ROUTE_FAILS: IncidentText = {
  titles: bank(
    [
      'Route planner timing out at peak',
      'Planning fails for the morning wave',
      'Route optimisation job keeps failing',
    ],
    ['Routenplaner läuft zur Stoßzeit in Timeouts', 'Planung der Vormittagswelle schlägt fehl'],
    [
      'El planificador de rutas agota el tiempo en hora punta',
      'La planificación de la oleada de la mañana falla',
    ],
  ),
  ops: bank(
    [
      'Route planning fails with timeouts for most regions and trucks are leaving well behind schedule.',
      'The optimiser has failed three runs in a row. Several depots have no routes for the first wave.',
      'Planning jobs crash during the morning peak. Drivers are waiting at the gate for their route sheets.',
    ],
    [
      'Die Routenplanung läuft für die meisten Regionen in Timeouts und die Fahrzeuge fahren deutlich verspätet los.',
      'Der Optimierer ist dreimal hintereinander abgestürzt. Mehrere Standorte haben keine Touren für die erste Welle.',
    ],
    [
      'La planificación de rutas falla por tiempo de espera en casi todas las regiones y los camiones salen muy tarde.',
      'El optimizador ha fallado tres veces seguidas. Varios centros no tienen rutas para la primera oleada.',
    ],
  ),
  alert: bank(
    [
      'Optimisation job failed 3 times in a row for 6 regions.',
      'Route planner error rate 100 percent for the morning wave.',
    ],
    ['Optimierungsjob dreimal in Folge für 6 Regionen fehlgeschlagen.'],
    ['El trabajo de optimización falló 3 veces seguidas en 6 regiones.'],
  ),
  workaround: bank(
    [
      'Dispatchers can plan by hand for the smaller regions.',
      'Manual route sheets cover the quiet regions.',
    ],
    ['Für kleinere Regionen kann von Hand geplant werden.'],
    ['En las regiones pequeñas se puede planificar a mano.'],
  ),
};

const PORTAL_REGION: IncidentText = {
  titles: bank(
    [
      'Customer portal unreachable in one region',
      'Portal not loading for customers in the north',
      'Portal down for part of the customer base',
    ],
    [
      'Kundenportal in einer Region nicht erreichbar',
      'Portal lädt bei einem Teil der Kunden nicht',
    ],
    [
      'Portal de clientes inaccesible en una región',
      'El portal no carga para parte de los clientes',
    ],
  ),
  ops: bank(
    [
      'The customer portal does not load for customers in one region, they get a blank page. Other regions are fine.',
      'Portal traffic from one region is failing. Support is flooded with chat requests and cannot book anything for them.',
      'Customers in part of the network cannot reach the portal at all. Bookings from there have stopped.',
    ],
    [
      'Das Kundenportal lädt für Kunden in einer Region nicht, sie sehen eine leere Seite. Andere Regionen sind in Ordnung.',
      'Der Portalverkehr aus einer Region scheitert. Der Support ist mit Chat-Anfragen überlaufen.',
    ],
    [
      'El portal de clientes no carga en una región y aparece una página en blanco. En las demás regiones funciona.',
      'El tráfico del portal de una región falla. Soporte está desbordado de chats.',
    ],
  ),
  customer: bank(
    [
      'The portal will not load at all for us, just a white page. We have tried three browsers and two offices.',
      'We cannot reach your customer portal since this morning and we have pickups to book today.',
      'Portal is down for us. Colleagues in another city can open it but we cannot.',
    ],
    [
      'Das Portal lädt bei uns gar nicht, nur eine weiße Seite. Wir haben drei Browser und zwei Standorte probiert.',
      'Wir kommen seit heute Morgen nicht in Ihr Kundenportal und müssen heute Abholungen buchen.',
    ],
    [
      'El portal no carga en absoluto, solo una página en blanco. Hemos probado tres navegadores y dos oficinas.',
      'No podemos entrar a su portal desde esta mañana y hoy tenemos recogidas que reservar.',
    ],
  ),
  alert: bank(
    [
      'Synthetic login check failing from one region, success rate 0 percent.',
      'Portal availability 0 percent for one region.',
    ],
    ['Synthetische Anmeldeprüfung aus einer Region schlägt fehl, Erfolgsquote 0 Prozent.'],
    ['La comprobación sintética de inicio de sesión falla desde una región, 0 % de éxito.'],
  ),
  workaround: bank(
    [
      'Urgent bookings can be made by phone.',
      'Customers can book by phone, which works for the urgent ones only.',
    ],
    ['Dringende Buchungen laufen telefonisch.'],
    ['Las reservas urgentes se pueden hacer por teléfono.'],
  ),
};

const LABEL_MULTI: IncidentText = {
  titles: bank(
    [
      'Label printing failing at several depots',
      'No labels from the print service',
      'Print service errors at multiple sites',
    ],
    ['Etikettendruck an mehreren Standorten gestört', 'Druckdienst liefert keine Etiketten'],
    [
      'Fallo de impresión de etiquetas en varios centros',
      'El servicio de impresión no genera etiquetas',
    ],
  ),
  ops: bank(
    [
      'The label print service returns errors at several depots. Parcels pile up at the packing benches because nothing can be labelled.',
      'No labels are printing at several sites. Shipping labels never come out of the service and the outbound docks are standing still.',
      'Printing is failing at multiple depots and the dock leads are asking when it will be back.',
    ],
    [
      'Der Etikettendruckdienst liefert an mehreren Standorten Fehler. Die Pakete stauen sich an den Packplätzen, weil nichts etikettiert werden kann.',
      'An mehreren Standorten druckt nichts mehr. Die Ausgangsrampen stehen still.',
    ],
    [
      'El servicio de impresión de etiquetas da errores en varios centros. Los paquetes se acumulan porque no se puede etiquetar nada.',
      'No se imprime nada en varios centros y los muelles de salida están parados.',
    ],
  ),
  alert: bank(
    [
      'Print service error rate 100 percent across several sites.',
      'Label service health check failing at multiple sites.',
    ],
    ['Fehlerquote des Druckdienstes 100 Prozent an mehreren Standorten.'],
    ['Tasa de errores del servicio de impresión del 100 % en varios centros.'],
  ),
  workaround: bank(
    [
      'Hand-written labels for the urgent ones.',
      'Labels can be printed centrally and sent by courier, slowly.',
    ],
    ['Handbeschriftung für Eiliges.'],
    ['Etiquetas escritas a mano para lo urgente.'],
  ),
};

const DISPATCH_CRASH: IncidentText = {
  titles: bank(
    [
      'Driver app crashes on start after the update',
      'Dispatch app unusable after the latest release',
      'Drivers cannot open the app',
    ],
    [
      'Fahrer-App stürzt nach dem Update beim Start ab',
      'Dispatch-App seit dem letzten Release unbrauchbar',
    ],
    [
      'La app del conductor se cierra al arrancar tras la actualización',
      'La app de despacho no se puede usar desde la última versión',
    ],
  ),
  ops: bank(
    [
      'Since the latest update the driver app crashes on start. Drivers cannot see their stops and deliveries have not started at many depots.',
      'Dispatch app fails to open after the release. Dozens of drivers are idle at the gates.',
      'The new app version crashes for most drivers. Routes are not reaching them and the first wave is stuck.',
    ],
    [
      'Seit dem letzten Update stürzt die Fahrer-App beim Start ab. Die Fahrer sehen ihre Stopps nicht, an vielen Standorten hat die Zustellung nicht begonnen.',
      'Die Dispatch-App öffnet sich nach dem Release nicht mehr. Dutzende Fahrer stehen untätig am Tor.',
    ],
    [
      'Desde la última actualización la app del conductor se cierra al arrancar. No ven sus paradas y el reparto no ha empezado en muchos centros.',
      'La app de despacho no abre tras la nueva versión. Decenas de conductores esperan parados en la puerta.',
    ],
  ),
  alert: bank(
    [
      'Crash rate of driver app 74 percent since release.',
      'Driver app start failures above 70 percent after the latest rollout.',
    ],
    ['Absturzrate der Fahrer-App seit dem Release bei 74 Prozent.'],
    ['Tasa de cierres inesperados de la app del conductor del 74 % desde la última versión.'],
  ),
  workaround: bank(
    [
      'Drivers with the previous app version still work, a rollback is possible on request.',
      'The previous version still works on devices that have not updated yet.',
    ],
    [
      'Fahrer mit der alten App-Version können weiterarbeiten, ein Rollback ist auf Anfrage möglich.',
    ],
    [
      'Los conductores con la versión anterior siguen trabajando; se puede volver atrás si se solicita.',
    ],
  ),
};

const SMALL_CRITICAL: IncidentText = {
  titles: bank(
    [
      'Lost tracking for temperature-controlled samples',
      'Key account shipments not scanning',
      'Pharma customer cannot see its parcels',
    ],
    [
      'Tracking für temperaturgeführte Proben fehlt',
      'Sendungen eines Großkunden werden nicht gescannt',
    ],
    [
      'Se pierde el seguimiento de muestras con control de temperatura',
      'Los envíos de una cuenta clave no se escanean',
    ],
  ),
  ops: bank(
    [
      'Only a handful of parcels are affected, but they are temperature-controlled lab samples for {company}. Tracking lost them and the cooling window closes this afternoon.',
      'Just {customers} customers affected, but one of them is {company}, whose medical shipments have had no scans for {duration}.',
      'Small issue on paper: a few shipments for {company} do not scan. They carry perishable medical samples though, and the contract has penalties.',
    ],
    [
      'Nur wenige Pakete betroffen, aber es sind temperaturgeführte Laborproben für {company}. Das Tracking hat sie verloren und das Kühlfenster endet heute Nachmittag.',
      'Eine Handvoll Sendungen für {company} wird nicht gescannt. Es sind verderbliche medizinische Proben und der Vertrag sieht Strafen vor.',
    ],
    [
      'Solo afecta a unos pocos paquetes, pero son muestras de laboratorio con control de temperatura de {company}. Se perdió el seguimiento y la ventana de frío termina esta tarde.',
      'Unos pocos envíos de {company} no se escanean. Son muestras médicas perecederas y el contrato prevé penalizaciones.',
    ],
  ),
  customer: bank(
    [
      'Our temperature-controlled samples have not been scanned since this morning and the window for them closes today. Please look into it urgently.',
      'We cannot see our medical shipments in tracking. They are perishable and the contract has strict conditions.',
    ],
    [
      'Unsere temperaturgeführten Proben wurden seit heute Morgen nicht gescannt und das Zeitfenster schließt heute. Bitte dringend prüfen.',
    ],
    [
      'Nuestras muestras con control de temperatura no se escanean desde esta mañana y la ventana se cierra hoy. Por favor, revisen esto con urgencia.',
    ],
  ),
  alert: bank(
    [
      'No scan events for {company} cold-chain parcels for {duration}.',
      'Cold-chain shipments for {company} have no scans, handling window ends today.',
    ],
    ['Seit {duration} keine Scan-Ereignisse für Kühlkettenpakete von {company}.'],
    ['Sin eventos de escaneo para paquetes de cadena de frío de {company} desde hace {duration}.'],
  ),
  workaround: bank(
    ['The depot can confirm the parcels by phone.', 'Depot staff can read the status by hand.'],
    ['Der Standort kann die Pakete telefonisch bestätigen.'],
    ['El centro puede confirmar los paquetes por teléfono.'],
  ),
};

const MAJOR_WORKAROUND: IncidentText = {
  titles: bank(
    [
      'Major failure with fallback in place',
      'Service degraded for many customers, fallback active',
      'Primary system failing, backup carrying the load',
    ],
    ['Größere Störung, Ausweichlösung aktiv', 'Hauptsystem fällt aus, Reserve trägt die Last'],
    [
      'Fallo grave con alternativa activa',
      'El sistema principal falla y la reserva asume la carga',
    ],
  ),
  ops: bank(
    [
      '{service} is failing for roughly half of the users, but the standby instance has taken over and few people notice. The fix is planned for tomorrow morning.',
      'Large impact on paper. {service} is erroring across many sites, but the backup channel handles the load for now and operations are running normally.',
      '{service} is down on the primary system for many customers. The fallback covers most of it and the vendor fix lands tonight.',
    ],
    [
      '{service} fällt bei etwa der Hälfte der Nutzer aus, aber die Ersatzinstanz hat übernommen und kaum jemand merkt es. Die Behebung ist für morgen früh geplant.',
      '{service} fällt an vielen Standorten aus. Der Ersatzkanal trägt die Last vorerst und der Betrieb läuft normal.',
    ],
    [
      '{service} falla en la mitad de los usuarios, pero la instancia de respaldo ha tomado el relevo y casi nadie lo nota. La corrección está prevista para mañana.',
      '{service} da errores en muchos centros. El canal de respaldo asume la carga por ahora y la operación sigue con normalidad.',
    ],
  ),
  alert: bank(
    [
      'Primary instance failing, standby serving traffic. Failover completed.',
      'Error rate high on primary, failover active, user impact limited.',
    ],
    ['Primärinstanz fällt aus, Reserve übernimmt den Verkehr. Failover abgeschlossen.'],
    ['La instancia principal falla y la reserva atiende el tráfico. Conmutación completada.'],
  ),
  workaround: bank(
    [
      'The standby instance covers most requests.',
      'Failover is active and covers almost all of the traffic.',
    ],
    ['Die Ersatzinstanz deckt die meisten Anfragen ab.'],
    ['La instancia de respaldo cubre la mayoría de las peticiones.'],
  ),
};

const TRACKING_FULL: IncidentText = {
  titles: bank(
    [
      'Tracking is completely down',
      'All tracking lookups failing',
      'Total outage of the tracking service',
    ],
    ['Tracking vollständig ausgefallen', 'Alle Tracking-Abfragen schlagen fehl'],
    ['El seguimiento está completamente caído', 'Fallan todas las consultas de seguimiento'],
  ),
  ops: bank(
    [
      'Tracking is completely down. Every lookup fails, the call centre is overwhelmed and big shippers are escalating.',
      'Total outage of the tracking service for all customers. Web, app and API all return errors.',
      'Nobody can look up any parcel. Tracking has been dead since the deployment and the phone lines are jammed.',
    ],
    [
      'Das Tracking ist komplett ausgefallen. Jede Abfrage schlägt fehl, das Callcenter ist überlastet und Großkunden eskalieren.',
      'Totalausfall des Tracking-Dienstes für alle Kunden. Web, App und API liefern Fehler.',
    ],
    [
      'El seguimiento está completamente caído. Todas las consultas fallan, el centro de llamadas está desbordado y los grandes clientes escalan.',
      'Caída total del servicio de seguimiento para todos los clientes. Web, app y API devuelven errores.',
    ],
  ),
  customer: bank(
    [
      'Your tracking is totally down. Web, app and API all give errors and we have hundreds of customers asking where their parcels are.',
      'Nothing works on tracking, not even a single lookup. This is hurting our business right now.',
      'We cannot track any shipment at all. Is the whole system down?',
    ],
    [
      'Ihr Tracking ist komplett down. Web, App und API liefern Fehler und hunderte Kunden fragen nach ihren Paketen.',
      'Beim Tracking geht gar nichts, nicht eine einzige Abfrage. Das schadet unserem Geschäft gerade massiv.',
    ],
    [
      'Su seguimiento está totalmente caído. Web, app y API dan error y cientos de clientes preguntan por sus paquetes.',
      'En el seguimiento no funciona nada, ni una sola consulta. Esto está perjudicando a nuestro negocio ahora mismo.',
    ],
  ),
  alert: bank(
    [
      'Tracking health check failing on all nodes. Success rate 0 percent.',
      'All tracking endpoints returning errors. Availability 0 percent.',
    ],
    ['Gesundheitsprüfung des Trackings auf allen Knoten fehlgeschlagen. Erfolgsquote 0 Prozent.'],
    ['La comprobación de estado del seguimiento falla en todos los nodos. 0 % de éxito.'],
  ),
  workaround: bank(
    ['Customer service can read statuses from the internal system, one parcel at a time.'],
    ['Der Kundendienst kann Status einzeln im internen System nachsehen.'],
    ['Atención al cliente puede consultar estados uno a uno en el sistema interno.'],
  ),
};

const CORE_DOWN: IncidentText = {
  titles: bank(
    [
      '{service}: total outage',
      '{service} down, all depots stopped',
      '{service} down at all sites',
    ],
    ['{service}: Totalausfall', '{service}: an allen Standorten gestört'],
    ['{service}: caída total', '{service}: parada en todos los centros'],
  ),
  hardTitles: bank(
    [
      '{service} stopped at the main hub',
      '{service} failing, scope still unclear',
      '{service} down at the hub, other sites unconfirmed',
    ],
    [
      '{service}: am Haupt-Hub ausgefallen, Umfang unklar',
      '{service} fällt aus, Reichweite noch unklar',
    ],
    ['{service}: detenido en el centro principal', '{service} falla, alcance aún sin aclarar'],
  ),
  ops: bank(
    [
      '{service} is down at every site. Nothing is moving and the first wave is already late.',
      'Complete outage of {service}, all depots affected. Staff are standing around and the trucks cannot leave.',
      '{service} went down at all sites {duration} ago. Restarts did not help and operations have stopped.',
    ],
    [
      '{service} ist an allen Standorten ausgefallen. Nichts bewegt sich mehr und die erste Welle ist schon verspätet.',
      '{service} ist komplett weg, alle Depots betroffen. Das Personal steht herum und die Fahrzeuge können nicht losfahren.',
    ],
    [
      '{service} no funciona en ningún centro. Todo está parado y la primera oleada ya va tarde.',
      '{service} está caído por completo en todos los depósitos. El personal espera y los camiones no pueden salir.',
    ],
  ),
  hard: bank(
    [
      '{service} stopped at the main hub a few minutes ago and we are still checking whether other sites are affected. The shift lead thinks it is a network blip.',
      '{service} is failing. Not many customers have called yet, but nothing at all is going through at the hub.',
      '{service} has stopped at the main hub and the restart did not bring it back. It has been quiet so far, though.',
    ],
    [
      '{service} ist am Haupt-Hub seit wenigen Minuten ausgefallen, ob weitere Standorte betroffen sind, prüfen wir noch. Der Schichtleiter vermutet einen Netzwerkaussetzer.',
      '{service} fällt aus. Bisher haben sich wenige Kunden gemeldet, aber am Hub geht gar nichts mehr durch.',
    ],
    [
      '{service} se detuvo en el centro principal hace unos minutos y aún comprobamos si hay más centros afectados. El jefe de turno cree que es un fallo puntual de red.',
      '{service} no funciona. Aún han llamado pocos clientes, pero en el centro no pasa nada.',
    ],
  ),
  alert: bank(
    [
      '{service}: all health checks failing, availability 0 percent.',
      '{service}: availability at 0 percent across all sites.',
    ],
    ['{service}: alle Prüfungen schlagen fehl, Verfügbarkeit 0 Prozent.'],
    ['{service}: todas las comprobaciones fallan, disponibilidad 0 %.'],
  ),
  workaround: bank(
    ['Paper lists and phone calls keep a few critical routes alive.'],
    ['Mit Papierlisten und Anrufen laufen wenige kritische Touren weiter.'],
    ['Con listas en papel y llamadas siguen unas pocas rutas críticas.'],
  ),
};

const PORTAL_GLOBAL: IncidentText = {
  titles: bank(
    [
      'Customer portal down for all customers',
      'Portal returns an error page for everyone',
      'Complete portal outage',
    ],
    ['Kundenportal für alle Kunden ausgefallen', 'Portal zeigt allen eine Fehlerseite'],
    [
      'Portal de clientes caído para todos',
      'El portal muestra una página de error a todo el mundo',
    ],
  ),
  hardTitles: bank(
    [
      'Error page after login on the portal',
      'Portal login ends in an error page',
      'Portal not working after sign-in',
    ],
    ['Fehlerseite nach der Anmeldung im Portal', 'Portal-Anmeldung endet auf einer Fehlerseite'],
    [
      'Página de error tras iniciar sesión en el portal',
      'El inicio de sesión del portal termina en una página de error',
    ],
  ),
  ops: bank(
    [
      'The customer portal is down for everyone. Bookings, tracking and invoices are all unreachable and the phones are ringing non-stop.',
      'Total portal outage: every login ends in an error page. Customers cannot book pickups and the call centre is swamped.',
      'Nobody can open the portal. It has been like this since the last deploy and the whole customer base is affected.',
    ],
    [
      'Das Kundenportal ist für alle ausgefallen. Buchungen, Tracking und Rechnungen sind nicht erreichbar und die Telefone stehen nicht still.',
      'Totalausfall des Portals: Jede Anmeldung endet auf einer Fehlerseite. Kunden können keine Abholungen buchen.',
    ],
    [
      'El portal de clientes está caído para todos. Reservas, seguimiento y facturas no se pueden abrir y los teléfonos no paran.',
      'Caída total del portal: cada inicio de sesión termina en una página de error. Los clientes no pueden reservar recogidas.',
    ],
  ),
  hard: bank(
    [
      'The portal shows an error page to everyone who logs in, but it has only been a few minutes and the call centre has had just a handful of calls. Still, nothing works.',
      'Portal login ends in an error page for every account we tried. Customers have not noticed much yet, probably because it is early.',
    ],
    [
      'Das Portal zeigt allen nach der Anmeldung eine Fehlerseite, aber es sind erst wenige Minuten und das Callcenter hatte nur eine Handvoll Anrufe. Trotzdem geht nichts.',
    ],
    [
      'El portal muestra una página de error a todos al iniciar sesión, pero solo han pasado unos minutos y el centro de llamadas ha recibido pocas. Aun así, nada funciona.',
    ],
  ),
  customer: bank(
    [
      'Your portal is completely down for us and everyone I speak to. We cannot book a single pickup.',
      'Whole portal is offline, not just a page. We have shipments to book before the cut-off.',
      'We cannot get into the customer portal at all, error page every time. Other companies we work with say the same.',
    ],
    [
      'Ihr Portal ist bei uns und bei allen, mit denen ich spreche, komplett ausgefallen. Wir können keine einzige Abholung buchen.',
      'Das ganze Portal ist offline, nicht nur eine Seite. Wir müssen vor Annahmeschluss noch Sendungen buchen.',
    ],
    [
      'Su portal está completamente caído para nosotros y para todos con quienes hablo. No podemos reservar ninguna recogida.',
      'Todo el portal está sin conexión, no solo una página. Tenemos envíos que reservar antes del cierre.',
    ],
  ),
  alert: bank(
    ['Portal availability 0 percent from all regions.', 'Portal health check failing everywhere.'],
    ['Portalverfügbarkeit 0 Prozent aus allen Regionen.'],
    ['Disponibilidad del portal del 0 % desde todas las regiones.'],
  ),
  workaround: bank(
    ['Pickups can be booked by phone, but the lines are full.'],
    ['Abholungen lassen sich telefonisch buchen, aber die Leitungen sind voll.'],
    ['Las recogidas se pueden reservar por teléfono, pero las líneas están saturadas.'],
  ),
};

export const INCIDENT_TEXT: Readonly<Record<IncidentArchetype, IncidentText>> = {
  cosmetic_ui_glitch: COSMETIC,
  printer_jam_single: PRINTER_JAM,
  slow_report_export: SLOW_EXPORT,
  scanner_battery_single: SCANNER_BATTERY,
  flapping_alert_noise: FLAPPING,
  scan_sync_delay_minor: SCAN_SYNC_DELAY,
  route_planner_slow: ROUTE_SLOW,
  tracking_events_delayed: TRACKING_DELAYED,
  portal_login_errors_some: PORTAL_LOGIN,
  label_quality_site: LABEL_QUALITY,
  dispatch_sync_lag: DISPATCH_LAG,
  portal_feature_broken: FEATURE_BROKEN,
  scary_but_isolated: SCARY_ISOLATED,
  escalating_minor_capacity: ESCALATING,
  borderline_moderate: BORDERLINE,
  scanners_down_one_hub: SCANNERS_DOWN_HUB,
  tracking_api_errors_elevated: TRACKING_ERRORS,
  route_planner_fails_peak: ROUTE_FAILS,
  portal_outage_region: PORTAL_REGION,
  label_printing_multi_site: LABEL_MULTI,
  dispatch_crash_after_update: DISPATCH_CRASH,
  small_scope_critical_customer: SMALL_CRITICAL,
  major_with_workaround: MAJOR_WORKAROUND,
  borderline_major: BORDERLINE,
  tracking_api_full_outage: TRACKING_FULL,
  core_system_down: CORE_DOWN,
  portal_outage_global: PORTAL_GLOBAL,
};
