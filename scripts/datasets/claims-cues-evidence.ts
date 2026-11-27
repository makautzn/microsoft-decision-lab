import type { CueBank } from './text';

export const PACKAGING_BANKS = {
  robust: {
    en: [
      'Shipped on a shrink-wrapped pallet with edge protectors and corner boards.',
      'Double-wall cartons, strapped and wrapped on a heat-treated pallet.',
      'Goods were crated in a wooden frame with foam inserts.',
      'Each unit was boxed with dividers, then the cartons were banded onto a pallet.',
      'Pallet was stretch-wrapped three times with a top cap and corner protection.',
      'Packed in export-grade cartons with internal cushioning and a water-resistant cover.',
      'Strong cartons with void fill, strapped to a pallet and covered with a cap sheet.',
      'Packed according to the standard fragile-goods instructions, including edge guards.',
    ],
  },
  standard: {
    en: [
      'Standard cartons on a wrapped pallet.',
      'Palletised and stretch-wrapped as usual for this product.',
      'Cartons packed in the usual way, shrink-wrapped on a standard pallet.',
      'Single-wall cartons on a pallet with one layer of wrap.',
      'Normal export packing: cartons, pallet and stretch wrap.',
      "Packed in the manufacturer's original cartons and wrapped on a pallet.",
      'Boxed units stacked on a pallet and wrapped; no special protection.',
      'Regular carton packing for this category, palletised for road transport.',
    ],
  },
  poor: {
    en: [
      'Thin single-wall cartons with little filling and no corner protection.',
      'Loose cartons stacked on a pallet with minimal wrap.',
      'Cartons were reused and showed older creases at pickup.',
      'The pallet was wrapped once and some cartons overhung the edge.',
      'Light packaging for the weight; no dividers between units.',
      'Mixed carton sizes stacked unevenly with limited strapping.',
      'Packaging looked worn at pickup, with taped repairs on several boxes.',
      'Items were packed without cushioning in oversized cartons.',
    ],
  },
  unknown: {
    en: [
      'No packing details were captured at pickup.',
      'Packaging was not recorded by the driver.',
      'The pickup record has no entry for packaging condition.',
      'Condition of the packing at collection was not noted.',
      "The driver's handheld shows no packaging remarks.",
      'Packing details are not available from the collection record.',
      'There is no packaging information on file for this pickup.',
      'Collection was done after hours and the packing was not inspected.',
    ],
  },
} satisfies Record<string, CueBank>;

export const POD_BANKS = {
  clean: {
    en: [
      'Delivered and signed for at the dock; no exceptions noted.',
      'Receiver signed in good order with no remarks.',
      'Proof of delivery shows a clean signature and no comments.',
      'Handed over on schedule, signature captured, no exceptions on the handheld.',
      'Signed by receiving staff; condition marked as good.',
      'Delivery recorded as complete with no remarks from the consignee.',
      'POD is clean: time-stamped signature and no exception codes.',
      'Consignee acknowledged receipt without any notes on the receipt.',
    ],
  },
  exception: {
    en: [
      'Signed with exception: damage to packaging noted.',
      'Receiver wrote "received damaged" on the delivery receipt.',
      'Proof of delivery carries an exception code for visible damage.',
      'Signature taken with a remark about crushed cartons.',
      'The driver recorded an exception on the handheld at the dock.',
      'Consignee signed under protest and listed the affected pieces.',
      'Receipt shows a handwritten note describing the problem.',
      'POD has a damage remark, countersigned by the driver.',
    ],
  },
  vague: {
    en: [
      'Signature illegible; delivery time recorded but no remarks.',
      'Delivery logged without a name; the stamp is smudged.',
      'POD shows a scribble in place of a signature and no comments.',
      'Receipt is partly unreadable, so remarks cannot be confirmed.',
      'Proof of delivery photo is dark and the signature field is blank.',
      'A remark was added but the handwriting cannot be read.',
      "Delivery recorded by the driver; the consignee's name does not appear.",
      'POD scan is incomplete, with the bottom half of the page missing.',
    ],
  },
  unsigned: {
    en: [
      'Left at the loading bay as agreed; no signature captured.',
      'Delivered to the unattended reception; the driver took a photo instead of a signature.',
      'Safe-place delivery with no signature on file.',
      'No signature was obtained; the driver recorded the drop location only.',
      'Goods were left with a neighbouring unit and a note was posted.',
      "Delivery confirmed by the driver's photo of the pallet; nobody signed.",
      "Unattended delivery under the customer's standing instruction; signature not required.",
      'Drop-off recorded without a recipient name or signature.',
    ],
  },
  shortage: {
    en: [
      'Signed with exception: pallet count short on receipt.',
      'Receiver noted fewer cartons than the delivery note on the receipt.',
      'Proof of delivery carries a shortage code for missing pieces.',
      'Signature taken with a remark that part of the load was missing.',
      'The driver recorded a piece-count difference on the handheld at the dock.',
      'Consignee signed under protest and wrote down the count they received.',
      'Receipt shows a handwritten count that differs from the delivery note.',
      'POD has a shortage remark, countersigned by the driver.',
    ],
  },
} satisfies Record<string, CueBank>;

