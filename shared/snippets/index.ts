import { DECISION_API_PATH } from '../constants';
import type { DecisionRequest, ImageAsset } from '../decision/schema';
import { toWireBody, type WireOptions } from '../decision/wire';
import {
  csharpSnippet,
  curlSnippet,
  powershellSnippet,
  pythonSnippet,
  typescriptSnippet,
  type SnippetContext,
} from './generators';
import { toJsonValue } from './literals';
import {
  DEPLOYMENT_PLACEHOLDER,
  ENDPOINT_PLACEHOLDER,
  IMAGE_DATA_PLACEHOLDER,
  MAX_INLINE_IMAGE_CHARS,
  cleanDeployment,
  cleanEndpoint,
  type SnippetOptions,
} from './meta';

export {
  API_KEY_ENV_VAR,
  DEPLOYMENT_PLACEHOLDER,
  ENDPOINT_PLACEHOLDER,
  IMAGE_DATA_PLACEHOLDER,
  SNIPPET_LANGUAGES,
  snippetFileName,
  snippetNote,
  snippetPrerequisites,
} from './meta';
export type { SnippetAuth, SnippetLanguage, SnippetOptions } from './meta';

type WireBody = ReturnType<typeof toWireBody>;

/** A copy of the body in which image data too long to read is a placeholder. The input is never changed. */
function withShortImages(body: WireBody): { body: WireBody; redacted: boolean } {
  if (!body.assets) return { body, redacted: false };
  let redacted = false;
  const assets = Object.fromEntries(
    Object.entries(body.assets).map(([name, asset]): [string, ImageAsset] => {
      if (asset.data_base64.length <= MAX_INLINE_IMAGE_CHARS) return [name, asset];
      redacted = true;
      return [name, { ...asset, data_base64: IMAGE_DATA_PLACEHOLDER }];
    }),
  );
  return { body: { ...body, assets }, redacted };
}

/** `toWireBody` merges options over its defaults, so a key set to `undefined` would erase a default. */
function definedOptions(wire: Partial<WireOptions> | undefined): Partial<WireOptions> {
  return Object.fromEntries(Object.entries(wire ?? {}).filter(([, value]) => value !== undefined));
}

/**
 * A runnable program that sends `request` to the Decision API: the same JSON body the lab sends, with the endpoint
 * and deployment filled in when known and placeholders otherwise. It never contains a secret; an API key is read
 * from the `DECISION_API_KEY` environment variable.
 */
export function generateSnippet(request: DecisionRequest, options: SnippetOptions): string {
  const endpoint = cleanEndpoint(options.endpoint) || ENDPOINT_PLACEHOLDER;
  const deployment = cleanDeployment(options.deployment) || DEPLOYMENT_PLACEHOLDER;
  const { body, redacted } = withShortImages(
    toWireBody(request, deployment, definedOptions(options.wire)),
  );

  const context: SnippetContext = {
    url: `${endpoint}${DECISION_API_PATH}`,
    body: toJsonValue(body),
    auth: options.auth === 'apiKey' ? 'apiKey' : 'entra',
    imagesRedacted: redacted,
  };

  switch (options.language) {
    case 'curl':
      return curlSnippet(context);
    case 'powershell':
      return powershellSnippet(context);
    case 'python':
      return pythonSnippet(context);
    case 'typescript':
      return typescriptSnippet(context);
    case 'csharp':
      return csharpSnippet(context);
    default:
      throw new Error(`Unsupported snippet language: ${String(options.language)}`);
  }
}
