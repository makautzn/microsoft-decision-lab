import type { CueBank } from './text';

export const CLAIM_DAMAGE_CUES = {
  crush: {
    en: [
      'Two cartons at the bottom of the stack were crushed and the contents are unusable.',
      'The lower layer of the pallet was flattened, with several units broken inside.',
      'Cartons on the side of the pallet were caved in, as if something heavy had been stacked on top.',
      'The stack had collapsed on one side by the time it reached us and a number of items were crushed.',
      'Several boxes were squashed at the corners and the goods inside are cracked.',
      'The top of the pallet was pressed down hard and the cartons underneath split open.',
      'Crush damage on about a third of the cartons, mostly along the bottom edge.',
      'The outer cartons were flattened and the contents have visible dents.',
    ],
  },
  drop: {
    en: [
      'The pallet arrived tilted with one corner caved in, so it was probably dropped during unloading.',
      'One carton has a deep impact mark on a corner and the item inside is broken.',
      'The goods look like they took a hard knock; a corner of the crate is split.',
      'There is a clear impact dent on the side of the pallet and several units rattle when moved.',
      'A forklift fork seems to have gone through the side of one carton.',
      'The crate was dropped at some point; the frame is cracked and the contents shifted.',
      'Visible impact damage on two cartons and the shrink wrap was torn open at that spot.',
      'Items inside one box are smashed, and the box itself has a sharp dent from a fall.',
    ],
  },
  water: {
    en: [
      'Cartons were soaked through on one side and the contents are ruined by water.',
      'The bottom cartons were wet and swollen when the pallet came off the truck.',
      'We found water inside the packaging and the goods have water marks.',
      'Moisture got into the load; the cardboard is soft and the items inside are stained.',
      'The shrink wrap was torn at the top and rain seems to have got in.',
      'Several cartons are damp and mouldy-smelling, and the contents cannot be sold.',
      'Water stains run along the whole left side of the pallet.',
      'The load arrived wet; the labels have run and some items are corroded.',
    ],
  },
  shortage: {
    en: [
      'Only {got} of {total} pieces arrived; the rest are missing from the pallet.',
      'The delivery was short by several pieces compared with the packing list.',
      'Pallet count on the paperwork was {total} but we received {got}.',
      'Some cartons listed on the packing slip were not on the truck.',
      'Part of the order never showed up; we counted {got} pieces against {total} on the slip.',
      'The load was incomplete when it was checked against the delivery note.',
      'We are missing a few cartons from the shipment, counted twice at the dock.',
      'The pallet was lighter than expected and several items were not there.',
    ],
  },
  not_received: {
    en: [
      'The shipment never reached our dock.',
      'We did not receive this consignment at any of our sites.',
      'Nothing was delivered to us for this order.',
      'The goods did not arrive and nobody on our side recalls a delivery.',
      'The consignment is not at our warehouse and was not seen by our receiving team.',
      'We are still waiting for this shipment; it was never handed over to us.',
      'No delivery was made on the day tracking says it was delivered.',
      'The package never turned up despite the delivery status.',
    ],
  },
  partial: {
    en: [
      'Some of the items are damaged but the rest are usable, so the claim covers the damaged units only.',
      'Part of the order is affected; the other cartons are fine and we are keeping them.',
      'We are claiming for the damaged units and not for the whole consignment.',
      'About a quarter of the pieces are damaged and the claim reflects only those.',
      'Most of the load is intact; the affected items are listed separately.',
      'A few units are unusable while the remainder passed inspection.',
      'The claim is limited to the broken items; the undamaged items were accepted.',
      'Only some of the goods were damaged, and the amount claimed is the value of those pieces.',
    ],
  },
} satisfies Record<string, CueBank>;