export const PHOTO_BANKS = {
  clear: {
    en: [
      'Four photos attached, taken at the dock from several angles, with the delivery label visible.',
      'Clear photos of the affected goods next to the pallet label.',
      'Photos show the pallet as received together with the consignment number on the label.',
      'Several well-lit images of the goods and the outer packaging are attached.',
      'The photos show the issue in close-up and the whole pallet for context.',
      'A set of timestamped photos from the receiving dock is attached.',
      'Photos taken on receipt show the affected units next to the packing list.',
      'Images attached: wide shot of the pallet and close-ups of the affected items.',
    ],
  },
  partial: {
    en: [
      'One photo attached, taken close up, so the extent of the problem is hard to judge.',
      'Two photos are attached; neither shows the label or the full pallet.',
      'A single dark photo of one carton is attached.',
      'The photo shows one item but not the rest of the load.',
      'Photos were taken after the goods had been moved, so the original position is not visible.',
      'The image is blurred and cropped; only part of the pallet can be seen.',
      'Only one item was photographed, without packaging or label.',
      'A photo of one carton is attached; the consignment number is not in frame.',
    ],
  },
  none: {
    en: [
      'No photos were attached to the claim.',
      'The claim has no photographs.',
      'Photos are promised but have not been supplied yet.',
      'No images came with the submission.',
      'The claimant did not attach any photos.',
      'Photographic evidence is not available.',
      'The submission includes text only, with no images.',
      'No photographs have been provided so far.',
    ],
  },
  mismatch: {
    en: [
      'The photo shows a different carton type from the one on the packing list.',
      'The label visible in the photo carries another consignment number.',
      'The photo metadata date is earlier than the delivery date.',
      'The pallet in the photo looks different from the one on the pickup record.',
      'The photo shows items that are not on the packing list.',
      'The photographed goods appear to be a different batch from the consignment.',
      'The packaging in the photo does not match what the shipper described.',
      'The photo was taken somewhere that does not look like the delivery site.',
    ],
  },
  stock: {
    en: [
      'The attached image looks like a supplier product picture rather than a photo of this delivery.',
      'One of the images appears to be a catalogue photo of the goods.',
      'The picture is a generic product image with a white background.',
      "The image attached was taken from the manufacturer's brochure.",
      'The photo looks like a stock image of the item, not of the actual damage.',
      'A product photo is attached instead of images from the dock.',
      'The attached photo shows an undamaged item in studio lighting.',
      'A marketing image of the product was attached in place of site photos.',
    ],
  },
} satisfies Record<string, CueBank>;
