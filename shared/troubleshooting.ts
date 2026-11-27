import { LINKS, ROLES } from './constants';
import type { LabError, LabErrorCode } from './errors';

export interface TroubleshootingLink {
  label: string;
  url: string;
}

export interface TroubleshootingEntry {
  id: string;
  title: string;
  matches: { codes?: readonly LabErrorCode[]; upstreamStatus?: readonly number[] };
  symptom: string;
  causes: readonly string[];
  fixes: readonly string[];
  links: readonly TroubleshootingLink[];
}

const learn: TroubleshootingLink = {
  label: 'Use Microsoft-Decision-1.1 (Microsoft Learn)',
  url: LINKS.learnArticle,
};
const entra: TroubleshootingLink = {
  label: 'Configure keyless authentication with Microsoft Entra ID',
  url: LINKS.configureEntra,
};
const roles: TroubleshootingLink = { label: 'Azure built-in roles', url: LINKS.builtInRoles };
const quotas: TroubleshootingLink = {
  label: 'Foundry Models quotas and limits',
  url: LINKS.quotas,
};

export const TROUBLESHOOTING: readonly TroubleshootingEntry[] = [
  {
    id: 'bad-request',
    title: 'The request shape was rejected (400)',
    matches: { codes: ['bad_request'], upstreamStatus: [400] },
    symptom: 'The service answers 400 before it looks at the content.',
    causes: [
      'A question has a type other than noul, choice or score.',
      'criteria has the wrong shape for the type: an object with true/false for noul, an object of option to description for choice, an ordered list for score.',
      'The state is empty, or it is not a string, list or object.',
    ],
    fixes: [
      'Open the request in the Playground and fix every red issue under the editor.',
      'Compare the JSON preview with the examples in the Learn article.',
    ],
    links: [learn],
  },
  {
    id: 'unauthorized',
    title: 'Authentication failed (401)',
    matches: { codes: ['unauthorized'], upstreamStatus: [401] },
    symptom: 'The service says the credential is missing, invalid or expired.',
    causes: [
      'The Azure sign-in expired, or the signed-in account belongs to a different tenant than the resource.',
      'The API key was mistyped, regenerated or belongs to another resource.',
      'Key authentication may be disabled by your organisation; check with the resource owner.',
    ],
    fixes: [
      'Run `az login --tenant <tenant-id>` in a terminal and test the connection again.',
      'Re-enter the API key from the resource in the Foundry portal.',
      'Make sure the endpoint belongs to the same resource as the key.',
    ],
    links: [entra, learn],
  },
  {
    id: 'forbidden',
    title: 'No access to the deployment (403)',
    matches: { codes: ['forbidden'], upstreamStatus: [403] },
    symptom: 'The credential is valid, but the service refuses to run the deployment.',
    causes: [
      `The signed-in identity does not have the ${ROLES.call} role on the resource.`,
      'The role was assigned minutes ago; assignments can take up to 5 minutes to propagate.',
      'The deployment is in a different resource or subscription than the one you have access to.',
    ],
    fixes: [
      `Assign ${ROLES.call} on the Foundry resource (calling) — deploying a model needs ${ROLES.deploy}.`,
      'Wait a few minutes, sign in again, and retry.',
    ],
    links: [entra, roles],
  },
  {
    id: 'not-found',
    title: 'Endpoint or path not found (404)',
    matches: { codes: ['not_found'], upstreamStatus: [404] },
    symptom: 'The host answers, but nothing exists at the requested path.',
    causes: [
      'The endpoint is a project URL (…/api/projects/<name>) instead of the resource endpoint.',
      'The endpoint belongs to a resource that has no Decision deployment or is in an unsupported region.',
      'A typo in the host name.',
    ],
    fixes: [
      'Use the resource endpoint, for example https://<resource>.services.ai.azure.com. The lab adds /providers/microsoft/v1/systemone itself.',
      'Check the deployment list in the Foundry portal.',
    ],
    links: [learn, { label: 'Model availability by region', url: LINKS.regions }],
  },
  {
    id: 'unprocessable',
    title: 'The service could not process the request (422)',
    matches: { codes: ['unprocessable'], upstreamStatus: [422] },
    symptom: 'The shape is fine, but the deployment name or a question definition is not.',
    causes: [
      'The deployment name does not exist. It is the name you chose when deploying, which can differ from the model name Microsoft-Decision-1.1.',
      'A question definition is invalid, for example choice options that are not strings.',
    ],
    fixes: [
      'Copy the deployment name from the Foundry portal or run `az cognitiveservices account deployment list`.',
      'Read the field-level issues listed with the error: they point to the failing part of the request.',
    ],
    links: [learn, { label: 'Deploy Foundry Models', url: LINKS.deployModels }],
  },
  {
    id: 'rate-limited',
    title: 'Rate limited (429)',
    matches: { codes: ['rate_limited'], upstreamStatus: [429] },
    symptom: 'The service asks the lab to slow down.',
    causes: [
      'More requests per minute than the deployment quota tier allows.',
      'A batch evaluation or robustness run with high concurrency.',
    ],
    fixes: [
      'The lab already retries with exponential backoff and honours Retry-After.',
      'Lower the concurrency of the batch run, or run it on a smaller sample first.',
      'Request a higher quota tier if the workload needs it.',
    ],
    links: [quotas],
  },
  {
    id: 'upstream-error',
    title: 'The service had a problem (5xx)',
    matches: { codes: ['upstream_error'] },
    symptom: 'The service returned a server error.',
    causes: ['A transient problem in the service or the region.'],
    fixes: ['Retry in a moment.', 'Check Azure service health for the region of the resource.'],
    links: [],
  },
  {
    id: 'timeout',
    title: 'The request timed out',
    matches: { codes: ['timeout'] },
    symptom: 'No answer arrived within the lab timeout.',
    causes: [
      'Slow or filtered network path (VPN, proxy, firewall).',
      'A very large state or many images.',
    ],
    fixes: ['Try a smaller request first.', 'Check that the host is reachable from this machine.'],
    links: [],
  },
  {
    id: 'network',
    title: 'The service could not be reached',
    matches: { codes: ['network'] },
    symptom: 'The connection failed before an HTTP response arrived.',
    causes: [
      'The host name is misspelled or does not resolve.',
      'No internet access, or a proxy or firewall blocks the host.',
    ],
    fixes: [
      'Check the endpoint spelling.',
      'Switch to Recorded mode to keep presenting without a connection.',
    ],
    links: [],
  },
  {
    id: 'credential-unavailable',
    title: 'No Azure credential found',
    matches: { codes: ['credential_unavailable'] },
    symptom: 'The lab could not get a Microsoft Entra token for this machine.',
    causes: [
      'No Azure CLI, Visual Studio Code or environment sign-in is available.',
      'The tenant is wrong, or the Azure CLI session has expired.',
      'The Azure CLI holds no token for this tenant and waits for a sign-in in the browser. The lab gives each sign-in tool 15 seconds, then tries the next one.',
    ],
    fixes: [
      'Run `az login --tenant <tenant-id>`, then test the connection again.',
      'Alternatively choose API key authentication in the connection settings.',
    ],
    links: [entra],
  },
  {
    id: 'invalid-response',
    title: 'The answer did not have the expected shape',
    matches: { codes: ['invalid_response'] },
    symptom: 'The service replied with success, but the lab could not read the answers.',
    causes: [
      'The service changed its response format.',
      'The deployment is not a Microsoft-Decision deployment, or the request went to a different API.',
    ],
    fixes: [
      'Open the raw response in the details of the error and compare it with the Learn article.',
      'Confirm the deployment uses the Microsoft-Decision-1.1 model in the Foundry portal.',
    ],
    links: [learn],
  },
  {
    id: 'not-configured',
    title: 'No connection configured',
    matches: { codes: ['not_configured'] },
    symptom: 'The lab does not know which deployment to call yet.',
    causes: ['The connection panel has not been filled in, and no environment variables were set.'],
    fixes: [
      'Open Connection, enter the endpoint and deployment name, and test it.',
      'Or choose Recorded in the Answer source control to replay saved answers. That works once you have recordings, which you make in Live mode.',
    ],
    links: [],
  },
  {
    id: 'endpoint-rejected',
    title: 'Endpoint not allowed',
    matches: { codes: ['endpoint_rejected'] },
    symptom: 'The lab refuses to send requests to this host.',
    causes: [
      'Only https endpoints on Azure AI host names are accepted, so credentials cannot be sent elsewhere.',
    ],
    fixes: [
      'Use https://<resource>.services.ai.azure.com.',
      'Operators can extend the allow-list with ALLOWED_ENDPOINT_SUFFIXES.',
    ],
    links: [],
  },
  {
    id: 'recording-miss',
    title: 'No recording for this request',
    matches: { codes: ['recording_miss'] },
    symptom: 'Recorded mode only replays calls that were captured earlier.',
    causes: [
      'Nothing has been recorded yet.',
      'The request differs from every recording, even by a single word.',
    ],
    fixes: [
      'Run a case that was recorded, for example a scenario you recorded earlier.',
      'Or switch to Live mode, turn on Record live calls in the connection settings, send the request once, and switch back.',
    ],
    links: [],
  },
  {
    id: 'payload-too-large',
    title: 'The request is too large',
    matches: { codes: ['payload_too_large'] },
    symptom: 'The lab rejected the request body before sending it.',
    causes: ['Large or many images.', 'A very long state.'],
    fixes: [
      'Resize images to between 280 and 1568 pixels per side (the range given in the Microsoft launch blog).',
      'Send fewer records or images per request.',
    ],
    links: [],
  },
  {
    id: 'lab-session',
    title: 'The lab session is not valid',
    matches: { codes: ['lab_session_invalid', 'lab_origin_rejected', 'lab_host_rejected'] },
    symptom: 'The local server refused a request from the browser.',
    causes: [
      'The server was restarted while the page stayed open.',
      'The page was opened from another origin or host name.',
    ],
    fixes: [
      'Reload the page.',
      'Open the lab at http://localhost:8787 (or the port shown in the terminal).',
    ],
    links: [],
  },
];

export function matchTroubleshooting(
  error: Pick<LabError, 'code' | 'status'>,
): TroubleshootingEntry | undefined {
  const byCode = TROUBLESHOOTING.find((entry) => entry.matches.codes?.includes(error.code));
  if (byCode) return byCode;
  if (error.status === undefined) return undefined;
  const status = error.status;
  return TROUBLESHOOTING.find((entry) => entry.matches.upstreamStatus?.includes(status));
}
