import { toWireBody, type DecisionRequest, type WireOptions } from '@shared/index';

/** Image data longer than this is replaced by a note in previews. */
export const PREVIEW_BASE64_LIMIT = 120;

export type PreviewBody = ReturnType<typeof toWireBody>;

/** The JSON body the lab would send, with long image data shortened so the preview stays readable. */
export function previewBody(
  request: DecisionRequest,
  deployment: string,
  wire: Partial<WireOptions>,
): PreviewBody {
  const body = toWireBody(request, deployment, wire);
  if (!body.assets) return body;
  const assets = Object.fromEntries(
    Object.entries(body.assets).map(([name, asset]) => [
      name,
      asset.data_base64.length > PREVIEW_BASE64_LIMIT
        ? { ...asset, data_base64: `<${asset.data_base64.length} base64 characters, not shown>` }
        : asset,
    ]),
  );
  return { ...body, assets };
}
